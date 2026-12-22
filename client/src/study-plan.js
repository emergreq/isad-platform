import {moscowToday,weekRange} from './study-week.js';
import {todayClasses} from './today-schedule.js';
import {calendarWeek} from '../../server/schedule-calendar.js';
import {courseKey} from '../../server/schedule-links.js';
import {upcomingDebtMeetings} from './debt-meetings.js';
import {subjectKey} from './subject-filter.js';

const clean=value=>String(value||'').toLowerCase().replaceAll('ё','е');
const shift=(day,days)=>new Date(Date.parse(day+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
const short=day=>new Date(day+'T12:00:00+03:00').toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',weekday:'long',day:'numeric',month:'long'});
const time=value=>new Date(value).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'});
const deadline=work=>short(moscowToday(work.due_at))+(work.all_day?'':' в '+time(work.due_at))+' МСК';

export function studyPlanQuestion(question,context={}){
 const q=clean(question);
 if(/план(?:ирование|ировщик)?\s+(?:запроса|выполнения запроса)|explain|query plan|план\s+(?:курсовой|проекта|презентации|доклада)/.test(q))return false;
 return /(?:состав|сдела|подготов|постро|распиш|спланир|организ).*(?:план.*(?:недел|учеб|сегодня|завтра|задани|дедлайн)|недел|что делать)|план.*(?:недел|сегодня|завтра|учеб|задани|дедлайн)|(?:что|когда).*(?:и когда|делать|сдавать).*(?:недел|сегодня|завтра)|(?:что|какие задания).*(?:делать|сделать|выполнить|сдать|учить|готовить).*(?:сегодня|завтра|недел)|(?:сегодня|завтра|недел).*(?:что делать|что сделать|что сдать|какие задания)|^(?:что делать|с чего начать|что мне делать)(?:\s*[?!.])?$/.test(q)
 ||context.intent==='study-plan'&&/^(?:а\s+)?(?:сегодня|завтра|на эту неделю|на следующую неделю|что потом|что дальше)(?:\s*[?!.])?$/.test(q);
}

export function studyPlanRange(question,now=Date.now()){
 const q=clean(question),today=moscowToday(now),tomorrow=shift(today,1);
 const nextWeek=/следующ.*недел/.test(q);
 const week=weekRange(nextWeek?shift(today,7):today);
 if(nextWeek)return {from:week.from,to:week.to,today,tomorrow};
 if(/недел|план/.test(q)||/сегодня/.test(q)&&/завтра/.test(q))return {from:today,to:week.to<tomorrow?tomorrow:week.to,today,tomorrow};
 if(/завтра/.test(q))return {from:tomorrow,to:tomorrow,today,tomorrow};
 if(/сегодня/.test(q))return {from:today,to:today,today,tomorrow};
 return {from:today,to:week.to<tomorrow?tomorrow:week.to,today,tomorrow};
}

export function studyPlanReply(range,{works=[],debts=[],registrations=[],calendar=[],schedule={},offerings=[],courseId=null},now=Date.now()){
 const {from,to,today,tomorrow}=range;
 const selected=offerings.filter(o=>!courseId||String(o.course_id)===String(courseId));
 const allowed=new Set(selected.map(o=>String(o.id)));
 const inScope=row=>!courseId||allowed.has(String(row.offering_id));
 const names=new Set(selected.map(o=>courseKey(o.title||o.course)));
 const active=works.filter(w=>inScope(w)&&w.access!=='history'&&!(w.result?.decision==='accepted'&&Number(w.result?.grade)!==2)&&Number.isFinite(Date.parse(w.due_at)));
 const pending=active.filter(w=>w.result?.decision==='submitted');
 const actionable=active.filter(w=>w.result?.decision!=='submitted').sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
 const overdue=actionable.filter(w=>Date.parse(w.due_at)<now);
 const due=actionable.filter(w=>Date.parse(w.due_at)>=now&&moscowToday(w.due_at)<=to);
 const beforeRange=due.filter(w=>moscowToday(w.due_at)<from);
 const shownWorks=[...overdue,...due];
 const debtsWithoutWork=debts.filter(d=>inScope(d)&&!d.closed&&!shownWorks.some(w=>String(w.id)===String(d.assessment_id))&&!pending.some(w=>String(w.id)===String(d.assessment_id)));
 const meetings=upcomingDebtMeetings(registrations.filter(inScope),debts,now).filter(r=>moscowToday(r.starts_at)>=from&&moscowToday(r.starts_at)<=to);
 const cards=[];
 const lines=['## План учёбы','Период: '+short(from)+(from===to?'':' — '+short(to))+'.'];
 const workCard=(w,priority)=>({title:w.title,detail:priority+' · '+w.course+'\nСрок: '+deadline(w),href:'#homework/assessment-'+w.id,label:'Открыть работу'});
 const first=due.find(w=>moscowToday(w.due_at)===today)||shownWorks[0];
 if(first){lines.push('**Начни с:** '+first.title+'. '+(Date.parse(first.due_at)<now?'Работа уже просрочена.':'Срок — '+deadline(first)+'.'));}
 if(beforeRange.length){lines.push('### До начала выбранного периода','- '+beforeRange.map(w=>w.title+' (срок '+deadline(w)+')').join('\n- '));beforeRange.forEach(w=>cards.push(workCard(w,'Сдать заранее')));}
 if(overdue.length){lines.push('### Просроченные работы','- '+overdue.map(w=>w.title+' ('+w.course+', срок '+deadline(w)+')').join('\n- '));overdue.forEach(w=>cards.push(workCard(w,'Просрочено')));}
 const scheduleSource={...schedule,announcements:[...(schedule.announcements||[]),...calendar.filter(x=>x.source_type==='session'&&!(schedule.announcements||[]).some(n=>n.source_type==='session'&&n.source_id===x.source_id))]};
 for(let day=from;day<=to;day=shift(day,1)){
  const label=day===today?'Сегодня':day===tomorrow?'Завтра':short(day);
  const week=calendarWeek(day,schedule.calendar);
  const lessons=week&&schedule.groups?.length?todayClasses(scheduleSource,{date:day,group:schedule.groups[0].name,subgroup:schedule.subgroup||1,week}).filter(row=>row.kind!=='announcement'&&!row.cancelled&&!row.movedOut&&(!courseId||names.has(courseKey(row.course)))):calendar.filter(x=>x.source_type==='session'&&x.date===day&&x.status!=='cancelled'&&inScope(x)).map(x=>({...x,time:x.starts_at?time(x.starts_at):'Время не указано'}));
  const dailyWorks=due.filter(w=>moscowToday(w.due_at)===day);
  const dailyMeetings=meetings.filter(r=>moscowToday(r.starts_at)===day);
  if(!lessons.length&&!dailyWorks.length&&!dailyMeetings.length&&day!==today&&day!==tomorrow)continue;
  lines.push('### '+label+(day===today||day===tomorrow?' · '+short(day):''));
  for(const lesson of lessons){lines.push('- '+lesson.time+' — '+lesson.title+(lesson.room?' · '+lesson.room:''));}
  for(const work of dailyWorks){lines.push('- Сдать: '+work.title+' ('+work.course+')'+(work.all_day?'':' до '+time(work.due_at))+' МСК.');cards.push(workCard(work,'Дедлайн'));}
  for(const meeting of dailyMeetings){const title=(meeting.kind==='retake'?'Пересдача':'Сдача долгов')+' — '+meeting.course;lines.push('- '+time(meeting.starts_at)+' — '+title+' · '+meeting.room+'. '+meeting.debt_reason);cards.push({title,detail:short(day)+' в '+time(meeting.starts_at)+' МСК · '+meeting.room+'\n'+(meeting.debt_reason||''),href:'#debts/retake-'+meeting.retake_id+'?subject='+encodeURIComponent(subjectKey(meeting,offerings)),label:'Открыть встречу'});}
  if(!lessons.length&&!dailyWorks.length&&!dailyMeetings.length)lines.push('В календаре на этот день занятий и обязательных сроков не найдено.');
  if(!dailyWorks.length&&day===today&&first)lines.push('- Рекомендация: займись работой «'+first.title+'».');
  if(!dailyWorks.length&&day===tomorrow){const next=shownWorks.find(w=>w.id!==first?.id&&moscowToday(w.due_at)>=day)||overdue.find(w=>w.id!==first?.id)||first;if(next)lines.push('- Рекомендация: продолжить работу «'+next.title+'».');}
 }
 if(debtsWithoutWork.length){lines.push('### Открытые задолженности','- '+debtsWithoutWork.map(d=>d.reason+' ('+d.course+')').join('\n- '));for(const d of debtsWithoutWork)cards.push({title:d.reason,detail:d.course,href:d.assessment_id?'#homework/assessment-'+d.assessment_id:'#debts',label:'Посмотреть долг'});}
 if(pending.length)lines.push('**На проверке:** '+pending.length+' работ. Ожидай решение преподавателя.');
 if(!shownWorks.length&&!debtsWithoutWork.length)lines.push('Работ, требующих выполнения в выбранном периоде, нет.');
 if(to> (schedule.week_to||to)&&schedule.calendar&&schedule.groups?.length)lines.push('Расписание за пределами текущей недели основано на действующем шаблоне. Уточняй возможные изменения.');
 if(!schedule.calendar||!schedule.groups?.length)lines.push('Использованы датированные занятия из календаря. Полное недельное расписание для группы недоступно.');
 if(lessonsExist(schedule,calendar))cards.push({title:'Расписание занятий',href:'#sessions',label:'Открыть расписание'});
 return {text:lines.join('\n'),cards};
}

function lessonsExist(schedule,calendar){return !!schedule.entries?.length||calendar.some(x=>x.source_type==='session');}
