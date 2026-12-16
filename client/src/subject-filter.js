const normalized=value=>String(value||'').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim();
export function subjectKey(item,offerings=[]){
 const offering=offerings.find(o=>String(o.id)===String(item.offering_id));
 const id=item.course_id??offering?.course_id;
 return id!=null?'course:'+id:'name:'+normalized(item.course||item.title||'');
}
export function subjectOptions(offerings=[],items=[]){
 const options=new Map();
 for(const o of offerings){const title=o.course||o.title;if(title)options.set(subjectKey({...o,offering_id:o.id,course:title},offerings),title);}
 for(const item of items){if(item.course)options.set(subjectKey(item,offerings),item.course);}
 return [...options].map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label,'ru'));
}
export function matchesSubject(item,selected,offerings=[]){return !selected||subjectKey(item,offerings)===selected;}
export function matchesStudySearch(item,query){const tokens=normalized(query).split(' ').filter(Boolean);const text=normalized([item.title,item.course,item.description,item.topics,item.session_title].filter(Boolean).join(' '));return tokens.every(token=>text.includes(token));}
