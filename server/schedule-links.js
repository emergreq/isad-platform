const days=['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота','Воскресенье'];
export const courseKey=value=>String(value||'').replace(/^\s*[\d,\s]+п\.\s*г\.\s*/iu,'').replace(/\([^)]*\)/gu,'').trim().toLocaleLowerCase('ru').replace(/\s+/g,' ');
export function projectJointSchedule(entries,joints){
 let result=[...entries];
 for(const joint of joints){
  const source=entries.filter(e=>e.group===joint.primary_group&&courseKey(e.title)===courseKey(joint.course));
  if(!source.length)continue;
  for(const group of joint.group_names){if(group===joint.primary_group)continue;
   if(result.some(e=>e.group===group&&courseKey(e.title)===courseKey(joint.course)))continue;
   result.push(...source.map(e=>({...e,key:`${e.key}:joint:${joint.id}:${group}`,group,joint:true})));
  }
 }
 return result;
}

export function includesScheduleAudience(audience, group, subgroup) {
 return !audience || audience.some(item => item.group === group &&
  (subgroup == null || item.subgroup == null || String(item.subgroup) === String(subgroup)));
}

export function scheduleAudienceLabel(audience) {
 const groups = new Map();
 for (const {group,subgroup} of audience || []) {
  if (!groups.has(group)) groups.set(group, []);
  if (subgroup != null) groups.get(group).push(subgroup);
 }
 return [...groups].map(([group,subgroups]) => subgroups.length
  ? group + ' · ' + subgroups.join(', ') + ' п/г'
  : group).join(' / ');
}

export function attachMeetingLinks(entries,links){
 return entries.map(entry=>{
  const weekday=days.indexOf(entry.day)+1;
  const matches=links.filter(link=>link.group_name===entry.group&&courseKey(link.course)===courseKey(entry.title)&&(link.weekday===0||link.weekday===weekday));
  // A specific weekday takes precedence over the general course link.
  const link=matches.sort((a,b)=>b.weekday-a.weekday)[0];
  return {...entry,meeting_url:link?.url||null,meeting_provider:link?.provider||'',recordings_at_same_url:!!link?.recordings_at_same_url};
 });
}
