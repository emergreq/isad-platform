const normalize=value=>String(value||'').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/g,' ').trim();
const date=value=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
function near(a,b){if(a===b)return true;if(Math.abs(a.length-b.length)>1)return false;let i=0,j=0,errors=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++errors>1)return false;if(a.length>=b.length)i++;if(b.length>=a.length)j++;}return errors+(a.length-i)+(b.length-j)<=1;}
const has=(tokens,stems)=>tokens.some(t=>stems.some(s=>t.startsWith(s)||(s.length>=5&&t.length>=5&&near(t,s))));
export function answerTeachingQuestion(question,data,now=Date.now()){
 const q=normalize(question),tokens=q.split(' '),works=data.works||[];
 let kind=has(tokens,['контрольн','контрош'])||tokens.includes('кр')?'test':has(tokens,['курсов'])?'coursework':has(tokens,['экзам'])?'exam':has(tokens,['домаш','задан'])||tokens.includes('дз')?'homework':'';
 const debt=has(tokens,['долг','должник','приглас','запис','задолж']);
 const dates=has(tokens,['дедлайн','дедлаин','срок','когда','дат','числ','напомн','ближайш','предстоит','скоро']);
 const review=has(tokens,['провер','приоритет','очеред','срочн','сначала','перв','заняться'])||q.includes('что делать');
 const lesson=has(tokens,['занят','пар','урок','лекц','семинар'])&&has(tokens,['какому','какой','какая','делать','подготов','задан','домаш','сдать','сдават']);
 const results=has(tokens,['сдал','сдавал','сдали','сдач','сдан','сдающ','отправ','принят','результат','оценк','балл','выполн','сдавш','сдать'])||tokens.includes('кто');
 const mode=debt?'debts':lesson?'lessons':dates?'dates':review?'priority':results?'works':null;
 if(!mode)return {mode:null,text:'Могу подсказать сроки работ, очередь проверки, результаты студентов и открытые долги. Например: «Когда сдавать курсовую?» или «Кто ещё не сдал контрольную?».'};
 const status=mode==='works'?(/(?:^| )не (?:\w+ )?(?:сдал|сдали|сдан|сдавал|выполн|принят)/u.test(q)||q.includes('не сдав')?'open':has(tokens,['отправ'])?'submitted':has(tokens,['сдал','сдали','сдавш','принят','сдан','выполн'])?'accepted':''):'';
 if(mode==='lessons'&&!kind)kind='homework';
 let scoped=kind?works.filter(a=>a.kind===kind):works;
 const subjectRules=[[/\bpython\b|питон|пайтон/u,/python|питон/i],[/(?:^| )бд(?: |$)|баз[а-я]* данн/u,/баз.*данн/i],[/матан|математическ[а-я]* анализ/u,/анализ/i],[/алгос|алгоритм/u,/алгоритм/i]];
 for(const [pattern,course] of subjectRules)if(pattern.test(q))scoped=scoped.filter(a=>course.test(a.course));
 let selected=mode==='priority'?scoped.filter(a=>a.review>0):mode==='dates'?scoped.filter(a=>new Date(a.due_at).getTime()>=now):scoped;
 selected=[...selected].sort((a,b)=>new Date(a.due_at)-new Date(b.due_at)||a.id-b.id);
 const workIds=selected.map(a=>a.id);
 const lessonInfo=a=>a.session_title?` К занятию «${a.session_title}»${a.session_starts_at?' ('+date(a.session_starts_at)+' МСК)':''}.`:' Привязка к занятию не указана.';
 if(mode==='lessons')return {mode:'works',kind,status:'',workIds,text:selected.length?selected.map(a=>`«${a.title}» — сдать до ${date(a.due_at)} МСК.${lessonInfo(a)}`).join(' '):'Заданий к занятиям по этому предмету пока нет.'};
 if(mode==='dates')return {mode,kind,status,workIds,text:selected.length?`Ближайший срок — ${date(selected[0].due_at)} МСК: «${selected[0].title}» (${selected[0].course}).${lessonInfo(selected[0])}${selected.length>1?` Далее ещё ${selected.length-1} работ — даты ниже.`:''}`:'В выбранных предметах ближайшие сроки не назначены. Прошедшие даты не считаю предстоящими.'};
 if(mode==='priority')return {mode,kind,status,workIds,text:selected.length?`Сначала проверьте «${selected[0].title}»: ${selected[0].review} работ на проверке, срок — ${date(selected[0].due_at)} МСК. Затем — остальные работы по сроку ниже.`:'Сейчас нет отправленных работ, ожидающих проверки.'};
 if(mode==='debts'){
  const ids=new Set(scoped.map(a=>a.id));let debts=(data.debts||[]).filter(d=>!kind||ids.has(d.assessment_id));
  for(const [pattern,course] of subjectRules)if(pattern.test(q))debts=debts.filter(d=>course.test(d.course));
  return {mode,kind,status,debts,workIds,text:debts.length?`Можно пригласить ${new Set(debts.map(d=>d.student_id)).size} студентов: открытых долгов — ${debts.length}. Список ниже. Запись на день сдачи долгов студенты подтверждают сами.`:'Открытых долгов по запросу нет. Неотправленные работы без назначенного долга в этот список не включаю.'};
 }
 const match=s=>status==='open'?s.decision!=='accepted':status?s.decision===status:true;
 const matches=selected.flatMap(a=>a.students.filter(match));
 const label=status==='accepted'?'Принятых работ':status==='open'?'Работ без положительного результата':status==='submitted'?'Отправленных работ на проверке':'Записей о результатах';
 return {mode,kind,status,workIds,text:selected.length?`${label}: ${matches.length}. ${status==='accepted'?'Считаю сданными только работы, принятые преподавателем.':status==='open'?'Отдельно показываю неотправленные, ожидающие проверки, отклонённые и возвращённые на доработку.':'Статус каждого студента указан ниже.'}`:'По этому запросу работы пока не добавлены.'};
}
