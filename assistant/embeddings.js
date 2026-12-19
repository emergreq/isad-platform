const endpoint = 'https://ai.api.cloud.yandex.net/foundationModels/v1/textEmbedding';
export const embeddingModel = 'yandex-text-search-v1-256';
export const dimensions = 256;

export function embeddingsEnabled() {
  return process.env.EMBEDDINGS_ENABLED === 'true' && !!process.env.LLM_API_KEY && !!process.env.LLM_FOLDER_ID;
}

export function normalizeVector(values) {
  if (!Array.isArray(values) || values.length !== dimensions) throw Error('Invalid embedding dimension');
  const vector = values.map(Number);
  const norm = Math.hypot(...vector);
  if (!Number.isFinite(norm) || norm === 0) throw Error('Invalid embedding values');
  return vector.map(value => value / norm);
}

export async function embedText(text, kind, {fetchImpl = fetch} = {}) {
  if (!embeddingsEnabled()) throw Error('Embeddings disabled');
  if (!['doc', 'query'].includes(kind)) throw Error('Invalid embedding kind');
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `${process.env.LLM_AUTH_SCHEME === 'Bearer' ? 'Bearer' : 'Api-Key'} ${process.env.LLM_API_KEY}`, 'x-folder-id': process.env.LLM_FOLDER_ID},
    body: JSON.stringify({modelUri: `emb://${process.env.LLM_FOLDER_ID}/text-search-${kind}/latest`, text}),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = Error(`Embedding request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  const result = await response.json();
  return {vector: normalizeVector(result.embedding), tokens: Number(result.numTokens) || 0};
}

export async function ensureEmbeddingSchema(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS chunk_embeddings (
    chunk_id bigint NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
    model text NOT NULL,
    embedding real[] NOT NULL CHECK (array_ndims(embedding)=1 AND cardinality(embedding)=256 AND array_position(embedding,NULL) IS NULL),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(chunk_id,model)
  )`);
}

export async function indexEmbeddings(db, allowed, {limit = 10000, workers = 4, onProgress = () => {}} = {}) {
  if (!embeddingsEnabled() || !allowed.length) return {indexed: 0, failed: 0, tokens: 0, pending: 0};
  const {rows} = await db.query(`SELECT ch.id,ch.content,d.title FROM chunks ch
    JOIN documents d ON d.id=ch.document_id
    WHERE d.portal_file_id=ANY($1::uuid[]) AND NOT EXISTS
      (SELECT 1 FROM chunk_embeddings e WHERE e.chunk_id=ch.id AND e.model=$2)
    ORDER BY ch.id LIMIT $3`, [allowed, embeddingModel, limit]);
  let cursor = 0, indexed = 0, failed = 0, tokens = 0, stopped = false, stopStatus;
  async function worker() {
    while (!stopped && cursor < rows.length) {
      const row = rows[cursor++];
      try {
        const result = await embedText(`${row.title}\n${row.content}`, 'doc');
        tokens += result.tokens;
        const saved = await db.query(`INSERT INTO chunk_embeddings(chunk_id,model,embedding)
          SELECT id,$2,$3::real[] FROM chunks WHERE id=$1 ON CONFLICT DO NOTHING`, [row.id, embeddingModel, result.vector]);
        indexed += saved.rowCount;
      } catch (error) {
        failed++;
        if ([401,403,429].includes(error.status) || failed >= 8) { stopped = true; stopStatus = error.status || 'unavailable'; }
      }
      if ((indexed + failed) % 25 === 0) onProgress({indexed,failed,tokens,pending:rows.length-cursor});
      await new Promise(resolve => setTimeout(resolve, 450));
    }
  }
  await Promise.all(Array.from({length: Math.min(workers, rows.length)}, worker));
  return {indexed,failed,tokens,pending:rows.length-cursor,...(stopStatus?{stopStatus}:{})};
}
