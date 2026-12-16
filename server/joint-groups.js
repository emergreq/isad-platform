import {transaction,pool} from './db.js';
import {offering,json,fail,notify} from './mvp-utils.js';
import {groupOptions} from './profile-group.js';
export async function jointGroups(req,u,id){
 const o=await offering(u,id,true);
 if(req.method==='GET')return {primary_group:o.group_name,selected:(await pool.query('SELECT offering_group_names($1) names',[o.id])).rows[0].names,options:await groupOptions()};
 if(req.method==='POST'){
  const b=await json(req);
  return transaction(async c=>{
   await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[o.teacher_id]);
   await c.query('SELECT id FROM offerings WHERE id=$1 FOR UPDATE',[o.id]);
   const current=await offering(u,id,true,c);
   if(current.teacher_id!==o.teacher_id)throw fail(409,'Преподаватель изменился. Обновите страницу');
   if(typeof b.group!=='string'||!(await groupOptions(c)).some(g=>g.name===b.group))throw fail(400,'Выберите группу из списка');
   const group=(await c.query('INSERT INTO groups(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING *',[b.group])).rows[0];
   if((await c.query('SELECT 1 FROM offerings WHERE teacher_id=$1 AND course_id=$2 AND semester=$3 AND offering_has_group(id,$4)',[current.teacher_id,current.course_id,current.semester,group.id])).rowCount)throw fail(409,'Эта группа уже назначена вам по этому предмету и семестру');
   const created=(await c.query('INSERT INTO offerings(course_id,teacher_id,group_id,semester,assessment_type,completion_conditions) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[current.course_id,current.teacher_id,group.id,current.semester,current.assessment_type,current.completion_conditions])).rows[0];
   await c.query('INSERT INTO offering_groups(offering_id,group_id) VALUES($1,$2)',[created.id,group.id]);
   await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'offering',$2,'add_teaching_group',$3)",[u.id,created.id,JSON.stringify({source_offering_id:o.id,group_id:group.id})]);
   await notify(c,created.id,`teaching-group:${created.id}`,'Добавлен предмет: '+current.course,'Появился предмет для вашей группы','home',created.id);
   return {...created,title:current.course,group_name:group.name,group_names:[group.name]};
  });
 }
 if(req.method!=='PUT')throw fail(405,'Метод не поддерживается');
 const b=await json(req),options=await groupOptions();
 if(!Array.isArray(b.groups)||!b.groups.length||b.groups.length>20||b.groups.some(name=>!options.some(g=>g.name===name)))throw fail(400,'Выберите группы из списка');
 if(!b.groups.includes(o.group_name))throw fail(400,'Основная группа должна оставаться в списке');
 return transaction(async c=>{
  await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[o.teacher_id]);
  await c.query('SELECT id FROM offerings WHERE id=$1 FOR UPDATE',[o.id]);
  const current=await offering(u,id,true,c);
  if(current.teacher_id!==o.teacher_id)throw fail(409,'Преподаватель изменился. Обновите страницу');
  const ids=[];for(const name of [...new Set(b.groups)])ids.push((await c.query('INSERT INTO groups(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id',[name])).rows[0].id);
  if((await c.query('SELECT 1 FROM offerings other WHERE other.id<>$1 AND other.teacher_id=$2 AND other.course_id=$3 AND other.semester=$4 AND EXISTS(SELECT 1 FROM unnest($5::int[]) gid WHERE offering_has_group(other.id,gid))',[o.id,current.teacher_id,current.course_id,current.semester,ids])).rowCount)throw fail(409,'Одна из групп уже ведётся отдельно по этому предмету. Её нельзя незаметно объединить с существующими заданиями');
  await c.query('DELETE FROM offering_groups WHERE offering_id=$1',[o.id]);
  for(const gid of ids)await c.query('INSERT INTO offering_groups VALUES($1,$2)',[o.id,gid]);
  await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'offering',$2,'joint_groups',$3)",[u.id,o.id,JSON.stringify({groups:b.groups})]);
  await notify(c,o.id,`joint-groups:${o.id}:${Date.now()}`,'Совместные занятия: '+o.course,'Обновлён список групп предмета','home',o.id);
  return {ok:true};
 });
}
