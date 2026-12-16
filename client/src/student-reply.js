import {moscowToday,weekRange,inStudyWeek} from './study-week.js';
const clean=s=>String(s||'').toLocaleLowerCase('ru').replace(/ё/g,'е');
const date=s=>new Date(s).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
const names={submitted:'На проверке',accepted:'Принято',revision:'На доработку',rejected:'Не сдано'};
export function studentReply(question,{works=[],debts=[]},now=Date.now()){
 const q=clean(question);let selected=works,open=debts.filter(d=>!d.closed);
 const subjects=[[/баз.*данн|(?:^|\s)бд(?:\s|$)/,/баз.*данн/i],[/алгос|алгоритм/,/алгоритм/i],[/питон|пайтон|python/,/python|питон/i],[/матан|математическ.*анализ/,/математ|анализ/i]];
 for(const [request,course] of subjects)if(request.test(q)){selected=selected.filter(a=>course.test(a.course));open=open.filter(d=>course.test(d.course));}
 if(/экзам/.test(q))selected=selected.filter(a=>a.kind==='exam');else if(/курсов/.test(q))selected=selected.filter(a=>a.kind==='coursework');else if(/контрольн|(?:^|\s)кр(?:\s|$)/.test(q))selected=selected.filter(a=>a.kind==='test');
 const card=a=>({title:a.title,detail:`${a.course} · ${a.result?.decision?names[a.result.decision]:'Не отправлено'}${a.result?.grade?' · оценка '+a.result.grade:''}${a.result?.points!=null?' · '+a.result.points+' / '+a.max_points+' баллов':''}\nСрок: ${date(a.due_at)} МСК${a.result?.feedback?'\nКомментарий: '+a.result.feedback:''}`,href:'#homework/assessment-'+a.id,label:'Открыть работу'});
 const bad=selected.filter(a=>a.result?.grade===2||['rejected','revision'].includes(a.result?.decision));
 if(/долг|задолж|должник/.test(q))return {text:open.length?`Открытых долгов: ${open.length}. Сначала посмотри условия работ и комментарии преподавателя. После исправления отправь работу повторно; на объявленный день сдачи долгов можно записаться в разделе «Долги и пересдачи».`:'Открытых долгов по этому запросу нет. Непроверенная отправка ещё не означает, что работа принята.',cards:open.map(d=>({title:d.reason,detail:d.course,href:d.assessment_id?'#homework/assessment-'+d.assessment_id:'#debts',label:d.assessment_id?'Открыть работу':'Долги и пересдачи'}))};
 if(/оценк|балл|двойк|две|два|не сдан|не сдал|что делать|посовет|совет|исправ/.test(q)){
  const missingExam=/экзам/.test(q)&&/не сдан|не сдал/.test(q);
  const records=missingExam?selected.filter(a=>a.result?.decision!=='accepted'):/все оценк|мои оценк|мои балл|результат/.test(q)?selected.filter(a=>a.result?.reviewed_at):bad;
  return {text:records.length?(missingExam?'Эти экзамены не отмечены как сданные. Посмотри результат и комментарий; если оценка 2 или отказ — уточни условия пересдачи у преподавателя. Отсутствие записи результата само по себе не означает назначенный долг.':bad.length?`Есть работы без положительного результата. «2», отказ и доработка не закрывают долг. Начни с комментария преподавателя, исправь работу и отправь повторно. Если комментария нет — уточни, что нужно исправить. Это оценки за конкретные работы; итоговую оценку по предмету по ним не вычисляю.`:'Вот результаты, которые преподаватель внёс в портал.'):'По запросу нет двоек или отклонённых работ. Отсутствие оценки не означает, что экзамен сдан: нужен результат преподавателя.',cards:records.map(card)};
 }
 if(/дедлайн|дедлаин|срок|когда|дат|к какому|заняти|что сдат|что сдават/.test(q)){
  let tasks=selected.filter(a=>a.result?.decision!=='accepted');
  if(/эт.*недел|текущ.*недел/.test(q))tasks=tasks.filter(a=>inStudyWeek(a.due_at,weekRange(moscowToday(now)).from));else tasks=tasks.filter(a=>new Date(a.due_at)>=new Date(now));
  tasks.sort((a,b)=>new Date(a.due_at)-new Date(b.due_at));
  return {text:tasks.length?`Ближайший срок — ${date(tasks[0].due_at)} МСК: «${tasks[0].title}».${tasks[0].session_title?' Задание относится к занятию «'+tasks[0].session_title+'».':''}`:'Предстоящих сроков по этому запросу нет. Прошедшие даты не показываю как ближайшие.',cards:tasks.slice(0,8).map(card)};
 }
 if(/сдал|сдан|результат|отправ|проверк|экзам/.test(q))return {text:selected.length?'Вот состояние работ. «На проверке» означает, что преподаватель ещё не принял решение.':'Таких работ в портале пока нет.',cards:selected.map(card)};
 return null;
}
