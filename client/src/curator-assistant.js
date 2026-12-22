export function curatorQuestion(question){
 const q=String(question||'').toLowerCase().replaceAll('ё','е');
 if(/добав|созда|измен|простав|выстав|постав|назнач|редактир/.test(q))return null;
 if(/посещ|пропуск|опоздан/.test(q))return 'attendance';
 if(/долг|задолж|должник|пересдач/.test(q))return 'debts';
 if(/успеваем|оценк|балл|кто.*сдал|не сдал|результат/.test(q))return 'results';
 if(/старост|мои групп|студент.*групп|список.*студент/.test(q))return 'groups';
 return null;
}
export function curatorReply(question,data,view){
 const q=String(question).toLowerCase().replaceAll('ё','е');
 const named=data.groups.filter(g=>q.includes(g.name.toLowerCase()));
 const requestedGroup=/бивт[-\s]\d[\d-]+/i.test(q);
 if(requestedGroup&&!named.length)return {text:'Эта группа не входит в список закреплённых за тобой групп.',cards:[{title:'Мои группы',href:'#curation',label:'Открыть'}]};
 const byGroup=data.students.filter(s=>!named.length||named.some(g=>g.id===s.group_id));
 const namedStudents=byGroup.filter(s=>s.name.toLowerCase().split(/\s+/).some(n=>n.length>3&&q.includes(n)));
 const students=namedStudents.length?namedStudents:byGroup;
 const scope=rows=>rows.filter(r=>students.some(s=>s.student_id===r.student_id&&s.group_id===r.group_id));
 const allRows=scope(data[view]||[]);
 const aliases=[[/баз[ыаеу]?\s*данн|(?:^|[^а-я])бд(?:[^а-я]|$)/i,/базы данных/i],[/алгос|алгоритм/i,/алгоритм/i],[/python|питон|пайтон/i,/python|питон/i],[/матан|математик/i,/математ|анализ/i]];
 const namedSubject=aliases.find(([pattern])=>pattern.test(q))?.[1];
 const rows=namedSubject?allRows.filter(r=>namedSubject.test(r.course)):allRows;
 const counts=view==='attendance'?rows.filter(r=>['absent','excused'].includes(r.status)).length:view==='results'?rows.filter(r=>r.decision==='accepted').length:rows.length;
 const labels={attendance:'Посещаемость',results:'Успеваемость',debts:'Задолженности',groups:'Мои группы'};
 const cards=students.filter(s=>view!=='debts'||rows.some(r=>r.student_id===s.student_id&&r.group_id===s.group_id)).map(s=>{const own=rows.filter(r=>r.student_id===s.student_id&&r.group_id===s.group_id);const value=view==='attendance'?'Всего пропусков: '+own.filter(r=>['absent','excused'].includes(r.status)).length+'\n'+[...new Set(own.map(r=>r.course))].sort().map(course=>course+': '+own.filter(r=>r.course===course&&['absent','excused'].includes(r.status)).length).join('\n'):view==='results'?own.filter(r=>r.decision==='accepted').length+' из '+own.length+' работ принято':view==='debts'?'Открытых долгов: '+own.length:s.group_name;return {title:s.name,detail:s.group_name+' · '+value,href:'#curation/'+view+'?student='+s.student_id+'&group='+s.group_id,label:'Открыть сводку'}});
 return {text:view==='groups'?'Студентов в закреплённых группах: '+students.length:view==='attendance'?'Пропусков по журналу: '+counts+'. Отметок: '+rows.length+'.':view==='results'?'Принято работ: '+counts+' из '+rows.length+'.': 'Открытых задолженностей: '+counts+'.',cards:cards.length?cards:[{title:labels[view],href:'#curation/'+view,label:'Открыть мои группы'}]};
}
