import React from 'react';
import {subjectOptions} from './subject-filter.js';

export default function CalendarSubjects({offerings=[],items=[],onSelect}){
 const subjects=subjectOptions(offerings,items);
 return <div className="calendar-subject-picker">
  {subjects.map((subject,index)=><button type="button" className={'calendar-subject-card calendar-subject-tone-'+index%3} key={subject.value} onClick={()=>onSelect(subject.value)}>
   <span className="calendar-subject-icon" aria-hidden="true">{subject.label.split(' ').slice(0,2).map(word=>word[0]).join('').toLocaleUpperCase('ru')}</span>
   <strong>{subject.label}</strong><span className="calendar-subject-arrow" aria-hidden="true">→</span>
  </button>)}
  {!subjects.length&&<p className="empty">Предметы пока не назначены.</p>}
 </div>;
}

export function CalendarSubjectHeader({subject,onBack}){
 return <div id="calendar-subject-header" className="calendar-subject-header calendar-scroll-target">
  <button className="calendar-back" type="button" onClick={onBack}>← Все предметы</button>
  <h2>{subject}</h2>
 </div>;
}
