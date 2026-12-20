import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ruleRoute} from '../server/assistant-intent.js';
import {requirementsReply} from '../client/src/course-requirements.js';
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

test('course completion questions route to published offering requirements with a selected subject',()=>{
 for(const question of ['как закрыться по предмету базы данных?','Какие условия закрытия по БД?','Как закрыть предмет БД?','Что нужно сдать по БД?']){
  assert.deepEqual(ruleRoute(question,subjects,2),{intent:'requirements',course_id:1,explicit:true});
 }
 assert.equal(ruleRoute('Экзамен или зачёт?',subjects,2).course_id,2);
 assert.equal(ruleRoute('А по Python?',subjects,null,{course_id:1,intent:'requirements'}).intent,'requirements');
 assert.equal(ruleRoute('Объясни JOIN по БД',subjects).intent,'materials');
 assert.equal(ruleRoute('Что осталось до закрытия БД?',subjects).intent,'progress');
 const offerings=[{id:10,course_id:1,title:'Базы данных',assessment_type:'graded_credit',completion_conditions:'Сдать курсовую и две контрольные'},{id:11,course_id:2,title:'Python'}];
 const answer=requirementsReply(offerings,'1');
 assert.equal(answer.cards.length,1);
 assert.match(answer.cards[0].detail,/Зачёт с оценкой/);
 assert.match(answer.cards[0].detail,/Сдать курсовую и две контрольные/);
 assert.equal(answer.cards[0].href,'#home/course-10');
 assert.match(requirementsReply(offerings,2).cards[0].detail,/пока не указал условия/);
 assert.equal(requirementsReply(offerings,999).cards.length,0);
});
test('technical material questions retain the selected subject and skip portal intent classification',()=>{
 assert.equal(ruleRoute('Как менять алгоритм поведения объекта с помощью Strategy?',subjects,2).course_id,2);
 assert.equal(ruleRoute('Как менять алгоритм поведения объекта с помощью Strategy?',subjects,2).intent,'materials');
 assert.equal(ruleRoute('Как через Z-функцию найти наименьший период строки?',subjects,3).intent,'materials');
 assert.equal(ruleRoute('Когда экзамен по алгоритмам?',subjects,2).course_id,3);
 assert.equal(ruleRoute('Как делить по простому модулю?',subjects,3).intent,'materials');
 assert.equal(ruleRoute('Когда при создании сложного объекта лучше использовать Builder?',subjects,2).intent,'materials');
});