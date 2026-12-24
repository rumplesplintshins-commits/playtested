create or replace function public.notify_playtest_available()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_tester_id uuid;
  v_title text;
  v_genre_label text;
  v_build_label text;
begin
  if new.status is distinct from 'open'
     or new.audience not in ('playtested_testers', 'both')
  then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and old.status is not distinct from 'open'
     and old.audience is not distinct from new.audience
  then
    return new;
  end if;

  v_title := coalesce(nullif(btrim(new.title), ''), 'A game');
  v_genre_label := case
    when new.genre_restricted then nullif(btrim(new.testing_genre), '')
    else null
  end;
  v_build_label := coalesce(
    nullif(btrim(to_jsonb(new)->>'release_label'), ''),
    'the next build'
  );

  -- Notify testers who accepted a reservation for this campaign round.
  for v_tester_id in
    select distinct i.tester_id
    from public.tester_campaign_invitations i
    where i.campaign_id = new.id
      and i.campaign_round_id = new.campaign_round_id
      and i.status = 'accepted'
  loop
    perform public._create_notification(
      v_tester_id,
      'tester_playtest_available',
      v_title || ' is ready to test again!',
      'You have a reserved place in ' || v_build_label ||
        '. The developers have invited you to playtest again.',
      '/tester',
      'playtest',
      new.id,
      'playtest:returning:' || new.id::text ||
        ':tester:' || v_tester_id::text
    );
  end loop;

  -- Ordinary notifications remain unchanged, except reserved testers
  -- are excluded so they do not receive both messages.
  for v_tester_id in
    select p.id
    from public.profiles p
    where 'tester' = any(p.roles)
      and public.campaign_eligible(new.id, p.id)
      and not exists (
        select 1
        from public.tester_campaign_invitations i
        where i.campaign_id = new.id
          and i.campaign_round_id = new.campaign_round_id
          and i.tester_id = p.id
          and i.status = 'accepted'
      )
      and not exists (
        select 1
        from public.community_game_tests t
        where t.tester_id = p.id
          and t.status in ('claimed', 'in_progress')
      )
      and (
        select available
        from public.campaign_places(new.id)
      ) > 0
  loop
    perform public._create_notification(
      v_tester_id,
      'tester_playtest_available',
      case
        when v_genre_label is null then 'New playtest available'
        else 'New ' || v_genre_label || ' playtest available'
      end,
      v_title || ' is now looking for testers.',
      '/tester',
      'playtest',
      new.id,
      'playtest:available:' || new.id::text ||
        ':tester:' || v_tester_id::text
    );
  end loop;

  return new;
end;
$function$;
