import React,{useState} from 'react';
import WeekNavigation from './WeekNavigation.jsx';
import {moscowToday,weekRange} from './study-week.js';

const dayNames=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const workNames={homework:'Задание',coursework:'Курсовая',test:'Контрольная',exam:'Экзамен'};

export default function CalendarWeekOverview({assessments=[],studyWeek,onWeekChange}){
 const today=moscowToday();
 const start=Date.parse(weekRange(studyWeek).from+'T12:00:00Z');
 const days=dayNames.map((name,i)=>({name,date:new Date(start+i*86400000).toISOString().slice(0,10)}));
 const [selected,setSelected]=useState('');
 const openDay=days.some(d=>d.date===selected)?selected:days.some(d=>d.date===today)?today:days[0].date;
 const workForDay=day=>assessments.filter(a=>a.access!=='history'&&a.due_at&&moscowToday(a.due_at)===day).sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
 const due=workForDay(openDay);
 return <section className="calendar-week-summary">
  <div className="section-head"><h2>Сроки недели</h2><WeekNavigation value={studyWeek} onChange={onWeekChange}/></div>
  <div className="week-day-grid" aria-label="Дни недели">{days.map(day=>{
   const work=workForDay(day.date),pending=work.some(a=>a.result?.decision!=='accepted');
   return <button type="button" key={day.date} aria-pressed={openDay===day.date} aria-label={day.name+' '+day.date+(pending?' — есть работы':work.length?' — работы приняты':'')} className={'week-day-card'+(day.date===today?' week-day-today':'')} onClick={()=>setSelected(day.date)}>
    <span>{day.name}</span><strong>{Number(day.date.slice(8,10))}</strong><span className={'week-day-dot'+(pending?' due':work.length?' done':'')} aria-hidden="true"/>
   </button>;
  })}</div>
  <div className="week-day-details"><h3>{new Date(openDay+'T12:00:00+03:00').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',weekday:'long',day:'numeric',month:'long'})}</h3>
   {due.length?due.map(work=><a className="week-summary-work" key={work.id} href={'#homework/assessment-'+work.id}><span className={'week-work-type week-summary-'+work.kind}>{workNames[work.kind]}</span><span><b>{work.title}</b><small>{work.course}{!work.all_day?' · '+new Date(work.due_at).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'})+' МСК':''}</small></span>{work.result?.decision==='accepted'?<span className="week-work-done">Принято ✓</span>:<span className="calendar-subject-arrow">→</span>}</a>):<p className="empty">В этот день сроков нет.</p>}
  </div>
 </section>;
}
