import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {findPages} from './assistant/search.js';

const inputPath = process.env.RAG_PILOT_CASES || 'docs/rag-eval/cases.json';
const cases = JSON.parse(await readFile(inputPath, 'utf8'));
const maxLesson = Number(process.env.RAG_PILOT_MAX_LESSON || 11);
if (!Array.isArray(cases) || !cases.length || !Number.isInteger(maxLesson) || maxLesson < 1) {
  throw new Error('Provide a non-empty set of cases and a positive maximum lesson number');
}

const portal = new pg.Pool({connectionString: process.env.DATABASE_URL});
const index = new pg.Pool({connectionString: process.env.ASSISTANT_DATABASE_URL});
try {
  const {rows: files} = await portal.query(`
    SELECT f.id, f.original_name, f.checksum
    FROM stored_files f
    JOIN materials m ON m.id = f.material_id
    JOIN offerings o ON o.id = m.offering_id
    JOIN courses c ON c.id = o.course_id
    WHERE c.title = 'Базы данных' AND m.published AND NOT f.archived
      AND f.status = 'ready' AND m.lesson_no BETWEEN 1 AND $1
    ORDER BY f.original_name, f.id`, [maxLesson]);
  if (!files.length) throw new Error('No indexed materials found in the selected lessons');
  const allowedIds = files.map(file => file.id);
  const filenames = new Map(files.map(file => [file.id, file.original_name]));
  const results = [];
  for (const example of cases) {
    const expectedFiles = files.filter(file =>
      Number(file.original_name.match(/^Глава[ _](\d+)/)?.[1]) === example.chapter &&
      file.original_name.endsWith('.pdf'));
    if (expectedFiles.length !== 1) {
      throw new Error(`Expected exactly one indexed PDF for chapter ${example.chapter}`);
    }
    const expectedId = expectedFiles[0].id;
    const {rows: expectedRows} = await index.query(`
      SELECT DISTINCT c.page FROM chunks c
      JOIN documents d ON d.id = c.document_id
      WHERE d.portal_file_id = $1 AND c.page = ANY($2::int[])`,
    [expectedId, example.pages]);
    const started = performance.now();
    const hits = await findPages(index, example.query, allowedIds);
    const elapsedMs = Math.round(performance.now() - started);
    const indexOfMatch = hits.findIndex(hit => hit.portal_file_id === expectedId &&
      example.pages.includes(hit.page));
    results.push({
      id: example.id,
      rank: indexOfMatch === -1 ? null : indexOfMatch + 1,
      indexedExpectedPages: expectedRows.map(row => row.page).sort((a, b) => a - b),
      elapsedMs,
      top5: hits.slice(0, 5).map(hit => ({file: filenames.get(hit.portal_file_id), page: hit.page})),
    });
  }
  const hitsAt5 = results.filter(({rank}) => rank !== null && rank <= 5).length;
  console.log(JSON.stringify({
    maxLesson, hitsAt5, total: results.length,
    corpus: files.map(file => ({file: file.original_name, sha256: file.checksum})),
    results,
  }, null, 2));
} finally {
  await Promise.all([portal.end(), index.end()]);
}
