import {createHash} from 'node:crypto';
import {transaction} from './db.js';
import {activeSchedule} from './schedule-publications.js';
import {scheduledJournalSlots,matchJournalSlot} from './schedule-calendar.js';
import {scheduleCalendarConfig} from './journal-calendar.js';
import {moveSession} from './reschedule.js';
import {day,fail} from './mvp-utils.js';

function shiftDate(date, offset) {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

function weekBounds(date) {
  const weekday = new Date(date + 'T12:00:00Z').getUTCDay() || 7;
  const from = shiftDate(date, 1 - weekday);
  return [from, shiftDate(from, 6)];
}

const sameTime = (a, b) => Date.parse(a) === Date.parse(b);

async function reviewPublication(client, preview, effectiveFrom) {
  const config = await scheduleCalendarConfig(client);
  if (!config) return [];
  const previous = await activeSchedule(client, effectiveFrom);
  const {rows:[{next_start: nextStart}]} = await client.query(
    `SELECT min(effective_from)::text AS next_start FROM schedule_imports
     WHERE published_at IS NOT NULL AND effective_from > $1::date`,
    [effectiveFrom],
  );
  const {rows:[{now}] } = await client.query('SELECT now()');
  const {rows:sessions} = await client.query(
    `SELECT s.*, c.title AS course, g.name AS group_name, offering_group_names(o.id) AS group_names,
            msk_day(COALESCE(s.original_starts_at,s.starts_at))::text AS original_day,
            EXISTS(SELECT 1 FROM homework h WHERE h.session_id=s.id) AS has_homework,
            EXISTS(SELECT 1 FROM attendance a WHERE a.session_id=s.id) AS has_attendance
     FROM sessions s JOIN offerings o ON o.id=s.offering_id
     JOIN courses c ON c.id=o.course_id JOIN groups g ON g.id=o.group_id
     WHERE (msk_day(s.starts_at) >= $1::date OR msk_day(s.original_starts_at) >= $1::date)
       AND ($2::date IS NULL OR msk_day(s.starts_at) < $2::date OR msk_day(s.original_starts_at) < $2::date)
     ORDER BY s.id FOR UPDATE OF s`,
    [effectiveFrom, nextStart],
  );
  const templates = new Map();
  function slots(version, session, month) {
    const key = JSON.stringify([version?.id ?? null, session.offering_id, month]);
    if (!templates.has(key)) {
      templates.set(key, scheduledJournalSlots(version?.entries || [], {
        id: session.offering_id,
        course: session.course,
        group_name: session.group_name,
        group_names: session.group_names,
      }, month, config));
    }
    return templates.get(key);
  }

  const conflicts = [];
  for (const session of sessions) {
    const date = session.original_day;
    if (date < effectiveFrom || (nextStart && date >= nextStart)) continue;
    if (new Date(session.starts_at) < now) continue;
    const month = date.slice(0, 7);
    const oldSlot = matchJournalSlot(session, slots(previous, session, month));
    // An unlinked extra lesson is independent of the timetable.
    if (!oldSlot && !session.schedule_slot_key) continue;

    const currentSlot = slots(preview, session, month).find(item =>
      item.slot_key === (oldSlot?.slot_key ?? session.schedule_slot_key),
    );
    if (currentSlot && (session.cancelled || session.rescheduled_at ||
        (currentSlot.room || '') === (oldSlot?.room ?? session.room ?? ''))) continue;

    const [weekStart, weekEnd] = weekBounds(date);
    const months = [...new Set([weekStart.slice(0, 7), weekEnd.slice(0, 7)])];
    const candidates = session.cancelled ? [] : months.flatMap(m => slots(preview, session, m))
      .filter(item => {
        const candidateDate = item.starts_at.slice(0, 10);
        return new Date(item.starts_at) >= now
          && candidateDate >= weekStart && candidateDate <= weekEnd
          && candidateDate >= effectiveFrom && (!nextStart || candidateDate < nextStart)
          && !sessions.some(other => other.id !== session.id && other.offering_id === session.offering_id
            && (other.schedule_slot_key === item.slot_key || (
              (sameTime(other.starts_at, item.starts_at) || sameTime(other.original_starts_at, item.starts_at))
              && (!other.schedule_audience || other.schedule_audience.some(participant =>
                item.schedule_audience.some(target => target.group === participant.group &&
                  (target.subgroup === participant.subgroup || target.subgroup === null || participant.subgroup === null))
              ))
            )));
      })
      .map(({slot_key, starts_at, room, title, schedule_audience}) => ({slot_key, starts_at, room, title, schedule_audience}));

    conflicts.push({session, candidates});
  }
  return conflicts;
}

function exportConflict({session, candidates}) {
  const {id, offering_id, title, starts_at, original_starts_at, room, course, group_names,
    has_homework, has_attendance, cancelled} = session;
  return {id, offering_id, title, starts_at, original_starts_at, room, course, group_names,
    has_homework, has_attendance, cancelled, candidates};
}

export async function publishSchedule(previewId, actor, body) {
  const requested = body.effective_from == null ? null : day(body.effective_from);
  return transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(882416)');
    const {rows:[preview]} = await client.query(
      'SELECT id,checksum,entries,published_at,effective_from::text FROM schedule_imports WHERE id=$1',
      [previewId],
    );
    if (!preview) throw fail(404, 'Предпросмотр не найден');
    if (preview.published_at) {
      if (requested && requested !== preview.effective_from) {
        throw fail(409, 'Эта версия уже опубликована. Создайте новый предпросмотр.');
      }
      return {id:preview.id, effective_from:preview.effective_from, unchanged:true};
    }

    const {rows:[{today}]} = await client.query('SELECT msk_today()::text AS today');
    const effectiveFrom = requested ?? today;
    if (effectiveFrom < today) throw fail(400, 'Выберите сегодняшнюю или будущую дату');

    const {rows:[sameDate]} = await client.query(
      `SELECT id,checksum FROM schedule_imports
       WHERE effective_from=$1 AND published_at IS NOT NULL
       ORDER BY published_at DESC,id DESC LIMIT 1`,
      [effectiveFrom],
    );
    if (sameDate?.checksum === preview.checksum) {
      return {id:sameDate.id, effective_from:effectiveFrom, unchanged:true};
    }

    const conflicts = await reviewPublication(client, preview, effectiveFrom);
    const visible = conflicts.map(exportConflict);
    const token = createHash('sha256')
      .update(JSON.stringify([preview.id, preview.checksum, effectiveFrom, visible])).digest('hex');
    const review = {effective_from:effectiveFrom, conflicts:visible, review_token:token};
    if (body.review === true) return review;
    if (conflicts.length && body.review_token !== token) {
      throw fail(409, 'Проверьте расхождения в расписании перед публикацией. Список мог измениться.');
    }
    if (body.review_token && body.review_token !== token) {
      throw fail(409, 'Список расхождений изменился. Проверьте расписание ещё раз.');
    }

    const decisions = body.decisions ?? {};
    if (!decisions || Array.isArray(decisions) || typeof decisions !== 'object') {
      throw fail(400, 'Проверьте решения по занятиям');
    }
    const selected = new Set();
    for (const {session,candidates} of conflicts) {
      const decision = decisions[session.id];
      if (decision === 'keep') continue;
      const slot = candidates.find(item => item.slot_key === decision);
      if (!slot) throw fail(400, 'Выберите решение для каждого занятия');
      if (selected.has(slot.slot_key)) throw fail(409, 'Одна пара из расписания выбрана дважды');
      selected.add(slot.slot_key);
      await moveSession(client, session, actor, slot.starts_at, 'Обновление расписания');
      await client.query('UPDATE sessions SET schedule_slot_key=$2, room=$3, schedule_audience=$4 WHERE id=$1',
        [session.id, slot.slot_key, slot.room, JSON.stringify(slot.schedule_audience)]);
    }

    await client.query(
      'UPDATE schedule_imports SET published_at=clock_timestamp(),effective_from=$2 WHERE id=$1',
      [preview.id, effectiveFrom],
    );
    await client.query(
      `INSERT INTO audit_events(actor_id,object_type,object_id,action,detail)
       VALUES($1,'schedule',$2,'publish',$3)`,
      [actor, preview.id, JSON.stringify({effective_from:effectiveFrom, decisions})],
    );
    return {id:preview.id, effective_from:effectiveFrom, ok:true};
  });
}
