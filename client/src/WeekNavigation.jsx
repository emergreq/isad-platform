import React from 'react';
import {weekRange,shiftWeek} from './study-week.js';
const short=day=>new Date(day+'T12:00:00Z').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',year:'numeric'});
export default function WeekNavigation({value,onChange}){
 const range=weekRange(value),current=weekRange().from===range.from;
 return <nav className="study-week-nav" aria-label="Учебная неделя"><button type="button" className="week-arrow" aria-label="Предыдущая неделя" onClick={()=>onChange(shiftWeek(value,-1))}>←</button><span>{short(range.from)} — {short(range.to)}</span><button type="button" className="week-arrow" aria-label="Следующая неделя" onClick={()=>onChange(shiftWeek(value,1))}>→</button>{current?<span className="week-current">Текущая неделя</span>:<button className="link" type="button" onClick={()=>onChange(weekRange().from)}>К текущей неделе</button>}</nav>;
}
