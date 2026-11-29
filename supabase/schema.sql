-- =============================================================================
-- Nosotras — esquema de base de datos para Supabase
-- Cómo usarlo: Supabase → SQL Editor → New query → pega TODO este archivo → Run.
-- Se puede ejecutar más de una vez sin romper nada (idempotente).
-- =============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- Tablas

create table if not exists public.households (
  id           uuid primary key default gen_random_uuid(),
  name         text not null default 'Nuestro hogar',
  invite_code  text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  currency     text not null default 'COP',
  created_at   timestamptz not null default now()
);
-- Columnas agregadas en la versión 2 (avisos push, calendario, plantillas por país)
alter table public.households add column if not exists timezone       text not null default 'America/Bogota';
alter table public.households add column if not exists notify_hour    smallint not null default 7 check (notify_hour between 0 and 23);
alter table public.households add column if not exists country        text not null default 'CO';
alter table public.households add column if not exists calendar_token text not null unique default replace(gen_random_uuid()::text, '-', '');

create table if not exists public.members (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  household_id  uuid not null references public.households(id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 40),
  color         text not null default '#7c6cf0',
  created_at    timestamptz not null default now()
);
create index if not exists members_household_idx on public.members(household_id);
alter table public.members add column if not exists push_daily  boolean not null default true;   -- aviso diario
alter table public.members add column if not exists push_weekly boolean not null default true;   -- resumen de los domingos

create table if not exists public.tasks (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 140),
  description   text not null default '',
  priority      text not null default 'media' check (priority in ('alta', 'media', 'baja')),
  status        text not null default 'pendiente' check (status in ('pendiente', 'en_curso', 'hecha')),
  assignee_id   uuid references public.members(user_id) on delete set null,  -- null = ambas
  due_date      date,
  category      text,
  created_by    uuid default auth.uid(),
  completed_by  uuid,
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists tasks_household_idx on public.tasks(household_id);
-- Tareas recurrentes: al completarla se crea la siguiente (spawned_task_id permite deshacerlo)
alter table public.tasks add column if not exists recurrence text not null default 'none';
alter table public.tasks add column if not exists anchor_day smallint;
alter table public.tasks add column if not exists spawned_task_id uuid;
do $$ begin
  alter table public.tasks add constraint tasks_recurrence_check
    check (recurrence in ('none', 'weekly', 'biweekly', 'monthly', 'bimonthly', 'quarterly', 'semiannual', 'yearly'));
exception when duplicate_object then null; end $$;

