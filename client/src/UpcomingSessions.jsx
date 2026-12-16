import React from 'react';
import {tasksForSession} from './session-tasks.js';
import {moscowToday} from './study-week.js';
const when=v=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
export default function UpcomingSessions({sessions=[],works=[]}){
 if(!sessions.length)return <p className="empty">Предстоящих занятий пока нет</p>;
 return <div className="upcoming-sessions">{sessions.map(s=><article key={s.id} className="upcoming-session"><span className="upcoming-icon" aria-hidden="true">▦</span><div className="upcoming-content"><a className="upcoming-title" href={`#calendar/session-${s.id}?date=${moscowToday(s.starts_at)}`}>{s.title}</a><p>{when(s.starts_at)} МСК{s.room?' · '+s.room:''}</p><div className="upcoming-actions">{s.meeting_url&&<a className="upcoming-connect" href={s.meeting_url} target="_blank" rel="noreferrer">Подключиться ↗</a>}{tasksForSession(s,works).map(a=><a key={a.id} href={'#homework/assessment-'+a.id}>{a.title} →</a>)}</div></div></article>)}</div>;
}
