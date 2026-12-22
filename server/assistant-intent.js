import {requirementsQuestion} from '../client/src/course-requirements.js';
const normalize=value=>String(value||'').toLocaleLowerCase('ru').replace(/ё/g,'е');
export const intents=['deadlines','debts','results','priority','materials','other','schedule','progress','attendance','requirements'];
export function ruleRoute(question,subjects,selected=null,context={}){
 const q=normalize(question),allowed=new Set(subjects.map(s=>Number(s.id)));
 const patterns=[[/баз.*данн|(?:^|[^а-яa-z0-9])бд(?:[^а-яa-z0-9]|$)/,/баз.*данн/i],[/алгос|алгоритм[ыа]? и структур|(?:по|предмету|предмет)\s+алгоритмам|^алгоритмы[?!. ]*$/,/алгоритм/i],[/питон|пайтон|python/,/python|питон/i],[/матан|математик|математическ.*анализ/,/математ|анализ/i]];
 let explicit=null;for(const [request,title] of patterns)if(request.test(q)){explicit=subjects.find(s=>title.test(s.title))?.id??null;break;}
 if(explicit===null)explicit=subjects.find(s=>normalize(s.title).length>3&&q.includes(normalize(s.title)))?.id??null;
 let course_id=explicit??(selected&&allowed.has(Number(selected))?Number(selected):null);
 if(!course_id&&/по нему|по этому предмету|по нему же/.test(q)&&allowed.has(Number(context.course_id)))course_id=Number(context.course_id);
 const technicalQuestion=course_id&&/(?:builder|strategy|adapter|singleton|factory|observer|service locator|composition root|dependency injection|prometheus|promql|pytest|classmethod|staticmethod|z-функц|префикс-функц|декартов|ахо.?корасик|суффиксн.*ссылк)/i.test(q)&&!/дедла[йи]н|срок сдач|когда.*(?:экзамен|контрольн|занят)|мои.*(?:долг|оценк)/.test(q);
 const theory=/^(?:объясни|что такое|как работает|чем отлич|зачем нужен|как устроен)/.test(q)&&!/мои|у меня|на сайте|портал|в кабинете|моей группы|по предмету/.test(q);
 let intent=requirementsQuestion(q)?'requirements':technicalQuestion||theory?'materials':/посещаем|пропуск|пропуст|отсутств|опоздан|опоздал|присутств/.test(q)?'attendance':
 /прогресс|моя цель|достижимость|что осталось.*(?:закры|зачет)|как закрыть предмет|до закрытия|сколько.*(?:работ|заданий).*остал/.test(q)?'progress':
 /расписан|(?:какие|когда|что за|ближайш).*пары|(?:какие|когда|ближайш).*заняти/.test(q)&&!/задан|дедлайн|срок|к какому/.test(q)?'schedule':
 /долг|должник|задолж|кого.*запис|кого.*приглас/.test(q)?'debts':/дедла[йи]н|срок|когда|ближайш.*работ|к какому.*занят/.test(q)?'deadlines':/провер|сначала|приоритет|очеред|что делать.*препод/.test(q)?'priority':/оценк|балл|двойк|не сдал|не сдан|кто.*сдал|результат|экзам|отправил/.test(q)?'results':/объясн|расскажи|методич|презентац|документ|материал|что такое|как работает/.test(q)?'materials':null;
 if(!intent&&explicit&&intents.includes(context.intent))intent=context.intent;
 if(!intent&&course_id&&/^(?:как|чем|что|зачем|почему|для чего|объясни|расскажи)/.test(q))intent='materials';
 return {intent,course_id,explicit:explicit!==null};
}
