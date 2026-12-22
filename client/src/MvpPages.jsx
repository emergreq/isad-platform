import SubmissionLink from './SubmissionLink.jsx';
import WeekNavigation from './WeekNavigation.jsx';
import {weekRange} from './study-week.js';

import {matchesSubject,matchesStudySearch,subjectKey,subjectOptions} from './subject-filter.js';
import CalendarSubjects,{CalendarSubjectHeader} from './CalendarSubjects.jsx';
import CalendarWeekOverview from './CalendarWeekOverview.jsx';
import HackathonCatalogue from './HackathonCatalogue.jsx';
import AchievementCards,{achievementResults} from './AchievementCards.jsx';
import {calendarTabs,calendarCategory,calendarSelection} from './calendar-tabs.js';
import FormDialog from './FormDialog.jsx';
import React,{useState,useEffect,useMemo,useRef} from 'react';
import {teachingGroupLabel} from './teaching-groups.js';
import './mvp.css';
import CourseLibrary from './CourseLibrary.jsx';
import Profile from './ProfilePage.jsx';
import {currentRoute,useDeepFocus} from './navigation.js';
const call=async(path,body,method='POST')=>{const r=await fetch('/api/'+path,{method:body===undefined?'GET':method,headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await r.json();if(!r.ok)throw Error(data.error||'Ошибка запроса');return data;};
const date=(value,time=false)=>value?new Date(time?value:String(value).slice(0,10)+'T12:00:00+03:00').toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',...(time?{hour:'2-digit',minute:'2-digit'}:{year:'numeric'})}):'Дата не указана';
const kinds={retake:'Пересдача',debt_day:'Сдача долгов',exam:'Экзамен',test:'Контрольная',deadline:'Дедлайн',coursework:'Курсовая',announcement:'Анонс',consultation:'Консультация',session:'Занятие',homework:'Задание'};
const scopes={assignment:'Конкретная работа',coursework:'Курсовая',whole_course:'Весь предмет'};
const statusNames={pending:'На рассмотрении',approved:'Одобрено',rejected:'Отклонено',needs_info:'Нужно уточнение'};
function Notice({error}){return error?<p className="error alert" role="alert">{error}</p>:null;}
function FormBox({title,children,onSubmit,onClose,busy,error}){return <FormDialog onClose={onClose} busy={busy} label={title}><section className="form-panel"><div className="section-head"><h3>{title}</h3>{onClose&&<button className="link" onClick={onClose} type="button">Закрыть ×</button>}</div><form onSubmit={onSubmit}><div className="form-grid">{children}</div><button className="primary" disabled={busy}>{busy?'Сохраняем…':'Сохранить'}</button><Notice error={error}/></form></section></FormDialog>;}
const Field=({label,...props})=><label>{label}<input {...props}/></label>;
function OfferingSelect({offerings,...props}){return <label>Предмет и группа<select required {...props} defaultValue={props.value===undefined?(props.defaultValue||(offerings.length===1?offerings[0].id:"")):undefined}><option value="">Выберите предмет</option>{offerings.map(o=><option key={o.id} value={o.id}>{o.title} · {teachingGroupLabel(o)}</option>)}</select></label>;}
async function upload(file,params={},personal=false){const q=new URLSearchParams({...params,filename:file.name});const r=await fetch('/api/'+(personal?'profile/files':'library/upload')+'?'+q,{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'}});const data=await r.json();if(!r.ok)throw Error(data.error);return data;}
export default function MvpPages({renderWorks,onAsk,page,me,offerings,onChanged,onGroupChanged,materialCourse,courseworks=[],assessments=[],subjectFilter='',onSubjectChange,studyWeek,onWeekChange}){
 const staff=['teacher','coordinator'].includes(me.role)||me.role==='curator'&&me.can_teach,owned=offerings.filter(o=>me.role==='coordinator'||o.teacher_id===me.id);
 if(page==='calendar'||page==='homework')return <CalendarPage renderWorks={renderWorks} studyWeek={studyWeek} onWeekChange={onWeekChange} allOfferings={offerings} assessments={assessments} offerings={owned} staff={staff} onChanged={onChanged}/>;
 if(page==='materials')return <CourseLibrary offerings={owned} allOfferings={offerings} staff={staff} onChanged={onChanged} initialCourse={materialCourse} call={call} upload={upload}/>;
 if(page==='assistant')return null;
 if(page==='notifications')return <Notifications onChanged={onChanged}/>;
 if(page==='profile')return <Profile onAsk={onAsk} courseworks={courseworks} me={me} offerings={owned} onChanged={onGroupChanged||onChanged} call={call} upload={upload}/>;
 if(page==='hackathons')return <Hackathons onAsk={onAsk} me={me} offerings={offerings} owned={owned} onChanged={onChanged}/>;
 return null;
}
function CalendarPage({renderWorks,offerings,allOfferings,assessments,staff,onChanged,studyWeek,onWeekChange}){
 const [subjectFilter,setSubjectFilter]=useState(()=>currentRoute().subject||'');
 const routeDate=currentRoute().date;
 const {from,to}=weekRange(studyWeek);
 useEffect(()=>{if(/^\d{4}-\d{2}-\d{2}$/.test(routeDate||'')){try{onWeekChange(weekRange(routeDate).from);}catch{}}},[routeDate]);
 const [items,setItems]=useState([]),[query,setQuery]=useState(''),[editor,setEditor]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [view,setView]=useState(()=>currentRoute().page==='homework'||currentRoute().focus.startsWith('assessment-')?'homework':'session');
 const [scrollRequest,setScrollRequest]=useState(null);
 useEffect(()=>{
  if(!scrollRequest)return;
  const frame=requestAnimationFrame(()=>{
   const target=document.getElementById(scrollRequest.target);
   target?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  });
  return()=>cancelAnimationFrame(frame);
 },[scrollRequest]);
 const scrollTo=target=>setScrollRequest({target});
 const onSubjectChange=value=>{setSubjectFilter(value);setQuery('');};
 const selectView=id=>{
  setWorkFocus(null);setView(id);setQuery('');
  scrollTo('calendar-section-content');
 };
 const openSubject=value=>{setView('session');onSubjectChange(value);scrollTo('calendar-subject-header');};
 const focus=currentRoute().focus;
 const workView=['homework','coursework','test','exam'].includes(view);
 const [workFocus,setWorkFocus]=useState(()=>focus.startsWith('assessment-')?focus:null);
 const handledFocus=useRef('');
 useEffect(()=>{const target=items.find(x=>`${x.source_type}-${x.source_id}`===focus);if(target&&handledFocus.current!==focus){handledFocus.current=focus;setView(calendarCategory(target));if(target.assessment_id)setWorkFocus(`assessment-${target.assessment_id}`);onSubjectChange(subjectKey(target,allOfferings));setQuery('');}},[items,focus,allOfferings]);
 const scopedOfferings=offerings.filter(o=>matchesSubject({offering_id:o.id,course:o.title},subjectFilter,allOfferings));
 const permanent=['coursework','exam'].includes(view);
 const calendarUrl=permanent?'calendar?kind='+view:'calendar?from='+from+'&to='+to+(workView?'&active_work=true':'');
 const load=()=>call(calendarUrl).then(setItems).catch(e=>setError(e.message));
 useEffect(()=>{let active=true;setError('');call(calendarUrl).then(value=>{if(active)setItems(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[from,to,view]);
 async function submit(e){e.preventDefault();setBusy(true);setError('');try{
  const b=Object.fromEntries(new FormData(e.currentTarget));
  if(editor.type==='event'){
   b.starts_at=b.time?`${b.event_date}T${b.time}:00+03:00`:null;delete b.time;
   await call(editor.item?'calendar-events/'+editor.item.source_id:'calendar-events',b,editor.item?'PATCH':'POST');
  }else if(editor.type==='cancel'){
   const replacement=b.replacement_title?{title:b.replacement_title,description:b.replacement_description,due_at:new Date(b.due_at).toISOString()}:null;
   await call(`sessions/${editor.item.source_id}/cancel`,{reason:b.reason,replacement,request_key:editor.key});
  }else if(editor.type==='meeting')await call(`sessions/${editor.item.source_id}/meeting`,b,'PATCH');
  else if(editor.type==='recording')await call(`sessions/${editor.item.source_id}/recording`,b,'PATCH');
  setEditor(null);await load();onChanged();
 }catch(e){setError(e.message);}finally{setBusy(false);}}
 const selectEditor=(type,item=null)=>{setError('');setEditor({type,item,key:crypto.randomUUID()});};
 const visible=useMemo(()=>calendarSelection(items,view).filter(x=>(!workView||!x.assessment_id)&&matchesSubject(x,subjectFilter,allOfferings)&&matchesStudySearch(x,query)),[items,view,subjectFilter,allOfferings,query,workView]);useDeepFocus(visible);
 const editorForm=editor&&<FormBox error={error} key={editor.type+editor.item?.key} title={{event:editor.item?'Изменить событие':'Новое событие',cancel:'Отмена занятия и задание взамен',meeting:'Ссылка подключения',recording:'Запись занятия'}[editor.type]} onSubmit={submit} onClose={()=>setEditor(null)} busy={busy}>
   {editor.type==='event'?<><OfferingSelect offerings={editor.item?offerings:scopedOfferings} name="offering_id" defaultValue={editor.item?.offering_id||''}/><label>Тип<select name="kind" defaultValue={editor.item?.assessment_kind||editor.item?.kind||(['test','exam','coursework'].includes(view)?view:view==='homework'?'deadline':'announcement')}>{Object.entries(kinds).filter(([k])=>!['homework','session'].includes(k)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><Field label="Название" name="title" required maxLength={250} defaultValue={editor.item?.title}/><Field label="Дата" name="event_date" type="date" required defaultValue={editor.item?.date}/><Field label="Время по Москве (необязательно)" name="time" type="time" defaultValue={editor.item?.starts_at?new Date(editor.item.starts_at).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'}):''}/><Field label="Ссылка (HTTPS, необязательно)" name="url" type="url" defaultValue={editor.item?.url}/><label>Темы контрольной<textarea name="topics" defaultValue={editor.item?.topics}/></label><label>Описание и условия<textarea name="description" defaultValue={editor.item?.description}/></label>{editor.item&&<label>Состояние<select name="status" defaultValue={editor.item.status}><option value="published">Опубликовано</option><option value="cancelled">Отменено</option><option value="draft">Черновик</option></select></label>}</>:
   editor.type==='cancel'?<><Field label="Причина отмены" name="reason" required/><Field label="Задание взамен (необязательно)" name="replacement_title"/><label>Условие задания<textarea name="replacement_description"/></label><Field label="Срок задания (местное время браузера)" name="due_at" type="datetime-local"/></>:
   editor.type==='meeting'?<><Field label="HTTPS-ссылка" name="url" type="url" defaultValue={editor.item.meeting_url}/><label>Применить<select name="scope"><option value="current_only">Только эта пара</option><option value="future_default">Эта пара и ссылка по умолчанию</option><option value="none">Очное занятие / убрать ссылку</option></select></label><Field label="Платформа" name="provider" defaultValue="МТС Линк"/></>:<Field label="Проверенная HTTPS-ссылка записи (пусто — убрать)" name="url" type="url" defaultValue={editor.item.recording_url}/>}</FormBox>;
 return <>

  <Notice error={editor?.item?null:error}/>
  {!subjectFilter&&!workFocus&&<><CalendarWeekOverview assessments={assessments} studyWeek={studyWeek} onWeekChange={onWeekChange}/><h2 id="calendar-subject-list" className="calendar-subject-list-title calendar-scroll-target">Предметы</h2><CalendarSubjects offerings={allOfferings} items={[...assessments,...items]} onSelect={openSubject}/></>}
  {subjectFilter&&<CalendarSubjectHeader subject={subjectOptions(allOfferings,[...assessments,...items]).find(o=>o.value===subjectFilter)?.label||'Предмет'} onBack={()=>{setWorkFocus(null);onSubjectChange('');scrollTo('calendar-subject-list');}}/>}
  {(subjectFilter||workFocus)&&<><div className="calendar-tabs teaching-tabs assessment-access-tabs" role="tablist" aria-label="Разделы календаря">{calendarTabs.map(([id,label],index)=><button type="button" role="tab" id={'calendar-tab-'+id} aria-controls={['homework','coursework','test','exam'].includes(id)?'work-results':'calendar-results'} aria-selected={view===id} tabIndex={view===id?0:-1} key={id} onClick={()=>selectView(id)} onKeyDown={e=>{if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?calendarTabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+calendarTabs.length)%calendarTabs.length;selectView(calendarTabs[next][0]);document.getElementById('calendar-tab-'+calendarTabs[next][0])?.focus();}}}>{label}</button>)}</div><div className="filters">{!workView&&!permanent&&subjectFilter&&<WeekNavigation value={studyWeek} onChange={onWeekChange}/>}{staff&&subjectFilter&&(!workView||view==='homework')&&<button className="primary" onClick={()=>selectEditor('event')}>+ Событие</button>}</div>
  {!workView&&subjectFilter&&<label className="calendar-search">Поиск<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Название или тема"/></label>}
  {editorForm}
  <div id="calendar-section-content" className="calendar-scroll-target">
  {workView&&renderWorks?.(view,items,workFocus,setView,item=>selectEditor('event',item),query,setQuery,subjectFilter,onSubjectChange)}
  {subjectFilter&&<div id="calendar-results" role={workView?undefined:'tabpanel'} aria-labelledby={workView?undefined:'calendar-tab-'+view} className="calendar-list">{visible.length?visible.map(x=><article className={`calendar-item ${x.status==='cancelled'?'cancelled':''}`} key={x.key} id={`${x.source_type}-${x.source_id}`}><div className="calendar-date"><strong>{String(x.date).slice(8,10)}</strong><small>{date(x.date).split(' ').slice(1,2).join(' ')}</small></div><div className="calendar-body"><div className="meta">{x.course}{staff?' · '+teachingGroupLabel(offerings.find(o=>o.id===x.offering_id)||x):''}</div><h3>{x.title}</h3>{(x.starts_at||x.status==='cancelled')&&<p>{x.starts_at?new Date(x.starts_at).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'})+' МСК':''}{x.status==='cancelled'?' · Отменено':''}</p>}{x.rescheduled_at&&<div className="reschedule-warning">Перенесено с {date(x.original_starts_at,true)} на {date(x.starts_at,true)} МСК<small>{x.reschedule_reason}</small></div>}{(x.description||x.topics)&&<details className="calendar-details"><summary>Подробнее</summary>{x.description&&<p className="multiline">{x.description}</p>}{x.topics&&<p className="multiline">{x.topics}</p>}</details>}{x.source_type==='session'&&<div className="calendar-session-tasks">{x.tasks?.length?<><b>Задания к занятию</b>{x.tasks.map(a=><a key={a.id} href={'#homework/assessment-'+a.id}>{a.title} →</a>)}</>:<span>Задания пока не добавлены</span>}</div>}{x.cancellation_reason&&<p>Причина отмены: {x.cancellation_reason}</p>}<div className="toolbar">{x.assessment_id&&<a href={`#homework/assessment-${x.assessment_id}`}>Открыть работу →</a>}{x.requirements_url&&<a href={x.requirements_url} target="_blank" rel="noreferrer">Требования к курсовой ↗</a>}{x.kind==='deadline'&&<span className="meta">Срок: {date(x.date)}</span>}{x.url&&(['homework','test','exam','coursework','deadline'].includes(x.assessment_kind||x.kind)?<SubmissionLink value={x.url}>Открыть ссылку ↗</SubmissionLink>:<a href={x.url} target="_blank" rel="noreferrer">Открыть ссылку ↗</a>)}{x.meeting_url&&!x.cancelled&&<a href={x.meeting_url} target="_blank" rel="noreferrer">Подключиться ↗</a>}{x.recording_url&&<a href={x.recording_url} target="_blank" rel="noreferrer">Запись ↗</a>}{staff&&offerings.some(o=>o.id===x.offering_id)&&(x.source_type==='event'?<button className="link" onClick={()=>selectEditor('event',x)}>Изменить</button>:x.source_type==='session'?<details className="calendar-actions"><summary>Управление</summary><div className="toolbar"><button className="link" onClick={()=>selectEditor('meeting',x)}>Ссылка</button><button className="link" onClick={()=>selectEditor('recording',x)}>Запись</button>{!x.cancelled&&<button className="link" onClick={()=>selectEditor('cancel',x)}>Отменить занятие</button>}</div></details>:null)}</div></div></article> ):workView?null:<p className="empty">{subjectFilter||query?'Событий по выбранным условиям нет':'В этом разделе пока нет событий'}</p>}</div>}
 </div>
 </>}
 </>;
}
function Notifications({onChanged}){
 const [items,setItems]=useState([]),[error,setError]=useState('');const load=()=>call('notifications').then(setItems).catch(e=>setError(e.message));useEffect(()=>{load();},[]);
 return <><div className="section-head"><button className="link" onClick={async()=>{try{await call('notifications/read',{});await load();onChanged();}catch(e){setError(e.message);}}}>Прочитать всё</button></div><Notice error={error}/><div className="notification-list">{items.map(x=><article key={x.id} className={x.read_at?'':'unread'}><div className="meta">{date(x.created_at,true)} МСК · {x.read_at?'Прочитано':'Новое'}</div><h3>{x.title}</h3><p>{x.message}</p><div className="toolbar">{x.href&&<a href={x.href}>Открыть →</a>}{x.external_url&&<a href={x.external_url} target="_blank" rel="noreferrer">{x.target_page==='calendar'?'Ссылка ↗':'Материал ↗'}</a>}</div></article>)}{!items.length&&<p className="empty">Пока уведомлений нет.</p>}</div></>;
}
function Hackathons({me,offerings,owned,onChanged,onAsk}){
 const staff=['teacher','coordinator'].includes(me.role)||me.role==='curator'&&me.can_teach;const [items,setItems]=useState([]),[requests,setRequests]=useState([]),[achievements,setAchievements]=useState([]),[editor,setEditor]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [openedCredit,setOpenedCredit]=useState(()=>currentRoute().focus.startsWith('credit-')?currentRoute().focus.slice(7):null);
 const student=['student','headman'].includes(me.role);
 const [section,setSection]=useState(()=>(currentRoute().focus==='credit'||currentRoute().focus.startsWith('credit-'))?'credit':student&&currentRoute().focus==='achievements'?'achievements':'hackathons');
 const load=()=>Promise.all([call('hackathons').then(setItems),call('credit-requests').then(setRequests),call('profile').then(x=>setAchievements(x.achievements))]).catch(e=>setError(e.message));useEffect(()=>{load();},[]);useDeepFocus(requests);
 async function submit(e){e.preventDefault();setBusy(true);setError('');try{const f=new FormData(e.currentTarget),b=Object.fromEntries(f);if(editor.type==='hackathon')await call('hackathons',b);else if(editor.type==='achievement'){let certificate=null;const file=f.get('certificate');if(file?.size)certificate=(await upload(file,{},true)).id;await call('achievements',{...b,hackathon_id:f.get('hackathon_id')||null,certificate_file_id:certificate});setSection('achievements');}else if(editor.type==='request')await call('credit-requests',b);else if(editor.type==='decision')await call(`credit-requests/${editor.item.id}/decision`,{...b,version:editor.item.version});else if(editor.type==='resubmit')await call(`credit-requests/${editor.item.id}/resubmit`,{...b,version:editor.item.version});setEditor(null);await load();onChanged();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <><div className="assessment-history-switch assessment-access-tabs hackathon-tabs" role="tablist" aria-label="Хакатоны и зачёты"><button role="tab" type="button" aria-selected={section==='hackathons'} onClick={()=>{setSection('hackathons');setOpenedCredit(null);setError('');}}>Хакатоны</button><button role="tab" type="button" aria-selected={section==='credit'} onClick={()=>{setSection('credit');setOpenedCredit(null);setError('');}}>Заявки на зачёт</button>{student&&<button role="tab" type="button" aria-selected={section==='achievements'} onClick={()=>{setSection('achievements');setOpenedCredit(null);setError('');}}>Мои достижения</button>}</div>
 <div className="section-head hackathon-actions"><div className="toolbar">{(section==='hackathons'||section==='achievements')?<>{onAsk&&student&&<button className="assistant-action" onClick={()=>onAsk('Как оформить достижение хакатона?')}>Помочь оформить достижение</button>}{staff?<button className="primary" onClick={()=>setEditor({type:'hackathon'})}>+ Хакатон</button>:student?<button type="button" className="achievement-add-button" onClick={()=>{setError('');setEditor({type:'achievement'});}}><span aria-hidden="true">+</span> Добавить достижение</button>:null}</>:staff&&onAsk?<button className="assistant-action" onClick={()=>onAsk('Какие заявки на зачёт подходят?')}>Помочь рассмотреть заявки</button>:null}</div></div><Notice error={error}/>

 {editor&&<FormBox error={error} key={editor.type+editor.item?.id} title={{hackathon:'Новое событие',achievement:'Моё достижение',request:'Заявка на зачёт предмета',decision:'Решение преподавателя',resubmit:'Дополнить заявку'}[editor.type]} onSubmit={submit} onClose={()=>setEditor(null)} busy={busy}>
  {editor.type==='hackathon'?<><Field label="Название" name="title" required/><Field label="Организатор" name="organizer"/><Field label="Начало" name="starts_on" type="date"/><Field label="Окончание" name="ends_on" type="date"/><Field label="Ссылка на источник" name="source_url" type="url"/><label>Описание<textarea name="description"/></label></>:
  editor.type==='achievement'?<><label>Хакатон (необязательно)<select name="hackathon_id" defaultValue={editor.hackathon_id||""}><option value="">Без привязки к хакатону</option>{items.map(h=><option key={h.id} value={h.id}>{h.title}{h.organizer?' · '+h.organizer:''}{h.is_demo?' (пример)':''}</option>)}</select></label><Field label="Название проекта / достижения" name="title" required/><Field label="GitHub или GitVerse проекта" name="github_url" type="url"/><label>Личный вклад<textarea name="contribution" required/></label><label>Заявляемый результат<select name="result"><option value="participation">Участие</option><option value="prize">Призовое место</option><option value="winner">Победа</option></select></label><Field label="Сертификат PDF (необязательно)" name="certificate" type="file" accept=".pdf"/></>:
  editor.type==='request'?<><OfferingSelect offerings={offerings} name="offering_id"/><label>Моё достижение<select name="achievement_id" required><option value="">Выберите добавленное достижение</option>{achievements.filter(a=>a.hackathon_id).map(a=><option key={a.id} value={a.id}>{a.title} · {a.hackathon}</option>)}</select></label><label>Что прошу зачесть<select name="requested_scope">{Object.entries(scopes).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><p className="source">Получателем будет преподаватель выбранного предмета. Сохранится снимок доказательств на момент отправки.</p></>:
  editor.type==='decision'?<><label>Решение<select name="status"><option value="approved">Одобрить</option><option value="needs_info">Запросить уточнение</option><option value="rejected">Отклонить</option></select></label><label>Фактический объём зачёта<select name="decision_scope">{Object.entries(scopes).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><label>Комментарий преподавателя<textarea name="comment" required/></label></>:<label>Уточнённое описание вклада<textarea name="contribution" required defaultValue={editor.item.snapshot.contribution}/></label>}
 </FormBox>}
 {section==='hackathons'?<><HackathonCatalogue items={items} me={me} staff={staff} onChanged={load} formatDate={date} onAchievement={student?id=>setEditor({type:'achievement',hackathon_id:id}):undefined}/>
 </>:section==='achievements'?<section className="achievement-section"><h2>Мои достижения</h2><AchievementCards items={achievements} hackathons={items} call={call} upload={upload} onChanged={async()=>{await load();await onChanged();}}/>{!achievements.length&&<p className="empty">Достижений пока нет.</p>}</section>:<>
 <h2 className="spaced-title">{openedCredit?'Заявка на зачёт':me.role==='curator'?'Заявки студентов':staff?'Заявки моим преподаваниям':'Мои заявки на зачёт'}</h2>
 <div className="project-application-catalog">{requests.filter(r=>!openedCredit||String(r.id)===String(openedCredit)).map(r=>openedCredit?<article className="project-application-detail" key={r.id} id={'credit-'+r.id}>
  <button type="button" className="calendar-back" onClick={()=>setOpenedCredit(null)}>← Все заявки</button>
  <div className="record-heading"><h2>{r.snapshot.title||r.hackathon}</h2><span className={'application-status '+r.status}>{statusNames[r.status]}</span></div>
  <dl className="record-fields">
   <div><dt>Студент</dt><dd>{r.student}</dd></div><div><dt>Группа</dt><dd>{r.group_name}</dd></div>
   <div><dt>Предмет</dt><dd>{r.course}</dd></div><div><dt>Что зачесть</dt><dd>{scopes[r.requested_scope]}</dd></div>
   <div><dt>Хакатон</dt><dd>{r.hackathon}</dd></div><div><dt>Результат</dt><dd>{achievementResults[r.snapshot.result]||'—'}</dd></div>
   <div className="record-full"><dt>Личный вклад</dt><dd className="multiline">{r.snapshot.contribution}</dd></div>
   <div><dt>Репозиторий</dt><dd>{r.snapshot.github_url?<SubmissionLink value={r.snapshot.github_url} repository>Открыть проект ↗</SubmissionLink>:'—'}</dd></div>
   <div><dt>Сертификат</dt><dd>{r.snapshot.certificate_file_id?<a href={'/api/files/'+r.snapshot.certificate_file_id} target="_blank" rel="noreferrer">Открыть PDF ↗</a>:'—'}</dd></div>
   <div><dt>Дата подачи</dt><dd>{date(r.created_at)}</dd></div>
   {r.comment&&<div className="record-full"><dt>Комментарий преподавателя</dt><dd className="multiline">{r.comment}</dd></div>}
   {r.decision_scope&&<div><dt>Решение</dt><dd>{scopes[r.decision_scope]}</dd></div>}
  </dl>
  <div className="toolbar">{staff&&r.status==='pending'&&owned.some(o=>o.id===r.offering_id)&&<button className="primary" onClick={()=>setEditor({type:'decision',item:r})}>Рассмотреть</button>}{r.student_id===me.id&&r.status==='needs_info'&&<button className="primary" onClick={()=>setEditor({type:'resubmit',item:r})}>Дополнить и отправить</button>}</div>
 </article>:<button type="button" className="project-application-card" id={'credit-'+r.id} key={r.id} onClick={()=>setOpenedCredit(String(r.id))}><span><strong>{r.snapshot.title||r.hackathon}</strong><small>{r.course} · {r.student}</small></span><span className={'application-status '+r.status}>{statusNames[r.status]}</span><span className="calendar-subject-arrow">→</span></button>)}</div>
 {!requests.length&&<p className="empty">Заявок пока нет.</p>}
 {openedCredit&&requests.length>0&&!requests.some(r=>String(r.id)===String(openedCredit))&&<button className="calendar-back" onClick={()=>setOpenedCredit(null)}>← Все заявки</button>}
 {section==='credit'&&!openedCredit&&!staff&&['student','headman'].includes(me.role)&&<section className="credit-request-card">
  <div className="credit-request-main"><div><h2>Заявка на зачёт</h2><p>Участвовала или участвовал в хакатоне? Подай достижение на рассмотрение преподавателю, если оно связано с содержанием предмета.</p></div><button className="primary credit-main-button" onClick={()=>{setError('');setEditor({type:'request'});}}>Подать заявку на зачёт →</button></div>
  <ol className="credit-request-steps"><li><strong>Добавь достижение</strong><span>Выбери хакатон, опиши проект и свой вклад.</span></li><li><strong>Подтверди результат</strong><span>Приложи ссылку на проект и сертификат, если они есть.</span></li><li><strong>Выбери предмет</strong><span>Укажи, какую работу или предмет хочешь зачесть.</span></li></ol>
  <details className="credit-request-conditions"><summary>Условия по моим предметам</summary>{offerings.map(o=><div className="credit-course-condition" key={o.id}><strong>{o.title}</strong><p>{o.completion_conditions||'Преподаватель пока не указал условия закрытия.'}</p></div>)}{!offerings.length&&<p>Предметы пока не назначены.</p>}</details>
  <p className="credit-request-note">Решение о зачёте принимает преподаватель после рассмотрения заявки.</p>
  <div className="toolbar">{onAsk&&<button className="assistant-action" onClick={()=>onAsk('Какой предмет можно зачесть за хакатон?')}>Спросить помощника</button>}</div>
 </section>}
</>}</>;
}
