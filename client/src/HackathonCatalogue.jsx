import React,{useState} from 'react';

export default function HackathonCatalogue({items,me,staff,onChanged,formatDate,onAchievement}){
 const [selected,setSelected]=useState(null),[version,setVersion]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const event=items.find(h=>h.id===selected);
 const cover=h=>h.has_cover?'/api/hackathons/'+h.id+'/cover?v='+version:'/hackathon-cover.png';
 const range=h=>[h.starts_on&&formatDate(h.starts_on),h.ends_on&&formatDate(h.ends_on)].filter(Boolean).join(' — ');
 const editable=h=>staff&&(me.role==='coordinator'||h.created_by===me.id);
 async function update(h,file){
  setBusy(true);setError('');
  try{
   if(file&&file.size>2*1024*1024)throw Error('Обложка должна быть до 2 МБ');
   const response=await fetch('/api/hackathons/'+h.id+'/cover',{method:file?'PUT':'DELETE',...(file?{body:file,headers:{'Content-Type':'application/octet-stream'}}:{})});
   if(!response.ok)throw Error((await response.json()).error);
   setVersion(v=>v+1);await onChanged();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 if(event)return <div className="hackathon-detail">
  <button type="button" className="calendar-back" onClick={()=>{setSelected(null);setError('');}}>← Все хакатоны</button>
  <article className="hackathon-detail-card">
   <img className="hackathon-cover" src={cover(event)} alt="Обложка мероприятия"/>
   <div className="hackathon-detail-text">
    <span className="meta">{event.organizer||'Хакатон'}{event.is_demo?' · Пример':''}</span>
    <h2>{event.title}</h2>{range(event)&&<p className="hackathon-date">{range(event)}</p>}
    <p className="multiline">{event.is_demo?'Пример заполнения достижения и заявки.':event.description}</p>
    {event.is_demo&&<ol><li>Добавьте достижение, выберите этот хакатон, укажите проект и личный вклад.</li><li>Укажите результат, приложите ссылку на проект и сертификат при наличии.</li><li>Во вкладке «Заявки на зачёт» выберите предмет и отправьте заявку преподавателю.</li></ol>}
    <div className="toolbar">{event.source_url&&<a className="primary" href={event.source_url} target="_blank" rel="noreferrer">Открыть мероприятие ↗</a>}{!staff&&onAchievement&&<button type="button" className="achievement-add-button" onClick={()=>onAchievement(event.id)}><span aria-hidden="true">+</span> Добавить достижение</button>}</div>
    {editable(event)&&<div className="hackathon-cover-editor"><label>Обложка (PNG, JPEG, WebP до 2 МБ)<input disabled={busy} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{if(e.target.files[0])update(event,e.target.files[0]);}}/></label>{event.has_cover&&<button type="button" className="link" disabled={busy} onClick={()=>update(event,null)}>Удалить обложку</button>}</div>}
    {error&&<p className="error" role="alert">{error}</p>}
   </div>
  </article>
 </div>;
 return <div className="hackathon-catalog">{items.map(h=><button type="button" key={h.id} onClick={()=>setSelected(h.id)} className="hackathon-preview">
  <img className="hackathon-cover" src={cover(h)} alt=""/>
  <span className="hackathon-preview-body"><span className="meta">{h.organizer||'Хакатон'}{h.is_demo?' · Пример':''}</span><strong>{h.title}</strong>{range(h)&&<span className="hackathon-date">{range(h)}</span>}<span className="hackathon-preview-description">{h.is_demo?'Пример заполнения достижения':h.description}</span><span className="hackathon-preview-open">Подробнее →</span></span>
 </button>)}{!items.length&&<p className="empty">Хакатонов пока нет.</p>}</div>;
}
