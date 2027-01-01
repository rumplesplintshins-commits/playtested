import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const migration = readFileSync(
  fileURLToPath(new URL("../supabase/migrations/20270101233000_add_targeted_core_fk_indexes.sql", import.meta.url)),
  "utf8"
);

const expected = [
  "game_submissions_developer_id_idx",
  "community_posts_user_id_idx",
  "community_comments_user_id_idx",
  "community_comments_parent_post_fk_idx",
  "community_votes_user_id_idx",
  "community_comment_votes_user_id_idx",
  "community_post_reactions_user_id_idx",
];

for (const index of expected) {
  assert.match(migration, new RegExp("CREATE INDEX IF NOT EXISTS " + index));
}

assert.equal((migration.match(/CREATE INDEX IF NOT EXISTS/g) ?? []).length, expected.length,
  "Only the seven reviewed, missing core indexes should be added.");
console.log("PASS targeted core foreign-key indexes are explicit and non-duplicative.");
