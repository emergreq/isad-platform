import {moscowToday} from './study-week.js';

const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const statuses = {
  accepted: 'Принято',
  submitted: 'На проверке',
  revision: 'На доработке',
  rejected: 'Отклонено',
};

export function teacherAction(question, now = Date.now()) {
  const query = question.toLowerCase().replaceAll('ё', 'е');
  const homework = /домашк|домашн|(?:^|[^а-я])дз(?:[^а-я]|$)|задани/.test(query);
  const link = question.match(/https?:\/\/[^\s<>"«»]+/i)?.[0]?.replace(/[.,;!?)]+$/, '');
  const announcement = /анонс|объявлен|обьявлен/.test(query);
  let type;
  const create = /добав|добв|созда|назнач|задать|выдать|опублик/.test(query);
  const coursework = /курсов|крусов/.test(query);
  if (announcement && (create || link || /прикреп|встав|ссылк/.test(query))) type = 'newAnnouncement';
  else if (coursework && /исправ|измен|редакт|поправ/.test(query)) type = 'editCoursework';
  else if (coursework && create) type = 'newCoursework';
  else if (homework && create) type = 'newHomework';
  else if (homework && /кто.*(?:сдал|сдавал|отправил)/.test(query)) type = 'homeworkStatus';
  if (!type) return null;

  const today = moscowToday(now);
  const [, currentYear, currentMonth] = today.match(/^(\d{4})-(\d{2})/);
  const dateText = query.replace(/https?:\/\/[^\s<>"«»]+/gi, '');
  const draft = type === 'newAnnouncement' ? {type, url: link?.startsWith('https://') ? link : ''} : {type};
  const words = dateText.match(new RegExp(`\\b(\\d{1,2})\\s+(${months.join('|')})(?:\\s+(\\d{4}))?(?![а-я])`));
  const numeric = dateText.match(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?\b/);
  const dayOnly = dateText.match(/\b(\d{1,2})\s+числ[оае]/);
  const day = words?.[1] ?? numeric?.[1] ?? dayOnly?.[1];
  if (!day) return draft;
  const month = words ? months.indexOf(words[2]) + 1 : numeric?.[2] ?? currentMonth;
  const iso = `${words?.[3] ?? numeric?.[3] ?? currentYear}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
  const parsed = new Date(iso + 'T12:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== iso) return {type, invalidDate: true};
  return {...draft, date: iso};
}

export function teacherActionReply(action, works) {
  if (action.invalidDate) return {text: 'Укажи корректную дату, например 17 декабря.'};
  if (action.type === 'newAnnouncement') {
    const linkHint = action.url ? ' Ссылка уже в форме.' : ' Вставь HTTPS-ссылку в поле «Ссылка на занятие».';
    return {text: 'Выбери предмет и группу, укажи название и дату, затем нажми «Опубликовать».' + linkHint, action};
  }
  if (action.type === 'newCoursework') {
    const deadline = action.date ? ` Дата сдачи уже заполнена: ${action.date.split('-').reverse().join('.')}.` : '';
    return {text: 'Выбери предмет и группу, укажи название и дату сдачи, приложи файл с требованиями и нажми «Опубликовать».' + deadline, action};
  }
  if (action.type === 'newHomework') {
    const deadline = action.date ? ` В форме уже стоит ${action.date.split('-').reverse().join('.')} в 23:59 МСК. Время можно поправить.` : '';
    return {text: 'Выбери занятие, введи название и условие, укажи срок и нажми «Сохранить».' + deadline, action};
  }
  if (action.type === 'editCoursework') {
    const cards = works.filter(work => work.kind === 'coursework' && work.event_id).map(work => ({
      title: work.title, detail: work.course, href: `#calendar/event-${work.event_id}?date=${moscowToday(work.due_at)}`, label: 'Открыть для редактирования',
    }));
    return {text: cards.length ? 'Открой нужную курсовую и нажми «Изменить» в календаре.' :
      'В выбранных предметах нет курсовых работ.', cards};
  }
  if (!action.date) return {text: 'На какую дату был срок сдачи? Например, «Кто сдал ДЗ на 16 декабря?»'};
  const matches = works.filter(work => work.kind === 'homework' && work.due_at && moscowToday(work.due_at) === action.date);
  const cards = matches.map(work => ({
    title: work.title, href: work.href, label: 'Открыть журнал',
    detail: [work.course, ...work.students.map(student => {
      const status = statuses[student.decision] || (student.submitted_at ? 'Отправлено' : 'Не отправлено');
      return `${student.name} — ${status}`;
    })].join('\n'),
  }));
  const date = action.date.split('-').reverse().join('.');
  return {text: cards.length ? `Домашние задания со сроком ${date} (МСК).` :
    `Домашних заданий со сроком ${date} (МСК) по выбранным предметам нет.`, cards};
}
