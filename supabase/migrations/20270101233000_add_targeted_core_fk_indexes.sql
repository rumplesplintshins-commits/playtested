-- Add only the missing indexes on active user-owned tables and the comment parent FK.
-- These indexes support user-scoped reads and prevent full child-table scans during FK updates/deletes.
-- Existing leading-column indexes are deliberately left untouched.
CREATE INDEX IF NOT EXISTS game_submissions_developer_id_idx
  ON public.game_submissions (developer_id);

CREATE INDEX IF NOT EXISTS community_posts_user_id_idx
  ON public.community_posts (user_id);

CREATE INDEX IF NOT EXISTS community_comments_user_id_idx
  ON public.community_comments (user_id);

CREATE INDEX IF NOT EXISTS community_comments_parent_post_fk_idx
  ON public.community_comments (parent_comment_id, post_id);

CREATE INDEX IF NOT EXISTS community_votes_user_id_idx
  ON public.community_votes (user_id);

CREATE INDEX IF NOT EXISTS community_comment_votes_user_id_idx
  ON public.community_comment_votes (user_id);

CREATE INDEX IF NOT EXISTS community_post_reactions_user_id_idx
  ON public.community_post_reactions (user_id);
