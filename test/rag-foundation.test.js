import {test} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
test('RAG foundation preserves versions, citations and subject boundaries in a disposable database',{skip:process.env.RUN_INTEGRATION!=='1'},async()=>{
 const source=new URL(process.env.DATABASE_URL||'postgres://isad:isad@db:5432/isad'),admin=new pg.Pool({connectionString:source.href}),name='rag_foundation_'+Date.now();await admin.query('CREATE DATABASE '+name);source.pathname='/'+name;const db=new pg.Pool({connectionString:source.href});
 try{
  await db.query(await readFile(new URL('../assistant/migrations/001_rag_foundation.sql',import.meta.url),'utf8'));
  await db.query("INSERT INTO rag.subjects(portal_subject_id,name) VALUES(1,'SQL');INSERT INTO rag.offerings(subject_id,portal_offering_id,term_label) VALUES(1,1,'test'),(1,2,'test');INSERT INTO rag.lessons(offering_id,lesson_no,topic) VALUES(1,1,'JOIN');INSERT INTO rag.materials(offering_id,portal_material_id,title,kind) VALUES(1,1,'Slides','presentation'),(2,2,'Other','guide');");
  await assert.rejects(db.query('INSERT INTO rag.lesson_materials VALUES(1,2)'),e=>e.code==='23514');
  await db.query('INSERT INTO rag.lesson_materials VALUES(1,1)');
  await db.query("INSERT INTO rag.documents(material_id,portal_file_id,title) VALUES(1,'11111111-1111-4111-8111-111111111111','slides.pdf'),(1,'22222222-2222-4222-8222-222222222222','tasks.sql');INSERT INTO rag.document_versions(document_id,version_no,portal_file_id,ingest_key,checksum,pipeline_version) VALUES(1,1,'11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111',repeat('a',64),'v1'),(1,2,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',repeat('a',64),'v2');INSERT INTO rag.chunks(version_id,page,ordinal,content) VALUES(1,1,0,'Первая версия JOIN'),(2,1,0,'Вторая версия JOIN');");
  await assert.rejects(db.query('CALL rag.publish_version(1)'));
  await db.query("UPDATE rag.document_versions SET status='ready' WHERE id=1;CALL rag.publish_version(1)");
  await assert.rejects(db.query("UPDATE rag.chunks SET content='Changed' WHERE id=1"),e=>e.code==='23514');
  await db.query("INSERT INTO rag.actors(portal_user_id) VALUES('student-1');INSERT INTO rag.conversations(id,owner_id) VALUES('33333333-3333-4333-8333-333333333333',1);INSERT INTO rag.messages(conversation_id,role,content,mode) VALUES('33333333-3333-4333-8333-333333333333','user','Question','search'),('33333333-3333-4333-8333-333333333333','assistant','Answer [1]','explanation');");
  await assert.rejects(db.query('INSERT INTO rag.answer_sources VALUES(1,1,1)'),e=>e.code==='23514');
  await db.query('INSERT INTO rag.answer_sources VALUES(2,1,1)');
  await assert.rejects(db.query("UPDATE rag.messages SET role='user' WHERE id=2"),e=>e.code==='23514');
  await db.query("UPDATE rag.document_versions SET status='ready' WHERE id=2;CALL rag.publish_version(2)");
  assert.equal((await db.query('SELECT status FROM rag.document_versions WHERE id=1')).rows[0].status,'archived');
  assert.equal((await db.query('SELECT count(*)::int n FROM rag.answer_sources WHERE chunk_id=1')).rows[0].n,1);
  await assert.rejects(db.query('DELETE FROM rag.document_versions WHERE id=1'),e=>e.code==='23514');
  await assert.rejects(db.query('UPDATE rag.materials SET offering_id=2 WHERE id=1'),e=>e.code==='23514');
  assert.equal((await db.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='rag'")).rows[0].n,14);
 } finally {
  try {
   await db.end();

   for (let attempt = 0; ; attempt++) {
    try {
     await admin.query('DROP DATABASE '+name);
     break;
    } catch (error) {
     if (error.code !== '55006' || attempt >= 4) {
      throw error;
     }
     await new Promise(resolve => setTimeout(resolve, 500));
    }
   }
  } finally {
   await admin.end();
  }
 }
});
