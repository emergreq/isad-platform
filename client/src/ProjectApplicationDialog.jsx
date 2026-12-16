import React,{useEffect,useState} from 'react';
import FormDialog from './FormDialog.jsx';

export default function ProjectApplicationDialog({target,api,onClose,onSaved}){
 const [profile,setProfile]=useState(null),[interests,setInterests]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;Promise.all([api('profile'),api('project-interests')]).then(([p,i])=>{if(active){setProfile(p);setInterests(i);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
 async function submit(e){
  e.preventDefault();setBusy(true);setError('');
  try{
   const f=new FormData(e.currentTarget),file=f.get('resume');let fileId=profile.resume_file_id;
   if(file?.size){
    const response=await fetch('/api/profile/files?'+new URLSearchParams({filename:file.name}),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
    const saved=await response.json();if(!response.ok)throw Error(saved.error||'Не удалось загрузить резюме');fileId=saved.id;
   }
   if(!fileId)throw Error('Приложите резюме в PDF');
   const path=target.application_id?`applications/${target.application_id}/profile`:`roles/${target.role_id}/apply`;
   await api(path,{method:target.application_id?'PATCH':'POST',body:JSON.stringify({message:f.get('message'),resume_file_id:fileId,save_resume:f.has('save_resume')})});
   await onSaved();onClose();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 const topics=interests?.topic_options.filter(t=>interests.topics.includes(t.key)).map(t=>t.label)||[];
 const roles=interests?.role_options.filter(r=>interests.roles.includes(r.key)).map(r=>r.label)||[];
 return <FormDialog onClose={onClose} busy={busy} label="Заявка в проект"><section className="form-panel">
  <h3>{target.application_id?'Обновить заявку':'Заявка в проект'}</h3><p>{target.project} · {target.role}</p>
  {error&&<p className="error" role="alert">{error}</p>}
  {!profile&&!error&&<p role="status">Загружаем профиль…</p>}
  {profile&&<form onSubmit={submit}>
   <div className="candidate-profile"><p><b>Навыки:</b> {profile.skills.map(s=>s.name).join(', ')||'Не указаны'}</p><p><b>Интересы:</b> {[...topics,...roles].join(', ')||'Не указаны'}</p>{profile.bio&&<p>{profile.bio}</p>}</div>
   <p className="meta">Владелец проекта увидит резюме и эту информацию из профиля.</p>
   {profile.resume_file_id&&<p><a href={`/api/files/${profile.resume_file_id}`} target="_blank" rel="noreferrer">Резюме из личного кабинета ↗</a></p>}
   <div className="form-grid"><label>{profile.resume_file_id?'Заменить резюме (необязательно, PDF)':'Резюме PDF — обязательно'}<input name="resume" type="file" accept=".pdf,application/pdf" required={!profile.resume_file_id}/></label><label>Сообщение автору<textarea name="message" maxLength={2000} defaultValue={target.message||''}/></label></div>
   <label className="interest-enabled"><input name="save_resume" type="checkbox" defaultChecked/>Сохранить резюме в личном кабинете</label>
   <div className="toolbar"><button className="primary" disabled={busy}>{busy?'Отправляем…':target.application_id?'Обновить':'Отправить заявку'}</button><button className="link" type="button" disabled={busy} onClick={onClose}>Отмена</button></div>
  </form>}
 </section></FormDialog>;
}
