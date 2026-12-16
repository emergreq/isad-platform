import React,{useState} from 'react';
const statuses={present:'Присутствовал',absent:'Отсутствовал',late:'Опоздал',excused:'Уважительная причина'};
const when=value=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
export default function StudentAttendance({rows=[],offerings=[]}){
 const [selected,setSelected]=useState('');
 const subjects=new Map();
 for(const o of offerings)subjects.set(String(o.course_id??o.course??o.title),o.course||o.title);
 for(const row of rows)subjects.set(String(row.course_id??row.course),row.course);
 const options=[...subjects].sort((a,b)=>a[1].localeCompare(b[1],'ru'));
 const course=subjects.has(selected)?selected:options[0]?.[0]||'';
 const visible=rows.filter(r=>String(r.course_id??r.course)===course).sort((a,b)=>new Date(b.starts_at)-new Date(a.starts_at));
 return <section className="student-attendance"><div className="section-head"><h2>Моя посещаемость</h2></div>{options.length>0&&<label className="student-attendance-subject">Предмет<select value={course} onChange={e=>setSelected(e.target.value)}>{options.map(([id,title])=><option value={id} key={id}>{title}</option>)}</select></label>}
 <div className="student-attendance-list">{visible.map((r,i)=><article className="student-attendance-row" key={r.session_id??`${r.starts_at}-${i}`}><div><b>{r.title}</b><time dateTime={r.starts_at}>{when(r.starts_at)} МСК</time></div><span className={'attendance-status attendance-status-'+r.status}>{statuses[r.status]||r.status}</span></article>)}</div>
 {!visible.length&&<p className="empty">{options.length?'По этому предмету отметок пока нет':'Предметы пока не добавлены'}</p>}
 </section>;
}
