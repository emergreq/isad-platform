import {pool} from './db.js';
import {fail,number} from './mvp-utils.js';
import {readProfileImage} from './profile-avatar.js';

export async function hackathonCover(req,res,user,id){
 const key=number(id);
 if(req.method==='GET'){
  const {rows:[event]}=await pool.query('SELECT cover_data,cover_mime FROM hackathons WHERE id=$1',[key]);
  if(!event?.cover_data)throw fail(404,'Обложка не найдена');
  res.setHeader('Content-Type',event.cover_mime);
  res.setHeader('X-Content-Type-Options','nosniff');
  res.end(event.cover_data);
  return;
 }
 if(!['teacher','coordinator'].includes(user.role)&&!(user.role==='curator'&&user.can_teach))throw fail(403,'Доступно организатору');
 if(!['PUT','DELETE'].includes(req.method))throw fail(405,'Метод не поддерживается');
 const {rows:[event]}=await pool.query('SELECT created_by FROM hackathons WHERE id=$1',[key]);
 if(!event||(user.role!=='coordinator'&&event.created_by!==user.id))throw fail(404,'Хакатон не найден');
 const image=req.method==='PUT'?await readProfileImage(req):{bytes:null,mime:null};
 await pool.query('UPDATE hackathons SET cover_data=$2,cover_mime=$3 WHERE id=$1',[key,image.bytes,image.mime]);
 return {ok:true};
}
