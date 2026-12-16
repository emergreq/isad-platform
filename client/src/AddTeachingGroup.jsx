import FormDialog from './FormDialog.jsx';
import React,{useEffect,useState} from 'react';

export default function AddTeachingGroup({offering,call,onClose,onSaved}) {
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{call(`offerings/${offering.id}/groups`).then(setData).catch(e=>setError(e.message));},[offering.id]);
  async function save(e){
    e.preventDefault();setBusy(true);setError('');
    try{await call(`offerings/${offering.id}/groups`,{group:new FormData(e.currentTarget).get('group')},'POST');await onSaved();onClose();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const options=(data?.options||[]).filter(g=>!data.selected.includes(g.name));
  return <FormDialog onClose={onClose} busy={busy}><section className="form-panel"><div className="section-head"><h3>Добавить группу · {offering.title}</h3><button className="link" disabled={busy} onClick={onClose}>Закрыть</button></div>
    <p className="meta">Отдельные занятия, задания и материалы · {offering.semester}</p>
    {error&&<p className="error" role="alert">{error}</p>}
    {data&&(options.length?<form onSubmit={save}><label>Учебная группа<select name="group" required defaultValue=""><option value="" disabled>Выберите группу</option>{options.map(g=><option key={g.name} value={g.name}>{g.name}</option>)}</select></label><button className="primary" disabled={busy}>{busy?'Добавляем…':'Добавить группу'}</button></form>:<p className="empty">Все доступные группы уже входят в это объединение.</p>)}
  </section></FormDialog>;
}
