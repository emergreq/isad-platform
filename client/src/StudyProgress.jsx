import React,{useId,useState} from 'react';
import {subjectPerformance,performancePercent} from './study-performance.js';

const center=128, radius=90;
const point=(index,count,percent)=> {
 const angle=-Math.PI/2+index*2*Math.PI/count;
 return [center+Math.cos(angle)*radius*percent/100,center+Math.sin(angle)*radius*percent/100];
};
const points=(subjects,scale)=>subjects.map((_,index)=>point(index,subjects.length,scale).join(',')).join(' ');
const target=subject=>'#homework?subject='+encodeURIComponent(subject.key);

export default function StudyProgress({offerings,goals}) {
 const [mode,setMode]=useState('works');
 const gradientId=useId(),titleId=useId();
 const subjects=subjectPerformance(offerings,goals);
 const accepted=subjects.reduce((sum,s)=>sum+s.accepted,0);
 const total=subjects.reduce((sum,s)=>sum+s.works,0);
 const percent=total?Math.round(accepted/total*100):null;
 const data=subjects.map(s=>performancePercent(s,mode));
 const complete=subjects.length>=3&&data.every(v=>v!==null);
 return <section className="performance-panel" aria-label="Учебный прогресс">
  <div className="performance-header">
   <div><h2>Мой прогресс</h2><p>Успеваемость по предметам</p></div>
   <div className="performance-tabs" aria-label="Показатель успеваемости">
    <button type="button" aria-pressed={mode==='works'} onClick={()=>setMode('works')}>Работы</button>
    <button type="button" aria-pressed={mode==='points'} onClick={()=>setMode('points')}>Баллы</button>
   </div>
  </div>
  <div className="performance-body">
   <div className="performance-chart">
    <svg viewBox="0 0 256 256" role="img" aria-labelledby={titleId}>
     <title id={titleId}>{mode==='works'?'Доля принятых работ':'Доля набранных баллов'} по предметам</title>
     <defs><linearGradient id={gradientId}><stop stopColor="#0754ed" stopOpacity=".25"/><stop offset="1" stopColor="#08b9d8" stopOpacity=".38"/></linearGradient></defs>
     {[25,50,75,100].map(level=>subjects.length>=3?<polygon key={level} points={points(subjects,level)} className="performance-grid"/>:<circle key={level} cx={center} cy={center} r={radius*level/100} className="performance-grid"/>)}
     {subjects.map((subject,index)=>{
      const [x,y]=point(index,subjects.length,100);
      const [lx,ly]=point(index,subjects.length,119);
      return <g key={subject.key}><line x1={center} y1={center} x2={x} y2={y} className="performance-axis"/><text x={lx} y={ly} dominantBaseline="central" textAnchor="middle" className="performance-axis-label">{index+1}</text></g>;
     })}
     {complete&&<polygon points={data.map((value,index)=>point(index,subjects.length,value).join(',')).join(' ')} fill={'url(#'+gradientId+')'} className="performance-shape"/>}
     {!complete&&data.map((value,index)=>value!==null?<line key={subjects[index].key} x1={center} y1={center} x2={point(index,subjects.length,value)[0]} y2={point(index,subjects.length,value)[1]} className="performance-ray"/>:null)}
     {data.map((value,index)=>{if(value===null)return null;const [x,y]=point(index,subjects.length,value);return <circle key={subjects[index].key} cx={x} cy={y} r={4.5} className="performance-point"/>;})}
    </svg>
    <div className="performance-chart-scale">0% <span/> 100%</div>
   </div>
   <div className="performance-subjects">
    {subjects.map((subject,index)=>{
     const value=data[index];
     return <a className="performance-subject" href={target(subject)} key={subject.key}>
      <span className="performance-index">{index+1}</span>
      <span className="performance-label"><strong>{subject.title}</strong><small>{value===null?'Нет данных':mode==='works'?subject.accepted+' из '+subject.works+' работ принято':subject.points+' / '+subject.maxPoints+' баллов'}</small><span className="performance-mini-track" aria-hidden="true">{value!==null&&<span style={{width:value+'%'}}/>}</span></span>
      <span className="performance-value">{value===null?'—':value+'%'} <span aria-hidden="true">›</span></span>
     </a>;
    })}
   </div>
  </div>
  <div className="performance-footer">
   <div className="performance-total"><div className="study-progress-ring" style={{'--progress':(percent??0)+'%'}}><span>{percent===null?'—':percent+'%'}</span></div><div><strong>Принятые работы</strong><small>{total?accepted+' из '+total:'Пока нет опубликованных работ'}</small></div></div>
   <p>Баллы считаются по работам с выставленными баллами. Итоговая оценка зависит от условий преподавателя.</p>
  </div>
 </section>;
}
