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

create table if not exists public.members (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  household_id  uuid not null references public.households(id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 40),
  color         text not null default '#7c6cf0',
  created_at    timestamptz not null default now()
);
create index if not exists members_household_idx on public.members(household_id);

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

-- ---------------------------------------------------------------- updated_at automático

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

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
revoke all on public.households, public.members, public.tasks, public.task_items, public.reminders, public.payments from anon;
grant select, update on public.households, public.members to authenticated;
grant select, insert, update, delete on public.tasks, public.task_items, public.reminders, public.payments to authenticated;

alter table public.households enable row level security;
alter table public.members    enable row level security;
alter table public.tasks      enable row level security;
alter table public.task_items enable row level security;
alter table public.reminders  enable row level security;
alter table public.payments   enable row level security;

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
  foreach t in array array['tasks', 'task_items', 'reminders', 'payments'] loop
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

-- ---------------------------------------------------------------- Tiempo real
-- Publica los cambios para que lleguen al instante a los otros dispositivos.

do $$
declare t text;
begin
  foreach t in array array['households', 'members', 'tasks', 'task_items', 'reminders', 'payments'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;  -- ya estaba publicada
    end;
  end loop;
end $$;
