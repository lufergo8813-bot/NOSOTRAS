// Arma los mensajes del aviso diario y del resumen semanal (sin acceso a red ni base de datos,
// para poder probarlo). Lo usa la función del servidor `daily-digest`.
import { daysUntil, relativeDue, formatMoney, addDaysISO, occurrences } from './utils.js';

const MAX_LINES = 4;

function line(text, d) {
  return `• ${text} — ${d}`;
}

/** Aviso diario para una persona: tareas vencidas/para hoy y pagos dentro de su ventana de aviso. */
export function dailyFor(member, { tasks, reminders, household, today }) {
  const mine = (x) => !x.assignee_id || x.assignee_id === member.user_id;
  const cur = household.currency || 'COP';
  const items = [];

  for (const t of tasks) {
    if (t.status === 'hecha' || !t.due_date || !mine(t)) continue;
    const d = daysUntil(t.due_date, today);
    if (d <= 0) items.push({ d, text: line(t.title, d === 0 ? 'hoy' : relativeDue(t.due_date, today).toLowerCase()) });
  }
  for (const r of reminders) {
    if (!r.active || !mine(r)) continue;
    const d = daysUntil(r.due_date, today);
    if (d > Number(r.notice_days ?? 3)) continue;
    const when = d < 0 ? `venció hace ${-d} ${-d === 1 ? 'día' : 'días'}` : d === 0 ? 'vence hoy' : d === 1 ? 'vence mañana' : `vence en ${d} días`;
    items.push({ d, text: line(`${r.title}${r.amount ? ' (' + formatMoney(r.amount, cur) + ')' : ''}`, when) });
  }
  if (!items.length) return null;

  items.sort((a, b) => a.d - b.d);
  const overdue = items.filter((i) => i.d < 0).length;
  const title = overdue
    ? `⚠️ ${overdue} ${overdue === 1 ? 'cosa vencida' : 'cosas vencidas'}${items.length > overdue ? ` y ${items.length - overdue} más` : ''}`
    : `📋 ${items.length} ${items.length === 1 ? 'pendiente' : 'pendientes'} para tener en cuenta`;
  const lines = items.slice(0, MAX_LINES).map((i) => i.text);
  if (items.length > MAX_LINES) lines.push(`+${items.length - MAX_LINES} más`);
  return { kind: 'daily', user_id: member.user_id, title, body: lines.join('\n'), url: './#/inicio', tag: 'nosotras-diario' };
}

/** Resumen semanal (domingos): lo que hizo cada una, lo pagado y lo que viene. */
export function weeklyFor(member, { members, tasks, reminders, payments, household, today }) {
  const cur = household.currency || 'COP';
  const weekAgo = addDaysISO(today, -7);
  const nextWeek = addDaysISO(today, 7);

  const done = members.map((m) => {
    const n = tasks.filter((t) => t.status === 'hecha' && t.completed_by === m.user_id && (t.completed_at || '').slice(0, 10) > weekAgo).length;
    return `${m.display_name} ${n}`;
  });
  const paid = payments.filter((p) => p.paid_on > weekAgo && p.paid_on <= today).reduce((a, p) => a + Number(p.amount || 0), 0);
  const upcomingTasks = tasks.filter((t) => t.status !== 'hecha' && t.due_date && t.due_date <= nextWeek).length;
  let upcomingAmount = 0;
  let upcomingPays = 0;
  for (const r of reminders) {
    if (!r.active) continue;
    // Incluye lo vencido sin pagar y lo que vence en los próximos 7 días.
    const n = r.due_date < today ? 1 : occurrences(r, today, nextWeek).length;
    upcomingPays += n;
    upcomingAmount += n * Number(r.amount || 0);
  }

  const body = [
    `✅ Completadas: ${done.join(' · ')}`,
    `💳 Pagado esta semana: ${formatMoney(paid, cur)}`,
    `🗓️ Próximos 7 días: ${upcomingTasks} ${upcomingTasks === 1 ? 'tarea' : 'tareas'} y ${upcomingPays} ${upcomingPays === 1 ? 'pago' : 'pagos'}${upcomingAmount ? ` (${formatMoney(upcomingAmount, cur)})` : ''}`,
  ].join('\n');
  return { kind: 'weekly', user_id: member.user_id, title: '🗓️ Resumen de la semana', body, url: './#/inicio', tag: 'nosotras-semanal' };
}

/** Todos los mensajes que corresponden a un hogar en este momento. weekday: 0 = domingo. */
export function buildDigests(ctx) {
  const out = [];
  for (const m of ctx.members) {
    if (m.push_daily !== false) { const d = dailyFor(m, ctx); if (d) out.push(d); }
    if (ctx.weekday === 0 && m.push_weekly !== false) out.push(weeklyFor(m, ctx));
  }
  return out;
}
