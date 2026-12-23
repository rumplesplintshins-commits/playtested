alter table public.tester_rate_settings
  drop constraint if exists tester_rate_settings_sample_video_url_check;

alter table public.tester_rate_settings
  add constraint tester_rate_settings_sample_video_url_check
  check (
    sample_video_url is null
    or (
      char_length(sample_video_url) <= 2048
      and (
        sample_video_url ~* '^https://(www[.]|m[.])?(youtube[.]com|youtu[.]be)/'
        or sample_video_url ~* '^https://drive[.]google[.]com/file/d/[A-Za-z0-9_-]{10,}/view/?([?][^[:space:]]*)?$'
        or sample_video_url ~* '^https://drive[.]google[.]com/open[?]id=[A-Za-z0-9_-]{10,}([&][^[:space:]]*)?$'
      )
    )
  );
