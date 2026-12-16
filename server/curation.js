import {pool, transaction} from './db.js';
import {fail,number,json} from './mvp-utils.js';

export async function curation(req,u) {
  const path=new URL(req.url,'http://localhost').pathname;
  if(path!=='/api/curation'&&!/^\/api\/curation\/groups\/\d+\/(curator|headman)$/.test(path))return undefined;
  if(!['coordinator','curator'].includes(u.role))throw fail(403,'Доступно координатору или куратору');
  if(req.method==='GET'&&path==='/api/curation') {
    const groups=(await pool.query(`SELECT g.*,gc.curator_id,u.name curator FROM groups g LEFT JOIN group_curators gc ON gc.group_id=g.id LEFT JOIN users u ON u.id=gc.curator_id WHERE $2='coordinator' OR gc.curator_id=$1 ORDER BY g.name`,[u.id,u.role])).rows;
    const groupIds=groups.map(g=>g.id);
    const students=(await pool.query(`SELECT DISTINCT u.id,u.name,u.role,m.group_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.group_id=ANY($1::int[]) AND m.starts_on<=msk_today() AND (m.ends_on IS NULL OR m.ends_on>=msk_today()) AND u.role IN ('student','headman') AND u.disabled_at IS NULL ORDER BY u.name,u.id`,[groupIds])).rows;
    const headmen=(await pool.query(`SELECT h.*,u.name FROM headman_assignments h JOIN users u ON u.id=h.user_id WHERE h.group_id=ANY($1::int[]) AND h.starts_on<=msk_today() AND (h.ends_on IS NULL OR h.ends_on>=msk_today()) AND u.disabled_at IS NULL`,[groupIds])).rows;
    const curators=u.role==='coordinator'?(await pool.query("SELECT id,name,email FROM users WHERE role='curator' AND disabled_at IS NULL ORDER BY name")).rows:[];
    return {groups,students,headmen,curators};
  }
  const match=path.match(/^\/api\/curation\/groups\/(\d+)\/(curator|headman)$/);
  if(req.method!=='POST'||!match)throw fail(405,'Метод не поддерживается');
  const groupId=number(match[1]),kind=match[2],body=await json(req);
  if(kind==='curator'&&u.role!=='coordinator')throw fail(403,'Куратора назначает координатор');
  return transaction(async c=>{
    const group=(await c.query('SELECT * FROM groups WHERE id=$1 FOR UPDATE',[groupId])).rows[0];
    if(!group)throw fail(404,'Группа не найдена');
    if(u.role==='curator'&&!(await c.query('SELECT 1 FROM group_curators WHERE group_id=$1 AND curator_id=$2',[groupId,u.id])).rowCount)throw fail(403,'Это не ваша группа');
    if(kind==='curator') {
      const curatorId=number(body.curator_id);
      if(!(await c.query("SELECT 1 FROM users WHERE id=$1 AND role='curator' AND disabled_at IS NULL FOR UPDATE",[curatorId])).rowCount)throw fail(400,'Выберите действующего куратора');
      const previous=(await c.query('SELECT curator_id FROM group_curators WHERE group_id=$1',[groupId])).rows[0];
      if(previous?.curator_id===curatorId)return {unchanged:true};
      await c.query('INSERT INTO group_curators(group_id,curator_id,assigned_by) VALUES($1,$2,$3) ON CONFLICT(group_id) DO UPDATE SET curator_id=EXCLUDED.curator_id,assigned_by=EXCLUDED.assigned_by,assigned_at=now()',[groupId,curatorId,u.id]);
      await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'group',$2,'assign_curator',$3)",[u.id,groupId,JSON.stringify({previous_curator_id:previous?.curator_id||null,curator_id:curatorId})]);
      await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,'Вам назначена группа',$3,'curation',$4)",[curatorId,`curator:${groupId}:${Date.now()}`,group.name,groupId]);
      return {group_id:groupId,curator_id:curatorId};
    }
    const studentId=number(body.student_id);
    const student=(await c.query("SELECT id FROM users WHERE id=$1 AND role IN ('student','headman') AND disabled_at IS NULL FOR UPDATE",[studentId])).rows[0];
    if(!student)throw fail(400,'Выберите студента группы');
    const membership=(await c.query('SELECT m.* FROM memberships m WHERE m.user_id=$1 AND m.group_id=$2 AND m.starts_on<=msk_today() AND (m.ends_on IS NULL OR m.ends_on>=msk_today()) ORDER BY m.starts_on DESC LIMIT 1 FOR UPDATE',[studentId,groupId])).rows[0];
    if(!membership)throw fail(400,'Студент не состоит в этой группе');
    const old=(await c.query('SELECT * FROM headman_assignments WHERE group_id=$1 AND starts_on<=msk_today() AND (ends_on IS NULL OR ends_on>=msk_today()) FOR UPDATE',[groupId])).rows;
    if(old.length===1&&old[0].user_id===studentId)return {unchanged:true};
    // A same-day appointment has no earlier date interval to keep. Its full
    // previous record is preserved in the audit entry below.
    await c.query('DELETE FROM headman_assignments WHERE group_id=$1 AND starts_on=msk_today()',[groupId]);
    await c.query('UPDATE headman_assignments SET ends_on=msk_today()-1 WHERE group_id=$1 AND starts_on<msk_today() AND (ends_on IS NULL OR ends_on>=msk_today())',[groupId]);
    const result=(await c.query(`INSERT INTO headman_assignments(user_id,group_id,starts_on,ends_on) VALUES($1,$2,msk_today(),LEAST($3::date,(SELECT min(starts_on)-1 FROM headman_assignments WHERE group_id=$2 AND starts_on>msk_today()))) RETURNING *`,[studentId,groupId,membership.ends_on])).rows[0];
    await c.query("UPDATE users SET role='headman' WHERE id=$1",[studentId]);
    const previousIds=old.map(h=>h.user_id).filter(id=>id!==studentId);
    await c.query("UPDATE users u SET role='student' WHERE id=ANY($1::int[]) AND role='headman' AND NOT EXISTS(SELECT 1 FROM headman_assignments h WHERE h.user_id=u.id AND h.starts_on<=msk_today() AND (h.ends_on IS NULL OR h.ends_on>=msk_today()))",[previousIds]);
    await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'group',$2,'assign_headman',$3)",[u.id,groupId,JSON.stringify({previous:old,assignment:result})]);
    await c.query("INSERT INTO notifications(recipient_id,event_key,title,message,target_page,target_id) VALUES($1,$2,'Вы назначены старостой',$3,'profile',$4)",[studentId,`headman:${groupId}:${Date.now()}`,group.name,groupId]);
    return result;
  });
}
