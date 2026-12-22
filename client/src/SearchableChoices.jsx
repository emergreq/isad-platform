import React,{useState} from 'react';

export default function SearchableChoices({legend,name,options,selected,valueKey='key',labelKey='label',allowCustom=false}){
 const [query,setQuery]=useState('');
 const [custom,setCustom]=useState([]);
 const normalized=query.trim().toLocaleLowerCase('ru');
 return <fieldset className="skill-picker searchable-choices">
  <legend>{legend}</legend>
  <label className="choice-search">Найти<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={'Поиск: '+legend.toLocaleLowerCase('ru')}/></label>
  <div className="choice-options">
   {options.map(x=><label key={x[valueKey]} hidden={normalized&&!String(x[labelKey]).toLocaleLowerCase('ru').includes(normalized)}><input type="checkbox" name={name} value={x[valueKey]} defaultChecked={selected.includes(x[valueKey])}/>{x[labelKey]}</label>)}
  </div>
  {normalized&&!options.some(x=>String(x[labelKey]).toLocaleLowerCase('ru').includes(normalized))&&<p className="meta">Совпадений нет</p>}
  {allowCustom&&query.trim()&&query.trim().length<=64&&![...options.map(x=>String(x[labelKey])),...custom].some(label=>label.toLocaleLowerCase('ru').includes(normalized))&&<button type="button" className="soft custom-skill-add" onClick={()=>{setCustom(items=>[...items,query.trim()]);setQuery('');}}>+ Добавить «{query.trim()}»</button>}
  {custom.length>0&&<div className="choice-options custom-skills">{custom.map(label=><label key={label}><input type="checkbox" name="custom_skills" value={label} defaultChecked/>{label}</label>)}</div>}
 </fieldset>;
}
