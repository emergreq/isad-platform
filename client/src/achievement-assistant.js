const norm=value=>String(value||'').toLowerCase().replaceAll('ё','е');
const courseTerms=[
  [/баз.*данн|postgres|sql/,['sql','postgresql','sqlite','mongodb','база данных','базы данных','базу данных','схем','реляцион','запрос','таблиц','orm']],
  [/алгоритм|структур.*данн/,['алгоритм','граф','хеш','сортиров','динамическ','структур данных','оптимизац','сложност','поиск пути']],
  [/python|питон|программирован/,['python','питон','pandas','numpy','fastapi','django','скрипт','программир','автоматизац','бот']],
  [/математ|матан|анализ/,['математ','уравнени','производн','интеграл','дифференциал','ряд','оптимизац','статистик','вероятност']],
  [/веб|web/,['веб','web','react','frontend','backend','html','css','javascript','сайт','интерфейс']],
];
const resultNames={winner:'Победа',prize:'Призовое место',participation:'Участие'};
const scopeNames={assignment:'Задание',coursework:'Курсовая работа',whole_course:'Весь предмет'};
export function writingQuestion(q){return /о себе|состав.*(?:биограф|профил|резюме)|описан.*(?:себя|профил)|(?:заполн|улучш|напис|оформ).*профил/.test(norm(q));}
export function hackathonQuestion(q){return /хакатон|достижени|кейс|заявк.*(?:зач[её]т|закрыт)|зач[её]т.*заявк/.test(norm(q));}
export function profileDraft(profile,interests,question=''){
  const skills=(profile.skills||[]).map(s=>s.name);
  const areas=(interests.topic_options||[]).filter(s=>interests.topics.includes(s.key)).map(s=>s.label);
  const roles=(interests.role_options||[]).filter(s=>interests.roles.includes(s.key)).map(s=>s.label);
  const achievements=(profile.achievements||[]).filter(a=>['winner','prize'].includes(a.result)).slice(0,3);
  const supplied=question.match(/[:\n]([\s\S]+)/)?.[1]?.trim();
  const sentences=[supplied||profile.bio?.trim(),skills.length?`Мои навыки: ${skills.join(', ')}.`:'',areas.length?`Интересуюсь направлениями: ${areas.join(', ')}.`:'',roles.length?`Открыт(а) к роли: ${roles.join(', ')}.`:'',...achievements.map(a=>`Достижение: ${a.title} (${resultNames[a.result].toLowerCase()}).`)].filter(Boolean);
  return {text:sentences.length?'Черновик для раздела «О себе»:\n\n'+sentences.join('\n')+'\n\nДобавь 1–2 конкретных примера своего вклада и проверь текст перед сохранением.':'Расскажи о навыках, интересах, проектах и достижениях. Например: «Учусь на ИСАД, интересуюсь [направление], владею [технологии], участвовал(а) в [проект], хочу развиваться в [роль]».',cards:[{title:'О себе и навыки',href:'#profile',label:'Заполнить профиль'}]};
}

export function matchAchievement(achievement,offering){
  const content=norm([achievement.title,achievement.contribution].join(' '));
  const title=offering.title||offering.course||'';
  const terms=courseTerms.filter(([pattern])=>pattern.test(norm(title))).flatMap(([,words])=>words);
  const hits=[...new Set(terms.filter(word=>content.includes(word)))];
  const condition=offering.completion_conditions||'';
  const keywords=[...new Set((norm(condition).match(/[\p{L}\p{N}]+/gu)||[]).filter(s=>s.length>=4&&!/^(нужно|необходимо|предмет|работа|сдать|закрыть|должен|работы|выполнить)$/.test(s)))];
  const conditionHits=keywords.filter(word=>content.includes(word));
  return {hits,condition,conditionHits,evidence:!!achievement.github_url||!!achievement.certificate_file_id};
}

export function achievementReply(profile,offerings,question){
  const achievements=profile.achievements||[];
  const q=norm(question);
  const named=achievements.filter(a=>norm(a.title).length>3&&q.includes(norm(a.title)));
  const supplied=question.match(/[:\n]([\s\S]+)/)?.[1]?.trim();
  const described=!!supplied||/сделал|разработал|написал|создал|использовал|работал|реализовал|решал|победил|выиграл|занял/.test(q);
  const chosen=named.length?named:described?[{title:'Описанный кейс',contribution:supplied||question}]:achievements.length?achievements:[];
  const cards=[];
  for(const a of chosen)for(const o of offerings){
    const match=matchAchievement(a,o);
    if(match.hits.length||match.conditionHits.length)cards.push({title:`${a.title} · ${o.title||o.course}`,detail:[match.hits.length?`Совпадения с темой: ${match.hits.join(', ')}`:'',match.condition?`Условия предмета: ${match.condition}`:'Условия закрытия не указаны.',match.conditionHits.length?`В описании есть термины из условий: ${match.conditionHits.join(', ')}`:'',match.evidence?'В достижении приложены доказательства.':'Добавь ссылку на проект или сертификат.','Возможность зачёта и его объём определяет преподаватель.'].filter(Boolean).join('\n'),href:'#hackathons/credit',label:'Оформить заявку',score:match.hits.length+match.conditionHits.length});
  }
  cards.sort((a,b)=>b.score-a.score);
  const draft=chosen.length?chosen.slice(0,3).map(a=>`${a.title} — ${resultNames[a.result]||'укажи результат'}\nМой вклад: ${a.contribution||'уточни, что именно сделано'}`).join('\n\n'):'Название хакатона: [название]\nРезультат: [победа / призовое место / участие]\nКейс: [какую задачу решали]\nМой вклад: [что сделано лично]\nТехнологии и результат: [конкретика]\nДоказательства: [GitHub, сертификат]';
  return {text:`${cards.length?'Есть возможные совпадения с предметами.':'Чтобы определить предмет, опиши технологии и личный вклад в кейс.'}\n\n${draft}\n\nУкажи, какие требования предмета подтверждает твоя работа.`,cards:cards.length?cards.slice(0,6):[{title:'Хакатоны и зачёты',href:'#hackathons',label:'Добавить достижение'}]};
}

