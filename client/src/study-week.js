export function moscowToday(now=Date.now()){return new Date(Number(new Date(now))+3*3600000).toISOString().slice(0,10);}
export function weekRange(day=moscowToday()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day+'T12:00:00Z').toISOString().slice(0,10)!==day)throw Error('Некорректная дата');
 const start=new Date(day+'T12:00:00Z');start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+6)%7));const from=start.toISOString().slice(0,10);start.setUTCDate(start.getUTCDate()+6);return {from,to:start.toISOString().slice(0,10)};
}
export function shiftWeek(from,offset){return weekRange(new Date(Date.parse(from+'T12:00:00Z')+offset*7*86400000).toISOString().slice(0,10)).from;}
export function inStudyWeek(value,from){if(!value)return false;const date=/^\d{4}-\d{2}-\d{2}$/.test(value)?value:moscowToday(value);const range=weekRange(from);return date>=range.from&&date<=range.to;}

export function workVisibleInWeek(due,created,from){
 if(!due)return false;
 const day=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?value:moscowToday(value);
 const range=weekRange(from),deadline=day(due);
 const published=created?day(created):deadline;
 return deadline>=range.from&&((published<deadline?published:deadline)<=range.to);
}
export function assessmentVisibleInWeek(work,from,staff=false){
 if(['coursework','exam'].includes(work.kind)||workVisibleInWeek(work.due_at,work.created_at,from)) return true;
 if(staff||work.result?.decision==='accepted'||!work.due_at)return false;
 const due=moscowToday(work.due_at);
 const published=work.created_at?moscowToday(work.created_at):due;
 return due<weekRange(from).from&&published<=weekRange(from).to;
}
