begin;

-- This is a narrowly scoped communications opt-out for the one campaign
-- that was administratively reopened to obtain additional independent reviews.
-- Future reopened campaigns default to normal developer communications.
alter table playtested_studios.admin_campaign_reopen_audits
  add column if not exists suppress_developer_communications boolean not null default false;

comment on column playtested_studios.admin_campaign_reopen_audits.suppress_developer_communications is
  'When true, suppress developer-facing feedback and campaign-completion notifications and emails for this campaign.';

do $$
begin
  if not exists (
    select 1
    from playtested_studios.admin_campaign_reopen_audits
    where campaign_id = '0268cdcc-8603-404c-ad5e-c37914248b37'::uuid
  ) then
    raise exception 'Expected MoxRiding reopen audit row was not found; refusing to change communications policy.';
  end if;

  update playtested_studios.admin_campaign_reopen_audits
  set suppress_developer_communications = true
  where campaign_id = '0268cdcc-8603-404c-ad5e-c37914248b37'::uuid;
end;
$$;

create or replace function public.process_campaign_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  campaign public.community_playtests%rowtype;
  accepted integer;
  v_href text;
  v_title text;
  game_id uuid;
  game_kind text;
begin
  if new.playtest_id is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('playtested:capacity:' || new.playtest_id::text, 0)
  );

  select * into campaign
  from public.community_playtests
  where id = new.playtest_id
  for update;

  if not found
    or campaign.completed_at is not null
    or campaign.status not in ('open', 'paused') then
    return new;
  end if;

  select count(*)::int into accepted
  from playtested_studios.independent_game_tests t
  where t.playtest_id = campaign.id
    and t.replacement_at is null
    and t.status = 'reviewed'
    and t.review_outcome = 'accepted';

  if coalesce(campaign.target_testers, 0) <= 0
    or accepted < campaign.target_testers then
    return new;
  end if;

  update public.community_playtests
  set status = 'closed', completed_at = clock_timestamp()
  where id = campaign.id;

  game_id := coalesce(campaign.submission_id, campaign.approved_game_id, campaign.imported_game_id);
  game_kind := case when campaign.imported_game_id is not null then 'imported' else 'submission' end;

  if game_kind = 'imported' then
    select title into v_title from public.imported_games where id = game_id;
  else
    select title into v_title from public.game_submissions where id = game_id;
  end if;

  v_title := left(coalesce(
    (select published->>'title' from public.listing_states
      where game_key = public._share_key(game_kind, game_id)),
    v_title,
    campaign.title,
    'your game'
  ), 100);

  v_href := public._campaign_my_games_href(campaign.id);

  -- An explicitly opted-out resumed campaign still completes and closes
  -- normally, but must not create a developer-facing completion notification.
  if not exists (
    select 1
    from playtested_studios.admin_campaign_reopen_audits a
    where a.campaign_id = campaign.id
      and a.suppress_developer_communications
  ) then
    perform public._create_notification(
      campaign.developer_id,
      'campaign_completed',
      'Playtest target reached',
      v_title || ' has reached its accepted-playtest target (' ||
        coalesce(campaign.target_testers, 0) || '). The round is complete.',
      v_href,
      'playtest',
      campaign.id,
      'campaign:completed:' || campaign.id::text
    );
  end if;

  return new;
end;
$function$;

create or replace function public.enqueue_campaign_completion_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  -- Suppression is checked against the campaign's explicit audit flag. It
  -- does not affect completion emails for ordinary campaigns.
  if old.completed_at is null
    and new.completed_at is not null
    and new.status = 'closed'
    and not exists (
      select 1
      from playtested_studios.admin_campaign_reopen_audits a
      where a.campaign_id = new.id
        and a.suppress_developer_communications
    ) then
    insert into public.campaign_completion_emails(campaign_id, developer_id)
    values (new.id, new.developer_id)
    on conflict (campaign_id) do nothing;
  end if;

  return new;
end;
$function$;

create or replace function public.notify_developer_feedback()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  campaign public.community_playtests;
  v_owner uuid;
  v_title text;
  v_link uuid;
  v_href text;
  game_kind text;
  game_id uuid;
  k text;
