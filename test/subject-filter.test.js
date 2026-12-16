import {test} from 'node:test';
import assert from 'node:assert/strict';
import {subjectOptions,subjectKey,matchesSubject,matchesStudySearch} from '../client/src/subject-filter.js';
const offerings=[{id:7,course_id:1,title:'Базы данных'},{id:8,course_id:1,title:'Базы данных'},{id:9,course_id:2,title:'Алгоритмы'}];
test('subject filter combines offerings of one course and retains historical subjects',()=>{
 const options=subjectOptions(offerings,[{course_id:3,course:'Матанализ'}]);assert.equal(options.length,3);
 assert.equal(subjectKey({offering_id:7},offerings),'course:1');assert.equal(matchesSubject({offering_id:8},'course:1',offerings),true);
 assert.equal(matchesSubject({offering_id:9},'course:1',offerings),false);assert.equal(matchesSubject({offering_id:9},'',offerings),true);
});
test('search combines title, topic and subject independently of case and punctuation',()=>{
 const item={title:'Реляционная модель',course:'Базы данных',description:'Подготовить схему',topics:'JOIN и ключи'};
 assert.equal(matchesStudySearch(item,'БАЗЫ, схему'),true);assert.equal(matchesStudySearch(item,'ключи join'),true);assert.equal(matchesStudySearch(item,'python'),false);assert.equal(matchesStudySearch(item,''),true);
});
