// Interfaz de "Nosotras". Sin frameworks: plantillas de texto + delegación de eventos.
import { createStore } from './store/index.js';
import * as U from './utils.js';
import { icon } from './icons.js';
import * as N from './notify.js';
import { TEMPLATES, COUNTRIES } from './templates.js';
import { buildICS } from '../supabase/functions/_shared/ics.js';

const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');
const esc = U.escapeHTML;

const VIEWS = {
  inicio: { label: 'Inicio', icon: 'home' },
  tareas: { label: 'Tareas', icon: 'tasks' },
  pagos: { label: 'Pagos', icon: 'wallet' },
  compras: { label: 'Compras', icon: 'cart' },
  ajustes: { label: 'Ajustes', icon: 'settings' },
};
const SWATCHES = ['#7c6cf0', '#e8798f', '#3aa6a0', '#f0a13a', '#4f8ef7', '#d65db1', '#5aa25a', '#9b6b4e'];
const CURRENCIES = ['COP', 'USD', 'EUR', 'MXN', 'ARS', 'CLP', 'PEN'];

const ui = {
  view: viewFromHash(),
  filters: { who: 'all', show: 'abiertas', priority: 'all', q: '' },
  payTab: 'activos',
  sheet: null,
  authMode: 'login',
  authMsg: null,
  installEvt: null,
  toastTimer: null,
  prefill: null,      // plantilla elegida para el formulario de recordatorio
  tplCountry: null,
  push: 'unknown',    // estado de avisos push en este dispositivo: on | off | unknown
};

function viewFromHash() {
  const v = location.hash.replace('#/', '');
  return VIEWS[v] ? v : 'inicio';
}

let store; // se crea en boot() al final del archivo
const S = () => store.state;

