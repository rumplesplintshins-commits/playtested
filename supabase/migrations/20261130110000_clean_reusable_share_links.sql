begin;

-- Do not offer public share destinations for beta fixtures that are intentionally
-- hidden from the public catalogue.
create or replace function public.get_share_context(p_kind text,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare key text;
begin
 key:=playtested_studios.listing_key(p_kind,p_id,false);
 if public.beta_fixture_hidden(p_id) then
  return jsonb_build_object('public_path',null,'campaigns','[]'::jsonb,'message','This demo listing is hidden and cannot be shared publicly.');
 end if;
 return jsonb_build_object(
  'public_path',public._share_public_path(key,p_kind,p_id),
  'campaigns',(
   select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'label',coalesce(c.release_label,c.title),'audience',c.audience) order by c.created_at desc),'[]')
   from public.community_playtests c
   where c.developer_id=coalesce(playtested_studios.shared_owner(p_kind,p_id,false),auth.uid())
    and c.status='open'
    and c.audience in ('both','playtested_testers','own_community')
    and c.published_at is not null
    and public._share_campaign_key(c.id)=key
    and not public.beta_fixture_hidden(c.id)
  )
 );
end;
$$;

-- Reuse the same link ID for the same platform + destination + campaign/build.
-- This keeps community URLs stable and preserves their existing event history.
create or replace function public.create_share_link(
 p_kind text,p_id uuid,p_source text,p_label text,p_medium text,p_destination text,p_campaign uuid default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 key text;gid uuid;existing_gid uuid;v_src text;v_medium text;v_campaign text;v_label text;v_build text;l public.engagement_links;
begin
 key:=public._share_owned_key(p_kind,p_id);
 if public.beta_fixture_hidden(p_id) or (p_campaign is not null and public.beta_fixture_hidden(p_campaign)) then
  raise exception 'This game or campaign is not available for public sharing';
 end if;
 if p_destination not in ('game','campaign','community') or p_destination is null then raise exception 'Select an internal destination';end if;
 if p_source is null or p_source!~'^[a-z0-9][a-z0-9_-]{0,63}$' or p_source~'[0-9]{7}' then raise exception 'Use a marketing source tag, not personal information';end if;v_src:=p_source;
 v_medium:=coalesce(nullif(p_medium,''),case when v_src in ('reddit','discord') then 'social' else 'referral' end);
 if v_medium!~'^[a-z0-9][a-z0-9_-]{0,63}$' or v_medium~'[0-9]{7}' then raise exception 'Invalid medium tag';end if;
 v_label:=btrim(coalesce(p_label,''));if length(v_label)>80 or v_label~* '@|https?:|[0-9]{7}' then raise exception 'Use a campaign label without personal information';end if;
 v_campaign:=left(trim(both '-' from regexp_replace(lower(v_label),'[^a-z0-9_-]+','-','g')),64);if v_campaign='' then v_campaign:='playtested';end if;
 if p_destination='game' then
  if p_campaign is not null or public._share_public_path(key,p_kind,p_id) is null then raise exception 'No existing public game page is available; choose an open Tester Hub campaign';end if;
 else
  select coalesce(release_label,title) into v_build
  from public.community_playtests
  where id=p_campaign and developer_id=coalesce(playtested_studios.shared_owner(p_kind,p_id,false),auth.uid())
   and status='open' and published_at is not null
   and ((p_destination='campaign' and audience in('both','playtested_testers'))or(p_destination='community' and audience in('both','own_community')))
   and public._share_campaign_key(id)=key
   and not public.beta_fixture_hidden(id);
  if not found then raise exception 'Select an open published campaign for this game and audience';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('share-game:'||key,0));
 insert into public.engagement_games(identity_key) values(key) on conflict(identity_key) do nothing;
 select id into gid from public.engagement_games where identity_key=key;
 insert into public.engagement_aliases(kind,source_id,game_id) values(p_kind,p_id,gid) on conflict do nothing;
 select game_id into existing_gid from public.engagement_aliases where kind=p_kind and source_id=p_id;
 if existing_gid<>gid then raise exception 'Game identity needs reconciliation';end if;

 select * into l
 from public.engagement_links
 where game_id=gid and owner_id=auth.uid() and source=v_src and destination=p_destination
  and campaign_id is not distinct from p_campaign
 order by created_at desc
 limit 1
 for update;

 if found then
  update public.engagement_links
  set kind=p_kind,source_id=p_id,medium=v_medium,campaign=v_campaign,label=v_label,
   snapshot=jsonb_build_object(
    'source',v_src,'medium',v_medium,'campaign',v_campaign,'label',v_label,'destination',p_destination,
    'build',v_build,'campaign_id',p_campaign,
    'audience',(select audience from public.community_playtests where id=p_campaign),
    'build_key',(select md5(jsonb_build_array(access_link,release_label,published_at)::text) from public.community_playtests where id=p_campaign)
   )
  where id=l.id
  returning * into l;
 else
  insert into public.engagement_links(game_id,owner_id,kind,source_id,campaign_id,source,medium,campaign,label,destination,snapshot)
  values(gid,auth.uid(),p_kind,p_id,p_campaign,v_src,v_medium,v_campaign,v_label,p_destination,jsonb_build_object(
   'source',v_src,'medium',v_medium,'campaign',v_campaign,'label',v_label,'destination',p_destination,
   'build',v_build,'campaign_id',p_campaign,
   'audience',(select audience from public.community_playtests where id=p_campaign),
   'build_key',(select md5(jsonb_build_array(access_link,release_label,published_at)::text) from public.community_playtests where id=p_campaign)
  )) returning * into l;
 end if;
 return jsonb_build_object('id',l.id,'source',v_src,'medium',v_medium,'campaign',v_campaign,'label',v_label,'destination',p_destination,'build',v_build);
end;
$$;

revoke all on function public.get_share_context(text,uuid),public.create_share_link(text,uuid,text,text,text,text,uuid) from public,anon;
grant execute on function public.get_share_context(text,uuid),public.create_share_link(text,uuid,text,text,text,text,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
