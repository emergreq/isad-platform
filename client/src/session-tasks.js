import {moscowToday} from './study-week.js';
export function tasksForSession(session,works){return works.filter(a=>String(a.offering_id)===String(session.offering_id)&&(String(a.session_id)===String(session.id)||moscowToday(a.due_at)===moscowToday(session.starts_at))).sort((a,b)=>new Date(a.due_at)-new Date(b.due_at)||a.id-b.id);}
export function deadlineTarget(item){return item.assessment_id?'#homework/assessment-'+item.assessment_id:['retake','debt_day'].includes(item.kind)?'#debts':`#calendar/${item.source_type}-${item.source_id}?date=${item.date}`;}
