import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coordinatorReply,coordinatorActions,activeMemberships,uniqueMention} from '../client/src/coordinator-assistant.js';
import {creditHistoryQuestion,creditHistoryReply,creditReviewReply} from '../client/src/achievement-assistant.js';
import {chatSuggestions} from '../client/src/chat-suggestions.js';

test('coordinator opens all administrative workflows without invoking a mutation',()=>{
 const questions={
 transferStudent:'хочу перевести человека из группы в группу',
 endMembership:'удалить человека из группы',
 enrollStudent:'добавить студента в группу',
 newTeacher:'помоги добавить препода',
 assignTeacher:'назначить преподавателю предмет',
 newUser:'добавить пользователя',
 newStudent:'зарегистрировать студента',
 newGroup:'создать группу',
 newCourse:'добавить дисциплину',
 newOffering:'добавить преподавание',
 newCurator:'добавить куратора',
 assignCurator:'назначить куратора группе',
 assignHeadman:'назначить старосту',
 cancelHeadman:'отменить назначение старосты',
 addTeachingGroup:'добавить группу преподавателю',
 jointTeachingGroups:'объединить совместные группы'
 };
 assert.equal(Object.keys(questions).length,Object.keys(coordinatorActions).length);
 for(const [operation,q] of Object.entries(questions)){
  assert.equal(coordinatorReply(q,'coordinator')?.action?.operation,operation,q);
  for(const role of ['teacher','student','headman','curator']){
   const denied=coordinatorReply(q,role);
   assert.equal(denied?.action,undefined,role+' '+q);
   if(['transferStudent','endMembership','enrollStudent'].includes(operation))assert.match(denied.text,/координатор/);
   else assert.equal(denied,null);
  }
 }
 assert.equal(coordinatorReply('Покажи список преподавателей','coordinator').cards[0].href,'#admin/teachers');
 assert.equal(coordinatorReply('Как добавить ДЗ группе?','coordinator'),null);
 assert.equal(coordinatorReply('История заявок на зачёт по хакатонам','coordinator'),null);
 assert.ok(chatSuggestions('перевести',true,false,true).includes('Как перевести студента в другую группу?'));
});
test('membership choices preserve dates and do not guess ambiguous names',()=>{
 const directory={users:[{id:1,role:'student',name:'Иван Петров'},{id:2,role:'student',name:'Иван Иванов'}],memberships:[{user_id:1,group_id:1,starts_on:'2026-09-01'},{user_id:2,group_id:2,starts_on:'2027-01-01'}]};
 assert.equal(activeMemberships(directory,'2026-12-22').length,1);
 assert.equal(uniqueMention('перевести Иван Петров',directory.users,u=>u.name).id,1);
 assert.equal(uniqueMention('перевести Иван',directory.users,u=>u.name),null);
});
test('credit application history includes pending, approved, rejected and requests for clarification',()=>{
 const statuses=['pending','approved','rejected','needs_info'];
 const requests=statuses.map((status,i)=>({id:i+1,student:'Студент',course:'Базы данных',offering_id:1,status,hackathon:'Хакатон',snapshot:{title:'Проект'},requested_scope:'coursework',decision_scope:status==='approved'?'assignment':null,comment:'Комментарий'}));
 const offerings=[{id:1,course_id:4}];
 assert.ok(creditHistoryQuestion('история заявок на зачет по хакатонам'));
 assert.ok(!creditHistoryQuestion('Какие заявки на зачёт подходят?'));
 const reply=creditHistoryReply(requests,offerings,'история заявок',4);
 assert.equal(reply.cards.length,4);
 assert.match(reply.text,/Одобрено: 1/);
 assert.equal(reply.cards[1].href,'#hackathons/credit-2');
 assert.match(reply.cards[1].detail,/Решение: Задание/);
 assert.match(reply.cards[2].detail,/Отклонено/);
 assert.match(reply.cards[3].detail,/Нужно уточнение/);
 assert.equal(creditHistoryReply(requests,offerings,'Отклоненные заявки',4).cards.length,1);
 assert.match(creditHistoryReply(requests,offerings,'История',999).text,/пока нет/);
 assert.equal(creditReviewReply(requests,offerings).cards.length,1);
});