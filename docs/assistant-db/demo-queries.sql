-- Run against the dedicated assistant PostgreSQL database.
-- Read-only aggregate demonstrations: no personal questions, no document text.

-- WHERE + JOIN of 4 tables: number of preserved source pages for each document.
SELECT s.portal_file_id, s.page, count(*) AS citations
FROM conversations c
JOIN messages m ON m.conversation_id=c.id
JOIN answer_citations ac ON ac.message_id=m.id
JOIN source_snapshots s ON s.id=ac.snapshot_id
WHERE m.role='assistant' AND NOT ac.reconstructed
GROUP BY s.portal_file_id,s.page
ORDER BY citations DESC LIMIT 10;

-- Nested SELECT: fragments that have no stored embedding.
SELECT d.title, count(*) AS missing_embeddings
FROM documents d JOIN chunks ch ON ch.document_id=d.id
WHERE NOT EXISTS (
  SELECT 1 FROM chunk_embeddings e
  WHERE e.chunk_id=ch.id AND e.model='yandex-text-search-v1-256'
)
GROUP BY d.id,d.title ORDER BY missing_embeddings DESC;

-- Aggregate, CTE, HAVING.
WITH counts AS (
  SELECT d.id,d.title,count(ch.id) AS fragments
  FROM documents d LEFT JOIN chunks ch ON ch.document_id=d.id
  GROUP BY d.id,d.title HAVING count(ch.id)>0
)
SELECT count(*) AS indexed_documents,sum(fragments) AS total_fragments,
       round(avg(fragments),2) AS avg_fragments
FROM counts;

-- Read the real plan and buffers without retrieving document content.
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,page FROM chunks WHERE search @@ plainto_tsquery('russian','транзакция');

-- CRUD + transaction rollback with synthetic data.
BEGIN;
INSERT INTO conversations(id,owner_id) VALUES(gen_random_uuid(),'coursework-demo');
SELECT count(*) AS created FROM conversations WHERE owner_id='coursework-demo';
UPDATE conversations SET owner_id='coursework-demo-updated' WHERE owner_id='coursework-demo';
DELETE FROM conversations WHERE owner_id='coursework-demo-updated';
ROLLBACK;