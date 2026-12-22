const normalize = value => String(value || '').toLowerCase().replaceAll('ё','е').replace(/\s+/g,' ').trim();

// Domain vocabulary links descriptions of SQL operations with their names in the course.
const concepts = [
  { pattern: /mongodb.*(?:запрет|обязател|валидатор|схем)|(?:запрет|обязател|валидатор|схем).*mongodb|\$jsonschema/, terms: 'MongoDB jsonSchema validator required схема в MongoDB', heading: /схема в mongodb/, introductory: /schema\s*-?\s*free/ },
  { pattern: /elasticsearch.*(?:like|компромисс|сравнен)|(?:like|компромисс|сравнен).*elasticsearch/, terms: 'Elasticsearch LIKE сравнение согласованность морфология ранжирование фасеты', heading: /нужен ли elasticsearch|достаточно реляционной/ },
  { pattern: /(?:встав|insert).*(?:дубликат|дубл|уже существ|конфликт|повторн)|(?:дубликат|дубл|конфликт|существующ).*(?:встав|insert|обнов)/, terms: 'ON CONFLICT DO UPDATE upsert', heading: /\bon conflict\b|\bupsert\b/ },
  { pattern: /декартов|cross\s+join|cartesian\s+join|кажд\p{L}*\s+(?:строк|запис)\p{L}*.*(?:кажд\p{L}*\s+(?:строк|запис)|со всем)|(?:каждую|каждая).*таблиц.*(?:каждую|каждой)/u, terms: 'CROSS JOIN декартово произведение', heading: /\bcross join\b|декартов/ },
  { pattern: /статистик.*(?:оптимизатор|планировщик)|(?:оптимизатор|планировщик).*статистик|(?:команд|что делает).*\banalyze\b/, terms: 'ANALYZE статистика планировщика', heading: /\banalyze\b/ },
  { pattern: /грязн.*чтен|read\s+uncommitted|(?:чита|прочита|видет).*(?:до\s+commit|незафиксир|не\s+зафиксир|до\s+фиксац|до\s+коммит)/, terms: 'грязное чтение PostgreSQL READ UNCOMMITTED', heading: /грязное чтение/ },
  { pattern: /(?:update|обновлен).*(?:без|забыл|забыт|забыть|пропуст).*(?:where|услови)|(?:без|забыл|забыть).*where.*update/, terms: 'UPDATE без WHERE забытый WHERE', heading: /забытый where|update.*where/ },
  { pattern: /(?:отрицательн|меньше\s+нуля|неотрицательн).*(?:цен|значен|запис|столбц)|(?:цен|значен|запис|столбц).*(?:отрицательн|меньше\s+нуля|неотрицательн)/, terms: 'CHECK ограничение целостности', heading: /\bcheck\b/, introductory: /ограничения.*\bcheck\b/ },
];

export function queryFocus(query) {
  const q = normalize(query);
  return concepts.filter(({pattern}) => pattern.test(q));
}

export function headingPriority(row, focus) {
  const lines = String(row.content || '').split(/\r?\n/);
  const heading = normalize(lines[0]);
  const introduction = normalize(lines.slice(0,3).join(' '));
  return focus.some(({heading: pattern, introductory}) => pattern.test(heading) || introductory?.test(introduction)) ? 1 : 0;
}
