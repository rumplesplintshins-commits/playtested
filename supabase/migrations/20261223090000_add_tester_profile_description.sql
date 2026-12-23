alter table public.tester_rate_settings
  add column if not exists profile_description text;

alter table public.tester_rate_settings
  drop constraint if exists tester_rate_settings_profile_description_length_check;

alter table public.tester_rate_settings
  add constraint tester_rate_settings_profile_description_length_check
  check (profile_description is null or char_length(profile_description) <= 1000);
