import { publishSchedule } from "./schedule-reconciliation.js";
import { activeSchedule } from "./schedule-publications.js";
import { captureMaterialVersion } from "./material-versions.js";
import ExcelJS from "exceljs";
import {instant,notify} from './mvp-utils.js';
import {assessmentSubmissionFormat,contestUrl} from './contest-submission.js';
import {moveSession} from './reschedule.js';
import { pool, transaction } from "./db.js";
import { hashPassword } from "./security.js";
import { fetchSchedule, SOURCE_URL } from "./schedule.js";
export const NO_ROUTE = Symbol("no-route");
const error = (status, message) =>
  Object.assign(new Error(message), { status });
const id = (x) => {
  const v = Number(x);
  if (!Number.isSafeInteger(v) || v < 1)
    throw error(400, "Некорректный идентификатор");
  return v;
};
const text = (x, max = 4000) => {
  if (typeof x !== "string" || !x.trim() || x.length > max)
    throw error(400, "Заполните обязательные поля");
  return x.trim();
};
const date = (x) => {
  if (
    typeof x !== "string" ||
    !/^\d{4}-\d{2}-\d{2}/.test(x) ||
    !Number.isFinite(Date.parse(x)) ||
    new Date(x.slice(0, 10) + "T00:00:00Z").toISOString().slice(0, 10) !==
      x.slice(0, 10)
  )
    throw error(400, "Некорректная дата");
  return x;
};
const day = (x) => {
  date(x);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x))
    throw error(400, "Нужна дата без времени");
  return x;
};
const url = (x) => {
  try {
    const u = new URL(x);
    if (!["https:", "http:"].includes(u.protocol)) throw 0;
    return u.href;
  } catch {
    throw error(400, "Нужна ссылка http или https");
  }
};
const admin = (u) => {
  if (u.role !== "coordinator")
    throw error(403, "Действие доступно координатору");
};
const staff = (u) => {
  if (!["teacher", "coordinator"].includes(u.role) && !(u.role==="curator" && u.can_teach))
    throw error(403, "Действие доступно преподавателю");
};
const rows = async (sql, args = [], c = pool) =>
  (await c.query(sql, args)).rows;
// Оба пути записи сначала блокируют выбранные долги через FOR UPDATE.
async function ensureNoActiveRegistration(c, debtIds) {
  const active = await rows(
    `SELECT 1 FROM retake_registrations x
     JOIN retakes r ON r.id = x.retake_id
     WHERE x.debt_id = ANY($1::int[])
       AND x.result IS NULL AND r.status = 'scheduled'
       AND (r.kind <> 'debt_day' OR msk_day(r.starts_at) >= msk_today())
     LIMIT 1`,
    [debtIds], c,
  );
  if (active.length) throw error(409, "По этому долгу уже есть запись на сдачу");
}

async function offering(u, value, c = pool) {
  staff(u);
  const o = (
    await rows(
      "SELECT * FROM offerings WHERE id=$1 AND (teacher_id=$2 OR $3='coordinator')",
      [id(value), u.id, u.role],
      c,
    )
  )[0];
  if (!o) throw error(404, "Преподавание не найдено");
  return o;
}
async function session(u, value, mode = "read", c = pool) {
  const s = (
    await rows(
      "SELECT s.*,o.group_id,o.teacher_id FROM sessions s JOIN offerings o ON o.id=s.offering_id WHERE s.id=$1",
      [id(value)],
      c,
    )
  )[0];
  if (!s) throw error(404, "Занятие не найдено");
  if (
    u.role === "coordinator" ||
    (["teacher","curator"].includes(u.role) && s.teacher_id === u.id)
  )
    return s;
  if (mode === "write" && u.role !== "headman")
    throw error(403, "Нет прав на журнал");
  const table = mode === "write" ? "headman_assignments" : "memberships";
  const a = await rows(
    `SELECT 1 FROM ${table} WHERE user_id=$1 AND offering_has_group($2,group_id) AND starts_on<=($3::timestamptz AT TIME ZONE 'Europe/Moscow')::date AND (ends_on IS NULL OR ends_on>=($3::timestamptz AT TIME ZONE 'Europe/Moscow')::date)`,
    [u.id, s.offering_id, s.starts_at],
    c,
  );
  if (!a.length) throw error(403, "Нет доступа к занятию");
  return s;
}
async function roster(s, c = pool, actor = null) {
  return rows(
    "SELECT u.id,u.name,array_agg(DISTINCT m.group_id ORDER BY m.group_id) group_ids,array_agg(DISTINCT g.name ORDER BY g.name) group_names FROM memberships m JOIN users u ON u.id=m.user_id JOIN groups g ON g.id=m.group_id WHERE offering_has_group($1,m.group_id) AND ($3::integer IS NULL OR EXISTS(SELECT 1 FROM headman_assignments ha WHERE ha.user_id=$3 AND ha.group_id=m.group_id AND ha.starts_on<=($2::timestamptz AT TIME ZONE 'Europe/Moscow')::date AND (ha.ends_on IS NULL OR ha.ends_on>=($2::timestamptz AT TIME ZONE 'Europe/Moscow')::date))) AND u.role IN ('student','headman') AND m.starts_on<=($2::timestamptz AT TIME ZONE 'Europe/Moscow')::date AND (m.ends_on IS NULL OR m.ends_on>=($2::timestamptz AT TIME ZONE 'Europe/Moscow')::date) GROUP BY u.id,u.name ORDER BY u.name,u.id",
    [s.offering_id, s.starts_at, actor?.role==='headman'?actor.id:null],
    c,
  );
}
async function json(req) {
  let b = "";
  for await (const chunk of req) {
    b += chunk;
    if (Buffer.byteLength(b) > 65536)
      throw error(413, "Слишком большой запрос");
  }
  try {
    const v = JSON.parse(b || "{}");
    if (!v || Array.isArray(v) || typeof v !== "object") throw 0;
    return v;
  } catch {
    throw error(400, "Некорректный запрос");
  }
}
async function endMembership(c, userId, groupId, start, end) {
  let r;
  try {
    r = await c.query(
      "UPDATE memberships SET ends_on=$1 WHERE user_id=$2 AND group_id=$3 AND starts_on=$4 RETURNING *",
      [end, userId, groupId, start],
    );
  } catch (e) {
    if (e.constraint === "memberships_no_overlapping_periods") {
      throw error(409, "Новый срок пересекается с другим членством студента");
    }
    throw e;
  }
  if (!r.rowCount) throw error(404, "Членство не найдено");
  const uncovered = await rows(
    `SELECT a.id, a.starts_on > $3::date AS future
     FROM headman_assignments a
     WHERE a.user_id = $1 AND a.group_id = $2
       AND NOT EXISTS (
         SELECT 1 FROM memberships m
         WHERE m.user_id = a.user_id AND m.group_id = a.group_id
           AND daterange(m.starts_on, m.ends_on, '[]')
               @> daterange(a.starts_on, a.ends_on, '[]')
       )`,
    [userId, groupId, end],
    c,
  );
  if (uncovered.some((assignment) => assignment.future)) {
    throw error(409, "Сначала отмените будущее назначение старосты в этой группе");
  }
  if (uncovered.length) {
    await c.query(
      "UPDATE headman_assignments SET ends_on=$1 WHERE id=ANY($2::int[])",
      [end, uncovered.map((assignment) => assignment.id)],
    );
  }

  return r.rows[0];
}

