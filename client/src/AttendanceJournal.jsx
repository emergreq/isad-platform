import {scheduleAudienceLabel} from '../../server/schedule-links.js';
import FormDialog from './FormDialog.jsx';
import React,{useEffect,useState} from 'react';
import {teachingGroupNames,teachingGroupLabel} from './teaching-groups.js';
import {journalDay,journalMonthCells,shiftJournalMonth,journalClassesOnDay,journalGroupStudents} from './attendance-calendar.js';
import {calendarWeek} from '../../server/schedule-calendar.js';
const labels={present:'Присутствует',absent:'Отсутствует',late:'Опоздал(а)',excused:'Уважительная причина'};
const today=()=>journalDay(Date.now());
const dateLabel=value=>new Date(value+'T12:00:00+03:00').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric'});
const timeLabel=value=>new Date(value).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'});

export default function AttendanceJournal({me,sessions,offerings,api,onChanged}){
 const staff=['teacher','coordinator'].includes(me.role)||me.role==='curator'&&me.can_teach;
 const owned=offerings.filter(o=>!staff||me.role==='coordinator'||o.teacher_id===me.id);
 const [off,setOff]=useState(''),[selected,setSelected]=useState(''),[roster,setRoster]=useState(null),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[creating,setCreating]=useState(false),[correction,setCorrection]=useState(null),[from,setFrom]=useState(today().slice(0,8)+'01'),[to,setTo]=useState(today());
 const [day,setDay]=useState(today),[month,setMonth]=useState(()=>today().slice(0,7)),[group,setGroup]=useState('');
 const [calendarData,setCalendarData]=useState(null),[cancelling,setCancelling]=useState(false);
 const offering=owned.find(o=>String(o.id)===off)||owned[0],oid=offering?.id;
 const groups=offering?teachingGroupNames(offering):[],selectedGroup=groups.includes(group)?group:'';
 const currentCalendar=calendarData&&calendarData.offering_id===oid&&calendarData.month===month?calendarData:null;
 const calendarClasses=staff&&currentCalendar?currentCalendar.classes:sessions.filter(s=>s.offering_id===oid);
 const classes=journalClassesOnDay(calendarClasses,oid,day);
 const classId=classes.some(s=>String(s.id)===selected)?selected:classes[0]?String(classes[0].id):'';
 const currentClass=classes.find(s=>String(s.id)===classId);
 const currentRoster=roster?.sessionId===classId?roster:null;
 const loadCalendar=async()=>{if(!staff||!oid)return;const data=await api(`offerings/${oid}/journal-calendar?month=${month}`);setCalendarData(data);return data;};
 useEffect(()=>{let active=true;setCalendarData(null);if(staff&&oid)api(`offerings/${oid}/journal-calendar?month=${month}`).then(data=>{if(active)setCalendarData(data);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[oid,month,staff]);
 const cells=journalMonthCells(month),counts=new Map();
 for(const s of calendarClasses){const date=journalDay(s.starts_at);const value=counts.get(date)||[];value.push(s);counts.set(date,value);}
 function pickDay(date){setDay(date);setMonth(date.slice(0,7));setSelected('');setCreating(false);}
 function moveMonth(offset){pickDay(shiftJournalMonth(month,offset)+'-01');}
 const refresh=async()=>{if(!classId){setRoster(null);return;}const data=await api(`sessions/${classId}/roster`);setRoster({...data,sessionId:classId});};
 useEffect(()=>{
  let active=true;setRoster(null);setError('');setMessage('');setCorrection(null);setCancelling(false);
  if(currentClass?.scheduled){
   setBusy(true);
   api(`offerings/${oid}/journal-calendar/open`,{method:'POST',body:JSON.stringify({month,slot_key:currentClass.slot_key})}).then(async saved=>{
    if(!active)return;
    setCalendarData(data=>data?{...data,classes:[...data.classes.filter(s=>s.id!==currentClass.id&&s.id!==saved.id),saved]}:data);
    setSelected(String(saved.id));await onChanged();
   }).catch(e=>{if(active)setError(e.message);}).finally(()=>setBusy(false));
  }else if(classId)api(`sessions/${classId}/roster`).then(x=>{if(active)setRoster({...x,sessionId:classId});}).catch(e=>{if(active)setError(e.message);});
  return()=>{active=false;};
 },[classId,oid]);
 async function mark(student,status,reason=''){
  if(busy||!currentRoster||status===student.status||(!student.status&&status==='unmarked'))return;
  if(student.status&&!reason){setCorrection({student,status});return;}
  setBusy(true);setError('');try{await api(`sessions/${classId}/attendance`,{method:'PUT',body:JSON.stringify({student_id:student.id,status,reason})});await refresh();setCorrection(null);setMessage('Сохранено');}catch(e){setError(e.message);}finally{setBusy(false);}
 }
 async function create(e){
  e.preventDefault();setBusy(true);setError('');
  try{const f=new FormData(e.currentTarget),date=f.get('date');const s=await api('sessions',{method:'POST',body:JSON.stringify({offering_id:oid,title:f.get('title'),starts_at:`${date}T${f.get('time')}:00+03:00`})});await onChanged();await loadCalendar();setDay(date);setMonth(date.slice(0,7));setSelected(String(s.id));setCreating(false);}catch(e){setError(e.message);}finally{setBusy(false);}
 }
 async function cancel(e){e.preventDefault();setBusy(true);setError('');try{
  await api(`sessions/${classId}/cancel`,{method:'POST',body:JSON.stringify({reason:new FormData(e.currentTarget).get('reason'),request_key:crypto.randomUUID()})});
  await onChanged();await loadCalendar();await refresh();setCancelling(false);setMessage('Занятие отменено');
 }catch(e){setError(e.message);}finally{setBusy(false);}}
 async function saveCalendar(e){e.preventDefault();setBusy(true);setError('');try{
  await api('schedule/calendar',{method:'PUT',body:JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)))});await onChanged();await loadCalendar();
 }catch(e){setError(e.message);}finally{setBusy(false);}}
 const groupStudents=journalGroupStudents(currentRoster?.students||[],selectedGroup);
 const students=groupStudents.filter(s=>s.name.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru')));
 const history=(currentRoster?.history||[]).filter(h=>!selectedGroup||groupStudents.some(s=>s.id===h.student_id));
 return <section className="attendance-journal">
  <div className="filters"><label>Предмет и группа<select value={oid||''} disabled={busy} onChange={e=>{setOff(e.target.value);setSelected('');setGroup('');setCreating(false);}}>{owned.map(o=><option key={o.id} value={o.id}>{o.title} · {teachingGroupLabel(o)}</option>)}</select></label>{groups.length>1&&<label>Список студентов<select value={selectedGroup} disabled={busy} onChange={e=>{setGroup(e.target.value);setCorrection(null);}}><option value="">Все совместные группы</option>{groups.map(g=><option key={g}>{g}</option>)}</select></label>}</div>
  <div className="attendance-calendar">
   <div className="attendance-calendar-heading"><button type="button" className="link" aria-label="Предыдущий месяц" disabled={busy} onClick={()=>moveMonth(-1)}>←</button><h3>{new Date(month+'-15T12:00:00+03:00').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',month:'long',year:'numeric'})}</h3><button type="button" className="link" aria-label="Следующий месяц" disabled={busy} onClick={()=>moveMonth(1)}>→</button><button type="button" className="link" disabled={busy} onClick={()=>pickDay(today())}>Сегодня</button></div>
   <div className="attendance-calendar-grid" role="group" aria-label="Календарь занятий">{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=><span className="attendance-weekday" key={d}>{d}</span>)}{cells.map(cell=>{const list=counts.get(cell.date)||[];return <button type="button" key={cell.date} className={`attendance-day${cell.inMonth?'':' outside'}${list.length?' has-classes':''}${list.length&&list.every(s=>s.cancelled)?' all-cancelled':''}`} disabled={busy||!oid} aria-pressed={day===cell.date} aria-current={cell.date===today()?'date':undefined} aria-label={`${dateLabel(cell.date)}${list.length?`, занятий: ${list.length}`:', занятий нет'}`} onClick={()=>pickDay(cell.date)}><span>{cell.day}</span>{list.length>0&&<small>{list.length} {list.length===1?'занятие':'занятия'}</small>}</button>;})}</div>
  </div>
  <div className="section-head"><h3>{dateLabel(day)}{currentCalendar?.config?' · '+(calendarWeek(day,currentCalendar.config)==='upper'?'Верхняя':'Нижняя')+' неделя':''}</h3>{staff&&oid&&<div className="toolbar"><button className="primary" disabled={busy} onClick={()=>setCreating(!creating)}>+ Занятие</button>{currentClass&&!currentClass.scheduled&&!currentClass.cancelled&&<button className="link" disabled={busy} onClick={()=>setCancelling(!cancelling)}>Отменить занятие</button>}</div>}</div>
  {staff&&currentCalendar&&!currentCalendar.config&&<p className="source">Координатору нужно настроить чередование недель.</p>}
  {classes.length>0&&<div className="attendance-session-list" aria-label="Занятия на выбранную дату">{classes.map(s=><button type="button" key={s.id} disabled={busy} aria-pressed={String(s.id)===classId} onClick={()=>setSelected(String(s.id))}><time>{timeLabel(s.starts_at)}</time><span>{s.title}{(s.room || s.schedule_audience?.length > 0) && <small>{[s.room,scheduleAudienceLabel(s.schedule_audience)].filter(Boolean).join(" · ")}</small>}</span>{s.cancelled&&<small>Отменено</small>}</button>)}</div>}
  {creating&&<FormDialog onClose={()=>setCreating(false)} busy={busy} label="Новое занятие"><form className="form-panel" onSubmit={create} key={`${oid}:${day}`}><h3>Новое занятие</h3><div className="form-grid"><label>Тема<input name="title" defaultValue="Занятие" required/></label><label>Дата<input name="date" type="date" defaultValue={day} required/></label><label>Время (МСК)<input name="time" type="time" defaultValue={timeLabel(Date.now())} required/></label></div><div className="toolbar"><button className="primary" disabled={busy}>Создать и открыть журнал</button><button type="button" className="link" disabled={busy} onClick={()=>setCreating(false)}>Закрыть</button></div></form>{error&&<p className="error" role="alert">{error}</p>}</FormDialog>}
  {cancelling&&<FormDialog onClose={()=>setCancelling(false)} busy={busy} label="Отмена занятия"><form className="form-panel" onSubmit={cancel}><h3>Отмена занятия · {timeLabel(currentClass.starts_at)}</h3><label>Причина<textarea name="reason" required maxLength={1000}/></label><div className="toolbar"><button className="primary" disabled={busy}>Отменить занятие</button><button className="link" type="button" disabled={busy} onClick={()=>setCancelling(false)}>Закрыть</button></div></form>{error&&<p className="error" role="alert">{error}</p>}</FormDialog>}
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="source" role="status">{message}</p>}
  {currentRoster?.cancelled&&<p className="source">Занятие отменено{currentClass?.cancellation_reason?': '+currentClass.cancellation_reason:'.'} Отметки недоступны.</p>}
  {!classId&&<p className="empty">{oid?'На эту дату занятий нет.':'Предметы ещё не назначены.'}</p>}
  {classId&&!currentRoster&&!error&&<p className="source" role="status">Загружаем список студентов…</p>}
  {currentRoster&&<>
   <div className="journal-heading"><h3>{selectedGroup||teachingGroupLabel(offering)}</h3><input aria-label="Найти студента" placeholder="Найти студента" value={query} onChange={e=>setQuery(e.target.value)}/></div>
   <div className="student-roster">{students.map((s,i)=><div className="student-row" key={s.id}><span className="student-number">{i+1}</span><div className="student-name"><strong>{s.name}</strong><small>{(s.group_names||[]).join(', ')}{s.status?' · '+labels[s.status]:''}</small></div><div className="presence-actions"><button className="present" aria-pressed={s.status==='present'} disabled={busy||currentRoster.cancelled} onClick={()=>mark(s,'present')}>Присутствует</button><button className="absent" aria-pressed={s.status==='absent'} disabled={busy||currentRoster.cancelled} onClick={()=>mark(s,'absent')}>Отсутствует</button><select aria-label={`Другие отметки: ${s.name}`} value={['late','excused'].includes(s.status)?s.status:''} disabled={busy||currentRoster.cancelled} onChange={e=>{if(e.target.value)mark(s,e.target.value);}}><option value="">Другое</option><option value="late">Опоздал(а)</option><option value="excused">Уважительная причина</option><option value="unmarked">Убрать отметку</option></select></div>{correction?.student.id===s.id&&<FormDialog onClose={()=>setCorrection(null)} busy={busy} label="Изменение посещаемости"><form className="correction-form" onSubmit={e=>{e.preventDefault();mark(s,correction.status,new FormData(e.currentTarget).get('reason'));}}><label>Причина изменения<input name="reason" required maxLength={1000}/></label><button className="primary" disabled={busy}>Сохранить</button><button type="button" className="link" onClick={()=>setCorrection(null)}>Отмена</button></form>{error&&<p className="error" role="alert">{error}</p>}</FormDialog>}</div>)}</div>
   {!students.length&&<p className="empty">{query?'Студент не найден.':'Студентов в списке пока нет.'}</p>}
   <details className="journal-details"><summary>История изменений</summary>{history.map(h=><p key={h.id}>{h.actor} · {labels[h.status]||'Отметка снята'} · {h.reason||'Первая отметка'}</p>)}</details>
  </>}
  {oid&&<details className="journal-details"><summary>Выгрузить в Excel</summary><div className="filters"><label>С<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>По<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><a href={`/api/offerings/${oid}/attendance.xlsx?from=${from}&to=${to}`}>Скачать .xlsx ↗</a></div></details>}
  {me.role==='coordinator'&&<details className="journal-details"><summary>Чередование недель</summary><form onSubmit={saveCalendar} key={JSON.stringify(currentCalendar?.config)}><div className="form-grid"><label>Понедельник опорной недели<input name="anchor_monday" type="date" required defaultValue={currentCalendar?.config?.anchor_monday}/></label><label>Тип этой недели<select name="anchor_week" defaultValue={currentCalendar?.config?.anchor_week||'upper'}><option value="upper">Верхняя</option><option value="lower">Нижняя</option></select></label></div><button className="primary" disabled={busy}>Сохранить</button></form></details>}
 </section>;
}
