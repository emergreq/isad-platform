import {pool} from './db.js';
import {fail} from './mvp-utils.js';

const limit=2*1024*1024;
function imageType(bytes){
 if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
 throw fail(400,'Выберите PNG, JPEG или WebP');
}

export async function readProfileImage(req){
 const parts=[]; let size=0;
 for await(const chunk of req){
  size+=chunk.length;
  if(size>limit)throw fail(413,'Размер изображения должен быть до 2 МБ');
  parts.push(chunk);
 }
 const bytes=Buffer.concat(parts);
 return {bytes,mime:imageType(bytes)};
}
export async function profileAvatar(req,res,user){
 if(req.method==='GET'){
  const {rows:[profile]}=await pool.query('SELECT avatar_data,avatar_mime FROM user_profiles WHERE user_id=$1',[user.id]);
  if(!profile?.avatar_data)throw fail(404,'Аватар не загружен');
  res.setHeader('Content-Type',profile.avatar_mime);
  res.setHeader('X-Content-Type-Options','nosniff');
  res.end(profile.avatar_data);
  return;
 }
 if(req.method==='DELETE'){
  await pool.query('UPDATE user_profiles SET avatar_data=NULL,avatar_mime=NULL WHERE user_id=$1',[user.id]);
  return {ok:true};
 }
 if(req.method!=='PUT')throw fail(405,'Метод не поддерживается');
 const {bytes,mime}=await readProfileImage(req);
 await pool.query('INSERT INTO user_profiles(user_id,avatar_data,avatar_mime) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET avatar_data=EXCLUDED.avatar_data,avatar_mime=EXCLUDED.avatar_mime',[user.id,bytes,mime]);
 return {ok:true};
}
