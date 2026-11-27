// Pruebas de la lógica de fechas y recurrencias: `npm test` (Node 18+, sin dependencias).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonthsISO, nextDueDate, daysUntil, reminderStatus, taskBucket, addDaysISO } from '../supabase/functions/_shared/utils.js';

test('suma meses respetando fin de mes y día ancla', () => {
  assert.equal(addMonthsISO('2026-01-31', 1, 31), '2026-02-28');
  assert.equal(addMonthsISO('2026-02-28', 1, 31), '2026-03-31'); // sin deriva gracias al ancla
  assert.equal(addMonthsISO('2028-01-31', 1, 31), '2028-02-29'); // bisiesto
  assert.equal(addMonthsISO('2026-11-15', 2), '2027-01-15');     // cambio de año
  assert.equal(addMonthsISO('2026-12-10', 12), '2027-12-10');
});

test('próximo vencimiento por tipo de recurrencia', () => {
  assert.equal(nextDueDate('2026-11-27', 'weekly'), '2026-12-04');
  assert.equal(nextDueDate('2026-11-27', 'biweekly'), '2026-12-11');
  assert.equal(nextDueDate('2026-11-27', 'monthly', 27), '2026-12-27');
  assert.equal(nextDueDate('2026-11-27', 'quarterly', 27), '2027-02-27');
  assert.equal(nextDueDate('2026-08-31', 'semiannual', 31), '2027-02-28');
  assert.equal(nextDueDate('2026-03-15', 'yearly', 15), '2027-03-15');
  assert.equal(nextDueDate('2026-03-15', 'none'), null);
});

test('días restantes y cambio de horario', () => {
  assert.equal(daysUntil('2026-11-30', '2026-11-27'), 3);
  assert.equal(daysUntil('2026-11-25', '2026-11-27'), -2);
  assert.equal(daysUntil('2026-03-10', '2026-03-07'), 3); // cruza horario de verano en otros países
  assert.equal(addDaysISO('2026-12-31', 1), '2027-01-01');
});

test('estado de recordatorios', () => {
  const today = '2026-11-27';
  assert.equal(reminderStatus({ active: true, due_date: '2026-11-26', notice_days: 3 }, today), 'vencido');
  assert.equal(reminderStatus({ active: true, due_date: '2026-11-30', notice_days: 3 }, today), 'proximo');
  assert.equal(reminderStatus({ active: true, due_date: '2026-12-01', notice_days: 3 }, today), 'al_dia');
  assert.equal(reminderStatus({ active: true, due_date: '2026-11-27', notice_days: 0 }, today), 'proximo');
  assert.equal(reminderStatus({ active: false, due_date: '2026-11-01', notice_days: 3 }, today), 'inactivo');
});

test('agrupación de tareas', () => {
  const today = '2026-11-27';
  assert.equal(taskBucket({ status: 'pendiente', due_date: '2026-11-20' }, today), 'vencidas');
  assert.equal(taskBucket({ status: 'pendiente', due_date: today }, today), 'hoy');
  assert.equal(taskBucket({ status: 'en_curso', due_date: '2026-12-04' }, today), 'semana');
  assert.equal(taskBucket({ status: 'pendiente', due_date: '2026-12-05' }, today), 'despues');
  assert.equal(taskBucket({ status: 'pendiente', due_date: null }, today), 'sinfecha');
  assert.equal(taskBucket({ status: 'hecha', due_date: '2026-11-01' }, today), 'hechas');
});
