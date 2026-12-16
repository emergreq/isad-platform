import {pool,transaction} from './db.js';
import {fail,number} from './mvp-utils.js';
import {topics,roles} from './project-interests.js';

async function candidate(c,userId,body){
 const profile=(await c.query('SELECT bio,resume_file_id FROM user_profiles WHERE user_id=$1',[userId])).rows[0]||{};
 const fileId=body.resume_file_id||profile.resume_file_id;
 if(!fileId)throw fail(400,'Приложите резюме в PDF или добавьте его в личный кабинет');
 if(typeof fileId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(fileId))throw fail(400,'Некорректное резюме');
 const file=(await c.query("SELECT id FROM stored_files WHERE id=$1 AND owner_id=$2 AND material_id IS NULL AND purpose='personal' AND mime='application/pdf' AND NOT archived FOR SHARE",[fileId,userId])).rows[0];
 if(!file)throw fail(404,'Резюме недоступно. Загрузите собственный PDF');
 const skills=(await c.query('SELECT s.id,s.name FROM user_skills us JOIN skills s ON s.id=us.skill_id WHERE us.user_id=$1 ORDER BY s.name',[userId])).rows;
 const interests=(await c.query('SELECT topics,roles FROM project_interests WHERE user_id=$1',[userId])).rows[0]||{topics:[],roles:[]};
 if(body.save_resume===true)await c.query('INSERT INTO user_profiles(user_id,resume_file_id) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET resume_file_id=EXCLUDED.resume_file_id',[userId,file.id]);
 return {file_id:file.id,snapshot:{bio:profile.bio||'',skills,topics:interests.topics,roles:interests.roles}};
}

export async function applyToProject(user,roleId,body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw fail(400,'Некорректная заявка');
 if(!['student','headman'].includes(user.role))throw fail(403,'Доступно студентам');
 return transaction(async c=>{
  await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user.id]);
  const role=(await c.query('SELECT r.id,p.owner_id FROM project_roles r JOIN projects p ON p.id=r.project_id WHERE r.id=$1',[number(roleId)])).rows[0];
  if(!role)throw fail(404,'Роль не найдена');
  if(role.owner_id===user.id)throw fail(400,'Нельзя подать заявку в собственный проект');
  const profile=await candidate(c,user.id,body);
  const application=(await c.query('INSERT INTO applications(role_id,user_id,message,resume_file_id,profile_snapshot) VALUES($1,$2,$3,$4,$5) RETURNING id',[role.id,user.id,typeof body.message==='string'?body.message.trim().slice(0,2000):'',profile.file_id,JSON.stringify(profile.snapshot)])).rows[0];
  return {ok:true,id:application.id};
 });
}

export async function updateApplicationProfile(user,id,body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw fail(400,'Некорректная заявка');
 return transaction(async c=>{
  await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user.id]);
  const app=(await c.query("SELECT id FROM applications WHERE id=$1 AND user_id=$2 AND status='pending' FOR UPDATE",[number(id),user.id])).rows[0];
  if(!app)throw fail(404,'Заявка не найдена или уже рассмотрена');
  const profile=await candidate(c,user.id,body);
  await c.query('UPDATE applications SET resume_file_id=$2,profile_snapshot=$3,message=COALESCE($4,message) WHERE id=$1',[app.id,profile.file_id,JSON.stringify(profile.snapshot),typeof body.message==='string'?body.message.trim().slice(0,2000):null]);
  return {ok:true};
 });
}

export async function projectApplications(user){
 const rows=(await pool.query(`SELECT a.*,u.name applicant,r.title role,p.title project,
 CASE WHEN f.id IS NOT NULL THEN '/api/files/'||f.id END resume_url,f.original_name resume_name
 FROM applications a JOIN users u ON u.id=a.user_id JOIN project_roles r ON r.id=a.role_id JOIN projects p ON p.id=r.project_id
 LEFT JOIN stored_files f ON f.id=a.resume_file_id AND f.owner_id=a.user_id AND f.material_id IS NULL AND f.purpose='personal' AND f.mime='application/pdf' AND NOT f.archived
 WHERE p.owner_id=$1 OR a.user_id=$1 ORDER BY a.id DESC`,[user.id])).rows;
 return rows.map(a=>{const snapshot=a.profile_snapshot||{};return {...a,candidate:{bio:snapshot.bio||'',skills:(snapshot.skills||[]).map(s=>s.name),topics:topics.filter(t=>(snapshot.topics||[]).includes(t.key)).map(t=>t.label),roles:roles.filter(r=>(snapshot.roles||[]).includes(r.key)).map(r=>r.label)}};});
}
