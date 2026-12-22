import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tasksForSession,deadlineTarget} from '../client/src/session-tasks.js';
import {progressReply} from '../client/src/student-tools.js';
import {studentReply} from '../client/src/student-reply.js';
test('session tasks belong to the same teaching offering and match session or Moscow deadline day',()=>{
 const session={id:4,offering_id:7,starts_at:'2026-12-17T18:00:00+03:00'};
 const tasks=[{id:1,offering_id:7,session_id:4,due_at:'2026-12-20T12:00:00Z'},{id:2,offering_id:7,session_id:3,due_at:'2026-12-17T15:00:00Z'},{id:3,offering_id:9,session_id:4,due_at:'2026-12-17T15:00:00Z'}];
 assert.deepEqual(tasksForSession(session,tasks).map(x=>x.id),[2,1]);assert.equal(deadlineTarget({assessment_id:5}),'#homework/assessment-5');assert.equal(deadlineTarget({kind:'retake'}),'#debts');
});
test('student chat reports actual failing marks and does not infer final course grades',()=>{
 const data={works:[{id:1,kind:'homework',title:'SQL',course:'Базы данных',max_points:100,due_at:'2026-12-20T12:00:00Z',result:{decision:'rejected',grade:2,points:40}}],debts:[{id:3,student_id:1,course:'Базы данных',reason:'SQL',assessment_id:1,closed:false}]};
 const grade=studentReply('Какие у меня двойки?',data);assert.equal(grade.cards.length,1);assert.match(grade.cards[0].detail,/оценка 2/);assert.match(grade.text,/итоговую оценку.*не вычисляю/);
 assert.equal(studentReply('Мои задолженности',data).cards[0].href,'#homework/assessment-1');
 assert.equal(studentReply('Мои долги',{...data,debts:[{...data.debts[0],closed:true}]}).cards.length,0);
 assert.equal(studentReply('Объясни JOIN',data),null);
});
test('missing exam result is not a fabricated grade or assigned debt',()=>{
 const answer=studentReply('Экзамен не сдан?',{works:[{id:8,kind:'exam',course:'Базы данных',title:'Экзамен',due_at:'2026-12-20T12:00:00Z'}],debts:[]});
 assert.equal(answer.cards.length,1);assert.match(answer.text,/не означает назначенный долг/);assert.match(answer.cards[0].detail,/Не отправлено/);
});

test('subject goals count actual accepted work, show checkpoints and prioritize overdue tasks',()=>{
 const offerings=[{id:1,title:'Алгоритмы',assessment_type:'exam',completion_conditions:'Сдать контрольные и контесты'}];
 const works=[
  {id:11,offering_id:1,kind:'homework',title:'Контест',due_at:'2026-12-18T23:59:59+03:00',max_points:100,result:{decision:'accepted',points:85,grade:5}},
  {id:12,offering_id:1,kind:'test',title:'Контрольная',due_at:'2026-12-19T12:00:00+03:00',max_points:100,result:{decision:'rejected',points:20,grade:2}},
  {id:13,offering_id:1,kind:'exam',title:'Экзамен',due_at:'2027-01-12T12:00:00+03:00'},
  {id:14,offering_id:1,kind:'homework',title:'Архив',access:'history',result:{decision:'accepted'}}
 ];
 const [card]=progressReply(offerings,works,[{offering_id:1,closed:false}],Date.parse('2026-12-20T12:00:00+03:00')).cards;
 assert.deepEqual(card.progress,{value:1,total:3});
 assert.equal(card.checkpoints.length,3);
 assert.match(card.detail,/Форма контроля: Экзамен/);
 assert.match(card.detail,/Баллы за проверенные работы: 105 \/ 200/);
 assert.match(card.detail,/Закрыть просроченную работу: Контрольная/);
 assert.equal(card.href,'#homework/assessment-12');
 const noWork=progressReply(offerings,[],[]).cards[0];
 assert.equal(noWork.progress.total,0);
 assert.doesNotMatch(noWork.goal,/Все опубликованные/);
});