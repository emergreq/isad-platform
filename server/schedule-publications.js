import {pool} from './db.js';

const fields = 'id, entries, source_url, published_at, effective_from::text';

export async function activeSchedule(client = pool, date = null) {
  const {rows} = await client.query(
    `SELECT ${fields}
     FROM schedule_imports
     WHERE published_at IS NOT NULL
       AND (effective_from IS NULL OR effective_from <= COALESCE($1::date, msk_today()))
     ORDER BY effective_from DESC NULLS LAST, published_at DESC, id DESC
     LIMIT 1`,
    [date],
  );
  return rows[0];
}

export async function schedulePeriods(client, from, to) {
  const {rows} = await client.query(
    `WITH baseline AS (
       SELECT ${fields}
       FROM schedule_imports
       WHERE published_at IS NOT NULL AND (effective_from IS NULL OR effective_from <= $1::date)
       ORDER BY effective_from DESC NULLS LAST, published_at DESC, id DESC
       LIMIT 1
     ), changes AS (
       SELECT DISTINCT ON (s.effective_from) ${fields}
       FROM schedule_imports s
       WHERE published_at IS NOT NULL AND s.effective_from > $1::date AND s.effective_from <= $2::date
       ORDER BY s.effective_from, published_at DESC, id DESC
     )
     SELECT * FROM baseline
     UNION ALL SELECT * FROM changes
     ORDER BY effective_from ASC NULLS FIRST`,
    [from, to],
  );
  return rows;
}
