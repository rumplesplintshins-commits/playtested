-- Use the SECURITY DEFINER verification RPC in profile write policies.
-- Direct subqueries against tester_verifications fail for authenticated users
-- because that table is intentionally not directly readable by clients.
drop policy if exists "Verified testers can insert own rate settings" on public.tester_rate_settings;
create policy "Verified testers can insert own rate settings"
on public.tester_rate_settings for insert to authenticated
with check (
  user_id = auth.uid()
  and public.get_my_verified_tester_status()
);

drop policy if exists "Verified testers can update own rate settings" on public.tester_rate_settings;
create policy "Verified testers can update own rate settings"
on public.tester_rate_settings for update to authenticated
using (
  user_id = auth.uid()
  and public.get_my_verified_tester_status()
)
with check (
  user_id = auth.uid()
  and public.get_my_verified_tester_status()
);

notify pgrst, 'reload schema';
