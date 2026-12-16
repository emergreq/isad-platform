import {courseKey} from '../../server/schedule-links.js';
export const teachingGroupNames=o=>[...new Set((o.group_names||[o.group_name]).filter(Boolean))];
export const teachingGroupLabel=o=>{
 const names=teachingGroupNames(o);
 return names.length>1?'Совместная группа: '+names.join(' + '):names[0]||'Группа не назначена';
};

export function teacherScheduleEntries(source,offerings,{offeringId='',week='upper'}={}){
 const rows=[];
 for(const o of offerings.filter(o=>!offeringId||String(o.id)===String(offeringId))){
  const names=teachingGroupNames(o),merged=new Map();
  const entries=(source?.entries||[]).filter(e=>names.includes(e.group)&&e.week===week&&courseKey(e.title)===courseKey(o.title));
  entries.sort((a,b)=>Number(b.group===o.group_name)-Number(a.group===o.group_name));
  for(const e of entries){
   const key=JSON.stringify([o.id,e.day,e.time,e.title.trim().toLocaleLowerCase('ru'),names.length>1?'':e.room||'']);
   const previous=merged.get(key);
   if(previous){if(!previous.meeting_url&&e.meeting_url)previous.meeting_url=e.meeting_url;continue;}
   merged.set(key,{...e,key:'teaching:'+key,group_names:names,group_label:teachingGroupLabel(o),offering_id:o.id});
  }
  rows.push(...merged.values());
 }
 return rows;
}
