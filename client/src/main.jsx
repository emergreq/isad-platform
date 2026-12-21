import { moscowDay } from "./today-schedule.js";
import FloatingAssistant from './FloatingAssistant.jsx';
import UpcomingSessions from './UpcomingSessions.jsx';
import {tasksForSession,deadlineTarget} from './session-tasks.js';
import WeekNavigation from './WeekNavigation.jsx';
import {weekRange} from './study-week.js';
import {matchesSubject} from './subject-filter.js';
import AttendancePage from './AttendancePage.jsx';
import AssessmentBook from './AssessmentBook.jsx';
import FormDialog from './FormDialog.jsx';
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import {progressReply} from "./student-tools.js";
import CourseGoal from "./CourseGoal.jsx";
import MvpPages from "./MvpPages.jsx";
import TodaySchedule from "./TodaySchedule.jsx";
import Schedule from "./StudySchedule.jsx";
import ProjectInterests from "./ProjectInterests.jsx";
import {StudentDebts} from "./RetakeDays.jsx";
import DebtManager from "./DebtManager.jsx";
import CourseworkPanel, {CourseworkForm} from "./CourseworkPanel.jsx";

import CourseRequirements,{assessmentNames} from "./CourseRequirements.jsx";
import TeacherManagement from "./TeacherManagement.jsx";
import CurationPage from "./CurationPage.jsx";
import ProjectApplicationDialog from './ProjectApplicationDialog.jsx';
import {teachingGroupLabel} from './teaching-groups.js';
import {currentRoute,useDeepFocus} from "./navigation.js";
import "./portal-design.css";
const menu = [
  ["home", "Главная", "◫"],
  ["calendar", "Календарь", "▦"],
  ["sessions", "Расписание", "▦"],

  ["attendance", "Посещаемость", "◷"],
  ["materials", "Материалы", "▤"],
  ["projects", "Проекты", "◇"],
  ["debts", "Долги и пересдачи", "↗"],
  ["contacts", "Контакты", "◉"],
  ["assistant", "Помощник", "✧"],
  ["hackathons", "Хакатоны и зачёты", "◇"],
  ["profile", "Мой профиль", "◉"],
];
const roleNames = {
  student: "Студент",
  headman: "Староста",
  teacher: "Преподаватель",
  coordinator: "Координатор",
  curator: "Куратор",
};
const statuses = {
  present: "Присутствовал",
  absent: "Отсутствовал",
  late: "Опоздал",
  excused: "Уважительная причина",
};
const api = async (path, options = {}) => {
  const r = await fetch("/api/" + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error);
  return d;
};
const assistantCall=(path,body)=>api(path,body===undefined?{}:{method:'POST',body:JSON.stringify(body)});
const date = (x) =>
  new Date(x).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
