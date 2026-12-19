import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fusePages,hybridPages,semanticPages,expandSearchQuery} from '../assistant/hybrid-search.js';
import {normalizeVector} from '../assistant/embeddings.js';

const page=(document,page,id)=>({portal_file_id:document,page,id});

test('fusion consolidates the same page, prefers its semantic chunk and keeps distinct documents',()=>{
  const a=page('a',1,'a1'),b=page('b',1,'b1'),better=page('a',1,'a2');
  const hits=fusePages([b,a],[better]);
  assert.deepEqual(hits.map(x=>x.id),['a2','b1']);
});

test('pure lexical fallback keeps ordering and limit',()=>{
  const pages=[page('a',1,1),page('a',2,2)];
  assert.deepEqual(fusePages(pages,[],{limit:1}),pages.slice(0,1));
});

test('embeddings are normalized and invalid responses rejected',()=>{
  const values=Array(256).fill(2);
  assert.ok(Math.abs(Math.hypot(...normalizeVector(values))-1)<1e-9);
  assert.throws(()=>normalizeVector([1]),/dimension/);
  assert.throws(()=>normalizeVector(Array(256).fill(0)),/values/);
});

test('semantic lookup filters by authorized file IDs before selecting pages',async()=>{
  const allowed=['00000000-0000-0000-0000-000000000001'];
  const expected=page(allowed[0],3,5);
  const db={query:async(sql,args)=>{assert.match(sql,/d\.portal_file_id=ANY\(\$1::uuid\[\]\)/);assert.deepEqual(args[0],allowed);return {rows:[expected]};}};
  assert.deepEqual(await semanticPages(db,'JOIN',allowed,5,async()=>({vector:normalizeVector(Array(256).fill(1))})),[expected]);
  assert.deepEqual(await semanticPages(db,'JOIN',[],5,()=>{throw Error('unexpected request');}),[]);
});

test('hybrid retains lexical results when embedding endpoint is unavailable',async()=>{
  const settings=['EMBEDDINGS_ENABLED','LLM_API_KEY','LLM_FOLDER_ID'];
  const original=Object.fromEntries(settings.map(key=>[key,process.env[key]]));
  try {
    Object.assign(process.env,{EMBEDDINGS_ENABLED:'true',LLM_API_KEY:'test',LLM_FOLDER_ID:'test'});
    let fallback=false;
    const expected=[page('a',1,1)];
    assert.deepEqual(await hybridPages({},'JOIN',['a'],async()=>expected,{embed:async()=>{throw Error('offline');},onFallback:()=>{fallback=true;}}),expected);
    assert.equal(fallback,true);
  } finally {for(const key of settings){if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key];}}
});

test('focused SQL queries promote explanatory headings while retaining course access',()=>{
 const question='Как соединить каждую запись первой таблицы с каждой записью второй?';
 assert.match(expandSearchQuery(question),/^CROSS JOIN/);
 const unrelated={...page('a',1,1),content:'Связь между таблицами\nмногие ко многим'};
 const explanation={...page('b',23,2),content:'CROSS JOIN\nдекартово произведение'};
 assert.equal(fusePages([unrelated,explanation],[unrelated,explanation],{query:question})[0].id,2);
 assert.match(expandSearchQuery('Как не дать записать в таблицу цену меньше нуля?'),/^CHECK/);
});