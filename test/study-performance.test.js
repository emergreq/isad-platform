import test from 'node:test';
import assert from 'node:assert/strict';
import {subjectPerformance,performancePercent} from '../client/src/study-performance.js';

test('subject performance aggregates offering results, keeps missing points unknown, and treats real zero as zero',()=>{
 const offerings=[{id:1,course_id:8,title:'Базы данных'},{id:2,course_id:8,title:'Базы данных'},{id:3,course_id:9,title:'Математика'},{id:4,course_id:10,title:'Алгоритмы'}];
 const goals=[{offeringId:1,title:'Базы данных',progress:{value:1,total:2},points:{value:40,total:100}},{offeringId:2,title:'Базы данных',progress:{value:2,total:3},points:{value:30,total:50}},{offeringId:3,title:'Математика',progress:{value:0,total:0},points:null},{offeringId:4,title:'Алгоритмы',progress:{value:0,total:1},points:{value:0,total:100}}];
 const subjects=subjectPerformance(offerings,goals);
 const db=subjects.find(s=>s.key==='course:8'),math=subjects.find(s=>s.key==='course:9'),alg=subjects.find(s=>s.key==='course:10');
 assert.equal(subjects.length,3);
 assert.equal(performancePercent(db,'works'),60);
 assert.equal(performancePercent(db,'points'),47);
 assert.equal(performancePercent(math,'works'),null);
 assert.equal(performancePercent(math,'points'),null);
 assert.equal(performancePercent(alg,'works'),0);
 assert.equal(performancePercent(alg,'points'),0);
});