const option = (id, label) => ({ value: id, label });
function Form({ title, fields, onSubmit, submit = "Сохранить", onClose }) {
  const [values, setValues] = useState(
      Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.options?.length===1?f.options[0].value:"")])),
    ),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const panel = (
    <section className="form-panel">
      <div className="section-head">
        {title && <h3>{title}</h3>}
        {onClose && (
          <button type="button" className="link" onClick={onClose}>
            Закрыть ×
          </button>
        )}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const result = await onSubmit(
              Object.fromEntries(
                Object.entries(values).map(([k, v]) => [
                  k,
                  fields.find((f) => f.name === k)?.type === "datetime-local" &&
                  v
                    ? new Date(fields.find((f) => f.name === k)?.moscowTime ? v + ":00+03:00" : v).toISOString()
                    : v,
                ]),
              ),
            );
            if (result !== false) onClose?.();
          } catch (e) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          {fields.filter(f=>!f.visibleWhen||f.visibleWhen(values)).map((f) => (
            <label key={f.name}>
              {f.label}
              {f.options ? (
                <select
                  required={f.required !== false}
                  value={values[f.name]}
                  onChange={(e) =>
                    setValues({ ...values, [f.name]: e.target.value })
                  }
                >
                  <option value="">Выберите…</option>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === "textarea" ? (
                <textarea
                  required={f.required !== false}
                  value={values[f.name]}
                  placeholder={f.placeholder || ""}
                  onChange={(e) =>
                    setValues({ ...values, [f.name]: e.target.value })
                  }
                />
              ) : (
                <input
                  type={f.type || "text"}
                  placeholder={f.placeholder || ""}
                  min={f.type === "number" ? 1 : undefined}
                  required={f.required !== false}
                  value={values[f.name]}
                  onChange={(e) =>
                    setValues({ ...values, [f.name]: e.target.value })
                  }
                />
              )}
            </label>
          ))}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Сохраняем…" : submit}
        </button>
      </form>
    </section>
  );
  return onClose?<FormDialog onClose={onClose} busy={busy} label={title||'Заполнение формы'}>{panel}</FormDialog>:panel;
}
const field = (name, label, type = "text", value) => ({
  name,
  label,
  type,
  value,
});
function Icon({ name, size = 20, ...props }) {
  const paths = {
    home: "M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z",
    bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21a2 2 0 0 0 4 0",
    sessions: "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2Zm2 10h3m4 0h3m-10 4h3",
    homework: "m8 12 3 3 5-6M9 3h6l1 3H8l1-3ZM8 4H5v17h14V4h-3",
    attendance: "M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
    materials: "M4 4h6l2 2h8v14H4V4Zm4 6h8m-8 4h6",
    projects: "M8 7V4h8v3M3 7h18v13H3V7Zm0 6h18m-11 0v3h4v-3",
    debts: "M5 7h12l-4-4m4 4-4 4M19 17H7l4 4m-4-4 4-4",
    contacts: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m13-17a4 4 0 0 1 0 8m7 9v-2a4 4 0 0 0-3-3M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
    search: "m16 16 5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    refresh: "M20 7v5h-5m5 0a8 8 0 1 0-2 6",
    logout: "M9 3H4v18h5m-1-9h13m-5-5 5 5-5 5",
    sparkle: "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z",
    admin: "M12 8v8m-4-4h8M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name] || paths[({calendar:"sessions",assistant:"sparkle",notifications:"homework",profile:"contacts",hackathons:"projects"})[name]] || paths.materials} /></svg>;
}
function Brand() {
  return <div className="brand"><span className="brand-symbol misis-logo" role="img" aria-label="Логотип Университета МИСИС"><img src="/misis-logo.png" alt="" /></span><div>isad<span className="brand-hub">hub</span><small>твоё учебное пространство</small></div></div>;
}
function StudyArt({ id = "study" }) {
  return <svg className="study-art" viewBox="0 0 330 280" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id={`${id}-ring`} x1="40" y1="40" x2="240" y2="240" gradientUnits="userSpaceOnUse"><stop stopColor="#A4F8FF"/><stop offset=".45" stopColor="#24C9FB"/><stop offset="1" stopColor="#2855FF"/></linearGradient>
      <linearGradient id={`${id}-book`} x1="110" y1="60" x2="270" y2="230" gradientUnits="userSpaceOnUse"><stop stopColor="#fff"/><stop offset="1" stopColor="#C9E4FF"/></linearGradient>
      <linearGradient id={`${id}-petal`} x1="210" y1="20" x2="250" y2="110" gradientUnits="userSpaceOnUse"><stop stopColor="#DFFBFF"/><stop offset="1" stopColor="#24C9FB"/></linearGradient>
      <radialGradient id={`${id}-ball`} cx=".35" cy=".25" r=".8"><stop stopColor="#E8FFFF"/><stop offset=".45" stopColor="#34D6ED"/><stop offset="1" stopColor="#057CE5"/></radialGradient>
      <filter id={`${id}-shadow`} x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="15" stdDeviation="10" floodColor="#001C87" floodOpacity=".2"/></filter>
    </defs>
    <ellipse cx="168" cy="244" rx="102" ry="12" fill="#001C87" opacity=".1"/>
    <g filter={`url(#${id}-shadow)`}><ellipse cx="115" cy="145" rx="81" ry="91" transform="rotate(-29 115 145)" stroke={`url(#${id}-ring)`} strokeWidth="29"/>
    <g transform="rotate(13 205 156)"><rect x="135" y="88" width="120" height="144" rx="14" fill="#123AAE"/><rect x="141" y="83" width="119" height="143" rx="13" fill={`url(#${id}-book)`}/><path d="M159 92v123" stroke="#67ADF7" strokeWidth="2"/><path d="M177 117h59m-59 12h43m-43 54h57m-57 10h37" stroke="#3072C9" strokeWidth="4" strokeLinecap="round"/><path d="m197 146 6 13 14 2-10 10 2 14-12-7-13 7 3-14-11-10 15-2 6-13Z" fill="#1756CE"/></g></g>
    <g transform="translate(255 65)"><circle r="28" stroke="#7BEAFF" strokeWidth="11"/><path d="M0-28a28 28 0 0 1 28 28" stroke="#1764FA" strokeWidth="11"/><circle r="13" stroke="#E5FCFF" strokeWidth="5"/><circle r="4" fill="#7BEAFF"/></g>
    <circle cx="84" cy="63" r="15" fill={`url(#${id}-ball)`}/><circle cx="278" cy="223" r="21" fill={`url(#${id}-ball)`}/><path d="m43 189 3 8 8 3-8 3-3 8-3-8-8-3 8-3 3-8Z" fill="#D5FAFF"/>
  </svg>;
}
function App() {
  const [me, setMe] = useState(null),
    [checking, setChecking] = useState(true),
    [page, setPage] = useState(currentRoute().page),
    [data, setData] = useState({}),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [editor, setEditor] = useState(null),
    [courseworkDraft, setCourseworkDraft] = useState(null),
    [query, setQuery] = useState(""),
    [materialCourse, setMaterialCourse] = useState("");
  const [studyWeek,setStudyWeek]=useState(()=>weekRange().from);
  const [weeklyOverview,setWeeklyOverview]=useState(null);
  useEffect(()=>{if(!me)return;let active=true;const range=weekRange(studyWeek);setWeeklyOverview(null);api(`study-overview?from=${range.from}&to=${range.to}`).then(value=>{if(active)setWeeklyOverview(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[studyWeek,me?.id,data['study-overview']?.as_of]);
  const [subjectFilter,setSubjectFilter]=useState('');
  const [projectQuery,setProjectQuery]=useState('');
  const [openedApplication,setOpenedApplication]=useState(null);
  const [openedProject,setOpenedProject]=useState(()=>currentRoute().page==='projects'&&/^project-\d+$/.test(currentRoute().focus)?Number(currentRoute().focus.slice(8)):null);
  const [projectRole,setProjectRole]=useState('');
  const [projectStack,setProjectStack]=useState('');
  const [projectAvailability,setProjectAvailability]=useState('all');
  useEffect(()=>{try{setSubjectFilter(currentRoute().subject||localStorage.getItem('isad.subject.'+me?.id)||'');}catch{setSubjectFilter('');}},[me?.id]);
  const chooseSubject=value=>{setSubjectFilter(value);try{localStorage.setItem('isad.subject.'+me.id,value);}catch{}};
  const [requirements,setRequirements]=useState(null);
  const [assistantOpen,setAssistantOpen]=useState(false);
  const [assistantRequest,setAssistantRequest]=useState(null);
  const askAssistant=question=>{setAssistantOpen(true);setAssistantRequest({id:Date.now()+Math.random(),owner:me.id,question});};
  useEffect(()=>{if(page==='assistant')setAssistantOpen(true);},[page]);
  const [projectApplication,setProjectApplication]=useState(null);
  useEffect(()=>{if(page!=='projects'){setProjectApplication(null);setOpenedApplication(null);}},[page]);
  const searchRef = useRef(null);
  const [routeKey,setRouteKey]=useState(location.hash);
  useDeepFocus(data.projects,routeKey);
  useDeepFocus(data.offerings,routeKey);
  const scheduleDate=useRef(null);scheduleDate.current=data.schedule?.as_of;
  const latestNotification=useRef('');latestNotification.current=String(data.notifications?.[0]?.id||'');
  useEffect(()=>{
    if(!me)return;let stopped=false;
    const refresh=async()=>{if(document.hidden)return;try{const previousLatest=latestNotification.current;const notifications=await api('notifications');if(!stopped)setData(d=>({...d,notifications}));const today=moscowDay(Date.now());if((scheduleDate.current&&scheduleDate.current!==today)||String(notifications[0]?.id||'')!==previousLatest){const [schedule,coursework,debts,retakes,registrations]=await Promise.all([api('schedule'),api('coursework'),api('debts'),api('retakes'),api('registrations')]);if(!stopped)setData(d=>({...d,schedule,coursework,debts,retakes,registrations}));}}catch{}};
    const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);
    return()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',refresh);};
  },[me?.id]);
  useEffect(()=>{const changed=()=>{const route=currentRoute();setOpenedApplication(null);setOpenedProject(route.page==='projects'&&/^project-\d+$/.test(route.focus)?Number(route.focus.slice(8)):null);if(route.subject)setSubjectFilter(route.subject);setPage((menu.some(x=>x[0]===route.page)||['homework','admin','curation','notifications'].includes(route.page))?route.page:'home');setRouteKey(location.hash);setRequirements(null);setEditor(null);setQuery('');if(route.page==='home')api('offerings').then(offerings=>setData(d=>({...d,offerings}))).catch(()=>{});if(route.page==='projects')api('projects').then(projects=>setData(d=>({...d,projects}))).catch(()=>{});if(route.page==='sessions')api('schedule').then(schedule=>setData(d=>({...d,schedule}))).catch(()=>{});};window.addEventListener('hashchange',changed);return()=>window.removeEventListener('hashchange',changed);},[]);
  useEffect(() => {
    const handleKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        if (searchRef.current) { event.preventDefault(); searchRef.current.focus(); }
      }
      if (event.key === "Escape") setQuery("");
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);
  const load = async () => {
    setLoading(true);
    try {
      const keys = [
        "sessions",
        "homework",
        "assessments",
        "coursework",
        "attendance",
        "debts",
        "materials",
        "projects",
        "contacts",
        "applications",
        "offerings",
        "retakes",
        "registrations",
        "schedule",
        "notifications",
        "study-overview",
      ];
      if (me?.role === "coordinator") keys.push("directory");
      if (["coordinator","curator"].includes(me?.role)) keys.push("curation");
      setData(
        Object.fromEntries(
          await Promise.all(keys.map(async (k) => [k, await api(k)])),
        ),
      );
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    api("me")
      .then(setMe)
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me]);
  const mutate = async (path, value = {}, method = "POST") => {
    const result = await api(path, { method, body: JSON.stringify(value) });
    await load();
    return result;
  };
  const action = async (...args) => {
    try {
      await mutate(...args);
    } catch (e) {
      setError(e.message);
    }
  };
  const edit = (title, fields, path, method = "POST") =>
    setEditor({
      title,
      fields,
      onSubmit: typeof path === "function" ? path : (v) => mutate(path, v, method),
    });
  const staff = ["teacher", "coordinator"].includes(me?.role),
    coordinator = me?.role === "coordinator";
  const offerings = (data.offerings || []).filter(
      (o) => coordinator || o.teacher_id === me?.id,
    ),
    offeringOptions = offerings.map((o) =>
      option(o.id, `${o.title} · ${teachingGroupLabel(o)}`),
    );
  function openHomeworkForm(draft = {}) {
    if (!staff) return;
    const allowed = offerings.filter((offering) => draft.fromChat
      ? !draft.courseId || String(offering.course_id) === draft.courseId
      : matchesSubject({offering_id:offering.id,course:offering.title},draft.subjectFilter??subjectFilter,offerings));
    const sessions = (data.sessions || []).filter((session) =>
      allowed.some((offering) => offering.id === session.offering_id));
    edit("Новое домашнее задание", [
      {name:"session_id",label:"Занятие",options:sessions.map((session) =>
        option(session.id, `${session.title} · ${date(session.starts_at)}`))},
      field("title", "Название"),
      {name:"submission_format",label:"Тип сдачи",options:[option("standard","Обычная работа"),option("contest","Контест")],value:"standard"},
      {...field("contest_url","Ссылка на контест (HTTPS)","url"),required:false,visibleWhen:values=>values.submission_format==="contest"},
      field("description", "Описание", "textarea"),
      draft.fromChat
        ? {...field("due_at", "Срок (МСК)", "datetime-local", draft.date ? draft.date + "T23:59" : ""), moscowTime:true}
        : field("due_at", "Срок", "datetime-local"),
    ], "homework");
  }
  function openAnnouncementForm(draft) {
    const options = offeringOptions.filter((entry) => offerings.some((offering) =>
      offering.id === entry.value && (!draft.courseId || String(offering.course_id) === draft.courseId)));
    setEditor({
      title: "Анонс занятия",
      submit: "Опубликовать",
      fields: [
        {name:"offering_id",label:"Предмет и группа",options},
        field("title", "Название"),
        field("event_date", "Дата", "date", draft.date),
        {...field("time", "Время (МСК)", "time"), required:false},
        {...field("url", "Ссылка на занятие (HTTPS)", "url", draft.url), required:false},
        {...field("description", "Объявление", "textarea"), required:false},
      ],
      onSubmit: ({time, event_date, ...values}) => mutate("calendar-events", {
        ...values, kind:"announcement", event_date,
        starts_at:time ? event_date + "T" + time + ":00+03:00" : null,
      }),
    });
  }
  const navigate = (id) => {
    if(id==='assistant'){setAssistantOpen(true);return;}
    location.hash=id; setPage(id); setRequirements(null); setEditor(null); setError(""); setQuery(""); setMaterialCourse("");
  };
  const courses = [...new Map((data.offerings || []).map(x => [x.title, x])).values()];
  const goalCards = ["student","headman"].includes(me?.role)
    ? progressReply(courses,data.assessments||[],data.debts||[]).cards : [];
  const goalTotal=goalCards.reduce((sum,goal)=>sum+goal.progress.total,0);
  const goalDone=goalCards.reduce((sum,goal)=>sum+goal.progress.value,0);
  const goalPercent=goalTotal?Math.round(goalDone/goalTotal*100):0;
  const railDeadlines = weeklyOverview?.deadlines || [];
  const projects=data.projects||[];
  const selectedProject=projects.find(p=>p.id===openedProject);
  const projectRoles=[...new Set(projects.flatMap(p=>p.roles.map(r=>r.title)))].sort();
  const projectStacks=[...new Set(projects.flatMap(p=>p.roles.flatMap(r=>String(r.skills||'').split(/[,;·]/).map(s=>s.trim()).filter(Boolean))))].sort();
  const visibleProjects=projects.filter(p=>{
    const matches=(value,query)=>String(value||'').toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'));
    const searchText=[p.title,p.description,p.owner,...p.roles.flatMap(r=>[r.title,r.skills])].join(' ');
    if(!matches(searchText,projectQuery))return false;
    if(!projectRole&&!projectStack&&projectAvailability==='all')return true;
    return p.roles.some(r=>(!projectRole||r.title===projectRole)&&(!projectStack||String(r.skills||'').split(/[,;·]/).map(s=>s.trim()).includes(projectStack))&&(projectAvailability==='all'||Number(r.booked||0)<Number(r.capacity)));
  });
  const pending = (data.homework || []).filter(x => x.access === "current" && !x.done).sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  const unreadNotifications = (data.notifications || []).filter(x => !x.read_at).length;
  const searchRows = query.trim() ? [
    ...menu.map(([id, title]) => ({ id: `page-${id}`, title, kind: "Раздел", page: id })),
    ...(data.materials || []).map(x => ({ id: `material-${x.id}`, title: x.title, detail: x.course, kind: "Материал", page: "materials", course: x.course })),
    ...(data.homework || []).map(x => ({ id: `homework-${x.id}`, title: x.title, detail: x.course, kind: "Задание", page: "homework" })),
    ...courses.map(x => ({ id: `course-${x.id}`, title: x.title, kind: "Предмет", page: "materials", course: x.title })),
  ].filter(x => `${x.title} ${x.detail || ""}`.toLocaleLowerCase("ru").includes(query.trim().toLocaleLowerCase("ru"))).slice(0, 8) : [];
  if (checking) return <div className="empty">Загружаем кабинет…</div>;
  if (!me)
    return (
      <main className="login login-single">
        <div className="login-card">
          <div className="login-card-header"><Brand /><StudyArt id="login" /></div>
          <h1>Вход в кабинет</h1>
          <Form
            fields={[
              field("email", "Почта", "email", "student@example.org"),
              field("password", "Пароль", "password"),
            ]}
            submit="Войти →"
            onSubmit={async (v) => {
              await api("login", { method: "POST", body: JSON.stringify(v) });
              setMe(await api("me"));
            }}
          />
        </div>
      </main>
    );
  const title =
    page === "homework" ? "Календарь" : page === "curation" ? "Мои группы" : page === "admin" ? "Управление" : page === "notifications" ? "Уведомления" : menu.find((x) => x[0] === page)?.[1];
  return (
    <div className="layout">
      <a className="skip-link" href="#main-content">Перейти к содержимому</a>
      <aside className="sidebar">
        <Brand />

        <nav aria-label="Разделы портала">
          {[
            ...menu.filter(([id])=>me.role!=='curator'||['home','contacts','profile'].includes(id)),
            ...(me.role==='curator' ? [["curation", "Мои группы", "◫"]] : []),
            ...(coordinator ? [["admin", "Управление", "⚙"]] : []),
          ].map(([id, name]) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              aria-current={page === id || id==='calendar'&&page==='homework' ? "page" : undefined}
              className={page === id || id==='calendar'&&page==='homework' ? "active" : ""}
            >
              <Icon name={id} />
              <span>{name}</span>
              {id === "calendar" && pending.length > 0 && <span className="nav-count">{pending.length}</span>}{id === "notifications" && data.notifications?.some(x => !x.read_at) && <span className="nav-count">{data.notifications.filter(x => !x.read_at).length}</span>}
            </button>
          ))}
        </nav>

        <div className="aside-bottom">
          <button className="profile-shortcut" onClick={()=>navigate('profile')} aria-label="Открыть мой профиль"><span className="avatar">{me.has_avatar?<img src={'/api/profile/avatar?v='+String(me.avatarVersion||0)} alt=""/>:me.name[0]}</span><span className="profile-shortcut-name"><strong>{me.name}</strong><small>{roleNames[me.role]}</small></span></button>
          <button
            title="Выйти"
            onClick={async () => {
              try {
                await api("logout", { method: "POST", body: "{}" });
                setMe(null);
                setData({});
                setPage("home");
              } catch (e) {
                setError(e.message);
              }
            }}
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>
      <main className="main" id="main-content">
        <div className="topbar">
          <div className="search-wrap">
            <div className="search-field"><Icon name="search" size={18} /><input ref={searchRef} aria-label="Поиск по разделам, предметам, материалам и заданиям" placeholder="Найти предмет, материал или задание" value={query} onChange={e => setQuery(e.target.value)} aria-controls={query.trim() ? "search-results" : undefined} /><kbd>Ctrl K</kbd></div>
            {query.trim() && <div className="search-results" id="search-results"><div className="search-caption" role="status">{searchRows.length ? "Найдено в твоём пространстве" : "Ничего не нашлось. Попробуй другое слово."}</div>{searchRows.map(x => <button key={x.id} onClick={() => { navigate(x.page); if (x.course) setMaterialCourse(x.course); }}><Icon name={x.page}/><span><strong>{x.title}</strong><small>{x.kind}{x.detail ? ` · ${x.detail}` : ""}</small></span><Icon name="arrow" size={16}/></button>)}</div>}
          </div>
          <span className="today-label">{new Date().toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", weekday: "short" })}</span>
          <button className={`notification-bell${unreadNotifications ? " has-unread" : ""}`} onClick={() => navigate("notifications")} aria-label={unreadNotifications ? `Уведомления, непрочитанных: ${unreadNotifications}` : "Уведомления"} title="Уведомления">
            <Icon name="bell" size={21} />
            {unreadNotifications > 0 && <span className="notification-badge" aria-hidden="true">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>}
          </button>
        </div>
        <header>
          <div>

            <h1>
              {page === "home"
                ? "Главная"
                : title}
              <span className="dot">.</span>
            </h1>

          </div>

        </header>
        {error && (
          <div className="error alert" role="alert">
            {error}
          </div>
        )}
        {requirements&&<CourseRequirements offering={requirements} api={api} onClose={()=>setRequirements(null)} onSaved={load}/>}
        {projectApplication&&<ProjectApplicationDialog target={projectApplication} api={api} onClose={()=>setProjectApplication(null)} onSaved={load}/>}
        {editor && (
          <Form
            key={editor.title}
            {...editor}
            onClose={() => setEditor(null)}
          />
        )}
        <MvpPages assessments={data.assessments||[]} renderWorks={(view,eventItems,workFocus,setView,editEvent,workQuery,setWorkQuery,calendarSubject,setCalendarSubject)=> <AssessmentBook queryValue={workQuery} onQueryChange={setWorkQuery} onEditEvent={editEvent} calendarEvents={eventItems} activeView={view} targetFocus={workFocus} onViewChange={setView} studyWeek={studyWeek} onWeekChange={setStudyWeek} allOfferings={data.offerings||[]} subjectFilter={calendarSubject} onSubjectChange={setCalendarSubject} api={api} me={me} offerings={offerings} staff={staff} onChanged={load} courseworks={data.coursework||[]} newHomework={staff&&<button className="primary" onClick={()=>openHomeworkForm({subjectFilter:calendarSubject})}>+ Задание</button>} courseworkHeader={<CourseworkPanel creationOnly items={data.coursework||[]} offerings={offerings} staff={staff} api={api} onChanged={load}/>}/>} onAsk={askAssistant} studyWeek={studyWeek} onWeekChange={setStudyWeek} subjectFilter={subjectFilter} onSubjectChange={chooseSubject} courseworks={data.coursework||[]} key={routeKey} page={page} me={me} offerings={data.offerings || []} onChanged={load} onGroupChanged={async()=>{setMaterialCourse("");setQuery("");const fresh=await api("me");if(fresh.name!==me.name||fresh.has_avatar!==me.has_avatar||fresh.has_avatar)setMe({...fresh,avatarVersion:Date.now()});else await load();}} materialCourse={materialCourse}/>
        {page === "home" && (
          <>
            <TodaySchedule source={data.schedule} me={me} offerings={offerings}/>
            <div className="section-head upcoming-heading"><div><h2>Ближайшие занятия</h2></div><button className="link" onClick={() => navigate("sessions")}>Расписание <Icon name="arrow" size={15}/></button></div>

            <UpcomingSessions sessions={(data.sessions||[]).filter(s=>!s.cancelled&&new Date(s.starts_at)>=new Date()).slice(0,3)} works={data.assessments||[]}/>
            <section className="overview-box weekly-overview" style={{marginTop:18}}><div className="section-head"><h3>Контрольные и сроки</h3><button className="link" onClick={() => navigate("calendar")}>Календарь →</button></div><WeekNavigation value={studyWeek} onChange={setStudyWeek}/>{!weeklyOverview?<p className="empty">Загружаем…</p>:railDeadlines.length?railDeadlines.map(x=><div className="overview-item" key={x.key}><div><b>{x.title}</b><p>{x.course} · {x.date}</p></div><a href={deadlineTarget(x)}>{x.assessment_id?'Задание →':'Открыть →'}</a></div>):<p className="empty">На этой неделе контрольных и сроков нет</p>}</section>
            {goalTotal>0&&<section className="study-progress-summary">
              <div className="study-progress-copy"><h2>Учебный прогресс</h2><p><strong>{goalDone} из {goalTotal}</strong> опубликованных работ приняты</p><div className="study-progress-track" role="progressbar" aria-label="Принятые работы" aria-valuemin={0} aria-valuemax={goalTotal} aria-valuenow={goalDone}><span style={{width:goalPercent+'%'}}/></div><a href="#calendar">К заданиям →</a></div>
              <div className="study-progress-ring" style={{'--progress':goalPercent+'%'}} aria-hidden="true"><span>{goalPercent}%</span></div>
            </section>}
            <div className="section-head"><div><h2>Мои предметы</h2></div><button className="link" onClick={() => navigate("materials")}>Все материалы <Icon name="arrow" size={15}/></button></div>
            <div className="course-grid">
              {courses.length ? courses.map((course, i) => {
                return <article className={`course-card course-tone-${i % 3}`} key={course.id} id={`course-${course.id}`}>
                  <div className="course-top"><span className="course-monogram">{course.title.split(" ").slice(0, 2).map(x => x[0]).join("").toLocaleUpperCase("ru")}</span><span className="course-group">{(course.group_names||[course.group_name]).join(' + ')}</span></div>
                  <h3>{course.title}</h3><p>{course.semester}</p>{course.assessment_type&&<span className="tag">{assessmentNames[course.assessment_type]}</span>}{course.completion_conditions&&<details className="course-conditions"><summary>Условия закрытия</summary><p className="multiline">{course.completion_conditions}</p></details>}{staff&&(coordinator||course.teacher_id===me.id)&&<button className="link" onClick={()=>setRequirements(course)}>Форма контроля и условия</button>}
                  {goalCards.some(goal=>goal.offeringId===course.id)&&<CourseGoal goal={goalCards.find(goal=>goal.offeringId===course.id)}/>}
                  <div className="course-bottom"><button className="course-materials-link" aria-label={`Материалы: ${course.title}`} onClick={() => { navigate("materials"); setMaterialCourse(course.title); }}><Icon name="materials" size={17}/><span>Материалы</span><Icon name="arrow" size={17}/></button></div>
                </article>;
              }) : <p className="empty">Предметы появятся после назначения преподаваний.</p>}
            </div>

          </>
        )}
        {page === "sessions" && (
          <>
            <Schedule
              source={data.schedule}
              offerings={offerings}
              coordinator={coordinator}
              teacher={me.role==='teacher'}
              mutate={mutate}
            />
            {staff&&<details className="schedule-management"><summary>Редактировать занятия</summary>
            <div className="section-head">

              {staff && (
                <button
                  className="primary"
                  onClick={() =>
                    edit(
                      "Новое занятие",
                      [
                        {
                          name: "offering_id",
                          label: "Преподавание",
                          options: offeringOptions,
                        },
                        field("title", "Тема"),
                        field(
                          "starts_at",
                          "Дата и время (местное время браузера)",
                          "datetime-local",
                        ),
                        field("room", "Аудитория"),
                      ],
                      "sessions",
                    )
                  }
                >
                  + Занятие
                </button>
              )}
            </div>
            <Sessions
              rows={data.sessions || []}
              actions={
                staff
                  ? (s) => (
                      <>
                        <button
                          className="link"
                          onClick={() =>
                            edit(
                              "Изменить занятие",
                              [
                                field("title", "Тема", "text", s.title),
                                field(
                                  "starts_at",
                                  "Дата и время",
                                  "datetime-local",
                                  localDate(s.starts_at),
                                ),
                                field(
                                  "room",
                                  "Аудитория",
                                  "text",
                                  s.room || "",
                                ),
                              ],
                              `sessions/${s.id}`,
                              "PATCH",
                            )
                          }
                        >
                          Изменить
                        </button>
                        <button className="link" onClick={() => navigate("calendar")}>Отмена, ссылки и запись →</button>
                      </>
                    )
                  : null
              }
            />
            </details>}
          </>
        )}
        {page === "attendance" && <AttendancePage me={me} api={api} onChanged={load} sessions={data.sessions||[]} offerings={data.offerings||[]} rows={data.attendance||[]} onAsk={askAssistant}/>}
        {page === "debts" && (
          <Retakes
            subjectFilter={subjectFilter} onSubjectChange={chooseSubject}
            data={data}
            staff={staff}
            offerings={offeringOptions}
            owned={offerings}
            mutate={mutate}
            edit={edit}
          />
        )}
        {page === "legacy-materials" && (
          <>
            {materialCourse && <div className="material-filter"><span>Предмет: <strong>{materialCourse}</strong></span><button className="link" onClick={() => setMaterialCourse("")}>Все предметы ×</button></div>}
            {staff && (
              <button
                className="primary"
                onClick={() =>
                  edit(
                    "Добавить материал",
                    [
                      {
                        name: "offering_id",
                        label: "Преподавание",
                        options: offeringOptions,
                      },
                      field("title", "Название"),
                      field("url", "Ссылка", "url"),
                    ],
                    "materials",
                  )
                }
              >
                + Материал
              </button>
            )}
            <List
              rows={(data.materials || []).filter(x => !materialCourse || x.course === materialCourse)}
              render={(x) => (
                <>
                  <div>
                    <b>{x.title}</b>
                    <span>
                      {x.course} · версия {x.version} ·{" "}
                      <a href={x.url} target="_blank" rel="noreferrer">
                        Открыть ↗
                      </a>
                    </span>
                  </div>
                  {staff && (
                    <button
                      className="link"
                      onClick={() =>
                        edit(
                          "Новая версия материала",
                          [
                            field("title", "Название", "text", x.title),
                            field("url", "Ссылка", "url", x.url),
                          ],
                          `materials/${x.id}`,
                          "PATCH",
                        )
                      }
                    >
                      Новая версия
                    </button>
                  )}
                </>
              )}
            />
          </>
        )}
        {page === "contacts" && (
          <>
            {["teacher","coordinator","headman"].includes(me.role) && (
              <div className="section-head" style={{justifyContent:"flex-end"}}>
                <button aria-label="Добавить контакт" title="Добавить контакт" className="primary contact-add" onClick={() => edit("Добавить контакт",[
                  {...field("name","ФИО"),placeholder:me.name||"",required:false},
                  field("position","Должность"),
                  {...field("phone","Телефон","tel"),required:false},
                  {...field("email","Email","email"),placeholder:me.email||"",required:false},
                  {...field("telegram","Telegram (@username)"),required:false},
                ],"contacts")}>+</button>
              </div>
            )}
            <List
              rows={data.contacts}
              render={(x) => (
                <>
                  <div>
                    <b>{x.name}</b>
                    <span>
                      {x.position}
                    </span><span className="contact-links">{x.telegram&&<a href={`https://t.me/${x.telegram}`} target="_blank" rel="noreferrer">@{x.telegram} ↗</a>}{x.email&&<a href={`mailto:${x.email}`}>{x.email}</a>}{x.phone&&<a href={`tel:${x.phone.replace(/[^+0-9]/g,"")}`}>{x.phone}</a>}
                    </span>
                  </div>
                  {(coordinator || x.user_id===me.id) && (
                    <button
                      className="link"
                      onClick={() =>
                        edit(
                          "Изменить контакт",
                          [
                            field("name", "Имя", "text", x.name),
                            field(
                              "position",
                              "Ответственность",
                              "text",
                              x.position,
                            ),
                            {...field("phone", "Телефон", "tel", x.phone),required:false},
                            {...field("email", "Почта", "email", x.email),required:false},
                            {...field("telegram", "Telegram (@username)", "text", x.telegram),required:false},
                          ],
                          `contacts/${x.id}`,
                          "PATCH",
                        )
                      }
                    >
                      Изменить
                    </button>
                  )}
                </>
              )}
            />
          </>
        )}
        {page === "projects" && (
          <>
            {!openedApplication&&<>
            {!selectedProject&&<><ProjectInterests api={api}/>
            <div className="project-discovery">
              <h2>Найти команду</h2>
              <button className="assistant-action" onClick={()=>askAssistant('Подбери мне проект')}>Подобрать проект с помощником</button>
            </div>
            <div className="project-filter-panel">
              <label>Поиск<input type="search" placeholder="Название, технология, роль" value={projectQuery} onChange={e=>setProjectQuery(e.target.value)}/></label>
              <label>Роль<select value={projectRole} onChange={e=>setProjectRole(e.target.value)}><option value="">Все роли</option>{projectRoles.map(r=><option key={r}>{r}</option>)}</select></label>
              <label>Стек<select value={projectStack} onChange={e=>setProjectStack(e.target.value)}><option value="">Все технологии</option>{projectStacks.map(s=><option key={s}>{s}</option>)}</select></label>
              <label>Места<select value={projectAvailability} onChange={e=>setProjectAvailability(e.target.value)}><option value="all">Все проекты</option><option value="open">Есть свободные места</option></select></label>
              <button className="link" onClick={()=>{setProjectQuery('');setProjectRole('');setProjectStack('');setProjectAvailability('all');}}>Сбросить</button>
            </div>
            <div className="section-head">
              <h2>Проекты</h2>
              <button
                className="primary"
                onClick={() =>
                  edit(
                    "Создать проект",
                    [
                      field("title", "Название"),
                      field("description", "Описание", "textarea"),
                    ],
                    "projects",
                  )
                }
              >
                + Проект
              </button>
            </div>
            </>}
            {selectedProject&&<button type="button" className="calendar-back project-back" onClick={()=>{setOpenedProject(null);location.hash='projects';}}>← Все проекты</button>}
            <div className={'cards project-catalog'+(selectedProject?' project-catalog-detail':'')}>
              {(selectedProject?[selectedProject]:visibleProjects).map((x,i) => (
                <article className={`project-card project-palette-${i%3}`} key={x.id} id={`project-${x.id}`}>
                  {!selectedProject?<button type="button" className="project-card-preview" onClick={()=>{setOpenedProject(x.id);location.hash='projects/project-'+x.id;}}>
                    <span className="project-card-top"><span className="project-symbol">{x.title?.[0]?.toLocaleUpperCase('ru')}</span><span className="meta">{x.owner}</span><span className="calendar-subject-arrow" aria-hidden="true">→</span></span>
                    <strong>{x.title}</strong>
                    <span className="project-preview-description">{x.description}</span>
                    <span className="project-skill-tags">{[...new Set(x.roles.map(r=>r.title))].slice(0,4).map(role=><span key={role}>{role}</span>)}</span>
                  </button>:<>
                  <div className="project-card-top"><span className="project-symbol">{x.title?.[0]?.toLocaleUpperCase('ru')}</span><span className="meta">{x.owner}</span></div>
                  <h2>{x.title}</h2>
                  <p className="multiline">{x.description}</p>
                  {x.roles.map((r) => {
                    const own = (data.applications || []).find(
                      (a) => a.role_id === r.id && a.user_id === me.id,
                    );
                    return (
                      <div className="role" key={r.id}>
                        <div>
                          <b>{r.title}</b>
                          <small>
                            <span className="project-skill-tags">{String(r.skills||'').split(/[,;·]/).map(s=>s.trim()).filter(Boolean).map((skill,index)=><span key={index}>{skill}</span>)}</span>
                            <span className="project-places">{Math.max(0,Number(r.capacity)-Number(r.booked||0))} свободных из {r.capacity}</span>
                          </small>
                        </div>
                        {["student", "headman"].includes(me.role) &&
                          x.owner_id !== me.id && (
                            <button
                              disabled={!!own||Number(r.booked||0)>=Number(r.capacity)}
                              onClick={() =>setProjectApplication({role_id:r.id,project:x.title,role:r.title})}
                            >
                              {own
                                ? {
                                    pending: "На рассмотрении",
                                    accepted: "Принята",
                                    rejected: "Отклонена",
                                  }[own.status]
                                : Number(r.booked||0)>=Number(r.capacity)?"Мест нет":"Подать заявку"}
                            </button>
                          )}
                      </div>
                    );
                  })}
                  {x.owner_id === me.id && (
                    <button
                      className="link"
                      onClick={() =>
                        edit(
                          "Добавить позицию",
                          [
                            field("title", "Роль"),
                            field("skills", "Навыки"),
                            field("capacity", "Число мест", "number"),
                          ],
                          `projects/${x.id}/roles`,
                        )
                      }
                    >
                      + Позиция в проекте
                    </button>
                  )}
                  </>}
                </article>
              ))}
            </div>
            {!selectedProject&&!visibleProjects.length&&<p className="empty">Подходящих проектов пока нет.</p>}
            </>}
            <h2>{openedApplication?'Заявка в проект':'Мои заявки и заявки в мои проекты'}</h2>
            <div className="project-application-catalog">
              {((selectedProject?(data.applications||[]).filter(a=>selectedProject.roles.some(r=>r.id===a.role_id)):data.applications)||[]).map(x=>openedApplication===x.id?<article className="project-application-detail" key={x.id}>
                  <button type="button" className="calendar-back" onClick={()=>setOpenedApplication(null)}>← Все заявки</button>
                  <div className="record-heading"><h2>{x.project}</h2><span className={'application-status '+x.status}>{({pending:'На рассмотрении',accepted:'Принята',rejected:'Отклонена'})[x.status]}</span></div>
                  <dl className="record-fields">
                    <div><dt>Роль</dt><dd>{x.role}</dd></div><div><dt>Кандидат</dt><dd>{x.applicant}</dd></div>
                    <div className="record-full"><dt>Мотивация</dt><dd className="multiline">{x.message||'—'}</dd></div>
                    <div><dt>Навыки</dt><dd>{x.candidate?.skills?.join(', ')||'—'}</dd></div>
                    <div><dt>Интересы</dt><dd>{[...(x.candidate?.topics||[]),...(x.candidate?.roles||[])].join(', ')||'—'}</dd></div>
                    <div className="record-full"><dt>О себе</dt><dd className="multiline">{x.candidate?.bio||'—'}</dd></div>
                    <div><dt>Резюме</dt><dd>{x.resume_url?<a href={x.resume_url} target="_blank" rel="noreferrer">Открыть PDF ↗</a>:'Не приложено'}</dd></div>
                  </dl>
                  {x.user_id===me.id&&x.status==='pending'&&<button className="link" onClick={()=>setProjectApplication({application_id:x.id,role_id:x.role_id,project:x.project,role:x.role,message:x.message})}>Обновить резюме и профиль</button>}
                  {x.user_id !== me.id && x.status === "pending" && (
                    <div className="toolbar">
                      <button
                        className="link"
                        onClick={() => action(`applications/${x.id}/accept`)}
                      >
                        Принять
                      </button>
                      <button
                        className="link"
                        onClick={() => action(`applications/${x.id}/reject`)}
                      >
                        Отклонить
                      </button>
                    </div>
                  )}
                </article>:openedApplication===null?<button type="button" className="project-application-card" key={x.id} onClick={()=>setOpenedApplication(x.id)}>
                  <span><strong>{x.project} · {x.role}</strong><small>{x.applicant}</small></span>
                  <span className={'application-status '+x.status}>{({pending:'На рассмотрении',accepted:'Принята',rejected:'Отклонена'})[x.status]}</span>
                  <span className="calendar-subject-arrow">→</span>
                </button>:null)}
            </div>
            {!(data.applications||[]).length&&<p className="empty">Заявок пока нет.</p>}
          </>
        )}
        {page === "curation" && me.role === 'curator' && <CurationPage data={data.curation} mutate={mutate}/>}
        {page === "admin" && coordinator && (
          <Admin
            directory={data.directory}
            offerings={data.offerings}
            edit={edit}
            mutate={mutate}
            curation={data.curation}
          />
        )}

        {page==='assistant'&&!assistantOpen&&<button className="assistant-action" onClick={()=>setAssistantOpen(true)}>Открыть помощника</button>}
      </main>
      <FloatingAssistant key={me.id} open={assistantOpen} request={assistantRequest?.owner===me.id?assistantRequest:null} onOpen={()=>setAssistantOpen(true)} onClose={()=>setAssistantOpen(false)} me={me} offerings={data.offerings||[]} call={assistantCall} onAction={(draft)=>{
        if(!staff)return;
        if(draft.type==='newCoursework')setCourseworkDraft(draft);
        else if(draft.type==='newAnnouncement')openAnnouncementForm(draft);
        else if(draft.type==='newHomework')openHomeworkForm({...draft,fromChat:true});
      }}/>
      {staff&&courseworkDraft&&<CourseworkForm
        offerings={offerings.filter(o=>!courseworkDraft.courseId||String(o.course_id)===courseworkDraft.courseId)}
        api={api} onChanged={load} onClose={()=>setCourseworkDraft(null)} draft={courseworkDraft}
      />}
      <section className="study-rail" aria-label="Дедлайны и быстрые переходы">
        <div className="rail-heading"><span className="rail-symbol"><Icon name="sparkle" size={21}/></span><div><strong>Ближайшие сроки</strong></div></div>
        <div className="rail-section-head"><h2>Сроки недели</h2><span>{railDeadlines.length}</span></div>
        <div className="deadline-list">{railDeadlines.length ? railDeadlines.slice(0, 4).map(x => <button key={x.key} onClick={() => {location.hash=deadlineTarget(x);}}><span className={`deadline-dot ${x.priority === "Срок прошёл" ? "overdue" : ""}`}/><span><small>{x.course}</small><strong>{x.title}</strong><time dateTime={x.date}>{new Date(x.date + "T12:00:00+03:00").toLocaleDateString("ru-RU", {timeZone:"Europe/Moscow",day:"numeric",month:"long"})}{x.all_day ? " · время не указано" : ""}</time></span><Icon name="arrow" size={14}/></button>) : <div className="rail-empty"><Icon name="homework" size={26}/><strong>{weeklyOverview?'На этой неделе сроков нет':'Загружаем…'}</strong></div>}</div>
        <div className="rail-divider"/>

        <div className="quick-links"><button onClick={() => navigate("materials")}><span className="quick-icon rose"><Icon name="materials"/></span><span>Библиотека</span><Icon name="arrow" size={16}/></button><button onClick={() => navigate("projects")}><span className="quick-icon lilac"><Icon name="projects"/></span><span>Найти команду<small>Учебные проекты и идеи</small></span><Icon name="arrow" size={16}/></button><button onClick={() => navigate("contacts")}><span className="quick-icon mint"><Icon name="contacts"/></span><span>Контакты</span><Icon name="arrow" size={16}/></button></div>


      </section>
    </div>
  );
}
function localDate(x) {
  const d = new Date(x);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function Empty() {
  return <p className="empty">Пока ничего нет.</p>;
}
function List({ rows = [], render }) {
  return (
    <div className="list">
      {rows.length ? (
        rows.map((x, i) => <div key={x.id || i}>{render(x)}</div>)
      ) : (
        <Empty />
      )}
    </div>
  );
}
function Sessions({ rows, actions,extras }) {
  return (
    <List
      rows={rows}
      render={(x) => (
        <>
          <div className="session-icon">▦</div>
          <div>
            <b>
              {x.title} {x.cancelled && <span className="tag">Отменено</span>}
            </b>
            <span>
              {x.course} · {teachingGroupLabel(x)} · {x.room || "Аудитория не указана"}
            </span>
            {extras?.(x)}
          </div>
          <time>{date(x.starts_at)}</time>
          {actions?.(x)}
        </>
      )}
    />
  );
}
function Retakes({data,staff,owned,mutate,edit,subjectFilter,onSubjectChange}) {
 return staff?<DebtManager data={data} offerings={owned} api={api} mutate={mutate} edit={edit}/>:<StudentDebts data={data} mutate={mutate} offerings={data.offerings||[]} subjectFilter={subjectFilter} onSubjectChange={onSubjectChange}/>;
}
function HeadmanAssignments({ directory, groups, edit, mutate }) {
  const [selected, setSelected] = useState("");
  const group = groups.find((item) => String(item.value) === selected) ?? groups[0];
  const assignments = group
    ? (directory.headmen || []).filter((item) => item.group_id === group.value)
    : [];
  const today = moscowDay(Date.now());
  const name = (id) => (directory.users || []).find((user) => user.id === id)?.name ?? id;
  const showDate = (date) => date.split("-").reverse().join(".");

  function assign() {
    edit(
      `Назначить старосту · ${group.label}`,
      [
        {
          name: "user_id",
          label: "Староста",
          options: (directory.users || [])
            .filter((user) => ["student", "headman"].includes(user.role))
            .map((user) => option(user.id, user.name)),
        },
        field("starts_on", "Начало полномочий", "date"),
        { ...field("ends_on", "Окончание полномочий", "date"), required: false },
      ],
      async (values) => {
        const previous = assignments.find((item) =>
          item.starts_on <= values.starts_on && (!item.ends_on || item.ends_on >= values.starts_on),
        );
        if (previous?.starts_on === values.starts_on) {
          throw Error("Назначение уже начинается в этот день. Если оно запланировано, сначала отмените его.");
        }
        if (previous) {
          const lastDay = new Date(values.starts_on + "T00:00:00Z");
          lastDay.setUTCDate(lastDay.getUTCDate() - 1);
          const lastDate = showDate(lastDay.toISOString().slice(0, 10));
          if (!window.confirm(
            `Заменить старосту ${name(previous.user_id)} на ${name(Number(values.user_id))} с ${showDate(values.starts_on)}? Последний день полномочий прежнего старосты — ${lastDate}.`,
          )) return false;
        }
        return mutate("headmen", {
          ...values,
          group_id: group.value,
          replace_assignment_id: previous?.id ?? null,
        });
      },
    );
  }

  return (
    <section>
      <h2>Старосты по группам</h2>
      <div className="toolbar">
        <label>
          Учебная группа
          <select value={group ? String(group.value) : ""} onChange={(e) => setSelected(e.target.value)}>
            {!group && <option value="">Нет групп</option>}
            {groups.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!group} onClick={assign}>Назначить старосту</button>
      </div>
      <List rows={assignments} render={(item) => {
        const future = item.starts_on > today;
        const status = future ? "Запланировано" : item.ends_on && item.ends_on < today ? "Завершено" : "Действует";
        return (
          <>
            <div>
              <b>{name(item.user_id)}</b>
              <span>
                {group.label} · с {showDate(item.starts_on)}
                {item.ends_on ? ` по ${showDate(item.ends_on)}` : " · бессрочно"} · {status}
              </span>
            </div>
            {future && <button className="link" onClick={() => edit(
              `Отменить назначение ${name(item.user_id)} в группе ${group.label} с ${showDate(item.starts_on)}?`,
              [],
              () => mutate(`headmen/${item.id}`, {}, "DELETE"),
            )}>Отменить назначение</button>}
          </>
        );
      }} />
    </section>
  );
}

function Admin({ directory = {}, offerings = [], edit, mutate, curation }) {
  const users = (directory.users || []).map((u) =>
      option(u.id, `${u.name} · ${roleNames[u.role]}`),
    ),
    groups = (directory.groups || []).map((g) => option(g.id, g.name)),
    courses = (directory.courses || []).map((c) => option(c.id, c.title));
  const today = moscowDay(Date.now());

  function transfer(membership) {
    const student = (directory.users || []).find((user) => user.id === membership.user_id);
    const source = groups.find((group) => group.value === membership.group_id);
    const targets = groups.filter((group) => group.value !== membership.group_id);
    edit(
      `Перевести студента · ${student.name}`,
      [
        { name: "target_group_id", label: "Новая группа", options: targets },
        field("transfer_on", "Дата перевода", "date"),
      ],
      async (values) => {
        const start = membership.starts_on.slice(0, 10);
        if (values.transfer_on < today || values.transfer_on <= start) {
          throw Error("Выберите дату не раньше сегодняшней и позже начала членства");
        }
        const target = targets.find((group) => String(group.value) === String(values.target_group_id));
        const lastDay = new Date(values.transfer_on + "T00:00:00Z");
        lastDay.setUTCDate(lastDay.getUTCDate() - 1);
        const lastDate = lastDay.toISOString().slice(0, 10);
        const formatDate = (date) => date.split("-").reverse().join(".");
        const headmanNote = (directory.headmen || []).some((item) =>
          item.user_id === membership.user_id && item.group_id === membership.group_id &&
          item.starts_on <= lastDate && (!item.ends_on || item.ends_on > lastDate),
        ) ? `\nПолномочия старосты в прежней группе закончатся ${formatDate(lastDate)}.` : "";
        if (!window.confirm(
          `Перевести ${student.name} из ${source.label} в ${target.label} с ${formatDate(values.transfer_on)}?\nПоследний день в прежней группе — ${formatDate(lastDate)}.${headmanNote}`,
        )) return false;
        return mutate("memberships/transfer", {
          user_id: membership.user_id,
          group_id: membership.group_id,
          starts_on: start,
          ...values,
        });
      },
    );
  }
  return (
    <>
      <div className="toolbar">
        <button
          className="primary"
          onClick={() =>
            edit(
              "Новый пользователь",
              [
                field("name", "Имя"),
                field("email", "Почта", "email"),
                field(
                  "password",
                  "Начальный пароль (от 12 символов)",
                  "password",
                ),
                {
                  name: "role",
                  label: "Роль",
                  options: Object.entries(roleNames).map(([k, v]) =>
                    option(k, v),
                  ),
                },
              ],
              "users",
            )
          }
        >
          + Пользователь
        </button>
        <button
          className="primary"
          onClick={() =>
            edit("Новая группа", [field("name", "Название")], "groups")
          }
        >
          + Группа
        </button>
        <button
          className="primary"
          onClick={() =>
            edit("Новая дисциплина", [field("title", "Название")], "courses")
          }
        >
          + Дисциплина
        </button>
        <button
          className="primary"
          onClick={() =>
            edit(
              "Новое преподавание",
              [
                { name: "course_id", label: "Дисциплина", options: courses },
                {
                  name: "teacher_id",
                  label: "Преподаватель",
                  options: (directory.users || [])
                    .filter((u) => u.role === "teacher")
                    .map((u) => option(u.id, u.name)),
                },
                { name: "group_id", label: "Группа", options: groups },
                field("semester", "Семестр"),
              ],
              "offerings",
            )
          }
        >
          + Преподавание
        </button>
        <button
          className="primary"
          onClick={() =>
            edit(
              "Зачислить в группу",
              [
                { name: "user_id", label: "Студент", options: users },
                { name: "group_id", label: "Группа", options: groups },
                field("starts_on", "Дата начала", "date"),
                {
                  ...field("ends_on", "Дата окончания", "date"),
                  required: false,
                },
              ],
              "memberships",
            )
          }
        >
          Зачислить в группу
        </button>
      </div>
      <TeacherManagement directory={directory} offerings={offerings} mutate={mutate}/>
      <CurationPage data={curation} coordinator mutate={mutate}/>
      <h2>Пользователи</h2>
      <List
        rows={(directory.users || []).filter(u => u.role !== 'teacher')}
        render={(x) => (
          <>
            <b>{x.name}</b>
            <span>
              {roleNames[x.role]} · {x.email}
            </span>
          </>
        )}
      />
      <h2>Состав групп и периоды</h2>
      <List
        rows={directory.memberships}
        render={(m) => (
          <>
            <div>
              <b>
                {(directory.users || []).find((u) => u.id === m.user_id)?.name}{" "}
                ·{" "}
                {
                  (directory.groups || []).find((g) => g.id === m.group_id)
                    ?.name
                }
              </b>
              <span>
                С {new Date(m.starts_on).toLocaleDateString("ru-RU")} ·{" "}
                {m.ends_on
                  ? `по ${new Date(m.ends_on).toLocaleDateString("ru-RU")}`
                  : "действует"}
              </span>
            </div>
            {m.starts_on.slice(0, 10) <= today &&
              (!m.ends_on || m.ends_on.slice(0, 10) >= today) &&
              groups.length > 1 &&
              (directory.users || []).some((user) => user.id === m.user_id) && (
                <button className="link" onClick={() => transfer(m)}>Перевести</button>
              )}
            {!m.ends_on && (
              <button
                className="link"
                onClick={() =>
                  edit(
                    "Завершить членство",
                    [
                      {
                        name: "user_id",
                        label: "Студент",
                        options: [
                          option(
                            m.user_id,
                            (directory.users || []).find(
                              (u) => u.id === m.user_id,
                            )?.name,
                          ),
                        ],
                        value: m.user_id,
                      },
                      {
                        name: "group_id",
                        label: "Группа",
                        options: [
                          option(
                            m.group_id,
                            (directory.groups || []).find(
                              (g) => g.id === m.group_id,
                            )?.name,
                          ),
                        ],
                        value: m.group_id,
                      },
                      field(
                        "starts_on",
                        "Начало периода",
                        "date",
                        m.starts_on.slice(0, 10),
                      ),
                      field("ends_on", "Окончание периода", "date"),
                    ],
                    "memberships/end",
                  )
                }
              >
                Завершить период
              </button>
            )}
          </>
        )}
      />
      <HeadmanAssignments directory={directory} groups={groups} edit={edit} mutate={mutate} />
      <h2>Преподавания</h2>
      <List
        rows={offerings}
        render={(x) => (
          <>
            <b>{x.title}</b>
            <span>
              {teachingGroupLabel(x)} · {x.semester}
            </span>
          </>
        )}
      />
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
