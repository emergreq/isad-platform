import React,{useState,useEffect} from 'react';
import {calendarWeek} from '../../server/schedule-calendar.js';
import {todayClasses,teacherTodayClasses,moscowDay} from './today-schedule.js';
import {teachingGroupLabel} from './teaching-groups.js';
export default function TodaySchedule({source,me,offerings=[]}){
 const [group,setGroup]=useState(''),[week,setWeek]=useState(()=>localStorage.getItem('isad.schedule.week')||'upper');
 useEffect(()=>{if(source?.calendar)setWeek(calendarWeek(moscowDay(Date.now()),source.calendar));},[source?.calendar?.anchor_monday,source?.calendar?.anchor_week]);
 const teacher=me.role==='teacher'||me.role==='curator'&&me.can_teach;
 const options=teacher?offerings.map(o=>({value:String(o.id),label:teachingGroupLabel(o),course:o.title})):source?.personal?(source.groups||[]).map(g=>({value:g.name,label:g.name})):[...new Set((source?.entries||[]).map(e=>e.group))].map(g=>({value:g,label:g}));
 const selected=options.some(g=>g.value===group)?group:teacher?(options.length===1?options[0].value:''):options[0]?.value||'';
 const selectedLabel=options.find(g=>g.value===selected)?.label||(teacher?'Все группы':'');
 const today=moscowDay(Date.now());
 const rows=teacher?teacherTodayClasses(source,{date:today,week,offerings,offeringId:selected||null}):todayClasses(source,{date:today,group:selected,subgroup:source?.subgroup||1,week});
 return <section className="today-schedule">
  <div className="section-head"><div><h2>{teacher?'Мои занятия сегодня':'Сегодня'}</h2><span className="meta">{new Date(today+'T12:00:00+03:00').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',weekday:'long',day:'numeric',month:'long'})} · {selectedLabel} · МСК</span></div><a href="#sessions">Всё расписание →</a></div>
  <div className="today-filters">{options.length>1&&<label>Группа<select value={selected} onChange={e=>setGroup(e.target.value)}>{teacher&&<option value="">Все группы</option>}{options.map(g=><option key={g.value} value={g.value}>{g.label}{teacher?' · '+g.course:''}</option>)}</select></label>}<label>Неделя<select value={week} onChange={e=>{setWeek(e.target.value);localStorage.setItem('isad.schedule.week',e.target.value);}}><option value="upper">Верхняя</option><option value="lower">Нижняя</option></select></label></div>
  <div className="today-classes">{rows.map((s,i)=><article key={s.id||i} className={s.cancelled||s.movedOut?'today-class changed':'today-class'}><time>{s.time}</time><div><h3>{s.title}</h3>{teacher&&<span className="meta">{s.group_label}</span>}{s.room&&<span className="meta">{s.room}</span>}{s.teacher&&<span className="meta">{s.teacher}</span>}{s.warning&&<p className="today-warning">{s.warning}</p>}{s.reschedule_reason&&<small>{s.reschedule_reason}</small>}</div>{s.meeting_url&&!s.cancelled&&!s.movedOut&&<a className="primary" href={s.meeting_url} target="_blank" rel="noreferrer">Подключиться ↗</a>}</article>)}</div>
  {!rows.length&&<p className="empty">{teacher?'Сегодня по вашим предметам занятий нет':selected?'Сегодня занятий нет':'Добавьте свою группу в профиле'}</p>}
 </section>;
}
