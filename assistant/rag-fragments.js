import {searchTerms} from './search.js';

// Add local technical vocabulary before matching content inside selected files.
const technicalTerms=[
  [/\bclassmethod\b|\bstaticmethod\b/i,'classmethod staticmethod cls'],
  [/\bproperty\b|инвариант/i,'property setter'],
  [/фикстур|\bfixture\b/i,'fixture pytest'],
  [/перехват.*лог|перехват.*журнал|\bcaplog\b/i,'caplog'],
  [/ротац.*лог|ротац.*файл/i,'RotatingFileHandler JsonFormatter maxBytes backupCount'],
  [/\bCounter\b.*\bGauge\b/i,'Counter Gauge'],
  [/перцентил|квантил.*гистограмм/i,'histogram_quantile bucket rate'],
  [/фабричн.*метод|абстрактн.*фабрик/i,'Factory Method Abstract Factory'],
  [/\bAdapter\b|несовместим.*интерфейс/i,'Adapter'],
  [/\bStrategy\b|взаимозаменяем.*алгоритм/i,'Strategy'],
  [/composition root|граф зависимост/i,'composition root'],
  [/внедрен.*зависимост.*тестирован/i,'Dependency Injection mock fake'],
  [/service locator/i,'Service Locator Dependency Injection'],
  [/суффиксн.*ссылк/i,'suff_link build'],
  [/высот.*дерев/i,'height max'],
  [/разделить.*декартов|\bsplit\b/i,'split merge'],
];
export function fragmentTerms(query) {
  const additional=technicalTerms.filter(([pattern])=>pattern.test(query)).map(([,terms])=>terms).join(' ');
  return searchTerms(additional+' '+query);
}

export async function refinePageFragments(db, query, pages) {
  const terms=fragmentTerms(query);
  if(!pages.length||!terms.length)return pages;
  const {rows}=await db.query(`
    WITH selected AS (
      SELECT c.document_id,c.page,c.id AS selected_id
      FROM chunks c
      WHERE c.id=ANY($1::bigint[])
        AND c.page=1
        AND NOT EXISTS (SELECT 1 FROM chunks other WHERE other.document_id=c.document_id AND other.page<>1)
    ), candidates AS (
      SELECT ch.id,ch.content,s.selected_id,ch.ordinal,
        count(*) OVER(PARTITION BY s.selected_id) AS chunk_count,
        sum(CASE WHEN ch.search @@ plainto_tsquery('russian',term) THEN 3
                 WHEN strict_word_similarity(term,ch.content)>=0.5 THEN 1 ELSE 0 END) AS relevance,
        ts_rank(ch.search,to_tsquery('russian',$3)) AS density
      FROM selected s JOIN chunks ch ON ch.document_id=s.document_id AND ch.page=s.page
      CROSS JOIN unnest($2::text[]) AS term
      GROUP BY ch.id,s.selected_id
    ), ranked AS (
      SELECT *, row_number() OVER(PARTITION BY selected_id ORDER BY relevance DESC,density DESC,(id=selected_id) DESC,ordinal) AS rank
      FROM candidates
    )
    SELECT id,selected_id,content,chunk_count,ordinal,rank FROM ranked
      WHERE chunk_count<=3 OR rank<=2 OR id=selected_id
      ORDER BY selected_id,ordinal
  `,[pages.map(p=>p.id),terms,terms.map(x=>x+':*').join(' | ')]);
  const groups=new Map();
  for(const row of rows) {
    const key=String(row.selected_id);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  return pages.map(page=>{
    const fragments=groups.get(String(page.id));
    if(!fragments||fragments.length<=1)return page;
    // Short programs are passed in order in their entirety. For longer documents,
    // retain the semantic match and two content-based candidates.
    return {...page,context:fragments.reduce((context,row,index)=>{
      if(!index)return row.content;
      const previous=fragments[index-1];
      if(row.ordinal!==previous.ordinal+1)return context+'\n\n[Следующий фрагмент]\n\n'+row.content;
      let overlap=Math.min(300,previous.content.length,row.content.length);
      while(overlap>0&&!previous.content.endsWith(row.content.slice(0,overlap)))overlap--;
      return context+row.content.slice(overlap);
    },''),context_chunk_ids:fragments.map(row=>row.id)};
  });
}