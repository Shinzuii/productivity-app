-- Lets a signed-in user delete their OWN account. Run once.
-- Their row in "saves" is removed too (on delete cascade).
-- "security definer" is needed because users cannot touch auth.users
-- directly. It is safe here only because it takes no input and can
-- only ever delete the caller (auth.uid()).
create or replace function public.delete_account()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = (select auth.uid());
$$;

revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
