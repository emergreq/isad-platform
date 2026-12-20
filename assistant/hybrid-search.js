import {embedText, embeddingModel, embeddingsEnabled} from './embeddings.js';
import {queryFocus,headingPriority} from './rag-query-focus.js';
import {refinePageFragments} from './rag-fragments.js';

const pageKey = row => `${row.portal_file_id}:${row.page}`;

// Reciprocal rank fusion makes the two rankings comparable without mixing their scores.
export function fusePages(lexical, semantic, {limit = 8, semanticWeight = 1, rankConstant = 5, query = ''} = {}) {
  if (!semantic.length) return lexical.slice(0,limit);
  const focus=queryFocus(query);
  const combined = new Map();
  for (const [ranking,weight] of [[lexical,1],[semantic,semanticWeight]]) {
    for (const [index,row] of ranking.entries()) {
      const key = pageKey(row);
      const current = combined.get(key) || {row,score:0};
      current.score += weight / (rankConstant + index + 1);
      // Prefer the semantic chunk when it identifies a more relevant fragment of the same page.
      if (ranking === semantic) current.row = row;
      combined.set(key,current);
    }
  }
  for(const candidate of combined.values()) candidate.score+=headingPriority(candidate.row,focus)*0.22;
  return [...combined.values()].sort((a,b)=>b.score-a.score).slice(0,limit)
    .map(({row,score})=>({...row,score}));
}

// A small domain glossary improves matching between colloquial Russian and SQL vocabulary.
// It is a query expansion only: every returned page still comes from the authorized corpus.
const sqlGlossary = [
  [/нескольк.*(?:товар|заказ)|(?:мног|нескольк).*связ|связ.*мног/, 'многие ко многим таблица связи M:N'],
  [/отрицательн|меньше нуля|больше нуля|неотрицательн|ограничен.*значен/, 'CHECK ограничение целостности'],
  [/пуст.*значен|значен.*пуст|запасн.*текст|значен.*по умолчан.*null/, 'NULL COALESCE'],
  [/промежуточн.*запрос|именован.*запрос|временн.*результат|общ.*табличн.*выражен/, 'CTE WITH'],
  [/отдельн.*запрос.*кажд|запрос.*кажд.*запис|ленив.*загруз/, 'ORM N+1 lazy loading'],
  [/удал.*связан|связан.*исчез|каскадн.*удал/, 'ON DELETE CASCADE внешний ключ'],
];

export function expandSearchQuery(query) {
  const normalized = query.toLowerCase().replaceAll('ё','е');
  const focused = queryFocus(query).map(({terms})=>terms);
  const extra = sqlGlossary.filter(([pattern])=>pattern.test(normalized)).map(([,words])=>words);
  if(focused.length) return [...new Set(focused)].join(' ')+' '+query;
  return extra.length ? `${query} ${extra.join(' ')}` : query;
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
  const expanded=expandSearchQuery(query);
  const [lexical,semantic] = await Promise.all([
    lexicalSearch(db,expanded,allowed,30),
    semanticPages(db,expanded,allowed,30,embed).catch(()=>{onFallback();return [];}),
  ]);
  if (!semantic.length) {
    const focus=queryFocus(query);
    if(!focus.length)return expanded!==query?lexicalSearch(db,query,allowed):lexical.slice(0,8);
    const ranked=lexical.map((row,i)=>({row,score:1/(6+i)+headingPriority(row,focus)*0.22})).sort((a,b)=>b.score-a.score).slice(0,8).map(x=>x.row);
    return refinePageFragments(db,query,ranked);
  }
  const pages=fusePages(lexical,semantic,{query});
  return refinePageFragments(db,query,pages);
}
