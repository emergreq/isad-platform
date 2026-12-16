import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ruleRoute} from '../server/assistant-intent.js';
import {ollamaChat} from '../server/ollama.js';
const subjects=[{id:1,title:'Базы данных'},{id:2,title:'Практикум программирования на Python'},{id:3,title:'Алгоритмы и структуры данных'}];
test('generic deadline question resets automatic context and explicit subject overrides selector',()=>{
 assert.deepEqual(ruleRoute('Ближайший дедлайн?',subjects,null,{course_id:1,intent:'debts'}),{intent:'deadlines',course_id:null,explicit:false});
 assert.equal(ruleRoute('А по питону дедлайн когда?',subjects,1).course_id,2);
 assert.equal(ruleRoute('Долги по БД',subjects).course_id,1);
 assert.equal(ruleRoute('А по нему?',subjects,null,{course_id:3,intent:'deadlines'}).course_id,3);
 assert.equal(ruleRoute('А по нему?',subjects,null,{course_id:999,intent:'deadlines'}).course_id,null);
});
test('Ollama adapter requests structured local output and rejects bad responses',async()=>{
 const old={enabled:process.env.OLLAMA_ENABLED,model:process.env.OLLAMA_MODEL,base:process.env.OLLAMA_BASE_URL};
 Object.assign(process.env,{OLLAMA_ENABLED:'true',OLLAMA_MODEL:'qwen3:8b',OLLAMA_BASE_URL:'http://host.docker.internal:11434'});
 try{
  let payload;const text=await ollamaChat({messages:[{role:'user',content:'дедлайн?'}],format:'json',fetchImpl:async(url,options)=>{assert.equal(String(url),'http://host.docker.internal:11434/api/chat');payload=JSON.parse(options.body);return {ok:true,json:async()=>({message:{content:'{"intent":"deadlines"}'}})};}});
  assert.match(text,/deadlines/);assert.equal(payload.think,false);assert.equal(payload.stream,false);assert.equal(payload.format,'json');
  await assert.rejects(ollamaChat({messages:[],fetchImpl:async()=>({ok:true,json:async()=>({message:{content:''}})})}),/Empty/);
 }finally{for(const [key,value] of [['OLLAMA_ENABLED',old.enabled],['OLLAMA_MODEL',old.model],['OLLAMA_BASE_URL',old.base]])if(value===undefined)delete process.env[key];else process.env[key]=value;}
});
