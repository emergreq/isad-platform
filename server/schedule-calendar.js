import {courseKey} from './schedule-links.js';
const weekdays=['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'];
export function calendarWeek(date,config){
 if(!config?.anchor_monday)return null;
 const monday=new Date(date+'T12:00:00Z');monday.setUTCDate(monday.getUTCDate()-((monday.getUTCDay()+6)%7));
 const offset=Math.round((monday.getTime()-Date.parse(config.anchor_monday+'T12:00:00Z'))/604800000);
 return Math.abs(offset)%2===0?config.anchor_week:config.anchor_week==='upper'?'lower':'upper';
}
export function calendarMonthRange(month){
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||''))throw Error('Некорректный месяц');
 const [year,m]=month.split('-').map(Number);
 return {from:month+'-01',to:new Date(Date.UTC(year,m,0)).toISOString().slice(0,10)};
}
export function scheduledJournalSlots(entries,offering,month,config){
 const {from,to}=calendarMonthRange(month);if(!config)return [];
 const groups=offering.group_names||[offering.group_name];
 const relevant=entries.filter(e=>groups.includes(e.group)&&courseKey(e.title)===courseKey(offering.course||offering.title));
 const primary=relevant.some(e=>e.group===offering.group_name)?offering.group_name:groups.find(g=>relevant.some(e=>e.group===g));
 const source=relevant.filter(e=>e.group===primary),result=new Map();
 for(let day=1;day<=Number(to.slice(-2));day++){
  const date=from.slice(0,8)+String(day).padStart(2,'0'),weekday=weekdays[new Date(date+'T12:00:00Z').getUTCDay()],week=calendarWeek(date,config);
  for(const e of source){
   if(e.week!==week||String(e.day).toLocaleLowerCase('ru')!==weekday)continue;
   const clock=String(e.time).split(' — ')[0];if(!/^\d{2}:\d{2}$/.test(clock))continue;
   const key=JSON.stringify([offering.id,date,clock,e.title.trim().toLocaleLowerCase('ru')]);
   if(!result.has(key))result.set(key,{id:'scheduled:'+key,slot_key:key,scheduled:true,offering_id:offering.id,title:e.title,starts_at:`${date}T${clock}:00+03:00`,room:e.room||'',cancelled:false,group_names:groups});
  }
 }
 return [...result.values()].sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
}
export function mergeJournalCalendar(stored,slots){
 const sameTime=(a,b)=>new Date(a).getTime()===new Date(b).getTime();
 return [...stored,...slots.filter(slot=>!stored.some(s=>s.schedule_slot_key===slot.slot_key||sameTime(s.starts_at,slot.starts_at)||(s.original_starts_at&&sameTime(s.original_starts_at,slot.starts_at))))].sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
}
