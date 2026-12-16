export const journalDay=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
export function shiftJournalMonth(month,offset){const [year,m]=month.split('-').map(Number);return new Date(Date.UTC(year,m-1+offset,1)).toISOString().slice(0,7);}
export function journalMonthCells(month){
 const [year,m]=month.split('-').map(Number),first=new Date(Date.UTC(year,m-1,1));
 const offset=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(year,m,0)).getUTCDate();
 return Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>{
  const date=new Date(Date.UTC(year,m-1,1-offset+i)).toISOString().slice(0,10);
  return {date,day:Number(date.slice(-2)),inMonth:date.startsWith(month)};
 });
}
export const journalClassesOnDay=(sessions,offeringId,day)=>sessions.filter(s=>s.offering_id===offeringId&&journalDay(s.starts_at)===day).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
export const journalGroupStudents=(students,group)=>group?students.filter(s=>(s.group_names||[]).includes(group)):students;
