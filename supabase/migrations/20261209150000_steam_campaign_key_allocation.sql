begin;

create extension if not exists pgcrypto with schema extensions;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'playtested_steam_key_encryption') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'playtested_steam_key_encryption',
      'Encryption key for private Playtested campaign Steam product keys'
    );
  end if;
end;
$$;

create table if not exists playtested_studios.steam_campaign_keys (
  id uuid primary key default gen_random_uuid(),
  playtest_id uuid not null references public.community_playtests(id) on delete cascade,
  slot_number integer not null check (slot_number between 1 and 100),
  key_ciphertext bytea not null,
  key_fingerprint bytea not null unique,
  status text not null default 'available' check (status in ('available','assigned')),
  assigned_test_id uuid unique references public.community_game_tests(id) on delete set null,
  assigned_tester_id uuid references auth.users(id) on delete set null,
  assigned_at timestamptz,
  revealed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(playtest_id, slot_number),
  check (
    (status = 'available' and assigned_test_id is null and assigned_tester_id is null and assigned_at is null)
    or
    (status = 'assigned' and assigned_at is not null)
  )
);

alter table playtested_studios.steam_campaign_keys enable row level security;
revoke all on playtested_studios.steam_campaign_keys from public, anon, authenticated;

create index if not exists steam_campaign_keys_available_idx
  on playtested_studios.steam_campaign_keys(playtest_id, slot_number)
  where status = 'available';

-- A tester can retain only one key per campaign, even if they cancel and
-- later create a new test record. The key is transferred to the new test,
-- never returned to the available pool.
create unique index if not exists steam_campaign_keys_one_per_tester_campaign
  on playtested_studios.steam_campaign_keys(playtest_id, assigned_tester_id)
  where status = 'assigned' and assigned_tester_id is not null;

