import {chatSuggestions} from '../client/src/chat-suggestions.js';
import {attendanceJournalHelp} from '../client/src/portal-help.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recommendProjects} from '../server/project-recommendations.js';
import {projectQuestion,projectReply,attendanceReply,attendanceQuestion,teacherAttendanceReply} from '../client/src/assistant-portal-tools.js';
import {achievementReply,creditReviewReply,profileDraft,writingQuestion,hackathonQuestion} from '../client/src/achievement-assistant.js';

test('projects are ranked by real roles, interests and skills, excluding filled positions',()=>{
  const catalog=[{id:1,role_id:1,title:'ML лаборатория',description:'Машинное обучение',position:'ML-инженер',skills:'Python',free_places:2},
    {id:2,role_id:2,title:'Сайт',description:'Веб',position:'Frontend',skills:'React',free_places:1},
    {id:3,role_id:3,title:'AI',description:'Машинное обучение',position:'ML-инженер',skills:'Python',free_places:0}];
  const preferred={topics:['ml'],roles:['ml_engineer']};
  assert.equal(recommendProjects('Подбери мне проект',catalog,['Python'],preferred).positions[0].id,1);
  assert.deepEqual(recommendProjects('Найди проект по ML',catalog,[],preferred).positions.map(x=>x.id),[1]);
  assert.deepEqual(recommendProjects('Найди проект frontend',catalog,[],preferred).positions.map(x=>x.id),[2]);
  assert.equal(recommendProjects('Найди проект Rust',catalog,[],preferred).positions.length,0);
  assert.equal(projectReply(recommendProjects('Подбери мне проект',catalog,[],preferred)).cards[0].href,'#projects/project-1');
  assert.ok(projectQuestion('Найди подходящий проект'));assert.ok(!projectQuestion('Помоги написать о себе и проекте'));
});

test('attendance scopes to course, distinguishes excused and late, excludes cancelled lessons',()=>{
  const offerings=[{id:1,course_id:1,title:'Базы данных'},{id:2,course_id:2,title:'Python'}];
  const date='2026-12-15T09:00:00+03:00';
  const rows=[{course_id:1,status:'absent',starts_at:date},{course_id:1,status:'excused',starts_at:date},{course_id:1,status:'late',starts_at:date},{course_id:1,status:'absent',cancelled:true,starts_at:date},{course_id:2,status:'absent',starts_at:date}];
  const result=attendanceReply(rows,offerings,1);
  assert.match(result.text,/пропущено 2 занятий/);assert.match(result.text,/Опозданий: 1/);
  assert.equal(result.cards.length,1);assert.equal(result.cards[0].href,'#attendance?course=1');
  assert.match(attendanceReply([],offerings,1).text,/отметок пока нет/);
  assert.ok(attendanceQuestion('Сколько у меня пропусков по БД?'));
});

test('achievement suggestions use saved or described facts and distinguish absent evidence',()=>{
  const offerings=[{id:1,title:'Базы данных',completion_conditions:'Защитить схему'},{id:2,title:'Математика'}];
  const result=achievementReply({achievements:[]},offerings,'Какой предмет зачесть за хакатон: реализовал SQL схему PostgreSQL');
  assert.equal(result.cards.length,1);assert.match(result.cards[0].title,/Базы данных/);
  assert.match(result.cards[0].detail,/сертификат/);assert.match(result.cards[0].detail,/определяет преподаватель/);
  const review=creditReviewReply([{id:9,status:'pending',offering_id:1,student:'Тест',course:'Базы данных',snapshot:{contribution:'SQL PostgreSQL',result:'winner',github_url:'https://example.org'},requested_scope:'coursework'},{id:10,status:'approved',offering_id:1}],offerings);
  assert.equal(review.cards.length,1);assert.match(review.cards[0].detail,/Подходит для дальнейшего рассмотрения/);
  assert.equal(review.cards[0].href,'#hackathons/credit-9');assert.ok(hackathonQuestion('Оформи достижение'));
});

test('profile draft preserves actual skills and does not invent achievements',()=>{
  const reply=profileDraft({skills:[{name:'Python'}],achievements:[],bio:''},{topics:[],roles:[],topic_options:[],role_options:[]});
  assert.match(reply.text,/Python/);assert.doesNotMatch(reply.text,/Победа/);assert.ok(writingQuestion('Помоги написать о себе'));
});

test('suggestions are compact and role-specific',()=>{
  assert.deepEqual(chatSuggestions('',false),[]);
  assert.ok(chatSuggestions('посещ',false).includes('Сколько у меня пропусков?'));
  assert.ok(chatSuggestions('хакатон',true).includes('Какие заявки на зачёт подходят?'));
  assert.ok(chatSuggestions('добавить',true).length<=3);
  assert.equal(chatSuggestions('случайныйтермин',false).length,0);
});

test('teacher attendance summary uses only owned offerings passed to the view',()=>{
  const result=teacherAttendanceReply([{offering_id:1,name:'Студент',absent:2,excused:1,late:1},{offering_id:2,name:'Другая группа',absent:5,excused:0,late:0}],[{id:1,course_id:5,title:'Базы данных'}],5);
  assert.equal(result.cards.length,1);assert.match(result.cards[0].detail,/Пропусков всего: 3/);assert.doesNotMatch(result.cards[0].detail,/Другая группа/);
});
test('attendance marking routes headmen to their journal while students see personal attendance',()=>{
  const reply=attendanceJournalHelp('хочу поставить посещаемость я староста','headman',3);
  assert.match(reply.text,/своей группы/);
  assert.equal(attendanceJournalHelp('я староста помоги проставить посещаеомсть','headman').cards[0].href,'#attendance');
  assert.equal(reply.cards[0].href,'#attendance?course=3');
  assert.equal(reply.cards[0].label,'Открыть журнал');
  assert.equal(attendanceJournalHelp('Сколько у меня пропусков?','headman'),null);
  assert.equal(attendanceJournalHelp('Как проставить посещаемость?','teacher').cards[0].label,'Открыть журнал');
  assert.equal(attendanceJournalHelp('Я староста, могу поставить посещаемость?','student').cards[0].label,'Посмотреть посещаемость');
  assert.ok(chatSuggestions('посещаемость',false,true).includes('Как поставить посещаемость?'));
  assert.ok(!chatSuggestions('посещаемость',false).includes('Как поставить посещаемость?'));
});