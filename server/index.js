import { currentHomeworkAccess, homeworkHistoryAccess } from "./mvp-utils.js";
import {assistantRouting} from './assistant-routing.js';
import {assessments} from './assessments.js';
import {profileAvatar} from './profile-avatar.js';
import {hackathonCover} from './hackathon-cover.js';
import {notifyProjectMatches} from './project-interests.js';
import { mvp } from "./mvp.js";
import { features, NO_ROUTE } from "./features.js";
import {curation} from './curation.js';
import {curatorOverview} from './curator-overview.js';
import {journalCalendar} from './journal-calendar.js';
import {applyToProject,projectApplications,updateApplicationProfile} from './project-applications.js';
import http from "node:http";
import { pool, transaction } from "./db.js";
import { verifyPassword, newToken, tokenHash } from "./security.js";
const port = Number(process.env.PORT || 3000);
const fail = (status, message) => Object.assign(new Error(message), { status });
// Ошибки PostgreSQL -> HTTP-статус. IH*** — свои коды из процедур и триггеров (db/016):
// их текст написан для пользователя и показывается как есть.
// 23505 уникальность, 23503 внешний ключ, 23514 CHECK, 23502 NOT NULL.
const DB_ERRORS = {
  IH403: 403,
  IH404: 404,
  IH409: 409,
  IH422: 422,
  23505: 409,
  "23P01": 409,
  23503: 400,
  23514: 400,
  23502: 400,
};
async function body(req) {
  let s = "";
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 65536) throw fail(413, "Слишком большой запрос");
  }
  try {
    return JSON.parse(s || "{}");
  } catch {
    throw fail(400, "Некорректный JSON");
  }
}
const number = (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1)
    throw fail(400, "Некорректный идентификатор");
  return n;
};
const required = (v) => {
  if (typeof v !== "string" || !v.trim() || v.length > 4000)
    throw fail(400, "Проверьте заполнение полей");
  return v.trim();
};
// The assignment dates determine when a student gains and loses headman access.
const effectiveRole = `CASE WHEN u.role IN ('student', 'headman') THEN
  CASE WHEN EXISTS (
    SELECT 1 FROM headman_assignments h
    WHERE h.user_id = u.id AND daterange(h.starts_on, h.ends_on, '[]') @> msk_today()
  ) THEN 'headman' ELSE 'student' END
  ELSE u.role END`;

