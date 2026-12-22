import test from 'node:test';
import assert from 'node:assert/strict';
import {ruleRoute} from '../server/assistant-intent.js';
import {portalFallback,projectHistoryQuestion,projectHistoryReply,hackathonHistoryQuestion,hackathonHistoryReply} from '../client/src/portal-intent.js';
import {subjectClosureReply,marksReply} from '../client/src/student-tools.js';

test('platform data and academic questions use distinct routes',()=>{
  assert.equal(portalFallback('Где мои оценки?', 'student','results').cards[0].href,'#homework');
  assert.equal(portalFallback('Где на сайте мои уведомления?', 'student','other').cards[0].href,'#notifications');
  assert.equal(portalFallback('Что такое оценка сложности алгоритма?', 'student','materials'),null);
  assert.equal(ruleRoute('Что такое оценка сложности алгоритма?',[]).intent,'materials');
  assert.equal(portalFallback('Объясни JOIN', 'student','materials'),null);
  assert.equal(ruleRoute('План закрытия предмета БД',[{id:2,title:'Базы данных'}]).intent,'requirements');
});
test('project application history opens individual application and keeps all statuses',()=>{
  assert.ok(projectHistoryQuestion('Покажи историю моих заявок в проекты'));
  const rows=[{id:1,project:'ML',role:'Разработчик',status:'rejected'},{id:2,project:'Веб',role:'Дизайнер',status:'accepted'}];
  const reply=projectHistoryReply(rows,'История заявок в проекты');
  assert.equal(reply.cards.length,2);
  assert.equal(reply.cards[0].href,'#projects/applications?application=1');
  assert.equal(projectHistoryReply(rows,'Отклоненные заявки в проекты').cards.length,1);
  assert.ok(hackathonHistoryQuestion('Какие хакатоны были раньше?'));
  assert.equal(hackathonHistoryReply([{title:'Прошедший',starts_on:'2026-12-01'},{title:'Будущий',starts_on:'2027-01-01'},{title:'Демо',starts_on:'2026-12-01',is_demo:true}],'2026-12-22').cards.length,1);
});
test('closing plan includes remaining work, review, deadlines and independent debt with links',()=>{
  const offerings=[{id:1,title:'БД',assessment_type:'graded_credit',completion_conditions:'Курсовая, контрольные'}];
  const rows=[{id:5,offering_id:1,title:'Контрольная',due_at:'2026-12-01T12:00:00Z',result:{decision:'accepted',grade:2}},{id:6,offering_id:1,title:'Курсовая',due_at:'2026-12-25T12:00:00Z',result:{decision:'submitted'}},{id:7,offering_id:1,title:'Принята',result:{decision:'accepted',grade:5}},{id:8,offering_id:2,title:'Другой предмет'}];
  const r=subjectClosureReply(offerings,rows,[{offering_id:1,reason:'Долг',closed:false}],Date.parse('2026-12-22'));
  assert.match(r.cards[0].detail,/Условия преподавателя: Курсовая, контрольные/);
  assert.deepEqual(r.cards.slice(1).map(c=>c.title),['Контрольная','Курсовая','Долг']);
  assert.match(r.cards[1].detail,/Просрочено/);
  assert.match(r.cards[2].detail,/Ожидает проверки/);
  assert.equal(marksReply('Какие мои оценки?',rows).cards[0].href,'#homework/assessment-5');
});
