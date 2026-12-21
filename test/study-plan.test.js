import test from 'node:test';
import assert from 'node:assert/strict';
import {studyPlanQuestion,studyPlanRange,studyPlanReply} from '../client/src/study-plan.js';

const now=Date.parse('2026-12-21T08:00:00+03:00');
const question='составь план на неделю что делать сегодня задания что завтра';
const works=[
 {id:1,offering_id:1,title:'Контрольная по БД',course:'Базы данных',due_at:'2026-12-17T09:00:00+03:00',result:{decision:'revision'}},
 {id:2,offering_id:1,title:'Курсовая',course:'Базы данных',due_at:'2026-12-22T16:00:00+03:00'},
 {id:3,offering_id:1,title:'Принятая',course:'Базы данных',due_at:'2026-12-22T16:00:00+03:00',result:{decision:'accepted'}},
 {id:4,offering_id:1,title:'На проверке',course:'Базы данных',due_at:'2026-12-22T16:00:00+03:00',result:{decision:'submitted'}},
 {id:5,offering_id:1,title:'Архив',course:'Базы данных',due_at:'2026-12-17T09:00:00+03:00',access:'history'},
 {id:6,offering_id:2,title:'Контест',course:'Алгоритмы',due_at:'2026-12-25T18:00:00+03:00'}
];
const offerings=[{id:1,course_id:10,title:'Базы данных'},{id:2,course_id:20,title:'Алгоритмы'}];
const schedule={calendar:{anchor_monday:'2026-12-21',anchor_week:'upper'},groups:[{name:'A'}],subgroup:1,entries:[{key:'one',group:'A',subgroup:1,week:'upper',day:'Понедельник',title:'Базы данных',time:'09:00 — 10:30',room:'101'},{key:'wrong',group:'A',subgroup:2,week:'upper',day:'Понедельник',title:'Чужая пара',time:'09:00 — 10:30'}],announcements:[]};

test('study plan requests and followups route before generic advice',()=>{
 assert.equal(studyPlanQuestion(question),true);
 assert.equal(studyPlanQuestion('что делать завтра'),true);
 assert.equal(studyPlanQuestion('а завтра?',{intent:'study-plan'}),true);
 assert.equal(studyPlanQuestion('Объясни план выполнения запроса SELECT'),false);
 assert.equal(studyPlanQuestion('Какие у меня двойки?'),false);
 assert.deepEqual(studyPlanRange(question,now),{from:'2026-12-21',to:'2026-12-27',today:'2026-12-21',tomorrow:'2026-12-22'});
});

test('plan separates overdue actionable tasks, lessons, due dates and booked debt days',()=>{
 const debts=[{id:5,offering_id:1,course:'Базы данных',reason:'SQL',closed:false}];
 const registrations=[{retake_id:50,debt_id:5,offering_id:1,kind:'debt_day',status:'scheduled',starts_at:'2026-12-23T15:00:00+03:00',room:'101',course:'Базы данных',debt_reason:'SQL'}];
 const reply=studyPlanReply(studyPlanRange(question,now),{works,offerings,schedule,debts,registrations},now);
 assert.match(reply.text,/Начни с.*Контрольная по БД/);
 assert.match(reply.text,/Просроченные работы/);
 assert.match(reply.text,/Сегодня[\s\S]*09:00 — 10:30 — Базы данных/);
 assert.match(reply.text,/Завтра[\s\S]*Курсовая/);
 assert.match(reply.text,/Сдача долгов/);
 assert.match(reply.text,/На проверке:\*\* 1/);
 assert.doesNotMatch(reply.text,/Чужая пара|Архив|Принятая/);
 assert.deepEqual(reply.cards.filter(c=>c.href.startsWith('#homework')).map(c=>c.href),['#homework/assessment-1','#homework/assessment-2','#homework/assessment-6']);
 const scoped=studyPlanReply(studyPlanRange(question,now),{works,offerings,schedule,courseId:10},now);
 assert.doesNotMatch(scoped.text,/Контест/);
});
test('tomorrow plan mentions deadlines that must be completed sooner',()=>{
 const dueToday={id:8,offering_id:1,title:'Работа сегодня',course:'Базы данных',due_at:'2026-12-21T20:00:00+03:00'};
 const reply=studyPlanReply(studyPlanRange('что делать завтра',now),{works:[dueToday],offerings,schedule},now);
 assert.match(reply.text,/До начала выбранного периода/);
 assert.equal(reply.cards[0].href,'#homework/assessment-8');
});
