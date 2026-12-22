import {pool,transaction} from './db.js';
import {workLink} from './submission-links.js';
import {assessmentSubmissionFormat,contestParticipantId,contestUrl} from './contest-submission.js';
import {fail,number,text,json,instant,offering,readAccess,notify,homeworkHistoryAccess} from './mvp-utils.js';
const student=u=>['student','headman'].includes(u.role);
const visible="(a.event_id IS NULL OR EXISTS(SELECT 1 FROM calendar_events e WHERE e.id=a.event_id AND e.status='published'))";
async function getAssessment(u,id,write=false,c=pool){
 const a=(await c.query('SELECT * FROM assessments WHERE id=$1',[number(id)])).rows[0];
 if(!a)throw fail(404,'Работа не найдена');await offering(u,a.offering_id,write,c);
 if(!write&&a.event_id&&!(await c.query("SELECT 1 FROM calendar_events WHERE id=$1 AND status='published'",[a.event_id])).rowCount)throw fail(404,'Работа недоступна');
 return a;
}
async function roster(c,a){return (await c.query(`SELECT u.id,u.name,COALESCE((SELECT string_agg(DISTINCT g.name,', ' ORDER BY g.name) FROM memberships m JOIN groups g ON g.id=m.group_id WHERE m.user_id=u.id AND offering_has_group($1,m.group_id) AND m.starts_on<=CURRENT_DATE AND (m.ends_on IS NULL OR m.ends_on>=CURRENT_DATE)),'') group_name,r.*,
 EXISTS(SELECT 1 FROM debts d WHERE d.assessment_id=$2 AND d.student_id=u.id AND NOT d.closed) has_debt
 FROM users u LEFT JOIN assessment_results r ON r.student_id=u.id AND r.assessment_id=$2
 WHERE u.role IN ('student','headman') AND (r.student_id IS NOT NULL OR (u.disabled_at IS NULL AND EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=u.id AND offering_has_group($1,m.group_id) AND m.starts_on<=CURRENT_DATE AND (m.ends_on IS NULL OR m.ends_on>=CURRENT_DATE)))) ORDER BY u.name,u.id`,[a.offering_id,a.id])).rows.map(r=>({...r,id:r.id}));}
