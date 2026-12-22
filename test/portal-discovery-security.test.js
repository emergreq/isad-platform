import test from 'node:test';
import assert from 'node:assert/strict';
import {workLink,repositoryLink} from '../server/submission-links.js';
import {hackathonDiscoveryQuestion,hackathonDiscoveryReply,contactQuestion,contactReply} from '../client/src/assistant-discovery.js';
import {submissionUrl} from '../client/src/submission-url.js';
import {ruleRoute} from '../server/assistant-intent.js';

test('repository evidence supports only GitHub and GitVerse project pages',()=>{
 for(const link of ['https://github.com/team/project','https://gitverse.ru/team/project'])assert.equal(repositoryLink(link),link);
 for(const link of ['https://github.com.evil.net/team/project','https://github.com@evil.net/team/project','https://github.com/team/project/releases/download/v1/a.exe','https://gitverse.ru/team/project.zip','http://github.com/team/project'])assert.throws(()=>repositoryLink(link));
});
test('work links reject unsafe scheme, host and direct downloads',()=>{
 assert.equal(workLink('https://docs.google.com/document/d/abc/edit'),'https://docs.google.com/document/d/abc/edit');
 for(const link of ['javascript:alert(1)','https://127.0.0.1/file','https://host.local/file','https://example.org/a%2eexe','https://example.org/?file=evil.exe&x=1','https://example.org/a%25252eexe','https://example.org/a.zip','https://a:b@example.org/work','https://example.org:8080/work'])assert.throws(()=>workLink(link),link);
});
test('nearby hackathons are distinguished from achievements',()=>{
 assert.equal(hackathonDiscoveryQuestion('да не хакатоны на которых я могу поучаствовать ближайшие',{intent:'hackathon'}),true);
 assert.equal(hackathonDiscoveryQuestion('Как оформить достижение хакатона?'),false);
 const reply=hackathonDiscoveryReply([{title:'Old',starts_on:'2026-11-01',ends_on:'2026-11-02'},{title:'Upcoming',starts_on:'2027-01-01'},{title:'Example',starts_on:'2027-01-01',is_demo:true}],new Date('2026-12-21T00:00:00Z'));
 assert.deepEqual(reply.cards.map(c=>c.title),['Upcoming']);
});
test('contact question resolves algorithm teacher from portal records',()=>{
 const q='найди контакт препода по алгосам';
 const subjects=[{id:1,title:'Алгоритмы и структуры данных'},{id:2,title:'Базы данных'}];
 assert.equal(contactQuestion(q),true);
 const route=ruleRoute(q,subjects);
 const result=contactReply([{name:'Куренков В. В.',telegram:'test_contact'},{name:'Зимин И. А.',telegram:'other_contact'}],[{course_id:1,teacher_id:1,teacher_name:'Владимир Вячеславович Куренков'},{course_id:2,teacher_id:2,teacher_name:'Зимин Иван Андреевич'}],route.course_id,q);
 assert.equal(result.cards.length,1);assert.equal(result.cards[0].title,'Куренков В. В.');
});

test('previously saved unsafe links are never rendered as active submission URLs',()=> {
 for(const link of ['https://raw.githubusercontent.com/team/project/main/file','https://codeload.github.com/team/project/zip/main','https://example.org/file.msix','https://example.org/file.exe%20','https://host.local./file','https://[::1]/file','javascript:alert(1)']){
  assert.equal(submissionUrl(link),'');assert.throws(()=>workLink(link));
 }
 assert.equal(submissionUrl('https://github.com/team/project',true),'https://github.com/team/project');
 assert.equal(submissionUrl('https://example.org/team/project',true),'');
});
