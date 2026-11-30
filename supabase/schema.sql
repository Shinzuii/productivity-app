-- Run once in the Supabase SQL Editor.
-- One row per user holding their bosses and progress.
create table public.saves (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null,
  version    bigint not null default 1,   -- stops one device overwriting another
  updated_at timestamptz not null default now(),
  constraint saves_size check (octet_length(data::text) < 1000000)
);

-- Row Level Security: each signed-in user can only touch their own row
alter table public.saves enable row level security;

create policy "read own save" on public.saves
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own save" on public.saves
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "update own save" on public.saves
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Visitors who are not signed in get nothing
revoke all on public.saves from anon, authenticated;
grant select, insert, update on public.saves to authenticated;
