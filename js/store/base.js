// Lógica común a los dos modos de datos (local/demo y Supabase).
// Cada adaptador implementa: insert(key,row), update(key,id,patch), remove(key,id),
// updateHousehold(patch), updateMe(patch) y la autenticación.
import { nextDueDate, todayISO, parseISO } from '../utils.js';

export const TABLES = {
  tasks: 'tasks',
  items: 'task_items',
  reminders: 'reminders',
  payments: 'payments',
};

export function emptyData() {
  return { household: null, me: null, members: [], tasks: [], items: [], reminders: [], payments: [] };
}

export class BaseStore {
  constructor() {
    this.state = { ready: false, mode: '', session: null, error: null, ...emptyData() };
    this.listeners = new Set();
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  emit() { for (const fn of this.listeners) { try { fn(this.state); } catch (e) { console.error(e); } } }

  set(patch) { Object.assign(this.state, patch); this.emit(); }

  upsertLocal(key, row) {
    const arr = this.state[key];
    const i = arr.findIndex((r) => r.id === row.id);
    if (i >= 0) arr[i] = { ...arr[i], ...row };
    else arr.push(row);
  }

  removeLocal(key, id) {
    this.state[key] = this.state[key].filter((r) => r.id !== id);
    // Borrado en cascada en memoria (en Supabase lo hace la base de datos).
    if (key === 'tasks') this.state.items = this.state.items.filter((r) => r.task_id !== id);
    if (key === 'reminders') this.state.payments = this.state.payments.filter((r) => r.reminder_id !== id);
  }

  save(key, row) {
    const { id, ...rest } = row;
    if (id && this.state[key].some((r) => r.id === id)) return this.update(key, id, rest);
    return this.insert(key, rest);
  }

  // ---------- Operaciones de negocio ----------

  toggleTask(task) {
    const done = task.status !== 'hecha';
    return this.update('tasks', task.id, {
      status: done ? 'hecha' : 'pendiente',
      completed_at: done ? new Date().toISOString() : null,
      completed_by: done ? this.state.me.user_id : null,
    });
  }

  setTaskStatus(task, status) {
    const done = status === 'hecha';
    return this.update('tasks', task.id, {
      status,
      completed_at: done ? (task.completed_at || new Date().toISOString()) : null,
      completed_by: done ? (task.completed_by || this.state.me.user_id) : null,
    });
  }

  saveReminder(rem) {
    // El "día ancla" evita que un pago del 31 termine corriéndose al 28 para siempre.
    if (rem.due_date && !rem.anchor_day) rem = { ...rem, anchor_day: parseISO(rem.due_date).getDate() };
    return this.save('reminders', rem);
  }

  /** Registra el pago y mueve el recordatorio al siguiente vencimiento. Devuelve datos para deshacer. */
  async markPaid(rem, { amount, paid_on, note }) {
    const previous = { due_date: rem.due_date, active: rem.active, last_paid_on: rem.last_paid_on ?? null };
    const payment = await this.insert('payments', {
      reminder_id: rem.id,
      amount: amount === '' || amount === null || amount === undefined ? null : Number(amount),
      paid_on: paid_on || todayISO(),
      note: note || null,
      paid_by: this.state.me.user_id,
      due_date: rem.due_date,
    });
    const next = nextDueDate(rem.due_date, rem.recurrence, rem.anchor_day);
    const patch = next
      ? { due_date: next, last_paid_on: payment.paid_on }
      : { active: false, last_paid_on: payment.paid_on };
    await this.update('reminders', rem.id, patch);
    return { payment, previous, next };
  }

  async undoPaid(remId, paymentId, previous) {
    await this.remove('payments', paymentId);
    await this.update('reminders', remId, previous);
  }

  exportData() {
    const { household, members, tasks, items, reminders, payments } = this.state;
    return { exported_at: new Date().toISOString(), household, members, tasks, task_items: items, reminders, payments };
  }
}
