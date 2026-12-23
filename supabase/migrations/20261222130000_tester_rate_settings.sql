create table if not exists public.tester_rate_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rate_amount numeric(10,2) not null check (rate_amount > 0 and rate_amount <= 10000),
  currency text not null check (currency in ('GBP','USD','EUR','MXN','PHP')),
  updated_at timestamptz not null default now()
);

alter table public.tester_rate_settings enable row level security;

drop policy if exists "Initial verified tester can read own rate" on public.tester_rate_settings;
create policy "Initial verified tester can read own rate"
on public.tester_rate_settings for select to authenticated
using (
  auth.uid() = '1281af8d-0681-4f06-8cfa-9b045b39e883'::uuid
  and user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
);

drop policy if exists "Initial verified tester can insert own rate" on public.tester_rate_settings;
create policy "Initial verified tester can insert own rate"
on public.tester_rate_settings for insert to authenticated
with check (
  auth.uid() = '1281af8d-0681-4f06-8cfa-9b045b39e883'::uuid
  and user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
);

drop policy if exists "Initial verified tester can update own rate" on public.tester_rate_settings;
create policy "Initial verified tester can update own rate"
on public.tester_rate_settings for update to authenticated
using (
  auth.uid() = '1281af8d-0681-4f06-8cfa-9b045b39e883'::uuid
  and user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
)
with check (
  auth.uid() = '1281af8d-0681-4f06-8cfa-9b045b39e883'::uuid
  and user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
);
