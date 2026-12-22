export const assessmentNames={exam:'Экзамен',credit:'Зачёт',graded_credit:'Зачёт с оценкой'};

export function requirementsQuestion(question) {
  const q=String(question||'').toLowerCase().replaceAll('ё','е');
  if (/прогресс|что осталось|сколько.*остал|хакатон|достижени|как закрыть (?:долг|задолж)|как закрыться.*(?:хакатон|кейс)/.test(q)) return false;
  return /план\s+закрытия|(?:как|чтобы|что нужно|что надо|что необходимо|что сдать).*закры(?:ться|тия|вается|ваются)|(?:как|чтобы|что нужно|что надо|что необходимо).*закрыть.*(?:предмет|курс|(?:^|[^а-я])бд(?:[^а-я]|$)|матан|алгоритм|баз[уы] данн|питон|python)|услови(?:я|й|е).*закры|что (?:нужно|надо|необходимо).*сдать.*(?:предмет|по |для зачета)|(?:какие|каковы).*условия.*(?:предмет|по )|требовани(?:я|й|е).*(?:закры|зачет|допуск)|(?:форма|вид).*контрол|(?:экзамен|зачет).*(?:или|либо).*(?:экзамен|зачет)|(?:как|что нужно|что надо).*получить.*зачет/.test(q);
}

export function requirementsReply(offerings, courseId) {
  const scoped=offerings.filter(o=>!courseId||String(o.course_id)===String(courseId));
  if (!scoped.length) return {text:'Для выбранного предмета нет доступных данных об условиях закрытия.',cards:[]};
  const cards=scoped.map(o=>{
    const group=(o.group_names?.length?o.group_names:[o.group_name]).filter(Boolean).join(' + ');
    return {
      title:[o.title||o.course,group,o.semester].filter(Boolean).join(' · '),
      detail:[
        'Форма контроля: '+(assessmentNames[o.assessment_type]||'пока не указана'),
        o.completion_conditions?.trim()?'Условия закрытия:\n'+o.completion_conditions:'Преподаватель пока не указал условия закрытия.',
      ].join('\n'),
      href:'#home/course-'+o.id,label:'Карточка предмета',
    };
  });
  return {text:'Условия закрытия по данным портала.',cards};
}
