import {pool} from './db.js';
import {fail,json} from './mvp-utils.js';

export async function groupOptions(c=pool){
 const known=(await c.query("SELECT id,name FROM groups WHERE name NOT IN ('ИСАД-101','ИСАД-102') ORDER BY name")).rows;
 const snapshot=(await c.query('SELECT entries FROM schedule_imports WHERE published_at IS NOT NULL ORDER BY published_at DESC,id DESC LIMIT 1')).rows[0];
 const options=new Map(known.map(g=>[g.name,g]));
 for(const entry of snapshot?.entries||[]){if(!options.has(entry.group))options.set(entry.group,{id:null,name:entry.group});}
 return [...options.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));
}

export async function setProfileSubgroup(req, user) {
 if (!['student', 'headman'].includes(user.role)) {
  throw fail(403, 'Подгруппу можно выбрать в студенческом кабинете');
 }
 const {subgroup} = await json(req);
 if (subgroup !== 1 && subgroup !== 2) {
  throw fail(400, 'Выберите подгруппу 1 или 2');
 }
 await pool.query(
  `INSERT INTO user_profiles (user_id, subgroup) VALUES ($1, $2)
   ON CONFLICT (user_id) DO UPDATE SET subgroup = EXCLUDED.subgroup`,
  [user.id, subgroup],
 );
 return {ok: true, subgroup};
}
