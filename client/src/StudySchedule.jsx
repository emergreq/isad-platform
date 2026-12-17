import {moscowDay} from './today-schedule.js';
import FormDialog from './FormDialog.jsx';
import React,{useEffect,useState} from 'react';
import {scheduleDays,weekdays} from './study-view.js';
import {teachingGroupNames,teachingGroupLabel,teacherScheduleEntries} from './teaching-groups.js';
import {courseKey,includesScheduleAudience,scheduleAudienceLabel} from '../../server/schedule-links.js';
import {calendarWeek} from '../../server/schedule-calendar.js';

async function previewSchedule(){const r=await fetch('/api/schedule/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const result=await r.json();if(!r.ok)throw Error(result.error);return result;}

export default function StudySchedule({source,coordinator,mutate,offerings=[],teacher=false}){
 const [review,setReview]=useState(null), [decisions,setDecisions]=useState({});
 const [adding,setAdding]=useState(false),[moving,setMoving]=useState(null);
 const [course,setCourse]=useState('2 курс'),[group,setGroup]=useState(''),[sub,setSub]=useState(String(source?.subgroup||1)),[week,setWeek]=useState(()=>localStorage.getItem('isad.schedule.week')||'upper'),[preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{setSub(String(source?.subgroup||1));},[source?.subgroup]);
 useEffect(()=>{if(source?.calendar)setWeek(calendarWeek(new Date(Date.now()+3*3600000).toISOString().slice(0,10),source.calendar));},[source?.calendar?.anchor_monday,source?.calendar?.anchor_week]);
 const entries=source?.entries||[],personal=source?.personal;
 const courses=[...new Set(entries.map(x=>x.sheet))];
 const activeCourse=courses.includes(course)?course:courses[0]||'';
 const groups=teacher?offerings.map(o=>String(o.id)):personal?(source?.groups||[]).map(g=>g.name):[...new Set(entries.filter(x=>x.sheet===activeCourse).map(x=>x.group))];
 const selected=groups.includes(group)?group:groups[0]||'';
 const selectedOffering=teacher?offerings.find(o=>String(o.id)===selected):null;
 const groupLabel=teacher?(selectedOffering?teachingGroupLabel(selectedOffering):'Группа не назначена'):selected;
 const rows=teacher?teacherScheduleEntries(source,offerings,{offeringId:selected,week}):entries.filter(x=>(personal||x.sheet===activeCourse)&&x.group===selected&&String(x.subgroup)===sub&&x.week===week);
 const days=scheduleDays(rows).filter(d=>d.entries.length);
 const notices=(source?.announcements||[]).filter(x=>['announcement','consultation'].includes(x.kind)||x.rescheduled_at||x.status==='cancelled').filter(x=>teacher?selectedOffering&&(x.offering_id?String(x.offering_id)===selected:courseKey(x.course)===courseKey(selectedOffering.title)&&(x.group_names||[x.group_name]).some(g=>teachingGroupNames(selectedOffering).includes(g))):(x.group_names||[x.group_name]).includes(selected)&&includesScheduleAudience(x.schedule_audience,selected,sub));
 const owned=teacher?(selectedOffering?[selectedOffering]:[]):offerings.filter(o=>(o.group_names||[o.group_name]).includes(selected));
 const date=value=>new Date(value+'T12:00:00+03:00').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long'});
 const stamp=value=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
 function moveForm(entry){const base=new Date(Date.parse(source.week_from+'T12:00:00Z')+weekdays.indexOf(entry.day)*86400000).toISOString().slice(0,10);const old=entry.reschedule?.original_starts_at,target=entry.reschedule?.starts_at;setMoving({...entry,originalDate:old?new Date(new Date(old).getTime()+3*3600000).toISOString().slice(0,10):base,originalTime:old?new Date(old).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'}):entry.time.split(' — ')[0],targetDate:target?new Date(new Date(target).getTime()+3*3600000).toISOString().slice(0,10):base,targetTime:target?new Date(target).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'}):entry.time.split(' — ')[0]});}
 async function saveMove(e){e.preventDefault();setBusy(true);setError('');try{const f=new FormData(e.currentTarget);await mutate('sessions/reschedule',{offering_id:moving.editable_offering_id,session_id:moving.reschedule?.session_id,title:moving.title,original_starts_at:`${f.get('original_date')}T${f.get('original_time')}:00+03:00`,starts_at:`${f.get('date')}T${f.get('time')}:00+03:00`,reason:f.get('reason')});setMoving(null);}catch(e){setError(e.message);}finally{setBusy(false);}}
 function announce(entry){
  const date=new Date(Date.parse(source.week_from+'T12:00:00Z')+weekdays.indexOf(entry.day)*86400000).toISOString().slice(0,10);
  setError('');setAdding({offering_id:entry.editable_offering_id,title:entry.title,date,time:entry.time.split(' — ')[0],url:entry.meeting_url||''});
 }
 async function saveAnnouncement(e){e.preventDefault();setBusy(true);setError('');try{const b=Object.fromEntries(new FormData(e.currentTarget));b.kind='announcement';b.starts_at=b.time?`${b.event_date}T${b.time}:00+03:00`:null;delete b.time;await mutate('calendar-events',b);setAdding(false);}catch(e){setError(e.message);}finally{setBusy(false);}}
 function resetReview() {
  setReview(null);
  setDecisions({});
 }
 async function publishSchedule(event) {
  event.preventDefault();
  const effectiveFrom = new FormData(event.currentTarget).get('effective_from');
  const path = 'schedule/'+preview.id+'/publish';
  setBusy(true);
  setError('');
  try {
   if (!review) {
    const response = await fetch('/api/'+path, {
     method:'POST',
     headers:{'Content-Type':'application/json'},
     body:JSON.stringify({effective_from:effectiveFrom,review:true}),
    });
    const checked = await response.json();
    if (!response.ok) throw Error(checked.error);
    if (checked.unchanged) {
     setPreview(null);
    } else {
     setReview(checked);
    }
   } else {
    await mutate(path,{effective_from:effectiveFrom,review_token:review.review_token,decisions});
    setPreview(null);
    resetReview();
   }
  } catch (error) {
   setError(error.message);
   if (review) resetReview();
  } finally {
   setBusy(false);
  }
 }
 return <section className="study-schedule">
  <div className="section-head schedule-tools">{coordinator&&<button className="primary" disabled={busy} onClick={async()=>{setBusy(true);try{resetReview();setPreview(await previewSchedule());setError('');}catch(e){setError(e.message);}finally{setBusy(false);}}}>{busy?'Проверяем…':'Проверить обновление'}</button>}</div>
  {groups.length<=1&&groupLabel&&<div className="schedule-summary"><span className="schedule-group">{groupLabel}</span></div>}
  {error&&<p className="error" role="alert">{error}</p>}
  {preview && <FormDialog onClose={() => setPreview(null)} busy={busy} label="Обновление расписания">
   <form className="form-panel" onSubmit={publishSchedule}>
    <h3>Новая версия расписания</h3>
    <p>{preview.entries.length} записей · {preview.groups.join(', ')}</p>
    <label>Действует с
     <input type="date" name="effective_from" min={moscowDay(Date.now())} defaultValue={moscowDay(Date.now())} onChange={resetReview} disabled={busy} required />
    </label>
    {review && (review.conflicts.length ? <>
     <h4>Занятия, требующие решения</h4>
     {review.conflicts.map(conflict => <label key={conflict.id}>
      <strong>{conflict.title} · {conflict.group_names.join(', ')}</strong>
      <span>{stamp(conflict.starts_at)}{conflict.room ? ' · '+conflict.room : ''}</span>
      {(conflict.has_homework || conflict.has_attendance || conflict.cancelled) && <small>
       {[conflict.has_homework && 'Есть ДЗ',conflict.has_attendance && 'Есть отметки',
         conflict.cancelled && 'Занятие отменено'].filter(Boolean).join(' · ')}
      </small>}
      <select value={decisions[conflict.id] || ''} disabled={busy} required
       onChange={event => setDecisions({...decisions,[conflict.id]:event.target.value})}>
       <option value="">Выберите действие</option>
       <option value="keep">Оставить как отдельное занятие</option>
       {conflict.candidates.map(slot => <option key={slot.slot_key} value={slot.slot_key}>
        Сопоставить с парой {stamp(slot.starts_at)}{slot.room ? ' · '+slot.room : ''}
        {slot.schedule_audience?.length ? ' · '+scheduleAudienceLabel(slot.schedule_audience) : ''}
       </option>)}
      </select>
     </label>)}
    </> : <p>Расхождений с созданными занятиями нет.</p>)}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="toolbar">
     <button className="primary" disabled={busy}>{review ? 'Опубликовать' : 'Проверить занятия'}</button>
     <button type="button" className="link" onClick={() => setPreview(null)}>Закрыть</button>
    </div>
   </form>
  </FormDialog>}
  <div className="filters schedule-filters">
   {!personal&&!teacher&&<label>Курс<select value={activeCourse} onChange={e=>{setCourse(e.target.value);setGroup('');}}>{courses.map(c=><option key={c}>{c}</option>)}</select></label>}
   {groups.length>1&&<label>Группа<select value={selected} onChange={e=>setGroup(e.target.value)}>{groups.map(g=><option key={g} value={g}>{teacher?teachingGroupLabel(offerings.find(o=>String(o.id)===g)):g}</option>)}</select></label>}
   {!teacher&&<label>Подгруппа<select value={sub} onChange={e=>setSub(e.target.value)}><option value="1">1 подгруппа</option><option value="2">2 подгруппа</option></select></label>}
   <fieldset className="week-picker"><legend>Неделя</legend><button type="button" aria-pressed={week==='upper'} onClick={()=>{setWeek('upper');localStorage.setItem('isad.schedule.week','upper');}}>Верхняя</button><button type="button" aria-pressed={week==='lower'} onClick={()=>{setWeek('lower');localStorage.setItem('isad.schedule.week','lower');}}>Нижняя</button></fieldset>
  </div>
  {moving&&<FormDialog onClose={()=>setMoving(null)} busy={busy} label="Перенос занятия"><form className="form-panel" onSubmit={saveMove}><div className="section-head"><h3>Перенос: {moving.title}</h3><button type="button" className="link" onClick={()=>setMoving(null)}>Закрыть</button></div><div className="form-grid"><label>Исходная дата<input name="original_date" type="date" defaultValue={moving.originalDate} required/></label><label>Исходное время (МСК)<input name="original_time" type="time" defaultValue={moving.originalTime} required/></label><label>Новая дата<input name="date" type="date" defaultValue={moving.targetDate} required/></label><label>Новое время (МСК)<input name="time" type="time" defaultValue={moving.targetTime} required/></label><label>Причина переноса<textarea name="reason" required maxLength={1000}/></label></div><button className="primary" disabled={busy}>{busy?'Сохраняем…':'Перенести и уведомить группу'}</button></form>{error&&<p className="error" role="alert">{error}</p>}</FormDialog>}
  <section className="schedule-notices" aria-label="Изменения на этой неделе">{notices.length>0&&<div className="section-head"><h3>Изменения на этой неделе</h3></div>}
   {adding&&<FormDialog onClose={()=>setAdding(false)} busy={busy} label="Анонс занятия"><form className="form-panel" onSubmit={saveAnnouncement}><div className="form-grid"><label>Предмет<select name="offering_id" required defaultValue={adding.offering_id}>{owned.map(o=><option key={o.id} value={o.id}>{o.title} · {teachingGroupLabel(o)}</option>)}</select></label><label>Название<input name="title" required maxLength={250} defaultValue={adding.title}/></label><label>Дата<input name="event_date" type="date" min={source?.week_from} max={source?.week_to} defaultValue={adding.date} required/></label><label>Время по Москве (необязательно)<input name="time" type="time" defaultValue={adding.time}/></label><label>Ссылка на занятие (HTTPS)<input name="url" type="url" defaultValue={adding.url}/></label><label>Объявление<textarea name="description" maxLength={6000}/></label></div><div className="toolbar"><button className="primary" disabled={busy}>Опубликовать анонс</button><button type="button" className="link" onClick={()=>setAdding(false)}>Закрыть</button></div></form>{error&&<p className="error" role="alert">{error}</p>}</FormDialog>}
   {notices.length?<div className="schedule-notice-grid">{notices.map(n=><article key={n.key} className={`schedule-notice ${n.status==='cancelled'?'cancelled':''}`}><div className="notice-date">{n.rescheduled_at?'Перенос занятия':date(n.date)}{!n.rescheduled_at&&n.starts_at?' · '+new Date(n.starts_at).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'})+' МСК':n.rescheduled_at?'':''}</div><span className="meta">{({announcement:'Анонс занятия',test:'Контрольная',deadline:'Дедлайн',session:'Занятие',coursework:'Курсовая',consultation:'Консультация'})[n.kind]} · {n.course}</span><h4>{n.title}</h4>{n.rescheduled_at&&<div className="reschedule-warning">{stamp(n.original_starts_at)} → {stamp(n.starts_at)} МСК{n.reschedule_reason&&<small>{n.reschedule_reason}</small>}</div>}{n.status==='cancelled'&&<p>Отменено{n.cancellation_reason?': '+n.cancellation_reason:''}</p>}{n.description&&<p className="multiline">{n.description}</p>}{n.topics&&<p className="multiline">Темы: {n.topics}</p>}<div className="schedule-links">{n.meeting_url&&n.status!=='cancelled'&&<a href={n.meeting_url} target="_blank" rel="noreferrer">Подключиться ↗</a>}{n.recording_url&&<a href={n.recording_url} target="_blank" rel="noreferrer">Запись ↗</a>}{n.url&&n.status!=='cancelled'&&<a href={n.url} target="_blank" rel="noreferrer">{n.kind==='announcement'?'Открыть занятие':'Открыть источник'} ↗</a>}</div></article>)}</div>:null}
  </section>
  {personal&&!selected?<p className="empty">Добавьте группу в разделе «Мой профиль», чтобы увидеть своё расписание.</p>:personal&&!entries.length?<p className="empty">Для группы {selected} расписание ещё не загружено. Материалы появятся после добавления преподавателем.</p>:!days.length?<p className="empty">На эту неделю занятий нет</p>:<div className="schedule-days">{days.map(d=><section className="schedule-day" key={d.day} aria-label={d.day}>
   <header className="schedule-day-heading"><span className="day-monogram">{['ПН','ВТ','СР','ЧТ','ПТ','СБ','ВС'][d.index]}</span><h3>{d.day}</h3></header>
   <div className="day-lessons">{d.entries.length?d.entries.map(x=><article className="schedule-lesson" key={x.key}>
    <div className="lesson-clock"><time>{x.time?.split(' — ')[0]}</time><span>{x.time?.split(' — ')[1]}</span></div>
    <div className="lesson-info"><h4>{x.title}</h4>{x.teacher&&<p>{x.teacher}</p>}<div className="lesson-tags">{x.room&&<span>{x.room}</span>}</div>{x.reschedule&&<div className="reschedule-warning">Перенесено на {stamp(x.reschedule.starts_at)} МСК<small>{x.reschedule.reason}</small><a href={`#calendar/session-${x.reschedule.session_id}?date=${new Date(new Date(x.reschedule.starts_at).getTime()+3*3600000).toISOString().slice(0,10)}`}>В календаре →</a></div>}{x.editable_offering_id&&<div className="toolbar lesson-actions"><button className="link move-lesson" onClick={()=>moveForm(x)}>Перенести занятие</button><button className="link" onClick={()=>announce(x)}>+ Анонс</button></div>}{x.meeting_url&&!x.reschedule&&<div className="schedule-links"><a href={x.meeting_url} target="_blank" rel="noreferrer">{x.recordings_at_same_url?'Занятие и записи ↗':'Подключиться ↗'}</a></div>}</div>
   </article>):<p className="day-free">Занятий в этой строке расписания нет</p>}</div>
  </section>)}</div>}

 </section>;
}
