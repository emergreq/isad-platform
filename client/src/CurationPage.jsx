import FormDialog from './FormDialog.jsx';
import React,{useState} from 'react';

export default function CurationPage({data={},coordinator=false,mutate}) {
  const [editor,setEditor]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const {groups=[],students=[],headmen=[],curators=[]}=data;
  const open=e=>{setEditor(e);setError('');};
  async function save(e){
    e.preventDefault();setBusy(true);setError('');
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    try{
      if(editor.kind==='create')await mutate('users',{...fields,role:'curator'});
      else await mutate(`curation/groups/${editor.group.id}/${coordinator?'curator':'headman'}`,fields);
      setEditor(null);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <section>
    <div className="section-head"><h2>{coordinator?'Кураторы групп':'Мои группы'}</h2>{coordinator&&<button className="primary" onClick={()=>open({kind:'create'})}>+ Куратор</button>}</div>
    {coordinator&&curators.length>0&&<div className="list">{curators.map(c=><div key={c.id}><b>{c.name}</b><span>{c.email}</span><span>{groups.filter(g=>g.curator_id===c.id).map(g=>g.name).join(', ')||'Группа не назначена'}</span></div>)}</div>}
    {editor&&<FormDialog onClose={()=>setEditor(null)} busy={busy} label="Кураторы и старосты"><form className="form-panel" onSubmit={save}>
      <h3>{editor.kind==='create'?'Новый куратор':`${coordinator?'Куратор':'Староста'} · ${editor.group.name}`}</h3>
      {error&&<p className="error" role="alert">{error}</p>}
      <div className="form-grid">{editor.kind==='create'?<>
        <label>ФИО<input name="name" required maxLength={150}/></label>
        <label>Почта<input name="email" type="email" required/></label>
        <label>Начальный пароль<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password"/></label>
      </>:<label>{coordinator?'Куратор':'Студент группы'}<select name={coordinator?'curator_id':'student_id'} required defaultValue=""><option value="" disabled>Выберите</option>{(coordinator?curators:students.filter(s=>s.group_id===editor.group.id)).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}</div>
      {editor.kind!=='create'&&!coordinator&&<p className="meta">Назначение действует с сегодняшнего дня и заменяет текущего старосту.</p>}
      <div className="toolbar"><button className="primary" disabled={busy}>{busy?'Сохраняем…':editor.kind==='create'?'Добавить':'Назначить'}</button><button className="link" type="button" disabled={busy} onClick={()=>setEditor(null)}>Отмена</button></div>
    </form></FormDialog>}
    <div className="cards">{groups.map(group=><article key={group.id}><h3>{group.name}</h3>{coordinator&&<p>{group.curator||'Куратор не назначен'}</p>}<p>Староста: {headmen.filter(h=>h.group_id===group.id).map(h=>h.name).join(', ')||'не назначен'}</p><button className="link" onClick={()=>open({kind:'assign',group})} disabled={coordinator?!curators.length:!students.some(s=>s.group_id===group.id)}>{coordinator?'Назначить куратора':'Выбрать старосту'}</button>{!coordinator&&<details><summary>Студенты · {students.filter(s=>s.group_id===group.id).length}</summary>{students.filter(s=>s.group_id===group.id).map(s=><p key={s.id}>{s.name}</p>)}</details>}</article>)}</div>
    {!groups.length&&<p className="empty">Группы ещё не назначены координатором.</p>}
  </section>;
}
