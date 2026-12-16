import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answerTeachingQuestion} from '../client/src/teaching-question.js';
const now=Date.parse('2026-12-11T09:00:00Z');
const data={works:[
 {id:1,kind:'homework',title:'Схема',course:'Базы данных',due_at:'2026-12-10T12:00:00Z',review:1,students:[{decision:'submitted'}]},
 {id:2,kind:'test',title:'Хэширование',course:'Алгоритмы',due_at:'2026-12-13T12:00:00Z',review:0,students:[{decision:'accepted'},{decision:'rejected'},{decision:'missing'}]},
 {id:3,kind:'coursework',title:'Проект БД',course:'Базы данных',due_at:'2026-12-20T12:00:00Z',review:0,students:[]}
],debts:[{id:1,student_id:7,assessment_id:2,course:'Алгоритмы'}]};
test('deadlines accept word order, conversational phrasing and a common typo',()=>{
 for(const question of ['дедлайн когда?','когда дедлайн','А сроки какие у нас?','напомни ближайшие даты пожалуйста','дедлаин когда?']){
  const r=answerTeachingQuestion(question,data,now);assert.equal(r.mode,'dates',question);assert.deepEqual(r.workIds,[2,3]);assert.match(r.text,/Хэширование/);
 }
 const specific=answerTeachingQuestion('Когда сдавать курсовую по БД?',data,now);assert.deepEqual(specific.workIds,[3]);assert.match(specific.text,/Проект БД/);
});
test('positive and negative results are distinct from merely submitted work',()=>{
 const positive=answerTeachingQuestion('Кто сдал контрольную?',data,now);assert.equal(positive.status,'accepted');assert.deepEqual(positive.workIds,[2]);assert.match(positive.text,/: 1\./);
 const negative=answerTeachingQuestion('А кто еще не сдал кр?',data,now);assert.equal(negative.status,'open');assert.match(negative.text,/: 2\./);
 const sent=answerTeachingQuestion('Кто уже отправил домашнее задание?',data,now);assert.equal(sent.status,'submitted');assert.deepEqual(sent.workIds,[1]);
});
test('priorities and debt invitations use only actual pending reviews and assigned debts',()=>{
 const r=answerTeachingQuestion('С чего начать проверку сейчас?',data,now);assert.equal(r.mode,'priority');assert.deepEqual(r.workIds,[1]);
 const d=answerTeachingQuestion('Кого записать на сдачу долгов?',data,now);assert.equal(d.mode,'debts');assert.equal(d.debts.length,1);
 const no=answerTeachingQuestion('Кого пригласить по курсовой?',data,now);assert.equal(no.debts.length,0);
});
test('unknown questions and absent deadlines produce an honest answer',()=>{
 assert.equal(answerTeachingQuestion('Какая погода?',data,now).mode,null);
 const empty=answerTeachingQuestion('дедлайн когда?',{works:[],debts:[]},now);assert.deepEqual(empty.workIds,[]);assert.match(empty.text,/не назначены/);
});
