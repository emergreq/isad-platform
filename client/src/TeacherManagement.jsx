import FormDialog from './FormDialog.jsx';
import {teachingGroupLabel} from './teaching-groups.js';
import React, {useState} from 'react';
import AddTeachingGroup from './AddTeachingGroup.jsx';
import JointGroups from './JointGroups.jsx';

export default function TeacherManagement({directory, offerings, mutate}) {
  const [editor, setEditor] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [addingGroup,setAddingGroup]=useState(null),[joint,setJoint]=useState(null);
  const call=(path,value,method)=>value===undefined?fetch('/api/'+path).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error);return data;}):mutate(path,value,method);
  const teachers = (directory.users || []).filter(u => ['teacher','curator'].includes(u.role));
  async function save(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (editor.kind === 'create') {
        await mutate('users', {...values, role:'teacher'});
      } else {
        await mutate(`offerings/${values.offering_id}/teacher`, {teacher_id:editor.teacher.id});
      }
      setEditor(null);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const open = value => {setEditor(value); setError('');};
  return <section className="teacher-management">
    {addingGroup&&<AddTeachingGroup offering={addingGroup} call={call} onClose={()=>setAddingGroup(null)} onSaved={async()=>{}}/>}
    {joint&&<JointGroups offering={joint} call={call} onClose={()=>setJoint(null)} onSaved={async()=>{}}/>}
    <div className="section-head"><h2>Преподаватели</h2><button className="primary" onClick={() => open({kind:'create'})}>+ Преподаватель</button></div>
    {editor && <FormDialog onClose={()=>setEditor(null)} busy={busy} label="Преподаватель и предмет"><form className="form-panel" onSubmit={save}>
      <h3>{editor.kind === 'create' ? 'Новый преподаватель' : `Предмет для ${editor.teacher.name}`}</h3>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-grid">{editor.kind === 'create' ? <>
        <label>ФИО<input name="name" required maxLength={150} autoComplete="name"/></label>
        <label>Почта<input name="email" type="email" required autoComplete="off"/></label>
        <label>Начальный пароль<input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label>
      </> : <label>Предмет и группы<select name="offering_id" required defaultValue=""><option value="" disabled>Выберите предмет</option>{offerings.map(o => <option key={o.id} value={o.id}>{o.title} · {teachingGroupLabel(o)} · {o.semester}{o.teacher_id !== editor.teacher.id ? ` · ${teachers.find(t => t.id === o.teacher_id)?.name || 'требует назначения'}` : ''}</option>)}</select><small>Назначение заменяет текущего преподавателя для выбранных групп.</small></label>}</div>
      {editor.kind === 'create' && <p className="meta">Предмет можно назначить после создания учётной записи.</p>}
      <div className="toolbar"><button className="primary" disabled={busy}>{busy ? 'Сохраняем…' : editor.kind === 'create' ? 'Добавить' : 'Назначить'}</button><button className="link" type="button" disabled={busy} onClick={() => setEditor(null)}>Отмена</button></div>
    </form></FormDialog>}
    <div className="list">{teachers.map(teacher => {
      const owned = offerings.filter(o => o.teacher_id === teacher.id);
      return <div key={teacher.id}><div><b>{teacher.name}</b><span>{teacher.email}</span>{owned.length ? owned.map(o => <div key={o.id}><span>{o.title} · {teachingGroupLabel(o)}</span><div className="toolbar"><button className="link" onClick={()=>setAddingGroup(o)}>+ Добавить группу</button><button className="link" onClick={()=>setJoint(o)}>Объединить группы</button></div></div>) : <span>Предмет не назначен</span>}</div><button className="link" onClick={() => open({kind:'assign', teacher})}>Назначить предмет</button></div>;
    })}</div>
  </section>;
}
