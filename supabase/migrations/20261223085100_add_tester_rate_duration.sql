alter table public.tester_rate_settings
  add column if not exists duration_minutes integer not null default 15;

alter table public.tester_rate_settings
  drop constraint if exists tester_rate_settings_duration_minutes_check;

alter table public.tester_rate_settings
  add constraint tester_rate_settings_duration_minutes_check
  check (duration_minutes in (15, 30, 45, 60));
