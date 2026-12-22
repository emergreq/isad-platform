import {schedulePeriods} from './schedule-publications.js';
import {pool,transaction} from './db.js';
import {fail,number,json,day,offering} from './mvp-utils.js';
import {calendarMonthRange,scheduledJournalSlots,mergeJournalCalendar,matchJournalSlot} from './schedule-calendar.js';

export async function scheduleCalendarConfig(c=pool){return (await c.query('SELECT anchor_monday::text,anchor_week FROM schedule_calendar_config WHERE id')).rows[0]||null;}
const monthRange=month=>{try{return calendarMonthRange(month);}catch{throw fail(400,'Некорректный месяц');}};
async function getSlots(client, offering, month) {
 const config = await scheduleCalendarConfig(client);
 if (!config) return {config, slots:[]};
 const {from, to} = calendarMonthRange(month);
 const periods = await schedulePeriods(client, from, to);
 const [{names:groups}] = (await client.query('SELECT offering_group_names($1) names',[offering.id])).rows;
 const slots = periods.flatMap((period, index) => {
  const nextStart = periods[index+1]?.effective_from;
  return scheduledJournalSlots(period.entries, {...offering, group_names:groups}, month, config)
   .filter(slot => {
    const date = slot.starts_at.slice(0,10);
    return (!period.effective_from || date >= period.effective_from) && (!nextStart || date < nextStart);
   });
 });
 return {config, slots};
}
export async function journalCalendar(req,u){
 const url=new URL(req.url,'http://localhost'),path=url.pathname;
 if(path==='/api/schedule/calendar'){
  if(req.method==='GET')return scheduleCalendarConfig();
  if(req.method!=='PUT')throw fail(405,'Метод не поддерживается');
  if(u.role!=='coordinator')throw fail(403,'Календарь настраивает координатор');
  const b=await json(req),anchor=day(b.anchor_monday);
  if(new Date(anchor+'T12:00:00Z').getUTCDay()!==1||!['upper','lower'].includes(b.anchor_week))throw fail(400,'Выберите понедельник и тип недели');
  return transaction(async c=>{
   const changed=(await c.query('INSERT INTO schedule_calendar_config(id,anchor_monday,anchor_week,updated_by) VALUES(true,$1,$2,$3) ON CONFLICT(id) DO UPDATE SET anchor_monday=EXCLUDED.anchor_monday,anchor_week=EXCLUDED.anchor_week,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING anchor_monday::text,anchor_week',[anchor,b.anchor_week,u.id])).rows[0];
   await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'schedule',1,'week_anchor',$2)",[u.id,JSON.stringify(changed)]);return changed;
  });
 }
 const match=path.match(/^\/api\/offerings\/(\d+)\/journal-calendar(\/open)?$/);if(!match)return undefined;
 const oid=number(match[1]);
 if(!['teacher','coordinator'].includes(u.role)&&!(u.role==='curator'&&u.can_teach))throw fail(403,'Журнал по расписанию открывает преподаватель');
 if(req.method==='GET'&&!match[2]){
  const o=await offering(u,oid,true),month=url.searchParams.get('month'),range=monthRange(month);
  const {config,slots}=await getSlots(pool,o,month);
  const stored=(await pool.query('SELECT * FROM sessions WHERE offering_id=$1 AND (msk_day(starts_at) BETWEEN $2::date AND $3::date OR msk_day(original_starts_at) BETWEEN $2::date AND $3::date) ORDER BY starts_at,id',[oid,range.from,range.to])).rows;
  return {offering_id:oid,month,config,classes:mergeJournalCalendar(stored,slots)};
 }
 if(req.method!=='POST'||!match[2])throw fail(405,'Метод не поддерживается');
 const b=await json(req);monthRange(b.month);
 if(typeof b.slot_key!=='string'||b.slot_key.length>2000)throw fail(400,'Выберите занятие из расписания');
 return transaction(async c=>{
  await c.query('SELECT pg_advisory_xact_lock_shared(882416)');
  await c.query('SELECT pg_advisory_xact_lock(90211,$1::integer)',[oid]);
  await c.query('SELECT id FROM offerings WHERE id=$1 FOR UPDATE',[oid]);
  const o=await offering(u,oid,true,c);
  const bound=(await c.query('SELECT * FROM sessions WHERE offering_id=$1 AND schedule_slot_key=$2',[oid,b.slot_key])).rows[0];if(bound)return bound;
  const {slots}=await getSlots(c,o,b.month),slot=slots.find(s=>s.slot_key===b.slot_key);
  if(!slot)throw fail(409,'Расписание изменилось. Обновите календарь');
  const existing=(await c.query('SELECT * FROM sessions WHERE offering_id=$1 AND (starts_at=$2::timestamptz OR original_starts_at=$2::timestamptz) ORDER BY id FOR UPDATE',[oid,slot.starts_at])).rows;
  const compatible = existing.filter(session => matchJournalSlot(session, slots)?.slot_key === slot.slot_key);
  if (compatible.length > 1) throw fail(409,'Найдено несколько подходящих журналов. Выберите сохранённое занятие.');
  if (compatible.length === 1) {
   const [bound] = (await c.query(
    'UPDATE sessions SET schedule_slot_key=$2,schedule_audience=$3 WHERE id=$1 RETURNING *',
    [compatible[0].id, slot.slot_key, JSON.stringify(slot.schedule_audience)],
   )).rows;
   return bound;
  }
  const [created] = (await c.query(
   `INSERT INTO sessions(offering_id,title,starts_at,room,schedule_slot_key,schedule_audience)
    VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
   [oid,slot.title,slot.starts_at,slot.room,slot.slot_key,JSON.stringify(slot.schedule_audience)],
  )).rows;
  await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'session',$2,'open_scheduled_journal',$3)",[u.id,created.id,JSON.stringify({slot_key:slot.slot_key})]);
  return created;
 });
}
