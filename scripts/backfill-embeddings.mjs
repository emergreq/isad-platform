import pg from 'pg';
import {ensureEmbeddingSchema, indexEmbeddings, embeddingsEnabled} from '../assistant/embeddings.js';

if (!embeddingsEnabled()) throw Error('Set EMBEDDINGS_ENABLED=true and configure the private cloud credentials first');
const portal = new pg.Pool({connectionString: process.env.DATABASE_URL});
const index = new pg.Pool({connectionString: process.env.ASSISTANT_DATABASE_URL});
async function run() {
  await ensureEmbeddingSchema(index);
  const lock = await index.connect();
  try {
  if (!(await lock.query('SELECT pg_try_advisory_lock(642817) AS acquired')).rows[0].acquired) return;
  const {rows} = await portal.query(`SELECT f.id FROM stored_files f JOIN materials m ON m.id=f.material_id
    WHERE m.published AND NOT f.archived AND f.status='ready' ORDER BY f.id`);
  console.log(`Published files: ${rows.length}`);
  const stats = await indexEmbeddings(index, rows.map(row=>row.id), {onProgress: progress=>console.log(JSON.stringify(progress))});
  console.log(JSON.stringify(stats));
  if (stats.failed || stats.pending) return false;
  return true;
  } finally {
    await lock.query('SELECT pg_advisory_unlock(642817)');
    lock.release();
  }
}
try {
  if (process.argv.includes('--watch')) {
    while (true) {
      try { await run(); } catch { console.error('Embedding indexing failed; will retry'); }
      await new Promise(resolve => setTimeout(resolve, 300000));
    }
  } else if (await run() === false) process.exitCode = 1;
} finally {
  await Promise.all([portal.end(),index.end()]);
}
