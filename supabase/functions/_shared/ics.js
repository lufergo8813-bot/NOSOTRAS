// Genera un calendario iCalendar (RFC 5545) con los pagos (como eventos que se repiten)
// y las tareas con fecha. Lo usan la app (descarga .ics) y la función `calendar` (suscripción).
import { REMINDER_CATEGORIES, RECURRENCES, formatMoney, parseISO } from './utils.js';

const RRULE = {
  weekly: 'FREQ=WEEKLY', biweekly: 'FREQ=WEEKLY;INTERVAL=2',
  monthly: 'FREQ=MONTHLY', bimonthly: 'FREQ=MONTHLY;INTERVAL=2', quarterly: 'FREQ=MONTHLY;INTERVAL=3',
  semiannual: 'FREQ=MONTHLY;INTERVAL=6', yearly: 'FREQ=YEARLY',
};

const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const day = (iso) => iso.replace(/-/g, '');
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Pliega líneas a 75 octetos como exige el estándar (sin partir caracteres UTF-8). */
function fold(lineText) {
  const te = new TextEncoder();
  if (te.encode(lineText).length <= 75) return lineText;
  const out = [];
  let cur = '';
  let len = 0;
  for (const ch of lineText) {
    const l = te.encode(ch).length;
    if (len + l > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += l;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** Regla de repetición respetando fin de mes (un pago del 31 cae el último día de cada mes). */
export function rruleFor(rem) {
  const base = RRULE[rem.recurrence];
  if (!base) return null;
  const anchor = Number(rem.anchor_day || parseISO(rem.due_date).getDate());
  const monthly = base.startsWith('FREQ=MONTHLY') || base === 'FREQ=YEARLY';
  if (monthly && anchor > 28) {
    const days = Array.from({ length: anchor - 27 }, (_, i) => 28 + i).join(',');
    const month = base === 'FREQ=YEARLY' ? `;BYMONTH=${parseISO(rem.due_date).getMonth() + 1}` : '';
    return `${base}${month};BYMONTHDAY=${days};BYSETPOS=-1`;
  }
  return base;
}

/** Alarma a las 9:00 a. m., `days` días antes del evento de día completo. */
function alarm(days, description) {
  const trigger = days > 0 ? `-PT${days * 24 - 9}H` : 'PT9H';
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(description)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
}

export function buildICS({ household, reminders = [], tasks = [], now = new Date(), includeTasks = true }) {
  const cur = household?.currency || 'COP';
  const ts = stamp(now);
  const L = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nosotras//Tareas y pagos//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(`Nosotras · ${household?.name || 'Nuestro hogar'}`)}`,
    'X-WR-TIMEZONE:' + (household?.timezone || 'America/Bogota'),
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ];

  for (const r of reminders) {
    if (!r.active || !r.due_date) continue;
    const cat = REMINDER_CATEGORIES[r.category] || REMINDER_CATEGORIES.otro;
    const summary = `${cat.emoji} ${r.title}${r.amount ? ' · ' + formatMoney(r.amount, cur) : ''}`;
    const desc = [`${cat.label} · ${RECURRENCES[r.recurrence]?.label || ''}`, r.notes].filter(Boolean).join('\n');
    const rule = rruleFor(r);
    L.push('BEGIN:VEVENT', `UID:pago-${r.id}@nosotras`, `DTSTAMP:${ts}`,
      `DTSTART;VALUE=DATE:${day(r.due_date)}`, `SUMMARY:${esc(summary)}`, `DESCRIPTION:${esc(desc)}`,
      'TRANSP:TRANSPARENT', 'CATEGORIES:Pagos');
    if (rule) L.push(`RRULE:${rule}`);
    L.push(...alarm(Number(r.notice_days ?? 3), `Pago: ${r.title}`));
    if (Number(r.notice_days) > 0) L.push(...alarm(0, `Vence hoy: ${r.title}`));
    L.push('END:VEVENT');
  }

  if (includeTasks) {
    for (const t of tasks) {
      if (t.status === 'hecha' || !t.due_date) continue;
      L.push('BEGIN:VEVENT', `UID:tarea-${t.id}@nosotras`, `DTSTAMP:${ts}`,
        `DTSTART;VALUE=DATE:${day(t.due_date)}`, `SUMMARY:${esc('✅ ' + t.title)}`,
        `DESCRIPTION:${esc(t.description || '')}`, 'TRANSP:TRANSPARENT', 'CATEGORIES:Tareas',
        ...alarm(0, `Tarea: ${t.title}`), 'END:VEVENT');
    }
  }

  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
