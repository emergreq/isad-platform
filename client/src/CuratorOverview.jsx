import React,{useEffect,useState} from 'react';
import {currentRoute} from './navigation.js';

const statuses={present:'Присутствовал',absent:'Пропуск',late:'Опоздание',excused:'Уважительная причина',accepted:'Принято',submitted:'На проверке',revision:'На доработку',rejected:'Отклонено'};
const date=value=>value?new Date(value).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'}):'—';
export default function CuratorOverview({groups=[],call,onAsk}){
 const [view,setView]=useState(()=>['attendance','results','debts'].includes(currentRoute().focus)?currentRoute().focus:'attendance');
 const params=new URLSearchParams(location.hash.split('?')[1]||'');
 const [group,setGroup]=useState(()=>params.get('group')||''),[subject,setSubject]=useState(''),[query,setQuery]=useState(''),[detail,setDetail]=useState(()=>params.get('student')&&params.get('group')?params.get('student')+':'+params.get('group'):null);
 const [data,setData]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;setData(null);setError('');call('curation/overview'+(group?'?group_id='+group:'')).then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[group,call]);
 useEffect(()=>{if(data&&params.has('student'))document.getElementById('curator-student-'+params.get('student')+'-'+params.get('group'))?.scrollIntoView({behavior:'smooth',block:'center'});},[data]);
 const tabs=[['attendance','Посещаемость'],['results','Успеваемость'],['debts','Задолженности']];
 const rows=data?.[view]||[],subjects=[...new Set(rows.map(r=>r.course))].sort();
 const students=(data?.students||[]).filter(s=>s.name.toLowerCase().includes(query.toLowerCase()));
 const matches=(r,s)=>r.student_id===s.student_id&&r.group_id===s.group_id&&(!subject||r.course===subject);
 const missed=records=>records.filter(r=>r.status==='absent'||r.status==='excused').length;
 const describe=r=>view==='attendance'?statuses[r.status]:view==='results'?[r.grade!=null?'Оценка '+r.grade:'',r.points!=null?r.points+' / '+r.max_points+' баллов':'',statuses[r.decision]||'Не отправлено'].filter(Boolean).join(' · '):'Открытая задолженность';
 return <section className="curator-overview" id="curator-overview">
  <div className="section-head"><h2>Учебная сводка</h2>{onAsk&&<button className="soft" onClick={()=>onAsk('Покажи '+(view==='attendance'?'посещаемость':view==='results'?'успеваемость':'задолженности')+' моих групп')}>Спросить помощника</button>}</div>
  <nav className="performance-tabs" aria-label="Учебная сводка">{tabs.map(([id,label])=><button type="button" key={id} aria-pressed={id===view} onClick={()=>{setView(id);setSubject('');setDetail(null);}}>{label}</button>)}</nav>
  <div className="admin-filters curator-filters"><label>Группа<select value={group} onChange={e=>{setGroup(e.target.value);setSubject('');setDetail(null);}}><option value="">Все мои группы</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label><label>Предмет<select value={subject} onChange={e=>{setSubject(e.target.value);setDetail(null);}}><option value="">Все предметы</option>{subjects.map(s=><option key={s}>{s}</option>)}</select></label><label>Поиск студента<input value={query} placeholder="ФИО" onChange={e=>{setQuery(e.target.value);setDetail(null);}}/></label></div>
  {error&&<p className="error" role="alert">{error}</p>}{!data&&!error&&<p>Загрузка…</p>}
  {data&&<div className="list curator-roster">{students.map(s=>{const records=rows.filter(r=>matches(r,s));const marked=missed(records);const passed=records.filter(r=>r.decision==='accepted').length;const key=s.student_id+':'+s.group_id;return <div className="curator-student" id={'curator-student-'+s.student_id+'-'+s.group_id} key={key}><button type="button" className="curator-student-toggle" aria-expanded={detail===key} onClick={()=>setDetail(detail===key?null:key)}><span><strong>{s.name}</strong><small>{s.group_name}</small></span><span>{view==='attendance'?'Пропуски: '+marked+' · Отметки: '+records.length:view==='results'?passed+' из '+records.length+' принято':'Долгов: '+records.length} <b>{detail===key?'⌃':'⌄'}</b></span></button>{detail===key&&<div className="curator-records">{view==='attendance'?<>{[...new Set(records.map(r=>r.course))].sort().map(course=>{const subjectRecords=records.filter(r=>r.course===course);return <div key={course}><span><strong>{course}</strong><small>Отмечено занятий: {subjectRecords.length}</small></span><strong>Пропуски: {missed(subjectRecords)}</strong></div>})}{!records.length&&<p className="empty">Отметок пока нет.</p>}<div className="curator-attendance-total"><strong>Всего пропусков</strong><strong>{missed(records)}</strong></div></>:records.length?records.map(r=><div key={r.session_id||r.assessment_id||r.id}><span><strong>{r.title||r.reason}</strong><small>{r.course} · {date(r.starts_at||r.due_at||r.created_at)}</small>{r.feedback&&<small>{r.feedback}</small>}</span><span>{describe(r)}</span></div>):<p className="empty">Записей пока нет.</p>}</div>}</div>})}{!students.length&&<p className="empty">Студенты не найдены.</p>}</div>}
 </section>;
}