begin
  if new.status is distinct from 'reviewed'
    or new.review_outcome is distinct from 'accepted' then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and old.status = 'reviewed'
    and old.review_outcome = 'accepted' then
    return new;
  end if;

  if new.playtest_id is not null then
    select * into campaign
    from public.community_playtests
    where id = new.playtest_id;

    -- Do not reveal feedback approval activity to the developer for an
    -- administratively reopened campaign marked as communications-suppressed.
    if exists (
      select 1
      from playtested_studios.admin_campaign_reopen_audits a
      where a.campaign_id = campaign.id
        and a.suppress_developer_communications
    ) then
      return new;
    end if;

    v_owner := campaign.developer_id;

    select l.id into v_link
    from public.game_developer_links l
    where l.developer_id = v_owner
      and (
        (campaign.submission_id is not null and l.submission_id = campaign.submission_id)
        or (campaign.approved_game_id is not null and l.approved_game_id = campaign.approved_game_id)
        or (campaign.imported_game_id is not null and l.imported_game_id = campaign.imported_game_id)
      )
    order by l.id
    limit 1;

    if v_link is null and not exists (
      select 1
      from public.game_submissions g
      where g.id in (campaign.submission_id, campaign.approved_game_id)
        and g.developer_id = v_owner
    ) then
      return new;
    end if;

    game_id := coalesce(campaign.submission_id, campaign.approved_game_id, campaign.imported_game_id);
    game_kind := case when campaign.imported_game_id is not null then 'imported' else 'submission' end;

    if game_kind = 'imported' then
      select title into v_title from public.imported_games where id = game_id;
    else
      select title into v_title from public.game_submissions where id = game_id;
    end if;

    k := public._share_key(game_kind, game_id);
    select coalesce(
      (select published->>'title' from public.listing_states where game_key = k),
      v_title,
      campaign.title,
      'your game'
    ) into v_title;

    if v_link is not null then
      v_href := '/my-submissions?tab=games&game=' || v_link;
    else
      v_href := '/my-submissions?tab=submissions&game=' || game_id;
    end if;

    v_href := v_href || '&campaign=' || new.playtest_id;
  else
    select developer_id, title into v_owner, v_title
    from public.game_submissions
    where id = new.submission_id;

    v_href := '/my-submissions?tab=submissions&game=' || new.submission_id;
  end if;

  if v_owner is not null
    and exists (select 1 from public.profiles where id = v_owner) then
    perform public._create_notification(
      v_owner,
      'developer_feedback_received',
      'New playtest feedback approved',
      'New approved playtest feedback is available for ' ||
        left(coalesce(v_title, 'your game'), 100) ||
        '. View the results in your developer workspace.',
      v_href,
      'playtest',
      coalesce(new.playtest_id, new.submission_id),
      'developer:feedback:' || new.id
    );
  end if;

  return new;
end;
$function$;

create or replace function public.enqueue_developer_feedback_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  campaign public.community_playtests%rowtype;
  accepted integer;
  v_title text;
  v_game_id uuid;
  v_game_kind text;
begin
  if new.playtest_id is null
    or new.status is distinct from 'reviewed'
    or new.review_outcome is distinct from 'accepted'
    or new.replacement_at is not null then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and old.status = 'reviewed'
    and old.review_outcome = 'accepted'
    and old.replacement_at is null then
    return new;
  end if;

  -- Match the campaign completion trigger's lock so the final response is never
  -- queued as a progress email, regardless of trigger execution order.
  perform pg_advisory_xact_lock(
    hashtextextended('playtested:capacity:' || new.playtest_id::text, 0)
  );

  select * into campaign
  from public.community_playtests
  where id = new.playtest_id
  for update;

  if not found
    or campaign.target_testers <= 1
    or campaign.completed_at is not null
    or campaign.status not in ('open', 'paused')
    or exists (
      select 1
      from playtested_studios.admin_campaign_reopen_audits a
      where a.campaign_id = campaign.id
        and a.suppress_developer_communications
    ) then
    return new;
  end if;

  select count(*)::int into accepted
  from public.community_game_tests t
  where t.playtest_id = campaign.id
    and t.replacement_at is null
    and t.status = 'reviewed'
    and t.review_outcome = 'accepted';

  if accepted >= campaign.target_testers then
    return new;
  end if;

  v_game_id := coalesce(campaign.submission_id, campaign.approved_game_id, campaign.imported_game_id);
  v_game_kind := case when campaign.imported_game_id is not null then 'imported' else 'submission' end;

  if v_game_kind = 'imported' then
    select title into v_title from public.imported_games where id = v_game_id;
  else
    select title into v_title from public.game_submissions where id = v_game_id;
  end if;

  v_title := left(coalesce(
    (select published->>'title' from public.listing_states
      where game_key = public._share_key(v_game_kind, v_game_id)),
    v_title,
    campaign.title,
    'your game'
  ), 100);

  insert into public.developer_feedback_emails(
    test_id, campaign_id, developer_id, game_title, review_href
  )
  values (
    new.id, campaign.id, campaign.developer_id, v_title,
    public._campaign_my_games_href(campaign.id)
  )
  on conflict (test_id) do nothing;

  return new;
end;
$function$;

commit;
