import SubmissionLink from './SubmissionLink.jsx';
import React,{useEffect,useState} from 'react';
import FormDialog from './FormDialog.jsx';

export const achievementResults={participation:'Участие',prize:'Призовое место',winner:'Победа'};

export default function AchievementCards({items=[],hackathons,call,upload,onChanged}){
 const [selected,setSelected]=useState(null),[editing,setEditing]=useState(false),[events,setEvents]=useState(hackathons||[]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const achievement=items.find(item=>item.id===selected);
 useEffect(()=>{if(hackathons){setEvents(hackathons);return;}call('hackathons').then(setEvents).catch(e=>setError(e.message));},[hackathons]);
 async function save(event){
  event.preventDefault();setBusy(true);setError('');
  try {
   const form=new FormData(event.currentTarget),file=form.get('certificate');
   let certificate=achievement.certificate_file_id||null;
   if(file?.size)certificate=(await upload(file,{},true)).id;
   else if(form.has('remove_certificate'))certificate=null;
   await call('achievements/'+achievement.id,{
    title:form.get('title'),hackathon_id:form.get('hackathon_id')||null,
    github_url:form.get('github_url'),contribution:form.get('contribution'),
    result:form.get('result'),certificate_file_id:certificate
   },'PATCH');
   await onChanged();setEditing(false);
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 const close=()=>{setSelected(null);setEditing(false);setError('');};
 return <>
  <div className="achievement-card-list">{items.map(a=><button className="achievement-card" type="button" key={a.id} onClick={()=>{setSelected(a.id);setEditing(false);setError('');}}>
   <span className="achievement-symbol" aria-hidden="true">★</span><span><strong>{a.title}</strong><small>{a.hackathon||'Достижение'} · {achievementResults[a.result]}</small></span><span className="calendar-subject-arrow" aria-hidden="true">→</span>
  </button>)}</div>
  {error&&!achievement&&<p className="error" role="alert">{error}</p>}
  {achievement&&<FormDialog label={editing?'Редактировать достижение':'Достижение'} onClose={close} busy={busy}>
   {editing?<form className="form-panel" onSubmit={save}>
    <h3>Редактировать достижение</h3>
    <div className="form-grid">
     <label>Хакатон<select name="hackathon_id" defaultValue={achievement.hackathon_id||''}><option value="">Без привязки к хакатону</option>{events.map(h=><option key={h.id} value={h.id}>{h.title}</option>)}{achievement.hackathon_id&&!events.some(h=>h.id===achievement.hackathon_id)&&<option value={achievement.hackathon_id}>{achievement.hackathon||'Выбранный хакатон'}</option>}</select></label>
     <label>Название<input name="title" required maxLength={200} defaultValue={achievement.title}/></label>
     <label>Результат<select name="result" defaultValue={achievement.result}>{Object.entries(achievementResults).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
     <label>GitHub или GitVerse проекта<input type="url" name="github_url" defaultValue={achievement.github_url||''}/></label>
     <label>Личный вклад<textarea name="contribution" required maxLength={4000} defaultValue={achievement.contribution}/></label>
     <label>Сертификат PDF<input name="certificate" type="file" accept=".pdf,application/pdf"/></label>
     {achievement.certificate_file_id&&<label><input type="checkbox" name="remove_certificate"/> Удалить текущий сертификат</label>}
    </div>
    <p className="meta">Ранее отправленные заявки сохраняют сведения на момент подачи.</p>
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="toolbar"><button className="primary" disabled={busy}>{busy?'Сохраняем…':'Сохранить изменения'}</button><button type="button" className="link" onClick={()=>{setEditing(false);setError('');}}>Отмена</button></div>
   </form>:<section className="achievement-detail">
    <h2>{achievement.title}</h2>
    <dl className="record-fields"><div><dt>Хакатон</dt><dd>{achievement.hackathon||'Без привязки'}</dd></div><div><dt>Результат</dt><dd>{achievementResults[achievement.result]}</dd></div><div className="record-full"><dt>Личный вклад</dt><dd className="multiline">{achievement.contribution}</dd></div><div><dt>GitHub или GitVerse проекта</dt><dd>{achievement.github_url?<SubmissionLink value={achievement.github_url} repository>Открыть проект ↗</SubmissionLink>:'—'}</dd></div><div><dt>Сертификат</dt><dd>{achievement.certificate_file_id?<a href={'/api/files/'+achievement.certificate_file_id} target="_blank" rel="noreferrer">Открыть PDF ↗</a>:'—'}</dd></div></dl>
    <button type="button" className="primary" onClick={()=>setEditing(true)}>Редактировать достижение</button>
   </section>}
  </FormDialog>}
 </>;
}