export async function assessments(req,u){
 const url=new URL(req.url,'http://localhost'),path=url.pathname;let m;
 if(path==='/api/notifications'&&req.method==='GET'){
  await pool.query(`INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id)
   SELECT $1,'assessment-reminder:'||a.id||':'||extract(epoch FROM a.due_at)::bigint||':'||CASE WHEN a.due_at<=now()+interval '1 day' THEN 'day' ELSE 'week' END,
   CASE WHEN a.due_at<=now()+interval '1 day' THEN 'В ближайшие сутки: ' ELSE 'На этой неделе: ' END||a.title,
   c.title||' · '||to_char(a.due_at AT TIME ZONE 'Europe/Moscow','DD.MM HH24:MI')||' МСК','homework',a.id
   FROM assessments a JOIN offerings o ON o.id=a.offering_id JOIN courses c ON c.id=o.course_id
   WHERE ${readAccess} AND ${visible} AND a.due_at>=now() AND a.due_at<=now()+interval '7 days'
   AND ($2 IN ('teacher','coordinator') OR NOT EXISTS(SELECT 1 FROM assessment_results r WHERE r.assessment_id=a.id AND r.student_id=$1 AND r.decision='accepted')) ON CONFLICT DO NOTHING`,[u.id,u.role]);
 }
 if(path==='/api/assistant/teaching-summary'&&req.method==='GET'){
  if(!['teacher','coordinator'].includes(u.role)&&!(u.role==='curator'&&u.can_teach))throw fail(403,'Сводка доступна преподавателю');
  const oid=url.searchParams.get('offering_id');if(oid)await offering(u,oid,true);
  const work=(await pool.query(`SELECT a.*,c.title course,s.id session_id,s.title session_title,s.starts_at session_starts_at FROM assessments a LEFT JOIN homework h ON h.id=a.homework_id LEFT JOIN sessions s ON s.id=h.session_id JOIN offerings o ON o.id=a.offering_id JOIN courses c ON c.id=o.course_id WHERE ($2='coordinator' OR o.teacher_id=$1) AND ($3::int IS NULL OR o.id=$3) AND ${visible} ORDER BY a.due_at,a.id`,[u.id,u.role,oid?number(oid):null])).rows;
  const sections=[];
  for(const a of work){const students=await roster(pool,a);sections.push({...a,href:'#homework/assessment-'+a.id,students:students.map(r=>({id:r.id,name:r.name,group_name:r.group_name,decision:r.decision||'missing',points:r.points,grade:r.grade,submitted_at:r.submitted_at,late_hours:r.submitted_at&&new Date(r.submitted_at)>new Date(a.due_at)?Math.round((new Date(r.submitted_at)-new Date(a.due_at))/36000)/100:null,has_debt:r.has_debt})),review:students.filter(r=>r.decision==='submitted').length,accepted:students.filter(r=>r.decision==='accepted').length,missing:students.filter(r=>!r.decision).length});}
  const debts=(await pool.query(`SELECT d.id,d.student_id,d.offering_id,d.reason,d.assessment_id,u.name student,c.title course FROM debts d JOIN users u ON u.id=d.student_id JOIN offerings o ON o.id=d.offering_id JOIN courses c ON c.id=o.course_id WHERE NOT d.closed AND ($2='coordinator' OR o.teacher_id=$1) AND ($3::int IS NULL OR o.id=$3) AND NOT EXISTS(SELECT 1 FROM assessment_results r WHERE r.assessment_id=d.assessment_id AND r.student_id=d.student_id AND r.decision='accepted') ORDER BY c.title,u.name,d.id`,[u.id,u.role,oid?number(oid):null])).rows;
  return {generated_at:new Date().toISOString(),priorities:sections.filter(a=>a.review>0),upcoming:sections.filter(a=>new Date(a.due_at)>=new Date()).slice(0,10),works:sections,debts};
 }
 if (path === '/api/assessments' && req.method === 'GET') {
  const result = await pool.query(`
   WITH visible_work AS (
    SELECT a.*, c.title AS course, h.session_id, s.title AS session_title, COALESCE(NULLIF(a.contest_url,''),e.url) AS event_url, (e.id IS NOT NULL AND e.starts_at IS NULL) AS all_day,
           s.starts_at AS session_starts_at, row_to_json(r) AS result,
           r.points AS earned_points,
           CASE WHEN ${readAccess} THEN 'current' ELSE 'history' END AS access,
           CASE WHEN $2='coordinator' OR o.teacher_id=$1 THEN (
            SELECT json_build_object(
             'submitted', count(*) FILTER (WHERE ar.submitted_at IS NOT NULL),
             'accepted', count(*) FILTER (WHERE ar.decision='accepted'),
             'review', count(*) FILTER (WHERE ar.decision='submitted')
            )
            FROM assessment_results ar WHERE ar.assessment_id=a.id
           ) END AS totals
    FROM assessments a
    LEFT JOIN homework h ON h.id=a.homework_id
    LEFT JOIN sessions s ON s.id=h.session_id
    LEFT JOIN calendar_events e ON e.id=a.event_id
    LEFT JOIN assessment_results r ON r.assessment_id=a.id AND r.student_id=$1
    JOIN offerings o ON o.id=a.offering_id
    JOIN courses c ON c.id=o.course_id
    WHERE (${readAccess} OR (a.kind='homework' AND ${homeworkHistoryAccess})) AND ${visible}
   )
   SELECT visible_work.*,
          CASE WHEN $2 IN ('student','headman') AND access='current' THEN
           json_build_object(
            'points', sum(earned_points) FILTER (WHERE access='current') OVER by_offering,
            'maximum', sum(max_points) FILTER (WHERE access='current' AND earned_points IS NOT NULL) OVER by_offering
           )
          END AS offering_points
   FROM visible_work
   WINDOW by_offering AS (PARTITION BY offering_id)
   ORDER BY due_at DESC, id DESC
  `, [u.id, u.role]);
  return result.rows;
 }
 if(path==='/api/assessments'&&req.method==='POST'){
  const b=await json(req),o=await offering(u,b.offering_id,true);
  if(!['exam','test'].includes(b.kind))throw fail(400,'Выберите экзамен или контрольную');
  const format=assessmentSubmissionFormat(b.submission_format,b.kind),contestLink=contestUrl(b.contest_url,format);
  const title=text(b.title,220),due=instant(b.due_at),max=Number(b.max_points||100);if(!Number.isFinite(max)||max<=0||max>999999)throw fail(400,'Проверьте максимальный балл');
  return transaction(async c=>{
   const e=(await c.query("INSERT INTO calendar_events(offering_id,kind,title,description,event_date,starts_at,created_by) VALUES($1,'test',$2,$3,msk_day($4::timestamptz),$4,$5) RETURNING id",[o.id,title,String(b.description||'').slice(0,6000),due,u.id])).rows[0];
   const a=(await c.query('INSERT INTO assessments(offering_id,kind,title,description,due_at,max_points,event_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(event_id) DO UPDATE SET kind=EXCLUDED.kind,max_points=EXCLUDED.max_points RETURNING *',[o.id,b.kind,title,String(b.description||'').slice(0,6000),due,max,e.id,u.id])).rows[0];
   const configured=(await c.query('UPDATE assessments SET submission_format=$2,contest_url=$3 WHERE id=$1 RETURNING *',[a.id,format,contestLink])).rows[0];
   await notify(c,o.id,'assessment:'+a.id,title,'Добавлена работа','homework',a.id);return configured;
  });
 }
 if((m=path.match(/^\/api\/assessments\/(\d+)(?:\/(roster|submit|results))?$/))){
  const id=number(m[1]),action=m[2];
  if(req.method==='GET'&&action==='roster'){const a=await getAssessment(u,id,true);return roster(pool,a);}
  if(req.method==='PATCH'&&!action){const b=await json(req);return transaction(async c=>{
   await c.query('SELECT id FROM assessments WHERE id=$1 FOR UPDATE',[id]);const a=await getAssessment(u,id,true,c);
   const max=Number(b.max_points??a.max_points);if(!Number.isFinite(max)||max<=0||max>999999)throw fail(400,'Проверьте максимальный балл');
   if((await c.query('SELECT 1 FROM assessment_results WHERE assessment_id=$1 AND points>$2',[id,max])).rowCount)throw fail(409,'Уже выставлены баллы выше этого максимума');
   const format=assessmentSubmissionFormat(b.submission_format??a.submission_format,a.kind);
   const link=contestUrl(b.contest_url??a.contest_url,format);
   return (await c.query('UPDATE assessments SET max_points=$2,submission_format=$3,contest_url=$4 WHERE id=$1 RETURNING *',[id,max,format,link])).rows[0];
  });}
  if(req.method==='POST'&&action==='submit'){
   if(!student(u))throw fail(403,'Работу сдаёт студент');const b=await json(req);
   return transaction(async c=>{
    const account=(await c.query('SELECT name FROM users WHERE id=$1 FOR UPDATE',[u.id])).rows[0];
    await c.query('SELECT id FROM assessments WHERE id=$1 FOR UPDATE',[id]);
    const a=await getAssessment(u,id,false,c);
    const isContest=a.submission_format==='contest';
    const participantId=isContest?contestParticipantId(b.contest_participant_id):null;
    const participantName=isContest?account.name:null;
    const answer=isContest?'':String(b.answer||'').trim(),link=isContest?'':workLink(b.url);
    if(answer.length>12000)throw fail(400,'Ответ слишком длинный');
    if(!isContest&&!answer&&!link)throw fail(400,'Добавьте ответ или ссылку на работу');
    const previous=(await c.query('SELECT * FROM assessment_results WHERE assessment_id=$1 AND student_id=$2 FOR UPDATE',[id,u.id])).rows[0];
    if(previous?.decision==='accepted')throw fail(409,'Работа уже принята');
    const r=(await c.query(`INSERT INTO assessment_results(assessment_id,student_id,answer,url,submitted_at,contest_participant_id,contest_participant_name) VALUES($1,$2,$3,$4,now(),$5,$6) ON CONFLICT(assessment_id,student_id) DO UPDATE SET answer=EXCLUDED.answer,url=EXCLUDED.url,contest_participant_id=EXCLUDED.contest_participant_id,contest_participant_name=EXCLUDED.contest_participant_name,submitted_at=now(),decision='submitted',points=NULL,grade=NULL,feedback='',reviewed_by=NULL,reviewed_at=NULL,version=assessment_results.version+1 RETURNING *`,[id,u.id,answer,link,participantId,participantName])).rows[0];
    await c.query("INSERT INTO assessment_history(assessment_id,student_id,actor_id,action,snapshot) VALUES($1,$2,$2,'submit',$3)",[id,u.id,JSON.stringify({before:previous||null,after:r})]);return r;
   });
  }
  if(req.method==='POST'&&action==='results'){
   const b=await json(req);if(!Array.isArray(b.rows)||!b.rows.length||b.rows.length>500)throw fail(400,'Выберите результаты');
   return transaction(async c=>{
    await c.query('SELECT id FROM assessments WHERE id=$1 FOR UPDATE',[id]);const a=await getAssessment(u,id,true,c),students=await roster(c,a),allowed=new Set(students.map(x=>x.id)),seen=new Set();
    for(const row of b.rows){
     const sid=number(row.student_id);if(!allowed.has(sid)||seen.has(sid))throw fail(400,'Проверьте список студентов');seen.add(sid);
     const points=row.points===''||row.points==null?null:Number(row.points),grade=row.grade===''||row.grade==null?null:Number(row.grade),feedback=String(row.feedback||'');
     if(!['accepted','revision','rejected'].includes(row.decision)||points!==null&&(!Number.isFinite(points)||points<0||points>Number(a.max_points))||grade!==null&&(!Number.isInteger(grade)||grade<2||grade>5)||feedback.length>4000)throw fail(400,'Проверьте решение, баллы и оценку');
     if(row.decision==='accepted'&&grade===2)throw fail(400,'Оценка 2 не закрывает работу. Выберите «Не сдано»');
     const before=(await c.query('SELECT * FROM assessment_results WHERE assessment_id=$1 AND student_id=$2 FOR UPDATE',[id,sid])).rows[0];
     if(Number(row.version||0)!==Number(before?.version||0))throw fail(409,'Результат изменился. Откройте журнал заново');
     const after=(await c.query(`INSERT INTO assessment_results(assessment_id,student_id,decision,points,grade,feedback,reviewed_by,reviewed_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()) ON CONFLICT(assessment_id,student_id) DO UPDATE SET decision=EXCLUDED.decision,points=EXCLUDED.points,grade=EXCLUDED.grade,feedback=EXCLUDED.feedback,reviewed_by=EXCLUDED.reviewed_by,reviewed_at=now(),version=assessment_results.version+1 RETURNING *`,[id,sid,row.decision,points,grade,feedback,u.id])).rows[0];
     if(row.decision!=='accepted'){
      await c.query("INSERT INTO debts(student_id,offering_id,reason,source,created_by,assessment_id) SELECT $1,$2,$3,'assessment',$4,$5 WHERE NOT EXISTS(SELECT 1 FROM debts WHERE student_id=$1 AND assessment_id=$5 AND NOT closed)",[sid,a.offering_id,a.title,u.id,id]);
     }
     await c.query("INSERT INTO assessment_history(assessment_id,student_id,actor_id,action,snapshot) VALUES($1,$2,$3,'review',$4)",[id,sid,u.id,JSON.stringify({before:before||null,after})]);
     await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,$3,$4,'homework',$5)",[sid,'assessment-result:'+id+':'+sid+':'+after.version,a.title,row.decision==='accepted'?'Работа принята':row.decision==='revision'?'На доработку':'Работа не сдана',id]);
    }
    return {ok:true};
   });
  }
 }
 return undefined;
}
