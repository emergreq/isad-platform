import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarCategory,calendarSelection} from '../client/src/calendar-tabs.js';
test('calendar separates exams from controls and assignments from lessons',()=>{
 const items=[{kind:'session',offering_id:1},{kind:'homework',offering_id:1},{kind:'coursework',offering_id:1},{kind:'test',assessment_kind:'exam',offering_id:1},{kind:'test',assessment_kind:'test',offering_id:2},{kind:'deadline',offering_id:1},{kind:'debt_day',offering_id:1}];
 assert.deepEqual(items.map(calendarCategory),['session','homework','coursework','exam','test','homework','other']);
 assert.equal(calendarSelection(items,'test','1').length,0);assert.equal(calendarSelection(items,'exam','1').length,1);assert.equal(calendarSelection(items,'homework').length,2);
});
