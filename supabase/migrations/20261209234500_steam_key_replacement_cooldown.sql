begin;

-- A successful replacement starts a server-enforced 24-hour cooldown for
-- that unused slot. Initial key entry into an empty slot has no cooldown.
alter table playtested_studios.steam_campaign_keys
  add column if not exists replace_available_at timestamptz;

-- The RPC now returns the cooldown deadline to the developer UI.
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
    k.replace_available_at
  from generate_series(1, least(v_campaign.target_testers, 100)) as slots(slot_number)
  left join playtested_studios.steam_campaign_keys k
    on k.playtest_id = v_campaign.id
   and k.slot_number = slots.slot_number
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

  -- A cooldown also blocks removal, so removing and re-adding cannot bypass it.
  if v_existing.id is not null
     and v_existing.replace_available_at is not null
     and v_existing.replace_available_at > clock_timestamp() then
    raise exception 'This key was changed recently. You can replace or remove it again after %.',
      v_existing.replace_available_at;
  end if;

  -- NULL removes an unused key from this slot. Allocated keys are immutable.
  if p_key is null then
    delete from playtested_studios.steam_campaign_keys
    where id = v_existing.id
      and status = 'available';
    return;
  end if;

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
        key_fingerprint = v_fingerprint,
        replace_available_at = clock_timestamp() + interval '24 hours'
    where id = v_existing.id
      and status = 'available';
  else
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
