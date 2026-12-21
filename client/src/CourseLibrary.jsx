import FormDialog from './FormDialog.jsx';
import React,{useEffect,useState,useRef} from 'react';
import LessonLibrary from './LessonLibrary.jsx';
import CalendarSubjects,{CalendarSubjectHeader} from './CalendarSubjects.jsx';
import {subjectOptions} from './subject-filter.js';
import {currentRoute,useDeepFocus} from './navigation.js';

export default function CourseLibrary({offerings,allOfferings,staff,onChanged,initialCourse,call,upload}){
 const [items,setItems]=useState([]),[filter,setFilter]=useState(initialCourse||''),[query,setQuery]=useState(''),[error,setError]=useState(''),[editor,setEditor]=useState(null),[busy,setBusy]=useState(false);
 const [history,setHistory]=useState(null);
 const handledFocus=useRef('');
 const load=()=>call('library').then(setItems).catch(e=>setError(e.message));
 useEffect(()=>{load();},[]);useEffect(()=>setFilter(initialCourse||''),[initialCourse]);useDeepFocus(items);
 useEffect(()=>{if(!items.some(x=>x.files.some(f=>f.status==='pending')))return;const timer=setTimeout(load,1500);return()=>clearTimeout(timer);},[items]);

 const [type,setType]=useState('');
 const [layout,setLayout]=useState('grid');
 const filteredItems=items.filter(x=>!type||x.kind===type);
 const visibleCourses=filter?[filter]:[];
 useEffect(()=>{const focus=currentRoute().focus;if(!focus||handledFocus.current===focus)return;const material=items.find(x=>'material-'+x.id===focus);if(material){handledFocus.current=focus;setFilter(material.course);}},[items]);
 const [openedCourse,setOpenedCourse]=useState('');
 const open=(item={})=>{setError('');setEditor({...item,mode:item.id?'edit':'add',source:'file'});};
 async function submit(e){e.preventDefault();setBusy(true);setError('');try{const f=new FormData(e.currentTarget),values=Object.fromEntries([...f.entries()].filter(([k])=>!['file','source'].includes(k)));
  if(editor.mode==='edit'){
   await call(`library/${editor.id}`,values,'PATCH');
   if(f.get('file')?.size)await upload(f.get('file'),{offering_id:editor.offering_id,material_id:editor.id});
  }else if(editor.source==='link')await call('library',values);
  else await upload(f.get('file'),values);
  setEditor(null);await load();await onChanged();
 }catch(e){setError(e.message);await load();}finally{setBusy(false);}}
 async function showHistory(material) {
  setError('');
  try {
   const versions = await call('materials/'+material.id+'/history');
   setHistory({title:material.title,versions});
  } catch (e) {
   setError(e.message);
  }
 }
 const remove=async(x,file)=>{if(!window.confirm(`Убрать файл «${file.name}» из материалов занятия?`))return;setError('');try{await call(`library/${x.id}/files/${file.id}`,{},'DELETE');await load();await onChanged();}catch(e){setError(e.message);}};
 const toggle=async x=>{try{await call(`library/${x.id}`,{published:!x.published},'PATCH');await load();onChanged();}catch(e){setError(e.message);}};
 const retry=async x=>{try{await call(`library/${x.id}/retry`,{});await load();}catch(e){setError(e.message);}};
 return <>
  {!filter?<CalendarSubjects offerings={allOfferings} items={items} onSelect={key=>{setOpenedCourse('');setQuery('');setType('');setFilter(subjectOptions(allOfferings,items).find(o=>o.value===key)?.label||'');}}/>:<div className="section-head"><CalendarSubjectHeader subject={filter} onBack={()=>{setOpenedCourse('');setFilter('');setQuery('');setType('');}}/>{staff&&<button className="primary" onClick={()=>open({offering_id:offerings.find(o=>o.title===filter)?.id})}>+ Материал</button>}</div>}

  {error&&<p className="error" role="alert">{error}</p>}
  {history && <FormDialog onClose={() => setHistory(null)} label="История версий материала">
   <section className="form-panel">
    <h3>{history.title}</h3>
    {!history.versions.length && <p className="empty">Сохранённых версий пока нет.</p>}
    {history.versions.map(version => <details key={version.id}>
     <summary>Версия {version.version} · {version.title}</summary>
     <p>{version.actor} · {new Date(version.created_at).toLocaleString('ru-RU')}</p>
     {version.url && !version.url.startsWith('/api/files/') && <p>{version.url}</p>}
     {version.snapshot ? <>
      {version.snapshot.topic && <p>Тема · {version.snapshot.topic}</p>}
      {version.snapshot.author && <p>Автор · {version.snapshot.author}</p>}
      {version.snapshot.lesson_no !== null && <p>Занятие {version.snapshot.lesson_no}</p>}
      <p>{version.snapshot.published ? 'Опубликовано' : 'Снято с публикации или черновик'}</p>
      {version.snapshot.description && <p className="multiline">{version.snapshot.description}</p>}
      {version.files.length ? <ul>
       {version.files.map(file => <li key={file.id}>{file.name}</li>)}
      </ul> : <p>Вложений не было.</p>}
     </> : <p>Для этой версии сохранены только название и ссылка. Описание и состав вложений неизвестны.</p>}
    </details>)}
   </section>
  </FormDialog>}
  {editor&&<FormDialog onClose={()=>setEditor(null)} busy={busy} label="Материалы занятия"><section className="form-panel"><div className="section-head"><h3>{editor.mode==='edit'?'Редактировать материал':'Новый материал'}</h3><button className="link" onClick={()=>setEditor(null)}>Закрыть</button></div><form onSubmit={submit} key={editor.id||`${editor.offering_id}:${editor.lesson_no}`}><div className="form-grid">
  {editor.mode==='add'&&<label>Предмет<select name="offering_id" required defaultValue={editor.offering_id||(offerings.length===1?offerings[0].id:'')}><option value="">Выберите предмет</option>{offerings.map(o=><option key={o.id} value={o.id}>{o.title} · {(o.group_names||[o.group_name]).join(' + ')}</option>)}</select></label>}
  <label>Название<input name="title" required maxLength={220} defaultValue={editor.title||''}/></label><label>Тип<select name="kind" defaultValue={editor.kind||'reference'}><option value="presentation">Презентация</option><option value="manual">Методичка</option><option value="practice">Практика</option><option value="reference">Материал</option></select></label><label>Занятие<input name="lesson_no" type="number" min="1" max="999" defaultValue={editor.lesson_no||''}/></label><label>Тема<input name="topic" maxLength={500} defaultValue={editor.topic||''}/></label><label>Автор<input name="author" maxLength={250} defaultValue={editor.author||''}/></label><label>Описание<textarea name="description" maxLength={6000} defaultValue={editor.description||''}/></label>
  {editor.mode==='add'&&<label>Материал<select value={editor.source} onChange={e=>setEditor({...editor,source:e.target.value})}><option value="file">Файл</option><option value="link">Ссылка</option></select></label>}
  {editor.mode==='add'&&editor.source==='link'||editor.mode==='edit'&&!editor.files?.length&&!editor.url?.startsWith('/api/files/')&&editor.url?<label>Ссылка<input name="url" type="url" required placeholder="https://…" defaultValue={editor.url||''}/></label>:<label>{editor.mode==='edit'?'Добавить файл (необязательно)':'Файл до 25 МБ'}<input name="file" type="file" required={editor.mode==='add'} accept=".pdf,.docx,.py,.cpp,.js,.sql,.dbml,.yaml,.yml,.txt,.md,.xlsx,.zip,.html"/></label>}
  </div><button className="primary" disabled={busy}>{busy?'Сохраняем…':editor.mode==='edit'?'Сохранить изменения':'Добавить'}</button></form></section>{error&&<p className="error" role="alert">{error}</p>}</FormDialog>}
  {filter&&<div className="material-discovery"><label>Поиск<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Название, тема или занятие"/></label><label>Тип материала<select value={type} onChange={e=>setType(e.target.value)}><option value="">Все типы</option><option value="presentation">Презентации</option><option value="manual">Методички</option><option value="practice">Практика</option><option value="reference">Другие материалы</option></select></label><div className="material-view"><span>Вид</span><div className="teaching-tabs"><button aria-pressed={layout==='grid'} onClick={()=>setLayout('grid')}>Карточки</button><button aria-pressed={layout==='list'} onClick={()=>setLayout('list')}>Список</button></div></div></div>}
  {(openedCourse?[openedCourse]:visibleCourses).map(course=><section className={`subject-section material-layout-${layout}`} key={course} aria-label={course}><LessonLibrary key={course+':'+filter} onOpenChange={open=>setOpenedCourse(open?course:'')} items={(openedCourse===course?items:filteredItems).filter(x=>x.course===course)} query={query} staff={staff} offerings={offerings} onToggle={toggle} onRetry={retry} onEdit={open} onHistory={showHistory} onRemoveFile={remove} onAdd={g=>open({offering_id:g.items[0].offering_id,lesson_no:g.lesson})}/></section>)}

 </>;
}
