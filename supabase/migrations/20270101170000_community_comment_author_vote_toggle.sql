begin;

-- An author's vote is a default endorsement, not a way to downvote their
-- own comment. Normalise any legacy author -1 to zero.
delete from public.community_comment_votes vote
using public.community_comments comment
where vote.comment_id = comment.id
  and vote.user_id = comment.user_id
  and vote.value = -1;

create or replace function public.prevent_author_downvote_community_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.value = -1 and exists (
    select 1
    from public.community_comments comment
    where comment.id = new.comment_id
      and comment.user_id = new.user_id
  ) then
    raise exception 'Authors cannot downvote their own comments';
  end if;

  return new;
end;
$function$;

drop trigger if exists prevent_author_downvote_community_comment on public.community_comment_votes;
create trigger prevent_author_downvote_community_comment
  before insert or update of comment_id, user_id, value
  on public.community_comment_votes
  for each row
  execute function public.prevent_author_downvote_community_comment();

revoke all on function public.prevent_author_downvote_community_comment() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
