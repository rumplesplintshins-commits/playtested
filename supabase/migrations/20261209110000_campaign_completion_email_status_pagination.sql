begin;

-- Paginate the campaign completion email admin history in the database.
-- Keep the existing no-argument RPC intact for any existing internal callers.
create or replace function public.get_campaign_completion_email_status_page(
  p_limit integer default 10,
  p_offset integer default 0
) returns table(
  campaign_id uuid,
  campaign_title text,
  developer_id uuid,
  status text,
  attempt_count integer,
  created_at timestamptz,
  attempted_at timestamptz,
  sent_at timestamptz,
  last_error text,
  total_count bigint
)
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin') then
    raise exception 'Administrator access required.' using errcode='42501';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'Page size must be between 1 and 50.' using errcode='22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Page offset must not be negative.' using errcode='22023';
  end if;

  return query
    with matching as (
      select e.campaign_id,c.title as campaign_title,e.developer_id,e.status,e.attempt_count,
        e.created_at,e.attempted_at,e.sent_at,e.last_error
      from public.campaign_completion_emails e
      join public.community_playtests c on c.id=e.campaign_id
    ),
    page_rows as (
      select m.* from matching m
      order by
        case m.status when 'failed' then 0 when 'unknown' then 1 when 'pending' then 2
          when 'retry' then 3 when 'sending' then 4 else 5 end,
        m.created_at desc
      limit p_limit offset p_offset
    ),
    total as (select count(*)::bigint as total_count from matching)
    select p.campaign_id,p.campaign_title,p.developer_id,p.status,p.attempt_count,
      p.created_at,p.attempted_at,p.sent_at,p.last_error,t.total_count
    from total t left join page_rows p on true;
end;
$$;

revoke all on function public.get_campaign_completion_email_status_page(integer,integer) from public,anon;
grant execute on function public.get_campaign_completion_email_status_page(integer,integer) to authenticated;

notify pgrst,'reload schema';
commit;