// ---------------------------------------------------------------- helpers
const member = (id) => S().members.find((m) => m.user_id === id);
const assigneeName = (id) => (id ? member(id)?.display_name || 'Sin asignar' : 'Ambas');
const money = (n) => U.formatMoney(n, S().household?.currency || 'COP');
/** Valor corto para etiquetas de gráficos: $1,4 M · $380 mil. */
function moneyShort(n) {
  const v = Number(n || 0);
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1).replace('.', ',').replace(',0', '')} M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)} mil`;
  return `$${Math.round(v)}`;
}
const download = (content, type, filename) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([content], { type })), download: filename });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function logo(size = 32) {
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--accent)"/><g transform="translate(4.96 4.96) scale(.92)"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" fill="#fff"/></g><path d="M12.2 15.6l2.6 2.6 5-5.1" fill="none" stroke="var(--accent)" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function avatar(id, size = 'sm') {
  if (!id) {
    return `<span class="av-pair" title="Ambas">${S().members.slice(0, 2)
      .map((m) => `<span class="av av-${size}" style="--c:${esc(m.color)}">${esc(U.initials(m.display_name))}</span>`).join('')}</span>`;
  }
  const m = member(id);
  if (!m) return `<span class="av av-${size}" style="--c:#999">?</span>`;
  return `<span class="av av-${size}" style="--c:${esc(m.color)}" title="${esc(m.display_name)}">${esc(U.initials(m.display_name))}</span>`;
}

function dueTone(iso, done) {
  if (!iso || done) return '';
  const d = U.daysUntil(iso);
  if (d < 0) return 'danger';
  if (d === 0) return 'warn';
  if (d <= 2) return 'soon';
  return '';
}

function remDueText(r) {
  const d = U.daysUntil(r.due_date);
  if (d < -1) return `Venció hace ${-d} días`;
  if (d === -1) return 'Venció ayer';
  if (d === 0) return 'Vence hoy';
  if (d === 1) return 'Vence mañana';
  if (d <= 30) return `En ${d} días`;
  return U.formatDate(r.due_date);
}

/** Re-render sin perder foco ni lo que se estaba escribiendo (útil cuando llegan cambios en tiempo real). */
function preserve(root, fn) {
  const a = document.activeElement;
  const key = a && root.contains(a) ? a.dataset.keep : null;
  const sel = key && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  const kept = {};
  root.querySelectorAll('[data-keep]').forEach((el) => { kept[el.dataset.keep] = el.value; });
  const scroll = root === $sheet ? $sheet.querySelector('.sheet-body')?.scrollTop : null;
  fn();
  for (const [k, v] of Object.entries(kept)) {
    const el = root.querySelector(`[data-keep="${CSS.escape(k)}"]`);
    if (el) el.value = v;
  }
  if (scroll) { const b = $sheet.querySelector('.sheet-body'); if (b) b.scrollTop = scroll; }
  if (key) {
    const el = root.querySelector(`[data-keep="${CSS.escape(key)}"]`);
    if (el) { el.focus({ preventScroll: true }); if (sel) try { el.setSelectionRange(...sel); } catch { /* ok */ } }
  }
}

// ---------------------------------------------------------------- render
function render() {
  const s = S();
  if (!s.ready) { $app.innerHTML = `<div class="splash">${logo(56)}<p>Cargando…</p></div>`; return; }
  if (s.mode === 'supabase' && s.recovery && s.session) { renderNewPassword(); return; }
  if (s.mode === 'supabase' && !s.session) { renderAuth(); return; }
  if (!s.me || !s.household) { renderOnboarding(); return; }
  preserve($app, () => { $app.innerHTML = shell(); });
  if ($sheet.open && ui.sheet?.live) {
    const html = sheetContent();
    if (html === null) $sheet.close();
    else preserve($sheet, () => { $sheet.innerHTML = html; });
  }
}

function navLinks() {
  const s = S();
  const overdueTasks = s.tasks.filter((t) => t.status !== 'hecha' && t.due_date && U.daysUntil(t.due_date) < 0).length;
  const payAlerts = s.reminders.filter((r) => ['vencido', 'proximo'].includes(U.reminderStatus(r))).length;
  const badge = { tareas: overdueTasks, pagos: payAlerts };
  return Object.entries(VIEWS).map(([k, v]) => `
    <a href="#/${k}" class="nav-link ${ui.view === k ? 'active' : ''}" ${ui.view === k ? 'aria-current="page"' : ''}>
      <span class="nav-ic">${icon(v.icon, 22)}${badge[k] ? `<span class="badge">${badge[k]}</span>` : ''}</span>
      <span>${v.label}</span>
    </a>`).join('');
}

function shell() {
  const s = S();
  const fab = { tareas: 'new-task', pagos: 'new-reminder', inicio: 'new-choice' }[ui.view];
  return `
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">${logo(36)}<div><strong>Nosotras</strong><small>${esc(s.household.name)}</small></div></div>
      <nav class="side-nav">${navLinks()}</nav>
      <div class="side-actions">
        <button class="btn btn-primary w-full" data-action="new-task">${icon('plus', 18)} Nueva tarea</button>
        <button class="btn btn-soft w-full" data-action="new-reminder">${icon('bell', 18)} Nuevo recordatorio</button>
      </div>
      <div class="side-me">${s.members.map((m) => avatar(m.user_id)).join('')}<span>${s.members.map((m) => esc(m.display_name)).join(' & ')}</span></div>
    </aside>
    <div class="main">
      ${s.mode === 'local' ? `<div class="demo-banner">${icon('alert', 15)}<span>Modo demo · datos solo en este dispositivo · <a href="#/ajustes">Sincronizar</a></span></div>` : ''}
      ${s.error ? `<div class="demo-banner error">${icon('alert', 16)} ${esc(s.error)}</div>` : ''}
      <header class="topbar">
        <div class="brand-m">${logo(30)}<div><strong>${VIEWS[ui.view].label}</strong><small>${esc(s.household.name)}</small></div></div>
        <div class="pair">${s.members.map((m) => avatar(m.user_id, 'md')).join('')}</div>
      </header>
      <main class="content" id="content">${VIEW_RENDER[ui.view]()}</main>
    </div>
    <nav class="tabbar" aria-label="Secciones">${navLinks()}</nav>
    ${fab ? `<button class="fab" data-action="${fab}" aria-label="Crear">${icon('plus', 26)}</button>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- Inicio
function viewInicio() {
  const s = S();
  const today = U.todayISO();
  const month = today.slice(0, 7);
  const open = s.tasks.filter((t) => t.status !== 'hecha');
  const active = s.reminders.filter((r) => r.active);
  const dd = (x) => U.daysUntil(x.due_date);

  const overdue = [...open.filter((t) => t.due_date && dd(t) < 0), ...active.filter((r) => dd(r) < 0)];
  const forToday = [...open.filter((t) => t.due_date === today), ...active.filter((r) => r.due_date === today)];
  const week = [...open.filter((t) => t.due_date && dd(t) > 0 && dd(t) <= 7), ...active.filter((r) => dd(r) > 0 && dd(r) <= 7)];
  const toPay = active.filter((r) => r.due_date.slice(0, 7) <= month).reduce((a, r) => a + Number(r.amount || 0), 0);
  const paid = s.payments.filter((p) => (p.paid_on || '').slice(0, 7) === month).reduce((a, p) => a + Number(p.amount || 0), 0);

  const attention = [
    ...open.filter((t) => t.due_date && dd(t) <= 7).map((t) => ({ kind: 'task', date: t.due_date, x: t })),
    ...active.filter((r) => dd(r) <= Math.max(7, Number(r.notice_days || 0))).map((r) => ({ kind: 'rem', date: r.due_date, x: r })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const weekAgo = U.addDaysISO(today, -7);
  const nextWeek = U.addDaysISO(today, 7);
  const paidWeek = s.payments.filter((p) => p.paid_on > weekAgo && p.paid_on <= today).reduce((a, p) => a + Number(p.amount || 0), 0);
  let dueWeekAmt = 0;
  let dueWeekN = 0;
  for (const r of active) {
    const n = r.due_date < today ? 1 : U.occurrences(r, today, nextWeek).length;
    dueWeekN += n; dueWeekAmt += n * Number(r.amount || 0);
  }
  const hello = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  return `
  <section class="hello">
    <h1>Hola, ${esc(s.me.display_name)} ${'👋'}</h1>
    <p class="muted cap">${esc(hello)}</p>
  </section>

  <section class="stats">
    ${stat('Vencidas', overdue.length, 'danger', 'alert')}
    ${stat('Para hoy', forToday.length, 'warn', 'clock')}
    ${stat('Próximos 7 días', week.length, '', 'calendar')}
    <a class="stat" href="#/pagos"><span class="stat-ic">${icon('wallet', 18)}</span><span class="stat-label">Por pagar este mes</span><strong class="stat-num money">${money(toPay)}</strong><span class="stat-sub">Pagado: ${money(paid)}</span></a>
  </section>

  <section class="card">
    <div class="card-head"><h2>Requiere atención</h2><span class="muted small">próximos 7 días</span></div>
    ${attention.length ? `<div class="rows">${attention.map(attentionRow).join('')}</div>`
      : `<div class="empty">${icon('heart', 28)}<p><strong>Todo bajo control.</strong><br>No hay nada pendiente para los próximos 7 días.</p></div>`}
  </section>

  <section class="card">
    <div class="card-head"><h2>Esta semana</h2><span class="muted small">últimos y próximos 7 días</span></div>
    <div class="week">
      <div class="week-kpi"><span class="muted small">Pagado en 7 días</span><strong class="money">${money(paidWeek)}</strong></div>
      <div class="week-kpi"><span class="muted small">Por pagar en 7 días</span><strong class="money">${money(dueWeekAmt)}</strong><span class="muted small">${dueWeekN} ${dueWeekN === 1 ? 'pago' : 'pagos'}</span></div>
      <a class="week-kpi" href="#/compras"><span class="muted small">Lista de compras</span><strong>${s.shopping.filter((i) => !i.done).length}</strong><span class="muted small">por comprar</span></a>
    </div>
    <div class="people">
      ${s.members.map((m) => {
        const mine = open.filter((t) => t.assignee_id === m.user_id).length;
        const doneW = s.tasks.filter((t) => t.status === 'hecha' && t.completed_by === m.user_id && (t.completed_at || '').slice(0, 10) >= weekAgo).length;
        return `<div class="person">${avatar(m.user_id, 'lg')}<div><strong>${esc(m.display_name)}</strong><span class="muted small">${mine} abiertas · ${doneW} hechas</span></div></div>`;
      }).join('')}
      <div class="person">${avatar(null, 'md')}<div><strong>Compartidas</strong><span class="muted small">${open.filter((t) => !t.assignee_id).length} abiertas</span></div></div>
    </div>
  </section>`;
}

function stat(label, n, tone, ic) {
  return `<a class="stat ${n ? tone : ''}" href="#/tareas"><span class="stat-ic">${icon(ic, 18)}</span><span class="stat-label">${label}</span><strong class="stat-num">${n}</strong></a>`;
}

function attentionRow({ kind, x }) {
  if (kind === 'task') {
    return `<button class="row" data-action="open-task" data-id="${x.id}">
      <span class="row-ic prio-bg-${x.priority}">${icon('tasks', 18)}</span>
      <span class="row-main"><span class="row-title">${esc(x.title)}</span><span class="row-meta">Tarea · ${esc(assigneeName(x.assignee_id))} · prioridad ${U.PRIORITIES[x.priority]?.label.toLowerCase()}</span></span>
      <span class="due ${dueTone(x.due_date)}">${esc(U.relativeDue(x.due_date))}</span>
    </button>`;
  }
  const cat = U.REMINDER_CATEGORIES[x.category] || U.REMINDER_CATEGORIES.otro;
  return `<button class="row" data-action="open-reminder" data-id="${x.id}">
    <span class="row-ic emoji">${cat.emoji}</span>
    <span class="row-main"><span class="row-title">${esc(x.title)}</span><span class="row-meta">${x.amount ? money(x.amount) + ' · ' : ''}${esc(assigneeName(x.assignee_id))}</span></span>
    <span class="due ${dueTone(x.due_date)}">${esc(remDueText(x))}</span>
  </button>`;
}

// ---------------------------------------------------------------- Tareas
function viewTareas() {
  const s = S();
  const f = ui.filters;
  const q = f.q.trim().toLowerCase();
  let list = s.tasks.filter((t) => {
    if (f.who === 'ambas' && t.assignee_id) return false;
    if (f.who !== 'all' && f.who !== 'ambas' && t.assignee_id !== f.who) return false;
    if (f.priority !== 'all' && t.priority !== f.priority) return false;
    if (f.show === 'abiertas' && t.status === 'hecha') return false;
    if (f.show === 'hechas' && t.status !== 'hecha') return false;
    if (q && !(`${t.title} ${t.description || ''} ${t.category || ''}`.toLowerCase().includes(q))) return false;
    return true;
  });

  const groups = { vencidas: [], hoy: [], semana: [], despues: [], sinfecha: [], hechas: [] };
  for (const t of list) groups[U.taskBucket(t)].push(t);
  Object.values(groups).forEach((g) => g.sort(U.sortTasks));
  groups.hechas.sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''));
  const titles = { vencidas: 'Vencidas', hoy: 'Hoy', semana: 'Próximos 7 días', despues: 'Más adelante', sinfecha: 'Sin fecha', hechas: 'Hechas' };

  const whoChips = [['all', 'Todas'], ...s.members.map((m) => [m.user_id, m.display_name]), ['ambas', 'Compartidas']];

  return `
  <div class="page-head"><h1>Tareas</h1><button class="btn btn-primary desk" data-action="new-task">${icon('plus', 18)} Nueva tarea</button></div>
  <div class="toolbar">
    <label class="search">${icon('search', 18)}<input type="search" placeholder="Buscar tarea…" value="${esc(f.q)}" data-input="q" data-keep="q" aria-label="Buscar"></label>
    <div class="chips" role="group" aria-label="Responsable">
      ${whoChips.map(([v, l]) => `<button class="chip ${f.who === v ? 'on' : ''}" data-action="filter" data-key="who" data-value="${esc(v)}">${esc(l)}</button>`).join('')}
    </div>
    <div class="toolbar-row">
      <div class="seg" role="group" aria-label="Estado">
        ${[['abiertas', 'Abiertas'], ['hechas', 'Hechas'], ['todas', 'Todas']].map(([v, l]) => `<button class="${f.show === v ? 'on' : ''}" data-action="filter" data-key="show" data-value="${v}">${l}</button>`).join('')}
      </div>
      <select class="select-sm" data-change="filter-priority" aria-label="Prioridad">
        <option value="all">Toda prioridad</option>
        ${Object.entries(U.PRIORITIES).map(([k, p]) => `<option value="${k}" ${f.priority === k ? 'selected' : ''}>Prioridad ${p.label.toLowerCase()}</option>`).join('')}
      </select>
    </div>
  </div>
  ${list.length ? Object.entries(groups).filter(([, g]) => g.length).map(([k, g]) => `
    <section class="group">
      <h3 class="group-title ${k === 'vencidas' ? 'danger' : ''}">${titles[k]} <span>${g.length}</span></h3>
      <div class="task-list">${g.map(taskCard).join('')}</div>
    </section>`).join('')
    : `<div class="empty card">${icon('check', 28)}<p>${q || f.who !== 'all' || f.priority !== 'all' ? 'No hay tareas con estos filtros.' : f.show === 'hechas' ? 'Aún no hay tareas completadas.' : '<strong>¡Nada pendiente!</strong><br>Crea una tarea con el botón +'}</p></div>`}`;
}

function taskCard(t) {
  const s = S();
  const done = t.status === 'hecha';
  const its = s.items.filter((i) => i.task_id === t.id);
  const steps = its.filter((i) => i.kind === 'paso');
  const notes = its.filter((i) => i.kind === 'nota').length;
  return `
  <div class="task-card prio-${t.priority} ${done ? 'is-done' : ''}">
    <button class="check ${done ? 'on' : ''}" data-action="toggle-task" data-id="${t.id}" aria-label="${done ? 'Marcar pendiente' : 'Marcar como hecha'}">${icon('check', 16)}</button>
    <button class="task-body" data-action="open-task" data-id="${t.id}">
      <span class="task-title">${esc(t.title)}</span>
      <span class="task-meta">
        <span class="tag prio-${t.priority}">${U.PRIORITIES[t.priority]?.label}</span>
        ${t.status === 'en_curso' ? '<span class="tag tag-info">En curso</span>' : ''}
        ${t.category ? `<span class="tag">${esc(t.category)}</span>` : ''}
        ${t.recurrence && t.recurrence !== 'none' ? `<span class="meta-i" title="Se repite">${icon('repeat', 13)} ${U.RECURRENCES[t.recurrence]?.label}</span>` : ''}
        ${steps.length ? `<span class="meta-i">${icon('steps', 14)} ${steps.filter((x) => x.done).length}/${steps.length}</span>` : ''}
        ${notes ? `<span class="meta-i">${icon('message', 14)} ${notes}</span>` : ''}
      </span>
    </button>
    <div class="task-side">
      <span class="due ${dueTone(t.due_date, done)}">${done ? 'Hecha' : esc(U.relativeDue(t.due_date))}</span>
      ${avatar(t.assignee_id)}
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Pagos
function viewPagos() {
  const s = S();
  const month = U.todayISO().slice(0, 7);
  const active = s.reminders.filter((r) => r.active);
  const toPay = active.filter((r) => r.due_date.slice(0, 7) <= month).reduce((a, r) => a + Number(r.amount || 0), 0);
  const paid = s.payments.filter((p) => (p.paid_on || '').slice(0, 7) === month).reduce((a, p) => a + Number(p.amount || 0), 0);
  const tabs = [['activos', 'Activos'], ['resumen', 'Resumen'], ['historial', 'Historial'], ['archivados', 'Archivados']];

  let body = '';
  if (ui.payTab === 'activos') {
    const groups = { vencido: [], proximo: [], al_dia: [] };
    for (const r of active) groups[U.reminderStatus(r)].push(r);
    Object.values(groups).forEach((g) => g.sort((a, b) => a.due_date.localeCompare(b.due_date)));
    const titles = { vencido: 'Vencidos', proximo: 'Próximos a vencer', al_dia: 'Al día' };
    body = active.length ? Object.entries(groups).filter(([, g]) => g.length).map(([k, g]) => `
      <section class="group">
        <h3 class="group-title ${k === 'vencido' ? 'danger' : ''}">${titles[k]} <span>${g.length}</span></h3>
        <div class="rem-list">${g.map(remCard).join('')}</div>
      </section>`).join('')
      : `<div class="empty card">${icon('bell', 28)}<p><strong>Sin recordatorios aún.</strong><br>Agrega impuestos, servicios, seguros o mantenimientos para no olvidar nada.</p><button class="btn btn-soft" data-action="open-templates">${icon('template', 18)} Empezar con plantillas</button></div>`;
  } else if (ui.payTab === 'resumen') {
    body = payResumen();
  } else if (ui.payTab === 'historial') {
    const pays = [...s.payments].sort((a, b) => (b.paid_on || '').localeCompare(a.paid_on || '') || (b.created_at || '').localeCompare(a.created_at || ''));
    body = pays.length ? `<div class="card"><div class="rows">${pays.map((p) => {
      const r = s.reminders.find((x) => x.id === p.reminder_id);
      return `<div class="row static">
        <span class="row-ic emoji">${(U.REMINDER_CATEGORIES[r?.category] || U.REMINDER_CATEGORIES.otro).emoji}</span>
        <span class="row-main"><span class="row-title">${esc(r?.title || 'Recordatorio eliminado')}</span><span class="row-meta">${U.formatDate(p.paid_on, true)} · ${esc(member(p.paid_by)?.display_name || '')}${p.note ? ' · ' + esc(p.note) : ''}</span></span>
        <strong class="money">${p.amount != null ? money(p.amount) : '—'}</strong>
      </div>`;
    }).join('')}</div></div>` : `<div class="empty card">${icon('wallet', 28)}<p>Aquí verán cada pago registrado.</p></div>`;
  } else {
    const arch = s.reminders.filter((r) => !r.active);
    body = arch.length ? `<div class="rem-list">${arch.map(remCard).join('')}</div>` : `<div class="empty card"><p>Los recordatorios de una sola vez quedan aquí cuando se pagan.</p></div>`;
  }

  return `
  <div class="page-head"><h1>Pagos</h1><div class="btn-row">
    <button class="btn btn-soft btn-sm" data-action="open-templates">${icon('template', 16)} Plantillas</button>
    <button class="btn btn-primary desk" data-action="new-reminder">${icon('plus', 18)} Nuevo recordatorio</button></div></div>
  <div class="month-summary card">
    <div><span class="muted small">Por pagar este mes</span><strong class="money big">${money(toPay)}</strong></div>
    <div><span class="muted small">Pagado este mes</span><strong class="money big ok">${money(paid)}</strong></div>
  </div>
  <div class="seg wide" role="group">${tabs.map(([v, l]) => `<button class="${ui.payTab === v ? 'on' : ''}" data-action="pay-tab" data-value="${v}">${l}</button>`).join('')}</div>
  ${body}`;
}

// Resumen de gastos fijos: equivalente mensual, categorías, proyección y pagado por mes.
function payResumen() {
  const s = S();
  const today = U.todayISO();
  const active = s.reminders.filter((r) => r.active);
  const monthly = active.reduce((a, r) => a + U.monthlyEquivalent(r), 0);

  const byCat = {};
  for (const r of active) byCat[r.category] = (byCat[r.category] || 0) + U.monthlyEquivalent(r);
  const cats = Object.entries(byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
    const c = U.REMINDER_CATEGORIES[k] || U.REMINDER_CATEGORIES.otro;
    return { label: `${c.emoji} ${c.label}`, value: v, pct: monthly ? Math.round((v / monthly) * 100) : 0 };
  });

  const monthName = new Intl.DateTimeFormat('es', { month: 'short' });
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const projection = [0, 1, 2].map((i) => {
    const first = U.addMonthsISO(firstOfMonth, i, 1);
    const last = U.addDaysISO(U.addMonthsISO(first, 1, 1), -1);
    const items = [];
    for (const r of active) {
      let n = U.occurrences(r, first, last).length;
      if (i === 0 && r.due_date < first) n += 1; // vencido sin pagar
      if (n && r.amount) items.push({ title: r.title, amount: n * Number(r.amount) });
    }
    items.sort((a, b) => b.amount - a.amount);
    const label = monthName.format(U.parseISO(first)).replace('.', '');
    return { label, value: items.reduce((a, x) => a + x.amount, 0), sub: items.slice(0, 2).map((x) => x.title).join(', '), current: i === 0 };
  });

  const paidByMonth = [-5, -4, -3, -2, -1, 0].map((i) => {
    const first = U.addMonthsISO(firstOfMonth, i, 1);
    const ym = first.slice(0, 7);
    return {
      label: monthName.format(U.parseISO(first)).replace('.', ''),
      value: s.payments.filter((p) => (p.paid_on || '').startsWith(ym)).reduce((a, p) => a + Number(p.amount || 0), 0),
      current: i === 0,
    };
  });
  const anyPaid = paidByMonth.some((m) => m.value > 0);

  return `
  <section class="card resumen-hero">
    <div><span class="muted small">Gasto fijo mensual estimado</span><strong class="money big">${money(monthly)}</strong><span class="muted small">≈ ${money(monthly * 12)} al año</span></div>
    <p class="muted small">Promedia cada pago recurrente a su valor por mes (un pago anual de $1.200.000 cuenta como $100.000/mes). No incluye pagos de una sola vez.</p>
  </section>
  <section class="card">
    <div class="card-head"><h2>Próximos 3 meses</h2><span class="muted small">lo que vence cada mes</span></div>
    ${vbars(projection, true)}
    <ul class="proj-notes">${projection.filter((m) => m.sub).map((m) => `<li><strong>${esc(m.label)}:</strong> ${esc(m.sub)}${m.sub.includes(',') ? '…' : ''}</li>`).join('')}</ul>
  </section>
  <section class="card">
    <div class="card-head"><h2>Por categoría</h2><span class="muted small">equivalente mensual</span></div>
    ${cats.length ? hbars(cats) : '<p class="muted small">Agrega valores a los recordatorios para ver la distribución.</p>'}
  </section>
  <section class="card">
    <div class="card-head"><h2>Pagado por mes</h2><span class="muted small">últimos 6 meses</span></div>
    ${anyPaid ? vbars(paidByMonth, false) : '<p class="muted small">Aquí verán cuánto pagaron cada mes a medida que registren pagos.</p>'}
  </section>`;
}

