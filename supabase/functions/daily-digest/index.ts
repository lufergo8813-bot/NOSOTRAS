// Función programada (cada hora): envía el aviso diario y, los domingos, el resumen semanal
// como notificación push, aunque la app esté cerrada. Cada hogar recibe los avisos a su hora
// configurada (Ajustes → Avisos), en su zona horaria.
//
// También admite { "test": true } desde la app (con la sesión de la usuaria) para enviar
// una notificación de prueba a sus propios dispositivos.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildDigests } from '../_shared/digest.js';
import { sendWebPush } from '../_shared/webpush.js';
import { addDaysISO, localParts } from '../_shared/utils.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const vapid = {
  publicKey: Deno.env.get('VAPID_PUBLIC_KEY')!,
  privateKey: Deno.env.get('VAPID_PRIVATE_KEY')!,
  subject: Deno.env.get('VAPID_SUBJECT') ?? 'mailto:avisos@example.com',
};
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

async function deliver(subs: Sub[], message: Record<string, unknown>) {
  let sent = 0;
  for (const s of subs) {
    try {
      const r = await sendWebPush(s, message, vapid, { topic: String(message.tag ?? '') });
      if (r.ok) sent++;
      else if (r.gone) await admin.from('push_subscriptions').delete().eq('id', s.id); // dispositivo desinstalado
      else console.warn('push rechazado', r.status, s.endpoint.slice(0, 60));
    } catch (e) {
      console.error('push error', e);
    }
  }
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (!vapid.publicKey || !vapid.privateKey) return json({ error: 'Faltan VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY' }, 500);
  const body = await req.json().catch(() => ({}));

  // ---- Prueba desde la app ----
  if (body.test) {
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: 'Sesión no válida' }, 401);
    const { data: subs } = await admin.from('push_subscriptions').select('*').eq('user_id', user.id);
    const sent = await deliver(subs ?? [], {
      title: '🔔 Avisos activados', body: 'Así te llegarán los recordatorios de Nosotras.', url: './#/ajustes', tag: 'nosotras-prueba',
    });
    return json({ sent, devices: subs?.length ?? 0 });
  }

  // ---- Ejecución programada ----
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return json({ error: 'No autorizado' }, 401);

  const now = new Date();
  const { data: households, error } = await admin.from('households').select('*');
  if (error) return json({ error: error.message }, 500);
  const report: Record<string, unknown>[] = [];

  for (const h of households ?? []) {
    const local = localParts(now, h.timezone || 'America/Bogota');
    if (!body.force && local.hour !== (h.notify_hour ?? 7)) continue;
    const weekAgo = addDaysISO(local.date, -8);

    const [members, tasks, reminders, payments, subs] = await Promise.all([
      admin.from('members').select('*').eq('household_id', h.id),
      admin.from('tasks').select('*').eq('household_id', h.id).or(`status.neq.hecha,completed_at.gte.${weekAgo}`),
      admin.from('reminders').select('*').eq('household_id', h.id).eq('active', true),
      admin.from('payments').select('*').eq('household_id', h.id).gte('paid_on', weekAgo),
      admin.from('push_subscriptions').select('*').eq('household_id', h.id),
    ]);

    const digests = buildDigests({
      household: h, members: members.data ?? [], tasks: tasks.data ?? [], reminders: reminders.data ?? [],
      payments: payments.data ?? [], today: local.date, weekday: local.weekday,
    });

    for (const d of digests) {
      // Evita duplicados si la función se ejecuta dos veces el mismo día.
      const { data: logged } = await admin.from('notification_log')
        .upsert({ household_id: h.id, user_id: d.user_id, kind: d.kind, day: local.date }, { onConflict: 'user_id,kind,day', ignoreDuplicates: true })
        .select();
      if (!logged?.length && !body.force) continue;
      const mine = (subs.data ?? []).filter((s: Sub) => s.user_id === d.user_id);
      const sent = await deliver(mine, d);
      report.push({ household: h.id, user: d.user_id, kind: d.kind, devices: mine.length, sent });
    }
  }
  return json({ ok: true, at: now.toISOString(), report });
});
