const DAY_MS = 24 * 60 * 60 * 1000;

export function overdueLabel(dueAt, result, now = Date.now()) {
  const submitted = result?.submitted_at;
  if (!submitted && result?.decision === 'accepted') return '';
  const delay = new Date(submitted || now).getTime() - new Date(dueAt).getTime();
  if (!Number.isFinite(delay) || delay <= 0) return '';
  const days = Math.floor(delay / DAY_MS);
  const hours = Math.floor(delay / 3600000);
  const count = days ? `${days} дн.` : hours ? `${hours} ч.` : 'менее часа';
  return (submitted ? 'Сдано с просрочкой: ' : 'Просрочено: ') + count;
}

export function isExpiredDebtDay(registration, today) {
  if (registration.kind !== 'debt_day' || !registration.starts_at) return false;
  const date = new Date(new Date(registration.starts_at).getTime() + 3 * 3600000).toISOString().slice(0,10);
  return date < today;
}
