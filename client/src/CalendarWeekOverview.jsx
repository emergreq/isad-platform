import React from 'react';
import WeekNavigation from './WeekNavigation.jsx';
import {inStudyWeek} from './study-week.js';

const workTypes=[['homework','Задания'],['coursework','Курсовые'],['test','Контрольные'],['exam','Экзамены']];

export default function CalendarWeekOverview({assessments=[],studyWeek,onWeekChange}){
 const weekWorks=assessments.filter(work=>work.access!=='history'&&inStudyWeek(work.due_at,studyWeek)).sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
 return <section className="calendar-week-summary">
  <div className="section-head"><h2>Сроки недели</h2><WeekNavigation value={studyWeek} onChange={onWeekChange}/></div>
  <div className="calendar-week-grid">{workTypes.map(([kind,label])=>{
   const rows=weekWorks.filter(work=>work.kind===kind);
   return <section key={kind} className={'week-summary-type week-summary-'+kind}><h3>{label}</h3>{rows.length?rows.map(work=><a className="week-summary-work" key={work.id} href={'#homework/assessment-'+work.id}><b>{work.title}</b><small>{work.course} · {new Date(work.due_at).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long'})}</small>{work.result?.decision==='accepted'&&<span className="week-work-done">Принято ✓</span>}</a>):<span className="week-summary-empty">Нет сроков</span>}</section>;
  })}</div>
 </section>;
}
