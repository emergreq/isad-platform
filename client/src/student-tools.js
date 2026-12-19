import {moscowToday, weekRange} from './study-week.js';

export function studentTool(question) {
  const q=question.toLowerCase().replaceAll('ё','е');
  if (/прогресс|что осталось.*(?:закры|зачет)|как закрыть предмет|до закрытия|сколько.*(?:работ|заданий).*остал/.test(q)) return 'progress';
  if (/сколько.*(?:оценок|баллов|двоек|троек|четверок|пятерок)/.test(q)) return 'marks';
  if (/расписан|(?:какие|когда|что за|ближайш).*пары|(?:какие|когда|ближайш).*заняти/.test(q) && !/задан|дедлайн|срок|к какому/.test(q)) return 'schedule';
  return null;
}

export function progressReply(offerings, works, debts) {
  const cards = offerings.map(o => {
    const items = works.filter(a => a.offering_id===o.id && a.access!=='history');
    const accepted = items.filter(a=>a.result?.decision==='accepted');
    const review = items.filter(a=>a.result?.decision==='submitted');
    const remaining = items.filter(a=>a.result?.decision!=='accepted');
    const open = debts.filter(d=>d.offering_id===o.id&&!d.closed);
    const next = remaining.filter(a=>a.result?.decision!=='submitted').sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at))[0];
    return {
      title:o.title||o.course,
      progress:{value:accepted.length,total:items.length},
      detail:[`Принято ${accepted.length} из ${items.length} опубликованных работ.`, `На проверке: ${review.length}. Открытых долгов: ${open.length}.`, o.completion_conditions ? `Условия преподавателя: ${o.completion_conditions}` : 'Условия закрытия преподаватель пока не указал.', next ? `Следующий шаг: ${next.title}` : remaining.length ? 'Следующий шаг: дождаться проверки.' : 'Уточни выполнение остальных условий у преподавателя.'].join('\n'),
      href:next?`#homework/assessment-${next.id}`:'#homework',label:next?'Открыть работу':'Посмотреть задания',
    };
  });
  return {text:cards.length?'Твой прогресс по предметам. Шкала учитывает опубликованные работы; итоговый зачёт зависит от условий преподавателя.':'Предметы пока не назначены.',cards};
}

export function marksReply(question, works) {
  const q=question.toLowerCase().replaceAll('ё','е');
  const marks=works.filter(a=>a.result?.grade!=null);
  const wanted=[[/двоек/,2],[/троек/,3],[/четверок/,4],[/пятерок/,5]].find(([p])=>p.test(q))?.[1];
  const selected=wanted?marks.filter(a=>Number(a.result.grade)===wanted):marks;
  const points=works.filter(a=>a.result?.points!=null);
  const countText=/баллов/.test(q)?`Набрано баллов за работы: ${points.reduce((sum,a)=>sum+Number(a.result.points),0)}. Работ с баллами: ${points.length}.`:`Оценок${wanted?` «${wanted}»`:''}: ${selected.length}.`;
  return {text:countText,cards:[{title:'Журнал работ',href:'#homework',label:'Посмотреть результаты'}]};
}

export function scheduleRange(question, now=Date.now()) {
  const q=question.toLowerCase();
  const today=moscowToday(now);
  if (/завтра/.test(q)) {const tomorrow=moscowToday(new Date(now).getTime()+86400000);return {from:tomorrow,to:tomorrow};}
  return /сегодня/.test(q)?{from:today,to:today}:weekRange(today);
}

export function scheduleReply(items, ids) {
  const sessions=items.filter(x=>x.source_type==='session'&&(!ids||ids.has(x.offering_id)));
  return {text:sessions.length?`Занятий за выбранный период: ${sessions.length}.`:'Занятий за выбранный период нет.',cards:sessions.map(x=>({title:x.title,detail:[x.date,x.starts_at?new Date(x.starts_at).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'})+' МСК':'',x.status==='cancelled'?'Отменено':''].filter(Boolean).join(' · '),href:`#calendar/session-${x.source_id}?date=${x.date}`,label:'Открыть занятие'}))};
}
