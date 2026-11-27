// Utilidades puras (sin DOM) — fechas, recurrencias, formato.
// Las fechas se manejan como texto 'AAAA-MM-DD' en hora local para evitar
// desfases por zona horaria.

export const PRIORITIES = {
  alta: { label: 'Alta', rank: 0 },
  media: { label: 'Media', rank: 1 },
  baja: { label: 'Baja', rank: 2 },
};

export const STATUSES = {
  pendiente: 'Pendiente',
  en_curso: 'En curso',
  hecha: 'Hecha',
};

export const TASK_CATEGORIES = ['Hogar', 'Finanzas', 'Salud', 'Compras', 'Trámites', 'Mascotas', 'Viajes', 'Otro'];

export const REMINDER_CATEGORIES = {
  impuesto: { label: 'Impuesto', emoji: '🧾' },
  servicio: { label: 'Servicio público', emoji: '💡' },
  vivienda: { label: 'Arriendo / Administración', emoji: '🏠' },
  credito: { label: 'Crédito / Tarjeta', emoji: '🏦' },
  seguro: { label: 'Seguro', emoji: '🛡️' },
  mantenimiento: { label: 'Mantenimiento', emoji: '🔧' },
  suscripcion: { label: 'Suscripción', emoji: '📺' },
  salud: { label: 'Salud', emoji: '🩺' },
  otro: { label: 'Otro', emoji: '📌' },
};

export const RECURRENCES = {
  none: { label: 'Una sola vez' },
  weekly: { label: 'Semanal', days: 7 },
  biweekly: { label: 'Quincenal', days: 14 },
  monthly: { label: 'Mensual', months: 1 },
  bimonthly: { label: 'Bimestral', months: 2 },
  quarterly: { label: 'Trimestral', months: 3 },
  semiannual: { label: 'Semestral', months: 6 },
  yearly: { label: 'Anual', months: 12 },
};

const pad = (n) => String(n).padStart(2, '0');

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISO(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayISO(now = new Date()) {
  return toISO(now);
}

export function addDaysISO(iso, days) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + days);
  return toISO(d);
}

/** Suma meses respetando el día ancla (31 → 28/29/30 según el mes, sin "deriva"). */
export function addMonthsISO(iso, months, anchorDay) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const day = anchorDay || d;
  const total = m - 1 + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(ny, nm + 1, 0).getDate();
  return `${ny}-${pad(nm + 1)}-${pad(Math.min(day, lastDay))}`;
}

/** Días entre hoy y la fecha (negativo = ya pasó). */
export function daysUntil(iso, from = todayISO()) {
  if (!iso) return null;
  return Math.round((parseISO(iso) - parseISO(from)) / 86400000);
}

/** Próximo vencimiento según la recurrencia. Devuelve null si no se repite. */
export function nextDueDate(iso, recurrence, anchorDay) {
  const r = RECURRENCES[recurrence];
  if (!r || recurrence === 'none') return null;
  if (r.days) return addDaysISO(iso, r.days);
  return addMonthsISO(iso, r.months, anchorDay);
}

/** Equivalente mensual de un pago recurrente (para el resumen de gastos fijos). */
export function monthlyEquivalent(rem) {
  const amount = Number(rem.amount || 0);
  const r = RECURRENCES[rem.recurrence];
  if (!amount || !r || rem.recurrence === 'none') return 0;
  if (r.days) return (amount * 365) / 12 / r.days;
  return amount / r.months;
}

/** Fechas de vencimiento de un recordatorio dentro de [from, to] (máx. `max`). */
export function occurrences(rem, from, to, max = 60) {
  const out = [];
  let d = rem.due_date;
  let guard = 0;
  while (d && d <= to && guard++ < 500 && out.length < max) {
    if (d >= from) out.push(d);
    d = nextDueDate(d, rem.recurrence, rem.anchor_day);
  }
  return out;
}

/** Fecha y hora local en una zona horaria IANA (para el servidor, que corre en UTC). */
export function localParts(date = new Date(), timeZone = 'America/Bogota') {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday };
}

/** Estado de un recordatorio: 'vencido' | 'proximo' | 'al_dia' | 'inactivo'. */
export function reminderStatus(rem, today = todayISO()) {
  if (!rem.active) return 'inactivo';
  const d = daysUntil(rem.due_date, today);
  if (d < 0) return 'vencido';
  if (d <= Math.max(Number(rem.notice_days ?? 3), 0)) return 'proximo';
  return 'al_dia';
}

/** Grupo temporal de una tarea abierta. */
export function taskBucket(task, today = todayISO()) {
  if (task.status === 'hecha') return 'hechas';
  if (!task.due_date) return 'sinfecha';
  const d = daysUntil(task.due_date, today);
  if (d < 0) return 'vencidas';
  if (d === 0) return 'hoy';
  if (d <= 7) return 'semana';
  return 'despues';
}

export function sortTasks(a, b) {
  const da = a.due_date || '9999-12-31';
  const db = b.due_date || '9999-12-31';
  if (da !== db) return da < db ? -1 : 1;
  return (PRIORITIES[a.priority]?.rank ?? 1) - (PRIORITIES[b.priority]?.rank ?? 1);
}

const fmtShort = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
const fmtLong = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtWeekday = new Intl.DateTimeFormat('es', { weekday: 'long' });

export function formatDate(iso, long = false) {
  if (!iso) return '';
  const d = parseISO(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return (long || !sameYear ? fmtLong : fmtShort).format(d).replace('.', '');
}

/** Etiqueta relativa: "Hoy", "Mañana", "Vencida hace 2 días", "viernes", "3 dic". */
export function relativeDue(iso, today = todayISO()) {
  if (!iso) return 'Sin fecha';
  const d = daysUntil(iso, today);
  if (d < -1) return `Vencida hace ${-d} días`;
  if (d === -1) return 'Venció ayer';
  if (d === 0) return 'Hoy';
  if (d === 1) return 'Mañana';
  if (d < 7) return fmtWeekday.format(parseISO(iso));
  return formatDate(iso);
}

export function timeAgo(ts) {
  const s = Math.round((Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return 'ahora';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 7) return `hace ${Math.floor(s / 86400)} d`;
  return formatDate(toISO(new Date(ts)));
}

export function formatMoney(amount, currency = 'COP') {
  if (amount === null || amount === undefined || amount === '') return '';
  try {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2,
    }).format(Number(amount));
  } catch {
    return `${currency} ${Number(amount).toLocaleString('es')}`;
  }
}

export function escapeHTML(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function initials(name) {
  return String(name || '?').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}
