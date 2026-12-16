export const calendarTabs=[['session','Занятия'],['homework','Задания'],['coursework','Курсовые'],['test','Контрольные'],['exam','Экзамены'],['other','Другие события']];
export function calendarCategory(item){const kind=item.assessment_kind||item.kind;return ['session','coursework','test','exam'].includes(kind)?kind:['homework','deadline'].includes(kind)?'homework':'other';}
export function calendarSelection(items,view,offering=''){return items.filter(x=>(!offering||String(x.offering_id)===String(offering))&&calendarCategory(x)===view);}
