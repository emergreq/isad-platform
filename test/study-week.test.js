import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weekRange,moscowToday,shiftWeek,inStudyWeek,workVisibleInWeek} from '../client/src/study-week.js';
test('study week is Monday through Sunday in Moscow, including a UTC boundary',()=>{
 assert.equal(moscowToday('2026-12-13T22:30:00Z'),'2026-12-14');
 assert.deepEqual(weekRange('2026-12-12'),{from:'2026-12-07',to:'2026-12-13'});
 assert.equal(inStudyWeek('2026-12-13T20:59:59Z','2026-12-07'),true);
 assert.equal(inStudyWeek('2026-12-13T21:00:00Z','2026-12-07'),false);
});
test('week navigation crosses month and year boundaries without losing history',()=>{
 assert.equal(shiftWeek('2026-12-28',1),'2027-01-04');assert.equal(shiftWeek('2027-01-04',-1),'2026-12-28');
 assert.equal(inStudyWeek('2026-11-13','2026-11-09'),true);assert.equal(inStudyWeek('2026-11-13','2026-12-07'),false);
 assert.throws(()=>weekRange('2026-02-30'));
});

test('published work stays visible through its deadline week across the year boundary',()=>{
 const due='2026-12-30T23:59:59+03:00',published='2026-12-20T10:00:00+03:00';
 assert.equal(workVisibleInWeek(due,published,'2026-12-07'),false);
 assert.equal(workVisibleInWeek(due,published,'2026-12-14'),true);
 assert.equal(workVisibleInWeek(due,published,'2026-12-21'),true);
 assert.equal(workVisibleInWeek(due,published,'2026-12-28'),true);
 assert.equal(workVisibleInWeek(due,published,'2027-01-04'),false);
 assert.equal(workVisibleInWeek('2026-11-06','2026-12-20','2026-11-02'),true);
});