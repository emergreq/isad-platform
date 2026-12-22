const normalize = value => String(value||'').toLowerCase().replaceAll('ё','е').replace(/[–—]/g,'-');
export const coordinatorActions = {
 transferStudent:['Перевести студента','Выбери студента, новую группу и дату перевода. История результатов сохранится.'],
 endMembership:['Исключить из группы','Выбери членство и последний день в группе. История студента сохранится.'],
 enrollStudent:['Зачислить в группу','Выбери студента, группу и дату начала обучения.'],
 newTeacher:['Добавить преподавателя','Укажи ФИО, почту и начальный пароль в форме. Затем назначь предмет.'],
 assignTeacher:['Назначить предмет','Выбери преподавателя и преподавание. Назначение заменяет текущего преподавателя выбранных групп.'],
 newUser:['Добавить пользователя','Укажи ФИО, почту, начальный пароль и роль.'],
 newStudent:['Добавить студента','Создай учётную запись студента, затем зачисли его в группу.'],
 newGroup:['Создать группу','Укажи название учебной группы.'],
 newCourse:['Создать дисциплину','Укажи название дисциплины.'],
 newOffering:['Добавить преподавание','Выбери дисциплину, преподавателя, группу и семестр.'],
 newCurator:['Добавить куратора','Создай учётную запись, затем назначь куратора группы.'],
 assignCurator:['Назначить куратора','Выбери группу и куратора.'],
 assignHeadman:['Назначить старосту','Выбери студента группы и период полномочий.'],
 cancelHeadman:['Отменить назначение старосты','Выбери будущее назначение для отмены.'],
 addTeachingGroup:['Добавить группу преподавателю','Выбери преподавание, затем новую группу для отдельных занятий.'],
 jointTeachingGroups:['Объединить группы','Выбери преподавание и группы с общими занятиями, заданиями и материалами.'],
};
const rules=[
 [/старост/,/отмен|убра|снят|снять/,'cancelHeadman'],
 [/старост/,/назнач|выбр|смен|замен|постав/,'assignHeadman'],
 [/куратор/,/назнач|привяз|закреп|смен|замен/,'assignCurator'],
 [/куратор/,/добав|добв|созда|зарегистр/,'newCurator'],
 [/групп/,/объедин|обьедин|совмест|сделать общ/,'jointTeachingGroups'],
 [/групп/,/перевест|перевод|перевед|перенест|перенос|перемест|поменя|сменить/,'transferStudent'],
 [/групп|членств/,/удал|убра|исключ|заверш|отчисл|вывести/,'endMembership',/студент|ученик|человек|членств|из групп|участник|пользовател|период/],
 [/преподавани/,/добав|добв|созда|новое|назнач/,'newOffering'],
 [/групп/,/добав|добв|назнач/,'addTeachingGroup',/препод|учител/],
 [/препод|учител/,/назнач|привяз|закреп|замен|поменя/,'assignTeacher'],
 [/препод|учител/,/добав|добв|созда|зарегистр|наня/,'newTeacher'],
 [/групп/,/зачисл|включ|добав|добв/,'enrollStudent',/студент|ученик|человек|участник|пользовател/],
 [/групп/,/созда|нов[уюая]|добав|добв/,'newGroup'],
 [/дисциплин|предмет/,/созда|нов[уюый]|добав|добв/,'newCourse'],
 [/студент|ученик/,/созда|добав|добв|зарегистр/,'newStudent'],
 [/пользовател|учетн|аккаунт/,/созда|добав|добв|зарегистр/,'newUser'],
];
export function coordinatorReply(question,role){
 const q=normalize(question);
 // Academic workflows go to the usual teacher/student tools even for coordinators.
 if(/дз|домаш|задани|курсов|анонс|посещ|балл|оценк|пересдач|задолж|долг|хакатон|заявк|контакт|материал|расписан|заняти|экзам|контрольн/.test(q))return null;
 const match=rules.find(([target,verb,,extra])=>target.test(q)&&verb.test(q)&&(!extra||extra.test(q)));
 if(match){
  const operation=match[2],[label,text]=coordinatorActions[operation];
  if(role!=='coordinator'){
   if(!['transferStudent','endMembership','enrollStudent'].includes(operation))return null;
   return {text:'Эту операцию выполняет координатор в разделе «Управление» → «Группы». Обратись к координатору и укажи ФИО студента, группу и дату. '+(operation==='transferStudent'?'При переводе также укажи новую группу.':''),cards:[{title:'Контакты координатора',href:'#contacts',label:'Открыть контакты'}]};
  }
  return {text,action:{type:'coordinator',operation,label,question}};
 }
 if(role!=='coordinator')return null;
 if(/управлен|что.*мож.*координатор|помощ.*координатор/.test(q))return {text:'Могу помочь с составом групп, учётными записями, преподавателями, дисциплинами и назначениями кураторов и старост.',cards:[{title:'Управление',href:'#admin',label:'Открыть раздел'}]};
 if(/список|покаж|посмотр|найти|где|откры|сколько|кто/.test(q)){
  const lists=[[/групп|студент|членств/,'Состав групп','groups'],[/препод|учител/,'Преподаватели','teachers'],[/куратор|старост/,'Кураторы и старосты','curators'],[/пользовател/,'Пользователи','users'],[/дисциплин|предмет|преподавани/,'Дисциплины','courses']];
  const entry=lists.find(([pattern])=>pattern.test(q));
  if(entry)return {text:'Открой нужный раздел управления.',cards:[{title:entry[1],href:'#admin/'+entry[2],label:'Перейти'}]};
 }
 return null;
}
export const activeMemberships=(directory,today)=>(directory.memberships||[]).filter(m=>m.starts_on.slice(0,10)<=today&&(!m.ends_on||m.ends_on.slice(0,10)>=today)&&(directory.users||[]).some(u=>u.id===m.user_id&&['student','headman'].includes(u.role)));
export const memberKey=m=>[m.user_id,m.group_id,m.starts_on.slice(0,10)].join(':');
export function uniqueMention(question,items,label){
 const q=normalize(question);
 const matched=items.filter(item=>{
  const value=normalize(label(item));
  return value.length>2&&q.includes(value);
 });
 return matched.length===1?matched[0]:null;
}
