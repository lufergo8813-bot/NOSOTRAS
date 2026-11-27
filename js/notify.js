// Avisos del sistema mientras la app está abierta o en segundo plano reciente.
// Además, en modo sincronizado, los avisos push llegan con la app cerrada (función daily-digest).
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
  // Si este dispositivo recibe avisos push del servidor, no se duplican aquí.
  if (localStorage.getItem(PUSH_FLAG) === '1') return;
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

// ---------------------------------------------------------------- Avisos push (app cerrada)
export const PUSH_FLAG = 'nosotras:push-activo';

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && notificationsSupported();
}

/** iPhone/iPad solo permite push si la app está instalada en la pantalla de inicio. */
export function needsInstallForPush() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return ios && !standalone;
}

function keyBytes(b64) {
  const s = b64.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

export async function currentPushSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Pide permiso, se suscribe con la clave VAPID pública y devuelve los datos a guardar. */
export async function subscribePush(vapidPublicKey) {
  if (!pushSupported()) throw new Error('Este navegador no admite avisos push.');
  if (needsInstallForPush()) throw new Error('En iPhone, primero instala la app en la pantalla de inicio y ábrela desde allí.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('No se concedió el permiso de notificaciones.');
  const reg = await navigator.serviceWorker.ready;
  const key = keyBytes(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();
  // Si la suscripción existente usa otra clave (se cambiaron las claves VAPID), se renueva.
  const current = sub?.options?.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
  if (sub && current && (current.length !== key.length || current.some((b, i) => b !== key[i]))) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const j = sub.toJSON();
  localStorage.setItem(PUSH_FLAG, '1');
  return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth };
}

export async function unsubscribePush() {
  localStorage.removeItem(PUSH_FLAG);
  const sub = await currentPushSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  return endpoint;
}
