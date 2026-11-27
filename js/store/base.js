// Lógica común a los dos modos de datos (local/demo y Supabase).
// Cada adaptador implementa: insert(key,row), update(key,id,patch), remove(key,id),
// updateHousehold(patch), updateMe(patch) y la autenticación.
import { nextDueDate, todayISO, parseISO } from '../utils.js';

export const TABLES = {
  tasks: 'tasks',
  items: 'task_items',
  reminders: 'reminders',
  payments: 'payments',
  shopping: 'shopping_items',
};

export function emptyData() {
  return { household: null, me: null, members: [], tasks: [], items: [], reminders: [], payments: [], shopping: [] };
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
    return this.setTaskStatus(task, task.status === 'hecha' ? 'pendiente' : 'hecha');
  }

  /**
   * Cambia el estado de una tarea. Si es recurrente y se completa, crea la siguiente
   * (con los mismos pasos, sin marcar). Si se desmarca, elimina esa siguiente mientras nadie la haya tocado.
   * Devuelve { spawned } con la nueva tarea, si se creó.
   */
  async setTaskStatus(task, status) {
    const done = status === 'hecha';
    const wasDone = task.status === 'hecha';
    const patch = {
      status,
      completed_at: done ? (task.completed_at || new Date().toISOString()) : null,
      completed_by: done ? (task.completed_by || this.state.me.user_id) : null,
    };
    let spawned = null;
    if (done && !wasDone && task.recurrence && task.recurrence !== 'none' && task.due_date && !task.spawned_task_id) {
      const next = nextDueDate(task.due_date, task.recurrence, task.anchor_day);
      spawned = await this.insert('tasks', {
        title: task.title, description: task.description || '', priority: task.priority, assignee_id: task.assignee_id,
        category: task.category, recurrence: task.recurrence, anchor_day: task.anchor_day, due_date: next,
      });
      const steps = this.state.items.filter((i) => i.task_id === task.id && i.kind === 'paso')
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
      for (const st of steps) await this.insert('items', { task_id: spawned.id, kind: 'paso', content: st.content, done: false });
      patch.spawned_task_id = spawned.id;
    }
    if (!done && wasDone && task.spawned_task_id) {
      const sp = this.state.tasks.find((t) => t.id === task.spawned_task_id);
      const touched = sp && (sp.status !== 'pendiente' || this.state.items.some((i) => i.task_id === sp.id && (i.kind === 'nota' || i.done)));
      if (sp && !touched) await this.remove('tasks', sp.id);
      patch.spawned_task_id = null;
    }
    await this.update('tasks', task.id, patch);
    return { spawned };
  }

  // ---------- Lista de compras ----------

  async addShopping(text) {
    // "leche, pan, huevos" agrega tres artículos
    const names = String(text).split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 30);
    for (const name of names) await this.insert('shopping', { name: (name[0].toUpperCase() + name.slice(1)).slice(0, 120) });
    return names.length;
  }

  toggleShopping(item) {
    const done = !item.done;
    return this.update('shopping', item.id, {
      done, done_by: done ? this.state.me.user_id : null, done_at: done ? new Date().toISOString() : null,
    });
  }

  async clearBoughtShopping() {
    const done = this.state.shopping.filter((i) => i.done);
    for (const i of done) await this.remove('shopping', i.id);
    return done.length;
  }

  // ---------- Solo modo sincronizado (el modo demo responde con un aviso claro) ----------

  notInDemo() { throw new Error('Disponible cuando la app está conectada a Supabase (ver README).'); }
  savePushSubscription() { this.notInDemo(); }
  deletePushSubscription() { this.notInDemo(); }
  sendTestPush() { this.notInDemo(); }
  rotateCalendarToken() { this.notInDemo(); }
  calendarUrl() { return null; }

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
    const { household, members, tasks, items, reminders, payments, shopping } = this.state;
    return { exported_at: new Date().toISOString(), household, members, tasks, task_items: items, reminders, payments, shopping_items: shopping };
  }
}
