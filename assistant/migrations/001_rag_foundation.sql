CREATE SCHEMA IF NOT EXISTS rag;
CREATE TABLE rag.subjects(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,portal_subject_id bigint NOT NULL UNIQUE,name text NOT NULL CHECK(length(trim(name))>0));
CREATE TABLE rag.offerings(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,subject_id bigint NOT NULL REFERENCES rag.subjects,portal_offering_id bigint NOT NULL UNIQUE,term_label text NOT NULL);
CREATE TABLE rag.lessons(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,offering_id bigint NOT NULL REFERENCES rag.offerings,lesson_no integer NOT NULL CHECK(lesson_no>0),topic text NOT NULL CHECK(length(trim(topic))>0),UNIQUE(offering_id,lesson_no));
CREATE TABLE rag.materials(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,offering_id bigint NOT NULL REFERENCES rag.offerings,portal_material_id bigint NOT NULL UNIQUE,title text NOT NULL CHECK(length(trim(title))>0),kind text NOT NULL CHECK(kind IN ('presentation','guide','task','code','other')),archived_at timestamptz);
CREATE TABLE rag.lesson_materials(lesson_id bigint REFERENCES rag.lessons ON DELETE CASCADE,material_id bigint REFERENCES rag.materials ON DELETE CASCADE,PRIMARY KEY(lesson_id,material_id));
CREATE INDEX ON rag.lesson_materials(material_id);
CREATE TABLE rag.documents(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,material_id bigint NOT NULL REFERENCES rag.materials,portal_file_id uuid NOT NULL UNIQUE,title text NOT NULL CHECK(length(trim(title))>0));
CREATE TABLE rag.document_versions(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,document_id bigint NOT NULL REFERENCES rag.documents,version_no integer NOT NULL CHECK(version_no>0),portal_file_id uuid NOT NULL,ingest_key uuid NOT NULL UNIQUE,checksum varchar(64) NOT NULL CHECK(checksum~'^[a-f0-9]{64}$'),pipeline_version text NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','ready','published','archived','failed')),metadata jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(document_id,version_no));
CREATE UNIQUE INDEX one_published_version ON rag.document_versions(document_id) WHERE status='published';
CREATE TABLE rag.chunks(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,version_id bigint NOT NULL REFERENCES rag.document_versions,page integer NOT NULL CHECK(page>0),ordinal integer NOT NULL CHECK(ordinal>=0),content text NOT NULL CHECK(length(trim(content))>0),search tsvector GENERATED ALWAYS AS(to_tsvector('russian',content)) STORED,UNIQUE(version_id,page,ordinal));
CREATE INDEX ON rag.chunks USING gin(search);
CREATE TABLE rag.index_jobs(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,version_id bigint NOT NULL REFERENCES rag.document_versions ON DELETE CASCADE,attempt integer NOT NULL CHECK(attempt>0),status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','failed')),error_code text,created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,UNIQUE(version_id,attempt));
CREATE TABLE rag.actors(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,portal_user_id text NOT NULL UNIQUE);
CREATE TABLE rag.conversations(id uuid PRIMARY KEY,owner_id bigint NOT NULL REFERENCES rag.actors ON DELETE CASCADE,title text,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON rag.conversations(owner_id,created_at);
CREATE TABLE rag.messages(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,conversation_id uuid NOT NULL REFERENCES rag.conversations ON DELETE CASCADE,role text NOT NULL CHECK(role IN ('user','assistant')),content text NOT NULL CHECK(length(trim(content))>0),mode text NOT NULL CHECK(mode IN ('search','explanation','portal_data')),model_name text,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON rag.messages(conversation_id,created_at,id);
CREATE TABLE rag.answer_sources(message_id bigint REFERENCES rag.messages ON DELETE CASCADE,chunk_id bigint REFERENCES rag.chunks,citation_no integer NOT NULL CHECK(citation_no>0),PRIMARY KEY(message_id,chunk_id),UNIQUE(message_id,citation_no));
CREATE INDEX ON rag.answer_sources(chunk_id);
CREATE TABLE rag.search_runs(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_id bigint NOT NULL REFERENCES rag.actors ON DELETE CASCADE,subject_id bigint REFERENCES rag.subjects,query text NOT NULL CHECK(length(trim(query))>0),result_count integer NOT NULL CHECK(result_count>=0),elapsed_ms integer NOT NULL CHECK(elapsed_ms>=0),created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION rag.check_lesson_material() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lesson_offering bigint; material_offering bigint;
BEGIN
 SELECT offering_id INTO lesson_offering FROM rag.lessons WHERE id=NEW.lesson_id FOR KEY SHARE;
 SELECT offering_id INTO material_offering FROM rag.materials WHERE id=NEW.material_id FOR KEY SHARE;
 IF lesson_offering IS DISTINCT FROM material_offering THEN RAISE EXCEPTION 'Lesson and material must belong to the same offering' USING ERRCODE='23514';END IF;RETURN NEW;
END $$;
CREATE TRIGGER lesson_material_scope BEFORE INSERT OR UPDATE ON rag.lesson_materials FOR EACH ROW EXECUTE FUNCTION rag.check_lesson_material();
CREATE FUNCTION rag.fixed_offering() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.offering_id<>OLD.offering_id THEN RAISE EXCEPTION 'Offering ownership cannot be changed' USING ERRCODE='23514';END IF;RETURN NEW;END $$;
CREATE TRIGGER lesson_offering_fixed BEFORE UPDATE ON rag.lessons FOR EACH ROW EXECUTE FUNCTION rag.fixed_offering();
CREATE TRIGGER material_offering_fixed BEFORE UPDATE ON rag.materials FOR EACH ROW EXECUTE FUNCTION rag.fixed_offering();
CREATE FUNCTION rag.protect_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'pending' THEN RAISE EXCEPTION 'New version must be pending' USING ERRCODE='23514';END IF;RETURN NEW;END IF;
 IF OLD.status IN ('published','archived') THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Published version cannot be deleted' USING ERRCODE='23514';END IF;
  IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') OR NOT(NEW.status=OLD.status OR OLD.status='published' AND NEW.status='archived') THEN RAISE EXCEPTION 'Published version is immutable' USING ERRCODE='23514';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;
 IF NEW.document_id<>OLD.document_id OR NEW.version_no<>OLD.version_no OR NEW.portal_file_id<>OLD.portal_file_id OR NEW.ingest_key<>OLD.ingest_key THEN RAISE EXCEPTION 'Version identity is immutable' USING ERRCODE='23514';END IF;
 IF NEW.status='published' AND OLD.status NOT IN ('ready','published') THEN RAISE EXCEPTION 'Only ready version can be published' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER published_version_fixed BEFORE INSERT OR UPDATE OR DELETE ON rag.document_versions FOR EACH ROW EXECUTE FUNCTION rag.protect_version();
CREATE FUNCTION rag.protect_chunk() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state text;
BEGIN
 IF TG_OP IN ('UPDATE','DELETE') THEN SELECT status INTO state FROM rag.document_versions WHERE id=OLD.version_id FOR SHARE;IF state IN ('published','archived') THEN RAISE EXCEPTION 'Published chunks are immutable' USING ERRCODE='23514';END IF;END IF;
 IF TG_OP IN ('INSERT','UPDATE') THEN SELECT status INTO state FROM rag.document_versions WHERE id=NEW.version_id FOR SHARE;IF state NOT IN ('pending','processing') THEN RAISE EXCEPTION 'Chunks can only be edited during processing' USING ERRCODE='23514';END IF;RETURN NEW;END IF;RETURN OLD;
END $$;
CREATE TRIGGER chunk_version_fixed BEFORE INSERT OR UPDATE OR DELETE ON rag.chunks FOR EACH ROW EXECUTE FUNCTION rag.protect_chunk();
CREATE FUNCTION rag.check_answer_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE message_role text;
BEGIN SELECT role INTO message_role FROM rag.messages WHERE id=NEW.message_id FOR SHARE;IF message_role IS DISTINCT FROM 'assistant' THEN RAISE EXCEPTION 'Only assistant messages have answer sources' USING ERRCODE='23514';END IF;IF NOT EXISTS(SELECT 1 FROM rag.chunks c JOIN rag.document_versions v ON v.id=c.version_id WHERE c.id=NEW.chunk_id AND v.status IN ('published','archived')) THEN RAISE EXCEPTION 'Source must be a published chunk' USING ERRCODE='23514';END IF;RETURN NEW;END $$;
CREATE TRIGGER source_message_role BEFORE INSERT OR UPDATE ON rag.answer_sources FOR EACH ROW EXECUTE FUNCTION rag.check_answer_source();
CREATE PROCEDURE rag.publish_version(version_id bigint) LANGUAGE plpgsql AS $$
DECLARE document bigint; state text;
BEGIN
 SELECT document_id INTO document FROM rag.document_versions WHERE id=version_id;
 IF document IS NULL THEN RAISE EXCEPTION 'Version not found';END IF;
 PERFORM 1 FROM rag.documents WHERE id=document FOR UPDATE;
 SELECT status INTO state FROM rag.document_versions WHERE id=version_id FOR UPDATE;
 IF state='published' THEN RETURN;END IF;
 IF state<>'ready' OR NOT EXISTS(SELECT 1 FROM rag.chunks WHERE rag.chunks.version_id=publish_version.version_id) THEN RAISE EXCEPTION 'Version is not ready for publication';END IF;
 UPDATE rag.document_versions SET status='archived' WHERE document_id=document AND status='published';
 UPDATE rag.document_versions SET status='published' WHERE id=version_id;
END $$;

CREATE FUNCTION rag.protect_source_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.role<>'assistant' AND EXISTS(SELECT 1 FROM rag.answer_sources WHERE message_id=OLD.id) THEN RAISE EXCEPTION 'A cited answer must remain an assistant message' USING ERRCODE='23514';END IF;RETURN NEW;END $$;
CREATE TRIGGER message_source_role BEFORE UPDATE OF role ON rag.messages FOR EACH ROW EXECUTE FUNCTION rag.protect_source_role();
