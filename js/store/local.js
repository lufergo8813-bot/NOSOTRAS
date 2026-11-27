// Modo demo: los datos viven solo en este navegador (localStorage).
// Sirve para probar la app sin configurar nada. NO sincroniza entre dispositivos.
import { BaseStore } from './base.js';
import { uid, todayISO, addDaysISO, addMonthsISO, parseISO } from '../utils.js';

const KEY = 'nosotras:demo:v1';

const DEFAULTS = {
  tasks: { description: '', priority: 'media', status: 'pendiente', assignee_id: null, due_date: null, category: null, completed_at: null, completed_by: null, recurrence: 'none', anchor_day: null, spawned_task_id: null },
  items: { kind: 'nota', done: false },
  reminders: { category: 'otro', amount: null, recurrence: 'monthly', notice_days: 3, assignee_id: null, notes: '', active: true, last_paid_on: null },
  payments: { amount: null, note: null },
  shopping: { done: false, done_by: null, done_at: null },
};

function seed() {
  const t = todayISO();
  const prefs = { push_daily: true, push_weekly: true };
  const me = { user_id: 'demo-a', display_name: 'Yo', color: '#7c6cf0', household_id: 'demo-hogar', ...prefs };
  const her = { user_id: 'demo-b', display_name: 'Mi pareja', color: '#e8798f', household_id: 'demo-hogar', ...prefs };
  const now = new Date().toISOString();
  const base = { household_id: 'demo-hogar', created_at: now, updated_at: now, created_by: me.user_id };
  const task = (o) => ({ ...base, ...DEFAULTS.tasks, id: uid(), ...o });
  const rem = (o) => ({ ...base, ...DEFAULTS.reminders, id: uid(), anchor_day: parseISO(o.due_date).getDate(), ...o });

  const t1 = task({ title: 'Revisar el extracto de la tarjeta', priority: 'alta', assignee_id: me.user_id, due_date: addDaysISO(t, -1), category: 'Finanzas' });
  const t2 = task({ title: 'Pedir cita médica de control', priority: 'media', assignee_id: her.user_id, due_date: t, category: 'Salud' });
  const t3 = task({ title: 'Organizar el clóset del estudio', priority: 'baja', assignee_id: null, due_date: addDaysISO(t, 5), category: 'Hogar', description: 'Separar ropa para donar y lo que va a reparación.' });
  const t4 = task({ title: 'Planear el viaje de fin de año', priority: 'media', assignee_id: null, due_date: addDaysISO(t, 20), category: 'Viajes' });
  const t6 = task({ title: 'Cambiar sábanas y toallas', priority: 'baja', assignee_id: null, due_date: addDaysISO(t, 3), category: 'Hogar', recurrence: 'weekly', anchor_day: null });
  const t5 = task({ title: 'Comprar filtro para la nevera', priority: 'baja', assignee_id: her.user_id, status: 'hecha', completed_at: now, completed_by: her.user_id, category: 'Compras' });

  const item = (task_id, kind, content, author, done = false) => ({ id: uid(), household_id: 'demo-hogar', task_id, kind, content, done, author_id: author, created_at: now });

  return {
    meId: me.user_id,
    household: { id: 'demo-hogar', name: 'Nuestro hogar', invite_code: 'DEMO1234', currency: 'COP', timezone: 'America/Bogota', notify_hour: 7, country: 'CO', calendar_token: null },
    members: [me, her],
    tasks: [t1, t2, t3, t4, t5, t6],
    items: [
      item(t3.id, 'paso', 'Sacar todo y clasificar', me.user_id, true),
      item(t3.id, 'paso', 'Llevar donaciones', her.user_id),
      item(t3.id, 'paso', 'Comprar organizadores', me.user_id),
      item(t3.id, 'nota', 'Los organizadores que vimos están en promoción hasta el domingo.', her.user_id),
      item(t4.id, 'nota', '¿Playa o montaña? Votemos esta semana 🙂', me.user_id),
    ],
    reminders: [
      rem({ title: 'Administración del edificio', category: 'vivienda', amount: 380000, due_date: addDaysISO(t, 2), recurrence: 'monthly', notice_days: 5, assignee_id: me.user_id }),
      rem({ title: 'Internet y TV', category: 'servicio', amount: 129900, due_date: addDaysISO(t, -2), recurrence: 'monthly', notice_days: 3, assignee_id: her.user_id }),
      rem({ title: 'Impuesto predial', category: 'impuesto', amount: 1450000, due_date: addMonthsISO(t, 2), recurrence: 'yearly', notice_days: 30, notes: 'Pagar antes de la fecha de descuento por pronto pago.' }),
      rem({ title: 'Mantenimiento del calentador', category: 'mantenimiento', amount: 150000, due_date: addDaysISO(t, 12), recurrence: 'semiannual', notice_days: 7 }),
      rem({ title: 'Seguro del carro', category: 'seguro', amount: 1890000, due_date: addMonthsISO(t, 5), recurrence: 'yearly', notice_days: 30, assignee_id: her.user_id }),
    ],
    payments: [],
    shopping: ['Leche', 'Pan integral', 'Detergente', 'Frutas para la semana'].map((name, i) => ({
      id: uid(), household_id: 'demo-hogar', name, done: i === 3, added_by: i % 2 ? her.user_id : me.user_id,
      done_by: i === 3 ? her.user_id : null, done_at: i === 3 ? now : null, created_at: now,
    })),
  };
}

