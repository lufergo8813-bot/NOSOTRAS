// Pruebas de los mensajes de avisos y del calendario .ics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigests, dailyFor } from '../supabase/functions/_shared/digest.js';
import { buildICS, rruleFor } from '../supabase/functions/_shared/ics.js';
import { localParts, monthlyEquivalent, occurrences } from '../supabase/functions/_shared/utils.js';

const today = '2026-11-29'; // domingo
const A = { user_id: 'a', display_name: 'Ana' };
const B = { user_id: 'b', display_name: 'Bea', push_weekly: false };
const household = { name: 'Casa', currency: 'COP' };
const tasks = [
  { id: 't1', title: 'Revisar extracto', status: 'pendiente', due_date: '2026-11-27', assignee_id: 'a' },
  { id: 't2', title: 'Cita médica', status: 'pendiente', due_date: today, assignee_id: 'b' },
  { id: 't3', title: 'Lavar cortinas', status: 'pendiente', due_date: '2026-12-15', assignee_id: null },
  { id: 't4', title: 'Filtro', status: 'hecha', completed_by: 'a', completed_at: '2026-11-28T10:00:00Z' },
];
const reminders = [
  { id: 'r1', title: 'Internet', amount: 129900, due_date: today, notice_days: 3, active: true, assignee_id: null, recurrence: 'monthly', category: 'servicio' },
  { id: 'r2', title: 'Predial', amount: 1450000, due_date: '2027-01-31', notice_days: 30, active: true, assignee_id: 'a', recurrence: 'yearly', category: 'impuesto', anchor_day: 31 },
  { id: 'r3', title: 'Seguro', amount: 1890000, due_date: '2027-04-27', notice_days: 30, active: true, assignee_id: 'b', recurrence: 'yearly', category: 'seguro' },
];
const payments = [{ amount: 380000, paid_on: '2026-11-25' }];

test('aviso diario personalizado por responsable', () => {
  const ctx = { household, tasks, reminders, members: [A, B], payments, today, weekday: 0 };
  const a = dailyFor(A, ctx);
  assert.match(a.title, /1 cosa vencida y 1 más/);
  assert.match(a.body, /Revisar extracto/);
  assert.match(a.body, /Internet .* vence hoy/);
  assert.doesNotMatch(a.body, /Cita médica/); // es de Bea
  assert.doesNotMatch(a.body, /Predial/);     // faltan más de 30 días
  const b = dailyFor(B, ctx);
  assert.match(b.title, /2 pendientes/);
  assert.equal(dailyFor({ user_id: 'z' }, { ...ctx, tasks: [], reminders: [] }), null);
});

test('resumen semanal solo domingos y respetando preferencias', () => {
  const ctx = { household, tasks, reminders, members: [A, B], payments, today, weekday: 0 };
  const all = buildDigests(ctx);
  const weekly = all.filter((d) => d.kind === 'weekly');
  assert.equal(weekly.length, 1); // Bea desactivó el semanal
  assert.match(weekly[0].body, /Ana 1 · Bea 0/);
  assert.match(weekly[0].body, /Pagado esta semana: \$\s?380\.000/);
  assert.equal(buildDigests({ ...ctx, weekday: 3 }).filter((d) => d.kind === 'weekly').length, 0);
  assert.ok(new TextEncoder().encode(JSON.stringify(weekly[0])).length < 3000); // cabe en un push
});

test('calendario .ics válido con repeticiones y alarmas', () => {
  const ics = buildICS({ household, reminders, tasks, now: new Date('2026-11-29T12:00:00Z') });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 3 + 3); // 3 pagos + 3 tareas abiertas
  assert.match(ics, /RRULE:FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1/);
  assert.match(ics, /TRIGGER:-PT711H/); // 30 días antes a las 9:00
  for (const l of ics.split('\r\n')) assert.ok(new TextEncoder().encode(l).length <= 75, l);
  assert.equal(rruleFor({ recurrence: 'biweekly', due_date: '2026-01-05' }), 'FREQ=WEEKLY;INTERVAL=2');
  assert.equal(rruleFor({ recurrence: 'none', due_date: '2026-01-05' }), null);
});

test('zona horaria, equivalente mensual y ocurrencias', () => {
  const p = localParts(new Date('2026-11-29T12:05:00Z'), 'America/Bogota');
  assert.deepEqual(p, { date: '2026-11-29', hour: 7, weekday: 0 });
  assert.equal(monthlyEquivalent({ amount: 1200, recurrence: 'yearly' }), 100);
  assert.equal(monthlyEquivalent({ amount: 300, recurrence: 'quarterly' }), 100);
  assert.equal(monthlyEquivalent({ amount: 500, recurrence: 'none' }), 0);
  assert.deepEqual(occurrences({ due_date: '2026-11-15', recurrence: 'biweekly' }, '2026-11-01', '2026-12-31'),
    ['2026-11-15', '2026-11-29', '2026-12-13', '2026-12-27']);
});
