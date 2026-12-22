import React,{useState} from 'react';
import {coordinatorActions,activeMemberships,memberKey,uniqueMention} from './coordinator-assistant.js';
import {teachingGroupLabel} from './teaching-groups.js';
import {moscowDay} from './today-schedule.js';
import AddTeachingGroup from './AddTeachingGroup.jsx';
import JointGroups from './JointGroups.jsx';

const option=(value,label)=>({value,label});
const field=(name,label,type='text',value)=>({name,label,type,value});
const choose=(name,label,options,value)=>({name,label,options,value});
export default function CoordinatorActionForm({draft,directory={},offerings=[],mutate,api,Form,onClose}){
 const [chosenOffering,setChosenOffering]=useState(null);
 const {operation,question=''}=draft;
 const [label]=coordinatorActions[operation];
 const users=directory.users||[],groups=directory.groups||[],courses=directory.courses||[];
 const today=moscowDay(Date.now());
 const members=activeMemberships(directory,today);
 const people=users.filter(u=>['student','headman'].includes(u.role));
 const teachers=users.filter(u=>['teacher','curator'].includes(u.role)),curators=users.filter(u=>u.role==='curator');
 const groupOptions=groups.map(g=>option(g.id,g.name));
 const personOptions=people.map(u=>option(u.id,u.name));
 const teacherOptions=teachers.map(u=>option(u.id,u.name));
 const offeringOptions=offerings.map(o=>option(o.id,o.title+' · '+teachingGroupLabel(o)+' · '+(o.teacher_name||'')+' · '+o.semester));
 const person=uniqueMention(question,people,u=>u.name);
 const teacher=uniqueMention(question,teachers,u=>u.name);
 const mentionedGroup=uniqueMention(question,groups,g=>g.name);
 const namedMember=members.filter(m=>m.user_id===person?.id);
 const selectedMember=draft.membership|| (namedMember.length===1?namedMember[0]:null);
 const namedOffering=offerings.filter(o=>(!teacher||o.teacher_id===teacher.id)&&question.toLowerCase().includes(String(o.title).toLowerCase()));
 const selectedOffering=draft.offering|| (namedOffering.length===1?namedOffering[0]:null);
 const memberOptions=members.map(m=>option(memberKey(m),users.find(u=>u.id===m.user_id)?.name+' · '+groups.find(g=>g.id===m.group_id)?.name));
 const getMember=key=>members.find(m=>memberKey(m)===key);
 const confirm=(message,work)=>window.confirm(message)?work():false;
 let fields=[],submit;
 if(['newUser','newStudent','newTeacher','newCurator'].includes(operation)){
  const role={newStudent:'student',newTeacher:'teacher',newCurator:'curator'}[operation];
  fields=[field('name','ФИО'),field('email','Почта','email'),field('password','Начальный пароль (от 12 символов)','password')];
  if(!role)fields.push(choose('role','Роль',[['student','Студент'],['headman','Староста'],['teacher','Преподаватель'],['coordinator','Координатор'],['curator','Куратор']].map(([id,name])=>option(id,name))));
  submit=v=>mutate('users',{...v,role:role||v.role});
 }else if(operation==='newGroup'||operation==='newCourse'){
  const key=operation==='newGroup'?'name':'title';
  fields=[field(key,'Название')];submit=v=>mutate(operation==='newGroup'?'groups':'courses',v);
 }else if(operation==='enrollStudent'){
  fields=[choose('user_id','Студент',personOptions,person?.id),choose('group_id','Группа',groupOptions,mentionedGroup?.id),field('starts_on','Дата начала','date',today),{...field('ends_on','Дата окончания','date'),required:false}];
  submit=v=>mutate('memberships',v);
 }else if(operation==='transferStudent'||operation==='endMembership'){
  fields=[choose('membership','Студент и текущая группа',memberOptions,selectedMember?memberKey(selectedMember):undefined)];
  if(operation==='transferStudent')fields.push(choose('target_group_id','Новая группа',groupOptions,mentionedGroup&&mentionedGroup.id!==selectedMember?.group_id?mentionedGroup.id:undefined),field('transfer_on','Дата перевода','date',today));
  else fields.push(field('ends_on','Последний день в группе','date',today));
  submit=v=>{
   const m=getMember(v.membership);
   if(!m)throw Error('Выберите действующее членство');
   const payload={user_id:m.user_id,group_id:m.group_id,starts_on:m.starts_on.slice(0,10)};
   const name=users.find(u=>u.id===m.user_id)?.name;
   const source=groups.find(g=>g.id===m.group_id)?.name;
   if(operation==='transferStudent'){
    if(Number(v.target_group_id)===m.group_id)throw Error('Выберите другую группу');
    if(v.transfer_on<today||v.transfer_on<=payload.starts_on)throw Error('Выберите дату не раньше сегодняшней и позже начала членства');
    const target=groups.find(g=>String(g.id)===String(v.target_group_id));
    if(!target)throw Error('Выберите новую группу');
    const last=new Date(v.transfer_on+'T00:00:00Z');last.setUTCDate(last.getUTCDate()-1);const lastDay=last.toISOString().slice(0,10);
    const headman=(directory.headmen||[]).some(h=>h.user_id===m.user_id&&h.group_id===m.group_id&&h.starts_on<=lastDay&&(!h.ends_on||h.ends_on>lastDay));
    return confirm('Перевести '+name+' из '+source+' в '+target.name+' с '+v.transfer_on+'? Последний день в прежней группе — '+lastDay+'.'+(headman?' Полномочия старосты в прежней группе завершатся.':''),()=>mutate('memberships/transfer',{...payload,target_group_id:v.target_group_id,transfer_on:v.transfer_on}));
   }
   if(v.ends_on<today||v.ends_on<payload.starts_on)throw Error('Выберите последний день не раньше сегодняшнего и начала членства');
   if(m.ends_on&&v.ends_on>m.ends_on.slice(0,10))throw Error('Выберите дату в существующем периоде членства');
   return confirm('Завершить членство '+name+' в группе '+source+'? Последний день — '+v.ends_on+'.',()=>mutate('memberships/end',{...payload,ends_on:v.ends_on}));
  };
 }else if(operation==='newOffering'){
  fields=[choose('course_id','Дисциплина',courses.map(c=>option(c.id,c.title))),choose('teacher_id','Преподаватель',teacherOptions,teacher?.id),choose('group_id','Группа',groupOptions,mentionedGroup?.id),field('semester','Семестр')];
  submit=v=>mutate('offerings',v);
 }else if(operation==='assignTeacher'){
  fields=[choose('teacher_id','Преподаватель',teacherOptions,teacher?.id||draft.teacher?.id||selectedOffering?.teacher_id),choose('offering_id','Предмет и группа',offeringOptions,selectedOffering?.id)];
  submit=v=>confirm('Назначить выбранного преподавателя для этого предмета и группы?',()=>mutate('offerings/'+v.offering_id+'/teacher',{teacher_id:v.teacher_id}));
 }else if(operation==='assignCurator'){
  fields=[choose('group_id','Группа',groupOptions,mentionedGroup?.id||draft.group?.id),choose('curator_id','Куратор',curators.map(u=>option(u.id,u.name)))];
  submit=v=>confirm('Назначить выбранного куратора группы?',()=>mutate('curation/groups/'+v.group_id+'/curator',{curator_id:v.curator_id}));
 }else if(operation==='assignHeadman'){
  fields=[choose('membership','Студент и группа',memberOptions,selectedMember?memberKey(selectedMember):undefined),field('starts_on','Начало полномочий','date',today),{...field('ends_on','Окончание полномочий','date'),required:false}];
  submit=v=>{
   const m=getMember(v.membership);if(!m)throw Error('Выберите студента группы');
   const previous=(directory.headmen||[]).find(h=>h.group_id===m.group_id&&h.starts_on<=v.starts_on&&(!h.ends_on||h.ends_on>=v.starts_on));
   if(previous?.starts_on===v.starts_on)throw Error('Назначение уже начинается в этот день. Сначала отмените будущее назначение, если оно ещё не вступило в силу.');
   const save=()=>mutate('headmen',{user_id:m.user_id,group_id:m.group_id,starts_on:v.starts_on,ends_on:v.ends_on,replace_assignment_id:previous?.id??null});
   return previous?confirm('Заменить действующего старосту с '+v.starts_on+'?',save):save();
  };
 }else if(operation==='cancelHeadman'){
  const future=(directory.headmen||[]).filter(h=>h.starts_on>today);
  fields=[choose('id','Будущее назначение',future.map(h=>option(h.id,(users.find(u=>u.id===h.user_id)?.name||'Студент')+' · '+groups.find(g=>g.id===h.group_id)?.name+' · '+h.starts_on)))];
  submit=v=>confirm('Отменить будущее назначение старосты?',()=>mutate('headmen/'+v.id,{},'DELETE'));
 }else if(['addTeachingGroup','jointTeachingGroups'].includes(operation)){
  const offering=chosenOffering||selectedOffering;
  const call=(path,value,method)=>value===undefined?api(path):mutate(path,value,method);
  if(offering){const Component=operation==='addTeachingGroup'?AddTeachingGroup:JointGroups;return <Component offering={offering} call={call} onSaved={async()=>{}} onClose={onClose}/>;}
  fields=[choose('offering_id','Предмет и преподаватель',offeringOptions)];submit=v=>{const o=offerings.find(o=>String(o.id)===String(v.offering_id));if(!o)throw Error('Выберите преподавание');setChosenOffering(o);return false;};
 }
 return <Form title={label} fields={fields} onSubmit={submit} onClose={onClose} submit={operation==='endMembership'?'Завершить членство':'Сохранить'}/>;
}
