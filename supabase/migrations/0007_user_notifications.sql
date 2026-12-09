-- Caixa de avisos dentro do app (INV-NOT-01 a 03).
-- Apenas o servidor (service_role) gera avisos via notify_user().
-- O usuário autenticado só lê os próprios avisos e atualiza apenas a coluna read_at.
create table if not exists public.user_notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z0-9_]{1,32}$'),
  payload    jsonb not null default '{}' check (pg_column_size(payload) <= 2048),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);

create index if not exists user_notifications_user_idx on public.user_notifications (user_id, created_at desc);

alter table public.user_notifications enable row level security;

drop policy if exists user_notifications_select on public.user_notifications;
create policy user_notifications_select on public.user_notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_notifications_update on public.user_notifications;
create policy user_notifications_update on public.user_notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.user_notifications from anon;
grant select, update (read_at) on public.user_notifications to authenticated;
grant all on public.user_notifications to service_role;

create or replace function public.notify_user(
  target_user uuid,
  notice_kind text,
  notice_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  delete from public.user_notifications
   where user_id = target_user
     and created_at < now() - interval '90 days';

  insert into public.user_notifications (user_id, kind, payload)
  values (target_user, notice_kind, notice_payload);
end;
$$;

revoke all on function public.notify_user(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.notify_user(uuid, text, jsonb) to service_role;
