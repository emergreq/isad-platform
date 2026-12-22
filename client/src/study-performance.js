import {subjectKey} from './subject-filter.js';

export function subjectPerformance(offerings, goals) {
 const subjects = new Map();
 for (const goal of goals) {
  const offering = offerings.find(item => item.id === goal.offeringId);
  const key = subjectKey({offering_id:goal.offeringId,course:goal.title},offerings);
  const item = subjects.get(key) || {key,title:offering?.title||goal.title,accepted:0,works:0,points:0,maxPoints:0};
  item.accepted += goal.progress.value;
  item.works += goal.progress.total;
  if (goal.points && goal.points.total>0) {
   item.points += goal.points.value;
   item.maxPoints += goal.points.total;
  }
  subjects.set(key,item);
 }
 return [...subjects.values()].sort((a,b)=>a.title.localeCompare(b.title,'ru'));
}

export function performancePercent(subject,mode) {
 const value = mode==='points'?subject.points:subject.accepted;
 const total = mode==='points'?subject.maxPoints:subject.works;
 return total>0?Math.max(0,Math.min(100,Math.round(value/total*100))):null;
}
