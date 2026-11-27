// Calendario por suscripción: https://<proyecto>.supabase.co/functions/v1/calendar?token=XXXX
// Google Calendar, iPhone y Outlook lo consultan periódicamente y muestran los pagos y tareas.
// El token es secreto por hogar y se puede regenerar desde Ajustes si se comparte por error.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildICS } from '../_shared/ics.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!/^[a-f0-9]{32}$/.test(token)) return new Response('No encontrado', { status: 404 });

  const { data: household } = await admin.from('households').select('*').eq('calendar_token', token).maybeSingle();
  if (!household) return new Response('No encontrado', { status: 404 });

  const [reminders, tasks] = await Promise.all([
    admin.from('reminders').select('*').eq('household_id', household.id).eq('active', true),
    admin.from('tasks').select('*').eq('household_id', household.id).neq('status', 'hecha').not('due_date', 'is', null),
  ]);
  const ics = buildICS({ household, reminders: reminders.data ?? [], tasks: tasks.data ?? [] });
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="nosotras.ics"',
      'Cache-Control': 'private, max-age=900',
    },
  });
});
