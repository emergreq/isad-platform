import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const nextDay=date=>new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10);
const previousDay=date=>new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10);
const sqlName=name=>{if(!/^[a-z_][a-z_0-9]*$/.test(name))throw Error('Unexpected database identifier');return '"'+name+'"';};

export async function mergeDemoGroups(c,actorId){
 const report=[];
 for(const [oldName,newName] of [['ИСАД-101','БИВТ-25-6-1'],['ИСАД-102','БИВТ-25-6-2']]){
  const old=(await c.query('SELECT id FROM groups WHERE name=$1 FOR UPDATE',[oldName])).rows[0];if(!old)continue;
  const target=(await c.query('INSERT INTO groups(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id',[newName])).rows[0];
  const memberships=(await c.query('SELECT user_id,starts_on::text,ends_on::text FROM memberships WHERE group_id=ANY($1::int[]) ORDER BY user_id,starts_on FOR UPDATE',[[old.id,target.id]])).rows;
  const byUser=new Map();
  for(const row of memberships){const items=byUser.get(row.user_id)||[];const previous=items[items.length-1];
   if(previous&&(!previous.ends_on||row.starts_on<=nextDay(previous.ends_on)))previous.ends_on=!previous.ends_on||!row.ends_on?null:[previous.ends_on,row.ends_on].sort().at(-1);
   else items.push({...row});byUser.set(row.user_id,items);
  }
  await c.query('DELETE FROM memberships WHERE group_id=ANY($1::int[])',[[old.id,target.id]]);
  for(const [uid,rows] of byUser)for(const row of rows)await c.query('INSERT INTO memberships(user_id,group_id,starts_on,ends_on) VALUES($1,$2,$3,$4)',[uid,target.id,row.starts_on,row.ends_on]);
  const first=(await c.query('SELECT min(starts_on)::text date FROM headman_assignments WHERE group_id=$1',[target.id])).rows[0].date;
  const heads=(await c.query('SELECT user_id,starts_on::text,ends_on::text FROM headman_assignments WHERE group_id=$1',[old.id])).rows;
  for(const row of heads){const end=first?row.ends_on?[row.ends_on,previousDay(first)].sort()[0]:previousDay(first):row.ends_on;
   if(end&&end<row.starts_on)continue;
   await c.query('INSERT INTO headman_assignments(user_id,group_id,starts_on,ends_on) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[row.user_id,target.id,row.starts_on,end]);
  }
  await c.query('DELETE FROM headman_assignments WHERE group_id=$1',[old.id]);
  await c.query('INSERT INTO group_curators(group_id,curator_id,assigned_by,assigned_at) SELECT $2,curator_id,assigned_by,assigned_at FROM group_curators WHERE group_id=$1 ON CONFLICT DO NOTHING',[old.id,target.id]);
  await c.query('DELETE FROM group_curators WHERE group_id=$1',[old.id]);
  await c.query('INSERT INTO offering_groups(offering_id,group_id) SELECT offering_id,$2 FROM offering_groups WHERE group_id=$1 ON CONFLICT DO NOTHING',[old.id,target.id]);
  await c.query('DELETE FROM offering_groups WHERE group_id=$1',[old.id]);
  const offerings=(await c.query('SELECT * FROM offerings WHERE group_id=$1 FOR UPDATE',[old.id])).rows;
  for(const o of offerings){
   const canonical=(await c.query('SELECT id FROM offerings WHERE group_id=$1 AND course_id=$2 AND teacher_id=$3 AND semester=$4 ORDER BY id LIMIT 1',[target.id,o.course_id,o.teacher_id,o.semester])).rows[0];
   if(!canonical){await c.query('UPDATE offerings SET group_id=$2 WHERE id=$1',[o.id,target.id]);continue;}
   await c.query('INSERT INTO offering_groups(offering_id,group_id) SELECT $2,group_id FROM offering_groups WHERE offering_id=$1 ON CONFLICT DO NOTHING',[o.id,canonical.id]);
   await c.query('DELETE FROM offering_groups WHERE offering_id=$1',[o.id]);
   await c.query('INSERT INTO meeting_links(offering_id,weekday,url,provider,recordings_at_same_url) SELECT $2,weekday,url,provider,recordings_at_same_url FROM meeting_links WHERE offering_id=$1 ON CONFLICT DO NOTHING',[o.id,canonical.id]);
   await c.query('DELETE FROM meeting_links WHERE offering_id=$1',[o.id]);
   const refs=(await c.query("SELECT cl.relname table_name,a.attname column_name FROM pg_constraint fk JOIN pg_class cl ON cl.oid=fk.conrelid JOIN pg_attribute a ON a.attrelid=cl.oid AND a.attnum=fk.conkey[1] WHERE fk.contype='f' AND fk.confrelid='offerings'::regclass AND cardinality(fk.conkey)=1 AND cl.relname NOT IN ('offering_groups','meeting_links')")).rows;
   for(const ref of refs)await c.query(`UPDATE ${sqlName(ref.table_name)} SET ${sqlName(ref.column_name)}=$2 WHERE ${sqlName(ref.column_name)}=$1`,[o.id,canonical.id]);
   await c.query('DELETE FROM offerings WHERE id=$1',[o.id]);
  }
  await c.query('DELETE FROM groups WHERE id=$1',[old.id]);
  await c.query("INSERT INTO audit_events(actor_id,object_type,object_id,action,detail) VALUES($1,'group',$2,'merge_demo_group',$3)",[actorId,target.id,JSON.stringify({old_id:old.id,old_name:oldName,new_name:newName})]);
  report.push({from:oldName,to:newName});
 }
 return report;
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const {pool,transaction}=await import('../server/db.js');
 try{const actor=(await pool.query("SELECT id FROM users WHERE role='coordinator' AND disabled_at IS NULL ORDER BY id LIMIT 1")).rows[0];if(!actor)throw Error('Coordinator required');
  console.log(await transaction(c=>mergeDemoGroups(c,actor.id)));
 }finally{await pool.end();}
}
