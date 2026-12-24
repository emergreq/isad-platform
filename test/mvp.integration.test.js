import {createHmac,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pg from 'pg';
import {hashPassword} from '../server/security.js';
import {migrationFiles} from './migrations.js';

test('MVP workflows use isolated portal and assistant databases',{skip:process.env.RUN_MVP_INTEGRATION!=='1'},async t=>{
 const source=new URL(process.env.DATABASE_URL||'postgres://isad:isad@db:5432/isad');
 const admin=new pg.Pool({connectionString:source.href});const stamp=Date.now();
 const portalName=`isad_mvp_${stamp}`,assistantName=`isad_ai_test_${stamp}`;
 await admin.query(`CREATE DATABASE ${portalName}`);await admin.query(`CREATE DATABASE ${assistantName}`);
 const portalUrl=new URL(source);portalUrl.pathname='/'+portalName;const aiUrl=new URL(source);aiUrl.pathname='/'+assistantName;
 const db=new pg.Pool({connectionString:portalUrl.href});const aiDb=new pg.Pool({connectionString:aiUrl.href});
 const files=await mkdtemp(join(tmpdir(),'isad-mvp-'));const children=[];let output='';
 const start=async(file,env,ready)=>{const child=spawn(process.execPath,[file],{env:{...process.env,...env},stdio:['ignore','pipe','pipe']});children.push(child);let log='';child.stdout.on('data',x=>{log+=x;output+=x;});child.stderr.on('data',x=>{log+=x;output+=x;});await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{clearInterval(tick);reject(Error(log));},12000);const tick=setInterval(()=>{if(log.includes(ready)){clearTimeout(timer);clearInterval(tick);resolve();}else if(child.exitCode!==null){clearTimeout(timer);clearInterval(tick);reject(Error(log));}},40);});return child;};
 try{
  for(const file of await migrationFiles())await db.query(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
  const hash=await hashPassword('integration-pass');
  for(const [name,role] of [['student','student'],['teacher','teacher'],['other','student'],['coordinator','coordinator'],['teacher2','teacher']])await db.query('INSERT INTO users(name,email,role,password_hash) VALUES($1,$2,$3,$4)',[name,name+'@test.local',role,hash]);
  await db.query("INSERT INTO groups(name) VALUES('A'),('B');INSERT INTO memberships(user_id,group_id,starts_on) VALUES(1,1,'2020-01-01'),(3,2,'2020-01-01');INSERT INTO courses(title) VALUES('Базы данных'),('Другой предмет');INSERT INTO offerings(course_id,teacher_id,group_id,semester) VALUES(1,2,1,'test'),(2,5,2,'test');");
  const env={ASSISTANT_DATABASE_URL:aiUrl.href,ASSISTANT_SHARED_SECRET:'isolated-mvp-test-secret-123456789',MODEL_API_KEY:'',FILES_DIR:files};
  await start('assistant/server.js',{
  ...env,
  LLM_PROVIDER:'openai_compatible',
  LLM_API_KEY:'test-only',
  LLM_MODEL:'test-qwen',
  LLM_BASE_URL:'https://example.invalid/v1',
  EMBEDDINGS_ENABLED:'false',
  NODE_OPTIONS:'--import=./test/fixtures/fail-cloud-model.mjs'
 },'Assistant service ready');
  await start('server/index.js',{...env,DATABASE_URL:portalUrl.href,PORT:'3298',ASSISTANT_URL:'http://127.0.0.1:3001'},'API listening');
  const base='http://127.0.0.1:3298/api/';const cookies={};
  for(const role of ['student','teacher','other','coordinator','teacher2']){const r=await fetch(base+'login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:role+'@test.local',password:'integration-pass'})});assert.equal(r.status,200);cookies[role]=r.headers.get('set-cookie').split(';')[0];}
  const request=async(role,path,method='GET',body)=>{const r=await fetch(base+path,{method,headers:{cookie:cookies[role],'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,data:await r.json()};};
  let session,file,material,achievement,credit;
  await t.test('date-only deadlines and control topics remain exact and private',async()=>{
   assert.equal((await request('student','calendar-events','POST',{offering_id:1})).status,404);
   const e=await request('teacher','calendar-events','POST',{offering_id:1,kind:'test',title:'Контрольная',event_date:'2026-11-13',topics:'Z-функция и хэширование'});assert.equal(e.status,200);
   const list=await request('student','calendar?from=2026-11-01&to=2026-11-30');assert.equal(list.data[0].date,'2026-11-13');assert.equal(list.data[0].all_day,true);assert.equal(list.data[0].starts_at,null);assert.match(list.data[0].topics,/Z-функция/);
   assert.equal((await request('other','calendar?from=2026-11-01&to=2026-11-30')).data.length,0);
   const changed=await request('teacher','calendar-events/'+e.data.id,'PATCH',{event_date:'2026-11-14'});assert.equal(changed.status,200);assert.equal((await request('student','calendar?from=2026-11-14&to=2026-11-14')).data.length,1);
  });
  await t.test('weekday meeting snapshot survives future default changes',async()=>{
   assert.equal((await request('teacher','meeting-links','POST',{offering_id:1,weekday:4,url:'https://example.org/thursday'})).status,200);
   session=(await request('teacher','sessions','POST',{offering_id:1,title:'Занятие',starts_at:'2026-11-05T09:00:00+03:00'})).data;
   assert.equal(session.meeting_url,'https://example.org/thursday');
   const previous=(await request('teacher','sessions','POST',{offering_id:1,title:'Previous snapshot',starts_at:'2026-11-12T09:00:00+03:00'})).data;
   await request('teacher',`sessions/${session.id}/meeting`,'PATCH',{scope:'future_default',url:'https://example.org/future'});
   const next=(await request('teacher','sessions','POST',{offering_id:1,title:'Future snapshot',starts_at:'2026-11-19T09:00:00+03:00'})).data;
   assert.equal(next.meeting_url,'https://example.org/future');
   assert.equal((await db.query('SELECT meeting_url FROM sessions WHERE id=$1',[previous.id])).rows[0].meeting_url,'https://example.org/thursday');
   await request('teacher',`sessions/${session.id}/recording`,'PATCH',{url:'https://example.org/future'});
   const s=(await db.query('SELECT * FROM sessions WHERE id=$1',[session.id])).rows[0];assert.equal(s.meeting_url,s.recording_url);
  });
  await t.test('cancellation, replacement and notification are atomic and idempotent',async()=>{
   const body={reason:'Причина',replacement:{title:'Задание взамен',description:'Построить ER',due_at:'2026-11-10T18:00:00+03:00'},request_key:'same'};
   assert.equal((await request('teacher2',`sessions/${session.id}/cancel`,'POST',body)).status,404);
   assert.equal((await request('teacher',`sessions/${session.id}/cancel`,'POST',body)).status,200);assert.equal((await request('teacher',`sessions/${session.id}/cancel`,'POST',body)).status,200);
   assert.equal((await db.query('SELECT count(*)::int n FROM homework WHERE session_id=$1',[session.id])).rows[0].n,1);
   assert.equal((await db.query("SELECT count(*)::int n FROM notifications WHERE event_key=$1",['cancel-session:'+session.id])).rows[0].n,1);
   const calendar=(await request('student','calendar?from=2026-11-01&to=2026-11-30')).data;assert.equal(calendar.find(x=>x.source_type==='session').status,'cancelled');assert.equal(calendar.find(x=>x.source_type==='homework').status,'published');
  });
  await t.test('custom skills are saved case-insensitively and profile avatar is private',async()=>{
   const profile=(await request('student','profile')).data;
   const oldSkills=profile.skills.map(s=>s.id);
   assert.ok(profile.skill_options.some(s=>s.name==='PyTorch'));
   const body={bio:profile.bio,skills:oldSkills,resume_file_id:profile.resume_file_id,custom_skills:['Test Stack','test stack']};
   assert.equal((await request('student','profile','PATCH',body)).status,200);
   const updated=(await request('student','profile')).data;
   assert.equal(updated.skills.filter(s=>s.name.toLowerCase()==='test stack').length,1);
   assert.equal((await request('student','profile','PATCH',{...body,custom_skills:[]})).status,200);
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
   const invalid=await fetch(base+'profile/avatar',{method:'PUT',headers:{cookie:cookies.student},body:'not an image'});
   assert.equal(invalid.status,400);
   const uploaded=await fetch(base+'profile/avatar',{method:'PUT',headers:{cookie:cookies.student},body:png});
   assert.equal(uploaded.status,200);
   assert.equal((await request('student','me')).data.has_avatar,true);
   const image=await fetch(base+'profile/avatar',{headers:{cookie:cookies.student}});
   assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');
   assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
   assert.equal((await request('other','profile/avatar')).status,404);
   assert.equal((await request('student','profile/avatar','DELETE')).status,200);
   assert.equal((await request('student','me')).data.has_avatar,false);
  });
  await t.test('hackathon covers can be uploaded by their creator and viewed by logged-in students',async()=>{
   const h=(await request('teacher','hackathons','POST',{title:'Cover test'})).data;
   const filename='hackathons/'+h.id+'/cover';
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
   const put=who=>fetch(base+filename,{method:'PUT',headers:{cookie:cookies[who]},body:png});
   assert.equal((await put('student')).status,403);
   assert.equal((await put('teacher2')).status,404);
   assert.equal((await put('teacher')).status,200);
   const studentList=(await request('student','hackathons')).data;
   assert.equal(studentList.find(x=>x.id===h.id).has_cover,true);
   assert.equal(studentList.find(x=>x.id===h.id).cover_data,undefined);
   const cover=await fetch(base+filename,{headers:{cookie:cookies.student}});
   assert.equal(cover.status,200);
   assert.deepEqual(Buffer.from(await cover.arrayBuffer()),png);
   assert.equal((await request('teacher',filename,'DELETE')).status,200);
   assert.equal((await request('student',filename)).status,404);
  });
  await t.test('profile and achievement require personal files even for the owner',async()=>{
   const upload=await fetch(base+'profile/files?filename=resume.pdf',{method:'POST',headers:{cookie:cookies.student},body:'%PDF-1.4'});
   assert.equal(upload.status,200);
   const {id}=await upload.json();
   assert.equal((await db.query('SELECT purpose FROM stored_files WHERE id=$1',[id])).rows[0].purpose,'personal');
   await assert.rejects(db.query("UPDATE stored_files SET purpose='library' WHERE id=$1",[id]),{code:'23514',constraint:'stored_files_purpose_material_check'});
   const profile=()=>request('student','profile','PATCH',{resume_file_id:id});
   const certificate=()=>request('student','achievements','POST',{certificate_file_id:id,title:'Test',contribution:'Test',result:'participation'});
   await db.query("UPDATE stored_files SET purpose='schedule' WHERE id=$1",[id]);
   assert.equal((await profile()).status,404);
   assert.equal((await certificate()).status,404);
   await db.query("UPDATE stored_files SET purpose='personal' WHERE id=$1",[id]);
   assert.equal((await profile()).status,200);
   assert.equal((await certificate()).status,200);
  });
  await t.test('file upload is authorised and text is indexed in separate knowledge database',async()=>{
   const endpoint='library/upload?'+new URLSearchParams({offering_id:'1',filename:'notes.sql',title:'Внешний ключ',lesson_no:'1'});
   const denied=await fetch(base+endpoint,{method:'POST',headers:{cookie:cookies.student},body:'SELECT 1;'});assert.equal(denied.status,404);
   const result=await fetch(base+endpoint,{method:'POST',headers:{cookie:cookies.teacher},body:'-- Внешний ключ обеспечивает ссылочную целостность.\nSELECT 1;'});assert.equal(result.status,200);const saved=await result.json();file=saved.id;material=saved.material_id;
   assert.equal((await db.query('SELECT purpose FROM stored_files WHERE id=$1',[file])).rows[0].purpose,'library');
   await assert.rejects(db.query("UPDATE stored_files SET purpose='personal' WHERE id=$1",[file]),{code:'23514',constraint:'stored_files_purpose_material_check'});
   for(let i=0;i<70;i++){const f=(await db.query('SELECT status FROM stored_files WHERE id=$1',[file])).rows[0];if(f.status==='ready')break;if(f.status==='error')throw Error('Indexing failed');await new Promise(r=>setTimeout(r,100));}
   assert.equal((await db.query('SELECT status FROM stored_files WHERE id=$1',[file])).rows[0].status,'ready');
   assert.equal((await db.query('SELECT lesson_no FROM materials WHERE id=$1',[material])).rows[0].lesson_no,1);
   assert.equal((await fetch(base+'files/'+file,{headers:{cookie:cookies.other}})).status,404);assert.equal((await fetch(base+'files/'+file,{headers:{cookie:cookies.student}})).status,200);
   const search=await request('student','assistant/search','POST',{query:'внешний ключ'});assert.equal(search.status,200);assert.equal(search.data.mode,'search');assert.ok(search.data.sources.length);assert.equal(Number(search.data.sources[0].page),1);
   const payload=JSON.stringify({
    query:'внешний ключ',
    allowed_files:[file],
    owner_id:'1',
    explain:true,
    nonce:randomUUID(),
    timestamp:Date.now()
   });
   const signature=createHmac(
    'sha256',env.ASSISTANT_SHARED_SECRET
   ).update('/internal/search'+String.fromCharCode(10)+payload).digest('hex');

   const fallback=await fetch(
    'http://127.0.0.1:3001/internal/search',{
     method:'POST',
     headers:{'x-signature':signature},
     body:payload
    }
   );

   assert.equal(fallback.status,200);
   const fallbackData=await fallback.json();
   assert.equal(fallbackData.mode,'search');
   assert.ok(fallbackData.sources.length);
   assert.match(fallbackData.answer,/недоступно/);

   const savedEvidence=await aiDb.query('SELECT * FROM answer_evidence WHERE conversation_id=$1 ORDER BY citation_no',[search.data.conversation_id]);
   assert.equal(savedEvidence.rowCount,search.data.sources.length);
   assert.deepEqual(savedEvidence.rows.map(x=>x.portal_file_id),search.data.sources.map(x=>x.portal_file_id));
   const snapshot=(await aiDb.query('SELECT s.* FROM source_snapshots s JOIN answer_citations ac ON ac.snapshot_id=s.id WHERE ac.message_id=$1 LIMIT 1',[savedEvidence.rows[0].message_id])).rows[0];
   await assert.rejects(aiDb.query('UPDATE source_snapshots SET content=$2 WHERE id=$1',[snapshot.id,'changed']),{code:'23514'});
   await assert.rejects(aiDb.query("INSERT INTO answer_citations(message_id,citation_no,snapshot_id) SELECT id,1,$2 FROM messages WHERE conversation_id=$1 AND role='user'",[search.data.conversation_id,snapshot.id]),{code:'23514'});
   const before=await aiDb.query('SELECT count(*)::int n FROM messages WHERE conversation_id=$1',[search.data.conversation_id]);
   await assert.rejects(aiDb.query('CALL save_rag_answer($1,$2,$3,$4,$5,$6,$7::jsonb)',[search.data.conversation_id,'1','Question','Answer','search',1,JSON.stringify([{portal_file_id:file,material_id:material,version:1,page:0,title:'Bad',content:'Bad'}])]),{code:'23514'});
   assert.equal((await aiDb.query('SELECT count(*)::int n FROM messages WHERE conversation_id=$1',[search.data.conversation_id])).rows[0].n,before.rows[0].n);
   await aiDb.query('DELETE FROM chunks WHERE document_id=(SELECT id FROM documents WHERE portal_file_id=$1)',[file]);
   assert.equal((await aiDb.query('SELECT count(*)::int n FROM answer_evidence WHERE conversation_id=$1',[search.data.conversation_id])).rows[0].n,savedEvidence.rowCount);
   await aiDb.query("INSERT INTO chunks(document_id,page,ordinal,content) SELECT id,1,0,'Внешний ключ обеспечивает ссылочную целостность.' FROM documents WHERE portal_file_id=$1",[file]);
   const ownCourse=await request('student','assistant/search','POST',{query:'внешний ключ',course_id:1});assert.equal(ownCourse.status,200);assert.ok(ownCourse.data.sources.length);
   const differentCourse=await request('student','assistant/search','POST',{query:'внешний ключ',course_id:2});assert.equal(differentCourse.status,200);assert.equal(differentCourse.data.sources.length,0);
   for(const query of ['объясни мне пожалуйста что такое внешний ключ','внешнй клюич','внешн']){
    const found=await request('student','assistant/search','POST',{query});assert.equal(found.status,200);assert.ok(found.data.sources.length,query);assert.ok(found.data.sources.every(s=>!('content' in s)));assert.equal(new Set(found.data.sources.map(s=>s.portal_file_id+':'+s.page)).size,found.data.sources.length);
   }
   const hidden=await request('other','assistant/search','POST',{query:'внешний ключ'});assert.equal(hidden.data.sources.length,0);
   const stolen=await request('other','assistant/search','POST',{query:'ключ',conversation_id:search.data.conversation_id});assert.notEqual(stolen.status,200);
   await request('teacher','library/'+material,'PATCH',{published:false});assert.equal((await request('student','assistant/search','POST',{query:'внешний ключ'})).data.sources.length,0);assert.equal((await fetch(base+'files/'+file,{headers:{cookie:cookies.student}})).status,404);
   assert.ok((await aiDb.query('SELECT count(*)::int n FROM messages')).rows[0].n>0);
  });
  await t.test('Python lesson attachment can be downloaded through versioned library',async()=>{
   const bytes='print("example")\n';
   const endpoint='library/upload?'+new URLSearchParams({offering_id:'1',filename:'demo.py',title:'Python example',lesson_no:'11'});
   const uploaded=await fetch(base+endpoint,{method:'POST',headers:{cookie:cookies.teacher},body:bytes});
   assert.equal(uploaded.status,200);
   const saved=await uploaded.json();
   const download=await fetch(base+'files/'+saved.id,{headers:{cookie:cookies.student}});
   assert.equal(download.status,200);
   assert.match(download.headers.get('content-disposition'),/^attachment/);
   assert.equal(await download.text(),bytes);
   const record=(await db.query('SELECT purpose FROM stored_files WHERE id=$1',[saved.id])).rows[0];
   assert.equal(record.purpose,'library');
  });
  await t.test('uploaded PDF is parsed and its page can be found without a model',async()=>{
   const stream='BT /F1 16 Tf 36 150 Td (Relational database integrity) Tj ET';
   const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
   let pdf='%PDF-1.4\n';const offsets=[0];for(const [i,o] of objects.entries()){offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${o}\nendobj\n`;}
   const xref=Buffer.byteLength(pdf);pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
   const result=await fetch(base+'library/upload?'+new URLSearchParams({offering_id:'1',filename:'database.pdf',title:'PDF test'}),{method:'POST',headers:{cookie:cookies.teacher},body:pdf});assert.equal(result.status,200);const saved=await result.json();
   let f;for(let i=0;i<100;i++){f=(await db.query('SELECT status,error,page_count FROM stored_files WHERE id=$1',[saved.id])).rows[0];if(f.status==='ready'||f.status==='error')break;await new Promise(r=>setTimeout(r,100));}
   assert.equal(f.status,'ready',f.error);assert.equal(f.page_count,1);
   const found=await request('student','assistant/search','POST',{query:'Relational database integrity'});assert.equal(found.status,200);assert.ok(found.data.sources.some(x=>x.portal_file_id===saved.id&&x.page===1));
  });
  await t.test('achievement snapshots route decisions to correct teacher, with concurrent decision protection',async()=>{
   const hack=(await request('teacher','hackathons','POST',{title:'Тестовый хакатон'})).data;
   achievement=(await request('student','achievements','POST',{hackathon_id:hack.id,title:'Проект',contribution:'Мой вклад',github_url:'https://github.com/example/project',result:'participation'})).data;
   credit=(await request('student','credit-requests','POST',{offering_id:1,achievement_id:achievement.id,requested_scope:'assignment'})).data;
   assert.equal((await request('other','achievements/'+achievement.id,'PATCH',{title:'Чужое'})).status,404);
   assert.equal((await request('student','achievements/'+achievement.id,'PATCH',{github_url:'https://github.com.evil.net/example/project'})).status,400);
   const edited=await request('student','achievements/'+achievement.id,'PATCH',{contribution:'Уточнённый вклад',github_url:'https://gitverse.ru/example/project'});
   assert.equal(edited.status,200);assert.equal(edited.data.contribution,'Уточнённый вклад');
   assert.equal((await request('student','credit-requests')).data.find(r=>r.id===credit.id).snapshot.contribution,'Мой вклад');
   assert.equal((await request('other','credit-requests')).data.length,0);
   assert.equal((await request('teacher2',`credit-requests/${credit.id}/decision`,'POST',{version:1,status:'approved',decision_scope:'whole_course',comment:'Чужой'})).status,404);
   const results=await Promise.all(['approved','rejected'].map(status=>request('teacher',`credit-requests/${credit.id}/decision`,'POST',{version:1,status,decision_scope:'assignment',comment:'Решение'})));
   assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
   const r=(await db.query('SELECT * FROM credit_requests WHERE id=$1',[credit.id])).rows[0];assert.equal(r.snapshot.contribution,'Мой вклад');assert.equal((await db.query('SELECT count(*)::int n FROM credit_history WHERE request_id=$1',[credit.id])).rows[0].n,1);
   assert.equal((await request('student','notifications/read','POST',{})).status,200);assert.ok((await request('student','notifications')).data.every(x=>x.read_at));
  });
  await t.test('new assignments appear in the calendar and notifications link directly to them',async()=>{
   const starts_at=new Date(Date.now()+86400000).toISOString(),due_at=new Date(Date.now()+2*86400000).toISOString();
   const s=await request('teacher','sessions','POST',{offering_id:1,title:'Практика',starts_at});assert.equal(s.status,200);
   const task=await request('teacher','homework','POST',{session_id:s.data.id,title:'Построить схему',description:'Условие задания',due_at});assert.equal(task.status,200);
   const assignment=(await request('student','assessments')).data.find(a=>a.homework_id===task.data.id);
   assert.ok(assignment);
   assert.equal((await request('student','assessments/'+assignment.id+'/submit','POST',{url:'https://example.org/malware.exe'})).status,400);
   const notifications=(await request('student','notifications')).data;
   assert.ok(notifications.some(n=>n.event_key==='homework:'+task.data.id&&n.href.startsWith('#calendar/homework-'+task.data.id+'?date=')));
   assert.ok(!(await request('other','notifications')).data.some(n=>n.event_key==='homework:'+task.data.id));
   const from=new Date(Date.now()-86400000).toISOString().slice(0,10),to=new Date(Date.now()+4*86400000).toISOString().slice(0,10);
   assert.ok((await request('student',`calendar?from=${from}&to=${to}`)).data.some(x=>x.source_type==='homework'&&x.source_id===task.data.id));
  });
  await t.test('external contest is graded for the correct student and persists through deadline week',async()=>{
   assert.equal((await request('teacher','calendar-events','POST',{offering_id:1,kind:'deadline',title:'Unsafe contest',event_date:'2099-01-14',url:'https://example.org/evil.exe'})).status,400);
   const created=await request('teacher','calendar-events','POST',{offering_id:1,kind:'deadline',title:'External contest regression',event_date:'2099-01-14',url:'https://example.org/contest'});
   assert.equal(created.status,200);
   await db.query("UPDATE calendar_events SET created_at='2099-01-01T12:00:00+03:00' WHERE id=$1",[created.data.id]);
   await db.query("UPDATE assessments SET created_at='2099-01-01T12:00:00+03:00' WHERE event_id=$1",[created.data.id]);
   const a=(await request('teacher','assessments')).data.find(a=>a.event_id===created.data.id);
   assert.equal(a.kind,'homework');assert.equal(a.all_day,true);assert.equal(a.event_url,'https://example.org/contest');
   for(const [from,to] of [['2098-12-29','2099-01-04'],['2099-01-05','2099-01-11'],['2099-01-12','2099-01-18']]){
    const list=await request('student','calendar?active_work=true&from='+from+'&to='+to);
    assert.equal(list.status,200);
    assert.ok(list.data.some(x=>x.assessment_id===a.id),from);
   }
   const next=await request('student','calendar?active_work=true&from=2099-01-19&to=2099-01-25');
   assert.ok(!next.data.some(x=>x.assessment_id===a.id));
   assert.equal((await request('teacher2','assessments/'+a.id+'/roster')).status,404);
   const results={rows:[{student_id:1,decision:'accepted',points:42,grade:5,version:0}]};
   assert.equal((await request('teacher','assessments/'+a.id+'/results','POST',results)).status,200);
   const own=(await request('student','assessments')).data.find(x=>x.id===a.id);
   assert.equal(Number(own.result.points),42);assert.equal(own.result.grade,5);assert.ok(own.result.reviewed_at);
   assert.ok(!(await request('other','assessments')).data.some(x=>x.id===a.id));
  });
  await t.test('contest submission uses authenticated name and validates participant ID',async()=>{
   assert.equal((await request('teacher','assessments','POST',{offering_id:1,kind:'test',title:'Unsafe contest',due_at:'2099-01-14T12:00:00+03:00',submission_format:'contest',contest_url:'https://example.org/archive.zip'})).status,400);
   const created=await request('teacher','assessments','POST',{offering_id:1,kind:'test',title:'Contest submission',description:'Solve tasks',due_at:'2099-01-14T12:00:00+03:00',max_points:100,submission_format:'contest',contest_url:'https://example.org/contest'});
   assert.equal(created.status,200);
   const id=created.data.id,path='assessments/'+id;
   assert.equal(created.data.submission_format,'contest');
   assert.equal((await request('student',path+'/submit','POST',{contest_participant_id:' '})).status,400);
   assert.equal((await request('other',path+'/submit','POST',{contest_participant_id:'42'})).status,404);
   const submitted=await request('student',path+'/submit','POST',{contest_participant_id:' 0042 ',contest_participant_name:'Forged'});
   assert.equal(submitted.status,200);
   assert.equal(submitted.data.contest_participant_id,'0042');
   const account=await request('student','me');
   assert.equal(submitted.data.contest_participant_name,account.data.name);
   const roster=await request('teacher',path+'/roster');
   const entry=roster.data.find(r=>r.id===account.data.id);
   assert.equal(entry.contest_participant_id,'0042');
   assert.equal((await request('teacher2',path,'PATCH',{submission_format:'standard'})).status,404);
   assert.equal((await request('teacher',path+'/results','POST',{rows:[{student_id:account.data.id,decision:'accepted',grade:5,points:70,version:submitted.data.version}]})).status,200);
   assert.equal((await request('student',path+'/submit','POST',{contest_participant_id:'other'})).status,409);
   const result=(await request('student','assessments')).data.find(a=>a.id===id);
   assert.equal(result.result.contest_participant_id,'0042');
   assert.equal(result.event_url,'https://example.org/contest');
  });
  await t.test('schedule displays published class announcements for the right group',async()=>{
   const week=(await request('teacher','schedule')).data;
   const event_date=week.week_from;
   const announcement=await request('teacher','calendar-events','POST',{offering_id:1,kind:'announcement',title:'Подключение к занятию',event_date,url:'https://example.org/class',description:'Принести готовую схему'});
   assert.equal(announcement.status,200);
   const own=(await request('student','schedule')).data.announcements;
   assert.ok(own.some(x=>x.source_type==='event'&&x.source_id===announcement.data.id&&x.url==='https://example.org/class'&&x.starts_at===null));
   assert.ok(!(await request('other','schedule')).data.announcements.some(x=>x.source_id===announcement.data.id&&x.source_type==='event'));
   const nextDate=new Date(Date.parse(event_date+'T12:00:00Z')+7*86400000).toISOString().slice(0,10);
   const next=await request('teacher','calendar-events','POST',{offering_id:1,kind:'announcement',title:'На следующей неделе',event_date:nextDate});
   assert.equal(next.status,200);assert.ok(!(await request('student','schedule')).data.announcements.some(x=>x.source_id===next.data.id&&x.source_type==='event'));
   assert.ok((await request('student',`calendar?from=${nextDate}&to=${nextDate}`)).data.some(x=>x.source_type==='event'&&x.source_id===next.data.id));
   await request('teacher','calendar-events/'+announcement.data.id,'PATCH',{status:'draft'});
   assert.ok(!(await request('student','schedule')).data.announcements.some(x=>x.source_id===announcement.data.id&&x.source_type==='event'));
  });
  await t.test('teacher sets assessment and completion requirements only for their own subject',async()=>{
   const body={assessment_type:'graded_credit',completion_conditions:'Сдать три лабораторные и контрольную'};
   assert.equal((await request('student','offerings/1/requirements','PATCH',body)).status,404);
   assert.equal((await request('teacher2','offerings/1/requirements','PATCH',body)).status,404);
   assert.equal((await request('teacher','offerings/1/requirements','PATCH',{...body,assessment_type:'unknown'})).status,400);
   assert.equal((await request('teacher','offerings/1/requirements','PATCH',body)).status,200);
   const course=(await request('student','offerings')).data.find(o=>o.id===1);assert.equal(course.assessment_type,'graded_credit');assert.equal(course.completion_conditions,body.completion_conditions);
  });
  await t.test('rescheduled classes retain work and attendance and show a warning for the original week',async()=>{
   const week=(await request('teacher','schedule')).data.week_from,next=new Date(Date.parse(week+'T12:00:00Z')+7*86400000).toISOString().slice(0,10);
   const entries=[{key:'own',sheet:'2 курс',day:'Понедельник',lesson:1,time:'09:00 — 10:30',group:'A',subgroup:1,week:'upper',title:'Базы данных (Практические)'},{key:'other',sheet:'2 курс',day:'Понедельник',lesson:1,time:'09:00 — 10:30',group:'B',subgroup:1,week:'upper',title:'Другой предмет'}];
   await db.query('INSERT INTO schedule_imports(checksum,entries,source_url,created_by,published_at) VALUES($1,$2,$3,4,now())',['move-fixture',JSON.stringify(entries),'https://example.org/schedule']);
   const s=(await request('teacher','sessions','POST',{offering_id:1,title:'Лекция для переноса',starts_at:week+'T09:00:00+03:00'})).data;
   const h=(await request('teacher','homework','POST',{session_id:s.id,title:'Схема',description:'Построить схему',due_at:next+'T18:00:00+03:00'})).data;
   assert.equal((await request('teacher',`sessions/${s.id}/attendance`,'PUT',{student_id:1,status:'present'})).status,200);
   const b={offering_id:1,session_id:s.id,original_starts_at:week+'T09:00:00+03:00',starts_at:next+'T11:00:00+03:00',reason:'Смена аудитории'};
   assert.equal((await request('teacher2','sessions/reschedule','POST',b)).status,404);
   assert.equal((await request('student','sessions/reschedule','POST',b)).status,404);
   const moved=await request('teacher','sessions/reschedule','POST',b);assert.equal(moved.status,200);assert.equal(moved.data.id,s.id);assert.ok(moved.data.rescheduled_at);
   const schedule=(await request('student','schedule')).data;assert.equal(schedule.entries[0].reschedule.session_id,s.id);assert.ok(schedule.announcements.some(x=>x.source_type==='session'&&x.source_id===s.id));
   const own=(await request('teacher','schedule')).data;assert.deepEqual([...new Set(own.entries.map(x=>x.group))],['A']);assert.equal(own.entries[0].editable_offering_id,1);
   assert.equal((await request('other','schedule')).data.entries[0].reschedule,null);
   assert.ok((await request('student',`calendar?from=${next}&to=${next}`)).data.some(x=>x.source_type==='session'&&x.source_id===s.id));
   assert.ok(!(await request('student',`calendar?from=${week}&to=${week}`)).data.some(x=>x.source_type==='session'&&x.source_id===s.id));
   assert.equal((await db.query('SELECT session_id FROM homework WHERE id=$1',[h.id])).rows[0].session_id,s.id);
   assert.equal((await request('teacher',`sessions/${s.id}/roster`)).data.students.find(x=>x.id===1).status,'present');
   assert.ok((await request('student','notifications')).data.some(n=>n.event_key.startsWith(`reschedule:${s.id}:`)&&n.href===`#calendar/session-${s.id}?date=${next}`));
  });
  await t.test('project role preferences notify only matching subscribers once per project',async()=>{
   assert.equal((await request('student','project-interests','PUT',{topics:['ml'],roles:['data_scientist'],enabled:true})).status,200);
   assert.equal((await request('other','project-interests','PUT',{topics:['web'],roles:['frontend'],enabled:true})).status,200);
   assert.equal((await request('teacher','project-interests','PUT',{topics:['ml'],roles:['data_scientist'],enabled:true})).status,200);
   assert.equal((await request('student','project-interests','PUT',{topics:['unknown'],roles:[],enabled:true})).status,400);
   assert.deepEqual((await request('student','project-interests')).data.roles,['data_scientist']);
   const project=(await request('teacher','projects','POST',{title:'ML-проект',description:'Нейросеть для рекомендаций'})).data;
   assert.ok(!(await request('student','notifications')).data.some(n=>n.event_key==='project-match:'+project.id));
   await request('teacher',`projects/${project.id}/roles`,'POST',{title:'Backend-разработчик',skills:'Python',capacity:1});
   assert.ok(!(await request('student','notifications')).data.some(n=>n.event_key==='project-match:'+project.id));
   await request('teacher',`projects/${project.id}/roles`,'POST',{title:'Data Scientist',skills:'ML, Python',capacity:2});
   await request('teacher',`projects/${project.id}/roles`,'POST',{title:'Data Scientist',skills:'ML',capacity:1});
   const found=(await request('student','notifications')).data.filter(n=>n.event_key==='project-match:'+project.id);
   assert.equal(found.length,1);assert.equal(found[0].href,'#projects/project-'+project.id);
   const recommendations=await request('student','assistant/projects','POST',{query:'Найди проект Data Scientist'});
   assert.equal(recommendations.status,200);
   assert.ok(recommendations.data.positions.some(r=>r.id===project.id&&r.position==='Data Scientist'&&r.free_places>0));
   assert.ok(!(await request('teacher','assistant/projects','POST',{query:'Найди проект ML'})).data.positions.some(r=>r.id===project.id));
   assert.ok(!(await request('other','notifications')).data.some(n=>n.event_key==='project-match:'+project.id));
   assert.ok(!(await request('teacher','notifications')).data.some(n=>n.event_key==='project-match:'+project.id));
   await request('student','project-interests','PUT',{topics:['ml'],roles:['data_scientist'],enabled:false});
   const muted=(await request('teacher','projects','POST',{title:'Другой ML-проект',description:'Machine learning'})).data;
   await request('teacher',`projects/${muted.id}/roles`,'POST',{title:'Data Scientist',skills:'ML',capacity:1});
   assert.ok(!(await request('student','notifications')).data.some(n=>n.event_key==='project-match:'+muted.id));
  });
  await t.test('teacher marks attendance on site and own full name can be edited',async()=>{
   const list=await request('teacher','teaching-roster?offering_id=1');assert.equal(list.status,200);assert.ok(list.data.some(s=>s.id===1));
   assert.equal((await request('teacher2','teaching-roster?offering_id=1')).status,404);
   const s=(await request('teacher','sessions','POST',{offering_id:1,title:'Журнал',starts_at:new Date().toISOString()})).data;
   assert.equal((await request('teacher',`sessions/${s.id}/attendance`,'PUT',{student_id:1,status:'present'})).status,200);
   assert.equal((await request('teacher2',`sessions/${s.id}/attendance`,'PUT',{student_id:1,status:'absent'})).status,403);
   assert.equal((await request('teacher',`sessions/${s.id}/attendance`,'PUT',{student_id:1,status:'absent'})).status,400);
   assert.equal((await request('teacher',`sessions/${s.id}/attendance`,'PUT',{student_id:1,status:'absent',reason:'Исправление'})).status,200);
   assert.equal((await request('teacher',`sessions/${s.id}/roster`)).data.students.find(x=>x.id===1).status,'absent');
   assert.equal((await request('student','assistant/attendance-summary')).status,403);
   const teacherAttendance=await request('teacher','assistant/attendance-summary?course_id=1');
   assert.equal(teacherAttendance.status,200);
   assert.ok(teacherAttendance.data.some(r=>r.offering_id===1&&r.student_id===1&&r.absent>=1));
   assert.ok((await request('teacher2','assistant/attendance-summary?course_id=1')).data.length===0);
   assert.equal((await request('student','profile','PATCH',{name:'Тестовый Студент',bio:'',skills:[]})).status,200);
   assert.equal((await request('student','me')).data.name,'Тестовый Студент');
   assert.equal((await request('other','me')).data.name,'other');
  });
  await t.test('students can change timetable subgroup but cannot change memberships',async()=>{
   const fixture=[{key:'group-a',sheet:'2 курс',day:'Понедельник',lesson:1,time:'09:00 — 10:30',group:'A',subgroup:1,week:'upper',title:'Group A'}, {key:'group-b',sheet:'3 курс',day:'Вторник',lesson:2,time:'10:45 — 12:15',group:'B',subgroup:2,week:'upper',title:'Group B'}, {key:'group-c',sheet:'4 курс',day:'Среда',lesson:3,time:'12:30 — 14:00',group:'C',subgroup:1,week:'upper',title:'Group C'}];
   await db.query('INSERT INTO schedule_imports(checksum,entries,source_url,created_by,published_at) VALUES($1,$2,$3,4,now())',['group-fixture',JSON.stringify(fixture),'https://example.org/schedule']);
   assert.deepEqual((await request('student','schedule')).data.entries.map(x=>x.group),['A']);
   assert.equal((await request('teacher','schedule')).data.entries.length,1);
   assert.equal((await request('coordinator','schedule')).data.entries.length,3);
   const memberships = () => db.query('SELECT * FROM memberships ORDER BY user_id, group_id, starts_on');
   const before = (await memberships()).rows;
   assert.equal((await request('student','profile/group','POST',{group:'B',subgroup:2})).status,404);
   assert.equal((await request('student','profile/subgroup','POST',{subgroup:3})).status,400);
   assert.equal((await request('teacher','profile/subgroup','POST',{subgroup:2})).status,403);
   assert.deepEqual(await request('student','profile/subgroup','POST',{subgroup:2}),
    {status:200,data:{ok:true,subgroup:2}});
   const profile = (await request('student','profile')).data;
   assert.deepEqual(profile.groups.map(g=>g.name),['A']);
   assert.equal(profile.subgroup,2);
   const schedule = (await request('student','schedule')).data;
   assert.deepEqual(schedule.entries.map(x=>x.group),['A']);
   assert.equal(schedule.subgroup,2);
   assert.deepEqual((await memberships()).rows,before);
  });
  await t.test('headman assignments stay inside memberships when a term is shortened', async () => {
   const {id: user_id} = (await db.query(
    "INSERT INTO users(name,email,role,password_hash) VALUES('Head','period@test.local','headman',$1) RETURNING id",
    [hash],
   )).rows[0];
   const {id: group_id} = (await db.query("INSERT INTO groups(name) VALUES('Headman period test') RETURNING id")).rows[0];
   const starts_on = '2030-01-01';
   await db.query('INSERT INTO memberships(user_id, group_id, starts_on) VALUES($1,$2,$3)', [user_id, group_id, starts_on]);
   const add = (start, end) => db.query(
    'INSERT INTO headman_assignments(user_id, group_id, starts_on, ends_on) VALUES($1,$2,$3,$4)',
    [user_id, group_id, start, end],
   );
   await assert.rejects(add('2029-12-01', '2029-12-31'), {code:'23514'});
   await add('2030-02-01', '2030-02-28');
   await add('2030-03-01', null);
   const finish = ends_on => request('coordinator','memberships/end','POST',{user_id,group_id,starts_on,ends_on});
   assert.equal((await finish('2030-02-15')).status,409);
   assert.equal((await db.query('SELECT ends_on FROM memberships WHERE user_id=$1',[user_id])).rows[0].ends_on,null);
   await db.query("DELETE FROM headman_assignments WHERE user_id=$1 AND starts_on='2030-03-01'",[user_id]);
   await assert.rejects(db.query("UPDATE memberships SET ends_on='2030-02-15' WHERE user_id=$1",[user_id]), {code:'23514'});
   assert.equal((await finish('2030-02-15')).status,200);
   const assignments = await db.query('SELECT ends_on::text AS ends_on FROM headman_assignments WHERE user_id=$1',[user_id]);
   assert.deepEqual(assignments.rows,[{ends_on:'2030-02-15'}]);
  });
  await t.test('coordinator confirms replacements and cancels future headman assignments', async () => {
   const {id: groupId} = (await db.query("INSERT INTO groups(name) VALUES('Replacement test') RETURNING id")).rows[0];
   const users = await db.query(
    "INSERT INTO users(name,email,role,password_hash) VALUES ('Previous','previous@test.local','student',$1),('Next','next@test.local','student',$1) RETURNING id",
    [hash],
   );
   const [previousId, nextId] = users.rows.map(row => row.id);
   await db.query(
    "INSERT INTO memberships(user_id, group_id, starts_on) VALUES($1,$3,'2020-01-01'),($2,$3,'2020-01-01')",
    [previousId, nextId, groupId],
   );
   const assign = (userId, start, extra = {}) => request('coordinator','headmen','POST',{
    user_id:userId, group_id:groupId, starts_on:start, ...extra,
   });
   const first = await assign(previousId, '2020-01-01');
   assert.equal(first.status,200);
   const id = first.data.id;
   for (const actor of ['previous','next']) {
    const login = await fetch(base+'login', {
     method:'POST',
     headers:{'Content-Type':'application/json'},
     body:JSON.stringify({email:actor+'@test.local',password:'integration-pass'}),
    });
    assert.equal(login.status,200);
    cookies[actor] = login.headers.get('set-cookie').split(';')[0];
   }
   const cancel = (role, assignmentId) => request(role,'headmen/'+assignmentId,'DELETE');
   assert.equal((await cancel('coordinator', id)).status,409);
   assert.equal((await assign(nextId, '2099-10-01')).status,409);

   const confirmed = {replace_assignment_id:id};
   await db.query('ALTER TABLE headman_assignments ADD CONSTRAINT fixture_reject_new_headman CHECK (user_id <> '+nextId+')');
   try {
    assert.equal((await assign(nextId, '2099-10-01', confirmed)).status,400);
    assert.equal((await db.query('SELECT ends_on FROM headman_assignments WHERE id=$1',[id])).rows[0].ends_on,null);
   } finally {
    await db.query('ALTER TABLE headman_assignments DROP CONSTRAINT fixture_reject_new_headman');
   }

   const replacement = await assign(nextId, '2099-10-01', { ...confirmed, ends_on:'2099-10-31' });
   assert.equal(replacement.status,200);
   assert.equal((await request('previous','me')).data.role,'headman');
   assert.equal((await request('next','me')).data.role,'student');
   assert.equal((await db.query('SELECT ends_on::text FROM headman_assignments WHERE id=$1',[id])).rows[0].ends_on,'2099-09-30');
   assert.equal((await assign(previousId, '2099-10-01', {replace_assignment_id:replacement.data.id})).status,409);
   assert.equal((await assign(previousId, '2099-09-01', confirmed)).status,409);
   assert.equal((await cancel('student', replacement.data.id)).status,403);
   assert.equal((await cancel('coordinator', replacement.data.id)).status,200);
   const directory = await request('coordinator','directory');
   assert.deepEqual(directory.data.headmen.filter(row=>row.group_id===groupId).map(row=>row.id),[id]);
  });
  await t.test('joint groups share one set of materials, homework, roster and notifications',async()=>{
   assert.equal((await request('teacher2','offerings/1/groups','PUT',{groups:['A','B']})).status,404);
   assert.equal((await request('teacher','offerings/1/groups','PUT',{groups:['A','B']})).status,200);
   const shared=(await request('other','offerings')).data.find(o=>o.id===1);assert.ok(shared);assert.deepEqual(shared.group_names,['A','B']);
   assert.ok((await request('other','library')).data.some(m=>m.offering_id===1));
   assert.ok((await request('other','assistant/search','POST',{query:'Relational database integrity',course_id:1})).data.sources.length);
   const s=(await request('teacher','sessions','POST',{offering_id:1,title:'Общее занятие',starts_at:new Date().toISOString()})).data;
   const work=(await request('teacher','homework','POST',{session_id:s.id,title:'Общее ДЗ',description:'Одно задание для обеих групп',due_at:new Date(Date.now()+86400000).toISOString()})).data;
   assert.ok((await request('student','homework')).data.some(h=>h.id===work.id));assert.ok((await request('other','homework')).data.some(h=>h.id===work.id));
   assert.ok((await request('other','notifications')).data.some(n=>n.event_key==='homework:'+work.id));
   const roster=(await request('teacher',`sessions/${s.id}/roster`)).data.students;assert.ok(roster.some(x=>x.id===1));assert.ok(roster.some(x=>x.id===3));
   const head=(await db.query("INSERT INTO users(name,email,role,password_hash) SELECT 'Староста B','joint-head@test.local','headman',password_hash FROM users WHERE id=1 RETURNING id")).rows[0].id;
   await db.query("INSERT INTO memberships(user_id,group_id,starts_on) VALUES($1,2,'2020-01-01');",[head]);await db.query("INSERT INTO headman_assignments(user_id,group_id,starts_on) VALUES($1,2,'2020-01-01')",[head]);
   const login=await fetch(base+'login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'joint-head@test.local',password:'integration-pass'})});cookies.jointHead=login.headers.get('set-cookie').split(';')[0];
   await request('teacher',`sessions/${s.id}/attendance`,'PUT',{student_id:1,status:'present'});
   const headData=(await request('jointHead',`sessions/${s.id}/roster`)).data;const headRoster=headData.students;assert.ok(headRoster.some(x=>x.id===3));assert.ok(!headRoster.some(x=>x.id===1));assert.ok(!headData.history.some(h=>h.student_id===1));
   assert.equal((await request('jointHead',`sessions/${s.id}/attendance`,'PUT',{student_id:1,status:'present'})).status,400);
   assert.equal((await request('jointHead',`sessions/${s.id}/attendance`,'PUT',{student_id:3,status:'present'})).status,200);
   const date=new Date(Date.now()+3*3600000).toISOString().slice(0,10);
   assert.equal((await fetch(base+`offerings/1/attendance.xlsx?from=${date.slice(0,8)}01&to=${date}`,{headers:{cookie:cookies.jointHead}})).status,200);
   const teacherSchedule=(await request('teacher','schedule')).data;assert.deepEqual([...new Set(teacherSchedule.entries.map(x=>x.group))].sort(),['A','B']);
   await request('teacher',`sessions/${s.id}/cancel`,'POST',{reason:'Общая отмена'});
   assert.ok((await request('other','notifications')).data.some(n=>n.event_key==='cancel-session:'+s.id));
   assert.equal((await db.query('SELECT count(*)::int n FROM homework WHERE id=$1',[work.id])).rows[0].n,1);
   await db.query("INSERT INTO groups(name) VALUES('ИСАД-101'),('ИСАД-102')");assert.ok(!(await request('teacher','offerings/1/groups')).data.options.some(g=>g.name.startsWith('ИСАД-10')));
   assert.equal((await request('teacher','offerings/1/groups','PUT',{groups:['A']})).status,200);assert.ok(!(await request('other','library')).data.some(m=>m.offering_id===1));
  });
  await t.test('coursework requirements, deadlines and progress are scoped to joint groups',async()=>{
   const upload=await fetch(base+'library/upload?'+new URLSearchParams({offering_id:1,filename:'requirements.txt',title:'Требования',draft:'coursework'}),{method:'POST',headers:{cookie:cookies.teacher},body:'Требования к курсовой работе'});assert.equal(upload.status,200);const f=await upload.json();
   assert.equal((await fetch(base+'files/'+f.id,{headers:{cookie:cookies.student}})).status,404);
   const body={offering_id:1,title:'Курсовая БД',event_date:'2099-12-10',requirements_file_id:f.id,description:'Проектирование базы данных'};
   assert.equal((await request('student','coursework','POST',body)).status,404);assert.equal((await request('teacher2','coursework','POST',body)).status,404);
   assert.equal((await request('teacher','coursework','POST',{...body,offering_id:2})).status,404);
   const created=await request('teacher','coursework','POST',body);assert.equal(created.status,200);const eid=created.data.id;
   assert.equal((await request('student','coursework')).data.find(x=>x.id===eid).event_date,'2099-12-10');
   assert.equal((await request('other','coursework')).data.length,0);
   const cal=(await request('student','calendar?from=2099-12-01&to=2099-12-31')).data.find(x=>x.source_type==='event'&&x.source_id===eid);assert.equal(cal.kind,'coursework');assert.equal(cal.starts_at,null);assert.equal(cal.requirements_url,'/api/files/'+f.id);
   assert.equal((await fetch(base+ 'files/'+f.id,{headers:{cookie:cookies.student}})).status,200);
   await request('teacher','offerings/1/groups','PUT',{groups:['A','B']});assert.ok((await request('other','coursework')).data.some(x=>x.id===eid));
   assert.equal((await request('student',`calendar-events/${eid}/progress`,'POST',{done:true})).status,200);assert.equal((await request('other','coursework')).data.find(x=>x.id===eid).done,false);
   const note=(await request('student','notifications')).data.find(x=>x.event_key==='coursework:'+eid);assert.match(note.href,new RegExp('event-'+eid));
   const attendance=(await request('student','attendance')).data;assert.ok(attendance.length);assert.ok(attendance.every(x=>Number.isFinite(Date.parse(x.starts_at))));
  });
  await t.test('teachers create debts atomically and only students book their own debt days',async()=>{
   const roster=(await request('teacher','offerings/1/students')).data;assert.ok(roster.some(s=>s.id===1&&s.group_name==='A'));assert.ok(roster.some(s=>s.id===3&&s.group_name==='B'));
   const b={offering_id:1,student_ids:[1,3],reason:'Лабораторная работа',source:'Журнал преподавателя'};
   assert.equal((await request('student','debts','POST',b)).status,403);assert.equal((await request('teacher2','debts','POST',b)).status,404);
   assert.equal((await request('teacher','debts','POST',{...b,student_ids:[1,5]})).status,400);assert.equal((await db.query('SELECT count(*)::int n FROM debts')).rows[0].n,0);
   const created=await request('teacher','debts','POST',b);assert.equal(created.status,200);assert.equal(created.data.length,2);
   const d=created.data.find(x=>x.student_id===1),otherDebt=created.data.find(x=>x.student_id===3);
   assert.equal((await request('student','debts')).data.length,1);
   const r=(await request('teacher','retakes','POST',{offering_id:1,starts_at:'2099-01-01T09:00:00+03:00',room:'А-100',capacity:1,kind:'debt_day',debt_ids:[d.id,otherDebt.id]})).data;
   assert.equal((await request('teacher2',`retakes/${r.id}/register`,'POST',{debt_id:d.id})).status,403);
   assert.equal((await request('other',`retakes/${r.id}/register`,'POST',{debt_id:d.id})).status,400);
   assert.equal((await request('teacher',`retakes/${r.id}/register`,'POST',{debt_id:d.id})).status,403);
   assert.equal((await request('student',`retakes/${r.id}/register`,'POST',{debt_id:d.id})).status,200);
   assert.equal((await request('other',`retakes/${r.id}/register`,'POST',{debt_id:otherDebt.id})).status,409);
   assert.equal((await request('teacher',`retakes/${r.id}/result`,'POST',{debt_id:d.id,result:'passed',note:'Сдано'})).status,200);
   assert.equal((await request('student','debts')).data[0].closed,true);
   assert.ok((await request('student','notifications')).data.some(n=>n.event_key==='debt:'+d.id&&n.href==='#debts'));
  });
  await t.test('debt days are distinct, moves preserve bookings and cancellations let students rebook',async()=>{
   const d=(await request('teacher','debts','POST',{offering_id:1,student_id:1,reason:'Новый долг',source:'Журнал'})).data;
   const day=(await request('teacher','retakes','POST',{offering_id:1,kind:'debt_day',starts_at:'2099-02-01T10:00:00+03:00',room:'101',capacity:10,debt_ids:[d.id]})).data;
   assert.equal(day.kind,'debt_day');assert.equal((await request('student',`retakes/${day.id}/register`,'POST',{debt_id:d.id})).status,200);
   const move={starts_at:'2099-02-02T11:00:00+03:00',room:'202',reason:'Изменение аудитории'};
   assert.equal((await request('student',`retakes/${day.id}/move`,'POST',move)).status,403);
   assert.equal((await request('teacher2',`retakes/${day.id}/move`,'POST',move)).status,404);
   assert.equal((await request('teacher',`retakes/${day.id}/move`,'POST',{...move,reason:''})).status,400);
   const moved=await request('teacher',`retakes/${day.id}/move`,'POST',move);assert.equal(moved.status,200,JSON.stringify(moved)+output);
   const reg=(await request('student','registrations')).data.find(x=>x.retake_id===day.id);assert.equal(reg.kind,'debt_day');assert.equal(reg.room,'202');assert.equal(reg.starts_at,'2099-02-02T08:00:00.000Z');assert.ok(reg.previous_starts_at);
   assert.ok((await request('student','notifications')).data.some(n=>n.event_key===`retake-change:${day.id}:2`));
   assert.equal((await request('teacher',`retakes/${day.id}/cancel`,'POST',{reason:'Болезнь'})).status,200);
   assert.equal((await request('teacher',`retakes/${day.id}/result`,'POST',{debt_id:d.id,result:'passed',note:'Нельзя'})).status,409);
   assert.equal((await request('student',`retakes/${day.id}/register`,'POST',{debt_id:d.id})).status,409);
   assert.equal((await request('teacher',`retakes/${day.id}/move`,'POST',move)).status,409);
   const replacement=(await request('teacher','retakes','POST',{offering_id:1,kind:'debt_day',starts_at:'2099-03-01T10:00:00+03:00',room:'303',capacity:10,debt_ids:[d.id]})).data;
   assert.equal((await request('student',`retakes/${replacement.id}/register`,'POST',{debt_id:d.id})).status,200);
   assert.equal((await request('student','registrations')).data.find(x=>x.retake_id===day.id).status,'cancelled');
   assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE object_type='retake' AND object_id=$1",[day.id])).rows[0].n,2);
  });
  await t.test('teacher assigns retakes automatically while debt days require an eligible student to opt in',async()=>{
   const debts=(await request('teacher','debts','POST',{offering_id:1,student_ids:[1,3],reason:'Экзамен',source:'Ведомость'})).data;
   const d=debts.find(d=>d.student_id===1),other=debts.find(d=>d.student_id===3);
   const body={offering_id:1,kind:'retake',starts_at:'2099-04-01T09:00:00+03:00',room:'404',debt_ids:[d.id]};
   assert.equal((await request('teacher2','retakes','POST',body)).status,404);
   assert.equal((await request('teacher','retakes','POST',{...body,debt_ids:[]})).status,400);
   const retake=await request('teacher','retakes','POST',body);assert.equal(retake.status,200);const rid=retake.data.id;
   assert.ok((await request('student','registrations')).data.some(x=>x.retake_id===rid));
   assert.ok(!(await request('other','retakes')).data.some(x=>x.id===rid));
   assert.equal((await request('student',`retakes/${rid}/register`,'POST',{debt_id:d.id})).status,403);
   assert.ok((await request('student','calendar?from=2099-04-01&to=2099-04-01')).data.some(x=>x.source_type==='retake'&&x.source_id===rid));
   assert.ok(!(await request('other','calendar?from=2099-04-01&to=2099-04-01')).data.some(x=>x.source_type==='retake'&&x.source_id===rid));
   assert.ok((await request('student','notifications')).data.some(n=>n.event_key==='retake-day:'+rid));
   const day=(await request('teacher','retakes','POST',{...body,kind:'debt_day',starts_at:'2099-04-03T10:00:00+03:00',capacity:3,debt_ids:[other.id]})).data;
   assert.ok(!(await request('other','registrations')).data.some(x=>x.retake_id===day.id));
   assert.ok(!(await request('student','retakes')).data.some(x=>x.id===day.id));
   assert.equal((await request('student',`retakes/${day.id}/register`,'POST',{debt_id:d.id})).status,403);
   assert.equal((await request('other',`retakes/${day.id}/register`,'POST',{debt_id:other.id})).status,200);
  });
  for (const first of ['student','teacher','concurrent']) {
   await t.test('one active booking per debt across meeting types: '+first,async()=>{
    const debt=await request('teacher','debts','POST',{offering_id:1,student_id:1,reason:'Лабораторная',source:'Журнал'});
    assert.equal(debt.status,200);
    const id=debt.data.id;
    const body={offering_id:1,room:'501',debt_ids:[id]};
    const day=await request('teacher','retakes','POST',{...body,kind:'debt_day',capacity:2,starts_at:'2099-06-05T10:00:00+03:00'});
    assert.equal(day.status,200);
    const register=()=>request('student','retakes/'+day.data.id+'/register','POST',{debt_id:id});
    const assign=()=>request('teacher','retakes','POST',{...body,kind:'retake',starts_at:'2099-06-03T10:00:00+03:00'});
    const responses=first==='concurrent'?await Promise.all([register(),assign()]):
     first==='student'?[await register(),await assign()]:[await assign(),await register()];
    const statuses=responses.map(r=>r.status);
    assert.deepEqual(first==='concurrent'?statuses.sort():statuses,[200,409]);
    const records=await db.query('SELECT retake_id FROM retake_registrations WHERE debt_id=$1',[id]);
    assert.equal(records.rowCount,1);
    const meeting=records.rows[0].retake_id;
    assert.equal((await request('teacher','retakes/'+meeting+'/result','POST',{debt_id:id,result:'failed',note:'Повторная попытка'})).status,200);
    assert.equal((await (meeting===day.data.id?assign():register())).status,200);
   });
  }
  await t.test('expired debt day automatically marks open debts for retake, without assigning date',async()=>{
   const debts=(await request('teacher','debts','POST',{offering_id:1,student_ids:[1,3],reason:'После дня сдачи',source:'Журнал'})).data;
   const open=debts.find(d=>d.student_id===1), closed=debts.find(d=>d.student_id===3);
   const meeting=await request('teacher','retakes','POST',{offering_id:1,kind:'debt_day',starts_at:'2099-07-01T10:00:00+03:00',room:'101',capacity:5,debt_ids:[open.id,closed.id]});
   assert.equal(meeting.status,200);
   const rid=meeting.data.id;
   assert.equal((await request('student','retakes/'+rid+'/register','POST',{debt_id:open.id})).status,200);
   assert.equal((await request('other','retakes/'+rid+'/register','POST',{debt_id:closed.id})).status,200);
   assert.equal((await request('student','debts')).data.find(d=>d.id===open.id).retake_required,false);
   assert.equal((await request('teacher','retakes/'+rid+'/result','POST',{debt_id:closed.id,result:'passed',note:'Принято'})).status,200);
   await db.query("UPDATE retakes SET starts_at=now()-interval '2 days' WHERE id=$1",[rid]);
   assert.equal((await request('student','debts')).data.find(d=>d.id===open.id).retake_required,true);
   assert.equal((await request('other','debts')).data.find(d=>d.id===closed.id).retake_required,false);
   assert.ok(!(await request('student','registrations')).data.some(x=>x.debt_id===open.id&&x.kind==='retake'));
   const next=await request('teacher','retakes','POST',{offering_id:1,kind:'retake',starts_at:'2099-07-02T10:00:00+03:00',room:'101',debt_ids:[open.id]});
   assert.equal(next.status,200,JSON.stringify(next));
   assert.equal((await request('student','debts')).data.find(d=>d.id===open.id).retake_required,false);
  });
  await t.test('primary and reserve retakes assign debts automatically and transfer only with capacity',async()=>{
   const ds=(await request('teacher','debts','POST',{offering_id:1,student_ids:[1,3],reason:'Резерв',source:'Журнал'})).data;
   const one=ds.find(d=>d.student_id===1),two=ds.find(d=>d.student_id===3);
   const body={offering_id:1,kind:'retake',starts_at:'2099-08-01T10:00:00+03:00',room:'101',capacity:1,debt_ids:[one.id,two.id]};
   assert.equal((await request('teacher','retakes','POST',body)).status,400);
   const primary=await request('teacher','retakes','POST',{...body,reserve:{starts_at:'2099-08-02T10:00:00+03:00',room:'102',capacity:2}});
   assert.equal(primary.status,200,JSON.stringify(primary));
   const id=primary.data.id;
   const reserve=(await db.query('SELECT id FROM retakes WHERE reserve_of=$1',[id])).rows[0].id;
   const booked=(await db.query('SELECT debt_id,retake_id FROM retake_registrations WHERE debt_id=ANY($1::int[]) ORDER BY debt_id',[[one.id,two.id]])).rows;
   assert.equal(booked.length,2);
   assert.equal(booked[0].retake_id,id);
   assert.equal(booked[1].retake_id,reserve);
   assert.equal((await request('other','retakes/'+reserve+'/transfer','POST',{target_id:id,debt_id:two.id})).status,409);
   assert.equal((await request('student','retakes/'+id+'/transfer','POST',{target_id:reserve,debt_id:two.id})).status,403);
   assert.equal((await request('student','retakes/'+id+'/transfer','POST',{target_id:reserve,debt_id:one.id})).status,200);
   assert.ok(!(await request('student','registrations')).data.some(x=>x.retake_id===id&&x.debt_id===one.id));
   assert.ok((await request('student','registrations')).data.some(x=>x.retake_id===reserve&&x.debt_id===one.id));
   assert.equal((await request('other','retakes/'+reserve+'/transfer','POST',{target_id:id,debt_id:two.id})).status,200);
   const counts=(await db.query('SELECT debt_id,count(*)::int AS n FROM retake_registrations WHERE debt_id=ANY($1::int[]) GROUP BY debt_id',[[one.id,two.id]])).rows;
   assert.ok(counts.every(row=>row.n===1));
   assert.equal((await request('teacher','retakes','POST',{...body,capacity:2})).status,409);
   const move=(retakeId,starts_at)=>request('teacher','retakes/'+retakeId+'/move','POST',{starts_at,room:'101',reason:'Test date order'});
   assert.equal((await move(id,'2099-08-03T10:00:00+03:00')).status,409);
   assert.equal((await move(reserve,'2099-07-31T10:00:00+03:00')).status,409);
   assert.equal((await move(id,'2099-08-01T11:00:00+03:00')).status,200);
   const parallel=await Promise.all([move(id,'2099-08-01T15:00:00+03:00'),move(reserve,'2099-08-01T12:00:00+03:00')]);
   assert.deepEqual(parallel.map(result=>result.status).sort(),[200,409]);
   const pair=(await db.query('SELECT p.starts_at<r.starts_at AS correct_order FROM retakes r JOIN retakes p ON p.id=r.reserve_of WHERE r.id=$1',[reserve])).rows[0];
   assert.equal(pair.correct_order,true);
  });
  await t.test('staff can create contacts, owner can edit and unrelated student cannot',async()=>{
   const bad=await request('student','contacts','POST',{name:'Demo',phone:'+70000000000',position:'Demo'});
   assert.equal(bad.status,403);
   const made=await request('teacher','contacts','POST',{name:'Demo',phone:'+70000000000',position:'Demo'});
   assert.equal(made.status,200,JSON.stringify(made));
   assert.equal(made.data.user_id,2);
   assert.equal(made.data.phone,'+70000000000');
   const body={name:'Demo',phone:'+70000000001',position:'Demo'};
   assert.equal((await request('teacher2','contacts/'+made.data.id,'PATCH',body)).status,404);
   assert.equal((await request('teacher','contacts/'+made.data.id,'PATCH',body)).status,200);
  });
  await t.test('retake results close only selected students from one group atomically',async()=>{
   const debts=(await request('teacher','debts','POST',{offering_id:1,student_ids:[1,3],reason:'Итоговая работа',source:'Ведомость'})).data;
   const a=debts.find(x=>x.student_id===1),b=debts.find(x=>x.student_id===3);
   const r=(await request('teacher','retakes','POST',{offering_id:1,kind:'retake',starts_at:'2099-05-01T09:00:00+03:00',room:'505',debt_ids:[a.id,b.id]})).data;
   const body={group_name:'A',debt_ids:[a.id]};
   assert.equal((await request('student',`retakes/${r.id}/results`,'POST',body)).status,403);
   assert.equal((await request('teacher2',`retakes/${r.id}/results`,'POST',body)).status,404);
   assert.equal((await request('teacher',`retakes/${r.id}/results`,'POST',{...body,debt_ids:[a.id,b.id]})).status,400);
   assert.ok((await db.query('SELECT closed FROM debts WHERE id=ANY($1::int[])',[[a.id,b.id]])).rows.every(x=>!x.closed));
   assert.equal((await request('teacher',`retakes/${r.id}/results`,'POST',body)).status,200);
   const registrations=(await request('teacher','registrations')).data.filter(x=>x.retake_id===r.id);assert.equal(registrations.find(x=>x.debt_id===a.id).result,'passed');assert.equal(registrations.find(x=>x.debt_id===b.id).result,null);assert.equal(registrations.find(x=>x.debt_id===b.id).group_name,'B');
   assert.equal((await db.query('SELECT closed FROM debts WHERE id=$1',[a.id])).rows[0].closed,true);assert.equal((await db.query('SELECT closed FROM debts WHERE id=$1',[b.id])).rows[0].closed,false);
   assert.ok((await request('student','notifications')).data.some(n=>n.event_key===`retake-result:${r.id}:${a.id}`));
  });
  await t.test('lesson materials can be edited, supplemented and removed only by their teacher',async()=>{
   const link=await request('teacher','library','POST',{offering_id:1,title:'Задание занятия 4',lesson_no:4,url:'https://example.org/lesson4',kind:'practice',description:'Условие'});assert.equal(link.status,200);const mid=link.data.id;
   assert.equal((await request('student',`library/${mid}`,'PATCH',{title:'Чужая правка'})).status,404);
   assert.equal((await request('teacher2',`library/${mid}`,'PATCH',{lesson_no:5})).status,404);
   const change=await request('teacher',`library/${mid}`,'PATCH',{title:'Практика № 5',lesson_no:5,description:'Новое условие',url:'https://example.org/lesson5',kind:'practice',author:'Преподаватель',topic:'Ключи'});assert.equal(change.status,200);
   const material=(await request('student','library')).data.find(m=>m.id===mid);assert.equal(material.lesson_no,5);assert.equal(material.description,'Новое условие');assert.equal(material.url,'https://example.org/lesson5');
   assert.equal((await request('teacher',`library/${mid}`,'PATCH',{lesson_no:1000})).status,400);
   const endpoint='library/upload?'+new URLSearchParams({offering_id:1,material_id:mid,filename:'lesson5.txt'});
   assert.equal((await fetch(base+endpoint,{method:'POST',headers:{cookie:cookies.teacher2},body:'No'})).status,404);
   const upload=await fetch(base+endpoint,{method:'POST',headers:{cookie:cookies.teacher},body:'Уникальная проверка приложения пятого занятия'});assert.equal(upload.status,200);const f=await upload.json();assert.equal(f.material_id,mid);
   assert.equal((await request('student','library')).data.find(m=>m.id===mid).files.length,1);
   assert.equal((await request('teacher',`library/${mid}`,'PATCH',{url:'https://example.org/unsafe'})).status,400);
   assert.equal((await request('student',`library/${mid}/files/${f.id}`,'DELETE',{})).status,404);
   assert.equal((await request('teacher2',`library/${mid}/files/${f.id}`,'DELETE',{})).status,404);
   assert.equal((await request('teacher',`library/${mid}/files/${f.id}`,'DELETE',{})).status,200);
   assert.equal((await request('student','library')).data.find(m=>m.id===mid).files.length,0);assert.equal((await fetch(base+'files/'+f.id,{headers:{cookie:cookies.student}})).status,404);
   assert.ok(!(await request('student','assistant/search','POST',{query:'Уникальная проверка приложения'})).data.sources.some(x=>x.portal_file_id===f.id));
   const readHistory = async () => {
    const response = await request('teacher', 'materials/'+mid+'/history');
    assert.equal(response.status,200);
    return response.data;
   };
   const versions = await readHistory();
   assert.deepEqual(versions.map(v=>[v.version,v.snapshot.description,v.files.map(file=>file.id)]), [
    [4,'Новое условие',[]],
    [3,'Новое условие',[f.id]],
    [2,'Новое условие',[]],
    [1,'Условие',[]],
   ]);
   assert.equal(versions[1].snapshot.topic,'Ключи');
   assert.equal((await request('teacher2','materials/'+mid+'/history')).status,404);
   const reupload = () => fetch(base+endpoint,{method:'POST',headers:{cookie:cookies.teacher},body:'Уникальная проверка приложения пятого занятия'});
   assert.equal((await (await reupload()).json()).id,f.id);
   assert.equal((await (await reupload()).json()).id,f.id);
   const restored = await readHistory();
   assert.equal(restored[0].version,5);
   assert.deepEqual(restored[0].files.map(file=>file.id),[f.id]);
   assert.deepEqual(restored[1].files,[]);
   const protectedFile=(await db.query('SELECT cw.requirements_file_id,f.material_id FROM coursework cw JOIN stored_files f ON f.id=cw.requirements_file_id LIMIT 1')).rows[0];
   assert.equal((await request('teacher',`library/${protectedFile.material_id}/files/${protectedFile.requirements_file_id}`,'DELETE',{})).status,409);
   assert.ok((await db.query('SELECT 1 FROM material_history WHERE material_id=$1',[mid])).rowCount);assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE object_type='material' AND object_id=$1",[mid])).rows[0].n,2);
  });
  await t.test('dated timetable journals are scoped, concurrent-safe and cancellation is persistent',async()=>{
   const config={anchor_monday:'2026-12-07',anchor_week:'upper'};
   assert.equal((await request('teacher','schedule/calendar','PUT',config)).status,403);
   assert.equal((await request('coordinator','schedule/calendar','PUT',{...config,anchor_monday:'2026-12-08'})).status,400);
   assert.equal((await request('coordinator','schedule/calendar','PUT',config)).status,200);
   const entry={group:'A',subgroup:1,week:'upper',day:'Четверг',title:'Базы данных (Практические)',time:'09:00 — 10:30',room:'101'};
   await db.query("INSERT INTO schedule_imports(checksum,entries,source_url,created_by,published_at) VALUES('journal-calendar-test',$1,'https://example.org',4,now()+interval '1 second')",[JSON.stringify([entry,{...entry,group:'B'},{...entry,subgroup:2}])]);
   const before=(await db.query('SELECT count(*)::int n FROM sessions WHERE offering_id=1')).rows[0].n;
   assert.equal((await request('student','offerings/1/journal-calendar?month=2026-12')).status,403);
   assert.equal((await request('teacher2','offerings/1/journal-calendar?month=2026-12')).status,404);
   const calendar=await request('teacher','offerings/1/journal-calendar?month=2026-12');assert.equal(calendar.status,200);
   const slots=calendar.data.classes.filter(s=>s.scheduled);assert.equal(slots.length,2);assert.deepEqual(slots[0].group_names,['A','B']);
   assert.equal((await db.query('SELECT count(*)::int n FROM sessions WHERE offering_id=1')).rows[0].n,before);
   const body={month:'2026-12',slot_key:slots[0].slot_key};
   assert.equal((await request('teacher','offerings/1/journal-calendar/open','POST',{...body,slot_key:'forged'})).status,409);
   const opened=await Promise.all([request('teacher','offerings/1/journal-calendar/open','POST',body),request('teacher','offerings/1/journal-calendar/open','POST',body)]);
   assert.ok(opened.every(r=>r.status===200),JSON.stringify(opened)+output);assert.equal(opened[0].data.id,opened[1].data.id);const sid=opened[0].data.id;
   assert.equal((await db.query('SELECT count(*)::int n FROM sessions WHERE offering_id=1')).rows[0].n,before+1);
   const roster=await request('teacher',`sessions/${sid}/roster`);const studentId=roster.data.students[0].id;
   assert.ok(roster.data.students.every(s=>Array.isArray(s.group_names)));
   assert.equal((await request('teacher',`sessions/${sid}/attendance`,'PUT',{student_id:studentId,status:'present'})).status,200);
   assert.equal((await request('teacher',`sessions/${sid}/cancel`,'POST',{reason:'Занятие отменено',request_key:'journal-cancel-test'})).status,200);
   const reopened=await request('teacher','offerings/1/journal-calendar/open','POST',body);assert.equal(reopened.data.id,sid);assert.equal(reopened.data.cancelled,true);
   const after=(await request('teacher','offerings/1/journal-calendar?month=2026-12')).data.classes;
   assert.equal(after.filter(s=>s.schedule_slot_key===body.slot_key).length,1);assert.equal(after.find(s=>s.id===sid).cancelled,true);
   assert.equal((await db.query('SELECT status FROM attendance WHERE session_id=$1 AND student_id=$2',[sid,studentId])).rows[0].status,'present');
   assert.equal((await request('teacher',`sessions/${sid}/attendance`,'PUT',{student_id:studentId,status:'absent',reason:'No'})).status,409);
   const manual=await request('teacher','sessions','POST',{offering_id:1,title:'Дополнительное занятие',starts_at:slots[1].starts_at});assert.equal(manual.status,200);
   const same=(await request('teacher','offerings/1/journal-calendar/open','POST',{month:'2026-12',slot_key:slots[1].slot_key})).data;assert.equal(same.id,manual.data.id);
  });
  await t.test('separate teaching groups preserve isolation and cannot silently merge or duplicate',async()=>{
   await db.query("INSERT INTO groups(name) VALUES('SeparateC'),('SeparateD'),('SeparateE'),('SeparateF')");
   assert.equal((await request('student','offerings/1/groups','POST',{group:'SeparateC'})).status,404);
   assert.equal((await request('teacher2','offerings/1/groups','POST',{group:'SeparateC'})).status,404);
   assert.equal((await request('teacher','offerings/1/groups','POST',{group:'Unknown'})).status,400);
   const added=await request('teacher','offerings/1/groups','POST',{group:'SeparateC'});assert.equal(added.status,200);
   const separate=added.data;assert.notEqual(separate.id,1);assert.deepEqual(separate.group_names,['SeparateC']);
   assert.equal((await db.query('SELECT count(*)::int n FROM materials WHERE offering_id=$1',[separate.id])).rows[0].n,0);
   const groupC=(await db.query("SELECT id FROM groups WHERE name='SeparateC'")).rows[0].id;
   const user=(await db.query("INSERT INTO users(name,email,role,password_hash) VALUES('New group student','group-c@test.local','student',$1) RETURNING id",[hash])).rows[0];
   await db.query("INSERT INTO memberships(user_id,group_id,starts_on) VALUES($1,$2,'2020-01-01')",[user.id,groupC]);
   const login=await fetch(base+'login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'group-c@test.local',password:'integration-pass'})});
   assert.equal(login.status,200);cookies.groupC=login.headers.get('set-cookie').split(';')[0];
   const available=(await request('groupC','offerings')).data;assert.ok(available.some(o=>o.id===separate.id));assert.ok(!available.some(o=>o.id===1));
   assert.ok(!(await request('groupC','library')).data.some(m=>m.offering_id===1));
   assert.equal((await request('teacher','offerings/1/groups','POST',{group:'SeparateC'})).status,409);
   const before=(await request('teacher','offerings/1/groups')).data.selected;
   assert.equal((await request('teacher','offerings/1/groups','PUT',{groups:[...before,'SeparateC']})).status,409);
   assert.deepEqual((await request('teacher','offerings/1/groups')).data.selected,before);
   const concurrent=await Promise.all([request('teacher','offerings/1/groups','POST',{group:'SeparateD'}),request('teacher','offerings/1/groups','POST',{group:'SeparateD'})]);
   assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
   assert.equal((await request('coordinator','offerings/1/groups','POST',{group:'SeparateE'})).status,200);
   assert.equal((await request('teacher',`offerings/${separate.id}/groups`,'PUT',{groups:['SeparateC','SeparateF']})).status,200);
   assert.deepEqual((await request('teacher',`offerings/${separate.id}/groups`)).data.selected,['SeparateC','SeparateF']);
  });
  await t.test('transfer keeps past homework and grades visible without adding them to current points', async () => {
   const {id: userId} = (await db.query(
    "INSERT INTO users(name,email,role,password_hash) VALUES('Transfer','transfer@test.local','student',$1) RETURNING id",
    [hash],
   )).rows[0];
   const [oldGroup, newGroup] = (await db.query(
    "INSERT INTO groups(name) VALUES('Transfer A'),('Transfer B') RETURNING id",
   )).rows.map(row => row.id);
   const {today, yesterday} = (await db.query(
    'SELECT msk_today()::text AS today, (msk_today()-1)::text AS yesterday',
   )).rows[0];
   await db.query("INSERT INTO memberships(user_id, group_id, starts_on, ends_on) VALUES($1,$2,'2020-01-01',msk_today()+6)", [userId, oldGroup]);
   const [oldOffering, newOffering, sharedOffering] = (await db.query(
    "INSERT INTO offerings(course_id,teacher_id,group_id,semester) VALUES (1,2,$1,'transfer'),(1,5,$2,'transfer'),(2,2,$1,'transfer') RETURNING id",
    [oldGroup, newGroup],
   )).rows.map(row => row.id);
   await db.query('INSERT INTO offering_groups(offering_id, group_id) VALUES($1,$2)', [sharedOffering, newGroup]);
   async function homework(offeringId, delta, title) {
    const {id: sessionId} = (await db.query(
     "INSERT INTO sessions(offering_id,title,starts_at) VALUES($1,$2,((msk_today()+$3::int)+time '12:00') AT TIME ZONE 'Europe/Moscow') RETURNING id",
     [offeringId, title, delta],
    )).rows[0];
    const {id: homeworkId} = (await db.query(
     "INSERT INTO homework(session_id,title,description,due_at) VALUES($1,$2,'Task',now()+interval '10 days') RETURNING id",
     [sessionId, title],
    )).rows[0];
    const {id: assessmentId} = (await db.query('SELECT id FROM assessments WHERE homework_id=$1',[homeworkId])).rows[0];
    await db.query('UPDATE assessments SET max_points=10 WHERE id=$1',[assessmentId]);
    return { homeworkId, assessmentId };
   }

   const past = await homework(oldOffering, -2, 'Past work');
   const later = await homework(oldOffering, 1, 'Future old work');
   const next = await homework(newOffering, -2, 'Work issued before transfer');
   const shared = await homework(sharedOffering, -2, 'Shared work');
   const login = await fetch(base+'login', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:'transfer@test.local',password:'integration-pass'}),
   });
   assert.equal(login.status,200);
   cookies.transfer = login.headers.get('set-cookie').split(';')[0];
   const submit = item => request('transfer','assessments/'+item.assessmentId+'/submit','POST',{answer:'Student answer'});
   const mark = (item, method) => request('transfer','homework/'+item.homeworkId+'/done',method);
   assert.equal((await submit(past)).status,200);
   assert.equal((await submit(shared)).status,200);
   assert.equal((await mark(past,'POST')).status,200);
   assert.equal((await request('teacher','assessments/'+shared.assessmentId+'/results','POST',{
    rows:[{student_id:userId, decision:'accepted', points:8, version:1}],
   })).status,200);

   await db.query("INSERT INTO headman_assignments(user_id, group_id, starts_on, ends_on) VALUES($1,$2,'2020-01-01',msk_today()+6)", [userId, oldGroup]);
   const transferBody = {
    user_id:userId, group_id:oldGroup, target_group_id:newGroup,
    starts_on:'2020-01-01', transfer_on:today,
   };
   const transfer = (actor, values = transferBody) => request(actor,'memberships/transfer','POST',values);
   assert.equal((await transfer('transfer')).status,403);
   assert.equal((await transfer('coordinator', {...transferBody,target_group_id:oldGroup})).status,400);
   const beforeTransfer=(await db.query('SELECT ends_on::text FROM memberships WHERE user_id=$1 AND group_id=$2',[userId,oldGroup])).rows[0].ends_on;
   await db.query("INSERT INTO memberships(user_id, group_id, starts_on) VALUES($1,$2,msk_today()+7)", [userId,newGroup]);
   assert.equal((await transfer('coordinator')).status,409);
   assert.equal((await db.query('SELECT ends_on::text FROM memberships WHERE user_id=$1 AND group_id=$2',[userId,oldGroup])).rows[0].ends_on,beforeTransfer);
   await db.query('DELETE FROM memberships WHERE user_id=$1 AND group_id=$2',[userId,newGroup]);
   assert.equal((await transfer('coordinator')).status,200);
   const periods = await db.query(
    'SELECT group_id, starts_on::text, ends_on::text FROM memberships WHERE user_id=$1 ORDER BY starts_on',
    [userId],
   );
   assert.deepEqual(periods.rows, [
    {group_id:oldGroup, starts_on:'2020-01-01', ends_on:yesterday},
    {group_id:newGroup, starts_on:today, ends_on:null},
   ]);
   assert.equal((await db.query('SELECT ends_on::text FROM headman_assignments WHERE user_id=$1',[userId])).rows[0].ends_on,yesterday);
   assert.equal((await submit(past)).status,404);
   assert.equal((await mark(past,'DELETE')).status,404);
   assert.equal((await mark(past,'POST')).status,404);
   assert.equal((await mark(next,'POST')).status,200);
   assert.equal((await mark(next,'DELETE')).status,200);
   assert.equal((await submit(next)).status,200);

   assert.equal((await request('teacher','assessments/'+past.assessmentId+'/results','POST',{
    rows:[{student_id:userId, decision:'accepted', points:7, grade:4, version:1}],
   })).status,200);
   const assessments = await request('transfer','assessments');
   assert.equal(assessments.status,200);
   const byId = new Map(assessments.data.map(a=>[a.id,a]));
   assert.equal(byId.get(past.assessmentId).access,'history');
   assert.equal(byId.get(past.assessmentId).result.answer,'Student answer');
   assert.equal(Number(byId.get(past.assessmentId).result.points),7);
   assert.equal(byId.get(past.assessmentId).offering_points,null);
   assert.equal(byId.has(later.assessmentId),false);
   assert.equal(byId.get(next.assessmentId).access,'current');
   assert.deepEqual(byId.get(next.assessmentId).offering_points,{points:null,maximum:null});
   assert.equal(byId.get(shared.assessmentId).access,'current');
   assert.deepEqual(byId.get(shared.assessmentId).offering_points,{points:8,maximum:10});
   const {data: homeworkRows} = await request('transfer','homework');
   assert.equal(homeworkRows.find(h=>h.id===past.homeworkId).done,true);
   assert.equal(homeworkRows.find(h=>h.id===past.homeworkId).access,'history');
   assert.equal(homeworkRows.find(h=>h.id===next.homeworkId).done,false);
  });
  await t.test('future timetable publication changes only dates from its effective start', async () => {
   const current = (await request('student','schedule')).data.id;
   const entry = {
    group:'A', subgroup:1, day:'Четверг', title:'Базы данных (Практические)',
    time:'13:00 — 14:30', room:'Future room',
   };
   const entries = [{...entry,week:'upper'},{...entry,week:'lower'}];
   const {id} = (await db.query(
    "INSERT INTO schedule_imports(checksum,entries,source_url,created_by) VALUES('future-version',$1,'https://example.org',4) RETURNING id",
    [JSON.stringify(entries)],
   )).rows[0];
   const publish = date => request('coordinator','schedule/'+id+'/publish','POST',{effective_from:date});
   assert.equal((await publish('2000-01-01')).status,400);
   const published = await publish('2099-12-15');
   assert.equal(published.status,200);
   assert.equal(published.data.effective_from,'2099-12-15');
   assert.equal((await publish('2099-12-15')).data.unchanged,true);
   assert.equal((await publish('2099-12-16')).status,409);
   assert.equal((await request('student','schedule')).data.id,current);

   const journal = await request('teacher','offerings/1/journal-calendar?month=2099-12');
   assert.equal(journal.status,200);
   const slots = journal.data.classes.filter(item=>item.scheduled);
   const before = slots.filter(item=>item.starts_at.slice(0,10)<'2099-12-15');
   const after = slots.filter(item=>item.starts_at.slice(0,10)>='2099-12-15');
   assert.ok(before.length > 0 && after.length > 0);
   assert.ok(before.every(item=>item.room==='101'));
   assert.ok(after.every(item=>item.room==='Future room'));
   const archived = await request('teacher','offerings/1/journal-calendar/open','POST',{month:'2099-12',slot_key:before[0].slot_key});
   assert.equal(archived.status,200);
   assert.equal(archived.data.room,'101');
   const upcoming = await request('teacher','offerings/1/journal-calendar/open','POST',{month:'2099-12',slot_key:after[0].slot_key});
   assert.equal(upcoming.status,200);
   assert.equal(upcoming.data.room,'Future room');
  });
  await t.test('publishing a changed timetable reconciles saved sessions without losing homework', async () => {
   const month = '2099-12';
   const before = await request('teacher','offerings/1/journal-calendar?month='+month);
   const saved = before.data.classes.find(item=>!item.scheduled && item.room==='Future room');
   assert.ok(saved);
   const {id: homeworkId} = (await db.query(
    "INSERT INTO homework(session_id,title,description,due_at) VALUES($1,'Keep homework','Example','2100-01-01') RETURNING id",
    [saved.id],
   )).rows[0];
   const manual = await request('teacher','sessions','POST',{
    offering_id:1, title:'Внеплановая пара', starts_at:'2099-12-17T19:00:00+03:00',
   });
   assert.equal(manual.status,200);

   const entries = ['upper','lower'].map(week=>({
    group:'A', subgroup:1, day:'Четверг', title:'Базы данных (Практические)',
    time:'15:00 — 16:30', room:'New room', week,
   }));
   const {id} = (await db.query(
    "INSERT INTO schedule_imports(checksum,entries,source_url,created_by) VALUES('timetable-conflict',$1,'https://example.org',4) RETURNING id",
    [JSON.stringify(entries)],
   )).rows[0];
   const path = 'schedule/'+id+'/publish';
   const date = {effective_from:'2099-12-15'};
   const publish = body => request('coordinator',path,'POST',{...date,...body});

   assert.equal((await publish({})).status,409);
   const check = await publish({review:true});
   assert.equal(check.status,200);
   assert.deepEqual(check.data.conflicts.map(row=>row.id),[saved.id]);
   const [conflict] = check.data.conflicts;
   assert.equal(conflict.has_homework,true);
   const target = conflict.candidates.find(item=>item.room==='New room');
   assert.ok(target);
   const decisions = {[saved.id]:target.slot_key};
   assert.equal((await publish({review_token:'stale',decisions})).status,409);
   assert.equal((await publish({review_token:check.data.review_token,decisions:{}})).status,400);
   assert.equal((await db.query('SELECT published_at FROM schedule_imports WHERE id=$1',[id])).rows[0].published_at,null);

   assert.equal((await publish({review_token:check.data.review_token,decisions})).status,200);
   const after = await request('teacher','offerings/1/journal-calendar?month='+month);
   assert.equal(after.status,200);
   const moved = after.data.classes.find(item=>item.id===saved.id);
   assert.equal(moved.room,'New room');
   assert.equal(Date.parse(moved.starts_at),Date.parse(target.starts_at));
   assert.equal(moved.schedule_slot_key,target.slot_key);
   assert.equal(after.data.classes.filter(item=>item.slot_key===target.slot_key||item.schedule_slot_key===target.slot_key).length,1);
   assert.equal(after.data.classes.find(item=>item.id===manual.data.id).title,'Внеплановая пара');
   assert.equal((await db.query('SELECT session_id FROM homework WHERE id=$1',[homeworkId])).rows[0].session_id,saved.id);
  });
  await t.test('two subgroups at the same hour open two independent journals',async()=>{
   const baseEntry = {
    group:'A', week:'upper', day:'Четверг', title:'Базы данных (Практические)', time:'09:00 — 10:30',
   };
   const entries = [
    {...baseEntry,subgroup:1,room:'Hall 1'},
    {...baseEntry,subgroup:2,room:'Hall 2'},
    {...baseEntry,group:'B',subgroup:1,room:'Hall 1'},
   ];
   await db.query(
    `INSERT INTO schedule_imports(checksum,entries,source_url,created_by,published_at,effective_from)
     VALUES('separate-journals',$1,'https://example.org',4,now(),'2098-12-01')`,[JSON.stringify(entries)],
   );
   const month = '2098-12';
   const path = 'offerings/1/journal-calendar';
   const calendar = await request('teacher',path+'?month='+month);
   assert.equal(calendar.status,200);
   const slots = calendar.data.classes.filter(s=>s.scheduled);
   const sameHour = slots.filter(s=>s.starts_at===slots[0].starts_at);
   assert.equal(sameHour.length,2);
   assert.deepEqual(sameHour.map(s=>s.schedule_audience),[
    [{group:'A',subgroup:1},{group:'B',subgroup:1}],
    [{group:'A',subgroup:2}],
   ]);
   const open = slot => request('teacher',path+'/open','POST',{month,slot_key:slot.slot_key});
   const created = await Promise.all(sameHour.map(open));
   assert.ok(created.every(r=>r.status===200));
   assert.notEqual(created[0].data.id,created[1].data.id);
   assert.equal((await open(sameHour[0])).data.id,created[0].data.id);
   const reopened = await request('teacher',path+'?month='+month);
   const sameDate = reopened.data.classes.filter(s=>Date.parse(s.starts_at)===Date.parse(slots[0].starts_at));
   assert.deepEqual(sameDate.map(s=>s.room).sort(),['Hall 1','Hall 2']);
   assert.ok(sameDate.every(s=>!s.scheduled && s.schedule_audience.length));
  });
  await t.test('academic membership periods cannot overlap through API or direct SQL',async()=>{
   const user=(await db.query("INSERT INTO users(name,email,password_hash,role) VALUES('Overlap check','overlap@test.local',$1,'student') RETURNING id",[hash])).rows[0].id;
   const enroll=(group_id,starts_on,ends_on)=>request('coordinator','memberships','POST',{user_id:user,group_id,starts_on,ends_on});
   assert.equal((await enroll(1,'2020-01-01','2020-12-31')).status,200);
   assert.equal((await enroll(2,'2021-01-01',null)).status,200);
   assert.equal((await enroll(1,'2021-01-01','2021-03-01')).status,409);
   const response=await request('coordinator','memberships/end','POST',{user_id:user,group_id:1,starts_on:'2020-01-01',ends_on:'2021-01-31'});
   assert.equal(response.status,409);
   assert.equal((await db.query('SELECT ends_on::text FROM memberships WHERE user_id=$1 AND group_id=1',[user])).rows[0].ends_on,'2020-12-31');
   await assert.rejects(db.query("INSERT INTO memberships(user_id,group_id,starts_on) VALUES($1,1,'2098-01-01')",[user]),{code:'23P01',constraint:'memberships_no_overlapping_periods'});
  });
  await t.test('portal deadlines still work when assistant service is stopped',async()=>{
   children[0].kill('SIGTERM');await new Promise(r=>children[0].once('exit',r));
   assert.equal((await request('student','study-overview')).status,200);assert.equal((await request('student','assistant/search','POST',{query:'ключ'})).status,503);assert.equal((await request('student','library')).status,200);
  });
 }finally{
  for(const child of children)if(child.exitCode===null && child.signalCode===null){child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));}
  await db.end();await aiDb.end();await admin.query(`DROP DATABASE ${portalName} WITH (FORCE)`);await admin.query(`DROP DATABASE ${assistantName} WITH (FORCE)`);await admin.end();await rm(files,{recursive:true,force:true});
 }
});
