import test from 'node:test';
import assert from 'node:assert/strict';
import {curatorQuestion,curatorReply} from '../client/src/curator-assistant.js';
const data={groups:[{id:1,name:'БИВТ-25-6-1'}],students:[{student_id:1,group_id:1,name:'Анна Игнатова',group_name:'БИВТ-25-6-1'},{student_id:2,group_id:1,name:'Ирина Староста',group_name:'БИВТ-25-6-1'}],attendance:[{student_id:1,group_id:1,course:'Базы данных',status:'absent'},{student_id:1,group_id:1,course:'Python',status:'excused'},{student_id:2,group_id:1,course:'Базы данных',status:'present'}],results:[],debts:[{student_id:1,group_id:1,course:'Базы данных'}]};
test('curator sees attendance totals, individual subjects and only students with debts',()=>{
 assert.equal(curatorQuestion('Сколько пропусков?'),'attendance');
 const all=curatorReply('Покажи посещаемость моих групп',data,'attendance');
 assert.match(all.cards[0].detail,/Всего пропусков: 2/);
 assert.match(all.cards[0].detail,/Базы данных: 1/);
 assert.equal(all.cards[0].href,'#curation/attendance?student=1&group=1');
 assert.match(curatorReply('Пропуски Анны Игнатова по БД',data,'attendance').cards[0].detail,/Всего пропусков: 1/);
 assert.equal(curatorReply('Кто должники?',data,'debts').cards.length,1);
 assert.match(curatorReply('Пропуски БИВТ-25-6-2',data,'attendance').text,/не входит/);
 assert.equal(curatorQuestion('как выставить оценки?'),null);
});
