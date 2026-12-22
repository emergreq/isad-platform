const norm=q=>String(q||'').toLowerCase().replaceAll('ё','е');
const sections=[
 [/заяв[ко].*(?:проект|команд)|(?:проект|команд).*заяв[ко]/,'Заявки в проекты','#projects/applications'],
 [/заяв[ко].*(?:зачет|хакатон)|(?:зачет|хакатон).*заяв[ко]/,'Заявки на зачёт','#hackathons/credit'],
 [/хакатон|дататон/,'Хакатоны','#hackathons'],
 [/достижени/,'Достижения','#hackathons/achievements'],
 [/посещ|пропуск|опоздан/,'Посещаемость','#attendance'],
 [/пересдач|долг|задолж/,'Долги и пересдачи','#debts'],
 [/оценк|балл|двойк|результат.*работ|провер.*работ/,'Результаты работ','#homework'],
 [/дедла[йи]н|срок.*сдач|задани|домаш|курсов|контрольн|экзам|календар/,'Календарь','#calendar'],
 [/расписан|подключ.*(?:занят|пар)|ссылк.*(?:занят|пар)/,'Расписание','#sessions'],
 [/контакт|телеграм|телефон|почта.*препод/,'Контакты','#contacts'],
 [/материал|методич|презентац/,'Материалы','#materials'],
 [/проект|команд|ваканси/,'Проекты','#projects'],
 [/уведомлен/,'Уведомления','#notifications'],
 [/профил|резюме|аватар|навык/,'Мой профиль','#profile'],
 [/управлен|групп|преподавател|пользовател|куратор|старост/,'Управление','#admin'],
];
export function portalDataSection(question,role,routeIntent){
 const q=norm(question);
 const academic=/^(?:объясни|что такое|как работает|чем отлич|зачем нужен|почему|расскажи про|как устроен)/.test(q);
 const personal=/\bisad\b|портал|сайт|вкладк|раздел|кнопк|интерфейс|(?:^|\s)мо[ияею](?:\s|$)|у меня|у нас|на этой неделе|в кабинете|на платформе/.test(q);
 const action=/где|куда|откры|перейти|как (?:добав|созда|загруз|отмет|сдат|запис|измен|редактир|посмотр|найти)|помоги (?:добав|созда|найти|откры)|истори|список|статус|покажи|сколько|когда|кто/.test(q);
 if(academic&&!personal&&(!routeIntent||routeIntent==='materials'))return null;
 if(routeIntent==='materials'&&!personal&&!action)return null;
 const item=sections.find(([pattern])=>pattern.test(q));
 if(item&&(personal||action||['results','attendance','schedule','deadlines','debts','progress','requirements','priority'].includes(routeIntent))){
  if(item[2]==='#admin'&&role!=='coordinator')return {title:'Контакты',href:'#contacts'};
  return {title:item[1],href:item[2]};
 }
 const intentSection={results:['Результаты работ','#homework'],attendance:['Посещаемость','#attendance'],schedule:['Расписание','#sessions'],deadlines:['Календарь','#calendar'],debts:['Долги и пересдачи','#debts'],progress:['Мои предметы','#home'],requirements:['Мои предметы','#home'],priority:['Журнал работ','#homework']}[routeIntent];
 return intentSection?{title:intentSection[0],href:intentSection[1]}:personal&&action?{title:'Главная',href:'#home'}:null;
}
export function portalFallback(question,role,routeIntent){
 const section=portalDataSection(question,role,routeIntent);
 if(!section)return null;
 return {text:'По этому вопросу нужно смотреть данные портала. Открой раздел «'+section.title+'». Уточни предмет, дату или название записи — помогу найти нужную информацию.',cards:[{...section,label:'Открыть раздел'}]};
}
export function projectHistoryQuestion(question){
 const q=norm(question);
 return /заяв[ко]/.test(q)&&/проект|команд/.test(q)&&/мои|истори|статус|результат|список|какие|покажи|отклон|принят|рассмотр/.test(q);
}
export function projectHistoryReply(rows,question){
 const q=norm(question),status=/отклон/.test(q)?'rejected':/принят/.test(q)?'accepted':/на рассмотр/.test(q)?'pending':null;
 const labels={pending:'На рассмотрении',accepted:'Принята',rejected:'Отклонена'};
 const items=rows.filter(r=>!status||r.status===status);
 return {text:rows.length?'Всего заявок: '+rows.length+'. '+Object.entries(labels).map(([k,v])=>v+': '+rows.filter(r=>r.status===k).length).join(' · '):'Заявок в проекты пока нет.',cards:items.map(r=>({title:r.project+' · '+r.role,detail:[r.applicant,labels[r.status]||r.status,r.message].filter(Boolean).join('\n'),href:'#projects/applications?application='+r.id,label:'Открыть заявку'}))};
}
export function hackathonHistoryQuestion(question){
 const q=norm(question);
 return /хакатон|дататон/.test(q)&&!/заяв[ко]|зачет|достижени/.test(q)&&/истори|прошед|прошл|заверш|какие были|были раньше/.test(q);
}
export function hackathonHistoryReply(events,today){
 const rows=events.filter(h=>!h.is_demo&&h.starts_on&&String(h.ends_on||h.starts_on).slice(0,10)<today).sort((a,b)=>String(b.ends_on||b.starts_on).localeCompare(String(a.ends_on||a.starts_on)));
 return {text:rows.length?'Прошедшие хакатоны из портала: '+rows.length+'.':'В портале пока нет прошедших хакатонов с датами.',cards:rows.map(h=>({title:h.title,detail:[h.organizer,[h.starts_on,h.ends_on].filter(Boolean).map(d=>String(d).slice(0,10)).join(' — ')].filter(Boolean).join(' · '),href:h.source_url||'#hackathons',external:!!h.source_url,label:h.source_url?'Открыть мероприятие':'Хакатоны'}))};
}
