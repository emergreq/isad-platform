import {test} from 'node:test';
import assert from 'node:assert/strict';
import {journalDay,journalMonthCells,shiftJournalMonth,journalClassesOnDay,journalGroupStudents} from '../client/src/attendance-calendar.js';

test('journal calendar uses Monday columns and handles leap years and year boundaries',()=>{
 const december=journalMonthCells('2026-12');
 assert.equal(december.length%7,0);assert.equal(december[0].date,'2026-11-30');
 assert.equal(december.filter(c=>c.inMonth).length,31);
 assert.equal(journalMonthCells('2028-02').filter(c=>c.inMonth).length,29);
 assert.equal(shiftJournalMonth('2026-12',1),'2027-01');assert.equal(shiftJournalMonth('2026-01',-1),'2025-12');
});
test('journal selects the precise Moscow date and offering without falling back to another lesson',()=>{
 const sessions=[{id:1,offering_id:7,starts_at:'2026-12-10T22:30:00Z'},{id:2,offering_id:7,starts_at:'2026-12-11T10:00:00+03:00'},{id:3,offering_id:8,starts_at:'2026-12-11T10:00:00+03:00'}];
 assert.equal(journalDay(sessions[0].starts_at),'2026-12-11');
 assert.deepEqual(journalClassesOnDay(sessions,7,'2026-12-11').map(s=>s.id),[1,2]);
 assert.deepEqual(journalClassesOnDay(sessions,7,'2026-12-12'),[]);
 assert.deepEqual(sessions.map(s=>s.id),[1,2,3]);
});
test('joint lesson roster can be filtered by the actual group on the session date',()=>{
 const students=[{id:1,group_names:['A']},{id:2,group_names:['B']},{id:3,group_names:['A','B']}];
 assert.deepEqual(journalGroupStudents(students,'A').map(s=>s.id),[1,3]);
 assert.deepEqual(journalGroupStudents(students,'B').map(s=>s.id),[2,3]);
 assert.equal(journalGroupStudents(students,'').length,3);
 assert.deepEqual(journalGroupStudents(students,'C'),[]);
});