/** Barras verticales (una serie). labelAll: valor sobre cada barra; si no, solo el mes actual. */
function vbars(cols, labelAll) {
  const max = Math.max(...cols.map((c) => c.value), 1);
  return `<div class="vbars" role="img" aria-label="${esc(cols.map((c) => `${c.label}: ${money(c.value)}`).join('; '))}">
    ${cols.map((c) => `<div class="vbar ${c.current ? 'current' : ''}" title="${esc(`${c.label}: ${money(c.value)}`)}">
      <span class="vbar-val">${labelAll || c.current ? moneyShort(c.value) : ''}</span>
      <span class="vbar-fill" style="height:${c.value ? Math.max(3, (c.value / max) * 100) : 0}%"></span>
      <span class="vbar-label">${esc(c.label)}</span>
    </div>`).join('')}
  </div>`;
}

/** Barras horizontales con etiqueta, valor y porcentaje. */
function hbars(rows) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return `<div class="hbars">${rows.map((r) => `
    <div class="hbar" title="${esc(`${r.label}: ${money(r.value)} al mes (${r.pct}%)`)}">
      <span class="hbar-label">${esc(r.label)}</span>
      <span class="hbar-track"><span class="hbar-fill" style="width:${Math.max(2, (r.value / max) * 100)}%"></span></span>
      <span class="hbar-val">${moneyShort(r.value)} <span class="muted">${r.pct}%</span></span>
    </div>`).join('')}</div>`;
}