export function creditReviewReply(requests,offerings){
  const active=requests.filter(r=>r.status==='pending');
  const cards=active.map(r=>{
    const o=offerings.find(o=>o.id===r.offering_id)||{title:r.course};
    const a=r.snapshot||{};
    const match=matchAchievement(a,o);
    const relevant=match.hits.length||match.conditionHits.length;
    const advice=relevant&&match.evidence?'Подходит для дальнейшего рассмотрения: тема совпадает, приложены доказательства. Сверьте личный вклад с условиями предмета.':relevant?'Пока нужно уточнение: запросите доказательства результата.':'Пока не видно связи с предметом. Запросите уточнение личного вклада и технологий.';
    return {title:`${r.student} · ${r.hackathon}`,detail:[`${r.course} · Запрошено: ${scopeNames[r.requested_scope]||r.requested_scope}`,`Результат: ${resultNames[a.result]||'Не указан'}`,match.hits.length?'Совпадения: '+match.hits.join(', '):'Тематические совпадения не найдены.',match.condition?`Условия: ${match.condition}`:'Условия закрытия не указаны.',match.conditionHits.length?`Термины из условий: ${match.conditionHits.join(', ')}`:'',advice].filter(Boolean).join('\n'),href:`#hackathons/credit-${r.id}`,label:'Рассмотреть заявку'};
  });
  return {text:cards.length?`Заявок на рассмотрении: ${cards.length}. Ниже предварительная оценка содержания и доказательств. Решение о зачёте принимает преподаватель.`:'Нет новых заявок на зачёт.',cards};
}

const creditStatuses={pending:'На рассмотрении',approved:'Одобрено',rejected:'Отклонено',needs_info:'Нужно уточнение'};
export function creditHistoryQuestion(question,context={}){
 const q=norm(question);
 const requests=/заяв[ко]/.test(q)&&/зачет|хакатон|достижени/.test(q);
 const history=/истори|статус|решени|результат|одобрен|отклон|принят|рассмотрен|уточнен|прошл|все|мои|кто.*подал|какие.*подал|список/.test(q);
 const review=/какие.*подход|помо.*рассмотр|оценить.*заявк|рекоменд.*заявк|как.*рассмотр/.test(q);
 return (requests||context.intent==='credit-history'&&/заяв[ко]/.test(q))&&history&&!review||context.intent==='credit-history'&&/^(?:а\s+)?(?:одобрен|отклон|на рассмотр|нужн.*уточн|все|прошл)/.test(q);
}
export function creditHistoryReply(requests,offerings,question,courseId=null){
 const q=norm(question);
 const filter=/отклон/.test(q)?'rejected':/одобрен|одобри|принят/.test(q)?'approved':/уточнен|уточнит/.test(q)?'needs_info':/на рассмотр|ожида/.test(q)?'pending':null;
 const scoped=requests.filter(r=>!courseId||offerings.some(o=>String(o.course_id)===String(courseId)&&String(o.id)===String(r.offering_id)));
 const rows=filter?scoped.filter(r=>r.status===filter):scoped;
 const counts=Object.keys(creditStatuses).map(status=>creditStatuses[status]+': '+scoped.filter(r=>r.status===status).length);
 const cards=rows.map(r=>({title:(r.snapshot?.title||r.hackathon||'Хакатон')+' · '+r.course,detail:[
  r.student,creditStatuses[r.status]||r.status,
  r.requested_scope?'Запрошено: '+(scopeNames[r.requested_scope]||r.requested_scope):'',
  r.decision_scope?'Решение: '+(scopeNames[r.decision_scope]||r.decision_scope):'',
  r.created_at?'Подано '+new Date(r.created_at).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'}):'',
  r.comment?'Комментарий преподавателя: '+r.comment:''
 ].filter(Boolean).join('\n'),href:'#hackathons/credit-'+r.id,label:'Открыть заявку'}));
 return {text:scoped.length?('Всего заявок: '+scoped.length+'. '+counts.join(' · ')+(filter?'\nПо выбранному статусу: '+rows.length:'') ): 'Заявок на зачёт пока нет.',cards:cards.length?cards:[{title:'Заявки на зачёт',href:'#hackathons/credit',label:'Открыть историю'}]};
}