create table if not exists public.task_items (           -- pasos (checklist) y notas de cada tarea
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  task_id       uuid not null references public.tasks(id) on delete cascade,
  kind          text not null check (kind in ('paso', 'nota')),
  content       text not null check (char_length(content) between 1 and 1000),
  done          boolean not null default false,
  author_id     uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists task_items_task_idx on public.task_items(task_id);
create index if not exists task_items_household_idx on public.task_items(household_id);

create table if not exists public.reminders (             -- pagos, impuestos, obligaciones, mantenimientos
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 120),
  category      text not null default 'otro',
  amount        numeric(14, 2) check (amount is null or amount >= 0),
  due_date      date not null,                             -- próximo vencimiento
  anchor_day    smallint check (anchor_day between 1 and 31),
  recurrence    text not null default 'monthly'
                check (recurrence in ('none', 'weekly', 'biweekly', 'monthly', 'bimonthly', 'quarterly', 'semiannual', 'yearly')),
  notice_days   smallint not null default 3 check (notice_days between 0 and 365),
  assignee_id   uuid references public.members(user_id) on delete set null,  -- null = ambas
  notes         text not null default '',
  active        boolean not null default true,
  last_paid_on  date,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists reminders_household_idx on public.reminders(household_id);

create table if not exists public.payments (              -- historial de pagos
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  reminder_id   uuid not null references public.reminders(id) on delete cascade,
  amount        numeric(14, 2) check (amount is null or amount >= 0),
  paid_on       date not null default current_date,
  due_date      date,                                      -- periodo (vencimiento) que se pagó
  note          text,
  paid_by       uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists payments_reminder_idx on public.payments(reminder_id);
create index if not exists payments_household_idx on public.payments(household_id);

create table if not exists public.shopping_items (       -- lista de compras compartida
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 120),
  done          boolean not null default false,
  added_by      uuid default auth.uid(),
  done_by       uuid,
  done_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists shopping_household_idx on public.shopping_items(household_id);

create table if not exists public.push_subscriptions (   -- un registro por dispositivo con avisos activos
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  household_id  uuid not null references public.households(id) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  user_agent    text,
  created_at    timestamptz not null default now()
);
create index if not exists push_household_idx on public.push_subscriptions(household_id);

create table if not exists public.notification_log (     -- evita enviar el mismo aviso dos veces
  household_id  uuid not null references public.households(id) on delete cascade,
  user_id       uuid not null,
  kind          text not null,
  day           date not null,
  sent_at       timestamptz not null default now(),
  primary key (user_id, kind, day)
);

-- ---------------------------------------------------------------- updated_at automático

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists tasks_touch on public.tasks;
create trigger tasks_touch before update on public.tasks for each row execute function public.touch_updated_at();
drop trigger if exists reminders_touch on public.reminders;
create trigger reminders_touch before update on public.reminders for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- Seguridad (RLS)
-- Cada persona solo ve y modifica los datos de SU hogar.

create or replace function public.my_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.members where user_id = auth.uid()
$$;
revoke all on function public.my_household() from public, anon;
grant execute on function public.my_household() to authenticated;

-- Permisos explícitos solo para usuarias con sesión (las filas visibles las limita RLS).
revoke all on public.households, public.members, public.tasks, public.task_items, public.reminders, public.payments,
  public.shopping_items, public.push_subscriptions, public.notification_log from anon;
revoke all on public.notification_log from authenticated;                 -- solo lo usa el servidor
grant select, update on public.households, public.members to authenticated;
grant select, insert, update, delete on public.tasks, public.task_items, public.reminders, public.payments, public.shopping_items to authenticated;
grant select, delete on public.push_subscriptions to authenticated;          -- se crean vía función segura

alter table public.households enable row level security;
alter table public.members    enable row level security;
alter table public.tasks      enable row level security;
alter table public.task_items enable row level security;
alter table public.reminders  enable row level security;
alter table public.payments   enable row level security;
alter table public.shopping_items     enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_log   enable row level security;  -- sin políticas: inaccesible desde la app

drop policy if exists "push: propias" on public.push_subscriptions;
create policy "push: propias" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "hogar: ver" on public.households;
create policy "hogar: ver" on public.households for select to authenticated using (id = public.my_household());
drop policy if exists "hogar: editar" on public.households;
create policy "hogar: editar" on public.households for update to authenticated
  using (id = public.my_household()) with check (id = public.my_household());

drop policy if exists "miembros: ver" on public.members;
create policy "miembros: ver" on public.members for select to authenticated using (household_id = public.my_household());
drop policy if exists "miembros: editar perfil propio" on public.members;
create policy "miembros: editar perfil propio" on public.members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and household_id = public.my_household());

do $$
declare t text;
begin
  foreach t in array array['tasks', 'task_items', 'reminders', 'payments', 'shopping_items'] loop
    execute format('drop policy if exists "hogar: todo" on public.%I', t);
    execute format('create policy "hogar: todo" on public.%I for all to authenticated
                    using (household_id = public.my_household())
                    with check (household_id = public.my_household())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- Crear hogar / unirse

create or replace function public.create_household(p_name text, p_display_name text, p_color text default '#7c6cf0')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'Ya perteneces a un hogar'; end if;
  if coalesce(trim(p_display_name), '') = '' then raise exception 'Escribe tu nombre'; end if;
  insert into households(name) values (coalesce(nullif(trim(p_name), ''), 'Nuestro hogar')) returning id into v_id;
  insert into members(user_id, household_id, display_name, color) values (auth.uid(), v_id, trim(p_display_name), coalesce(p_color, '#7c6cf0'));
  return v_id;
end $$;

-- Máximo 2 personas por hogar: si el código se filtra después de que ambas se unieron, nadie más puede entrar.
create or replace function public.join_household(p_code text, p_display_name text, p_color text default '#e8798f')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'Ya perteneces a un hogar'; end if;
  if coalesce(trim(p_display_name), '') = '' then raise exception 'Escribe tu nombre'; end if;
  select id into v_id from households where invite_code = upper(trim(p_code));
  if v_id is null then raise exception 'Código de invitación no válido'; end if;
  if (select count(*) from members where household_id = v_id) >= 2 then raise exception 'Este hogar ya está completo'; end if;
  insert into members(user_id, household_id, display_name, color) values (auth.uid(), v_id, trim(p_display_name), coalesce(p_color, '#e8798f'));
  return v_id;
end $$;

revoke all on function public.create_household(text, text, text) from public, anon;
revoke all on function public.join_household(text, text, text) from public, anon;
grant execute on function public.create_household(text, text, text) to authenticated;
grant execute on function public.join_household(text, text, text) to authenticated;

-- ---------------------------------------------------------------- Avisos push y calendario

-- Guarda (o reasigna) la suscripción push de este dispositivo a la usuaria actual.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_h uuid := public.my_household();
begin
  if auth.uid() is null or v_h is null then raise exception 'Debes pertenecer a un hogar'; end if;
  if p_endpoint !~ '^https://' then raise exception 'Suscripción no válida'; end if;
  insert into push_subscriptions(user_id, household_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), v_h, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set user_id = excluded.user_id, household_id = excluded.household_id,
    p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

-- Genera un enlace de calendario nuevo (invalida el anterior).
create or replace function public.rotate_calendar_token() returns text
language plpgsql security definer set search_path = public as $$
declare v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  if public.my_household() is null then raise exception 'Debes pertenecer a un hogar'; end if;
  update households set calendar_token = v_token where id = public.my_household();
  return v_token;
end $$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.rotate_calendar_token() from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.rotate_calendar_token() to authenticated;

-- ---------------------------------------------------------------- Tiempo real
-- Publica los cambios para que lleguen al instante a los otros dispositivos.

do $$
declare t text;
begin
  foreach t in array array['households', 'members', 'tasks', 'task_items', 'reminders', 'payments', 'shopping_items'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;  -- ya estaba publicada
    end;
  end loop;
end $$;
