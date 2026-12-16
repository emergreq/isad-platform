import React from 'react';
import {subjectOptions} from './subject-filter.js';
export default function SubjectFilter({offerings=[],items=[],value='',onChange,query='',onQuery}){
 const options=subjectOptions(offerings,items);
 return <div className="subject-filter"><label>Предмет<select value={value} onChange={e=>onChange(e.target.value)}><option value="">Все предметы</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label><label>Поиск<input type="search" value={query} onChange={e=>onQuery(e.target.value)} placeholder="Название или тема" maxLength={200}/></label>{(value||query)&&<button type="button" className="link" onClick={()=>{onChange('');onQuery('');}}>Сбросить</button>}</div>;
}
