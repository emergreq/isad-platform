export function projectQuestion(question){
  const q=question.toLowerCase().replaceAll('ё','е');
  return !/хакатон|достижени|о себе|резюме|проектирован/.test(q)&&/проект|команд|ваканси|позици/.test(q)&&(/найти|найд|подбер|подбор|подход|искать|ищу|помог|порекоменд|рекоменд|посовет|предлож|какие|какой|куда|есть ли|хочу|вступ|присоедин|свободн|податься/.test(q)||/^(?:проекты|вакансии|команды)$/.test(q.trim()));
}

export function projectReply(result){
  const cards=result.positions.map(p=>({
    title:`${p.title} · ${p.position}`,
    detail:[`Свободных мест: ${p.free_places}`,p.skills?`Требуются: ${p.skills}`:'',p.reasons.length?`Совпадения: ${p.reasons.join(' · ')}`:'',p.description].filter(Boolean).join('\n'),
    href:`#projects/project-${p.id}`,label:'Открыть проект',
  }));
  if(cards.length)return {text:result.hasQuery?'Нашёл открытые позиции по твоему запросу.':result.hasPreferences?'Подобрал открытые позиции с учётом твоих навыков и интересов.':'Вот открытые позиции. Уточни интересующую роль или технологию.',cards};
  return {text:result.hasQuery?'Сейчас нет свободных позиций по этому запросу. Попробуй другую роль или технологию.':result.hasPreferences?'Сейчас нет свободных позиций, совпадающих с твоими навыками или интересами.':'Сейчас нет доступных позиций в проектах.',cards:[{title:'Проекты',href:'#projects',label:'Посмотреть каталог'}]};
}

export function attendanceQuestion(question){
  return /посещаем|пропуск|пропуст|отсутств|опоздан|опоздал|присутств/.test(question.toLowerCase().replaceAll('ё','е'));
}

const dateLabel=value=>new Date(value).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric'});
export function attendanceReply(rows,offerings,courseId){
  const courses=new Map();
  const wanted=String(courseId||'');
  const accept=id=>!wanted||String(id)===wanted;
  for(const o of offerings)if(accept(o.course_id))courses.set(String(o.course_id),{title:o.title||o.course,rows:[]});
  for(const row of rows){
    if(!accept(row.course_id)||row.cancelled)continue;
    const key=String(row.course_id);
    if(!courses.has(key))courses.set(key,{title:row.course,rows:[]});
    courses.get(key).rows.push(row);
  }
  const totals={present:0,absent:0,late:0,excused:0};
  const cards=[...courses.entries()].map(([id,course])=>{
    const counts={present:0,absent:0,late:0,excused:0};
    for(const row of course.rows)if(Object.hasOwn(counts,row.status)){counts[row.status]++;totals[row.status]++;}
    const missed=course.rows.filter(r=>r.status==='absent'||r.status==='excused');
    const detail=course.rows.length?[
      `Пропуски: ${missed.length} (без уважительной причины: ${counts.absent}, по уважительной: ${counts.excused})`,
      `Присутствие: ${counts.present}; опоздания: ${counts.late}.`,
      missed.length?'Даты пропусков: '+missed.slice(0,6).map(r=>dateLabel(r.starts_at)).join(', ')+(missed.length>6?'…':''):'',
    ].filter(Boolean).join('\n'):'Отметок пока нет.';
    return {title:course.title,detail,href:`#attendance?course=${id}`,label:'Открыть посещаемость'};
  });
  const marked=Object.values(totals).reduce((a,b)=>a+b,0);
  return {text:marked?`По журналу: пропущено ${totals.absent+totals.excused} занятий (без уважительной причины: ${totals.absent}, по уважительной: ${totals.excused}). Опозданий: ${totals.late}.`:'По выбранным предметам отметок пока нет.',cards};
}

export function teacherAttendanceReply(rows,offerings,courseId){
  const courses=offerings.filter(o=>!courseId||String(o.course_id)===String(courseId));
  const cards=courses.map(o=>{
    const records=rows.filter(r=>r.offering_id===o.id);
    const absent=records.reduce((sum,r)=>sum+Number(r.absent),0);
    const excused=records.reduce((sum,r)=>sum+Number(r.excused),0);
    const late=records.reduce((sum,r)=>sum+Number(r.late),0);
    const missing=records.filter(r=>Number(r.absent)+Number(r.excused)>0).sort((a,b)=>(Number(b.absent)+Number(b.excused))-(Number(a.absent)+Number(a.excused)));
    return {title:o.title||o.course,detail:records.length?[`Пропусков всего: ${absent+excused} (без уважительной: ${absent}, по уважительной: ${excused}). Опозданий: ${late}.`,...missing.slice(0,10).map(r=>`${r.name}: ${Number(r.absent)+Number(r.excused)} проп.`)].join('\n'):'Отметок пока нет.',href:'#attendance',label:'Открыть журнал'};
  });
  return {text:cards.length?'Посещаемость по твоим предметам на основе отметок в журнале.':'Нет доступных преподаваний.',cards};
}
