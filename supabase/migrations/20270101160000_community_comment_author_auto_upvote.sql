begin;

-- Give every existing comment/reply its author's default +1 unless that
-- author has already expressed a vote. Preserve any explicit existing vote.
insert into public.community_comment_votes (comment_id, user_id, value)
select comment.id, comment.user_id, 1
from public.community_comments comment
where comment.user_id is not null
on conflict (comment_id, user_id) do nothing;

create or replace function public.auto_upvote_community_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.user_id is not null then
    insert into public.community_comment_votes (comment_id, user_id, value)
    values (new.id, new.user_id, 1)
    on conflict (comment_id, user_id) do nothing;
  end if;

  return new;
end;
$function$;

drop trigger if exists auto_upvote_community_comment on public.community_comments;
create trigger auto_upvote_community_comment
  after insert on public.community_comments
  for each row
  execute function public.auto_upvote_community_comment();

revoke all on function public.auto_upvote_community_comment() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
