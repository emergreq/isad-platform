import React,{useState} from 'react';

export default function ProfileAvatar({name,hasAvatar,onUpdate}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[version,setVersion]=useState(0);
 async function change(file){
  if(!file)return;
  setBusy(true);setError('');
  try{
   if(file.size>2*1024*1024)throw Error('Максимальный размер — 2 МБ');
   const response=await fetch('/api/profile/avatar',{method:'PUT',body:file,headers:{'Content-Type':'application/octet-stream'}});
   if(!response.ok)throw Error((await response.json()).error);
   setVersion(v=>v+1);await onUpdate();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 async function remove(){
  setBusy(true);setError('');
  try{const response=await fetch('/api/profile/avatar',{method:'DELETE'});if(!response.ok)throw Error((await response.json()).error);await onUpdate();}
  catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <div className="profile-avatar-editor">
  <div className="profile-avatar-large">{hasAvatar?<img src={'/api/profile/avatar?v='+version} alt="Мой аватар"/>:name?.[0]}</div>
  <div><h3>Фото профиля</h3><label className="avatar-upload">Загрузить фото<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>change(e.target.files[0])}/></label>
   {hasAvatar&&<button className="link" disabled={busy} onClick={remove}>Удалить фото</button>}
   <small>PNG, JPEG или WebP, до 2 МБ.</small>{error&&<p className="error" role="alert">{error}</p>}
  </div>
 </div>;
}
