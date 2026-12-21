import SubmissionLink from './SubmissionLink.jsx';
import {overdueLabel} from './overdue.js';
import WeekNavigation from './WeekNavigation.jsx';
import {weekRange,assessmentVisibleInWeek} from './study-week.js';

import {matchesSubject,matchesStudySearch,subjectKey} from './subject-filter.js';
import {useDeepFocus} from './navigation.js';
import React,{useEffect,useState,useRef} from 'react';
import FormDialog from './FormDialog.jsx';
const kinds={homework:'Задание',coursework:'Курсовая',exam:'Экзамен',test:'Контрольная'};
const workTabs=[['homework','Задания'],['coursework','Курсовые'],['test','Контрольные'],['exam','Экзамены']];
const states={submitted:'На проверке',accepted:'Принято',revision:'На доработку',rejected:'Не сдано'};
const when=v=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
export default function AssessmentBook({api,me,offerings=[],staff,onChanged,newHomework,courseworkHeader,courseworks=[],allOfferings=[],subjectFilter='',onSubjectChange,studyWeek,onWeekChange,activeView,targetFocus,onViewChange,calendarEvents=[],onEditEvent,queryValue,onQueryChange}){
 const [items,setItems]=useState([]),[error,setError]=useState(''),[editor,setEditor]=useState(null),[busy,setBusy]=useState(false),[rows,setRows]=useState([]),[group,setGroup]=useState(''),[ownQuery,setOwnQuery]=useState('');
 const query=queryValue??ownQuery;const setQuery=onQueryChange||setOwnQuery;
 const [ownType,setOwnType]=useState('homework');
 const activeType=activeView||ownType;const setActiveType=onViewChange||setOwnType;
 const [accessView,setAccessView]=useState('current');
 const archive=accessView==='history';
 const pointsView=accessView==='points';

 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(t);},[]);
 const currentItems=items.filter(item=>item.access!=='history');
 const historicalItems=items.filter(item=>item.access==='history');

 const pointsByOffering=new Map(currentItems.filter(item=>item.offering_points&&matchesSubject(item,subjectFilter,allOfferings)).map(item=>[item.offering_id,item]));
 const focus=activeView?targetFocus||'':location.hash.split('/')[1]?.split('?')[0]||'';
 const handledFocus=useRef('');
 useEffect(()=>{const target=items.find(a=>'assessment-'+a.id===focus);if(target&&handledFocus.current!==focus){handledFocus.current=focus;setAccessView(target.access==='history'?'history':'current');setActiveType(target.kind);onWeekChange(weekRange(new Date(new Date(target.due_at).getTime()+3*3600000).toISOString().slice(0,10)).from);onSubjectChange(subjectKey(target,allOfferings));setQuery('');}},[focus,items,allOfferings]);
 const scopedOfferings=offerings.filter(o=>matchesSubject({offering_id:o.id,course:o.course||o.title},subjectFilter,allOfferings));
 useDeepFocus(items,subjectFilter+query+activeType+studyWeek+accessView);
 useEffect(()=>{if(targetFocus&&items.some(a=>'assessment-'+a.id===targetFocus))document.getElementById(targetFocus)?.scrollIntoView({block:'center',behavior:'smooth'});},[targetFocus,items,activeType,studyWeek,subjectFilter]);
 const load=()=>api('assessments').then(setItems).catch(e=>setError(e.message));
 useEffect(()=>{load();},[api]);
 async function open(a){setError('');setGroup('');setRows([]);setEditor({mode:staff?'review':'submit',a});if(staff){setBusy(true);try{setRows((await api(`assessments/${a.id}/roster`)).map(r=>({...r,student_id:r.id,changed:false})));}catch(e){setError(e.message);}finally{setBusy(false);}}}
 const patch=(id,values)=>setRows(rs=>rs.map(r=>r.student_id===id?{...r,...values,changed:true}:r));
 async function save(e){e.preventDefault();setBusy(true);setError('');try{
  const f=new FormData(e.currentTarget),a=editor.a;
  if(editor.mode==='submit')await api(`assessments/${a.id}/submit`,{method:'POST',body:JSON.stringify({answer:f.get('answer'),url:f.get('url'),contest_participant_id:f.get('contest_participant_id')})});
  else if(editor.mode==='create')await api('assessments',{method:'POST',body:JSON.stringify({offering_id:f.get('offering_id'),kind:f.get('kind'),title:f.get('title'),description:f.get('description'),due_at:f.get('due_at')+':00+03:00',max_points:f.get('max_points'),...(f.has('submission_format')?{submission_format:f.get('submission_format'),contest_url:f.get('contest_url')}: {})})});
  else if(editor.mode==='maximum')await api(`assessments/${a.id}`,{method:'PATCH',body:JSON.stringify({max_points:f.get('max_points'),...(f.has('submission_format')?{submission_format:f.get('submission_format'),contest_url:f.get('contest_url')}: {})})});
  else {const changed=rows.filter(r=>r.changed);if(!changed.length)throw Error('Выберите решение для студента');await api(`assessments/${a.id}/results`,{method:'POST',body:JSON.stringify({rows:changed.map(r=>({student_id:r.student_id,decision:r.decision,points:r.points,grade:r.grade,feedback:r.feedback,version:r.version||0}))})});}
  setEditor(null);await load();await onChanged?.();
 }catch(e){setError(e.message);}finally{setBusy(false);}}
 return <section className="assessment-book" data-assessment-view={staff?"current":accessView}>
 {!staff && <div className="assessment-history-switch assessment-access-tabs" aria-label="Доступ к работам">
  <button type="button" aria-pressed={accessView==='current'} onClick={() => setAccessView('current')}>Текущие</button>
  <button type="button" aria-pressed={archive} onClick={() => setAccessView('history')}>История после перевода</button>
  <button type="button" aria-pressed={pointsView} onClick={()=>setAccessView('points')}>Баллы</button>
 </div>}
 {!editor&&error&&<p className="error" role="alert">{error}</p>}
 {!subjectFilter?<div id="work-results" role="tabpanel" aria-labelledby={(activeView?'calendar-tab-':'work-tab-')+activeType}><p className="empty">Открываем предмет…</p></div>:<>
 {archive && !staff ? <section id="work-results" role="tabpanel" aria-labelledby={(activeView?'calendar-tab-':'work-tab-')+activeType} aria-label="История после перевода">
  {error && <p className="error" role="alert">{error}</p>}
  <div className="cards assessment-list">
   {historicalItems.filter(a=>matchesSubject(a,subjectFilter,allOfferings)).map(a => <article key={a.id} id={'assessment-'+a.id}>
    <div className="meta">{a.course} · Срок {when(a.due_at)}</div>
    <h3>{a.title}</h3>
    {a.description && <p>{a.description}</p>}
    <p>
     <b>{states[a.result?.decision] || 'Не отправлено'}</b>
     {a.result?.points != null && <> · {a.result.points} из {a.max_points} баллов</>}
     {a.result?.grade != null && <> · Оценка {a.result.grade}</>}
    </p>
    {a.result?.contest_participant_id && <p>Номер / ID контеста: {a.result.contest_participant_id}</p>}
    {a.result?.answer && <details><summary>Мой ответ</summary><p className="multiline">{a.result.answer}</p></details>}
    {a.result?.url && <SubmissionLink value={a.result.url}>Ссылка на работу ↗</SubmissionLink>}
    {a.result?.feedback && <p className="assessment-feedback">{a.result.feedback}</p>}
   </article>)}
  </div>
  {!historicalItems.some(a=>matchesSubject(a,subjectFilter,allOfferings)) && <p className="empty">В истории пока нет заданий</p>}
 </section> : pointsView && !staff ? <section id="work-results" className="assessment-points" aria-label="Баллы по предметам">
  <h3>Баллы за проверенные работы</h3>
  <ul>
   {[...pointsByOffering.values()].map(item => <li key={item.offering_id}>
    <div className="assessment-subject-row"><span>{item.course}</span><strong>{item.offering_points.points == null
      ? 'Пока нет баллов'
      : item.offering_points.points+' / '+item.offering_points.maximum+' баллов'}</strong></div>
    <details className="assessment-points-subject"><summary>Проверенные работы</summary>
     <ul className="assessment-points-works">
      {currentItems.filter(a=>a.offering_id===item.offering_id&&a.result?.reviewed_at).map(a=><li key={a.id}>
       <a href={'#homework/assessment-'+a.id} onClick={()=>setAccessView('current')}><small>{kinds[a.kind]}</small>{a.title}</a>
       <strong>{a.result.points==null?'—':Number(a.result.points)+' / '+Number(a.max_points)+' баллов'}{a.result.grade!=null&&<small>Оценка {a.result.grade}</small>}</strong>
      </li>)}
      {!currentItems.some(a=>a.offering_id===item.offering_id&&a.result?.reviewed_at)&&<li className="meta">Проверенных работ пока нет</li>}
     </ul>
    </details>
   </li>)}
  </ul>
  {!pointsByOffering.size&&<p className="empty">Проверенных работ пока нет.</p>}
 </section> : <>
 <div className="assessment-controls">
 {!activeView&&<div className="teaching-tabs assessment-tabs" role="tablist" aria-label="Тип работы">{workTabs.map(([kind,label],index)=><button type="button" role="tab" key={kind} id={'work-tab-'+kind} aria-controls="work-results" aria-selected={activeType===kind} tabIndex={activeType===kind?0:-1} onClick={()=>setActiveType(kind)} onKeyDown={e=>{if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?workTabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+workTabs.length)%workTabs.length;setActiveType(workTabs[next][0]);document.getElementById('work-tab-'+workTabs[next][0])?.focus();}}}>{label}</button>)}</div>}
 {!['coursework','exam'].includes(activeType)&&<div className="assessment-period">
  <WeekNavigation value={studyWeek} onChange={onWeekChange}/>
 </div>}
 <label className="calendar-search">Поиск<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Название или тема" maxLength={200}/></label>
 </div>
 <div id="work-results" role="tabpanel" aria-labelledby={(activeView?'calendar-tab-':'work-tab-')+activeType} className="assessment-sections">{workTabs.filter(([kind])=>kind===activeType).map(([kind,title])=>{
 const works=currentItems.filter(a=>a.kind===kind&&assessmentVisibleInWeek(a,studyWeek,staff)&&matchesSubject(a,subjectFilter,allOfferings)&&matchesStudySearch(a,query));
 return <section className="assessment-category" key={kind} aria-label={title}>
 {staff?(kind==='coursework'?React.cloneElement(courseworkHeader,{offerings:scopedOfferings}):<div className="section-head"><h2>{title}</h2>{kind==='homework'?newHomework:<button className="primary" onClick={()=>{setError('');setEditor({mode:'create',kind});}}>+ {kinds[kind]}</button>}</div>):!activeView&&<div className="section-head"><h2>{title}</h2></div>}
 <div className="cards assessment-list">{works.map(a=><article key={a.id} id={'assessment-'+a.id} className={!staff&&a.result?.decision!=='accepted'&&a.result?.decision!=='submitted'&&Date.parse(a.due_at)<now?'assessment-overdue':''}><div className="meta">{kinds[a.kind]}{a.submission_format==='contest'?' · Контест':''} · {a.course} · {a.all_day?new Date(a.due_at).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long'}):when(a.due_at)}</div><h3>{a.title}</h3>{a.description&&<p>{a.description}</p>}{staff?<p className="meta">На проверке: {a.totals?.review||0} · Принято: {a.totals?.accepted||0}</p>:<p><b>{states[a.result?.decision]||'Не отправлено'}</b>{overdueLabel(a.due_at,a.result,now)&&<small className="assessment-feedback" style={{color:'#9a4a0a'}}>{overdueLabel(a.due_at,a.result,now)}</small>}{a.result?.points!=null&&` · ${a.result.points} / ${a.max_points} баллов`}{a.result?.grade&&` · Оценка: ${a.result.grade}`}{a.result?.contest_participant_id&&<small className="assessment-feedback">Номер / ID контеста: {a.result.contest_participant_id}</small>}{a.result?.feedback&&<small className="assessment-feedback">{a.result.feedback}</small>}</p>}<div className="toolbar">{a.event_url&&<SubmissionLink value={a.event_url}>Ссылка ↗</SubmissionLink>}{a.kind==='coursework'&&courseworks.find(c=>c.id===a.event_id)?.requirements_url&&<a href={courseworks.find(c=>c.id===a.event_id).requirements_url} target="_blank" rel="noreferrer">Требования ↗</a>}<button className="primary" disabled={!staff&&a.result?.decision==='accepted'} onClick={()=>open(a)}>{staff?'Журнал результатов':a.result?.decision==='accepted'?'Принято':a.result?'Моя работа':Date.parse(a.due_at)<now?'Сдать с просрочкой':'Сдать'}</button>{staff&&<button className="link" onClick={()=>{setError('');setEditor({mode:'maximum',a});}}>Настройки · {a.max_points} баллов</button>}{staff&&onEditEvent&&calendarEvents.some(e=>e.assessment_id===a.id&&e.source_type==='event')&&<button className="link" onClick={()=>onEditEvent(calendarEvents.find(e=>e.assessment_id===a.id&&e.source_type==='event'))}>Изменить событие</button>}</div></article>)}</div>{!works.length&&<p className="empty">{subjectFilter||query?'Работ по выбранным условиям нет':['coursework','exam'].includes(kind)?'Пока нет работ':'На этой неделе работ нет'}</p>}
 </section>;
 })}</div>
 </>}
 </>}
 {editor&&<FormDialog onClose={()=>setEditor(null)} busy={busy} label={editor.a?.title||kinds[editor.kind]||'Новая работа'}><form className="form-panel" onSubmit={save}><h3>{editor.mode==='create'?kinds[editor.kind]:editor.a.title}</h3>
 {editor.mode==='create'?<><div className="form-grid"><label>Предмет<select name="offering_id" required defaultValue={scopedOfferings.length===1?scopedOfferings[0].id:''}><option value="" disabled>Выберите предмет</option>{scopedOfferings.map(o=><option key={o.id} value={o.id}>{o.course||o.title}</option>)}</select></label><input name="kind" type="hidden" value={editor.kind}/><label>Название<input name="title" maxLength={220} required/></label><label>Дата и время (МСК)<input name="due_at" type="datetime-local" required/></label><label>Максимум баллов<input name="max_points" type="number" min="0.01" max="999999" step="0.01" defaultValue="100" required/></label></div><label>Условия<textarea name="description" maxLength={6000}/></label>{editor.kind==='test'&&<ContestSettings/>}</>
 :editor.mode==='maximum'?<><label>Максимум баллов<input name="max_points" type="number" min="0.01" max="999999" step="0.01" defaultValue={editor.a.max_points} required/></label>{['homework','test'].includes(editor.a.kind)&&<ContestSettings format={editor.a.submission_format} url={editor.a.contest_url||editor.a.event_url}/>}</>
 :editor.mode==='submit'?<>{editor.a.submission_format==='contest'?<div className="form-grid"><label>ФИО<input value={me?.name||''} readOnly/></label><label>Ваш номер или ID в таблице контеста<input name="contest_participant_id" required maxLength={120} defaultValue={editor.a.result?.contest_participant_id||''} placeholder="Например, 125 или student123"/></label>{editor.a.event_url&&<SubmissionLink value={editor.a.event_url}>Открыть контест ↗</SubmissionLink>}</div>:<><label>Ответ<textarea name="answer" maxLength={12000} defaultValue={editor.a.result?.answer||''}/></label><label>Ссылка на работу<input name="url" type="url" placeholder="https://…" defaultValue={editor.a.result?.url||''}/><small>HTTPS-ссылка на страницу работы. Прямые ссылки на архивы и исполняемые файлы запрещены.</small></label></>}{editor.a.result?.feedback&&<p>{editor.a.result.feedback}</p>}</>
 :<><div className="filters"><label>Группа<select value={group} onChange={e=>setGroup(e.target.value)}><option value="">Все группы</option>{[...new Set(rows.map(r=>r.group_name))].filter(Boolean).map(g=><option key={g}>{g}</option>)}</select></label><span className="meta">Принято {rows.filter(r=>r.decision==='accepted').length} из {rows.length}</span></div><div className="assessment-roster">{rows.filter(r=>!group||r.group_name===group).map(r=><div className="assessment-student" key={r.student_id}><b>{r.name}</b><small>{r.group_name} · {r.submitted_at?<>Отправлено {when(r.submitted_at)}</>:r.reviewed_at?'Результат внесён преподавателем':'Не отправлено'}</small>{overdueLabel(editor.a.due_at,r,now)&&<small style={{color:'#9a4a0a'}}>{overdueLabel(editor.a.due_at,r,now)}</small>}{r.contest_participant_id&&<div className="contest-participant"><b>ID контеста: {r.contest_participant_id}</b><small>ФИО при сдаче: {r.contest_participant_name}</small></div>}{r.answer&&<details><summary>Ответ</summary><p>{r.answer}</p></details>}{r.url&&<SubmissionLink value={r.url}>Открыть работу ↗</SubmissionLink>}<div className="form-grid"><label>Решение<select value={r.decision==='submitted'||!r.decision?'':r.decision} onChange={e=>patch(r.student_id,{decision:e.target.value})}><option value="" disabled>Выберите</option><option value="accepted">Принято</option><option value="revision">На доработку</option><option value="rejected">Не сдано</option></select></label><label>Баллы / {editor.a.max_points}<input type="number" min="0" max={editor.a.max_points} step="0.01" value={r.points??''} onChange={e=>patch(r.student_id,{points:e.target.value})}/></label><label>Оценка<select value={r.grade??''} onChange={e=>patch(r.student_id,{grade:e.target.value,...(e.target.value==='2'?{decision:'rejected'}:{})})}><option value="">—</option>{[2,3,4,5].map(g=><option key={g}>{g}</option>)}</select></label></div><label>Комментарий<input value={r.feedback||''} maxLength={4000} onChange={e=>patch(r.student_id,{feedback:e.target.value})}/></label></div>)}</div>{!rows.length&&!busy&&<p>Студентов в группе пока нет</p>}</>}
 {error&&<p className="error" role="alert">{error}</p>}<button className="primary" disabled={busy}>{busy?'Сохраняем…':editor.mode==='submit'?'Отправить':editor.mode==='review'?'Сохранить результаты':'Сохранить'}</button></form></FormDialog>}
 </section>;
}

function ContestSettings({format='standard',url=''}) {
 const [selected,setSelected]=useState(format);
 return <div className="form-grid contest-settings">
  <label>Тип сдачи<select name="submission_format" value={selected} onChange={e=>setSelected(e.target.value)}>
   <option value="standard">Обычная работа</option>
   <option value="contest">Контест</option>
  </select></label>
  {selected==='contest'&&<label>Ссылка на контест (HTTPS)<input type="url" name="contest_url" defaultValue={url||''} placeholder="https://…"/></label>}
 </div>;
}
