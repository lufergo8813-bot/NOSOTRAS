// Avisos del sistema mientras la app está abierta o en segundo plano reciente.
// (Para avisos con la app totalmente cerrada ver "Notificaciones push" en docs/SUGERENCIAS.md)
import { todayISO, daysUntil, formatMoney, relativeDue } from './utils.js';

export function notificationsSupported() { return 'Notification' in window; }

export async function enableNotifications() {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.requestPermission();
}

async function show(title, body, tag) {
  const opts = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return reg.showNotification(title, opts);
  } catch { /* sigue con el método simple */ }
  try { new Notification(title, opts); } catch { /* algunos móviles solo permiten vía service worker */ }
}

/** Avisa una vez al día por cada tarea/pago que requiera atención de la persona actual. */
export function checkAndNotify(state) {
  if (!notificationsSupported() || Notification.permission !== 'granted' || !state.me) return;
  const today = todayISO();
  const key = `nosotras:avisos:${today}`;
  let done;
  try { done = new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch { done = new Set(); }
  const mine = (x) => !x.assignee_id || x.assignee_id === state.me.user_id;
  const pending = [];

  for (const t of state.tasks) {
    if (t.status === 'hecha' || !t.due_date || !mine(t)) continue;
    const d = daysUntil(t.due_date, today);
    if (d <= 0) pending.push({ tag: `t-${t.id}`, title: d < 0 ? '⚠️ Tarea vencida' : '📋 Tarea para hoy', body: t.title });
  }
  for (const r of state.reminders) {
    if (!r.active || !mine(r)) continue;
    const d = daysUntil(r.due_date, today);
    if (d <= Number(r.notice_days ?? 3)) {
      const amount = r.amount ? ` · ${formatMoney(r.amount, state.household?.currency)}` : '';
      pending.push({ tag: `r-${r.id}-${r.due_date}`, title: d < 0 ? '⚠️ Pago vencido' : '💳 Pago próximo', body: `${r.title} — ${relativeDue(r.due_date, today)}${amount}` });
    }
  }

  for (const n of pending) {
    if (done.has(n.tag)) continue;
    show(n.title, n.body, n.tag);
    done.add(n.tag);
  }
  try {
    localStorage.setItem(key, JSON.stringify([...done]));
    for (const k of Object.keys(localStorage)) if (k.startsWith('nosotras:avisos:') && k !== key) localStorage.removeItem(k);
  } catch { /* sin almacenamiento: puede repetir avisos */ }
}
