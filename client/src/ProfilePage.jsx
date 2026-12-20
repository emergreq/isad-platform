import ProjectInterests from './ProjectInterests.jsx';
import ProfileAvatar from './ProfileAvatar.jsx';
import SearchableChoices from './SearchableChoices.jsx';
import {teachingGroupLabel} from './teaching-groups.js';
import React,{useEffect,useState} from 'react';
import CourseRequirements,{assessmentNames} from './CourseRequirements.jsx';
import JointGroups from './JointGroups.jsx';
import AddTeachingGroup from './AddTeachingGroup.jsx';
import CourseworkPanel from './CourseworkPanel.jsx';

export default function ProfilePage({me,offerings,onChanged,call,upload,courseworks=[],onAsk}){
 const [profile,setProfile]=useState(null),[subgroup,setSubgroup]=useState('1'),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const student=['student','headman'].includes(me.role);
 const [requirements,setRequirements]=useState(null),[joint,setJoint]=useState(null),[addingGroup,setAddingGroup]=useState(null);
 const settingsApi=(path,options)=>call(path,JSON.parse(options.body),options.method);
 const load=async()=>{const p=await call('profile');setProfile(p);setSubgroup(String(p.subgroup||1));};
 useEffect(()=>{load().catch(e=>setError(e.message));},[]);
 async function saveSubgroup(e) {
  e.preventDefault();
  setBusy(true);
  setError('');
  setMessage('');
  try {
   await call('profile/subgroup', {subgroup: Number(subgroup)}, 'POST');
   await load();
   await onChanged();
   setMessage('Подгруппа сохранена');
  } catch (e) {
   setError(e.message);
  } finally {
   setBusy(false);
  }
 }
 async function saveBio(e){e.preventDefault();setBusy(true);setError('');setMessage('');try{const f=new FormData(e.currentTarget),file=f.get('resume');let resume=profile.resume_file_id;if(file?.size)resume=(await upload(file,{},true)).id;await call('profile',{name:f.get('name'),bio:f.get('bio'),skills:f.getAll('skills'),custom_skills:f.getAll('custom_skills'),resume_file_id:resume},'PATCH');await load();await onChanged();setMessage('Профиль сохранён');}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <><div className="mvp-intro"><h2>{profile?.name||me.name}</h2><p>{({teacher:'Преподаватель',coordinator:'Координатор',curator:'Куратор',student:'Студент',headman:'Староста'})[me.role]}</p></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="profile-saved" role="status">{message}</p>}
  {profile&&<>
   <section className="form-panel"><ProfileAvatar name={profile.name||me.name} hasAvatar={profile.has_avatar} onUpdate={async()=>{await load();await onChanged();}}/></section>
   {student && <section className="profile-group-panel">
    <div>
     <h3>Учебная группа</h3>
     <p>{profile.groups.map(group => group.name).join(', ')
      || 'Группа не назначена. Обратитесь к координатору.'}</p>
    </div>
    <form onSubmit={saveSubgroup}>
     <label>Моя подгруппа
      <select value={subgroup} onChange={e => setSubgroup(e.target.value)}>
       <option value="1">1 подгруппа</option>
       <option value="2">2 подгруппа</option>
      </select>
     </label>
     <button className="primary" disabled={busy}>
      {busy ? 'Сохраняем…' : 'Сохранить подгруппу'}
     </button>
    </form>
   </section>}
   {me.role==='teacher'&&<section className="meeting-box"><h3>Мои предметы и группы</h3>{offerings.map(o=><div className="teacher-course" key={o.id}><p>{o.title} · {teachingGroupLabel(o)}{o.assessment_type?' · '+assessmentNames[o.assessment_type]:''}</p><div className="toolbar"><button className="link" onClick={()=>setAddingGroup(o)}>+ Добавить группу</button><button className="link" onClick={()=>setJoint(o)}>Объединить группы</button><button className="link" onClick={()=>setRequirements(o)}>Форма контроля и условия</button></div></div>)}{!offerings.length&&<p>Преподавания ещё не назначены координатором.</p>}</section>}
   <CourseworkPanel items={courseworks} offerings={offerings} staff={['teacher','coordinator'].includes(me.role)} api={settingsApi} onChanged={onChanged}/>
   {joint&&<JointGroups offering={joint} call={call} onClose={()=>setJoint(null)} onSaved={onChanged}/>}
   {addingGroup&&<AddTeachingGroup offering={addingGroup} call={call} onClose={()=>setAddingGroup(null)} onSaved={onChanged}/>}
   {requirements&&<CourseRequirements offering={requirements} api={settingsApi} onClose={()=>setRequirements(null)} onSaved={onChanged}/>}
   <section className="form-panel"><div className="section-head"><h3>О себе и навыки</h3>{onAsk&&<button className="assistant-action" onClick={()=>onAsk('Помоги написать о себе')}>Составить с помощником</button>}</div><form onSubmit={saveBio}><div className="form-grid"><label>ФИО<input name="name" defaultValue={profile.name||me.name} required maxLength={150}/></label><label>Резюме PDF (доступно владельцу)<input type="file" name="resume" accept=".pdf"/>{profile.resume_file_id&&<a href={'/api/files/'+profile.resume_file_id} target="_blank" rel="noreferrer">Текущее резюме ↗</a>}</label><label className="form-span">Краткое описание<textarea name="bio" defaultValue={profile.bio}/></label><SearchableChoices key={profile.skills.map(s=>s.id).sort().join(",")+"-"+profile.skill_options.length} legend="Навыки и технологии" name="skills" options={profile.skill_options} selected={profile.skills.map(s=>s.id)} valueKey="id" labelKey="name" allowCustom/></div><button className="primary" disabled={busy}>{busy?'Сохраняем…':'Сохранить профиль'}</button></form></section>
   <ProjectInterests api={(path,options)=>options?call(path,JSON.parse(options.body),options.method):call(path)}/>
   {student&&<><h3>Мои достижения</h3><div className="cards">{profile.achievements.map(a=><article key={a.id}><div className="meta">Добавлено пользователем · {{participation:'Участие',prize:'Призовое место',winner:'Победа'}[a.result]}</div><h3>{a.title}</h3><p>{a.contribution}</p>{a.github_url&&<a href={a.github_url} target="_blank" rel="noreferrer">GitHub ↗</a>}</article>)}</div>{!profile.achievements.length&&<p className="empty">Добавьте достижение в разделе «Хакатоны и зачёты».</p>}</>}
  </>}
 </>;
}
