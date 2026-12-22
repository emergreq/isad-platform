import {pool} from './db.js';
import {fail,number} from './mvp-utils.js';

export async function curatorOverview(req,user) {
  const url=new URL(req.url,'http://localhost');
  if(url.pathname!=='/api/curation/overview')return undefined;
  if(user.role!=='curator')throw fail(403,'Доступно куратору');
  if(req.method!=='GET')throw fail(405,'Метод не поддерживается');
  const groupId=url.searchParams.has('group_id')?number(url.searchParams.get('group_id')):null;
  const q=(sql,args=[user.id,groupId])=>pool.query(sql,args).then(r=>r.rows);
  const groups=await q('SELECT g.id,g.name FROM groups g JOIN group_curators gc ON gc.group_id=g.id WHERE gc.curator_id=$1 AND ($2::int IS NULL OR g.id=$2) ORDER BY g.name');
  if(groupId&&!groups.length)throw fail(403,'Это не ваша группа');
  const roster=`WITH roster AS (
    SELECT DISTINCT m.user_id student_id,m.group_id,u.name,g.name group_name
    FROM group_curators gc JOIN memberships m ON m.group_id=gc.group_id
    JOIN users u ON u.id=m.user_id JOIN groups g ON g.id=m.group_id
    WHERE gc.curator_id=$1 AND ($2::int IS NULL OR gc.group_id=$2)
      AND m.starts_on<=msk_today() AND (m.ends_on IS NULL OR m.ends_on>=msk_today())
      AND u.role IN ('student','headman') AND u.disabled_at IS NULL
  )`;
  const [students,attendance,results,debts]=await Promise.all([
    q(roster+' SELECT * FROM roster ORDER BY group_name,name'),
    q(roster+` SELECT DISTINCT r.student_id,r.group_id,s.id session_id,s.title,s.starts_at,c.title course,a.status
      FROM roster r JOIN attendance a ON a.student_id=r.student_id JOIN sessions s ON s.id=a.session_id
      JOIN offerings o ON o.id=s.offering_id JOIN courses c ON c.id=o.course_id
      WHERE offering_has_group(o.id,r.group_id) AND NOT s.cancelled
      ORDER BY s.starts_at DESC,r.student_id`),
    q(roster+` SELECT DISTINCT r.student_id,r.group_id,a.id assessment_id,a.title,a.kind,a.due_at,a.max_points,c.title course,
      ar.decision,ar.points,ar.grade,ar.feedback FROM roster r
      JOIN offerings o ON offering_has_group(o.id,r.group_id) JOIN courses c ON c.id=o.course_id
      JOIN assessments a ON a.offering_id=o.id LEFT JOIN assessment_results ar ON ar.assessment_id=a.id AND ar.student_id=r.student_id
      WHERE (a.event_id IS NULL OR EXISTS(SELECT 1 FROM calendar_events e WHERE e.id=a.event_id AND e.status='published'))
      ORDER BY a.due_at DESC,r.student_id`),
    q(roster+` SELECT DISTINCT r.student_id,r.group_id,d.id,d.reason,d.closed,d.created_at,c.title course
      FROM roster r JOIN debts d ON d.student_id=r.student_id JOIN offerings o ON o.id=d.offering_id JOIN courses c ON c.id=o.course_id
      WHERE offering_has_group(o.id,r.group_id) AND NOT d.closed ORDER BY d.created_at DESC,r.student_id`)
  ]);
  return {groups,students,attendance,results,debts};
}
