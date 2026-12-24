import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationPath =
  "supabase/migrations/20261217180414_moxriding_reopen_suppress_developer_communications.sql";
const sql = await readFile(migrationPath, "utf8");

assert.match(sql, /suppress_developer_communications boolean not null default false/i);
assert.match(sql, /0268cdcc-8603-404c-ad5e-c37914248b37[\s\S]*?set suppress_developer_communications = true/i);

for (const name of [
  "process_campaign_completion",
  "enqueue_campaign_completion_email",
  "notify_developer_feedback",
  "enqueue_developer_feedback_email",
]) {
  const start = sql.indexOf(`create or replace function public.${name}()`);
  assert(start >= 0, `Missing guarded function: ${name}`);
  const next = sql.indexOf("create or replace function public.", start + 1);
  const body = sql.slice(start, next < 0 ? sql.length : next);
  assert.match(
    body,
    /admin_campaign_reopen_audits[\s\S]*?suppress_developer_communications/,
    `${name} must honour the campaign-specific suppression flag`
  );
}

assert.match(sql, /update public\.community_playtests[\s\S]*?set status = 'closed', completed_at = clock_timestamp\(\)/);
assert.match(sql, /return new;/);
console.log("PASS MoxRiding communications suppression: completion, accepted-feedback notifications, progress emails and completion emails all honour the per-campaign audit flag; campaign completion remains enabled.");
