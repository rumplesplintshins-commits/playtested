-- Keep verification records private; expose only the caller's own badge state.
drop policy if exists "Verified tester badges are visible to signed-in users" on public.tester_verifications;
revoke all on public.tester_verifications from anon, authenticated;

create or replace function public.get_my_verified_tester_status()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.tester_verifications v
    where v.user_id = (select auth.uid())
  );
$function$;

revoke all on function public.get_my_verified_tester_status() from public, anon;
grant execute on function public.get_my_verified_tester_status() to authenticated;
notify pgrst, 'reload schema';
