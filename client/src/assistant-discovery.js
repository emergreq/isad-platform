import {moscowToday} from './study-week.js';
const normalize=s=>String(s||'').toLowerCase().replaceAll('ё','е');
export function hackathonDiscoveryQuestion(q,context={}){
 const s=normalize(q);
 return /хакатон|дататон|хак\b/.test(s)&&(/ближайш|предстоящ|будущ|участв|поучаств|зарегистр|найти|найд|какие|когда|список/.test(s))&&!/зач[её]т|оформ|достижени|выиграл|победил/.test(s)
 ||context.intent==='hackathon-discovery'&&/ближайш|предстоящ|участв|какие есть/.test(s);
}
export function hackathonDiscoveryReply(events,now=new Date()){
 const date=moscowToday(now);
 const active=events.filter(h=>!h.is_demo&&h.starts_on&&String(h.ends_on||h.starts_on).slice(0,10)>=date).sort((a,b)=>String(a.starts_on).localeCompare(String(b.starts_on)));
 return {text:active.length?'Ближайшие хакатоны из портала. Условия участия и регистрацию проверь по ссылке мероприятия.':'В портале сейчас нет предстоящих хакатонов с опубликованными датами. Новые мероприятия появятся в разделе «Хакатоны».',cards:active.map(h=>({title:h.title,detail:[h.organizer,[h.starts_on,h.ends_on].filter(Boolean).map(d=>String(d).slice(0,10)).join(' — ')].filter(Boolean).join(' · '),href:h.source_url||'#hackathons',external:!!h.source_url,label:h.source_url?'Открыть мероприятие':'Хакатоны'}))};
}
export const contactQuestion=q=>/контакт|телеграм|telegram|почт|email|телефон|как связат|как написать.*препод|номер.*препод/.test(normalize(q))&&/препод|учител|куратор|координатор|менеджер|найд|покаж|связат|контакт|адрес/.test(normalize(q));
function sameName(a,b){const tokens=s=>normalize(s).split(/[^а-яa-z]+/).filter(Boolean);const x=tokens(a),y=tokens(b);return x.length>0&&y.length>0&&x.some(part=>part.length>2&&y.includes(part))&&x.every(part=>y.some(other=>other===part||(part.length===1||other.length===1)&&other[0]===part[0]));}
export function contactReply(contacts,offerings,courseId,question){
 const courses=offerings.filter(o=>!courseId||String(o.course_id)===String(courseId));
 const selected=courses.filter(o=>o.teacher_id);
 const named=contacts.filter(c=>normalize(c.name).split(/[^а-яa-z]+/).some(part=>part.length>=5&&normalize(question).includes(part)));
 const matches=courseId?contacts.filter(c=>selected.some(o=>c.user_id!=null&&String(c.user_id)===String(o.teacher_id)||sameName(c.name,o.teacher_name))):named.length?named:contacts.filter(c=>selected.some(o=>c.user_id!=null&&String(c.user_id)===String(o.teacher_id)||sameName(c.name,o.teacher_name)));
 const cards=matches.map(c=>({title:c.name,detail:[c.position,c.telegram?'Telegram: @'+c.telegram.replace(/^@/, ''):'',c.email,c.phone].filter(Boolean).join('\n'),href:c.telegram?'https://t.me/'+c.telegram.replace(/^@/, ''):'#contacts',external:!!c.telegram,label:c.telegram?'Написать в Telegram':'Открыть контакты'}));
 if(!cards.length&&courseId){
  const teachers=[...new Set(selected.map(o=>o.teacher_name).filter(Boolean))];
  return {text:teachers.length?'Преподаватель: '+teachers.join(', ')+'. Контакт в справочнике пока не найден.':'Контакты преподавателя пока не указаны.',cards:[{title:'Контакты',href:'#contacts',label:'Справочник'}]};
 }
 return {text:cards.length?'Нашёл контакты в справочнике портала.':'Уточни предмет или имя преподавателя.',cards};
}
