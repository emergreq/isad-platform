import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {findPages} from '../assistant/search.js';
import {semanticPages,fusePages,expandSearchQuery} from '../assistant/hybrid-search.js';
import {embedText,embeddingModel,embeddingsEnabled} from '../assistant/embeddings.js';

if (!embeddingsEnabled()) throw Error('Enable embeddings before running the evaluation');
// Evaluation retries transient provider failures once. Production timeouts stay unchanged.
async function evaluationEmbedding(query,kind) {
  try { return await embedText(query,kind); }
  catch (error) {
    if (![429,500,502,503,504].includes(error.status) && !['TimeoutError','AbortError','TypeError'].includes(error.name)) throw error;
    await new Promise(resolve=>setTimeout(resolve,1200));
    return embedText(query,kind);
  }
}
const cases = JSON.parse(await readFile(process.env.RAG_PILOT_CASES || 'docs/rag-eval/cases.json','utf8'));
const subject = process.env.RAG_PILOT_SUBJECT || 'Базы данных';
const maxLesson=Number(process.env.RAG_PILOT_MAX_LESSON||11);
if(!Number.isInteger(maxLesson)||maxLesson<1) throw Error('RAG_PILOT_MAX_LESSON must be a positive integer');
if(cases.some(example=>example.subject&&example.subject!==subject)) throw Error('Evaluation cases must use the selected subject');
const portal = new pg.Pool({connectionString:process.env.DATABASE_URL});
const index = new pg.Pool({connectionString:process.env.ASSISTANT_DATABASE_URL});
try {
  const {rows:files} = await portal.query(`SELECT f.id,f.original_name,f.checksum FROM stored_files f
    JOIN materials m ON m.id=f.material_id JOIN offerings o ON o.id=m.offering_id JOIN courses c ON c.id=o.course_id
    WHERE c.title=$1 AND m.published AND NOT f.archived AND f.status='ready' AND ($1<>'Базы данных' OR m.lesson_no BETWEEN 1 AND $2)
    ORDER BY f.original_name,f.id`,[subject,maxLesson]);
  const allowed = files.map(f=>f.id);
  const coverage = (await index.query(`SELECT count(*)::int AS chunks,count(e.chunk_id)::int AS embedded FROM chunks ch
    JOIN documents d ON d.id=ch.document_id LEFT JOIN chunk_embeddings e ON e.chunk_id=ch.id AND e.model=$2
    WHERE d.portal_file_id=ANY($1::uuid[])`,[allowed,embeddingModel])).rows[0];
  if (!coverage.chunks || coverage.chunks!==coverage.embedded) throw Error(`Incomplete corpus: ${JSON.stringify(coverage)}`);
  const results = [];
  for (const example of cases) {
    const expected = files.filter(f=>example.file?f.original_name===example.file:Number(f.original_name.match(/^Глава[ _](\d+)/)?.[1])===example.chapter && f.original_name.endsWith('.pdf'));
    if(expected.length!==1) throw Error(`Ambiguous PDF for ${example.id}`);
    const rank = hits=>{const n=hits.findIndex(h=>h.portal_file_id===expected[0].id && example.pages.includes(h.page));return n<0?null:n+1;};
    const start=performance.now();
    const lexical=await findPages(index,example.query,allowed,30);
    const lexicalMs=Math.round(performance.now()-start);
    const semanticStart=performance.now();
    const expanded=expandSearchQuery(example.query);
    const semantic=await semanticPages(index,expanded,allowed,30,evaluationEmbedding);
    const semanticMs=Math.round(performance.now()-semanticStart);
    const expandedLexical=expanded===example.query?lexical:await findPages(index,expanded,allowed,30);
    const hybrid=fusePages(expandedLexical,semantic,{query:example.query});
    const filename=new Map(files.map(f=>[f.id,f.original_name]));
    results.push({id:example.id,lexicalRank:rank(lexical),semanticRank:rank(semantic),hybridRank:rank(hybrid),lexicalMs,semanticMs,
      top5:hybrid.slice(0,5).map(h=>({file:filename.get(h.portal_file_id),page:h.page}))});
    console.error(`${example.id}: lexical=${rank(lexical)} semantic=${rank(semantic)} hybrid=${rank(hybrid)}`);
  }
  const metrics=key=>({hitsAt1:results.filter(r=>r[key]===1).length,hitsAt5:results.filter(r=>r[key]!=null&&r[key]<=5).length,
    mrrAt8:Number((results.reduce((sum,r)=>sum+(r[key]&&r[key]<=8?1/r[key]:0),0)/results.length).toFixed(4))});
  console.log(JSON.stringify({model:embeddingModel,subject,queryExpansion:true,total:cases.length,coverage,corpus:files.map(f=>({file:f.original_name,sha256:f.checksum})),
    metrics:{lexical:metrics('lexicalRank'),semantic:metrics('semanticRank'),hybrid:metrics('hybridRank')},results},null,2));
} finally {await Promise.all([portal.end(),index.end()]);}
