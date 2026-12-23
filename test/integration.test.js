import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { spawn } from "node:child_process";
import { readFile,mkdtemp,rm } from "node:fs/promises";
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { migrationFiles } from "./migrations.js";
import ExcelJS from "exceljs";
import { hashPassword } from "../server/security.js";

test(
  "PostgreSQL and HTTP workflows in an isolated disposable database",
  { skip: process.env.RUN_INTEGRATION !== "1" },
  async (t) => {
    const source = new URL(
      process.env.DATABASE_URL || "postgres://isad:isad@db:5432/isad",
    );
    const admin = new pg.Pool({ connectionString: source.href });
    const name = `isad_test_${Date.now()}`;
    await admin.query(`CREATE DATABASE ${name}`);
    source.pathname = "/" + name;
    const db = new pg.Pool({ connectionString: source.href });
    const files=await mkdtemp(join(tmpdir(),'isad-application-files-'));
    let child;
    try {
      for (const file of await migrationFiles())
        await db.query(
          await readFile(new URL("../db/" + file, import.meta.url), "utf8"),
        );
      const password = "integration-pass";
      const hash = await hashPassword(password);
      for (const [n, role] of [
        ["student", "student"],
        ["headman", "headman"],
        ["teacher", "teacher"],
        ["coordinator", "coordinator"],
        ["other", "student"],
      ])
        await db.query(
          "INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,$4)",
          [n, n + "@example.org", hash, role],
        );
      await db.query(
        "INSERT INTO groups(name) VALUES('A'),('B');INSERT INTO memberships(user_id,group_id,starts_on) VALUES(1,1,'2025-01-01'),(2,1,'2025-01-01'),(5,2,'2025-01-01');INSERT INTO headman_assignments(user_id,group_id,starts_on) VALUES(2,1,'2025-01-01');INSERT INTO courses(title) VALUES('SQL');INSERT INTO offerings(course_id,teacher_id,group_id,semester) VALUES(1,3,1,'test')",
      );
      const port = 3198,
        base = `http://127.0.0.1:${port}/api/`;
      let output = "";
      child = spawn(process.execPath, ["server/index.js"], {
        env: { ...process.env, DATABASE_URL: source.href, PORT: String(port),FILES_DIR:files },
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (b) => (output += b));
      child.stderr.on("data", (b) => (output += b));
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error(output || "API start timeout")),
          10000,
        );
        const timer = setInterval(() => {
          if (output.includes("API listening")) {
            clearInterval(timer);
            clearTimeout(timeout);
            resolve();
          }
        }, 50);
        child.once("exit", () => {
          clearInterval(timer);
          clearTimeout(timeout);
          reject(Error(output));
        });
      });
      const cookies = {};
      for (const n of [
        "student",
        "headman",
        "teacher",
        "coordinator",
        "other",
      ]) {
        const r = await fetch(base + "login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: n + "@example.org", password }),
        });
        assert.equal(r.status, 200);
        cookies[n] = r.headers.get("set-cookie").split(";")[0];
      }
      const request = async (role, path, method = "GET", data) => {
        const response = await fetch(base + path, {
          method,
          headers: {
            cookie: cookies[role] || "",
            "Content-Type": "application/json",
          },
          body: data === undefined ? undefined : JSON.stringify(data),
        });
        const result = await response.json();
        return { ...result, status: response.status, data: result };
      };
      let session, homework, debt, retake, project, position;
      await t.test(
        "teacher creates teaching objects, student cannot mutate",
        async () => {
          const r = await request("teacher", "sessions", "POST", {
            offering_id: 1,
            title: "JOIN",
            starts_at: "2026-11-03T09:00:00+03:00",
            room: "A1",
          });
          assert.equal(r.status, 200);
          session = r.id;
          const h = await request("teacher", "homework", "POST", {
            session_id: session,
            title: "Task",
            description: "ER model",
            due_at: "2026-12-01T12:00:00Z",
          });
          assert.equal(h.status, 200);
          homework = h.id;
          assert.equal(
            (
              await request("student", "sessions", "POST", {
                offering_id: 1,
                title: "bad",
                starts_at: "2026-11-03",
                room: "A",
              })
            ).status,
            403,
          );
          assert.equal(
            (await request("other", `homework/${homework}/done`, "POST", {}))
              .status,
            404,
          );
          assert.equal((await request("other", "sessions")).data.length, 0);
        },
      );
      await t.test(
        "headman roster, audit and membership boundaries",
        async () => {
          assert.equal(
            (await request("student", `sessions/${session}/roster`)).status,
            403,
          );
          assert.equal(
            (
              await request(
                "headman",
                `sessions/${session}/attendance`,
                "PUT",
                { student_id: 5, status: "present" },
              )
            ).status,
            400,
          );
          assert.equal(
            (
              await request(
                "headman",
                `sessions/${session}/attendance`,
                "PUT",
                { student_id: 1, status: "present" },
              )
            ).status,
            200,
          );
          assert.equal(
            (
              await request(
                "headman",
                `sessions/${session}/attendance`,
                "PUT",
                { student_id: 1, status: "absent" },
              )
            ).status,
            400,
          );
          assert.equal(
            (
              await request(
                "teacher",
                `sessions/${session}/attendance`,
                "PUT",
                { student_id: 1, status: "late", reason: "Corrected" },
              )
            ).status,
            200,
          );
          assert.equal(
            (await request("teacher", `sessions/${session}/roster`)).history
              .length,
            2,
          );
        },
      );
      await t.test(
        "moving a session preserves homework and attendance; cancellation stops editing",
        async () => {
          assert.equal(
            (
              await request("teacher", `sessions/${session}`, "PATCH", {
                room: "A2",
              })
            ).status,
            200,
          );
          assert.equal(
            (await request("student", "homework")).data[0].id,
            homework,
          );
          assert.equal(
            (await request("student", "attendance")).data[0].status,
            "late",
          );
          await request("teacher", `sessions/${session}`, "PATCH", {
            cancelled: true,
          });
          assert.equal(
            (
              await request(
                "headman",
                `sessions/${session}/attendance`,
                "PUT",
                { student_id: 1, status: "present" },
              )
            ).status,
            409,
          );
          await request("teacher", `sessions/${session}`, "PATCH", {
            cancelled: false,
          });
        },
      );
      await t.test(
        "XLSX matches marks and includes three sheets and audit",
        async () => {
          const r = await fetch(
            base + `offerings/1/attendance.xlsx?from=2026-11-01&to=2026-11-30`,
            { headers: { cookie: cookies.headman } },
          );
          assert.equal(r.status, 200);
          const b = new ExcelJS.Workbook();
          await b.xlsx.load(Buffer.from(await r.arrayBuffer()));
          assert.deepEqual(
            b.worksheets.map((x) => x.name),
            ["Посещаемость", "Сводка", "Сведения"],
          );
          const data = b.worksheets[0].getSheetValues();
          assert.ok(data.some((row) => row && row.includes("О")));
          assert.equal(
            (await db.query("SELECT count(*)::int n FROM attendance_exports"))
              .rows[0].n,
            1,
          );
        },
      );
      await t.test(
        "unmarking preserves audit and expired headman assignments deny access",
        async () => {
          assert.equal(
            (
              await request(
                "headman",
                `sessions/${session}/attendance`,
                "PUT",
                {
                  student_id: 1,
                  status: "unmarked",
                  reason: "Reset incorrect mark",
                },
              )
            ).status,
            200,
          );
          assert.equal((await request("student", "attendance")).data.length, 0);
          assert.equal(
            (await request("headman", `sessions/${session}/roster`)).history[0]
              .status,
            "unmarked",
          );
          await db.query("UPDATE headman_assignments SET ends_on='2026-10-31'");
          assert.equal(
            (await request("headman", `sessions/${session}/roster`)).status,
            403,
          );
          await db.query("UPDATE headman_assignments SET ends_on=NULL");
        },
      );
      await t.test(
        "debts require an explicit teacher action and retake capacity is atomic",
        async () => {
          assert.equal((await request("student", "debts")).data.length, 0);
          const d = await request("teacher", "debts", "POST", {
            offering_id: 1,
            student_id: 1,
            reason: "Exam",
            source: "Teacher record",
          });
          assert.equal(d.status, 200);
          debt = d.id;
          const d2 = await request("teacher", "debts", "POST", {
            offering_id: 1,
            student_id: 2,
            reason: "Exam",
            source: "Teacher record",
          });
          const r = await request("teacher", "retakes", "POST", {
            offering_id: 1,
            starts_at: "2099-01-01T10:00:00Z",
            room: "A",
            capacity: 1,kind:"debt_day",debt_ids:[debt,d2.id],
          });
          assert.equal(r.status, 200);
          retake = r.id;
          const requests = await Promise.all([
            request("student", `retakes/${retake}/register`, "POST", {
              debt_id: debt,
            }),
            request("headman", `retakes/${retake}/register`, "POST", {
              debt_id: d2.id,
            }),
          ]);
          assert.deepEqual(requests.map((x) => x.status).sort(), [200, 409]);
          assert.equal((await request("other", "debts")).data.length, 0);
          const winner = (
            await db.query("SELECT debt_id FROM retake_registrations")
          ).rows[0].debt_id;
          assert.equal(
            (
              await request("teacher", `retakes/${retake}/result`, "POST", {
                debt_id: winner,
                result: "passed",
                note: "Exam passed",
              })
            ).status,
            200,
          );
          assert.equal(
            (await db.query("SELECT closed FROM debts WHERE id=$1", [winner]))
              .rows[0].closed,
            true,
          );
        },
      );
      await t.test('applications require owned resumes and share only submitted profile snapshots',async()=>{
        const upload=async actor=>{
          const r=await fetch(base+'profile/files?filename=resume.pdf',{method:'POST',headers:{cookie:cookies[actor]},body:Buffer.from('%PDF-1.4\n% opaque resume access fixture\n%%EOF')});
          assert.equal(r.status,200);return (await r.json()).id;
        };
        const p=await request('teacher','projects','POST',{title:'Candidate project',description:'Test profile access'});
        const role=await request('teacher',`projects/${p.id}/roles`,'POST',{title:'ML engineer',skills:'Python',capacity:2});
        assert.equal((await request('student',`roles/${role.id}/apply`,'POST',{message:'No CV'})).status,400);
        const resume=await upload('student'),foreign=await upload('headman');
        await db.query('INSERT INTO user_profiles(user_id,resume_file_id) VALUES(2,$1) ON CONFLICT(user_id) DO UPDATE SET resume_file_id=EXCLUDED.resume_file_id',[foreign]);
        const fileStatus=async(actor,id)=>(await fetch(base+'files/'+id,{headers:{cookie:cookies[actor]}})).status;
        assert.equal(await fileStatus('teacher',resume),404);
        assert.equal((await request('student',`roles/${role.id}/apply`,'POST',{resume_file_id:foreign})).status,404);
        const notPdf='00000000-0000-4000-8000-000000000001';
        await db.query("INSERT INTO stored_files(id,owner_id,original_name,storage_name,mime,size,checksum) VALUES($1,1,'not-resume.txt','not-resume.txt','text/plain',1,'fixture')",[notPdf]);
        assert.equal((await request('student',`roles/${role.id}/apply`,'POST',{resume_file_id:notPdf})).status,404);
        const skill=(await db.query("INSERT INTO skills(name) VALUES('Candidate Python') RETURNING id")).rows[0].id;
        await db.query("INSERT INTO user_profiles(user_id,bio) VALUES(1,'Original bio') ON CONFLICT(user_id) DO UPDATE SET bio=EXCLUDED.bio");
        await db.query('INSERT INTO user_skills(user_id,skill_id) VALUES(1,$1)',[skill]);
        assert.equal((await request('student','project-interests','PUT',{topics:['ml'],roles:['ml_engineer'],enabled:true})).status,200);
        const applied=await request('student',`roles/${role.id}/apply`,'POST',{message:'Candidate',resume_file_id:resume,save_resume:true,profile_snapshot:{bio:'FORGED'}});
        assert.equal(applied.status,200);const aid=applied.id;
        assert.equal((await db.query('SELECT resume_file_id FROM user_profiles WHERE user_id=1')).rows[0].resume_file_id,resume);
        const item=(await request('teacher','applications')).data.find(a=>a.id===aid);
        assert.equal(item.candidate.bio,'Original bio');assert.ok(item.candidate.skills.includes('Candidate Python'));assert.deepEqual(item.candidate.topics,['ML / ИИ']);
        assert.equal(item.resume_url,'/api/files/'+resume);assert.equal(await fileStatus('teacher',resume),200);assert.equal(await fileStatus('other',resume),404);
        assert.ok(!(await request('other','applications')).data.some(a=>a.id===aid));
        await db.query("UPDATE user_profiles SET bio='Changed profile' WHERE user_id=1");await db.query('DELETE FROM user_skills WHERE user_id=1');
        assert.equal((await request('teacher','applications')).data.find(a=>a.id===aid).candidate.bio,'Original bio');
        assert.equal((await request('teacher',`applications/${aid}/profile`,'PATCH',{resume_file_id:resume})).status,404);
        const next=await upload('student');
        assert.equal((await request('student',`applications/${aid}/profile`,'PATCH',{resume_file_id:next})).status,200);
        assert.equal((await request('teacher','applications')).data.find(a=>a.id===aid).candidate.bio,'Changed profile');
        assert.equal(await fileStatus('teacher',resume),404);assert.equal(await fileStatus('teacher',next),200);
        assert.equal((await request('teacher',`applications/${aid}/accept`,'POST',{})).status,200);
        assert.equal((await request('student',`applications/${aid}/profile`,'PATCH',{resume_file_id:resume})).status,404);
        await db.query('UPDATE stored_files SET archived=true WHERE id=$1',[next]);assert.equal(await fileStatus('teacher',next),404);
      });
      await t.test(
        "concurrent project decisions cannot exceed the last place",
        async () => {
          project = (
            await request("teacher", "projects", "POST", {
              title: "Portal",
              description: "Build a portal",
            })
          ).id;
          position = (
            await request("teacher", `projects/${project}/roles`, "POST", {
              title: "Frontend",
              skills: "React",
              capacity: 1,
            })
          ).id;
          assert.equal((await request("student", `roles/${position}/apply`, "POST", {
            message: "Hello",
          })).status,200);
          assert.equal((await request("headman", `roles/${position}/apply`, "POST", {
            message: "Hello",
          })).status,200);
          const list = (await request("teacher", "applications")).data.filter(a=>a.role_id===position);
          assert.equal(
            (
              await request(
                "other",
                `applications/${list[0].id}/accept`,
                "POST",
                {},
              )
            ).status,
            404,
          );
          const results = await Promise.all(
            list.map((x) =>
              request("teacher", `applications/${x.id}/accept`, "POST", {}),
            ),
          );
          assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
          assert.equal(
            (
              await db.query(
                "SELECT count(*)::int n FROM project_members WHERE project_id=$1",
                [project],
              )
            ).rows[0].n,
            1,
          );
        },
      );
      await t.test(
        "materials accept only web links and preserve versions",
        async () => {
          assert.equal(
            (
              await request("teacher", "materials", "POST", {
                offering_id: 1,
                title: "Bad",
                url: "javascript:alert(1)",
              })
            ).status,
            400,
          );
          const m = await request("teacher", "materials", "POST", {
            offering_id: 1,
            title: "SQL",
            url: "https://example.org/v1",
          });
          assert.equal(
            (
              await request("teacher", `materials/${m.id}`, "PATCH", {
                title: "SQL v2",
                url: "https://example.org/v2",
              })
            ).version,
            2,
          );
          assert.equal(
            (
              await db.query(
                "SELECT count(*)::int n FROM material_history WHERE material_id=$1",
                [m.id],
              )
            ).rows[0].n,
            2,
          );
          assert.equal((await request("other", "materials")).data.length, 0);
        },
      );
      await t.test(
        "unpublished schedule is invisible and publication is idempotent",
        async () => {
          const entries = [{ title: "Sample", group: "A" }];
          await db.query(
            "INSERT INTO schedule_imports(checksum,entries,source_url,created_by) VALUES($1,$2,$3,4)",
            ["testhash", JSON.stringify(entries), "https://example.org"],
          );
          const s = (await db.query("SELECT id FROM schedule_imports")).rows[0];
          assert.equal(
            (await request("student", "schedule")).entries.length,
            0,
          );
          assert.equal(
            (await request("student", `schedule/${s.id}/publish`, "POST", {}))
              .status,
            403,
          );
          assert.equal(
            (
              await request(
                "coordinator",
                `schedule/${s.id}/publish`,
                "POST",
                {},
              )
            ).status,
            200,
          );
          assert.equal(
            (await request("student", "schedule")).entries[0].title,
            "Sample",
          );
          assert.equal(
            (
              await request(
                "coordinator",
                `schedule/${s.id}/publish`,
                "POST",
                {},
              )
            ).unchanged,
            true,
          );
        },
      );
      await t.test('assessment review, grades and linked debts are authoritative',async()=>{
        const unrelated=(await db.query('SELECT closed FROM debts WHERE id=$1',[debt])).rows[0].closed;
        const a=(await request('teacher','assessments')).data.find(a=>a.homework_id===homework);assert.ok(a);
        assert.equal((await request('other',`assessments/${a.id}/submit`,'POST',{answer:'no'})).status,404);
        assert.equal((await request('student',`assessments/${a.id}/roster`)).status,404);
        assert.equal((await request('student',`assessments/${a.id}/submit`,'POST',{answer:'My SQL answer'})).status,200);
        const submit=(await request('student','assessments')).data.find(x=>x.id===a.id).result;
        assert.equal(submit.decision,'submitted');
        assert.equal((await request('student',`assessments/${a.id}/results`,'POST',{rows:[{student_id:1,decision:'accepted',version:1}]})).status,404);
        const review=(decision,points,grade,version)=>request('teacher',`assessments/${a.id}/results`,'POST',{rows:[{student_id:1,decision,points,grade,version}]});
        assert.equal((await review('accepted',101,5,1)).status,400);
        assert.equal((await review('accepted',10,2,1)).status,400);
        assert.equal((await review('rejected',10,2,1)).status,200);
        assert.equal((await db.query('SELECT count(*)::int n FROM debts WHERE assessment_id=$1 AND student_id=1 AND NOT closed',[a.id])).rows[0].n,1);
        assert.equal((await request('student',`assessments/${a.id}/submit`,'POST',{url:'https://example.org/solution'})).status,200);
        assert.equal((await db.query('SELECT closed FROM debts WHERE assessment_id=$1',[a.id])).rows[0].closed,false);
        assert.equal((await review('accepted',80,4,2)).status,409);
        assert.equal((await review('accepted',80,4,3)).status,200);
        assert.equal((await db.query('SELECT closed FROM debts WHERE assessment_id=$1',[a.id])).rows[0].closed,true);
        assert.equal((await db.query('SELECT closed FROM debts WHERE id=$1',[debt])).rows[0].closed,unrelated);
        assert.equal((await request('student',`assessments/${a.id}/submit`,'POST',{answer:'Again'})).status,409);
        assert.equal((await request('teacher','debts','POST',{offering_id:1,student_id:1,reason:'Same accepted work',source:'journal',assessment_id:a.id})).status,409);
        const exam=await request('teacher','assessments','POST',{offering_id:1,kind:'exam',title:'SQL exam',due_at:'2026-12-20T12:00:00+03:00',max_points:50});assert.equal(exam.status,200);
        assert.ok((await request('student','calendar?kind=exam')).data.some(e=>e.title==='SQL exam'));
        assert.equal((await request('other','calendar?kind=exam')).data.some(e=>e.title==='SQL exam'),false);
        assert.equal((await request('student','calendar?kind=unknown')).status,400);
        const sessionCalendar=(await request('student','calendar?from=2026-01-01&to=2026-12-31')).data.find(e=>e.source_type==='session'&&e.source_id===session);
        assert.ok(sessionCalendar.tasks.some(t=>t.id===a.id));
        assert.ok((await request('student','calendar?from=2026-12-01&to=2026-12-31')).data.some(e=>e.title==='SQL exam'&&e.assessment_kind==='exam'));
        const fromCalendar=await request('teacher','calendar-events','POST',{offering_id:1,kind:'exam',title:'Exam from calendar',event_date:'2026-12-21'});assert.equal(fromCalendar.status,200);assert.ok((await request('student','calendar?from=2026-12-01&to=2026-12-31')).data.some(e=>e.title==='Exam from calendar'&&e.assessment_kind==='exam'));
        assert.equal((await request('teacher',`assessments/${exam.id}/results`,'POST',{rows:[{student_id:2,decision:'accepted',grade:5,points:45,version:0}]})).status,200);
        assert.equal((await request('teacher',`assessments/${exam.id}`,'PATCH',{max_points:40})).status,409);
        const summary=await request('teacher','assistant/teaching-summary');assert.equal(summary.status,200);assert.ok(summary.data.works.some(x=>x.id===exam.id));assert.equal(summary.data.debts.some(d=>d.assessment_id===a.id),false);
        assert.equal((await request('other','assistant/teaching-summary')).status,403);
      });
      await t.test('teacher priorities and deadline reminders use real submitted results',async()=>{
        const near=new Date(Date.now()+4*3600000).toISOString(),later=new Date(Date.now()+2*86400000).toISOString();
        const a=await request('teacher','assessments','POST',{offering_id:1,kind:'test',title:'Near control',due_at:near});
        const b=await request('teacher','assessments','POST',{offering_id:1,kind:'test',title:'Later control',due_at:later});
        assert.equal(a.status,200);assert.equal(b.status,200);
        for(const work of [b,a])assert.equal((await request('student',`assessments/${work.id}/submit`,'POST',{answer:'Sent'})).status,200);
        const summary=(await request('teacher','assistant/teaching-summary')).data;
        assert.deepEqual(summary.priorities.filter(x=>[a.id,b.id].includes(x.id)).map(x=>x.id),[a.id,b.id]);
        assert.equal(summary.works.find(x=>x.id===a.id).review,1);
        assert.equal(summary.debts.some(d=>d.assessment_id===a.id),false);
        const notes=(await request('teacher','notifications')).data;
        assert.ok(notes.some(n=>n.target_id===a.id&&n.event_key.startsWith('assessment-reminder:')&&n.href===`#homework/assessment-${a.id}`));
        const count=(await db.query("SELECT count(*)::int n FROM notifications WHERE recipient_id=3 AND event_key LIKE 'assessment-reminder:%'")).rows[0].n;
        await request('teacher','notifications');
        assert.equal((await db.query("SELECT count(*)::int n FROM notifications WHERE recipient_id=3 AND event_key LIKE 'assessment-reminder:%'")).rows[0].n,count);
        const other=(await request('other','notifications')).data;assert.equal(other.some(n=>n.target_id===a.id&&n.event_key.startsWith('assessment-reminder:')),false);
      });
      await t.test('assistant routes questions only among courses available to the signed-in user',async()=>{
        const general=await request('student','assistant/route','POST',{query:'Ближайший дедлайн?',context:{course_id:999,intent:'debts'}});assert.equal(general.status,200);assert.equal(general.intent,'deadlines');assert.equal(general.course_id,null);
        const scoped=await request('student','assistant/route','POST',{query:'Когда дедлайн?',course_id:1});assert.equal(scoped.status,200);assert.equal(scoped.course_id,1);
        assert.equal((await request('other','assistant/route','POST',{query:'Долги?',course_id:1})).status,404);
        assert.equal((await request('student','assistant/route','POST',{query:'Срок?',course_id:999999})).status,404);
      });
      await t.test('coordinator assigns an active teacher; account disabling revokes access', async () => {
        for (const actor of ['student','teacher']) {
          assert.equal((await request(actor, 'offerings/1/teacher', 'POST', {teacher_id:3})).status, 403);
        }
        assert.equal((await request('coordinator', 'offerings/1/teacher', 'POST', {teacher_id:1})).status, 400);
        const created = await request('coordinator', 'users', 'POST', {name:'New teacher', email:'new-teacher@example.org', password:'new-teacher-test-password', role:'teacher'});
        assert.equal(created.status, 200);
        const teacherId = created.id;
        assert.equal((await db.query('SELECT count(*)::int n FROM offerings WHERE teacher_id=$1', [teacherId])).rows[0].n, 0);
        assert.equal((await request('coordinator', 'offerings/999999/teacher', 'POST', {teacher_id:teacherId})).status, 404);
        const login = await fetch(base+'login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'new-teacher@example.org', password:'new-teacher-test-password'})});
        assert.equal(login.status, 200);
        cookies.newTeacher = login.headers.get('set-cookie').split(';')[0];
        const beforeSessions = (await db.query('SELECT count(*)::int n FROM sessions WHERE offering_id=1')).rows[0].n;
        assert.equal((await request('coordinator', 'offerings/1/teacher', 'POST', {teacher_id:teacherId})).status, 200);
        assert.equal((await request('newTeacher', 'offerings')).data.some(o => o.id === 1), true);
        assert.equal((await request('teacher', 'offerings')).data.some(o => o.id === 1), false);
        assert.equal((await request('teacher', 'sessions', 'POST', {offering_id:1,title:'Not allowed',starts_at:'2026-12-15T10:00:00+03:00'})).status, 404);
        assert.equal((await db.query('SELECT count(*)::int n FROM sessions WHERE offering_id=1')).rows[0].n, beforeSessions);
        assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE action='assign_teacher' AND object_id=1")).rows[0].n, 1);
        assert.equal((await request('newTeacher','notifications')).data.some(n => n.title === 'Вам назначен предмет'), true);
        await db.query('UPDATE users SET disabled_at=now() WHERE id=$1', [teacherId]);
        assert.equal((await request('newTeacher','me')).status, 401);
        const deniedLogin = await fetch(base+'login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'new-teacher@example.org',password:'new-teacher-test-password'})});
        assert.equal(deniedLogin.status, 401);
        assert.equal((await request('coordinator','directory')).data.users.some(u => u.id === teacherId), false);
        assert.equal((await request('coordinator','offerings/1/teacher','POST',{teacher_id:teacherId})).status, 400);
      });
      await t.test('curator sees own groups and appoints only their current students', async () => {
        const created=await request('coordinator','users','POST',{name:'Curator',email:'curator@example.org',password:'curator-test-password',role:'curator'});
        assert.equal(created.status,200);
        const login=await fetch(base+'login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'curator@example.org',password:'curator-test-password'})});
        assert.equal(login.status,200);cookies.curator=login.headers.get('set-cookie').split(';')[0];
        for(const actor of ['student','teacher','headman'])assert.equal((await request(actor,'curation')).status,403);
        assert.equal((await request('curator','curation')).data.groups.length,0);
        assert.equal((await request('curator','curation/groups/1/curator','POST',{curator_id:created.id})).status,403);
        assert.equal((await request('coordinator','curation/groups/1/curator','POST',{curator_id:3})).status,400);
        assert.equal((await request('coordinator','curation/groups/1/curator','POST',{curator_id:created.id})).status,200);
        const visible=(await request('curator','curation')).data;
        assert.deepEqual(visible.groups.map(g=>g.id),[1]);
        assert.equal(visible.students.every(s=>s.group_id===1),true);
        for(const actor of ['student','teacher','headman'])assert.equal((await request(actor,'curation/overview')).status,403);
        const summary=await request('curator','curation/overview?group_id=1');
        assert.equal(summary.status,200);
        assert.ok(summary.data.students.length>0);
        assert.ok(summary.data.students.every(s=>s.group_id===1));
        assert.ok(summary.data.results.every(s=>s.group_id===1));
        assert.ok(summary.data.attendance.every(s=>s.group_id===1));
        assert.ok(summary.data.debts.every(s=>s.group_id===1));
        assert.equal((await request('curator','curation/overview?group_id=2')).status,403);
        assert.equal((await request('curator','me')).can_teach,false);
        const otherOffering=(await db.query("INSERT INTO offerings(course_id,teacher_id,group_id,semester) VALUES(1,3,2,'curator-scope') RETURNING id")).rows[0].id;
        const hackathonId=(await db.query("INSERT INTO hackathons(title) VALUES('Curator scope example') RETURNING id")).rows[0].id;
        const myAchievement=(await db.query("INSERT INTO achievements(owner_id,hackathon_id,title,contribution) VALUES(1,$1,'Mine','Contribution') RETURNING id",[hackathonId])).rows[0].id;
        const otherAchievement=(await db.query("INSERT INTO achievements(owner_id,hackathon_id,title,contribution) VALUES(5,$1,'Other','Contribution') RETURNING id",[hackathonId])).rows[0].id;
        const myCredit=await request('student','credit-requests','POST',{offering_id:1,achievement_id:myAchievement,requested_scope:'assignment'});
        const otherCredit=await request('other','credit-requests','POST',{offering_id:otherOffering,achievement_id:otherAchievement,requested_scope:'assignment'});
        assert.equal(myCredit.status,200);assert.equal(otherCredit.status,200);
        const visibleCredits=await request('curator','credit-requests');
        assert.equal(visibleCredits.status,200);
        assert.ok(visibleCredits.data.some(c=>c.id===myCredit.id));
        assert.ok(!visibleCredits.data.some(c=>c.id===otherCredit.id));
        assert.equal((await request('curator','credit-requests/'+myCredit.id+'/decision','POST',{version:1,status:'rejected',comment:'No'})).status,404);
        assert.equal((await request('curator','hackathons')).status,200);

        const original=3;
        assert.equal((await request('coordinator','offerings/1/teacher','POST',{teacher_id:created.id})).status,200);
        const dual=await request('curator','me');
        assert.equal(dual.role,'curator');assert.equal(dual.can_teach,true);
        assert.equal((await request('curator','assistant/teaching-summary')).status,200);
        assert.equal((await request('curator','curation/overview?group_id=1')).status,200);
        assert.equal((await request('coordinator','offerings/1/teacher','POST',{teacher_id:original})).status,200);
        assert.equal((await request('curator','me')).can_teach,false);

        assert.equal((await request('curator','directory')).status,403);
        assert.equal((await request('curator','users','POST',{name:'No',email:'no@example.org',password:'not-allowed-password',role:'coordinator'})).status,403);
        assert.equal((await request('curator','curation/groups/2/headman','POST',{student_id:5})).status,403);
        assert.equal((await request('curator','curation/groups/1/headman','POST',{student_id:5})).status,400);
        assert.equal((await request('curator','curation/groups/1/headman','POST',{student_id:1})).status,200);
        assert.equal((await request('student','me')).role,'headman');
        assert.equal((await request('headman','me')).role,'student');
        assert.equal((await db.query('SELECT count(*)::int n FROM headman_assignments WHERE group_id=1 AND starts_on<=msk_today() AND (ends_on IS NULL OR ends_on>=msk_today())')).rows[0].n,1);
        assert.equal((await request('curator','curation/groups/1/headman','POST',{student_id:1})).unchanged,true);
        const changes=await Promise.all([request('curator','curation/groups/1/headman','POST',{student_id:2}),request('curator','curation/groups/1/headman','POST',{student_id:1})]);
        assert.equal(changes.every(r=>r.status===200),true);
        assert.equal((await db.query('SELECT count(*)::int n FROM headman_assignments WHERE group_id=1 AND starts_on<=msk_today() AND (ends_on IS NULL OR ends_on>=msk_today())')).rows[0].n,1);
        const second=await request('coordinator','users','POST',{name:'Second curator',email:'second-curator@example.org',password:'curator-test-password',role:'curator'});
        assert.equal((await request('coordinator','curation/groups/1/curator','POST',{curator_id:second.id})).status,200);
        assert.equal((await request('curator','curation')).data.groups.length,0);
        assert.equal((await request('curator','curation/groups/1/headman','POST',{student_id:2})).status,403);
      });
      await t.test('demo group merge preserves work identifiers and adjacent memberships',async()=>{
        const {mergeDemoGroups}=await import('../scripts/merge-demo-groups.js');
        const old=(await db.query("INSERT INTO groups(name) VALUES('ИСАД-101') RETURNING id")).rows[0].id;
        const target=(await db.query("INSERT INTO groups(name) VALUES('БИВТ-25-6-1') RETURNING id")).rows[0].id;
        const member=(await db.query("INSERT INTO users(name,email,password_hash,role) SELECT 'Merge fixture','merge-test@example.org',password_hash,'student' FROM users WHERE id=1 RETURNING id")).rows[0].id;
        await db.query("INSERT INTO memberships(user_id,group_id,starts_on,ends_on) VALUES($1,$2,'2025-01-01','2025-12-31'),($1,$3,'2026-01-01',NULL)",[member,old,target]);
        const legacy=(await db.query("INSERT INTO offerings(course_id,teacher_id,group_id,semester) VALUES(1,3,$1,'merge-test') RETURNING id",[old])).rows[0].id;
        const canonical=(await db.query("INSERT INTO offerings(course_id,teacher_id,group_id,semester) VALUES(1,3,$1,'merge-test') RETURNING id",[target])).rows[0].id;
        const sid=(await db.query("INSERT INTO sessions(offering_id,title,starts_at) VALUES($1,'Keep session',now()) RETURNING id",[legacy])).rows[0].id;
        const mid=(await db.query("INSERT INTO materials(offering_id,title,url) VALUES($1,'Keep material','https://example.org') RETURNING id",[legacy])).rows[0].id;
        const c=await db.connect();try{await c.query('BEGIN');await mergeDemoGroups(c,4);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
        assert.equal((await db.query('SELECT 1 FROM groups WHERE id=$1',[old])).rowCount,0);
        assert.equal((await db.query('SELECT offering_id FROM sessions WHERE id=$1',[sid])).rows[0].offering_id,canonical);
        assert.equal((await db.query('SELECT offering_id FROM materials WHERE id=$1',[mid])).rows[0].offering_id,canonical);
        const membership=(await db.query('SELECT starts_on::text,ends_on FROM memberships WHERE user_id=$1 AND group_id=$2',[member,target])).rows;
        assert.equal(membership.length,1);assert.equal(membership[0].starts_on,'2025-01-01');assert.equal(membership[0].ends_on,null);
      });
    } finally {
      if (child) {
        child.kill("SIGTERM");
        await new Promise((resolve) => child.once("exit", resolve));
      }
      await db.end();
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
      await rm(files,{recursive:true,force:true});
    }
  },
);

    } finally {
      try {
        if (child && child.exitCode === null &&
            child.signalCode === null) {
          const exited = new Promise(resolve =>
            child.once("exit", resolve)
          );
          child.kill("SIGTERM");
          await exited;
        }

        await db.end();

        for (let attempt = 0; ; attempt++) {
          try {
            await admin.query(`DROP DATABASE ${name}`);
            break;
          } catch (error) {
            if (error.code !== "55006" || attempt >= 4) {
              throw error;
            }

            await new Promise(resolve =>
              setTimeout(resolve, 500)
            );
          }
        }
      } finally {
        await admin.end();
        await rm(files, { recursive: true, force: true });
      }
    }
