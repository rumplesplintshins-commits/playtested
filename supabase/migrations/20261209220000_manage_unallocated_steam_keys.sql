begin;

-- Developers can inspect slot state and replace/remove only keys that have
-- not been allocated. Plaintext keys are never returned to the developer UI.
create or replace function public.get_my_steam_campaign_key_slots(p_playtest_id uuid)
returns table(
  slot_number integer,
  has_key boolean,
  assigned boolean,
  revealed boolean,
  assigned_at timestamptz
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
    k.assigned_at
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
    update playtested_studios.steam_campaign_keys
    set key_ciphertext = extensions.pgp_sym_encrypt(
          v_key, v_secret, 'cipher-algo=aes256,compress-algo=0'
        ),
        key_fingerprint = v_fingerprint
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

-- Use the same campaign-row lock for tester allocation and developer key edits.
-- If either operation is in progress, the other waits and then rechecks the slot.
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

  perform 1
  from public.community_playtests c
  where c.id = v_playtest_id
  for update;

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

notify pgrst, 'reload schema';
commit;
