import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarWeek,scheduledJournalSlots,mergeJournalCalendar} from '../server/schedule-calendar.js';
const config={anchor_monday:'2026-12-07',anchor_week:'upper'};
const offering={id:7,course:'Базы данных',group_name:'A',group_names:['A','B']};
const row={group:'A',subgroup:1,week:'upper',day:'Четверг',title:'Базы данных (Практические)',time:'09:00 — 10:30',room:'101'};
test('calendar alternates from the confirmed Monday in both directions',()=>{
 assert.equal(calendarWeek('2026-12-07',config),'upper');assert.equal(calendarWeek('2026-12-13',config),'upper');
 assert.equal(calendarWeek('2026-12-14',config),'lower');assert.equal(calendarWeek('2026-12-06',config),'lower');assert.equal(calendarWeek('2026-12-24',config),'upper');
 assert.equal(calendarWeek('2026-12-11',null),null);
});
test('dated slots preserve distinct groups and subgroups and merge identical shared lessons',()=>{
 const entries=[row,{...row,subgroup:2,room:'102'},{...row,group:'B',time:'11:00 — 12:30'},
  {...row,group:'B'},{...row,title:'Физика'},{...row,week:'lower',day:'Пятница'}];
 const slots=scheduledJournalSlots(entries,offering,'2026-12',config);
 const sameDay=slots.filter(slot=>slot.starts_at.startsWith('2026-12-10'));
 assert.deepEqual(sameDay.map(s=>[s.starts_at.slice(11,16),s.room,s.group_names]),[
  ['09:00','101',['A','B']],['09:00','102',['A']],['11:00','101',['B']],
 ]);
 assert.deepEqual(sameDay[0].schedule_audience,[{group:'A',subgroup:1},{group:'B',subgroup:1}]);
 assert.deepEqual(sameDay[1].schedule_audience,[{group:'A',subgroup:2}]);
 assert.equal(new Set(slots.map(s=>s.slot_key)).size,slots.length);
 assert.equal(scheduledJournalSlots(entries,offering,'2026-12',null).length,0);
 assert.throws(()=>scheduledJournalSlots(entries,offering,'2026-13',config));
});
test('cancelled, moved and manually created journals suppress the original timetable slot',()=>{
 const slots=scheduledJournalSlots([row],offering,'2026-12',config);
 const cancelled={id:1,offering_id:7,starts_at:slots[0].starts_at,schedule_slot_key:slots[0].slot_key,cancelled:true};
 const moved={id:2,offering_id:7,starts_at:'2026-12-25T10:00:00+03:00',original_starts_at:slots[1].starts_at};
 const merged=mergeJournalCalendar([cancelled,moved],slots);assert.equal(merged.length,2);assert.ok(merged.every(s=>!s.scheduled));assert.ok(merged.find(s=>s.id===1).cancelled);
 assert.equal(mergeJournalCalendar([{id:3,starts_at:slots[0].starts_at}],slots).length,2);
});
