import {pool} from './db.js';
import {fail,number} from './mvp-utils.js';

export async function teacherAttendanceSummary(req,user){
  if(!['teacher','coordinator'].includes(user.role)&&!(user.role==='curator'&&user.can_teach))throw fail(403,'Сводка доступна преподавателю');
  const raw=new URL(req.url,'http://localhost').searchParams.get('course_id');
  const courseId=raw?number(raw):null;
  return (await pool.query(`SELECT o.id offering_id,o.course_id,c.title course,u.id student_id,u.name,
    count(*) FILTER(WHERE a.status='absent')::int absent,
    count(*) FILTER(WHERE a.status='excused')::int excused,
    count(*) FILTER(WHERE a.status='late')::int late,
    count(*) FILTER(WHERE a.status='present')::int present
    FROM attendance a JOIN sessions s ON s.id=a.session_id JOIN offerings o ON o.id=s.offering_id
    JOIN courses c ON c.id=o.course_id JOIN users u ON u.id=a.student_id
    WHERE NOT s.cancelled AND ($2='coordinator' OR o.teacher_id=$1) AND ($3::int IS NULL OR o.course_id=$3)
    GROUP BY o.id,o.course_id,c.title,u.id,u.name ORDER BY c.title,u.name`,[user.id,user.role,courseId])).rows;
}
