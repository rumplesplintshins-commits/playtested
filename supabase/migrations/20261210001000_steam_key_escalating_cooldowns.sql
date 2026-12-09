begin;

-- Escalate cooldowns for each campaign slot each time its change limit is reached:
-- 1h, 2h, 5h, 10h, then 24h (maximum). The level persists after cooldown expiry.
alter table playtested_studios.steam_campaign_key_slot_controls
  add column if not exists cooldown_level integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'steam_campaign_key_slot_controls_cooldown_level_check'
      and conrelid = 'playtested_studios.steam_campaign_key_slot_controls'::regclass
  ) then
    alter table playtested_studios.steam_campaign_key_slot_controls
      add constraint steam_campaign_key_slot_controls_cooldown_level_check
      check (cooldown_level between 0 and 5);
  end if;
end;
$$;

-- Existing active one-hour cooldowns count as the first rung of the ladder.
update playtested_studios.steam_campaign_key_slot_controls
set cooldown_level = greatest(cooldown_level, 1)
where replace_available_at > clock_timestamp();

-- Return the current cooldown duration to the developer UI without exposing keys.
drop function if exists public.get_my_steam_campaign_key_slots(uuid);

create function public.get_my_steam_campaign_key_slots(p_playtest_id uuid)
returns table(
  slot_number integer,
  has_key boolean,
  assigned boolean,
  revealed boolean,
  assigned_at timestamptz,
  replace_available_at timestamptz,
  cooldown_hours integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.community_playtests;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;

  select c.* into v_campaign
  from public.community_playtests c
  where c.id = p_playtest_id
    and c.developer_id = auth.uid();

  if not found then
    raise exception 'Campaign not found or not owned.' using errcode = '42501';
  end if;

  if v_campaign.access_type not in ('steam_demo','steam_game') then
    return;
  end if;

  return query
  select
    slots.slot_number,
    k.id is not null,
    coalesce(k.status = 'assigned', false),
    k.revealed_at is not null,
    k.assigned_at,
    controls.replace_available_at,
    case coalesce(controls.cooldown_level, 0)
      when 0 then 0
      when 1 then 1
      when 2 then 2
      when 3 then 5
      when 4 then 10
      else 24
    end
  from generate_series(1, least(v_campaign.target_testers, 100)) as slots(slot_number)
  left join playtested_studios.steam_campaign_keys k
    on k.playtest_id = v_campaign.id
   and k.slot_number = slots.slot_number
  left join playtested_studios.steam_campaign_key_slot_controls controls
    on controls.playtest_id = v_campaign.id
   and controls.slot_number = slots.slot_number
  order by slots.slot_number;
end;
$$;

revoke all on function public.get_my_steam_campaign_key_slots(uuid) from public, anon;
grant execute on function public.get_my_steam_campaign_key_slots(uuid) to authenticated;

create or replace function public.update_my_steam_campaign_key(
  p_playtest_id uuid,
  p_slot_number integer,
  p_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.community_playtests;
  v_existing playtested_studios.steam_campaign_keys;
  v_control playtested_studios.steam_campaign_key_slot_controls;
  v_has_control boolean := false;
  v_secret text;
  v_key text;
  v_fingerprint bytea;
  v_now timestamptz := clock_timestamp();
  v_change_count integer := 0;
  v_window_started_at timestamptz;
  v_cooldown_level integer := 0;
  v_cooldown_hours integer;
  v_next_change timestamptz;
  v_action_counts boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;

  if p_slot_number is null or p_slot_number < 1 or p_slot_number > 100 then
    raise exception 'Invalid Steam key slot.';
  end if;

  -- Serialize key changes with other key changes and tester allocation.
  select c.* into v_campaign
  from public.community_playtests c
  where c.id = p_playtest_id
    and c.developer_id = auth.uid()
  for update;

  if not found then
    raise exception 'Campaign not found or not owned.' using errcode = '42501';
  end if;

  if v_campaign.status = 'closed' then
    raise exception 'Steam keys cannot be changed on a closed campaign.';
  end if;

  if v_campaign.access_type not in ('steam_demo','steam_game') then
    raise exception 'Steam keys can only be managed for Steam campaigns.';
  end if;

  if p_slot_number > v_campaign.target_testers then
    raise exception 'That slot is outside the campaign tester capacity.';
  end if;

  select k.* into v_existing
  from playtested_studios.steam_campaign_keys k
  where k.playtest_id = p_playtest_id
    and k.slot_number = p_slot_number
  for update;

  if v_existing.id is not null and (
    v_existing.status <> 'available'
    or v_existing.assigned_test_id is not null
    or v_existing.assigned_tester_id is not null
    or v_existing.assigned_at is not null
  ) then
    raise exception 'This Steam key has already been allocated and can no longer be changed.';
  end if;

  select controls.* into v_control
  from playtested_studios.steam_campaign_key_slot_controls controls
  where controls.playtest_id = p_playtest_id
    and controls.slot_number = p_slot_number
  for update;

  v_has_control := found;

  if v_has_control then
    v_cooldown_level := coalesce(v_control.cooldown_level, 0);

    if v_control.replace_available_at is not null
       and v_control.replace_available_at > v_now then
      raise exception 'This slot has reached its change limit. You can add, replace or remove a key again after %.',
        v_control.replace_available_at;
    end if;

    -- Reset the two-change allowance after the cooldown, but retain the
    -- escalation level so the next limit hit receives a longer cooldown.
    if v_control.replace_available_at is not null
       and v_control.replace_available_at <= v_now then
      update playtested_studios.steam_campaign_key_slot_controls
      set replace_available_at = null,
          change_count = 0,
          change_window_started_at = null
      where playtest_id = p_playtest_id
        and slot_number = p_slot_number;
      v_control.change_count := 0;
      v_control.change_window_started_at := null;
      v_control.replace_available_at := null;
    end if;

    v_change_count := coalesce(v_control.change_count, 0);
    v_window_started_at := v_control.change_window_started_at;
  end if;

  -- Removing a saved key. A no-op remove on an empty slot does not count.
  if p_key is null then
    if v_existing.id is null then
      return;
    end if;

    delete from playtested_studios.steam_campaign_keys
    where id = v_existing.id
      and status = 'available';

    v_action_counts := true;
  else
    v_key := upper(regexp_replace(btrim(p_key), '\\s+', '', 'g'));
    if v_key !~ '^[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}$' then
      raise exception 'Each Steam key must use the standard XXXXX-XXXXX-XXXXX format.';
    end if;

    select decrypted_secret into v_secret
    from vault.decrypted_secrets
    where name = 'playtested_steam_key_encryption';

    if v_secret is null then
      raise exception 'Steam key encryption is not configured.';
    end if;

    v_fingerprint := extensions.digest(v_key, 'sha256');

    if v_existing.id is not null then
      if v_existing.key_fingerprint = v_fingerprint then
        raise exception 'That is already the key stored in this slot.';
      end if;

      update playtested_studios.steam_campaign_keys
      set key_ciphertext = extensions.pgp_sym_encrypt(
            v_key, v_secret, 'cipher-algo=aes256,compress-algo=0'
          ),
          key_fingerprint = v_fingerprint
      where id = v_existing.id
        and status = 'available';

      v_action_counts := true;
    else
      -- First-ever entry into an empty slot is not counted. Re-adding a key
      -- to a slot with prior change history does count.
      insert into playtested_studios.steam_campaign_keys(
        playtest_id, slot_number, key_ciphertext, key_fingerprint
      )
      values (
        p_playtest_id,
        p_slot_number,
        extensions.pgp_sym_encrypt(
          v_key, v_secret, 'cipher-algo=aes256,compress-algo=0'
        ),
        v_fingerprint
      );

      v_action_counts := v_has_control;
    end if;
  end if;

  if v_action_counts then
    if v_window_started_at is null
       or v_window_started_at <= v_now - interval '24 hours' then
      v_change_count := 1;
      v_window_started_at := v_now;
    else
      v_change_count := v_change_count + 1;
    end if;

    if v_change_count >= 2 then
      -- Escalate each time the developer reaches the two-change limit.
      v_cooldown_level := least(v_cooldown_level + 1, 5);
      v_cooldown_hours := case v_cooldown_level
        when 1 then 1
        when 2 then 2
        when 3 then 5
        when 4 then 10
        else 24
      end;
      v_next_change := v_now + make_interval(hours => v_cooldown_hours);

      insert into playtested_studios.steam_campaign_key_slot_controls(
        playtest_id, slot_number, replace_available_at,
        change_count, change_window_started_at, cooldown_level
      ) values (
        p_playtest_id, p_slot_number, v_next_change, 0, v_next_change,
        v_cooldown_level
      )
      on conflict (playtest_id, slot_number)
      do update set
        replace_available_at = excluded.replace_available_at,
        change_count = 0,
        change_window_started_at = excluded.change_window_started_at,
        cooldown_level = excluded.cooldown_level;
    else
      insert into playtested_studios.steam_campaign_key_slot_controls(
        playtest_id, slot_number, replace_available_at,
        change_count, change_window_started_at, cooldown_level
      ) values (
        p_playtest_id, p_slot_number, null, v_change_count, v_window_started_at,
        v_cooldown_level
      )
      on conflict (playtest_id, slot_number)
      do update set
        replace_available_at = null,
        change_count = excluded.change_count,
        change_window_started_at = excluded.change_window_started_at;
    end if;
  end if;
exception
  when unique_violation then
    raise exception 'That Steam key is already stored in another campaign slot.';
end;
$$;

revoke all on function public.update_my_steam_campaign_key(uuid, integer, text) from public, anon;
grant execute on function public.update_my_steam_campaign_key(uuid, integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
