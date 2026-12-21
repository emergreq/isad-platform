import React from 'react';

export default function CourseGoal({goal}) {
  const {value,total}=goal.progress;
  const percent=total?Math.round(value/total*100):0;
  const complete=total>0&&value===total&&!goal.openDebts;
  return <section className={`course-goal${complete?' course-goal-complete':''}`}>
    <div className="course-goal-header">
      <div><span>Прогресс по работам</span><small>{total?`${value} из ${total} работ принято`:"Работы пока не опубликованы"}</small></div>
      <strong>{total?`${percent}%`:'—'}</strong>
    </div>
    {total>0&&<div className="course-goal-track" role="progressbar" aria-label="Принятые работы" aria-valuemin={0} aria-valuemax={total} aria-valuenow={value}>
      <span style={{width:percent+'%'}}/>
    </div>}
    {total>0&&complete&&<p className="course-goal-status">Все опубликованные работы приняты ✓</p>}
    {goal.points&&<p className="course-goal-points"><strong>{goal.points.value}{goal.points.total?' / '+goal.points.total:''}</strong> баллов за проверенные работы</p>}
    {(goal.overdue>0||goal.openDebts>0)&&<div className="course-goal-warning">
      {goal.overdue>0&&<span>Просрочено: {goal.overdue}</span>}
      {goal.openDebts>0&&<span>Долги: {goal.openDebts}</span>}
    </div>}
    {(total>0||goal.openDebts>0)&&<div className="course-goal-next">
      <strong>Следующий шаг</strong>
      <p>{goal.nextStep}</p>
      {goal.dueAt&&<small>Срок {new Date(goal.dueAt).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long'})}</small>}
      <a href={goal.href}>{goal.label} →</a>
    </div>}
  </section>;
}
