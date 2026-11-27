-- =============================================================================
-- Nosotras — programación de los avisos push (ejecutar DESPUÉS de desplegar las funciones)
-- Supabase → SQL Editor → pega este archivo → reemplaza los 2 valores marcados → Run.
-- Llama a la función `daily-digest` cada hora; ella decide a qué hogar le toca según su hora.
-- Re-ejecutable: actualiza los valores si ya existían.
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  v_url    text := 'https://TU-PROYECTO.supabase.co';   -- ← 1) Project URL (sin / al final)
  v_secret text := 'PEGA-AQUI-TU-CRON_SECRET';           -- ← 2) el mismo valor que pusiste en CRON_SECRET
  v_id uuid;
begin
  if v_url like '%TU-PROYECTO%' or v_secret like 'PEGA-AQUI%' then
    raise exception 'Reemplaza la URL del proyecto y el CRON_SECRET antes de ejecutar';
  end if;
  select id into v_id from vault.secrets where name = 'nosotras_project_url';
  if v_id is null then perform vault.create_secret(v_url, 'nosotras_project_url');
  else perform vault.update_secret(v_id, v_url); end if;
  select id into v_id from vault.secrets where name = 'nosotras_cron_secret';
  if v_id is null then perform vault.create_secret(v_secret, 'nosotras_cron_secret');
  else perform vault.update_secret(v_id, v_secret); end if;
end $$;

-- Minuto 5 de cada hora (UTC). Si ya existía con este nombre, se reemplaza.
select cron.schedule(
  'nosotras-avisos',
  '5 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'nosotras_project_url') || '/functions/v1/daily-digest',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'nosotras_cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Limpieza mensual del registro de avisos (conserva 60 días).
select cron.schedule('nosotras-limpieza', '0 4 1 * *',
  $$ delete from public.notification_log where day < current_date - 60 $$);

-- Para revisar ejecuciones:  select * from cron.job_run_details order by start_time desc limit 20;
-- Para ver respuestas HTTP:  select * from net._http_response order by created desc limit 20;
