import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  "supabase/migrations/20261217200000_streamer_referral_xp_25.sql",
  "utf8"
);
const progressMigration = await readFile(
  "supabase/migrations/20261217210000_featured_streamer_public_progress.sql",
  "utf8"
);
const accessMigration = await readFile(
  "supabase/migrations/20261217220000_featured_streamer_progress_access_control.sql",
  "utf8"
);
const progressComponent = await readFile("app/components/FeaturedStreamerProgress.tsx", "utf8");

assert.match(
  migration,
  /set xp_amount = 25[\s\S]*?where award_type = 'referred_registration'/,
  "Existing referral awards are raised to 25 XP"
);
assert.match(
  migration,
  /partner\.claimed_user_id,[\s\S]*?25,[\s\S]*?'referred_registration'/,
  "Future recruited registrations award 25 XP"
);
assert.match(
  migration,
  /revoke all on function public\._award_streamer_referral_signup\(\)[\s\S]*?from public, anon, authenticated/i,
  "The trigger function remains non-callable by client roles"
);
assert.doesNotMatch(
  migration,
  /featured_welcome[\s\S]*?set xp_amount/,
  "The 50 XP welcome award is not changed"
);

assert.match(
  progressMigration,
  /create or replace function public\.get_featured_streamer_progress\(p_slug text\)/i,
  "Progress is queried for a specific streamer"
);
assert.match(
  accessMigration,
  /r\.is_admin or s\.claimed_user_id = r\.user_id/i,
  "Only the claimed streamer or an administrator can read the XP"
);
assert.match(
  accessMigration,
  /p\.role = 'admin'/i,
  "Administrator access is checked against the admin role"
);
assert.match(
  accessMigration,
  /r\.user_id is not null/i,
  "Anonymous requests cannot read streamer progress"
);
assert.match(
  accessMigration,
  /revoke all on function public\.get_featured_streamer_progress\(text\)[\s\S]*?from public, anon, authenticated/i,
  "The old public and anonymous execute grants are removed"
);
assert.match(
  accessMigration,
  /grant execute on function public\.get_featured_streamer_progress\(text\)[\s\S]*?to authenticated, service_role/i,
  "Only authenticated users and trusted service operations can execute the progress RPC"
);
assert.doesNotMatch(
  accessMigration,
  /grant execute on function public\.get_featured_streamer_progress\(text\)[\s\S]*?to anon/i,
  "Anonymous users are not granted progress access"
);
assert.match(
  progressComponent,
  /rpc\("get_featured_streamer_progress",\{p_slug:slug\}\)/,
  "Each profile requests progress for its own slug"
);
console.log("PASS Featured Streamer referral awards and owner/admin-only XP access.");