function remCard(r) {
  const cat = U.REMINDER_CATEGORIES[r.category] || U.REMINDER_CATEGORIES.otro;
  const st = U.reminderStatus(r);
  return `
  <div class="rem-card st-${st}">
    <button class="rem-body" data-action="open-reminder" data-id="${r.id}">
      <span class="rem-emoji">${cat.emoji}</span>
      <span class="rem-main">
        <span class="rem-title">${esc(r.title)}</span>
        <span class="rem-meta">${icon('repeat', 13)} ${U.RECURRENCES[r.recurrence]?.label || ''} · ${esc(assigneeName(r.assignee_id))}</span>
      </span>
      <span class="rem-right">
        ${r.amount ? `<span class="money">${money(r.amount)}</span>` : ''}
        <span class="due ${r.active ? dueTone(r.due_date) : ''}">${r.active ? esc(remDueText(r)) : 'Pagado ' + U.formatDate(r.last_paid_on)}</span>
      </span>
    </button>
    ${r.active ? `<button class="btn btn-sm btn-pay" data-action="pay" data-id="${r.id}">${icon('check', 16)} Pagado</button>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- Compras
function viewCompras() {
  const s = S();
  const pending = s.shopping.filter((i) => !i.done).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  const done = s.shopping.filter((i) => i.done).sort((a, b) => (b.done_at || '').localeCompare(a.done_at || ''));
  return `
  <div class="page-head"><h1>Compras</h1>${pending.length ? `<span class="muted small">${pending.length} por comprar</span>` : ''}</div>
  <form data-form="shop" class="shop-add">
    <input name="name" data-keep="shop" placeholder="Agregar… (ej. leche, pan, huevos)" maxlength="300" autocomplete="off" required aria-label="Nuevo artículo">
    <button class="btn btn-primary" aria-label="Agregar">${icon('plus', 20)}</button>
  </form>
  ${pending.length ? `<div class="card shop-list">${pending.map(shopRow).join('')}</div>`
    : `<div class="empty card">${icon('cart', 28)}<p><strong>La lista está vacía.</strong><br>Lo que agregue una le aparece a la otra al instante.</p></div>`}
  ${done.length ? `
  <section class="group">
    <div class="group-head"><h3 class="group-title">En el carrito <span>${done.length}</span></h3><button class="btn btn-ghost btn-sm" data-action="clear-shop">Quitar comprados</button></div>
    <div class="card shop-list">${done.map(shopRow).join('')}</div>
  </section>` : ''}`;
}

function shopRow(i) {
  return `<div class="shop-row ${i.done ? 'done' : ''}">
    <button class="check ${i.done ? 'on' : ''}" data-action="toggle-shop" data-id="${i.id}" aria-label="${i.done ? 'Devolver a la lista' : 'Marcar como comprado'}">${icon('check', 14)}</button>
    <button class="shop-name" data-action="toggle-shop" data-id="${i.id}">${esc(i.name)}</button>
    ${avatar(i.done ? i.done_by : i.added_by, 'xs')}
    <button class="icon-btn xs" data-action="delete-shop" data-id="${i.id}" aria-label="Eliminar">${icon('x', 14)}</button>
  </div>`;
}

// ---------------------------------------------------------------- Ajustes
function viewAjustes() {
  const s = S();
  const theme = localStorage.getItem('nosotras:tema') || 'system';
  const perm = N.notificationsSupported() ? Notification.permission : 'unsupported';
  const permText = { granted: 'Activados en este dispositivo ✅', denied: 'Bloqueados: actívalos desde la configuración del navegador.', default: 'Aún no activados.', unsupported: 'Este navegador no admite avisos. En iPhone, instala la app en la pantalla de inicio primero.' }[perm];

  return `
  <div class="page-head"><h1>Ajustes</h1></div>
  <div class="settings">
    <section class="card">
      <h2>Tu perfil</h2>
      <form data-form="profile" class="stack">
        <label class="field"><span>Nombre</span><input name="display_name" value="${esc(s.me.display_name)}" required maxlength="40"></label>
        <div class="field"><span>Tu color</span>${swatches(s.me.color)}</div>
        <div><button class="btn btn-primary">Guardar perfil</button></div>
      </form>
    </section>

    <section class="card">
      <h2>Nuestro hogar</h2>
      <form data-form="household" class="stack">
        <div class="grid2">
          <label class="field"><span>Nombre</span><input name="name" value="${esc(s.household.name)}" required maxlength="60"></label>
          <label class="field"><span>Moneda</span><select name="currency">${CURRENCIES.map((c) => `<option ${s.household.currency === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        </div>
        <label class="field"><span>País (para las plantillas de obligaciones)</span><select name="country">${Object.entries(COUNTRIES).map(([k, l]) => `<option value="${k}" ${(s.household.country || 'CO') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div><button class="btn btn-primary">Guardar</button></div>
      </form>
      <div class="members">
        ${s.members.map((m) => `<div class="person">${avatar(m.user_id, 'md')}<div><strong>${esc(m.display_name)}</strong>${m.user_id === s.me.user_id ? '<span class="muted small">Tú</span>' : ''}</div></div>`).join('')}
      </div>
      ${s.members.length < 2 ? `
        <div class="invite">
          <p><strong>Invita a tu pareja</strong><br><span class="muted small">Que abra la app, cree su cuenta y elija “Unirme con código”.</span></p>
          <div class="code"><span>${esc(s.household.invite_code)}</span><button class="btn btn-soft btn-sm" data-action="copy-code">${icon('copy', 16)} Copiar</button></div>
        </div>` : ''}
    </section>

    ${avisosSection()}

    ${calendarSection()}

    <section class="card">
      <h2>Apariencia</h2>
      <div class="seg">${[['system', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']].map(([v, l]) => `<button class="${theme === v ? 'on' : ''}" data-action="theme" data-value="${v}">${l}</button>`).join('')}</div>
    </section>

    <section class="card">
      <h2>Instalar en el celular y el computador</h2>
      ${ui.installEvt ? `<button class="btn btn-primary" data-action="install">${icon('download', 18)} Instalar app</button>` : ''}
      <ul class="help">
        <li><strong>iPhone:</strong> abre el enlace en Safari → botón Compartir → “Agregar a inicio”.</li>
        <li><strong>Android:</strong> abre el enlace en Chrome → menú ⋮ → “Instalar app”.</li>
        <li><strong>Computador:</strong> en Chrome o Edge, ícono de instalar en la barra de direcciones.</li>
      </ul>
    </section>

    <section class="card">
      <h2>Datos</h2>
      <p class="muted small">Descarga un respaldo con todas las tareas, notas, recordatorios y pagos.</p>
      <button class="btn btn-soft" data-action="export">${icon('download', 18)} Exportar respaldo (JSON)</button>
    </section>

    ${s.mode === 'local' ? `
    <section class="card demo">
      <h2>Modo demo</h2>
      <p class="small">Los datos viven solo en este navegador. Para que ambas vean lo mismo desde el celular y el computador, conecta Supabase siguiendo el <strong>README</strong> del proyecto (≈10 minutos, gratis).</p>
      <div class="field"><span>Ver la app como</span>
        <div class="seg">${s.members.map((m) => `<button class="${m.user_id === s.me.user_id ? 'on' : ''}" data-action="switch-user" data-value="${m.user_id}">${esc(m.display_name)}</button>`).join('')}</div>
      </div>
      <button class="btn btn-ghost" data-action="reset-demo">Reiniciar datos de ejemplo</button>
    </section>` : `
    <section class="card">
      <h2>Sesión</h2>
      <p class="muted small">${esc(s.session?.user?.email || '')}</p>
      <button class="btn btn-ghost" data-action="logout">${icon('logout', 18)} Cerrar sesión</button>
    </section>`}
  </div>`;
}

function avisosSection() {
  const s = S();
  const cfg = window.APP_CONFIG || {};
  const perm = N.notificationsSupported() ? Notification.permission : 'unsupported';
  const permText = { granted: 'Permitidos en este dispositivo ✅', denied: 'Bloqueados: actívalos desde la configuración del navegador.', default: 'Aún no permitidos.', unsupported: 'Este navegador no admite avisos.' }[perm];
  let push;
  if (s.mode !== 'supabase') push = '<p class="muted small">Funcionan cuando la app está conectada a Supabase (README).</p>';
  else if (!cfg.vapidPublicKey) push = '<p class="muted small">Falta configurar el servidor de avisos: README → “Avisos con la app cerrada”.</p>';
  else if (!N.pushSupported()) push = `<p class="muted small">${N.needsInstallForPush() ? 'En iPhone, instala primero la app en la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde allí.' : 'Este navegador no admite avisos push.'}</p>`;
  else if (ui.push === 'on') push = `<p class="ok-line">${icon('check', 16)} Activos en este dispositivo</p>
    <div class="btn-row"><button class="btn btn-soft btn-sm" data-action="push-test">Enviar aviso de prueba</button><button class="btn btn-ghost btn-sm" data-action="push-off">Desactivar aquí</button></div>`;
  else push = `${N.needsInstallForPush() ? '<p class="msg warn">En iPhone, primero instala la app en la pantalla de inicio y ábrela desde allí.</p>' : ''}
    <div><button class="btn btn-primary" data-action="push-on">${icon('bell', 18)} Activar avisos en este dispositivo</button></div>`;
  const h = Number(s.household.notify_hour ?? 7);
  const hourLabel = (x) => `${x % 12 || 12}:00 ${x < 12 ? 'a. m.' : 'p. m.'}`;

  return `
    <section class="card">
      <h2>Avisos</h2>
      <div class="sub-block">
        <h3>Con la app cerrada</h3>
        ${push}
        <p class="muted small">Cada día, a la hora elegida: lo vencido, lo de hoy y los pagos dentro de su anticipación. Los domingos, además, el resumen de la semana. Actívalo en cada celular y computador.</p>
      </div>
      <form data-form="notify" class="stack">
        <div class="grid2">
          <label class="field"><span>Hora del aviso</span><select name="notify_hour">${Array.from({ length: 18 }, (_, i) => i + 5).map((x) => `<option value="${x}" ${x === h ? 'selected' : ''}>${hourLabel(x)}</option>`).join('')}</select></label>
          <label class="field"><span>Zona horaria</span><input name="timezone" value="${esc(s.household.timezone || 'America/Bogota')}" required></label>
        </div>
        <button type="button" class="link left-link" data-action="use-device-tz">Usar la zona horaria de este dispositivo</button>
        <label class="toggle"><input type="checkbox" name="push_daily" ${s.me.push_daily !== false ? 'checked' : ''}><span>Quiero recibir el aviso diario</span></label>
        <label class="toggle"><input type="checkbox" name="push_weekly" ${s.me.push_weekly !== false ? 'checked' : ''}><span>Quiero recibir el resumen de los domingos</span></label>
        <div><button class="btn btn-primary">Guardar preferencias</button></div>
      </form>
      <div class="sub-block">
        <h3>Mientras la app está abierta</h3>
        <p class="muted small">${permText}</p>
        ${perm === 'default' ? `<div><button class="btn btn-soft btn-sm" data-action="enable-notif">${icon('bell', 16)} Permitir avisos</button></div>` : ''}
      </div>
    </section>`;
}

function calendarSection() {
  const url = store.calendarUrl();
  const webcal = url ? url.replace(/^https:/, 'webcal:') : '';
  return `
    <section class="card">
      <h2>Calendario</h2>
      ${url ? `
        <p class="muted small">Suscríbanse a este enlace y los pagos y tareas aparecerán en su calendario. Se actualiza solo.</p>
        <div class="copy-field"><input readonly value="${esc(url)}" aria-label="Enlace del calendario"><button class="btn btn-soft btn-sm" data-action="copy-cal">${icon('copy', 16)} Copiar</button></div>
        <div class="btn-row">
          <a class="btn btn-ghost btn-sm" href="https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener">Google Calendar</a>
          <a class="btn btn-ghost btn-sm" href="${esc(webcal)}">iPhone / Mac</a>
        </div>
        <ul class="help small">
          <li><strong>Outlook:</strong> Agregar calendario → Suscribirse desde la web → pega el enlace.</li>
          <li><strong>Google</strong> puede tardar varias horas en reflejar cambios y no siempre respeta las alarmas del enlace: configura las notificaciones de ese calendario en Google.</li>
          <li>Quien tenga el enlace puede ver el calendario. Si lo compartiste por error, genera uno nuevo.</li>
        </ul>
        <div><button class="link left-link" data-action="rotate-cal">Generar un enlace nuevo</button></div>`
      : '<p class="muted small">Con la app conectada a Supabase tendrán un enlace que se actualiza solo. Mientras tanto, pueden descargar el archivo.</p>'}
      <div><button class="btn btn-soft" data-action="export-ics">${icon('download', 18)} Descargar archivo .ics</button></div>
      <p class="muted small">El archivo trae alarmas (a las 9:00 a. m., con la anticipación de cada pago), pero es una copia: no se actualiza con los cambios.</p>
    </section>`;
}

function swatches(current, name = 'color') {
  const list = SWATCHES.includes(current) || !current ? SWATCHES : [...SWATCHES, current];
  return `<div class="swatches">${list.map((c) => `<label class="sw" style="--c:${c}"><input type="radio" name="${name}" value="${c}" ${c === (current || SWATCHES[0]) ? 'checked' : ''}><span></span></label>`).join('')}</div>`;
}

const VIEW_RENDER = { inicio: viewInicio, tareas: viewTareas, pagos: viewPagos, compras: viewCompras, ajustes: viewAjustes };

// ---------------------------------------------------------------- Auth y bienvenida
function renderAuth() {
  const login = ui.authMode === 'login';
  $app.innerHTML = `
  <div class="auth">
    <div class="auth-card">
      ${logo(56)}
      <h1>Nosotras</h1>
      <p class="muted">Tareas, pagos y pendientes del hogar, juntas y siempre al día.</p>
      <div class="seg wide">
        <button class="${login ? 'on' : ''}" data-action="auth-mode" data-value="login">Entrar</button>
        <button class="${!login ? 'on' : ''}" data-action="auth-mode" data-value="signup">Crear cuenta</button>
      </div>
      <form data-form="auth" class="stack">
        <label class="field"><span>Correo</span><input type="email" name="email" autocomplete="email" required></label>
        <label class="field"><span>Contraseña</span><input type="password" name="password" minlength="6" autocomplete="${login ? 'current-password' : 'new-password'}" required></label>
        <button class="btn btn-primary w-full">${login ? 'Entrar' : 'Crear cuenta'}</button>
      </form>
      ${login ? '<button class="link" data-action="forgot">¿Olvidaste tu contraseña?</button>' : ''}
      ${ui.authMsg ? `<p class="msg ${ui.authMsg.tone}">${esc(ui.authMsg.text)}</p>` : ''}
    </div>
  </div>`;
}

function renderNewPassword() {
  $app.innerHTML = `
  <div class="auth">
    <div class="auth-card">
      ${logo(56)}
      <h1>Nueva contraseña</h1>
      <p class="muted">Escribe la contraseña que usarás para entrar. Sirve también en cualquier otra app que use esta misma cuenta.</p>
      <form data-form="newpass" class="stack">
        <label class="field"><span>Contraseña nueva</span><input type="password" name="password" minlength="6" autocomplete="new-password" required></label>
        <label class="field"><span>Repítela</span><input type="password" name="password2" minlength="6" autocomplete="new-password" required></label>
        <button class="btn btn-primary w-full">Guardar contraseña</button>
      </form>
      <button class="link" data-action="skip-recovery">Ahora no</button>
    </div>
  </div>`;
}

function renderOnboarding() {
  $app.innerHTML = `
  <div class="auth">
    <div class="auth-card wide">
      ${logo(56)}
      <h1>¡Bienvenida!</h1>
      <p class="muted">Configuremos su espacio compartido. Una crea el hogar y la otra se une con el código.</p>
      ${S().error ? `<p class="msg error">${esc(S().error)}</p>` : ''}
      <form data-form="onboard" class="stack left">
        <label class="field"><span>Tu nombre</span><input name="displayName" required maxlength="40" placeholder="Ej. Laura"></label>
        <div class="field"><span>Tu color</span>${swatches(SWATCHES[0])}</div>
        <div class="seg-input">
          <label><input type="radio" name="mode" value="crear" checked><span>Crear nuestro hogar</span></label>
          <label><input type="radio" name="mode" value="unirme"><span>Unirme con código</span></label>
        </div>
        <label class="field" data-show="crear"><span>Nombre del hogar</span><input name="name" placeholder="Nuestro hogar" maxlength="60"></label>
        <label class="field" data-show="unirme"><span>Código de invitación</span><input name="code" placeholder="Ej. 7F3A9C21" maxlength="12" autocapitalize="characters"></label>
        <button class="btn btn-primary w-full">Continuar</button>
      </form>
      <button class="link" data-action="logout">Cerrar sesión</button>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Hojas (diálogos)
function openSheet(type, id = null, live = false) {
  ui.sheet = { type, id, live };
  const html = sheetContent();
  if (html === null) return;
  $sheet.innerHTML = html;
  if (!$sheet.open) $sheet.showModal();
  $sheet.querySelector('[autofocus]')?.focus();
}

function sheetContent() {
  const { type, id } = ui.sheet || {};
  switch (type) {
    case 'task': return taskDetail(id);
    case 'task-form': return taskForm(id);
    case 'reminder': return reminderDetail(id);
    case 'reminder-form': return reminderForm(id);
    case 'pay': return payForm(id);
    case 'new-choice': return newChoice();
    case 'templates': return templatesSheet();
    default: return null;
  }
}

const head = (title, sub = '') => `
  <header class="sheet-head"><div><h2>${title}</h2>${sub ? `<p class="muted small">${sub}</p>` : ''}</div>
  <button type="button" class="icon-btn" data-action="close-sheet" aria-label="Cerrar">${icon('x', 20)}</button></header>`;

function memberOptions(selected) {
  return `<option value="" ${!selected ? 'selected' : ''}>Ambas</option>${S().members.map((m) => `<option value="${m.user_id}" ${selected === m.user_id ? 'selected' : ''}>${esc(m.display_name)}</option>`).join('')}`;
}

function newChoice() {
  return `<div class="sheet-body">${head('¿Qué quieres crear?')}
    <div class="choice">
      <button class="choice-btn" data-action="new-task">${icon('tasks', 26)}<strong>Tarea o pendiente</strong><span class="muted small">Con prioridad, responsable, fecha, pasos y notas</span></button>
      <button class="choice-btn" data-action="new-reminder">${icon('bell', 26)}<strong>Recordatorio de pago</strong><span class="muted small">Impuestos, servicios, seguros, mantenimientos…</span></button>
      <button class="choice-btn" data-action="go-shop">${icon('cart', 26)}<strong>Algo para comprar</strong><span class="muted small">Va a la lista de compras compartida</span></button>
    </div></div>`;
}

const tplList = () => TEMPLATES[ui.tplCountry || S().household.country || 'CO'] || TEMPLATES.GEN;

function templatesSheet() {
  const s = S();
  const country = ui.tplCountry || s.household.country || 'CO';
  const list = tplList();
  const existing = new Set(s.reminders.filter((r) => r.active).map((r) => r.title.trim().toLowerCase()));
  const groups = Object.keys(U.REMINDER_CATEGORIES)
    .map((cat) => [cat, list.map((t, idx) => ({ ...t, idx })).filter((t) => t.category === cat)])
    .filter(([, items]) => items.length);
  return `<div class="sheet-body">${head('Plantillas de obligaciones', 'Toca una para crearla. La fecha la eliges tú: los plazos cambian cada año.')}
    <label class="field"><span>País</span><select data-change="tpl-country">${Object.entries(COUNTRIES).map(([k, l]) => `<option value="${k}" ${country === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${groups.map(([cat, items]) => `
      <div class="tpl-group">
        <h3>${U.REMINDER_CATEGORIES[cat].emoji} ${U.REMINDER_CATEGORIES[cat].label}</h3>
        ${items.map((t) => {
          const has = existing.has(t.title.toLowerCase());
          return `<button class="tpl ${has ? 'has' : ''}" data-action="use-template" data-idx="${t.idx}">
            <span class="grow"><span class="tpl-title">${esc(t.title)}</span><span class="muted small">${U.RECURRENCES[t.recurrence].label} · avisa ${t.notice_days} días antes${has ? ' · ya la tienen' : ''}</span></span>
            ${icon(has ? 'check' : 'plus', 18)}</button>`;
        }).join('')}
      </div>`).join('')}
  </div>`;
}

function taskForm(id) {
  const t = id ? S().tasks.find((x) => x.id === id) : null;
  if (id && !t) return null;
  const v = t || { priority: 'media', assignee_id: S().me.user_id };
  return `
  <form data-form="task" class="sheet-body">
    ${head(t ? 'Editar tarea' : 'Nueva tarea')}
    ${t ? `<input type="hidden" name="id" value="${t.id}">` : ''}
    <label class="field"><span>¿Qué hay que hacer?</span><input name="title" required maxlength="140" value="${esc(v.title || '')}" autofocus placeholder="Ej. Renovar pasaporte"></label>
    <label class="field"><span>Detalle <em>(opcional)</em></span><textarea name="description" rows="3" placeholder="Contexto, enlaces, lo que haga falta…">${esc(v.description || '')}</textarea></label>
    <div class="field"><span>Prioridad</span>
      <div class="seg-input prio">${Object.entries(U.PRIORITIES).map(([k, p]) => `<label class="p-${k}"><input type="radio" name="priority" value="${k}" ${v.priority === k ? 'checked' : ''}><span>${p.label}</span></label>`).join('')}</div>
    </div>
    <div class="grid2">
      <label class="field"><span>Responsable</span><select name="assignee_id">${memberOptions(v.assignee_id)}</select></label>
      <label class="field"><span>Fecha límite</span><input type="date" name="due_date" value="${esc(v.due_date || '')}"></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Categoría</span><select name="category"><option value="">Sin categoría</option>${U.TASK_CATEGORIES.map((c) => `<option ${v.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="field"><span>Se repite</span><select name="recurrence">${Object.entries(U.RECURRENCES).map(([k, x]) => `<option value="${k}" ${(v.recurrence || 'none') === k ? 'selected' : ''}>${k === 'none' ? 'No se repite' : x.label}</option>`).join('')}</select></label>
    </div>
    <p class="muted small">Si se repite, al marcarla como hecha se crea la siguiente con los mismos pasos.</p>
    <footer class="sheet-foot"><button type="button" class="btn btn-ghost" data-action="${t ? 'open-task' : 'close-sheet'}" data-id="${t?.id || ''}">Cancelar</button><button class="btn btn-primary">${t ? 'Guardar cambios' : 'Crear tarea'}</button></footer>
  </form>`;
}

function taskDetail(id) {
  const s = S();
  const t = s.tasks.find((x) => x.id === id);
  if (!t) return null;
  const done = t.status === 'hecha';
  const its = s.items.filter((i) => i.task_id === id).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  const steps = its.filter((i) => i.kind === 'paso');
  const notes = its.filter((i) => i.kind === 'nota');
  const doneSteps = steps.filter((x) => x.done).length;
  const pct = steps.length ? Math.round((doneSteps / steps.length) * 100) : 0;

  return `
  <div class="sheet-body">
    <header class="sheet-head">
      <button class="check lg ${done ? 'on' : ''}" data-action="toggle-task" data-id="${t.id}" aria-label="Marcar como hecha">${icon('check', 18)}</button>
      <div class="grow"><h2 class="${done ? 'striked' : ''}">${esc(t.title)}</h2>${t.category ? `<p class="muted small">${esc(t.category)}</p>` : ''}</div>
      <button type="button" class="icon-btn" data-action="close-sheet" aria-label="Cerrar">${icon('x', 20)}</button>
    </header>

    <div class="detail-grid">
      <label class="mini-field"><span>Estado</span><select data-change="task-status" data-id="${t.id}">${Object.entries(U.STATUSES).map(([k, l]) => `<option value="${k}" ${t.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="mini-field"><span>Prioridad</span><select data-change="task-priority" data-id="${t.id}" class="prio-sel-${t.priority}">${Object.entries(U.PRIORITIES).map(([k, p]) => `<option value="${k}" ${t.priority === k ? 'selected' : ''}>${p.label}</option>`).join('')}</select></label>
      <label class="mini-field"><span>Responsable</span><select data-change="task-assignee" data-id="${t.id}">${memberOptions(t.assignee_id)}</select></label>
      <label class="mini-field"><span>Fecha límite</span><input type="date" data-change="task-due" data-id="${t.id}" value="${esc(t.due_date || '')}"></label>
    </div>
    ${t.due_date && !done ? `<p class="due-line ${dueTone(t.due_date)}">${icon('calendar', 15)} ${esc(U.relativeDue(t.due_date))} · ${U.formatDate(t.due_date, true)}${t.recurrence && t.recurrence !== 'none' ? ` <span class="muted">· ${icon('repeat', 13)} ${U.RECURRENCES[t.recurrence]?.label}</span>` : ''}</p>` : ''}
    ${t.description ? `<p class="desc">${esc(t.description)}</p>` : ''}

    <section class="sub">
      <div class="sub-head"><h3>Pasos</h3>${steps.length ? `<span class="muted small">${doneSteps}/${steps.length}</span>` : ''}</div>
      ${steps.length ? `<div class="progress"><span style="width:${pct}%"></span></div>` : ''}
      <ul class="steps">${steps.map((st) => `
        <li class="${st.done ? 'done' : ''}">
          <button class="check sm ${st.done ? 'on' : ''}" data-action="toggle-step" data-id="${st.id}" aria-label="Marcar paso">${icon('check', 13)}</button>
          <span class="grow">${esc(st.content)}</span>
          ${avatar(st.author_id, 'xs')}
          <button class="icon-btn xs" data-action="delete-item" data-id="${st.id}" aria-label="Eliminar paso">${icon('x', 14)}</button>
        </li>`).join('')}</ul>
      <form data-form="item" class="inline-form">
        <input type="hidden" name="task_id" value="${t.id}"><input type="hidden" name="kind" value="paso">
        <input name="content" data-keep="step-${t.id}" placeholder="Agregar un paso…" maxlength="200" required>
        <button class="btn btn-soft btn-sm" aria-label="Agregar paso">${icon('plus', 18)}</button>
      </form>
    </section>

    <section class="sub">
      <div class="sub-head"><h3>Notas</h3>${notes.length ? `<span class="muted small">${notes.length}</span>` : ''}</div>
      <ul class="notes">${notes.map((n) => `
        <li>${avatar(n.author_id, 'sm')}
          <div class="note-b">
            <div class="note-h"><strong>${esc(member(n.author_id)?.display_name || '')}</strong><span class="muted small">${U.timeAgo(n.created_at)}</span>
            ${n.author_id === s.me.user_id ? `<button class="icon-btn xs" data-action="delete-item" data-id="${n.id}" aria-label="Eliminar nota">${icon('trash', 13)}</button>` : ''}</div>
            <p>${esc(n.content)}</p>
          </div>
        </li>`).join('')}</ul>
      <form data-form="item" class="note-form">
        <input type="hidden" name="task_id" value="${t.id}"><input type="hidden" name="kind" value="nota">
        <textarea name="content" data-keep="note-${t.id}" rows="2" placeholder="Escribe una nota para las dos…" maxlength="1000" required></textarea>
        <button class="btn btn-primary btn-sm">Enviar</button>
      </form>
    </section>

    <footer class="sheet-foot split">
      <span class="muted small">Creada ${U.timeAgo(t.created_at)}${member(t.created_by) ? ' por ' + esc(member(t.created_by).display_name) : ''}${done && member(t.completed_by) ? ' · hecha por ' + esc(member(t.completed_by).display_name) : ''}</span>
      <div class="btns">
        <button class="btn btn-ghost btn-sm danger-text" data-action="delete-task" data-id="${t.id}">${icon('trash', 16)} Eliminar</button>
        <button class="btn btn-soft btn-sm" data-action="edit-task" data-id="${t.id}">${icon('edit', 16)} Editar</button>
      </div>
    </footer>
  </div>`;
}

function reminderForm(id) {
  const r = id ? S().reminders.find((x) => x.id === id) : null;
  if (id && !r) return null;
  const v = r || { category: 'servicio', recurrence: 'monthly', notice_days: 3, assignee_id: ui.prefill ? null : S().me.user_id, due_date: '', ...(ui.prefill || {}) };
  return `
  <form data-form="reminder" class="sheet-body">
    ${head(r ? 'Editar recordatorio' : 'Nuevo recordatorio', 'Pagos, impuestos, obligaciones y mantenimientos')}
    ${r ? `<input type="hidden" name="id" value="${r.id}">` : ''}
    <label class="field"><span>Nombre</span><input name="title" required maxlength="120" value="${esc(v.title || '')}" autofocus placeholder="Ej. Impuesto vehicular"></label>
    <div class="grid2">
      <label class="field"><span>Tipo</span><select name="category">${Object.entries(U.REMINDER_CATEGORIES).map(([k, c]) => `<option value="${k}" ${v.category === k ? 'selected' : ''}>${c.emoji} ${c.label}</option>`).join('')}</select></label>
      <label class="field"><span>Valor aproximado <em>(${esc(S().household.currency)})</em></span><input type="number" name="amount" min="0" step="any" inputmode="decimal" value="${v.amount ?? ''}" placeholder="0"></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Próximo vencimiento</span><input type="date" name="due_date" required value="${esc(v.due_date)}"></label>
      <label class="field"><span>Se repite</span><select name="recurrence">${Object.entries(U.RECURRENCES).map(([k, x]) => `<option value="${k}" ${v.recurrence === k ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Avisar con anticipación</span><select name="notice_days">${[0, 1, 2, 3, 5, 7, 10, 15, 30, 60].map((n) => `<option value="${n}" ${Number(v.notice_days) === n ? 'selected' : ''}>${n === 0 ? 'El mismo día' : n === 1 ? '1 día antes' : n + ' días antes'}</option>`).join('')}</select></label>
      <label class="field"><span>Responsable</span><select name="assignee_id">${memberOptions(v.assignee_id)}</select></label>
    </div>
    <label class="field"><span>Notas <em>(opcional)</em></span><textarea name="notes" rows="2" placeholder="Referencia de pago, dónde se paga, número de contrato…">${esc(v.notes || '')}</textarea></label>
    <footer class="sheet-foot"><button type="button" class="btn btn-ghost" data-action="${r ? 'open-reminder' : ui.prefill ? 'open-templates' : 'close-sheet'}" data-id="${r?.id || ''}">${!r && ui.prefill ? 'Volver' : 'Cancelar'}</button><button class="btn btn-primary">${r ? 'Guardar cambios' : 'Crear recordatorio'}</button></footer>
  </form>`;
}

function reminderDetail(id) {
  const s = S();
  const r = s.reminders.find((x) => x.id === id);
  if (!r) return null;
  const cat = U.REMINDER_CATEGORIES[r.category] || U.REMINDER_CATEGORIES.otro;
  const pays = s.payments.filter((p) => p.reminder_id === id).sort((a, b) => (b.paid_on || '').localeCompare(a.paid_on || ''));
  const st = U.reminderStatus(r);
  const stText = { vencido: 'Vencido', proximo: 'Próximo a vencer', al_dia: 'Al día', inactivo: 'Pagado y archivado' }[st];
  return `
  <div class="sheet-body">
    <header class="sheet-head">
      <span class="rem-emoji lg">${cat.emoji}</span>
      <div class="grow"><h2>${esc(r.title)}</h2><p class="muted small">${cat.label}</p></div>
      <button type="button" class="icon-btn" data-action="close-sheet" aria-label="Cerrar">${icon('x', 20)}</button>
    </header>
    <div class="rem-hero st-${st}">
      <div><span class="muted small">Valor</span><strong class="money big">${r.amount ? money(r.amount) : '—'}</strong></div>
      <div class="right"><span class="pill st-${st}">${stText}</span>${r.active ? `<span class="small">${esc(remDueText(r))}</span>` : ''}</div>
    </div>
    <dl class="info">
      ${r.active ? `<div><dt>Próximo vencimiento</dt><dd>${U.formatDate(r.due_date, true)}</dd></div>` : ''}
      <div><dt>Se repite</dt><dd>${U.RECURRENCES[r.recurrence]?.label}</dd></div>
      <div><dt>Avisar</dt><dd>${Number(r.notice_days) === 0 ? 'El mismo día' : r.notice_days + ' días antes'}</dd></div>
      <div><dt>Responsable</dt><dd>${esc(assigneeName(r.assignee_id))}</dd></div>
      ${r.last_paid_on ? `<div><dt>Último pago</dt><dd>${U.formatDate(r.last_paid_on, true)}</dd></div>` : ''}
    </dl>
    ${r.notes ? `<p class="desc">${esc(r.notes)}</p>` : ''}
    ${r.active ? `<button class="btn btn-primary w-full" data-action="pay" data-id="${r.id}">${icon('check', 18)} Marcar como pagado</button>` : ''}
    <section class="sub">
      <div class="sub-head"><h3>Historial de pagos</h3>${pays.length ? `<span class="muted small">${pays.length}</span>` : ''}</div>
      ${pays.length ? `<div class="rows">${pays.map((p) => `
        <div class="row static">
          <span class="row-main"><span class="row-title">${U.formatDate(p.paid_on, true)}</span><span class="row-meta">${esc(member(p.paid_by)?.display_name || '')}${p.due_date ? ' · periodo ' + U.formatDate(p.due_date) : ''}${p.note ? ' · ' + esc(p.note) : ''}</span></span>
          <strong class="money">${p.amount != null ? money(p.amount) : '—'}</strong>
          <button class="icon-btn xs" data-action="delete-payment" data-id="${p.id}" aria-label="Eliminar registro">${icon('trash', 13)}</button>
        </div>`).join('')}</div>` : '<p class="muted small">Todavía no hay pagos registrados.</p>'}
    </section>
    <footer class="sheet-foot split">
      <span></span>
      <div class="btns">
        <button class="btn btn-ghost btn-sm danger-text" data-action="delete-reminder" data-id="${r.id}">${icon('trash', 16)} Eliminar</button>
        <button class="btn btn-soft btn-sm" data-action="edit-reminder" data-id="${r.id}">${icon('edit', 16)} Editar</button>
      </div>
    </footer>
  </div>`;
}

function payForm(id) {
  const r = S().reminders.find((x) => x.id === id);
  if (!r) return null;
  const next = U.nextDueDate(r.due_date, r.recurrence, r.anchor_day);
  return `
  <form data-form="pay" class="sheet-body">
    ${head('Registrar pago', `${esc(r.title)} · vencimiento ${U.formatDate(r.due_date, true)}`)}
    <input type="hidden" name="id" value="${r.id}">
    <div class="grid2">
      <label class="field"><span>Valor pagado</span><input type="number" name="amount" min="0" step="any" inputmode="decimal" value="${r.amount ?? ''}"></label>
      <label class="field"><span>Fecha de pago</span><input type="date" name="paid_on" value="${U.todayISO()}" required></label>
    </div>
    <label class="field"><span>Nota o referencia <em>(opcional)</em></span><input name="note" maxlength="200" placeholder="Ej. comprobante 48213, pagado por PSE"></label>
    <p class="hint">${icon('repeat', 15)} ${next ? `El próximo vencimiento quedará el <strong>${U.formatDate(next, true)}</strong>.` : 'Es de una sola vez: quedará archivado.'}</p>
    <footer class="sheet-foot"><button type="button" class="btn btn-ghost" data-action="open-reminder" data-id="${r.id}">Cancelar</button><button class="btn btn-primary">Confirmar pago</button></footer>
  </form>`;
}

// ---------------------------------------------------------------- Formularios
const FORMS = {
  async newpass(fd) {
    if ((fd.password || '').length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
    if (fd.password !== fd.password2) throw new Error('Las dos contraseñas no coinciden.');
    await store.updatePassword(fd.password);
    toast('Contraseña guardada. Úsala para entrar desde la app de tu pantalla de inicio.');
  },
  async auth(fd) {
    ui.authMsg = null;
    if (ui.authMode === 'login') await store.signIn(fd.email.trim(), fd.password);
    else {
      const res = await store.signUp(fd.email.trim(), fd.password);
      if (res?.needsConfirmation) { ui.authMsg = { tone: 'ok', text: 'Te enviamos un correo para confirmar la cuenta. Ábrelo y luego entra aquí.' }; ui.authMode = 'login'; render(); }
    }
  },
  async onboard(fd) {
    const displayName = fd.displayName.trim();
    if (fd.mode === 'unirme') {
      if (!fd.code?.trim()) throw new Error('Escribe el código de invitación.');
      await store.joinHousehold({ code: fd.code.trim().toUpperCase(), displayName, color: fd.color });
    } else {
      await store.createHousehold({ name: fd.name?.trim() || 'Nuestro hogar', displayName, color: fd.color });
    }
  },
  async task(fd) {
    const row = {
      title: fd.title.trim(), description: fd.description.trim(), priority: fd.priority || 'media',
      assignee_id: fd.assignee_id || null, due_date: fd.due_date || null, category: fd.category || null,
      recurrence: fd.recurrence || 'none', anchor_day: fd.due_date ? U.parseISO(fd.due_date).getDate() : null,
    };
    if (row.recurrence !== 'none' && !row.due_date) throw new Error('Para que se repita, ponle una fecha límite.');
    if (fd.id) row.id = fd.id;
    const saved = await store.save('tasks', row);
    toast(fd.id ? 'Tarea actualizada' : 'Tarea creada');
    openSheet('task', saved.id, true);
  },
  async item(fd, form) {
    const field = form.querySelector('[name=content]');
    const content = fd.content.trim();
    if (!content) return;
    field.value = '';
    try { await store.insert('items', { task_id: fd.task_id, kind: fd.kind, content }); } catch (e) { field.value = content; throw e; }
    $sheet.querySelector(`[data-keep="${CSS.escape(field.dataset.keep)}"]`)?.focus();
  },
  async reminder(fd) {
    const row = {
      title: fd.title.trim(), category: fd.category, amount: fd.amount === '' ? null : Number(fd.amount),
      due_date: fd.due_date, anchor_day: U.parseISO(fd.due_date).getDate(), recurrence: fd.recurrence,
      notice_days: Number(fd.notice_days), assignee_id: fd.assignee_id || null, notes: fd.notes.trim(), active: true,
    };
    if (fd.id) row.id = fd.id;
    const saved = await store.saveReminder(row);
    ui.prefill = null;
    toast(fd.id ? 'Recordatorio actualizado' : 'Recordatorio creado');
    openSheet('reminder', saved.id, true);
  },
  async pay(fd) {
    const r = S().reminders.find((x) => x.id === fd.id);
    const res = await store.markPaid(r, fd);
    $sheet.close();
    toast(res.next ? `Pago registrado. Próximo: ${U.formatDate(res.next)}` : 'Pago registrado y archivado', 'ok', {
      label: 'Deshacer', fn: () => store.undoPaid(r.id, res.payment.id, res.previous),
    });
  },
  async profile(fd) { await store.updateMe({ display_name: fd.display_name.trim(), color: fd.color }); toast('Perfil guardado'); },
  async household(fd) { await store.updateHousehold({ name: fd.name.trim(), currency: fd.currency, country: fd.country }); toast('Hogar actualizado'); },
  async shop(fd, form) {
    const field = form.querySelector('[name=name]');
    const text = fd.name || '';
    if (!text.trim()) return;
    field.value = '';
    try { await store.addShopping(text); } catch (e) { field.value = text; throw e; }
    $app.querySelector('[data-keep="shop"]')?.focus();
  },
  async notify(fd) {
    const tz = (fd.timezone || '').trim();
    try { new Intl.DateTimeFormat('es', { timeZone: tz }); } catch { throw new Error('Zona horaria no válida (ejemplo: America/Bogota).'); }
    await store.updateHousehold({ notify_hour: Number(fd.notify_hour), timezone: tz });
    await store.updateMe({ push_daily: !!fd.push_daily, push_weekly: !!fd.push_weekly });
    toast('Preferencias guardadas');
  },
};

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(form));
  const btn = form.querySelector('button:not([type=button])');
  if (btn) btn.disabled = true;
  try { await FORMS[form.dataset.form](fd, form); } catch (err) {
    console.error(err);
    if (form.dataset.form === 'auth') { ui.authMsg = { tone: 'error', text: err.message }; render(); } else toast(err.message || 'Algo salió mal', 'error');
  } finally { if (btn?.isConnected) btn.disabled = false; }
});

// ---------------------------------------------------------------- Acciones
const findTask = (id) => S().tasks.find((t) => t.id === id);
const ACTIONS = {
  'new-task': () => openSheet('task-form'),
  'new-reminder': () => openSheet('reminder-form'),
  'new-choice': () => openSheet('new-choice'),
  'close-sheet': () => $sheet.close(),
  'open-task': (el) => (el.dataset.id ? openSheet('task', el.dataset.id, true) : $sheet.close()),
  'edit-task': (el) => openSheet('task-form', el.dataset.id),
  'open-reminder': (el) => (el.dataset.id ? openSheet('reminder', el.dataset.id, true) : $sheet.close()),
  'edit-reminder': (el) => openSheet('reminder-form', el.dataset.id),
  pay: (el) => openSheet('pay', el.dataset.id),
  async 'toggle-task'(el) {
    const t = findTask(el.dataset.id);
    const willBeDone = t.status !== 'hecha';
    const r = await store.toggleTask(t);
    if (willBeDone) toast(r?.spawned ? `¡Hecha! 🎉 La próxima quedó para el ${U.formatDate(r.spawned.due_date)}` : '¡Tarea completada! 🎉');
  },
  async 'delete-task'(el) {
    if (!confirm('¿Eliminar esta tarea junto con sus pasos y notas?')) return;
    await store.remove('tasks', el.dataset.id); $sheet.close(); toast('Tarea eliminada');
  },
  async 'toggle-step'(el) {
    const it = S().items.find((i) => i.id === el.dataset.id);
    await store.update('items', it.id, { done: !it.done });
  },
  async 'delete-item'(el) {
    const it = S().items.find((i) => i.id === el.dataset.id);
    if (it.kind === 'nota' && !confirm('¿Eliminar esta nota?')) return;
    await store.remove('items', it.id);
  },
  async 'delete-reminder'(el) {
    if (!confirm('¿Eliminar este recordatorio y su historial de pagos?')) return;
    await store.remove('reminders', el.dataset.id); $sheet.close(); toast('Recordatorio eliminado');
  },
  async 'delete-payment'(el) {
    if (!confirm('¿Eliminar este registro de pago? (La fecha del próximo vencimiento no cambia.)')) return;
    await store.remove('payments', el.dataset.id);
  },
  filter(el) { ui.filters[el.dataset.key] = el.dataset.value; render(); },
  'pay-tab'(el) { ui.payTab = el.dataset.value; render(); },
  theme(el) { localStorage.setItem('nosotras:tema', el.dataset.value); applyTheme(); render(); },
  async 'enable-notif'() {
    const r = await N.enableNotifications();
    toast(r === 'granted' ? 'Avisos activados' : 'No se activaron los avisos', r === 'granted' ? 'ok' : 'error');
    render(); N.checkAndNotify(S());
  },
  async 'copy-code'() { await navigator.clipboard.writeText(S().household.invite_code); toast('Código copiado'); },
  export() { download(JSON.stringify(store.exportData(), null, 2), 'application/json', `nosotras-respaldo-${U.todayISO()}.json`); },
  'toggle-shop'(el) { return store.toggleShopping(S().shopping.find((i) => i.id === el.dataset.id)); },
  'delete-shop'(el) { return store.remove('shopping', el.dataset.id); },
  async 'clear-shop'() { const n = await store.clearBoughtShopping(); toast(`${n} ${n === 1 ? 'artículo quitado' : 'artículos quitados'}`); },
  'go-shop'() { $sheet.close(); location.hash = '#/compras'; setTimeout(() => $app.querySelector('[data-keep="shop"]')?.focus(), 50); },
  'open-templates'() { ui.prefill = null; openSheet('templates'); },
  'use-template'(el) { ui.prefill = tplList()[Number(el.dataset.idx)]; openSheet('reminder-form'); },
  async 'push-on'() {
    const sub = await N.subscribePush(window.APP_CONFIG.vapidPublicKey);
    await store.savePushSubscription(sub);
    ui.push = 'on'; render(); toast('Avisos activados en este dispositivo');
  },
  async 'push-off'() {
    const endpoint = await N.unsubscribePush();
    if (endpoint) await store.deletePushSubscription(endpoint).catch(console.warn);
    ui.push = 'off'; render(); toast('Avisos desactivados en este dispositivo');
  },
  async 'push-test'() {
    const r = await store.sendTestPush();
    toast(r?.sent ? `Aviso de prueba enviado a ${r.sent} dispositivo(s)` : 'No se envió ningún aviso: revisa la configuración (README).', r?.sent ? 'ok' : 'error');
  },
  async 'copy-cal'() { await navigator.clipboard.writeText(store.calendarUrl()); toast('Enlace copiado'); },
  async 'rotate-cal'() {
    if (!confirm('El enlace actual dejará de funcionar y tendrán que suscribirse otra vez. ¿Continuar?')) return;
    await store.rotateCalendarToken(); toast('Enlace nuevo generado');
  },
  'export-ics'() {
    const s = S();
    download(buildICS({ household: s.household, reminders: s.reminders, tasks: s.tasks }), 'text/calendar;charset=utf-8', 'nosotras.ics');
    toast('Archivo descargado: ábrelo para agregarlo a tu calendario');
  },
  'use-device-tz'() {
    const inp = $app.querySelector('input[name=timezone]');
    if (inp) inp.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
  },
  'switch-user'(el) { store.switchUser(el.dataset.value); toast(`Ahora ves la app como ${member(el.dataset.value)?.display_name}`); },
  'reset-demo'() { if (confirm('¿Borrar los datos del demo y volver a los de ejemplo?')) { store.resetDemo(); toast('Demo reiniciado'); } },
  async logout() { await store.signOut(); },
  'skip-recovery'() { store.set({ recovery: false }); },
  'auth-mode'(el) { ui.authMode = el.dataset.value; ui.authMsg = null; render(); },
  async forgot() {
    const email = $app.querySelector('input[name=email]')?.value.trim();
    if (!email) { ui.authMsg = { tone: 'error', text: 'Escribe tu correo arriba y vuelve a tocar “¿Olvidaste tu contraseña?”.' }; render(); return; }
    await store.resetPassword(email);
    ui.authMsg = { tone: 'ok', text: 'Te enviamos un enlace para restablecer la contraseña.' }; render();
  },
  async install() { if (!ui.installEvt) return; ui.installEvt.prompt(); await ui.installEvt.userChoice; ui.installEvt = null; render(); },
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || !ACTIONS[el.dataset.action]) return;
  e.preventDefault();
  try { await ACTIONS[el.dataset.action](el, e); } catch (err) { console.error(err); toast(err.message || 'Algo salió mal', 'error'); }
});

document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const t = el.dataset.id ? findTask(el.dataset.id) : null;
  try {
    switch (el.dataset.change) {
      case 'filter-priority': ui.filters.priority = el.value; render(); break;
      case 'task-status': {
        const r = await store.setTaskStatus(t, el.value);
        if (r?.spawned) toast(`La próxima quedó para el ${U.formatDate(r.spawned.due_date)}`);
        break;
      }
      case 'tpl-country': ui.tplCountry = el.value; openSheet('templates'); break;
      case 'task-priority': await store.update('tasks', t.id, { priority: el.value }); break;
      case 'task-assignee': await store.update('tasks', t.id, { assignee_id: el.value || null }); break;
      case 'task-due': await store.update('tasks', t.id, { due_date: el.value || null }); break;
      default: break;
    }
  } catch (err) { toast(err.message, 'error'); }
});

document.addEventListener('input', (e) => {
  if (e.target.dataset.input === 'q') { ui.filters.q = e.target.value; render(); }
});

// ---------------------------------------------------------------- Tema y avisos en pantalla
function applyTheme() {
  const t = localStorage.getItem('nosotras:tema') || 'system';
  document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#15141a' : '#f6f4f1');
}

function toast(msg, tone = 'ok', action) {
  clearTimeout(ui.toastTimer);
  $toast.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  $toast.className = `toast show ${tone}`;
  if (action) {
    $toast.querySelector('button').onclick = async () => {
      $toast.className = 'toast';
      try { await action.fn(); toast('Listo, se deshizo'); } catch (e) { toast(e.message, 'error'); }
    };
  }
  ui.toastTimer = setTimeout(() => { $toast.className = 'toast'; }, action ? 6500 : 2800);
}

// ---------------------------------------------------------------- arranque
async function boot() {
  applyTheme();
  store = await createStore();
  let pushSynced = false;
  store.subscribe(() => {
    render(); N.checkAndNotify(S());
    if (!pushSynced && S().me && S().mode === 'supabase') { pushSynced = true; syncPushState(); }
  });
  window.addEventListener('hashchange', () => { ui.view = viewFromHash(); render(); window.scrollTo(0, 0); });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ui.installEvt = e; if (ui.view === 'ajustes') render(); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
  $sheet.addEventListener('close', () => { ui.sheet = null; ui.prefill = null; $sheet.innerHTML = ''; });
  $sheet.addEventListener('click', (e) => { if (e.target === $sheet) $sheet.close(); });
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(console.warn);
  // Revisa vencimientos cada hora mientras la app está abierta (p. ej. pasó la medianoche).
  setInterval(() => { render(); N.checkAndNotify(S()); }, 60 * 60 * 1000);
}

/** Revisa si este dispositivo ya tiene avisos push y renueva su registro en el servidor. */
async function syncPushState() {
  try {
    const sub = await N.currentPushSubscription();
    ui.push = sub ? 'on' : 'off';
    if (!sub) localStorage.removeItem(N.PUSH_FLAG);
    else {
      const j = sub.toJSON();
      await store.savePushSubscription({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    }
  } catch (e) { console.warn('push', e); }
  if (ui.view === 'ajustes') render();
}

boot();
