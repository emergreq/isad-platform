import test from 'node:test';
import assert from 'node:assert/strict';
import {debtMeetingQuestion,debtMeetingReply} from '../client/src/debt-meeting-assistant.js';

const now=Date.parse('2026-12-21T12:00:00+03:00');
const offerings=[{id:1,course_id:2,title:'Базы данных'}];
const debts=[{id:1,offering_id:1,course:'Базы данных',reason:'Схема',closed:false},{id:2,offering_id:1,reason:'SQL',closed:false},{id:3,offering_id:1,reason:'Закрыта',closed:true}];
const meetings=[{id:10,kind:'debt_day',status:'scheduled',starts_at:'2026-12-23T15:00:00+03:00',room:'203',course:'Базы данных',offering_id:1,capacity:5,booked:1,eligible_debt_ids:[1,2,3]},{id:11,kind:'debt_day',status:'scheduled',starts_at:'2026-12-24T15:00:00+03:00',room:'203',course:'Базы данных',offering_id:1,capacity:1,booked:1,eligible_debt_ids:[2]}];
const registrations=[{retake_id:10,debt_id:1,kind:'debt_day',status:'scheduled',result:null,starts_at:meetings[0].starts_at,room:'203',course:'Базы данных',offering_id:1,registration_method:'student'}];

test('personal debt day question returns actual recorded date and meeting link',()=>{
 const question='я записана на день сдачи долгов когда';
 assert.equal(debtMeetingQuestion(question),true);
 assert.equal(debtMeetingQuestion('а во сколько',{intent:'debt-meetings'}),true);
 assert.equal(debtMeetingQuestion('Мои задолженности'),false);
 const reply=debtMeetingReply(question,{registrations,debts,meetings,offerings},now);
 assert.match(reply.text,/23 декабря/);
 assert.equal(reply.cards.length,1);
 assert.match(reply.cards[0].detail,/Вы записаны/);
 assert.equal(reply.cards[0].href,'#debts/retake-10?subject=course%3A2');
});

test('assistant offers only eligible unbooked debts for future meetings with free places',()=>{
 const reply=debtMeetingReply('Как записаться на сдачу долгов?',{registrations,debts,meetings,offerings},now);
 const bookable=reply.cards.filter(c=>c.booking);
 assert.deepEqual(bookable.map(c=>c.booking),[{retakeId:10,debtId:2}]);
 assert.equal(debtMeetingReply('Когда пересдача?',{registrations,debts,meetings,offerings},now).cards.length,0);
});
