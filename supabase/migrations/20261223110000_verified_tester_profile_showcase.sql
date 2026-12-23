-- Verified tester profile showcase fields.
-- Each verified tester can manage their own profile; public developer listing
-- access will be added separately when the paid booking flow is released.

alter table public.tester_rate_settings
  add column if not exists sample_video_url text,
  add column if not exists trait_explorer integer not null default 5,
  add column if not exists trait_systems integer not null default 5,
  add column if not exists trait_reflexes integer not null default 5,
  add column if not exists trait_story integer not null default 5,
  add column if not exists trait_breaker integer not null default 5,
  add column if not exists trait_patience integer not null default 5;

alter table public.tester_rate_settings
  drop constraint if exists tester_rate_settings_trait_ratings_check;
alter table public.tester_rate_settings
  add constraint tester_rate_settings_trait_ratings_check check (
    trait_explorer between 1 and 10
    and trait_systems between 1 and 10
    and trait_reflexes between 1 and 10
    and trait_story between 1 and 10
    and trait_breaker between 1 and 10
    and trait_patience between 1 and 10
  );

alter table public.tester_rate_settings
  drop constraint if exists tester_rate_settings_sample_video_url_check;
alter table public.tester_rate_settings
  add constraint tester_rate_settings_sample_video_url_check check (
    sample_video_url is null
    or (
      char_length(sample_video_url) <= 2048
      and sample_video_url ~* '^https://(www\.)?(youtube\.com|youtu\.be)/'
    )
  );

-- Replace the founder-only policies with verified-tester ownership checks.
drop policy if exists "Initial verified tester can read own rate" on public.tester_rate_settings;
drop policy if exists "Initial verified tester can insert own rate" on public.tester_rate_settings;
drop policy if exists "Initial verified tester can update own rate" on public.tester_rate_settings;
drop policy if exists "Verified testers can read own rate settings" on public.tester_rate_settings;
drop policy if exists "Verified testers can insert own rate settings" on public.tester_rate_settings;
drop policy if exists "Verified testers can update own rate settings" on public.tester_rate_settings;

create policy "Verified testers can read own rate settings"
on public.tester_rate_settings for select to authenticated
using (
  user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
);

create policy "Verified testers can insert own rate settings"
on public.tester_rate_settings for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
);

create policy "Verified testers can update own rate settings"
on public.tester_rate_settings for update to authenticated
using (
  user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
)
with check (
  user_id = auth.uid()
  and exists (select 1 from public.tester_verifications tv where tv.user_id = auth.uid())
);

notify pgrst, 'reload schema';