async function user(req) {
  const token = (req.headers.cookie || "")
    .split("; ")
    .find((x) => x.startsWith("sid="))
    ?.slice(4);
  if (!token) return null;
  const r = await pool.query(
    `SELECT u.id,u.name,u.email,${effectiveRole} AS role, EXISTS(SELECT 1 FROM offerings o WHERE o.teacher_id=u.id) AS can_teach FROM login_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.disabled_at IS NULL`,
    [tokenHash(token)],
  );
  return r.rows[0];
}
async function main(req, res) {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST" && p === "/api/login") {
    const b = await body(req);
    const r = await pool.query(`SELECT u.id,u.name,u.password_hash,${effectiveRole} AS role FROM users u WHERE u.email=$1 AND u.disabled_at IS NULL`, [
      String(b.email || "").toLowerCase(),
    ]);
    if (
      !r.rowCount ||
      !(await verifyPassword(String(b.password || ""), r.rows[0].password_hash))
    )
      throw fail(401, "Неверная почта или пароль");
    const t = newToken();
    await pool.query(
      "INSERT INTO login_sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '12 hours')",
      [tokenHash(t), r.rows[0].id],
    );
    // заодно удаляем просроченные входы (функция БД из db/016)
    await pool.query("SELECT cleanup_expired_sessions()");
    res.setHeader(
      "Set-Cookie",
      `sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
    );
    return { name: r.rows[0].name, role: r.rows[0].role };
  }
  const u = await user(req);
  if (!u) throw fail(401, "Необходим вход");
  if (req.method === "POST" && p === "/api/logout") {
    const token = (req.headers.cookie || "")
      .split("; ")
      .find((x) => x.startsWith("sid="))
      ?.slice(4);
    if (token)
      await pool.query("DELETE FROM login_sessions WHERE token_hash=$1", [
        tokenHash(token),
      ]);
    res.setHeader(
      "Set-Cookie",
      "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    );
    return { ok: true };
  }
  if (req.method === "GET" && p === "/api/me") {
    const profile=(await pool.query('SELECT avatar_data IS NOT NULL AS has_avatar FROM user_profiles WHERE user_id=$1',[u.id])).rows[0];
    return {...u,has_avatar:!!profile?.has_avatar};
  }
  if(p==='/api/profile/avatar')return profileAvatar(req,res,u);
  const coverPath=p.match(/^\/api\/hackathons\/(\d+)\/cover$/);
  if(coverPath)return hackathonCover(req,res,u,coverPath[1]);
  const routed = await assistantRouting(req,u);
  if (routed !== undefined) return routed;
  const assessment = await assessments(req,u);
  if (assessment !== undefined) return assessment;
  const journal = await journalCalendar(req,u);
  if (journal !== undefined) return journal;
  const overview = await curatorOverview(req,u);
  if (overview !== undefined) return overview;
  const curated = await curation(req,u);
  if (curated !== undefined) return curated;
  const extension = await mvp(req, res, u);
  if (extension !== undefined) return extension;
  const feature = await features(req, res, u);
  if (feature !== NO_ROUTE) return feature;
  const access = `(o.teacher_id=$1 OR $2='coordinator' OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=$1 AND offering_has_group(o.id,m.group_id) AND m.starts_on<=CURRENT_DATE AND (m.ends_on IS NULL OR m.ends_on>=CURRENT_DATE)))`;
  if (req.method === "GET" && p === "/api/sessions")
    return (
      await pool.query(
        `SELECT s.*,c.title course,g.name group_name,offering_group_names(o.id) group_names,o.semester FROM sessions s JOIN offerings o ON o.id=s.offering_id JOIN courses c ON c.id=o.course_id JOIN groups g ON g.id=o.group_id WHERE ${access} ORDER BY s.starts_at`,
        [u.id, u.role],
      )
    ).rows;
  if (req.method === "GET" && p === "/api/homework") {
    const result = await pool.query(`
      SELECT h.*, s.title AS session_title, c.title AS course,
             CASE WHEN ${access} THEN 'current' ELSE 'history' END AS access,
             EXISTS(SELECT 1 FROM homework_done d WHERE d.homework_id=h.id AND d.user_id=$1) AS done
      FROM homework h JOIN sessions s ON s.id=h.session_id
      JOIN offerings o ON o.id=s.offering_id JOIN courses c ON c.id=o.course_id
      WHERE ${access} OR ${homeworkHistoryAccess}
      ORDER BY h.due_at
    `, [u.id, u.role]);
    return result.rows;
  }
  const doneRoute = p.match(/^\/api\/homework\/(\d+)\/done$/);
  if (doneRoute && ["POST", "DELETE"].includes(req.method)) {
    if (!["student", "headman"].includes(u.role)) throw fail(403, "Отметка доступна студенту");
    const homeworkId = number(doneRoute[1]);
    return transaction(async (c) => {
      await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [u.id]);
      const allowed = await c.query(`
        SELECT 1 FROM homework h JOIN sessions s ON s.id=h.session_id
        JOIN offerings o ON o.id=s.offering_id
        WHERE h.id=$2 AND ${currentHomeworkAccess}
      `, [u.id, homeworkId]);
      if (!allowed.rowCount) throw fail(404, "Задание не найдено или доступно только для просмотра");
      if (req.method === "POST") {
        await c.query("INSERT INTO homework_done(homework_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [homeworkId, u.id]);
      } else {
        await c.query("DELETE FROM homework_done WHERE homework_id=$1 AND user_id=$2", [homeworkId, u.id]);
      }
      return { ok: true };
    });
  }
  if (req.method === "GET" && p === "/api/materials")
    return (
      await pool.query(
        `SELECT m.*,c.title course FROM materials m JOIN offerings o ON o.id=m.offering_id JOIN courses c ON c.id=o.course_id WHERE ${access} AND m.published ORDER BY m.title`,
        [u.id, u.role],
      )
    ).rows;
  if (req.method === "GET" && p === "/api/contacts")
    return (await pool.query("SELECT * FROM contacts ORDER BY name")).rows;
  if (req.method === "GET" && p === "/api/debts")
    return (
      await pool.query(
        `SELECT d.id,d.reason,d.source,d.closed,c.title course FROM debts d JOIN offerings o ON o.id=d.offering_id JOIN courses c ON c.id=o.course_id WHERE d.student_id=$1 OR o.teacher_id=$1 OR $2='coordinator' ORDER BY d.created_at DESC`,
        [u.id, u.role],
      )
    ).rows;
  if (req.method === "GET" && p === "/api/attendance")
    return (
      await pool.query(
        `SELECT a.session_id,a.status,a.updated_at,s.offering_id,o.course_id,s.title,s.starts_at,s.cancelled,c.title course FROM attendance a JOIN sessions s ON s.id=a.session_id JOIN offerings o ON o.id=s.offering_id JOIN courses c ON c.id=o.course_id WHERE a.student_id=$1 ORDER BY s.starts_at DESC`,
        [u.id],
      )
    ).rows;
  if (req.method === "GET" && p === "/api/projects")
    return (
      await pool.query(
        `SELECT p.*,u.name owner,COALESCE(json_agg(json_build_object('id',r.id,'title',r.title,'skills',r.skills,'capacity',r.capacity,'booked',(SELECT count(*)::int FROM project_members pm WHERE pm.role_id=r.id))) FILTER (WHERE r.id IS NOT NULL),'[]') roles FROM projects p JOIN users u ON u.id=p.owner_id LEFT JOIN project_roles r ON r.project_id=p.id GROUP BY p.id,u.name ORDER BY p.created_at DESC`,
      )
    ).rows;
  if (req.method === "POST" && /^\/api\/roles\/\d+\/apply$/.test(p)) {
    return applyToProject(u,p.split('/')[3],await body(req));
  }
  if(req.method==='PATCH'&&/^\/api\/applications\/\d+\/profile$/.test(p))return updateApplicationProfile(u,p.split('/')[3],await body(req));
  if (req.method === "POST" && p === "/api/projects") {
    const b=await body(req);
    return transaction(async c=>{
      const project=(await c.query('INSERT INTO projects(owner_id,title,description) VALUES($1,$2,$3) RETURNING *',[u.id,required(b.title),required(b.description)])).rows[0];
      await notifyProjectMatches(c,project.id);return project;
    });
  }
  if (req.method === "POST" && /^\/api\/projects\/\d+\/roles$/.test(p)) {
    const projectId=number(p.split('/')[3]),b=await body(req);
    return transaction(async c=>{
      const role=(await c.query('INSERT INTO project_roles(project_id,title,skills,capacity) SELECT id,$1,$2,$3 FROM projects WHERE id=$4 AND owner_id=$5 RETURNING *',[required(b.title),String(b.skills||'').slice(0,500),number(b.capacity),projectId,u.id])).rows[0];
      if(!role)throw fail(404,'Проект не найден');
      await notifyProjectMatches(c,projectId);return role;
    });
  }
  if (req.method === "GET" && p === "/api/applications")
    return projectApplications(u);
  if (req.method === "POST" && /^\/api\/applications\/\d+\/accept$/.test(p)) {
    const id = number(p.split("/")[3]);
    // владелец, статус отклика, блокировка и лимит мест — в функции accept_application
    // и триггере project_members_capacity (db/016)
    await pool.query("SELECT accept_application($1,$2)", [id, u.id]);
    return { ok: true };
  }
  throw fail(404, "Маршрут не найден");
}
http
  .createServer(async (req, res) => {
    try {
      if (!req.url.startsWith("/api/")) throw fail(404, "Маршрут не найден");
      if (["POST", "PUT", "DELETE", "PATCH"].includes(req.method)) {
        const origin = req.headers.origin;
        if (
          origin &&
          ![
            process.env.APP_ORIGIN || "http://localhost:5173",
            `http://localhost:${port}`,
          ].includes(origin)
        )
          throw fail(403, "Источник запроса запрещён");
      }
      const data = await main(req, res);
      if (!res.writableEnded) res.end(JSON.stringify(data));
    } catch (e) {
      console.error(e.message);
      const status = e.status || DB_ERRORS[e.code] || 500;
      res.statusCode = status;
      res.end(
        JSON.stringify({
          error:
            status === 500
              ? "Внутренняя ошибка сервера"
              : e.status || String(e.code).startsWith("IH")
                ? e.message
                : "Данные нарушают ограничения",
        }),
      );
    }
  })
  .listen(port, () => console.log(`API listening on ${port}`));
