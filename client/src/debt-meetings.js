import {moscowToday} from './study-week.js';

export function upcomingDebtMeetings(registrations, debts, now=Date.now()){
 const today=moscowToday(now);
 const openDebts=new Set(debts.filter(debt=>!debt.closed).map(debt=>String(debt.id)));
 return registrations.filter(registration=>{
  const starts=Date.parse(registration.starts_at);
  return ['retake','debt_day'].includes(registration.kind)
   &&registration.status==='scheduled'
   &&!registration.result
   &&openDebts.has(String(registration.debt_id))
   &&Number.isFinite(starts)
   &&moscowToday(starts)>=today;
 }).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
}
