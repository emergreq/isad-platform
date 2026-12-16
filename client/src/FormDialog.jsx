import React,{useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import './form-dialog.css';

let openedDialogs=0;
let originalOverflow='';

export default function FormDialog({children,onClose,busy=false,label='Заполнение формы'}){
 const ref=useRef(null);
 useEffect(()=>{
  const dialog=ref.current,opener=document.activeElement;
  if(openedDialogs++===0){originalOverflow=document.body.style.overflow;document.body.style.overflow='hidden';}
  dialog.showModal();
  dialog.querySelector('input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled])')?.focus({preventScroll:true});
  return()=>{
   if(dialog.open)dialog.close();
   if(--openedDialogs===0)document.body.style.overflow=originalOverflow;
   if(opener?.isConnected)opener.focus?.({preventScroll:true});
  };
 },[]);
 function keepFocus(event){
  if(event.key!=='Tab')return;
  const fields=[...ref.current.querySelectorAll('button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')].filter(el=>el.getClientRects().length>0);
  const first=fields[0],last=fields[fields.length-1];
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus({preventScroll:true});}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus({preventScroll:true});}
 }
 return createPortal(<dialog ref={ref} className="form-dialog" aria-label={label} onKeyDown={keepFocus} onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
  <button type="button" className="form-dialog-close" aria-label="Закрыть окно" disabled={busy} onClick={onClose}>×</button>
  <div className="form-dialog-content">{children}</div>
 </dialog>,document.body);
}
