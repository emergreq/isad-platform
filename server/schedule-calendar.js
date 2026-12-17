import {courseKey} from './schedule-links.js';
const weekdays=['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'];
export function calendarWeek(date,config){
 if(!config?.anchor_monday)return null;
 const monday=new Date(date+'T12:00:00Z');monday.setUTCDate(monday.getUTCDate()-((monday.getUTCDay()+6)%7));
 const offset=Math.round((monday.getTime()-Date.parse(config.anchor_monday+'T12:00:00Z'))/604800000);
 return Math.abs(offset)%2===0?config.anchor_week:config.anchor_week==='upper'?'lower':'upper';
}
export function calendarMonthRange(month){
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||''))throw Error('Некорректный месяц');
 const [year,m]=month.split('-').map(Number);
 return {from:month+'-01',to:new Date(Date.UTC(year,m,0)).toISOString().slice(0,10)};
}
export function scheduledJournalSlots(entries, offering, month, config) {
 const {from, to} = calendarMonthRange(month);
 if (!config) return [];

 const groupNames = offering.group_names || [offering.group_name];
 const course = courseKey(offering.course || offering.title);
 const relevant = entries.filter(entry => groupNames.includes(entry.group) && courseKey(entry.title) === course);
 const fallbackGroup = relevant.some(entry => entry.group === offering.group_name)
  ? offering.group_name : groupNames.find(group => relevant.some(entry => entry.group === group));
 const fallback = relevant.filter(entry => entry.group === fallbackGroup);
 const source = groupNames.flatMap(group => {
  const own = relevant.filter(entry => entry.group === group);
  return own.length ? own : fallback.map(entry => ({...entry, group}));
 });

 const slots = new Map();
 for (let day = 1; day <= Number(to.slice(-2)); day++) {
  const date = from.slice(0, 8) + String(day).padStart(2, '0');
  const weekday = weekdays[new Date(date + 'T12:00:00Z').getUTCDay()];
  const week = calendarWeek(date, config);
  for (const entry of source) {
   if (entry.week !== week || String(entry.day).toLocaleLowerCase('ru') !== weekday) continue;
   const [start, end = ''] = String(entry.time).split(/\s*[—–]\s*/);
   if (!/^\d{2}:\d{2}$/.test(start)) continue;
   const room = String(entry.room || '').trim();
   const title = entry.title.trim().toLocaleLowerCase('ru');
   const identity = [offering.id, date, start, title];
   const placeAndTime = [...identity, end, room.toLocaleLowerCase('ru')];
   const key = JSON.stringify(placeAndTime);

   if (!slots.has(key)) {
    slots.set(key, {
     placeAndTime,
     legacy_slot_key: JSON.stringify(identity),
     scheduled: true,
     offering_id: offering.id,
     title: entry.title,
     starts_at: date + 'T' + start + ':00+03:00',
     room,
     cancelled: false,
     schedule_audience: [],
    });
   }
   const audience = slots.get(key).schedule_audience;
   const subgroup = entry.subgroup == null ? null : Number(entry.subgroup);
   if (!audience.some(item => item.group === entry.group && item.subgroup === subgroup)) {
    audience.push({group: entry.group, subgroup});
   }
  }
 }

 return [...slots.values()].map(({placeAndTime, ...slot}) => {
  slot.schedule_audience.sort((a,b) => a.group.localeCompare(b.group, 'ru') || a.subgroup - b.subgroup);
  const participants = slot.schedule_audience.map(item => [item.group, item.subgroup]);
  const slotKey = JSON.stringify([...placeAndTime, participants]);
  return {
   ...slot,
   id: 'scheduled:' + slotKey,
   slot_key: slotKey,
   group_names: [...new Set(slot.schedule_audience.map(item => item.group))],
  };
 }).sort((a,b) => a.starts_at.localeCompare(b.starts_at) || a.slot_key.localeCompare(b.slot_key));
}

export function matchJournalSlot(session, slots) {
 const exact = slots.find(slot => slot.slot_key === session.schedule_slot_key);
 if (exact) return exact;

 const room = String(session.room || '').trim().toLocaleLowerCase('ru');
 const original = Date.parse(session.original_starts_at ?? session.starts_at);
 const candidates = slots.filter(slot => {
  if (session.schedule_slot_key && slot.legacy_slot_key !== session.schedule_slot_key) return false;
  if (!session.schedule_slot_key && Date.parse(slot.starts_at) !== original) return false;
  return !room || !slot.room || room === slot.room.toLocaleLowerCase('ru');
 });
 // A historical journal without a distinct slot can be reused only when the match is unique.
 return candidates.length === 1 ? candidates[0] : undefined;
}

export function mergeJournalCalendar(stored, slots) {
 const claimed = new Set();
 const saved = stored.map(session => {
  const match = matchJournalSlot(session, slots);
  if (!match) return session;
  claimed.add(match.slot_key);
  return session.schedule_audience ? session : {...session, schedule_audience:match.schedule_audience};
 });
 return [...saved, ...slots.filter(slot => !claimed.has(slot.slot_key))]
  .sort((a,b) => new Date(a.starts_at) - new Date(b.starts_at));
}
