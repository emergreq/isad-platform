import React,{useState,useEffect} from 'react';
import CalendarSubjects,{CalendarSubjectHeader} from './CalendarSubjects.jsx';
import {subjectOptions,matchesSubject} from './subject-filter.js';
import Journal from './AttendanceJournal.jsx';
import StudentAttendance from './StudentAttendance.jsx';

export default function AttendancePage({me,api,onChanged,sessions,offerings,rows,onAsk}){
 const fromRoute=()=>{const id=new URLSearchParams(location.hash.split('?')[1]||'').get('course');return id?'course:'+id:'';};
 const [selected,setSelected]=useState(fromRoute);
 useEffect(()=>{const update=()=>setSelected(fromRoute());window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update);},[]);
 const subjects=subjectOptions(offerings,rows),subject=subjects.find(o=>o.value===selected);
 if(!subject)return <CalendarSubjects offerings={offerings} items={rows} onSelect={setSelected}/>;
 const scoped=offerings.filter(o=>matchesSubject({...o,course:o.course||o.title},selected,offerings));
 const visible=rows.filter(r=>matchesSubject(r,selected,offerings));
 return <><CalendarSubjectHeader subject={subject.label} onBack={()=>{setSelected('');if(location.hash.includes('?'))location.hash='attendance';}}/>
 {(['teacher','coordinator','headman'].includes(me.role)||me.role==='curator'&&me.can_teach)&&<Journal key={selected} me={me} api={api} onChanged={onChanged} sessions={sessions} offerings={scoped}/>}
 {['student','headman'].includes(me.role)&&<StudentAttendance key={selected} rows={visible} offerings={scoped} onAsk={onAsk}/>}</>;
}
