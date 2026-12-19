import {embedText, embeddingModel, embeddingsEnabled} from './embeddings.js';

const pageKey = row => `${row.portal_file_id}:${row.page}`;

// Reciprocal rank fusion makes the two rankings comparable without mixing their scores.
export function fusePages(lexical, semantic, {limit = 8, semanticWeight = 1.5} = {}) {
  if (!semantic.length) return lexical.slice(0,limit);
  const combined = new Map();
  for (const [ranking,weight] of [[lexical,1],[semantic,semanticWeight]]) {
    for (const [index,row] of ranking.entries()) {
      const key = pageKey(row);
      const current = combined.get(key) || {row,score:0};
      current.score += weight / (10 + index + 1);
      // Prefer the semantic chunk when it identifies a more relevant fragment of the same page.
      if (ranking === semantic) current.row = row;
      combined.set(key,current);
    }
  }
  return [...combined.values()].sort((a,b)=>b.score-a.score).slice(0,limit)
    .map(({row,score})=>({...row,score}));
}

export async function semanticPages(db, query, allowed, limit = 30, embed = embedText) {
  if (!allowed.length) return [];
  // Restrict candidates before similarity calculation. Unit vectors make dot product cosine similarity.
  const {vector} = await embed(query,'query');
  const {rows} = await db.query(`WITH scored AS (
    SELECT ch.id,ch.page,ch.content,d.title,d.portal_file_id,d.material_id,d.version,
      (SELECT sum(a.value*b.value) FROM unnest(e.embedding) WITH ORDINALITY a(value,i)
       JOIN unnest($3::real[]) WITH ORDINALITY b(value,i) USING(i)) AS score
    FROM chunk_embeddings e JOIN chunks ch ON ch.id=e.chunk_id JOIN documents d ON d.id=ch.document_id
    WHERE d.portal_file_id=ANY($1::uuid[]) AND e.model=$2
  ), pages AS (
    SELECT *,row_number() OVER(PARTITION BY portal_file_id,page ORDER BY score DESC,id) AS page_rank FROM scored
  ) SELECT id,page,content,title,portal_file_id,material_id,version,score FROM pages
    WHERE page_rank=1 ORDER BY score DESC,id LIMIT $4`, [allowed,embeddingModel,vector,limit]);
  return rows;
}

export async function hybridPages(db, query, allowed, lexicalSearch, {embed = embedText, onFallback = () => {}} = {}) {
  if (!allowed.length) return [];
  if (!embeddingsEnabled()) return lexicalSearch(db,query,allowed);
  const [lexical,semantic] = await Promise.all([
    lexicalSearch(db,query,allowed,30),
    semanticPages(db,query,allowed,30,embed).catch(()=>{onFallback();return [];}),
  ]);
  return fusePages(lexical,semantic);
}
