import {curatorQuestion,curatorReply} from './curator-assistant.js';
import {studyPlanQuestion,studyPlanRange,studyPlanReply} from './study-plan.js';
import {debtMeetingQuestion,debtMeetingReply} from './debt-meeting-assistant.js';
import {ruleRoute} from '../../server/assistant-intent.js';
import {chatSuggestions} from './chat-suggestions.js';
import {coordinatorReply} from './coordinator-assistant.js';
import {portalFallback,projectHistoryQuestion,projectHistoryReply,hackathonHistoryQuestion,hackathonHistoryReply} from './portal-intent.js';
import {moscowToday} from './study-week.js';
import {hackathonDiscoveryQuestion,hackathonDiscoveryReply,contactQuestion,contactReply} from './assistant-discovery.js';
import {projectQuestion,projectReply,attendanceQuestion,attendanceReply,teacherAttendanceReply} from './assistant-portal-tools.js';
import {writingQuestion,hackathonQuestion,profileDraft,achievementReply,creditReviewReply,creditHistoryQuestion,creditHistoryReply} from './achievement-assistant.js';
import ChatAnswer from './ChatAnswer.jsx';
import {studentTool,progressReply,subjectClosureReply,marksReply,scheduleRange,scheduleReply} from './student-tools.js';
import {requirementsQuestion,requirementsReply} from './course-requirements.js';
import {attendanceJournalHelp,portalHelp} from './portal-help.js';
import React,{useEffect,useRef,useState} from 'react';
import {answerTeachingQuestion} from './teaching-question.js';
import {teacherAction,teacherActionReply} from './teacher-chat-actions.js';
import {studentReply} from './student-reply.js';
export default function AssistantChat({call,me,offerings=[],onAction,request,onChanged}){
 const staff=['teacher','coordinator'].includes(me.role)||me.role==='curator'&&me.can_teach;
 const [messages,setMessages]=useState([{role:'assistant',text:me.role==='curator'?'Помогу посмотреть посещаемость, успеваемость, задолженности и заявки студентов твоих групп.':me.role==='coordinator'?'Помогу управлять группами, преподавателями, пользователями и учебными процессами.':staff?'Привет! Что проверить, кто сдал работу или у кого остались долги?':'Привет! Помогу посмотреть долги, оценки, сроки и найти учебные материалы.'}]),[question,setQuestion]=useState(''),[course,setCourse]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const suggestions=chatSuggestions(question,staff,me.role==='headman',me.role==='coordinator',me.role==='curator');
 const [bookings,setBookings]=useState({});
 const log=useRef(null),context=useRef({}), handledRequest=useRef(null);
 const subjects=[...new Map(offerings.map(o=>[String(o.course_id),{id:String(o.course_id),title:o.course||o.title}])).values()];
 useEffect(()=>{const el=log.current;if(el)el.scrollTop=el.scrollHeight;},[messages,busy]);
 async function send(e,prompt){e?.preventDefault();const q=String(prompt??question).trim();if(!q||busy)return;setQuestion('');setError('');setBusy(true);setMessages(ms=>[...ms,{role:'user',text:q}]);
 try{
  const asksRequirements=requirementsQuestion(q);
  if(me.role==='curator'&&!/зач[её]т|хакатон|заявк|проекты|как работает|что такое|объясни/.test(q.toLowerCase())){
   const view=curatorQuestion(q);
   if(view&&(!me.can_teach||/групп|куратор|успеваем|посещаем|пропуск|задолж/.test(q.toLowerCase()))){const reply=curatorReply(q,await call('curation/overview'),view);setMessages(ms=>[...ms,{role:'assistant',...reply}]);return;}
   if(/старост/.test(q.toLowerCase())){setMessages(ms=>[...ms,{role:'assistant',text:'Открой нужную группу и нажми «Выбрать старосту».',cards:[{title:'Мои группы',href:'#curation',label:'Перейти'}]}]);return;}
  }
  const adminHelp=coordinatorReply(q,me.role);
  if(adminHelp){context.current={intent:'coordinator'};setMessages(ms=>[...ms,{role:'assistant',...adminHelp}]);return;}
  if(projectHistoryQuestion(q)){
   context.current={intent:'project-history'};
   const reply=projectHistoryReply(await call('applications'),q);setMessages(ms=>[...ms,{role:'assistant',...reply}]);return;
  }
  if(hackathonHistoryQuestion(q)){
   context.current={intent:'hackathon-history'};
   const reply=hackathonHistoryReply(await call('hackathons'),moscowToday(Date.now()));
   setMessages(ms=>[...ms,{role:'assistant',...reply}]);return;
  }
  if(creditHistoryQuestion(q,context.current)||me.role==='curator'&&/заяв[ко]/i.test(q)&&/зач[её]т|хакатон/i.test(q)&&(!me.can_teach||!/какие.*подход|рассмотр.*заявк|оценить.*заявк/i.test(q))){
   const route=ruleRoute(q,subjects,course||null,context.current);
   const courseId=route.course_id||(context.current.intent==='credit-history'?context.current.course_id:null);
   context.current={intent:'credit-history',course_id:courseId};
   const reply=creditHistoryReply(await call('credit-requests'),offerings,q,me.role==='curator'?null:courseId);
   setMessages(ms=>[...ms,{role:'assistant',...reply}]);return;
  }
  const journalCourse=ruleRoute(q,subjects,course||null,context.current).course_id;
  const journalHelp=attendanceJournalHelp(q,me.role==='curator'&&me.can_teach?'teacher':me.role,journalCourse);
  if(journalHelp){
   context.current={intent:'attendance',course_id:journalCourse};
   setMessages(ms=>[...ms,{role:'assistant',...journalHelp}]);return;
  }
  if(['student','headman'].includes(me.role)&&!asksRequirements&&studyPlanQuestion(q,context.current)){
   const route=ruleRoute(q,subjects,course||null,context.current);
   const range=studyPlanRange(q);
   const followup=/^(?:а\s+)?(?:сегодня|завтра|на эту неделю|на следующую неделю|что потом|что дальше)(?:\s*[?!.])?$/i.test(q);
   const courseId=route.course_id||(!course&&followup&&context.current.intent==='study-plan'?context.current.course_id:null);
   context.current={intent:'study-plan',course_id:courseId};
   const [works,debts,registrations,calendar,schedule]=await Promise.all([call('assessments'),call('debts'),call('registrations'),call('calendar?from='+range.from+'&to='+range.to),call('schedule')]);
   const reply=studyPlanReply(range,{works,debts,registrations,calendar,schedule,offerings,courseId});
   setMessages(ms=>[...ms,{role:'assistant',...reply}]);return;
  }
  if(['student','headman'].includes(me.role)&&debtMeetingQuestion(q,context.current)){
   const route=ruleRoute(q,subjects,course||null,context.current);
   const selected=route.course_id||(!course&&context.current.intent==='debt-meetings'?context.current.course_id:null);
   context.current={intent:'debt-meetings',course_id:selected};
   const allowed=new Set(offerings.filter(o=>!selected||String(o.course_id)===String(selected)).map(o=>String(o.id)));
   const [registrations,debts,meetings]=await Promise.all([call('registrations'),call('debts'),call('retakes')]);
   const scope=rows=>rows.filter(row=>!selected||allowed.has(String(row.offering_id)));
   setMessages(ms=>[...ms,{role:'assistant',...debtMeetingReply(q,{registrations:scope(registrations),debts:scope(debts),meetings:scope(meetings),offerings})}]);return;
  }
  if(hackathonDiscoveryQuestion(q,context.current)){
   context.current={intent:'hackathon-discovery'};
   const reply=hackathonDiscoveryReply(await call('hackathons'));
   setMessages(ms=>[...ms,{role:'assistant',...reply}]);return;
  }
  if(contactQuestion(q)){
   const route=ruleRoute(q,subjects,course||null,context.current);
   const reply=contactReply(await call('contacts'),await call('offerings'),route.course_id,q);
   context.current={intent:'contacts',course_id:route.course_id};
   setMessages(ms=>[...ms,{role:'assistant',...reply}]);return;
  }
  if(!asksRequirements&&(projectQuestion(q)||context.current.intent==='projects'&&/^(?:а |а если |по |на |хочу )/i.test(q)&&!attendanceQuestion(q)&&!hackathonQuestion(q)&&!writingQuestion(q))){
   context.current={intent:'projects'};
   const result=await call('assistant/projects',{query:q});
   setMessages(ms=>[...ms,{role:'assistant',...projectReply(result)}]);return;
  }
  if(!asksRequirements&&writingQuestion(q)){
   context.current={intent:'profile-writing'};
   const [profile,interests]=await Promise.all([call('profile'),call('project-interests')]);
   setMessages(ms=>[...ms,{role:'assistant',...profileDraft(profile,interests,q)}]);return;
  }
  if(!asksRequirements&&hackathonQuestion(q)){
   context.current={intent:'hackathon'};
   const result=staff?creditReviewReply((await call('credit-requests')).filter(r=>me.role!=='curator'||offerings.some(o=>o.teacher_id===me.id&&o.id===r.offering_id)),offerings):me.role==='curator'?creditHistoryReply(await call('credit-requests'),offerings,q):achievementReply(await call('profile'),offerings,q);
   setMessages(ms=>[...ms,{role:'assistant',...result}]);return;
  }
  if(!asksRequirements&&attendanceQuestion(q)){
   const route=await call('assistant/route',{query:q,course_id:course||null,context:context.current});
   context.current={intent:'attendance',course_id:route.course_id};
   const result=staff?teacherAttendanceReply(await call('assistant/attendance-summary'+(route.course_id?'?course_id='+route.course_id:'')),offerings.filter(o=>me.role==='coordinator'||o.teacher_id===me.id),route.course_id):attendanceReply(await call('attendance'),offerings,route.course_id);
   setMessages(ms=>[...ms,{role:'assistant',...result}]);return;
  }
  const quickAction=staff?teacherAction(q):null;
  const help=!quickAction&&!asksRequirements?portalHelp(q,me.role==='curator'&&me.can_teach?'teacher':me.role):null;
  if(help){setMessages(ms=>[...ms,{role:'assistant',...help}]);return;}
  const tool=studentTool(q);
  const route=await call('assistant/route',{query:q,course_id:course||null,context:context.current});context.current={intent:route.intent,course_id:route.course_id};
  const resolved=route.course_id?String(route.course_id):'';
  const ids=new Set(offerings.filter(o=>!resolved||String(o.course_id)===resolved).map(o=>o.id));let reply;
  const action=staff?teacherAction(q):null;
  if(route.intent==='requirements'&&['student','headman'].includes(me.role)){
   const [currentOfferings,works,debts]=await Promise.all([call('offerings'),call('assessments'),call('debts')]);
   reply=subjectClosureReply(currentOfferings.filter(o=>!resolved||String(o.course_id)===resolved),works.filter(a=>a.access!=='history'&&(!resolved||ids.has(a.offering_id))),debts);
  }
  else if(route.intent==='requirements'){
   reply=requirementsReply(await call('offerings'),resolved);
  }
  else if(tool==='schedule'||route.intent==='schedule'){
   const range=scheduleRange(q);
   const calendar=await call('calendar?from='+range.from+'&to='+range.to);
   reply=scheduleReply(calendar,resolved?ids:null);
  }
  else if(route.intent==='attendance'){
   reply=staff?teacherAttendanceReply(await call('assistant/attendance-summary'+(resolved?'?course_id='+resolved:'')),offerings.filter(o=>me.role==='coordinator'||o.teacher_id===me.id),resolved):attendanceReply(await call('attendance'),offerings,resolved);
  }
  else if(!staff&&(['progress','marks'].includes(tool)||route.intent==='progress')){
   const [works,debts]=await Promise.all([call('assessments'),call('debts')]);
   const scoped=works.filter(a=>a.access!=='history'&&(!resolved||ids.has(a.offering_id)));
   reply=tool==='marks'?marksReply(q,scoped):progressReply((await call('offerings')).filter(o=>!resolved||String(o.course_id)===resolved),scoped,debts);
  }
  else if(action){
   const summary=['newHomework','newCoursework','newAnnouncement'].includes(action.type)?null:await call('assistant/teaching-summary');
   reply=teacherActionReply(action,(summary?.works||[]).filter(a=>!resolved||ids.has(a.offering_id)));
   if(reply.action)reply.action={...reply.action,courseId:resolved};
  }
  else if(route.intent==='materials') { /* Continue to document retrieval. */ }
  else if(staff){const summary=await call('assistant/teaching-summary');const scoped={...summary,works:summary.works.filter(a=>!resolved||ids.has(a.offering_id)),debts:summary.debts.filter(a=>!resolved||ids.has(a.offering_id))};let answer=answerTeachingQuestion(q,scoped);if(!answer.mode&&!['materials','other'].includes(route.intent))answer=answerTeachingQuestion(route.canonical_query,scoped);if(answer.mode){reply={text:answer.text,cards:answer.mode==='debts'?(answer.debts||scoped.debts).map(d=>({title:d.student,detail:d.course+' · '+d.reason,href:'#debts',label:'Долги и пересдачи'})):scoped.works.filter(a=>answer.workIds?.includes(a.id)).map(a=>({title:a.title,detail:a.course+' · на проверке: '+a.review+' · принято: '+a.accepted+(answer.mode==='works'?'\n'+a.students.filter(s=>!answer.status||(answer.status==='open'?s.decision!=='accepted':s.decision===answer.status)).map(s=>s.name+' — '+({accepted:'Принято',submitted:'На проверке',rejected:'Не сдано',revision:'На доработку',missing:'Не отправлено'}[s.decision])).join('\n'):''),href:a.href,label:'Открыть журнал'}))};}}
  else {const [works,debts]=await Promise.all([call('assessments'),call('debts')]);const scoped={works:works.filter(a=>a.access!=='history'&&(!resolved||ids.has(a.offering_id))),debts:debts.filter(a=>!resolved||ids.has(a.offering_id))};reply=studentReply(q,scoped);if(!reply&&!['materials','other'].includes(route.intent))reply=studentReply(route.canonical_query,scoped);}
  if(!reply)reply=portalFallback(q,me.role,route.intent);
  if(!reply){const result=await call('assistant/search',{query:q,course_id:resolved||null,explain:true});const unique=new Map();for(const [index,s] of (result.sources||[]).entries()){const key=s.portal_file_id+':'+s.page;if(!unique.has(key))unique.set(key,{...s,number:index+1});}reply={text:result.mode==='model'?result.answer:unique.size?'Нашёл подходящие страницы в материалах. Открой источник по ссылке.':'Не нашёл точных сведений. Уточни предмет или название работы. Я могу показать долги, оценки, сроки и страницы материалов.',cards:[...unique.values()].map(s=>({title:(s.number<=5?'['+s.number+'] ':'')+s.title,detail:s.mime==='application/pdf'||!s.mime?'Страница '+s.page:s.filename,href:`/api/files/${s.portal_file_id}${s.mime==='application/pdf'||!s.mime?'#page='+s.page:''}`,label:'Открыть источник',external:true}))};}
  setMessages(ms=>[...ms,{role:'assistant',scope:route.course_title,...reply}]);
 }catch(err){setError(err.message);setMessages(ms=>[...ms,{role:'assistant',text:'Не удалось получить актуальные данные. Попробуй отправить вопрос ещё раз.'}]);}finally{setBusy(false);}}
 async function book(card){
  if(!card.booking||busy)return;
  const {retakeId,debtId}=card.booking,key=retakeId+':'+debtId;
  if(bookings[key])return;
  setBusy(true);setError('');
  try{await call('retakes/'+retakeId+'/register',{debt_id:debtId});
   setBookings(state=>({...state,[key]:true}));
   setMessages(ms=>[...ms,{role:'assistant',text:'Запись подтверждена. Дата и место встречи указаны ниже.',cards:[{...card,booking:null,title:'Вы записаны',label:'Открыть встречу'}]}]);
   await onChanged?.();
  }catch(e){setMessages(ms=>[...ms,{role:'assistant',text:e.message||'Не удалось записаться. Проверь доступность встречи.'}]);}
  finally{setBusy(false);}
 }
 useEffect(()=>{if(request?.id&&request.id!==handledRequest.current&&!busy){handledRequest.current=request.id;send(null,request.question);}},[request?.id,busy]);
 return <section className="assistant-chat"><div className="chat-controls"><label>Предмет<select value={course} disabled={busy} onChange={e=>setCourse(e.target.value)}><option value="">Определять по вопросу</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label></div><div className="chat-log" ref={log} role="log" aria-label="Переписка с помощником" aria-live="polite">{messages.map((m,i)=><div key={i} className={'chat-message chat-'+m.role}>{m.scope&&<small className="chat-scope">{m.scope}</small>}{m.role==='assistant'?<ChatAnswer text={m.text}/>:<p>{m.text}</p>}{m.action&&onAction&&<button type="button" className="soft" onClick={()=>onAction(m.action)}>{m.action.label||({newCoursework:'Открыть форму курсовой',newAnnouncement:'Открыть форму анонса',newHomework:'Открыть форму задания'})[m.action.type]}</button>}{m.cards?.length>0&&<div className="chat-sources">{m.cards.map((c,n)=><article key={n}><b>{c.title}</b>{c.progress?.total>0&&<progress value={c.progress.value} max={c.progress.total} aria-label={'Принято работ: '+c.progress.value+' из '+c.progress.total}/>}{c.goal&&<div className="assistant-goal">{c.goal}</div>}{c.checkpoints?.length>0&&<ul className="assistant-checkpoints">{c.checkpoints.map(step=><li key={step.label}><span>{step.value===step.total?"✓":step.value>0?"◐":"○"} {step.label}</span><strong>{step.value}/{step.total}</strong></li>)}</ul>}{c.detail&&<p>{c.detail}</p>}<a href={c.href} {...(c.external?{target:'_blank',rel:'noreferrer'}:{})}>{c.label} →</a>{c.booking&&<button className="primary assistant-booking" disabled={busy||!!bookings[c.booking.retakeId+':'+c.booking.debtId]} onClick={()=>book(c)}>{bookings[c.booking.retakeId+':'+c.booking.debtId]?'Вы записаны':'Записаться'}</button>}</article>)}</div>}</div>)}{busy&&<p className="chat-wait" role="status">Смотрю данные…</p>}</div>{!busy&&suggestions.length>0&&<div className="chat-prompts chat-suggestions" aria-label="Подсказки вопросов">{suggestions.map(q=><button type="button" key={q} onClick={()=>{setQuestion(q);document.getElementById('assistant-question')?.focus();}}>{q}</button>)}</div>}<form className="chat-composer" onSubmit={send}><textarea id="assistant-question" aria-label="Сообщение помощнику" placeholder="Напиши вопрос…" rows="2" value={question} onChange={e=>setQuestion(e.target.value)} maxLength={1500} required onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(e);}}}/><button className="primary" disabled={busy||!question.trim()}>Отправить</button></form>{error&&<p className="error" role="alert">{error}</p>}</section>;
}