export async function features(req, res, u) {
  const location = new URL(req.url, "http://localhost"),
    p = location.pathname,
    method = req.method;
  const match = (re) => p.match(re);
  let m;
  if (method === "GET" && p === "/api/offerings")
    return rows(
      `SELECT o.*,c.title,g.name group_name,offering_group_names(o.id) group_names,(SELECT name FROM users WHERE id=o.teacher_id) teacher_name FROM offerings o JOIN courses c ON c.id=o.course_id JOIN groups g ON g.id=o.group_id WHERE $2='coordinator' OR o.teacher_id=$1 OR EXISTS(SELECT 1 FROM memberships m WHERE offering_has_group(o.id,m.group_id) AND m.user_id=$1 AND m.starts_on<=CURRENT_DATE AND (m.ends_on IS NULL OR m.ends_on>=CURRENT_DATE)) ORDER BY c.title`,
      [u.id, u.role],
    );
  if (method === "GET" && p === "/api/directory") {
    admin(u);
    return {
      groups: await rows("SELECT * FROM groups ORDER BY name"),
      courses: await rows("SELECT * FROM courses ORDER BY title"),
      users: await rows("SELECT id,name,email,role FROM users WHERE disabled_at IS NULL ORDER BY name"),
      memberships: await rows("SELECT * FROM memberships"),
      headmen: await rows(
        "SELECT id, user_id, group_id, starts_on::text, ends_on::text FROM headman_assignments ORDER BY starts_on, id",
      ),
    };
  }
  if (method === "POST" && p === "/api/groups") {
    admin(u);
    const b = await json(req);
    return (
      await rows("INSERT INTO groups(name) VALUES($1) RETURNING *", [
        text(b.name, 100),
      ])
    )[0];
  }
  if (method === "POST" && p === "/api/users") {
    admin(u);
    const b = await json(req);
    if (!["student", "headman", "teacher", "coordinator", "curator"].includes(b.role))
      throw error(400, "Некорректная роль");
    if (!/^\S+@\S+\.\S+$/.test(b.email || ""))
      throw error(400, "Некорректная почта");
    if (
      typeof b.password !== "string" ||
      b.password.length < 12 ||
      b.password.length > 128
    )
      throw error(400, "Пароль должен содержать 12–128 символов");
    return (
      await rows(
        "INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,$4) RETURNING id,name,email,role",
        [
          text(b.name, 150),
          b.email.toLowerCase(),
          await hashPassword(b.password),
          b.role,
        ],
      )
    )[0];
  }
  if (method === "POST" && p === "/api/memberships") {
    admin(u);
    const b = await json(req);
    if (
      !(
        await rows(
          "SELECT 1 FROM users WHERE id=$1 AND role IN ('student','headman')",
          [id(b.user_id)],
        )
      ).length
    )
      throw error(400, "Нужен студент или староста");
    return transaction(async (c) => {
      await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        id(b.user_id),
      ]);
      const end = b.ends_on ? day(b.ends_on) : null,
        start = day(b.starts_on);
      if (end && end < start) throw error(400, "Конец периода раньше начала");
      if (
        (
          await rows(
            "SELECT 1 FROM memberships WHERE user_id=$1 AND daterange(starts_on,COALESCE(ends_on,'infinity'::date),'[]') && daterange($2::date,COALESCE($3::date,'infinity'::date),'[]')",
            [b.user_id, start, end],
            c,
          )
        ).length
      )
        throw error(409, "Периоды членства пересекаются");
      return (
        await rows(
          "INSERT INTO memberships(user_id,group_id,starts_on,ends_on) VALUES($1,$2,$3,$4) RETURNING *",
          [b.user_id, id(b.group_id), start, end],
          c,
        )
      )[0];
    });
  }
  if (method === "POST" && p === "/api/headmen") {
    admin(u);
    const b = await json(req);
    const userId = id(b.user_id);
    const groupId = id(b.group_id);
    const start = day(b.starts_on);
    const end = b.ends_on ? day(b.ends_on) : null;
    const replaceId = b.replace_assignment_id == null ? null : id(b.replace_assignment_id);
    if (end && end < start) throw error(400, "Конец периода раньше начала");

    return transaction(async (c) => {
      const [group] = await rows("SELECT id FROM groups WHERE id=$1 FOR NO KEY UPDATE", [groupId], c);
      if (!group) throw error(404, "Группа не найдена");
      const [user] = await rows("SELECT id FROM users WHERE id=$1 AND role IN ('student','headman') AND disabled_at IS NULL", [userId], c);
      if (!user) throw error(400, "Выберите действующего студента");
      const [membership] = await rows(
        `SELECT 1 FROM memberships
         WHERE user_id=$1 AND group_id=$2
           AND daterange(starts_on, ends_on, '[]') @> daterange($3::date, $4::date, '[]')`,
        [userId, groupId, start, end], c,
      );
      if (!membership) throw error(400, "Назначение должно входить в период членства в группе");

      const [previous] = await rows(
        `SELECT id, user_id, starts_on::text AS starts_on, ends_on::text AS ends_on
         FROM headman_assignments
         WHERE group_id=$1 AND daterange(starts_on, ends_on, '[]') @> $2::date
         FOR UPDATE`,
        [groupId, start], c,
      );
      if ((previous?.id ?? null) !== replaceId) {
        throw error(409, "Назначение изменилось или замена не подтверждена. Обновите список старост.");
      }
      if (previous?.starts_on === start) {
        throw error(409, "Назначение уже начинается в этот день. Если оно ещё не вступило в силу, отмените его и назначьте нового старосту.");
      }
      const [later] = await rows(
        `SELECT id FROM headman_assignments
         WHERE group_id=$1 AND starts_on > $2::date
           AND ($3::date IS NULL OR starts_on <= $3::date)
         LIMIT 1`,
        [groupId, start, end], c,
      );
      if (later) {
        throw error(409, "Период пересекается с будущим назначением. Укажите дату окончания или отмените будущее назначение.");
      }
      if (previous) {
        await c.query("UPDATE headman_assignments SET ends_on=$1::date - 1 WHERE id=$2", [start, previous.id]);
      }
      const [created] = await rows(
        "INSERT INTO headman_assignments(user_id,group_id,starts_on,ends_on) VALUES($1,$2,$3,$4) RETURNING *",
        [userId, groupId, start, end], c,
      );
      await c.query(
        "INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'group',$2,'assign_headman',$3)",
        [u.id, groupId, JSON.stringify({previous: previous ?? null, assignment: created})],
      );
      await c.query(
        "INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,'Вас назначили старостой',$3,'profile',$4)",
        [userId, "headman:" + created.id, "Начало полномочий: " + start, userId],
      );
      return created;
    });
  }
  if (method === "DELETE" && (m = match(/^\/api\/headmen\/(\d+)$/))) {
    admin(u);
    const assignmentId = id(m[1]);
    return transaction(async (c) => {
      const [assignment] = await rows(
        "SELECT group_id FROM headman_assignments WHERE id=$1", [assignmentId], c,
      );
      if (!assignment) throw error(404, "Назначение не найдено");
      await c.query("SELECT id FROM groups WHERE id=$1 FOR NO KEY UPDATE", [assignment.group_id]);
      const result = await c.query(
        `DELETE FROM headman_assignments
         WHERE id=$1 AND starts_on > (clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date
         RETURNING *`,
        [assignmentId],
      );
      if (!result.rowCount) throw error(409, "Отменить можно только будущее назначение");
      await c.query(
        "INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'group',$2,'cancel_headman',$3)",
        [u.id, assignment.group_id, JSON.stringify(result.rows[0])],
      );
      return { ok: true };
    });
  }
  if (method === "POST" && p === "/api/memberships/transfer") {
    admin(u);
    const b = await json(req);
    const userId = id(b.user_id);
    const from = id(b.group_id);
    const to = id(b.target_group_id);
    const start = day(b.starts_on);
    const transferOn = day(b.transfer_on);
    if (from === to) throw error(400, "Выберите другую группу");
    if (transferOn <= start) throw error(400, "Перевод должен быть позже начала членства");

    return transaction(async (c) => {
      const [student] = await rows(
        "SELECT id FROM users WHERE id=$1 AND role IN ('student','headman') AND disabled_at IS NULL FOR UPDATE",
        [userId], c,
      );
      if (!student) throw error(404, "Действующий студент не найден");
      const [source] = await rows(
        `SELECT * FROM memberships
         WHERE user_id=$1 AND group_id=$2 AND starts_on=$3
           AND msk_today() <@ daterange(starts_on, ends_on, '[]')
           AND $4::date >= msk_today()
           AND (ends_on IS NULL OR ends_on >= $4::date-1)`,
        [userId, from, start, transferOn], c,
      );
      if (!source) throw error(409, "Выберите действующее членство и дату перевода без разрыва между группами");
      if (!(await rows("SELECT 1 FROM groups WHERE id=$1", [to], c)).length) {
        throw error(404, "Новая группа не найдена");
      }
      const [conflict] = await rows(
        `SELECT 1 FROM memberships
         WHERE user_id=$1 AND (group_id, starts_on) <> ($2::int, $3::date)
           AND daterange(starts_on, ends_on, '[]') && daterange($4::date, NULL, '[]')`,
        [userId, from, start, transferOn], c,
      );
      if (conflict) throw error(409, "С этой даты у студента уже есть другое членство");
      const [{last_day: lastDay}] = await rows("SELECT ($1::date - 1)::text AS last_day", [transferOn], c);
      const ended = await endMembership(c, userId, from, start, lastDay);
      const [created] = await rows(
        "INSERT INTO memberships(user_id, group_id, starts_on) VALUES($1,$2,$3) RETURNING *",
        [userId, to, transferOn], c,
      );
      await c.query(
        "INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'membership',$2,'transfer',$3)",
        [u.id, userId, JSON.stringify({before: source, ended, created})],
      );
      return {ended, created};
    });
  }
  if (method === "POST" && p === "/api/memberships/end") {
    admin(u);
    const b = await json(req),
      end = day(b.ends_on),
      start = day(b.starts_on);
    if (end < start) throw error(400, "Конец периода раньше начала");
    return transaction(async (c) => {
      await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        id(b.user_id),
      ]);
      return endMembership(c, id(b.user_id), id(b.group_id), start, end);
    });
  }
  if (method === "POST" && p === "/api/courses") {
    staff(u);
    const b = await json(req);
    return (
      await rows("INSERT INTO courses(title) VALUES($1) RETURNING *", [
        text(b.title, 200),
      ])
    )[0];
  }
  if (method === "POST" && p === "/api/offerings") {
    admin(u);
    const b = await json(req);
    if (
      !(
        await rows("SELECT 1 FROM users WHERE id=$1 AND role IN ('teacher','curator') AND disabled_at IS NULL", [
          id(b.teacher_id),
        ])
      ).length
    )
      throw error(400, "Нужен преподаватель");
    return (
      await rows(
        "INSERT INTO offerings(course_id,teacher_id,group_id,semester) VALUES($1,$2,$3,$4) RETURNING *",
        [id(b.course_id), b.teacher_id, id(b.group_id), text(b.semester, 100)],
      )
    )[0];
  }
  if (method === "POST" && (m = match(/^\/api\/offerings\/(\d+)\/teacher$/))) {
    admin(u);
    const b = await json(req), teacherId = id(b.teacher_id), offeringId = id(m[1]);
    return transaction(async c => {
      const teacher = (await rows("SELECT id FROM users WHERE id=$1 AND role IN ('teacher','curator') AND disabled_at IS NULL FOR UPDATE", [teacherId], c))[0];
      if (!teacher) throw error(400, "Выберите действующего преподавателя");
      const previous = (await rows('SELECT * FROM offerings WHERE id=$1 FOR UPDATE', [offeringId], c))[0];
      if (!previous) throw error(404, "Преподавание не найдено");
      if (previous.teacher_id === teacherId) return previous;
      const changed = (await rows('UPDATE offerings SET teacher_id=$2 WHERE id=$1 RETURNING *', [offeringId, teacherId], c))[0];
      await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'offering',$2,'assign_teacher',$3)", [u.id, offeringId, JSON.stringify({previous_teacher_id:previous.teacher_id, teacher_id:teacherId})]);
      await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) SELECT $1,$2,'Вам назначен предмет',c.title,'profile',$3::integer FROM courses c WHERE c.id=$4", [teacherId, `teacher-assignment:${offeringId}:${Date.now()}`, offeringId, previous.course_id]);
      return changed;
    });
  }
  if (method === "POST" && p === "/api/sessions") {
    const b = await json(req);
    return transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock_shared(882416)");
      const o = await offering(u, b.offering_id, c);
      const [created] = await rows(
        "INSERT INTO sessions(offering_id,title,starts_at,room) VALUES($1,$2,$3,$4) RETURNING *",
        [o.id, text(b.title, 200), date(b.starts_at), String(b.room || "").slice(0, 200)],
        c,
      );
      return created;
    });
  }
  if (method === "PATCH" && (m = match(/^\/api\/sessions\/(\d+)$/))) {
    const b = await json(req);
    return transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock_shared(882416)");
      await c.query("SELECT id FROM sessions WHERE id=$1 FOR UPDATE", [
        id(m[1]),
      ]);
      const s = await session(u, m[1], "read", c);
      await offering(u, s.offering_id, c);
      if (b.cancelled !== undefined && typeof b.cancelled !== "boolean")
        throw error(400, "Неверный статус");
      if(b.starts_at&&new Date(b.starts_at).getTime()!==s.starts_at.getTime())await moveSession(c,s,u.id,date(b.starts_at),String(b.reason||'Изменено преподавателем').slice(0,1000));
      return (
        await rows(
          "UPDATE sessions SET title=$1,starts_at=$2,room=$3,cancelled=$4 WHERE id=$5 RETURNING *",
          [
            text(b.title ?? s.title, 200),
            date(b.starts_at ?? s.starts_at.toISOString()),
            String(b.room ?? s.room ?? "").slice(0, 200),
            b.cancelled ?? s.cancelled,
            s.id,
          ],
          c,
        )
      )[0];
    });
  }
  if (method === "POST" && p === "/api/homework") {
    const b = await json(req),
      s = await session(u, b.session_id);
    await offering(u, s.offering_id);
    return transaction(async (c) => {
      const h = (
        await rows(
          "INSERT INTO homework(session_id,title,description,due_at) VALUES($1,$2,$3,$4) RETURNING *",
          [s.id, text(b.title, 200), text(b.description), date(b.due_at)],
          c,
        )
      )[0];
      await c.query(
        "INSERT INTO homework_versions(homework_id,snapshot,changed_by) VALUES($1,$2,$3)",
        [h.id, h, u.id],
      );
      const format=assessmentSubmissionFormat(b.submission_format,'homework');
      const contestLink=contestUrl(b.contest_url,format);
      await c.query('UPDATE assessments SET submission_format=$2,contest_url=$3 WHERE homework_id=$1',[h.id,format,contestLink]);
      await notify(c,s.offering_id,'homework:'+h.id,'Новое задание: '+h.title,h.description,'homework',h.id);
      return h;
    });
  }
  if (method === "PATCH" && (m = match(/^\/api\/homework\/(\d+)$/))) {
    const b = await json(req);
    return transaction(async (c) => {
      const h = (
        await rows(
          "SELECT * FROM homework WHERE id=$1 FOR UPDATE",
          [id(m[1])],
          c,
        )
      )[0];
      if (!h) throw error(404, "ДЗ не найдено");
      const s = await session(u, h.session_id, "read", c);
      await offering(u, s.offering_id, c);
      const updated = (
        await rows(
          "UPDATE homework SET title=$1,description=$2,due_at=$3 WHERE id=$4 RETURNING *",
          [
            text(b.title ?? h.title, 200),
            text(b.description ?? h.description),
            date(b.due_at ?? h.due_at.toISOString()),
            h.id,
          ],
          c,
        )
      )[0];
      await c.query(
        "INSERT INTO homework_versions(homework_id,snapshot,changed_by) VALUES($1,$2,$3)",
        [h.id, updated, u.id],
      );
      await notify(c,s.offering_id,`homework-update:${h.id}:${Date.now()}`,'Изменено задание: '+updated.title,'Проверьте условие и срок','homework',h.id);
      return updated;
    });
  }
  if (method === "GET" && (m = match(/^\/api\/sessions\/(\d+)\/roster$/))) {
    const s = await session(u, m[1], "write");
    const list = await roster(s,pool,u);
    const marks = await rows("SELECT * FROM attendance WHERE session_id=$1", [
      s.id,
    ]);
    return {
      students: list.map((x) => ({
        ...x,
        ...marks.find((a) => a.student_id === x.id),
      })),
      cancelled: s.cancelled,
      history: await rows(
          "SELECT h.*,u.name actor FROM attendance_history h JOIN users u ON u.id=h.changed_by WHERE h.session_id=$1 AND ($2::integer[] IS NULL OR h.student_id=ANY($2::integer[])) ORDER BY h.id DESC",
          [s.id,u.role==='headman'?list.map(student=>student.id):null],
      ),
    };
  }
  if (method === "PUT" && (m = match(/^\/api\/sessions\/(\d+)\/attendance$/))) {
    const b = await json(req);
    return transaction(async (c) => {
      await c.query("SELECT id FROM sessions WHERE id=$1 FOR UPDATE", [
        id(m[1]),
      ]);
      const s = await session(u, m[1], "write", c);
      if (s.cancelled) throw error(409, "Занятие отменено");
      const list = await roster(s, c,u),
        student = id(b.student_id);
      if (!list.some((x) => x.id === student))
        throw error(400, "Студент не входил в состав группы на дату занятия");
      if (
        !["present", "absent", "late", "excused", "unmarked"].includes(b.status)
      )
        throw error(400, "Неизвестная отметка");
      const old = (
        await rows(
          "SELECT * FROM attendance WHERE session_id=$1 AND student_id=$2",
          [s.id, student],
          c,
        )
      )[0];
      if (old && old.status !== b.status && !String(b.reason || "").trim())
        throw error(400, "Укажите причину исправления");
      if (b.status === "unmarked") {
        if (old) {
          await c.query(
            "INSERT INTO attendance_history(session_id,student_id,status,changed_by,reason) VALUES($1,$2,$3,$4,$5)",
            [s.id, student, "unmarked", u.id, text(b.reason, 1000)],
          );
          await c.query(
            "DELETE FROM attendance WHERE session_id=$1 AND student_id=$2",
            [s.id, student],
          );
        }
        return { ok: true };
      }
      await c.query(
        "INSERT INTO attendance(session_id,student_id,status,updated_by,reason) VALUES($1,$2,$3,$4,$5) ON CONFLICT(session_id,student_id) DO UPDATE SET status=EXCLUDED.status,updated_by=EXCLUDED.updated_by,reason=EXCLUDED.reason,updated_at=now()",
        [s.id, student, b.status, u.id, String(b.reason || "").slice(0, 1000)],
      );
      return { ok: true };
    });
  }
  if (method === "GET" && (m = match(/^\/api\/offerings\/(\d+)\/students$/))) {
    const o = await offering(u, m[1]);
    return rows(
      "SELECT DISTINCT ON (u.id) u.id,u.name,g.id group_id,g.name group_name FROM memberships m JOIN users u ON u.id=m.user_id JOIN groups g ON g.id=m.group_id WHERE offering_has_group($1,m.group_id) AND m.starts_on<=CURRENT_DATE AND (m.ends_on IS NULL OR m.ends_on>=CURRENT_DATE) AND u.role IN ('student','headman') ORDER BY u.id,m.starts_on DESC",
      [o.id],
    );
  }
  if (method === "POST" && p === "/api/debts") {
    const b = await json(req),
      o = await offering(u, b.offering_id);
    const students=[...new Set((Array.isArray(b.student_ids)?b.student_ids:[b.student_id]).map(id))];
    if(!students.length||students.length>100)throw error(400,"Выберите от 1 до 100 студентов");
    const reason=text(b.reason),source=text(b.source,500);
    return transaction(async c=>{
      const eligible=await rows("SELECT DISTINCT user_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE user_id=ANY($1::int[]) AND offering_has_group($2,group_id) AND u.role IN ('student','headman')",[students,o.id],c);
      if(eligible.length!==students.length)throw error(400,"Студент не обучался в группе");
      const assessmentId=b.assessment_id?id(b.assessment_id):null;
      if(assessmentId){
        const a=(await c.query('SELECT id FROM assessments WHERE id=$1 AND offering_id=$2 FOR UPDATE',[assessmentId,o.id])).rows[0];
        if(!a)throw error(400,'Работа относится к другому предмету');
        if((await c.query("SELECT 1 FROM assessment_results WHERE assessment_id=$1 AND student_id=ANY($2::int[]) AND decision='accepted'",[assessmentId,students])).rowCount)throw error(409,'У выбранного студента эта работа уже принята');
      }
      const created=[];
      for(const student of students){
        const d=(await rows("INSERT INTO debts(student_id,offering_id,reason,source,created_by,assessment_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[student,o.id,reason,source,u.id,assessmentId],c))[0];
        await c.query("INSERT INTO debt_events(debt_id,actor_id,event,note) VALUES($1,$2,'created',$3)",[d.id,u.id,source]);
        await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,'Новая задолженность',$3,'debts',$4) ON CONFLICT DO NOTHING",[student,'debt:'+d.id,reason,d.id]);
        created.push(d);
      }
      return Array.isArray(b.student_ids)?created:created[0];
    });
  }
  if (method === "GET" && p === "/api/debts")
    return rows(
      `SELECT d.*,c.title course,u.name student,
      (NOT d.closed AND EXISTS (
        SELECT 1 FROM retake_eligibility e JOIN retakes day ON day.id=e.retake_id
        WHERE e.debt_id=d.id AND day.kind='debt_day' AND day.status='scheduled'
          AND msk_day(day.starts_at)<msk_today()
      ) AND NOT EXISTS (
        SELECT 1 FROM retake_registrations x JOIN retakes rr ON rr.id=x.retake_id
        WHERE x.debt_id=d.id AND rr.status='scheduled' AND x.result IS NULL
          AND (rr.kind='retake' OR msk_day(rr.starts_at)>=msk_today())
      )) AS retake_required,(SELECT g.name FROM memberships mm JOIN groups g ON g.id=mm.group_id WHERE mm.user_id=d.student_id ORDER BY mm.starts_on DESC LIMIT 1) group_name FROM debts d JOIN offerings o ON o.id=d.offering_id JOIN courses c ON c.id=o.course_id JOIN users u ON u.id=d.student_id WHERE d.student_id=$1 OR (o.teacher_id=$1 AND $2='teacher') OR $2='coordinator' ORDER BY d.id DESC`,
      [u.id, u.role],
    );
  if (method === "POST" && p === "/api/retakes") {
    const b = await json(req),
      o = await offering(u, b.offering_id);
    const kind=b.kind||'retake',start=instant(b.starts_at);
    if(!['retake','debt_day'].includes(kind))throw error(400,'Выберите тип встречи');
    if(new Date(start)<=new Date())throw error(400,'Выберите будущую дату');
    const debtIds=[...new Set((Array.isArray(b.debt_ids)?b.debt_ids:[]).map(id))].sort((a,b)=>a-b);
    if(!debtIds.length||debtIds.length>1000)throw error(400,'Выберите студентов с открытыми задолженностями');
    return transaction(async c=>{
      const debts=await rows('SELECT * FROM debts WHERE id=ANY($1::int[]) AND offering_id=$2 AND NOT closed ORDER BY id FOR UPDATE',[debtIds,o.id],c);
      if(debts.length!==debtIds.length)throw error(400,'Выберите открытые долги по своему предмету');
      if (kind === 'retake') await ensureNoActiveRegistration(c, debtIds);
      const capacity=kind==='retake'?id(b.capacity||debtIds.length):id(b.capacity);
      const reserve=b.reserve;
      let reserveStart,reserveCapacity,reserveRoom;
      if(reserve){
        if(kind!=='retake')throw error(400,'Резерв доступен только для пересдачи');
        reserveStart=instant(reserve.starts_at);
        if(new Date(reserveStart)<=new Date(start))throw error(400,'Резерв должен быть позже основной даты');
        reserveCapacity=id(reserve.capacity);
        reserveRoom=text(reserve.room,200);
      }
      if(kind==='retake'&&capacity+(reserveCapacity||0)<debtIds.length)
        throw error(400,'Недостаточно мест на основной и резервной пересдаче');
      const r=(await rows("INSERT INTO retakes(offering_id,starts_at,room,capacity,kind) VALUES($1,$2,$3,$4,$5) RETURNING *",[o.id,start,text(b.room,200),capacity,kind],c))[0];
      await c.query('INSERT INTO retake_eligibility(retake_id,debt_id) SELECT $1,unnest($2::int[])',[r.id,debtIds]);
      let reserveMeeting=null;
      if(kind==='retake'){
        if(reserve){
          reserveMeeting=(await rows("INSERT INTO retakes(offering_id,starts_at,room,capacity,kind,reserve_of) VALUES($1,$2,$3,$4,'retake',$5) RETURNING *",[o.id,reserveStart,reserveRoom,reserveCapacity,r.id],c))[0];
          await c.query('INSERT INTO retake_eligibility(retake_id,debt_id) SELECT $1,unnest($2::int[])',[reserveMeeting.id,debtIds]);
        }
        for(const [index,debt] of debts.entries()){
          const meeting=index<capacity?r:reserveMeeting;
          await c.query('INSERT INTO retake_registrations(retake_id,debt_id,registered_by,registration_method) VALUES($1,$2,$3,\'staff\')',[meeting.id,debt.id,u.id]);
          await c.query("INSERT INTO debt_events(debt_id,actor_id,event,note) VALUES($1,$2,'registered',$3)",[debt.id,u.id,'Назначена пересдача '+meeting.id]);
          await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,'Вам назначена пересдача',$3,'debts',$4) ON CONFLICT DO NOTHING",[debt.student_id,'retake-day:'+meeting.id,new Date(meeting.starts_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' · '+meeting.room,meeting.id]);
        }
      }else{
        await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) SELECT DISTINCT d.student_id,$2,'Открыта запись на сдачу долгов',$3,'debts',$1::integer FROM debts d WHERE d.id=ANY($4::int[]) ON CONFLICT DO NOTHING",[r.id,'retake-day:'+r.id,new Date(start).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' · '+r.room,debtIds]);
      }
      return r;
    });
  }
  if(method==='POST'&&(m=match(/^\/api\/retakes\/(\d+)\/(cancel|move)$/))){
    const b=await json(req),reason=text(b.reason,1000),move=m[2]==='move';
    return transaction(async c=>{
      const retakeId = id(m[1]);
      const [reference] = await rows("SELECT id,reserve_of FROM retakes WHERE id=$1", [retakeId], c);
      if (!reference) throw error(404, "Встреча не найдена");
      const primaryId = reference.reserve_of ?? reference.id;
      // Lock both dates in the same order used by registration transfer.
      const linked = await rows(
        "SELECT * FROM retakes WHERE id=$1 OR reserve_of=$1 ORDER BY id FOR UPDATE",
        [primaryId], c,
      );
      const r = linked.find(meeting => meeting.id === retakeId);
      if (!r) throw error(404, "Встреча не найдена");
      await offering(u,r.offering_id,c);
      if(r.status==='cancelled')throw error(409,'Встреча уже отменена');
      if(r.starts_at<=new Date()||(await rows('SELECT 1 FROM retake_registrations WHERE retake_id=$1 AND result IS NOT NULL',[r.id],c)).length)throw error(409,'Начавшуюся встречу изменять нельзя');
      const start=move?instant(b.starts_at):null,room=move?text(b.room,200):r.room;
      if(move&&new Date(start)<=new Date())throw error(400,'Выберите будущую дату');
      if (move) {
        const primary = linked.find(meeting => meeting.id === primaryId);
        const reserve = linked.find(meeting => meeting.reserve_of === primaryId);
        if (primary && reserve) {
          const primaryStart = r.id === primary.id ? start : primary.starts_at;
          const reserveStart = r.id === reserve.id ? start : reserve.starts_at;
          if (new Date(reserveStart) <= new Date(primaryStart)) {
            throw error(409, "Резервная дата должна быть позже основной пересдачи");
          }
        }
      }
      await c.query(move?"UPDATE retakes SET previous_starts_at=starts_at,starts_at=$2,room=$3,change_reason=$4,revision=revision+1 WHERE id=$1":"UPDATE retakes SET status='cancelled',change_reason=$2,revision=revision+1 WHERE id=$1",move?[r.id,start,room,reason]:[r.id,reason]);
      const title=r.kind==='debt_day'?(move?'День сдачи долгов перенесён':'День сдачи долгов отменён'):(move?'Пересдача перенесена':'Пересдача отменена');
      const message=move?new Date(start).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' · '+room+' · '+reason:reason;
      await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) SELECT DISTINCT d.student_id,$2,$3,$4,'debts',$1::integer FROM retake_registrations x JOIN debts d ON d.id=x.debt_id WHERE x.retake_id=$1 ON CONFLICT DO NOTHING",[r.id,`retake-change:${r.id}:${r.revision+1}`,title,message]);
      await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'retake',$2,$3,$4)",[u.id,r.id,move?'move':'cancel',JSON.stringify({reason,previous_starts_at:r.starts_at,starts_at:start,room})]);
      return {ok:true};
    });
  }
  if (method === "GET" && p === "/api/retakes")
    return rows(
      `SELECT r.*,c.title course,(SELECT count(*)::int FROM retake_registrations x WHERE x.retake_id=r.id) booked,COALESCE((SELECT json_agg(e.debt_id) FROM retake_eligibility e JOIN debts d ON d.id=e.debt_id WHERE e.retake_id=r.id AND (d.student_id=$1 OR o.teacher_id=$1 OR $2='coordinator')),'[]') eligible_debt_ids FROM retakes r JOIN offerings o ON o.id=r.offering_id JOIN courses c ON c.id=o.course_id WHERE o.teacher_id=$1 AND $2='teacher' OR $2='coordinator' OR (r.kind='debt_day' AND EXISTS(SELECT 1 FROM retake_eligibility e JOIN debts d ON d.id=e.debt_id WHERE e.retake_id=r.id AND d.student_id=$1)) OR (r.kind='retake' AND (EXISTS(SELECT 1 FROM retake_registrations x JOIN debts d ON d.id=x.debt_id WHERE x.retake_id=r.id AND d.student_id=$1) OR EXISTS(SELECT 1 FROM retake_eligibility e JOIN debts d ON d.id=e.debt_id JOIN retake_registrations x ON x.debt_id=d.id JOIN retakes booked ON booked.id=x.retake_id WHERE e.retake_id=r.id AND d.student_id=$1 AND NOT d.closed AND x.result IS NULL AND booked.status='scheduled' AND COALESCE(booked.reserve_of,booked.id)=COALESCE(r.reserve_of,r.id)))) ORDER BY r.starts_at`,
      [u.id, u.role],
    );
  if(method==='POST'&&(m=match(/^\/api\/retakes\/(\d+)\/transfer$/))){
    if(!['student','headman'].includes(u.role))throw error(403,'Перенос доступен студенту');
    const sourceId=id(m[1]),b=await json(req),targetId=id(b.target_id),debtId=id(b.debt_id);
    if(sourceId===targetId)throw error(400,'Выберите другую дату');
    return transaction(async c=>{
      const meetings=await rows('SELECT * FROM retakes WHERE id=ANY($1::int[]) ORDER BY id FOR UPDATE',[[sourceId,targetId]],c);
      const source=meetings.find(r=>r.id===sourceId),target=meetings.find(r=>r.id===targetId);
      if(!source||!target||source.kind!=='retake'||target.kind!=='retake'||source.offering_id!==target.offering_id||
        (source.reserve_of||source.id)!==(target.reserve_of||target.id))throw error(400,'Выберите основную или резервную дату этой пересдачи');
      if([source,target].some(r=>r.status!=='scheduled'||new Date(r.starts_at)<=new Date()))throw error(409,'Дата недоступна для переноса');
      const [debt]=await rows('SELECT * FROM debts WHERE id=$1 FOR UPDATE',[debtId],c);
      if(!debt||debt.closed||debt.student_id!==u.id||debt.offering_id!==source.offering_id)throw error(403,'Нужна ваша открытая задолженность');
      const [booking]=await rows('SELECT * FROM retake_registrations WHERE retake_id=$1 AND debt_id=$2 FOR UPDATE',[sourceId,debtId],c);
      if(!booking||booking.result)throw error(409,'Нет открытой записи для переноса');
      if(!(await rows('SELECT 1 FROM retake_eligibility WHERE retake_id=$1 AND debt_id=$2',[targetId,debtId],c)).length)throw error(403,'Резервная дата вам недоступна');
      const [{n}]=await rows('SELECT count(*)::int n FROM retake_registrations WHERE retake_id=$1',[targetId],c);
      if(n>=target.capacity)throw error(409,'Свободных мест нет');
      await c.query('UPDATE retake_registrations SET retake_id=$1,registered_at=now(),registered_by=$2,registration_method=\'student\' WHERE retake_id=$3 AND debt_id=$4',[targetId,u.id,sourceId,debtId]);
      await c.query("INSERT INTO debt_events(debt_id,actor_id,event,note) VALUES($1,$2,'transferred',$3)",[debtId,u.id,'Перенос с '+sourceId+' на '+targetId]);
      await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,'Пересдача перенесена',$3,'debts',$4) ON CONFLICT DO NOTHING",[u.id,'retake-transfer:'+debtId+':'+Date.now(),new Date(target.starts_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' · '+target.room,target.id]);
      return {ok:true};
    });
  }
  if (method === "POST" && (m = match(/^\/api\/retakes\/(\d+)\/register$/))) {
    if(!["student","headman"].includes(u.role))throw error(403,"Студент записывается самостоятельно");
    const b = await json(req);
    return transaction(async (c) => {
      const r = (
        await rows(
          "SELECT * FROM retakes WHERE id=$1 FOR UPDATE",
          [id(m[1])],
          c,
        )
      )[0];
      if (!r) throw error(404, "Пересдача не найдена");
      if(r.kind!=='debt_day')throw error(403,"На пересдачу назначает преподаватель");
      const d = (
        await rows(
          "SELECT * FROM debts WHERE id=$1 FOR UPDATE",
          [id(b.debt_id)],
          c,
        )
      )[0];
      if(d&&d.student_id!==u.id)throw error(400,"Нужна ваша открытая задолженность по этому предмету");
      if (!d || d.offering_id !== r.offering_id || d.closed)
        throw error(400, "Нужна открытая задолженность по этому предмету");
      if(!(await rows('SELECT 1 FROM retake_eligibility WHERE retake_id=$1 AND debt_id=$2',[r.id,d.id],c)).length)throw error(403,'Вы не включены в список должников на этот день');
      if(r.status==='cancelled')throw error(409,"Встреча отменена");
      if (r.starts_at <= new Date()) throw error(409, "Встреча уже началась");
      await ensureNoActiveRegistration(c, [d.id]);
      const count = (
        await rows(
          "SELECT count(*)::int n FROM retake_registrations WHERE retake_id=$1",
          [r.id],
          c,
        )
      )[0].n;
      if (count >= r.capacity) throw error(409, "Свободных мест нет");
      await c.query(
        "INSERT INTO retake_registrations(retake_id,debt_id,registered_by,registration_method) VALUES($1,$2,$3,'student')",
        [r.id, d.id, u.id],
      );
      await c.query(
        "INSERT INTO debt_events(debt_id,actor_id,event,note) VALUES($1,$2,'registered',$3)",
        [d.id, u.id, `Пересдача ${r.id}`],
      );
      await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,$5,$3,'debts',$4) ON CONFLICT DO NOTHING",[d.student_id,`retake:${r.id}:${d.id}`,new Date(r.starts_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' · '+r.room,r.id,r.kind==='debt_day'?'Запись на сдачу долгов':'Запись на пересдачу']);
      return { ok: true };
    });
  }
  if (method === "GET" && p === "/api/registrations")
    return rows(
      "SELECT x.*,d.student_id,d.reason debt_reason,(SELECT g.name FROM memberships mm JOIN groups g ON g.id=mm.group_id WHERE mm.user_id=d.student_id ORDER BY mm.starts_on DESC LIMIT 1) group_name,u.name student,r.starts_at,r.offering_id,r.kind,r.status,r.room,r.change_reason,r.previous_starts_at,c.title course FROM retake_registrations x JOIN debts d ON d.id=x.debt_id JOIN users u ON u.id=d.student_id JOIN retakes r ON r.id=x.retake_id JOIN offerings o ON o.id=r.offering_id JOIN courses c ON c.id=o.course_id WHERE d.student_id=$1 OR (o.teacher_id=$1 AND $2='teacher') OR $2='coordinator' ORDER BY r.starts_at",
      [u.id, u.role],
    );
  if(method==='POST'&&(m=match(/^\/api\/retakes\/(\d+)\/results$/))){
    const b=await json(req),selected=[...new Set((Array.isArray(b.debt_ids)?b.debt_ids:[]).map(id))].sort((a,b)=>a-b),group=text(b.group_name,100);
    if(!selected.length||selected.length>1000)throw error(400,'Отметьте сдавших студентов');
    return transaction(async c=>{
      const r=(await rows('SELECT * FROM retakes WHERE id=$1 FOR UPDATE',[id(m[1])],c))[0];if(!r)throw error(404,'Встреча не найдена');await offering(u,r.offering_id,c);if(r.status==='cancelled')throw error(409,'Встреча отменена');
      const records=await rows("SELECT x.*,d.student_id,(SELECT g.name FROM memberships mm JOIN groups g ON g.id=mm.group_id WHERE mm.user_id=d.student_id ORDER BY mm.starts_on DESC LIMIT 1) group_name FROM retake_registrations x JOIN debts d ON d.id=x.debt_id WHERE x.retake_id=$1 AND x.debt_id=ANY($2::int[]) ORDER BY d.id FOR UPDATE OF x,d",[r.id,selected],c);
      if(records.length!==selected.length||records.some(x=>x.group_name!==group))throw error(400,'Выберите студентов этой группы, назначенных на эту дату');
      if(records.some(x=>x.result&&x.result!=='passed'))throw error(409,'Результат уже внесён');
      for(const x of records){if(x.result==='passed')continue;
        await c.query("UPDATE retake_registrations SET result='passed' WHERE retake_id=$1 AND debt_id=$2",[r.id,x.debt_id]);
        await c.query('UPDATE debts SET closed=true WHERE id=$1',[x.debt_id]);
        await c.query("INSERT INTO debt_events(debt_id,actor_id,event,note) VALUES($1,$2,'passed',$3)",[x.debt_id,u.id,'Закрыто преподавателем: '+(r.kind==='retake'?'пересдача':'сдача долгов')+' '+r.id]);
        await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,'Задолженность закрыта',$3,'debts',$4) ON CONFLICT DO NOTHING",[x.student_id,`retake-result:${r.id}:${x.debt_id}`,'Преподаватель отметил успешную сдачу',r.id]);
      }
      await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'retake',$2,'results',$3)",[u.id,r.id,JSON.stringify({group,debt_ids:selected,result:'passed'})]);return {ok:true};
    });
  }
  if (method === "POST" && (m = match(/^\/api\/retakes\/(\d+)\/result$/))) {
    const b = await json(req);
    if (!["passed", "failed"].includes(b.result))
      throw error(400, "Неизвестный результат");
    return transaction(async (c) => {
      const r = (
        await rows("SELECT * FROM retakes WHERE id=$1 FOR UPDATE", [id(m[1])], c)
      )[0];
      if (!r) throw error(404, "Пересдача не найдена");
      await offering(u, r.offering_id, c);
      if(r.status==='cancelled')throw error(409,"Встреча отменена");
      const x = (
        await rows(
          "SELECT * FROM retake_registrations WHERE retake_id=$1 AND debt_id=$2 FOR UPDATE",
          [r.id, id(b.debt_id)],
          c,
        )
      )[0];
      if (!x || x.result)
        throw error(409, "Запись отсутствует или результат уже внесён");
      await c.query(
        "UPDATE retake_registrations SET result=$1 WHERE retake_id=$2 AND debt_id=$3",
        [b.result, r.id, b.debt_id],
      );
      if (b.result === "passed")
        await c.query("UPDATE debts SET closed=true WHERE id=$1", [b.debt_id]);
      await c.query(
        "INSERT INTO debt_events(debt_id,actor_id,event,note) VALUES($1,$2,$3,$4)",
        [b.debt_id, u.id, b.result, text(b.note, 1000)],
      );
      return { ok: true };
    });
  }
  if (method === "POST" && p === "/api/materials") {
    const b = await json(req);
    await offering(u, b.offering_id);
    return transaction(async (c) => {
      const x = (
        await rows(
          "INSERT INTO materials(offering_id,title,url) VALUES($1,$2,$3) RETURNING *",
          [b.offering_id, text(b.title, 200), url(b.url)],
          c,
        )
      )[0];
      await captureMaterialVersion(c, x.id, u.id);
      return x;
    });
  }
  if (method === "PATCH" && (m = match(/^\/api\/materials\/(\d+)$/))) {
    const b = await json(req);
    return transaction(async (c) => {
      const old = (
        await rows(
          "SELECT * FROM materials WHERE id=$1 FOR UPDATE",
          [id(m[1])],
          c,
        )
      )[0];
      if (!old) throw error(404, "Материал не найден");
      await offering(u, old.offering_id, c);
      await captureMaterialVersion(c, old.id, u.id);
      const x = (
        await rows(
          "UPDATE materials SET title=$1,url=$2,version=version+1,updated_at=now() WHERE id=$3 RETURNING *",
          [text(b.title, 200), url(b.url), old.id],
          c,
        )
      )[0];
      await captureMaterialVersion(c, x.id, u.id);
      return x;
    });
  }
  if(method==='POST'&&p==='/api/contacts'){
    if(!['teacher','coordinator','headman'].includes(u.role)&&!(u.role==='curator'&&u.can_teach))throw error(403,'Недостаточно прав');
    const b=await json(req),source=u.role==='coordinator'&&b.source!=='profile'?'manual':'profile';
    const email=String(b.email||'').trim(),telegram=String(b.telegram||'').trim().replace(/^@/,''),phone=String(b.phone||'').trim();
    if(telegram&&!/^[a-zA-Z0-9_]{5,32}$/.test(telegram))throw error(400,'Проверьте Telegram');
    if(email&&(email.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))throw error(400,'Проверьте почту');
    if(phone.length>32)throw error(400,'Проверьте телефон');
    if(!email&&!telegram&&!phone)throw error(400,'Укажите способ связи');
    const name=source==='profile'?u.name:text(b.name||u.name,150),position=String(b.position||'').slice(0,200);
    return (await rows('INSERT INTO contacts(name,position,email,telegram,user_id,phone) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[name,position,email,telegram,source==='profile'?u.id:null,phone]))[0];
  }
  if(method==='PATCH'&&(m=match(/^\/api\/contacts\/(\d+)$/))){
    if(!['coordinator','teacher','headman'].includes(u.role)&&!(u.role==='curator'&&u.can_teach))throw error(403,'Недостаточно прав');const b=await json(req),telegram=String(b.telegram||'').trim().replace(/^@/,''),email=String(b.email||'').trim(),phone=String(b.phone||'').trim();
    if(telegram&&!/^[a-zA-Z0-9_]{5,32}$/.test(telegram))throw error(400,'Проверьте Telegram');
    if(email&&(email.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))throw error(400,'Проверьте почту');
    if(phone.length>32)throw error(400,'Проверьте телефон');
    if(!email&&!telegram&&!phone)throw error(400,'Укажите способ связи');
    const x=(await rows("UPDATE contacts SET name=$1,position=$2,email=$3,telegram=$4,phone=$5,verified_at=CURRENT_DATE WHERE id=$6 AND ($7='coordinator' OR user_id=$8) RETURNING *",[text(b.name,150),String(b.position||'').slice(0,200),email,telegram,phone,id(m[1]),u.role,u.id]))[0];if(!x)throw error(404,'Контакт не найден или недоступен');return x;
  }
  if (
    method === "POST" &&
    (m = match(/^\/api\/applications\/(\d+)\/reject$/))
  ) {
    return transaction(async (c) => {
      const a = (
        await rows(
          "SELECT a.id FROM applications a JOIN project_roles r ON r.id=a.role_id JOIN projects p ON p.id=r.project_id WHERE a.id=$1 AND p.owner_id=$2 AND a.status='pending' FOR UPDATE OF a",
          [id(m[1]), u.id],
          c,
        )
      )[0];
      if (!a) throw error(404, "Заявка не найдена");
      await c.query("UPDATE applications SET status='rejected' WHERE id=$1", [
        a.id,
      ]);
      await c.query(
        "INSERT INTO application_events(application_id,actor_id,status) VALUES($1,$2,'rejected')",
        [a.id, u.id],
      );
      return { ok: true };
    });
  }
  if (method === "GET" && p === "/api/schedule") {
    return await activeSchedule() || { entries: [], source_url: SOURCE_URL, published_at: null };
  }
  if (method === "POST" && p === "/api/schedule/preview") {
    admin(u);
    let s;
    try {
      s = await fetchSchedule();
    } catch (e) {
      throw error(502, e.message);
    }
    const record = (
      await rows(
        "INSERT INTO schedule_imports(checksum,entries,source_url,created_by) VALUES($1,$2,$3,$4) RETURNING id",
        [s.checksum, JSON.stringify(s.entries), SOURCE_URL, u.id],
      )
    )[0];
    return { ...record, ...s };
  }
  if (method === "POST" && (m = match(/^\/api\/schedule\/(\d+)\/publish$/))) {
    admin(u);
    return publishSchedule(id(m[1]), u.id, await json(req));
  }
  if (
    method === "GET" &&
    (m = match(/^\/api\/offerings\/(\d+)\/attendance\.xlsx$/))
  ) {
    const from = day(location.searchParams.get("from")),
      to = day(location.searchParams.get("to"));
    if (from > to) throw error(400, "Неверный период");
    return transaction(async (c) => {
      await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const o = (
        await rows("SELECT * FROM offerings WHERE id=$1", [id(m[1])], c)
      )[0];
      if (!o) throw error(404, "Преподавание не найдено");
      if (!(
        u.role === "coordinator" ||
        (["teacher","curator"].includes(u.role) && o.teacher_id === u.id)
      )) {
        if (
          u.role !== "headman" ||
          !(
            await rows(
              "SELECT 1 FROM headman_assignments WHERE user_id=$1 AND offering_has_group($2,group_id) AND starts_on<=$3 AND (ends_on IS NULL OR ends_on>=$4)",
              [u.id, o.id, from, to],
              c,
            )
          ).length
        )
          throw error(403, "Нет прав на выгрузку за весь выбранный период");
      }
      const sessions = await rows(
        "SELECT * FROM sessions WHERE offering_id=$1 AND (starts_at AT TIME ZONE 'Europe/Moscow')::date BETWEEN $2 AND $3 AND NOT cancelled ORDER BY starts_at,id",
        [o.id, from, to],
        c,
      );
      if (sessions.length > 366) throw error(400, "Сократите период выгрузки");
      const matrix = new Map();
      for (const s of sessions)
        for (const student of await roster({ ...s, group_id: o.group_id }, c,u)) {
          if (!matrix.has(student.id))
            matrix.set(student.id, { ...student, marks: new Map() });
          matrix.get(student.id).marks.set(s.id, "—");
        }
      const marks = await rows(
        "SELECT a.* FROM attendance a JOIN sessions s ON s.id=a.session_id WHERE s.offering_id=$1",
        [o.id],
        c,
      );
      const legend = { present: "П", absent: "Н", late: "О", excused: "У" };
      for (const mark of marks)
        if (matrix.get(mark.student_id)?.marks.has(mark.session_id))
          matrix
            .get(mark.student_id)
            .marks.set(mark.session_id, legend[mark.status]);
      const book = new ExcelJS.Workbook(),
        sheet = book.addWorksheet("Посещаемость"),
        summary = book.addWorksheet("Сводка"),
        info = book.addWorksheet("Сведения");
      sheet.addRow([
        "Студент",
        ...sessions.map(
          (s) =>
            s.starts_at.toLocaleDateString("ru-RU", {
              timeZone: "Europe/Moscow",
            }) +
            " " +
            s.title,
        ),
      ]);
      summary.addRow([
        "Студент",
        "Занятий",
        "Присутствий",
        "Пропусков",
        "Опозданий",
        "Уважительных",
        "Не отмечено",
        "Посещаемость %",
      ]);
      for (const s of [...matrix.values()].sort(
        (a, b) => a.name.localeCompare(b.name, "ru") || a.id - b.id,
      )) {
        sheet.addRow([
          s.name,
          ...sessions.map((x) => s.marks.get(x.id) || "Не в составе"),
        ]);
        const v = [...s.marks.values()],
          n = (x) => v.filter((t) => t === x).length,
          den = n("П") + n("О") + n("Н");
        summary.addRow([
          s.name,
          v.length,
          n("П"),
          n("Н"),
          n("О"),
          n("У"),
          n("—"),
          den ? Math.round((100 * (n("П") + n("О"))) / den) : null,
        ]);
      }
      info.addRows([
        ["Преподавание", o.id],
        ["Период", `${from} — ${to}`],
        ["Время выгрузки", new Date().toISOString()],
        [
          "Легенда",
          "П — присутствовал; Н — отсутствовал; О — опоздал; У — уважительная причина; — — не отмечен",
        ],
        ["Процент", "(П + О) / (П + О + Н) × 100; У и неотмеченные исключены"],
        ["Состав занятий", sessions.map((s) => s.id).join(", ")],
        ["Отменённые занятия", "Исключены"],
        ["Состав студентов", "По членству в группе на дату каждого занятия"],
      ]);
      for (const s of book.worksheets) {
        s.getRow(1).font = { bold: true };
        s.columns.forEach((col, i) => (col.width = i === 0 ? 34 : 22));
        s.views = [{ state: "frozen", ySplit: 1 }];
      }
      await c.query(
        "INSERT INTO attendance_exports(user_id,offering_id,from_date,to_date) VALUES($1,$2,$3,$4)",
        [u.id, o.id, from, to],
      );
      const bytes = await book.xlsx.writeBuffer();
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="attendance.xlsx"',
      );
      res.end(bytes);
      return null;
    });
  }
  if (method === "GET" && (m = match(/^\/api\/homework\/(\d+)\/history$/))) {
    const h = (
      await rows("SELECT session_id FROM homework WHERE id=$1", [id(m[1])])
    )[0];
    if (!h) throw error(404, "ДЗ не найдено");
    await session(u, h.session_id);
    return rows(
      "SELECT v.*,u.name actor FROM homework_versions v JOIN users u ON u.id=v.changed_by WHERE homework_id=$1 ORDER BY id DESC",
      [m[1]],
    );
  }
  if (method === "GET" && (m = match(/^\/api\/materials\/(\d+)\/history$/))) {
    const a = (
      await rows(
        "SELECT m.id FROM materials m JOIN offerings o ON o.id=m.offering_id WHERE m.id=$1 AND (($3='coordinator' OR o.teacher_id=$2) OR (m.published AND EXISTS(SELECT 1 FROM memberships x WHERE offering_has_group(o.id,x.group_id) AND x.user_id=$2 AND x.starts_on<=CURRENT_DATE AND (x.ends_on IS NULL OR x.ends_on>=CURRENT_DATE))))",
        [id(m[1]), u.id, u.role],
      )
    )[0];
    if (!a) throw error(404, "Материал не найден");
    return rows(
      `SELECT h.id,h.material_id,h.version,h.title,h.url,h.changed_by,h.created_at,
              u.name AS actor,h.snapshot,
              CASE WHEN h.snapshot IS NOT NULL THEN COALESCE((
                SELECT json_agg(json_build_object('id', f.id, 'name', f.original_name) ORDER BY f.created_at, f.id)
                FROM material_version_files vf JOIN stored_files f ON f.id=vf.file_id
                WHERE vf.material_history_id=h.id
              ), '[]'::json) END AS files
       FROM material_history h JOIN users u ON u.id=h.changed_by
       JOIN materials m ON m.id=h.material_id JOIN offerings o ON o.id=m.offering_id
       WHERE h.material_id=$1 AND ($3='coordinator' OR o.teacher_id=$2 OR h.snapshot->>'published'='true')
       ORDER BY h.version DESC`,
      [m[1],u.id,u.role],
    );
  }
  return NO_ROUTE;
}
