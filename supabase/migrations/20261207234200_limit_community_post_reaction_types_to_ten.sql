create or replace function public.enforce_community_post_reaction_type_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  reaction_type_count integer;
begin
  -- Serialize additions to the same post so concurrent users cannot exceed the cap.
  perform pg_catalog.pg_advisory_xact_lock(new.post_id);

  if not exists (
    select 1
    from public.community_post_reactions r
    where r.post_id = new.post_id
      and r.emoji = new.emoji
  ) then
    select count(distinct r.emoji)::integer
      into reaction_type_count
    from public.community_post_reactions r
    where r.post_id = new.post_id;

    if reaction_type_count >= 10 then
      raise exception 'This post has reached the maximum of 10 different reaction emojis.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create trigger community_post_reactions_type_limit
before insert on public.community_post_reactions
for each row
execute function public.enforce_community_post_reaction_type_limit();
