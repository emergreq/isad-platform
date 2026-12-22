-- Durable evidence for the working RAG service. Existing live index tables stay intact.
BEGIN;
SELECT pg_advisory_xact_lock(68142002);
CREATE TABLE IF NOT EXISTS source_snapshots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  portal_file_id uuid NOT NULL,
  material_id integer NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  page integer NOT NULL CHECK (page > 0),
  title text NOT NULL,
  content text NOT NULL CHECK (length(trim(content)) > 0),
  content_hash bytea NOT NULL,
  UNIQUE (portal_file_id, version, page, content_hash)
);
CREATE OR REPLACE FUNCTION snapshot_hash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.content_hash=sha256(convert_to(NEW.title || E'\n' || NEW.content,'UTF8'));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS source_snapshot_hash ON source_snapshots;
CREATE TRIGGER source_snapshot_hash BEFORE INSERT ON source_snapshots
FOR EACH ROW EXECUTE FUNCTION snapshot_hash();

CREATE OR REPLACE FUNCTION snapshot_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Evidence snapshots are immutable' USING ERRCODE='23514';
END $$;
DROP TRIGGER IF EXISTS source_snapshot_fixed ON source_snapshots;
CREATE TRIGGER source_snapshot_fixed BEFORE UPDATE ON source_snapshots
FOR EACH ROW EXECUTE FUNCTION snapshot_immutable();

CREATE TABLE IF NOT EXISTS answer_citations (
  message_id bigint NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  citation_no integer NOT NULL CHECK (citation_no > 0),
  reconstructed boolean NOT NULL DEFAULT false,
  snapshot_id bigint NOT NULL REFERENCES source_snapshots(id),
  PRIMARY KEY (message_id,citation_no)
);
CREATE INDEX IF NOT EXISTS answer_citations_snapshot_idx ON answer_citations(snapshot_id);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id,id);
CREATE INDEX IF NOT EXISTS conversations_owner_idx ON conversations(owner_id,created_at);
CREATE OR REPLACE FUNCTION check_citation_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM messages WHERE id=NEW.message_id AND role='assistant' FOR SHARE) THEN
    RAISE EXCEPTION 'Only assistant answers may have citations' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS citation_role ON answer_citations;
CREATE TRIGGER citation_role BEFORE INSERT OR UPDATE ON answer_citations
FOR EACH ROW EXECUTE FUNCTION check_citation_role();

CREATE OR REPLACE FUNCTION protect_cited_message() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role <> 'assistant' AND EXISTS (SELECT 1 FROM answer_citations WHERE message_id=OLD.id) THEN
    RAISE EXCEPTION 'Cited message must remain an assistant answer' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS cited_message_role ON messages;
CREATE TRIGGER cited_message_role BEFORE UPDATE OF role ON messages
FOR EACH ROW EXECUTE FUNCTION protect_cited_message();

-- Historical rows had no rank. Store currently available evidence with reconstructed
-- ordering once; deleted evidence cannot be recovered from the old index.
INSERT INTO source_snapshots(portal_file_id,material_id,version,page,title,content)
SELECT DISTINCT d.portal_file_id,d.material_id,d.version,c.page,d.title,c.content
FROM answer_sources a JOIN chunks c ON c.id=a.chunk_id JOIN documents d ON d.id=c.document_id
JOIN messages m ON m.id=a.message_id AND m.role='assistant'
WHERE NOT EXISTS (SELECT 1 FROM answer_citations ac WHERE ac.message_id=a.message_id)
ON CONFLICT DO NOTHING;
INSERT INTO answer_citations(message_id,citation_no,snapshot_id,reconstructed)
SELECT a.message_id,row_number() OVER (PARTITION BY a.message_id ORDER BY a.chunk_id),s.id,true
FROM answer_sources a JOIN chunks c ON c.id=a.chunk_id JOIN documents d ON d.id=c.document_id
JOIN messages m ON m.id=a.message_id AND m.role='assistant'
JOIN source_snapshots s ON s.portal_file_id=d.portal_file_id AND s.version=d.version
 AND s.page=c.page AND s.content_hash=sha256(convert_to(d.title || E'\n' || c.content,'UTF8'))
WHERE NOT EXISTS (SELECT 1 FROM answer_citations ac WHERE ac.message_id=a.message_id)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE PROCEDURE save_rag_answer(
  p_conversation uuid,p_owner text,p_query text,p_answer text,p_mode text,p_elapsed integer,p_sources jsonb
) LANGUAGE plpgsql AS $$
DECLARE answer_id bigint; evidence record; snapshot bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM conversations WHERE id=p_conversation AND owner_id=p_owner FOR SHARE) THEN
    RAISE EXCEPTION 'Conversation unavailable' USING ERRCODE='42501';
  END IF;
  INSERT INTO messages(conversation_id,role,text,mode)
    VALUES(p_conversation,'user',p_query,'search');
  INSERT INTO messages(conversation_id,role,text,mode)
    VALUES(p_conversation,'assistant',p_answer,p_mode) RETURNING id INTO answer_id;
  FOR evidence IN SELECT value, ordinality FROM jsonb_array_elements(p_sources) WITH ORDINALITY LOOP
    INSERT INTO source_snapshots(portal_file_id,material_id,version,page,title,content)
    VALUES((evidence.value->>'portal_file_id')::uuid,(evidence.value->>'material_id')::integer,
      (evidence.value->>'version')::integer,(evidence.value->>'page')::integer,
      evidence.value->>'title',evidence.value->>'content')
    ON CONFLICT (portal_file_id,version,page,content_hash) DO NOTHING RETURNING id INTO snapshot;
    IF snapshot IS NULL THEN
      SELECT id INTO STRICT snapshot FROM source_snapshots
      WHERE portal_file_id=(evidence.value->>'portal_file_id')::uuid
        AND version=(evidence.value->>'version')::integer AND page=(evidence.value->>'page')::integer
        AND content_hash=sha256(convert_to((evidence.value->>'title') || E'\n' || (evidence.value->>'content'),'UTF8'));
    END IF;
    INSERT INTO answer_citations(message_id,citation_no,snapshot_id)
      VALUES(answer_id,evidence.ordinality,snapshot);
  END LOOP;
  INSERT INTO search_runs(owner_id,query,result_count,elapsed_ms)
    VALUES(p_owner,p_query,jsonb_array_length(p_sources),p_elapsed);
END $$;

CREATE OR REPLACE VIEW answer_evidence AS
SELECT c.owner_id,m.conversation_id,m.id AS message_id,m.created_at,ac.citation_no,ac.reconstructed,
       s.portal_file_id,s.material_id,s.version,s.page,s.title
FROM conversations c JOIN messages m ON m.conversation_id=c.id
JOIN answer_citations ac ON ac.message_id=m.id JOIN source_snapshots s ON s.id=ac.snapshot_id;
COMMIT;