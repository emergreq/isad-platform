import {topics,roles} from './project-interests.js';

const normalize=value=>String(value||'').toLowerCase().replaceAll('ё','е');
const terms=value=>normalize(value).match(/[\p{L}\p{N}+#.]+/gu)||[];
const filler=new Set('найди найти подбери подобрать помоги помочь мне меня мой моя мои моим моих моего моего какой какие подходящий подходящие подходит подходящих проект проекты проекта проекте проектов команду команда команды хочу ищу поиск искать есть ли на для по в с и или роль роли работаю работать умею знаю навыки навыкам навыков интересы интересам интересов интересует интересуют рекомендуй порекомендуй посоветуй предложи где можно вступить присоединиться вакансия вакансии свободные места открытые как что в какую какой лучше мне бы а ещё еще'.split(' '));
function contains(text,value){
  const haystack=terms(text).join(' '),needle=terms(value).join(' ');
  return !!needle&&(needle.length<=3?` ${haystack} `.includes(` ${needle} `):haystack.includes(needle));
}
const categoryMatches=(text,item)=>item.aliases.some(alias=>contains(text,alias))||contains(text,item.label)||
  (item.key==='ml_engineer'&&contains(text,'ML'))||(item.key==='ml'&&contains(text,'CV'));
const selected=(query,options)=>options.filter(x=>categoryMatches(query,x));

export function recommendProjects(query,positions,profileSkills=[],preferences={topics:[],roles:[]}){
  const normalized=normalize(query).replace(/пайтон\w*|питон[ауе]?/g,'python').replace(/квен/g,'qwen');
  const explicitTopics=selected(normalized,topics),explicitRoles=selected(normalized,roles).filter(r=>r.key!=='ml_engineer'||/инженер|разработчик|engineer|mlops/.test(normalized));
  const queryTerms=[...new Set(terms(normalized).filter(t=>t.length>1&&!filler.has(t)))];
  const hasQuery=explicitTopics.length>0||explicitRoles.length>0||queryTerms.length>0;
  const preferredTopics=topics.filter(t=>preferences.topics.includes(t.key));
  const preferredRoles=roles.filter(r=>preferences.roles.includes(r.key));
  const hasPreferences=preferredTopics.length>0||preferredRoles.length>0||profileSkills.length>0;
  const scored=[];
  for(const position of positions){
    if(Number(position.free_places)<=0)continue;
    const projectText=`${position.title} ${position.description}`;
    const roleText=`${position.position} ${position.skills}`;
    const allText=`${projectText} ${roleText}`;
    const topicHits=(hasQuery?explicitTopics:preferredTopics).filter(x=>categoryMatches(allText,x));
    const roleHits=(hasQuery?explicitRoles:preferredRoles).filter(x=>categoryMatches(roleText,x));
    const matchedSkills=profileSkills.filter(skill=>contains(roleText,skill));
    const wordHits=queryTerms.filter(word=>contains(allText,word));
    if(explicitTopics.length&&!topicHits.length||explicitRoles.length&&!roleHits.length)continue;
    if(hasQuery&&!explicitTopics.length&&!explicitRoles.length&&!wordHits.length)continue;
    const reasons=[...topicHits.map(x=>x.label),...roleHits.map(x=>x.label),...matchedSkills.map(x=>`навык ${x}`)];
    if(hasQuery&&wordHits.length)reasons.push(`по запросу: ${wordHits.join(', ')}`);
    const score=topicHits.length*3+roleHits.length*4+matchedSkills.length*2+wordHits.length;
    if(!hasQuery&&hasPreferences&&!score)continue;
    scored.push({...position,score,reasons:[...new Set(reasons)]});
  }
  scored.sort((a,b)=>b.score-a.score||b.id-a.id||a.role_id-b.role_id);
  return {hasQuery,hasPreferences,positions:scored.slice(0,8)};
}
