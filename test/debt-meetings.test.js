import {test} from 'node:test';
import assert from 'node:assert/strict';
import {upcomingDebtMeetings} from '../client/src/debt-meetings.js';

test('upcoming personal meetings include staff assignments and self-booked debt days',()=>{
 const now=Date.parse('2026-12-21T12:00:00+03:00');
 const debts=[{id:1,closed:false},{id:2,closed:false},{id:3,closed:true}];
 const meeting={status:'scheduled',result:null,starts_at:'2026-12-23T12:00:00+03:00'};
 const registrations=[
  {...meeting,retake_id:4,debt_id:1,kind:'retake',registration_method:'staff'},
  {...meeting,retake_id:5,debt_id:2,kind:'debt_day',registration_method:'student',starts_at:'2026-12-21T10:00:00+03:00'},
  {...meeting,retake_id:6,debt_id:1,kind:'retake',status:'cancelled'},
  {...meeting,retake_id:7,debt_id:1,kind:'retake',result:'passed'},
  {...meeting,retake_id:8,debt_id:3,kind:'debt_day'},
  {...meeting,retake_id:9,debt_id:2,kind:'retake',starts_at:'2026-12-20T18:00:00+03:00'},
  {...meeting,retake_id:10,debt_id:2,kind:'debt_day',starts_at:'not-a-date'}
 ];
 assert.deepEqual(upcomingDebtMeetings(registrations,debts,now).map(r=>r.retake_id),[5,4]);
});