export class LocalAdapter extends BaseStore {
  async init() {
    this.data = this.load() || seed();
    this.persist();
    this.hydrate();
    window.addEventListener('storage', (e) => {
      // Sincroniza entre pestañas del mismo navegador.
      if (e.key === KEY && e.newValue) { this.data = JSON.parse(e.newValue); this.hydrate(); }
    });
  }

  load() {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  }

  hydrate() {
    const d = this.data;
    this.set({
      ready: true, mode: 'local', session: { user: { id: d.meId } },
      household: d.household, members: d.members, me: d.members.find((m) => m.user_id === d.meId),
      tasks: d.tasks, items: d.items, reminders: d.reminders, payments: d.payments, shopping: d.shopping || [],
    });
  }

  persist() {
    const s = this.state;
    if (s.ready) Object.assign(this.data, { household: s.household, members: s.members, tasks: s.tasks, items: s.items, reminders: s.reminders, payments: s.payments, shopping: s.shopping });
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { console.warn('No se pudo guardar', e); }
  }

  commit() { this.persist(); this.emit(); }

  async insert(key, row) {
    const now = new Date().toISOString();
    const r = {
      ...DEFAULTS[key], id: uid(), household_id: this.state.household.id, created_at: now,
      ...(key === 'tasks' || key === 'reminders' ? { updated_at: now, created_by: this.state.me.user_id } : {}),
      ...(key === 'items' ? { author_id: this.state.me.user_id } : {}),
      ...(key === 'shopping' ? { added_by: this.state.me.user_id } : {}),
      ...row,
    };
    this.state[key].push(r);
    this.commit();
    return r;
  }

  async update(key, id, patch) {
    const row = this.state[key].find((r) => r.id === id);
    if (!row) throw new Error('Registro no encontrado');
    Object.assign(row, patch, key === 'tasks' || key === 'reminders' ? { updated_at: new Date().toISOString() } : {});
    this.commit();
    return row;
  }

  async remove(key, id) { this.removeLocal(key, id); this.commit(); }

  async updateHousehold(patch) { this.state.household = { ...this.state.household, ...patch }; this.commit(); }

  async updateMe(patch) {
    const m = this.state.members.find((x) => x.user_id === this.state.me.user_id);
    Object.assign(m, patch);
    this.state.me = m;
    this.commit();
  }

  /** Solo demo: ver la app como la otra persona. */
  switchUser(userId) { this.data.meId = userId; this.persist(); this.hydrate(); }

  resetDemo() { localStorage.removeItem(KEY); this.data = seed(); this.persist(); this.hydrate(); }

  async signOut() { /* no aplica en demo */ }
}