create or replace function public.create_community_playtest_with_steam_keys(
  p_imported_game_id uuid,
  p_approved_game_id uuid,
  p_submission_id uuid,
  p_access_link text,
  p_access_type text,
  p_instructions text,
  p_focus_areas text[],
  p_audience text,
  p_target_testers integer,
  p_estimated_minutes integer,
  p_release_label text,
  p_publish boolean,
  p_tester_tip_budget_available boolean,
  p_minimum_rank integer,
  p_testing_genre text,
  p_genre_restricted boolean,
  p_steam_keys text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_playtest_id uuid;
  v_secret text;
  v_key text;
  v_slot integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;
  if p_access_type not in ('steam_demo','steam_game') then
    raise exception 'Steam keys can only be added to Steam game or Steam demo campaigns.';
  end if;
  if p_steam_keys is null or cardinality(p_steam_keys) = 0 then
    raise exception 'Add at least one Steam key.';
  end if;
  if cardinality(p_steam_keys) > coalesce(p_target_testers, 0) then
    raise exception 'You cannot add more keys than the campaign has tester places.';
  end if;

  foreach v_key in array p_steam_keys loop
    v_key := upper(regexp_replace(btrim(coalesce(v_key,'')), '\s+', '', 'g'));
    if v_key !~ '^[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}$' then
      raise exception 'Each Steam key must use the standard XXXXX-XXXXX-XXXXX format.';
    end if;
    if exists (
      select 1 from unnest(p_steam_keys) as supplied(value)
      where upper(regexp_replace(btrim(supplied.value), '\s+', '', 'g')) = v_key
      group by upper(regexp_replace(btrim(supplied.value), '\s+', '', 'g'))
      having count(*) > 1
    ) then
      raise exception 'Each Steam key must be unique.';
    end if;
  end loop;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'playtested_steam_key_encryption';
  if v_secret is null then
    raise exception 'Steam key encryption is not configured.';
  end if;

  v_playtest_id := public.create_community_playtest(
    p_imported_game_id, p_approved_game_id, p_submission_id,
    p_access_link, p_access_type, p_instructions, p_focus_areas,
    p_audience, p_target_testers, p_estimated_minutes, p_release_label,
    p_publish, p_tester_tip_budget_available, p_minimum_rank,
    p_testing_genre, p_genre_restricted
  );

  foreach v_key in array p_steam_keys loop
    v_slot := v_slot + 1;
    v_key := upper(regexp_replace(btrim(v_key), '\s+', '', 'g'));
    insert into playtested_studios.steam_campaign_keys(
      playtest_id, slot_number, key_ciphertext, key_fingerprint
    ) values (
      v_playtest_id,
      v_slot,
      extensions.pgp_sym_encrypt(v_key, v_secret, 'cipher-algo=aes256,compress-algo=0'),
      extensions.digest(v_key, 'sha256')
    );
  end loop;

  return v_playtest_id;
end;
$$;

revoke all on function public.create_community_playtest_with_steam_keys(uuid,uuid,uuid,text,text,text,text[],text,integer,integer,text,boolean,boolean,integer,text,boolean,text[]) from public, anon;
grant execute on function public.create_community_playtest_with_steam_keys(uuid,uuid,uuid,text,text,text,text[],text,integer,integer,text,boolean,boolean,integer,text,boolean,text[]) to authenticated;

create or replace function public.start_community_game_test(p_test_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_playtest_id uuid;
  v_tester_id uuid;
  v_access_type text;
  v_key_id uuid;
begin
  perform public._lock_test_reservation(p_test_id);
  perform public._start_reserved_test(p_test_id);

  select t.playtest_id, t.tester_id, c.access_type
    into v_playtest_id, v_tester_id, v_access_type
  from public.community_game_tests t
  join public.community_playtests c on c.id = t.playtest_id
  where t.id = p_test_id
    and t.tester_id = auth.uid()
    and t.status = 'in_progress';

  if v_playtest_id is null or v_access_type not in ('steam_demo','steam_game') then
    return;
  end if;

  if exists (
    select 1 from playtested_studios.steam_campaign_keys
    where assigned_test_id = p_test_id and status = 'assigned'
  ) then
    return;
  end if;

  -- Reuse this tester's existing campaign key after cancellation/reclaim.
  -- Never allocate a second key to the same account for the same campaign.
  update playtested_studios.steam_campaign_keys
  set assigned_test_id = p_test_id,
      assigned_at = coalesce(assigned_at, clock_timestamp())
  where playtest_id = v_playtest_id
    and assigned_tester_id = v_tester_id
    and status = 'assigned';

  if found then
    return;
  end if;

  select id into v_key_id
  from playtested_studios.steam_campaign_keys
  where playtest_id = v_playtest_id
    and status = 'available'
  order by slot_number
  limit 1
  for update skip locked;

  if v_key_id is not null then
    update playtested_studios.steam_campaign_keys
    set status = 'assigned',
        assigned_test_id = p_test_id,
        assigned_tester_id = v_tester_id,
        assigned_at = clock_timestamp()
    where id = v_key_id
      and status = 'available';
  end if;
end;
$$;

revoke all on function public.start_community_game_test(uuid) from public, anon;
grant execute on function public.start_community_game_test(uuid) to authenticated;

create or replace function public.get_my_steam_access_key(p_test_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_key text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.community_game_tests t
    where t.id = p_test_id
      and t.tester_id = auth.uid()
      and t.status = 'in_progress'
  ) then
    raise exception 'Steam key is only available to the tester after testing has started.' using errcode = '42501';
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'playtested_steam_key_encryption';
  if v_secret is null then
    raise exception 'Steam key encryption is not configured.';
  end if;

  update playtested_studios.steam_campaign_keys
  set revealed_at = coalesce(revealed_at, clock_timestamp())
  where assigned_test_id = p_test_id
    and assigned_tester_id = auth.uid()
    and status = 'assigned'
  returning extensions.pgp_sym_decrypt(key_ciphertext, v_secret) into v_key;

  return v_key;
end;
$$;

revoke all on function public.get_my_steam_access_key(uuid) from public, anon;
grant execute on function public.get_my_steam_access_key(uuid) to authenticated;

commit;
