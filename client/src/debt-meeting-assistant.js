import {upcomingDebtMeetings} from './debt-meetings.js';
import {isExpiredDebtDay} from './overdue.js';
import {moscowToday} from './study-week.js';
import {subjectKey} from './subject-filter.js';

const clean=q=>String(q||'').toLowerCase().replaceAll('ё','е');
const format=value=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК';
const same=(a,b)=>String(a)===String(b);

export function debtMeetingQuestion(question,context={}){
 const q=clean(question);
 return /пересдач|пересдат|сдач[ауеи]\s+(?:моих\s+)?долг|сдать\s+долги|закрыть\s+долги|запис[а-я]*\s+.*долг/.test(q)||
  context.intent==='debt-meetings'&&/^(?:а\s+)?(?:когда|на когда|какие даты|на какие даты|где|куда|во сколько|как запис|запис|по |по нему|еще|другие даты)/.test(q);
}

export function debtMeetingReply(question,{registrations=[],debts=[],meetings=[],offerings=[]},now=Date.now()){
 const q=clean(question),retakesOnly=/пересдач/.test(q)&&!/сдач[ауеи]\s+долг|сдать\s+долги/.test(q);
 const debtDaysOnly=!retakesOnly&&/сдач[ауеи]\s+долг|сдать\s+долги/.test(q)&&!/пересдач/.test(q);
 const kinds=retakesOnly?['retake']:debtDaysOnly?['debt_day']:['retake','debt_day'];
 const current=upcomingDebtMeetings(registrations,debts,now).filter(r=>kinds.includes(r.kind));
 const debtById=new Map(debts.map(d=>[String(d.id),d]));
 const occupied=new Set(registrations.filter(r=>r.status==='scheduled'&&!r.result&&!isExpiredDebtDay(r,moscowToday(now))).map(r=>String(r.debt_id)));
 const href=(meeting,id)=>'#debts/retake-'+id+'?subject='+encodeURIComponent(subjectKey(meeting,offerings));
 const bookedCards=current.map(r=>({title:(r.kind==='debt_day'?'Сдача долгов':'Пересдача')+' · '+r.course,detail:format(r.starts_at)+' · '+r.room+'\n'+(r.debt_reason||debtById.get(String(r.debt_id))?.reason||'')+'\n'+(r.registration_method==='staff'&&r.kind==='retake'?'Назначено преподавателем':'Вы записаны'),href:href(r,r.retake_id),label:'Открыть встречу'}));
 const available=retakesOnly?[]:meetings.filter(m=>m.kind==='debt_day'&&m.status==='scheduled'&&Date.parse(m.starts_at)>now&&Number(m.booked)<Number(m.capacity)).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)).flatMap(m=>debts.filter(d=>!d.closed&&same(d.offering_id,m.offering_id)&&!occupied.has(String(d.id))&&(m.eligible_debt_ids||[]).some(id=>same(id,d.id))).map(d=>({title:'Доступна запись · '+m.course,detail:format(m.starts_at)+' · '+m.room+'\n'+d.reason+'\nСвободно '+Math.max(0,Number(m.capacity)-Number(m.booked))+' мест',href:href(m,m.id),label:'Открыть день сдачи долгов',booking:{retakeId:m.id,debtId:d.id}})));
 const checking=/записан|записал|моя запись|мои записи|назначил|назначен/.test(q)&&!/как запис|хочу запис|можно запис/.test(q);
 const text=bookedCards.length?'Ближайшая запись — '+format(current[0].starts_at)+', '+current[0].course+'.':retakesOnly?'Ближайших назначенных пересдач нет. Пересдачу назначает преподаватель.':'Ближайшей записи на подходящую встречу пока нет.';
 const options=checking&&bookedCards.length?[]:available;
 const extra=options.length?' Есть доступные дни сдачи долгов. Выбери работу и дату, затем нажми «Записаться».':retakesOnly||checking&&bookedCards.length?'':debts.some(d=>!d.closed)?' Свободных дат для новой записи сейчас нет.':' Открытых задолженностей нет.';
 return {text:text+extra,cards:[...bookedCards,...options]};
}
