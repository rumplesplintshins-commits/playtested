begin;

-- Keep per-slot cooldowns separate from key rows so Remove cannot be used
-- to erase the cooldown and immediately add/replace another key.
create table if not exists playtested_studios.steam_campaign_key_slot_controls (
  playtest_id uuid not null references public.community_playtests(id) on delete cascade,
  slot_number integer not null check (slot_number between 1 and 100),
  replace_available_at timestamptz not null,
  primary key (playtest_id, slot_number)
);

alter table playtested_studios.steam_campaign_key_slot_controls enable row level security;
revoke all on playtested_studios.steam_campaign_key_slot_controls from public, anon, authenticated;

-- Return the slot cooldown even when its key has been removed.
drop function if exists public.get_my_steam_campaign_key_slots(uuid);

create function public.get_my_steam_campaign_key_slots(p_playtest_id uuid)
returns table(
  slot_number integer,
  has_key boolean,
  assigned boolean,
  revealed boolean,
  assigned_at timestamptz,
  replace_available_at timestamptz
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
    controls.replace_available_at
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
  v_secret text;
  v_key text;
  v_fingerprint bytea;
  v_cooldown_until timestamptz;
  v_next_change timestamptz;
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

  if found and (
    v_existing.status <> 'available'
    or v_existing.assigned_test_id is not null
    or v_existing.assigned_tester_id is not null
    or v_existing.assigned_at is not null
  ) then
    raise exception 'This Steam key has already been allocated and can no longer be changed.';
  end if;

  select controls.replace_available_at into v_cooldown_until
  from playtested_studios.steam_campaign_key_slot_controls controls
  where controls.playtest_id = p_playtest_id
    and controls.slot_number = p_slot_number
  for update;

  if v_cooldown_until is not null and v_cooldown_until > clock_timestamp() then
    raise exception 'This slot was changed recently. You can add, replace or remove a key again after %.',
      v_cooldown_until;
  end if;

  -- Removing a saved key also starts cooldown, preventing remove/re-add bypass.
  if p_key is null then
    if v_existing.id is not null then
      delete from playtested_studios.steam_campaign_keys
      where id = v_existing.id
        and status = 'available';

      v_next_change := clock_timestamp() + interval '24 hours';
      insert into playtested_studios.steam_campaign_key_slot_controls(
        playtest_id, slot_number, replace_available_at
      ) values (
        p_playtest_id, p_slot_number, v_next_change
      )
      on conflict (playtest_id, slot_number)
      do update set replace_available_at = excluded.replace_available_at;
    end if;
    return;
  end if;

  v_key := upper(regexp_replace(btrim(p_key), '\s+', '', 'g'));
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

    v_next_change := clock_timestamp() + interval '24 hours';
    insert into playtested_studios.steam_campaign_key_slot_controls(
      playtest_id, slot_number, replace_available_at
    ) values (
      p_playtest_id, p_slot_number, v_next_change
    )
    on conflict (playtest_id, slot_number)
    do update set replace_available_at = excluded.replace_available_at;
  else
    -- First key entry into an empty slot is allowed without a cooldown.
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
