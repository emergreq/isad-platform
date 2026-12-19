import ChatAnswer from './ChatAnswer.jsx';
import {studentTool,progressReply,marksReply,scheduleRange,scheduleReply} from './student-tools.js';
import {portalHelp} from './portal-help.js';
import React,{useEffect,useRef,useState} from 'react';
import {answerTeachingQuestion} from './teaching-question.js';
import {teacherAction,teacherActionReply} from './teacher-chat-actions.js';
import {studentReply} from './student-reply.js';
export default function AssistantChat({call,me,offerings=[],onAction}){
 const staff=['teacher','coordinator'].includes(me.role);
 const [messages,setMessages]=useState([{role:'assistant',text:staff?'Привет! Что проверить, кто сдал работу или у кого остались долги?':'Привет! Помогу посмотреть долги, оценки, сроки и найти учебные материалы.'}]),[question,setQuestion]=useState(''),[course,setCourse]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const log=useRef(null),context=useRef({});
 const subjects=[...new Map(offerings.map(o=>[String(o.course_id),{id:String(o.course_id),title:o.course||o.title}])).values()];
 useEffect(()=>{const el=log.current;if(el)el.scrollTop=el.scrollHeight;},[messages,busy]);
 async function send(e,prompt){e?.preventDefault();const q=String(prompt??question).trim();if(!q||busy)return;setQuestion('');setError('');setBusy(true);setMessages(ms=>[...ms,{role:'user',text:q}]);
 try{
  const quickAction=staff?teacherAction(q):null;
  const help=!quickAction?portalHelp(q,me.role):null;
  if(help){setMessages(ms=>[...ms,{role:'assistant',...help}]);return;}
  const tool=studentTool(q);
  const route=await call('assistant/route',{query:q,course_id:course||null,context:context.current});context.current={intent:route.intent,course_id:route.course_id};
  const resolved=route.course_id?String(route.course_id):'';
  const ids=new Set(offerings.filter(o=>!resolved||String(o.course_id)===resolved).map(o=>o.id));let reply;
  const action=staff?teacherAction(q):null;
  if(tool==='schedule'){
   const range=scheduleRange(q);
   const calendar=await call('calendar?from='+range.from+'&to='+range.to);
   reply=scheduleReply(calendar,resolved?ids:null);
  }
  else if(!staff&&['progress','marks'].includes(tool)){
   const [works,debts]=await Promise.all([call('assessments'),call('debts')]);
   const scoped=works.filter(a=>a.access!=='history'&&(!resolved||ids.has(a.offering_id)));
   reply=tool==='marks'?marksReply(q,scoped):progressReply(offerings.filter(o=>!resolved||ids.has(o.id)),scoped,debts);
  }
  else if(action){
   const summary=['newHomework','newCoursework','newAnnouncement'].includes(action.type)?null:await call('assistant/teaching-summary');
   reply=teacherActionReply(action,(summary?.works||[]).filter(a=>!resolved||ids.has(a.offering_id)));
   if(reply.action)reply.action={...reply.action,courseId:resolved};
  }
  else if(route.intent==='materials') { /* Continue to document retrieval. */ }
  else if(staff){const summary=await call('assistant/teaching-summary');const scoped={...summary,works:summary.works.filter(a=>!resolved||ids.has(a.offering_id)),debts:summary.debts.filter(a=>!resolved||ids.has(a.offering_id))};let answer=answerTeachingQuestion(q,scoped);if(!answer.mode&&!['materials','other'].includes(route.intent))answer=answerTeachingQuestion(route.canonical_query,scoped);if(answer.mode){reply={text:answer.text,cards:answer.mode==='debts'?(answer.debts||scoped.debts).map(d=>({title:d.student,detail:d.course+' · '+d.reason,href:'#debts',label:'Долги и пересдачи'})):scoped.works.filter(a=>answer.workIds?.includes(a.id)).map(a=>({title:a.title,detail:a.course+' · на проверке: '+a.review+' · принято: '+a.accepted+(answer.mode==='works'?'\n'+a.students.filter(s=>!answer.status||(answer.status==='open'?s.decision!=='accepted':s.decision===answer.status)).map(s=>s.name+' — '+({accepted:'Принято',submitted:'На проверке',rejected:'Не сдано',revision:'На доработку',missing:'Не отправлено'}[s.decision])).join('\n'):''),href:a.href,label:'Открыть журнал'}))};}}
  else {const [works,debts]=await Promise.all([call('assessments'),call('debts')]);const scoped={works:works.filter(a=>a.access!=='history'&&(!resolved||ids.has(a.offering_id))),debts:debts.filter(a=>!resolved||ids.has(a.offering_id))};reply=studentReply(q,scoped);if(!reply&&!['materials','other'].includes(route.intent))reply=studentReply(route.canonical_query,scoped);}
  if(!reply){const result=await call('assistant/search',{query:q,course_id:resolved||null,explain:true});const unique=new Map();for(const [index,s] of (result.sources||[]).entries()){const key=s.portal_file_id+':'+s.page;if(!unique.has(key))unique.set(key,{...s,number:index+1});}reply={text:result.mode==='model'?result.answer:unique.size?'Нашёл подходящие страницы в материалах. Открой источник по ссылке.':'Не нашёл точных сведений. Уточни предмет или название работы. Я могу показать долги, оценки, сроки и страницы материалов.',cards:[...unique.values()].map(s=>({title:(s.number<=5?'['+s.number+'] ':'')+s.title,detail:'Страница '+s.page,href:`/api/files/${s.portal_file_id}#page=${s.page}`,label:'Открыть источник',external:true}))};}
  setMessages(ms=>[...ms,{role:'assistant',scope:route.course_title,...reply}]);
 }catch(err){setError(err.message);setMessages(ms=>[...ms,{role:'assistant',text:'Не удалось получить актуальные данные. Попробуй отправить вопрос ещё раз.'}]);}finally{setBusy(false);}}
 return <section className="assistant-chat"><div className="chat-controls"><label>Предмет<select value={course} disabled={busy} onChange={e=>setCourse(e.target.value)}><option value="">Определять по вопросу</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label></div><div className="chat-log" ref={log} role="log" aria-label="Переписка с помощником" aria-live="polite">{messages.map((m,i)=><div key={i} className={'chat-message chat-'+m.role}>{m.scope&&<small className="chat-scope">{m.scope}</small>}{m.role==='assistant'?<ChatAnswer text={m.text}/>:<p>{m.text}</p>}{m.action&&onAction&&<button type="button" className="soft" onClick={()=>onAction(m.action)}>{({newCoursework:'Открыть форму курсовой',newAnnouncement:'Открыть форму анонса',newHomework:'Открыть форму задания'})[m.action.type]}</button>}{m.cards?.length>0&&<div className="chat-sources">{m.cards.map((c,n)=><article key={n}><b>{c.title}</b>{c.progress?.total>0&&<progress value={c.progress.value} max={c.progress.total} aria-label={'Принято работ: '+c.progress.value+' из '+c.progress.total}/>}{c.detail&&<p>{c.detail}</p>}<a href={c.href} {...(c.external?{target:'_blank',rel:'noreferrer'}:{})}>{c.label} →</a></article>)}</div>}</div>)}{busy&&<p className="chat-wait" role="status">Смотрю данные…</p>}</div><div className="chat-prompts">{(staff?['Как добавить ДЗ?','Как добавить курсовую?','Как добавить анонс?','Что проверить сначала?','Кто не сдал контрольную?','Кого пригласить на сдачу долгов?']:['Мои задолженности','Какие у меня двойки?','Когда ближайший дедлайн?','Мой прогресс']).map(q=><button type="button" key={q} disabled={busy} onClick={e=>send(e,q)}>{q}</button>)}</div><form className="chat-composer" onSubmit={send}><label className="sr-only" htmlFor="assistant-question">Сообщение помощнику</label><textarea id="assistant-question" placeholder="Напиши вопрос…" rows="2" value={question} onChange={e=>setQuestion(e.target.value)} maxLength={1500} required onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(e);}}}/><button className="primary" disabled={busy||!question.trim()}>Отправить</button></form>{error&&<p className="error" role="alert">{error}</p>}</section>;
}
