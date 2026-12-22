import {moscowToday, weekRange} from './study-week.js';
import {assessmentNames} from './course-requirements.js';

export function studentTool(question) {
  const q=question.toLowerCase().replaceAll('ё','е');
  if (/прогресс|моя цель|достижимость|что осталось.*(?:закры|зачет)|как закрыть предмет|до закрытия|сколько.*(?:работ|заданий).*остал/.test(q)) return 'progress';
  if (/сколько.*(?:оценок|баллов|двоек|троек|четверок|пятерок|балл|оценк)/.test(q)||/(?:какие|мои|покажи|посмотреть).*(?:оценк|балл)/.test(q)&&!/двойк|не сдан|не сдал/.test(q)) return 'marks';
  if (/расписан|(?:какие|когда|что за|ближайш).*пары|(?:какие|когда|ближайш).*заняти/.test(q) && !/задан|дедлайн|срок|к какому/.test(q)) return 'schedule';
  return null;
}

export function progressReply(offerings, works, debts, now=Date.now()) {
  const labels={homework:'Задания и контесты',test:'Контрольные',coursework:'Курсовые',exam:'Экзамены'};
  const cards = offerings.map(o => {
    const items = works.filter(a=>a.offering_id===o.id && a.access!=='history');
    const accepted = items.filter(a=>a.result?.decision==='accepted' && Number(a.result?.grade)!==2);
    const review = items.filter(a=>a.result?.decision==='submitted');
    const remaining = items.filter(a=>!accepted.includes(a));
    const open = debts.filter(d=>d.offering_id===o.id&&!d.closed);
    const overdue=remaining.filter(a=>a.result?.decision!=='submitted'&&Date.parse(a.due_at)<now);
    const actionable=remaining.filter(a=>a.result?.decision!=='submitted').sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
    const next=actionable[0];
    const checkpoints=Object.entries(labels).map(([kind,label])=>{
      const group=items.filter(a=>a.kind===kind);
      return {label,value:group.filter(a=>accepted.includes(a)).length,total:group.length};
    }).filter(c=>c.total>0);
    const points=items.filter(a=>a.result?.points!=null);
    const pointTotal=points.reduce((sum,a)=>sum+Number(a.result.points),0);
    const maximum=points.reduce((sum,a)=>sum+Number(a.max_points||0),0);
    const finished=items.length>0&&remaining.length===0;
    const goal=finished&&!open.length?'Все опубликованные работы приняты':accepted.length>0?'Есть продвижение к цели':'Начни с первой доступной работы';
    const nextStep=next?(overdue.includes(next)?'Закрыть просроченную работу: ':'Выполнить работу: ')+next.title:open.length?'Разобраться с открытыми задолженностями':review.length?'Дождаться проверки работ':'Сверить выполнение условий преподавателя';
    return {
      offeringId:o.id,
      title:o.title||o.course,
      nextStep,
      overdue:overdue.length,
      openDebts:open.length,
      dueAt:next?.due_at||null,
      points:points.length?{value:pointTotal,total:maximum}:null,
      progress:{value:accepted.length,total:items.length},
      goal,checkpoints,
      detail:[
        assessmentNames[o.assessment_type]?'Форма контроля: '+assessmentNames[o.assessment_type]:null,
        `Принято ${accepted.length} из ${items.length} опубликованных работ.`,
        `На проверке: ${review.length}. Просрочено: ${overdue.length}. Открытых долгов: ${open.length}.`,
        points.length?`Баллы за проверенные работы: ${pointTotal} / ${maximum}.`:null,
        o.completion_conditions?'Условия преподавателя: '+o.completion_conditions:'Условия закрытия преподаватель пока не указал.',
        'Следующий шаг: '+nextStep
      ].filter(Boolean).join('\n'),
      href:next?`#homework/assessment-${next.id}`:open.length?'#debts':'#homework',
      label:next?'Открыть работу':open.length?'Посмотреть задолженности':'Посмотреть задания',
    };
  });
  return {text:cards.length?'Твои цели по предметам. Прогресс основан на принятых работах, а окончательное закрытие зависит от условий преподавателя.':'Предметы пока не назначены.',cards};
}

export function subjectClosureReply(offerings, works, debts, now=Date.now()) {
  const summary=progressReply(offerings,works,debts,now);
  const cards=[];
  for (const course of summary.cards) {
    cards.push(course);
    const remaining=works.filter(w=>String(w.offering_id)===String(course.offeringId)&&w.access!=='history'&&!(w.result?.decision==='accepted'&&Number(w.result?.grade)!==2));
    remaining.sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
    for (const work of remaining) {
      const date=work.due_at?new Date(work.due_at).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'}):'не указан';
      const status=work.result?.decision==='submitted'?'Ожидает проверки':Date.parse(work.due_at)<now?'Просрочено — исправить и сдать':'Выполнить и сдать';
      cards.push({title:work.title,detail:status+' · Срок: '+date,href:'#homework/assessment-'+work.id,label:'Открыть работу'});
    }
    for (const debt of debts.filter(d=>String(d.offering_id)===String(course.offeringId)&&!d.closed&&!remaining.some(w=>String(w.id)===String(d.assessment_id)))) {
      cards.push({title:debt.reason,detail:'Открытая задолженность',href:debt.assessment_id?'#homework/assessment-'+debt.assessment_id:'#debts',label:'Посмотреть долг'});
    }
  }
  return {text:cards.length?'План закрытия предмета по данным портала. Начни с просроченных работ, затем выполни остальные к указанным срокам. Проверь условия преподавателя и результаты проверок.':'Предметы пока не назначены.',cards};
}
export function marksReply(question, works) {
  const q=question.toLowerCase().replaceAll('ё','е');
  const marks=works.filter(a=>a.result?.grade!=null);
  const wanted=[[/двоек/,2],[/троек/,3],[/четверок/,4],[/пятерок/,5]].find(([p])=>p.test(q))?.[1];
  const selected=wanted?marks.filter(a=>Number(a.result.grade)===wanted):marks;
  const points=works.filter(a=>a.result?.points!=null);
  const countText=/балл/.test(q)?`Набрано баллов за работы: ${points.reduce((sum,a)=>sum+Number(a.result.points),0)}. Работ с баллами: ${points.length}.`:`Оценок${wanted?` «${wanted}»`:''}: ${selected.length}.`;
  const records=/балл/.test(q)?points:selected;
  const cards=records.map(a=>({title:a.title,detail:[a.course,a.result?.grade!=null?'Оценка: '+a.result.grade:'',a.result?.points!=null?'Баллы: '+a.result.points+' / '+a.max_points:'',a.result?.feedback].filter(Boolean).join(' · '),href:'#homework/assessment-'+a.id,label:'Открыть работу'}));
  return {text:countText,cards:cards.length?cards:[{title:'Журнал работ',href:'#homework',label:'Посмотреть результаты'}]};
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
