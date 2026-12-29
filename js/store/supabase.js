// Modo sincronizado: Supabase (Postgres + Auth + Realtime).
// Ambas ven los mismos datos y los cambios llegan al instante a todos los dispositivos.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { BaseStore, TABLES, emptyData } from './base.js';

export class SupabaseAdapter extends BaseStore {
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    this.channel = null;
  }

  async init() {
    this.state.mode = 'supabase';
    this.sb.auth.onAuthStateChange((event, session) => {
      // No se llaman métodos de Supabase aquí dentro (recomendación oficial); solo se actualiza estado.
      if (event === 'SIGNED_OUT') this.reset();
      // Llegó desde el enlace de "¿Olvidaste tu contraseña?": la app pide la contraseña nueva.
      else if (event === 'PASSWORD_RECOVERY') this.set({ recovery: true });
      else if (event === 'TOKEN_REFRESHED' && session) this.state.session = session;
    });
    const { data } = await this.sb.auth.getSession();
    await this.loadSession(data.session);

    // Al volver a la app (celular desbloqueado, pestaña activa) se refrescan los datos
    // por si el canal en tiempo real se cortó mientras estaba en segundo plano.
    const resync = () => { if (this.state.me) this.refresh().catch(console.error); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resync(); });
    window.addEventListener('online', resync);
  }

  reset() {
    this.teardown();
    this.set({ ready: true, session: null, error: null, ...emptyData() });
  }

  teardown() {
    if (this.channel) { this.sb.removeChannel(this.channel); this.channel = null; }
  }

  async loadSession(session) {
    this.state.session = session;
    if (!session) { this.set({ ready: true }); return; }
    const { data: me, error } = await this.sb.from('members').select('*').eq('user_id', session.user.id).maybeSingle();
    if (error) { this.set({ ready: true, error: error.message }); return; }
    if (!me) { this.set({ ready: true, me: null, household: null }); return; }
    this.state.me = me;
    await this.refresh();
    this.subscribeRealtime();
    this.set({ ready: true });
  }

  check({ data, error }) {
    if (error) throw new Error(error.message);
    return data;
  }

  async refresh() {
    const hid = this.state.me.household_id;
    const q = (t) => this.sb.from(t).select('*').eq('household_id', hid);
    const [household, members, tasks, items, reminders, payments, shopping] = await Promise.all([
      this.sb.from('households').select('*').eq('id', hid).single(),
      q('members'), q('tasks'), q('task_items'), q('reminders'), q('payments'), q('shopping_items'),
    ]);
    const mem = this.check(members);
    this.set({
      household: this.check(household),
      members: mem,
      me: mem.find((m) => m.user_id === this.state.me.user_id) || this.state.me,
      tasks: this.check(tasks), items: this.check(items),
      reminders: this.check(reminders), payments: this.check(payments), shopping: this.check(shopping),
    });
  }

  subscribeRealtime() {
    this.teardown();
    const hid = this.state.me.household_id;
    const ch = this.sb.channel(`hogar-${hid}`);
    for (const [key, table] of Object.entries(TABLES)) {
      // INSERT/UPDATE filtrados por hogar. Los DELETE no admiten filtro en Supabase:
      // se reciben solo con el id y se ignoran si no son nuestros.
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: `household_id=eq.${hid}` }, (p) => this.applyChange(key, p));
      ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: `household_id=eq.${hid}` }, (p) => this.applyChange(key, p));
      ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, (p) => this.applyChange(key, p));
    }
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `household_id=eq.${hid}` }, () => this.refresh());
    ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'households', filter: `id=eq.${hid}` }, (p) => this.set({ household: p.new }));
    let firstSubscribe = true;
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (!firstSubscribe) this.refresh().catch(console.error); // reconexión: ponerse al día
        firstSubscribe = false;
      }
    });
    this.channel = ch;
  }

  applyChange(key, payload) {
    if (payload.eventType === 'DELETE') this.removeLocal(key, payload.old.id);
    else this.upsertLocal(key, payload.new);
    this.emit();
  }

  // ---------- CRUD ----------

  async insert(key, row) {
    const data = this.check(await this.sb.from(TABLES[key])
      .insert({ ...row, household_id: this.state.me.household_id }).select().single());
    this.upsertLocal(key, data); this.emit();
    return data;
  }

  async update(key, id, patch) {
    const data = this.check(await this.sb.from(TABLES[key]).update(patch).eq('id', id).select().single());
    this.upsertLocal(key, data); this.emit();
    return data;
  }

  async remove(key, id) {
    this.check(await this.sb.from(TABLES[key]).delete().eq('id', id));
    this.removeLocal(key, id); this.emit();
  }

  async updateHousehold(patch) {
    const data = this.check(await this.sb.from('households').update(patch).eq('id', this.state.household.id).select().single());
    this.set({ household: data });
  }

  async updateMe(patch) {
    const data = this.check(await this.sb.from('members').update(patch).eq('user_id', this.state.me.user_id).select().single());
    this.state.members = this.state.members.map((m) => (m.user_id === data.user_id ? data : m));
    this.set({ me: data });
  }

  // ---------- Avisos push y calendario ----------

  async savePushSubscription({ endpoint, p256dh, auth }) {
    this.check(await this.sb.rpc('save_push_subscription', {
      p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_user_agent: navigator.userAgent,
    }));
  }

  async deletePushSubscription(endpoint) {
    this.check(await this.sb.from('push_subscriptions').delete().eq('endpoint', endpoint));
  }

  async sendTestPush() {
    const { data, error } = await this.sb.functions.invoke('daily-digest', { body: { test: true } });
    if (error) throw new Error('No se pudo contactar la función de avisos. ¿Está desplegada? (ver README)');
    return data;
  }

  async rotateCalendarToken() {
    const token = this.check(await this.sb.rpc('rotate_calendar_token'));
    this.set({ household: { ...this.state.household, calendar_token: token } });
  }

  calendarUrl() {
    const t = this.state.household?.calendar_token;
    return t ? `${this.cfg.supabaseUrl.replace(/\/$/, '')}/functions/v1/calendar?token=${t}` : null;
  }

  // ---------- Autenticación y hogar ----------

  async signIn(email, password) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(traducirError(error.message));
    await this.loadSession(data.session);
  }

  async signUp(email, password) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) throw new Error(traducirError(error.message));
    // Supabase no avisa si el correo ya existe: responde sin identidades. Lo decimos claramente.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('Ya existe una cuenta con este correo (puede venir de otra app que usa la misma cuenta). Toca “Entrar” y usa esa contraseña, o “¿Olvidaste tu contraseña?” para crear una nueva.');
    }
    if (!data.session) return { needsConfirmation: true };
    await this.loadSession(data.session);
    return { needsConfirmation: false };
  }

  async updatePassword(password) {
    const { error } = await this.sb.auth.updateUser({ password });
    if (error) throw new Error(traducirError(error.message));
    this.set({ recovery: false });
  }

  async resetPassword(email) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) throw new Error(traducirError(error.message));
  }

  async signOut() { await this.sb.auth.signOut(); this.reset(); }

  async createHousehold({ name, displayName, color }) {
    this.check(await this.sb.rpc('create_household', { p_name: name, p_display_name: displayName, p_color: color }));
    await this.loadSession(this.state.session);
  }

  async joinHousehold({ code, displayName, color }) {
    this.check(await this.sb.rpc('join_household', { p_code: code, p_display_name: displayName, p_color: color }));
    await this.loadSession(this.state.session);
  }
}

function traducirError(msg) {
  const map = {
    'Invalid login credentials': 'Correo o contraseña incorrectos.',
    'User already registered': 'Ya existe una cuenta con ese correo.',
    'Email not confirmed': 'Debes confirmar tu correo antes de entrar (revisa tu bandeja de entrada).',
    'Password should be at least 6 characters': 'La contraseña debe tener al menos 6 caracteres.',
    'New password should be different from the old password.': 'La contraseña nueva debe ser distinta de la anterior.',
  };
  return map[msg] || msg;
}
