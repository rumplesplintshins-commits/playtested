-- Admin-managed trust marker for testers approved to take part in future paid testing.
create table if not exists public.tester_verifications (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  verified_at timestamptz not null default now(),
  verified_by uuid references public.profiles(id) on delete set null,
  reason text not null default ''
);

alter table public.tester_verifications enable row level security;
revoke all on public.tester_verifications from anon, authenticated;
grant select on public.tester_verifications to authenticated;

drop policy if exists "Verified tester badges are visible to signed-in users" on public.tester_verifications;
create policy "Verified tester badges are visible to signed-in users"
  on public.tester_verifications for select to authenticated using (true);

insert into public.tester_verifications (user_id, verified_by, reason)
values
  ('1281af8d-0681-4f06-8cfa-9b045b39e883', '1281af8d-0681-4f06-8cfa-9b045b39e883', 'Playtested founder and administrator'),
  ('b854ddf4-4685-48af-8064-cc39776b6886', '1281af8d-0681-4f06-8cfa-9b045b39e883', 'Initial founder-approved tester'),
  ('b70a3439-faf3-45dc-9f62-a4eb49d4f6bc', '1281af8d-0681-4f06-8cfa-9b045b39e883', 'Initial founder-approved tester')
on conflict (user_id) do update
set reason = excluded.reason, verified_by = excluded.verified_by;


-- Extend the authorised feedback identity read model with the verified marker.
drop function if exists public.get_feedback_tester_identities(uuid[]);
create function public.get_feedback_tester_identities(p_test_ids uuid[])
returns table(test_id uuid, current_rank integer, is_verified_tester boolean)
language sql
stable
security definer
set search_path to ''
as $function$
  select f.test_id,
    case when coalesce(r.restricted, false) then null else f.current_rank end,
    case when coalesce(r.restricted, false) then false else v.user_id is not null end
  from public._m26_unrestricted_feedback_identities(p_test_ids) f
  left join public.community_game_tests t on t.id = f.test_id
  left join public.tester_privacy_restrictions r on r.tester_id = t.tester_id
  left join public.tester_verifications v on v.user_id = t.tester_id;
$function$;
revoke all on function public.get_feedback_tester_identities(uuid[]) from public, anon;
grant execute on function public.get_feedback_tester_identities(uuid[]) to authenticated;

notify pgrst, 'reload schema';
