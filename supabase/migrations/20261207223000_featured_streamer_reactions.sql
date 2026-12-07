begin;

create table if not exists public.m27_featured_streamer_reactions (
  id uuid primary key default gen_random_uuid(),
  streamer_slug text not null references public.m27_streamer_partners(slug) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 8 and emoji !~ '[[:space:]]'),
  created_at timestamptz not null default now(),
  constraint m27_featured_streamer_reactions_one_per_emoji unique (streamer_slug, user_id, emoji)
);

create index if not exists m27_featured_streamer_reactions_streamer_idx
  on public.m27_featured_streamer_reactions (streamer_slug, emoji);

alter table public.m27_featured_streamer_reactions enable row level security;
revoke all on public.m27_featured_streamer_reactions from public, anon, authenticated;

create or replace function public.get_featured_streamer_reactions(p_slug text)
returns table (emoji text, reaction_count bigint, reacted_by_me boolean)
language sql
stable
security definer
set search_path = ''
as $function$
  select r.emoji, count(*)::bigint,
    coalesce(bool_or(r.user_id = auth.uid()), false)
  from public.m27_featured_streamer_reactions r
  join public.m27_streamer_partners s on s.slug = r.streamer_slug and s.active
  where r.streamer_slug = lower(btrim(p_slug))
  group by r.emoji
  order by count(*) desc, r.emoji asc;
$function$;

revoke all on function public.get_featured_streamer_reactions(text) from public;
grant execute on function public.get_featured_streamer_reactions(text) to anon, authenticated;

create or replace function public.toggle_featured_streamer_reaction(p_slug text, p_emoji text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_emoji text := btrim(coalesce(p_emoji, ''));
  v_deleted uuid;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Log in to react to this streamer.';
  end if;
  if v_emoji = '' or char_length(v_emoji) > 8 or v_emoji ~ '[[:space:]]' then
    raise exception 'Choose a valid emoji.';
  end if;

  perform 1 from public.m27_streamer_partners
    where slug = v_slug and active
    for update;
  if not found then
    raise exception 'Featured streamer not found.';
  end if;

  delete from public.m27_featured_streamer_reactions
    where streamer_slug = v_slug and user_id = auth.uid() and emoji = v_emoji
    returning id into v_deleted;

  if v_deleted is not null then
    return 'removed';
  end if;

  select count(*)::integer into v_count
    from public.m27_featured_streamer_reactions
    where streamer_slug = v_slug and user_id = auth.uid();

  if v_count >= 3 then
    raise exception 'You can add up to 3 reactions for this streamer.';
  end if;

  insert into public.m27_featured_streamer_reactions (streamer_slug, user_id, emoji)
    values (v_slug, auth.uid(), v_emoji)
    on conflict (streamer_slug, user_id, emoji) do nothing;

  return 'added';
end;
$function$;

revoke all on function public.toggle_featured_streamer_reaction(text, text) from public, anon;
grant execute on function public.toggle_featured_streamer_reaction(text, text) to authenticated;

commit;
