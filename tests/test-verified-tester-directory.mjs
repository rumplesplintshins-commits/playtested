import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("app/book-a-tester/page.tsx", "utf8");
const migration = readFileSync("supabase/migrations/20261223192000_verified_tester_directory_stats.sql", "utf8");
const rankMigration = readFileSync("supabase/migrations/20261223193000_tester_rank_history_fixture_exclusions.sql", "utf8");

assert.match(page, /admin\.rpc\("get_verified_tester_directory_stats",\s*\{\s*p_tester_id:\s*user\.id\s*\}\)/);
assert.match(page, /admin\.rpc\("tester_rank",\s*\{\s*p_user:\s*user\.id\s*\}\)/);
assert.match(page, /testerRankPresentation\(typeof rankValue === "number" \? rankValue : null\)/);
assert.match(page, /\{freeTests \?\? "—"\}/);
assert.match(page, /\{paidTests \?\? "—"\}/);
assert.doesNotMatch(page, /<p className="text-2xl text-cyan-300">0<\/p>/, "Directory test counts must not be hard-coded to zero.");

assert.match(migration, /t\.status = 'reviewed'/);
assert.match(migration, /t\.review_outcome = 'accepted'/);
assert.match(migration, /_m26_legacy_fixture_hidden/);
assert.match(migration, /m26_test_listing\(t\.submission_id\)/);
assert.match(migration, /m26_test_listing\(c\.submission_id\)/);
assert.match(migration, /'paid_tests', 0/);
assert.match(migration, /revoke all on function public\.get_verified_tester_directory_stats\(uuid\)\s+from public, anon, authenticated/i);
assert.match(migration, /grant execute on function public\.get_verified_tester_directory_stats\(uuid\)\s+to service_role/i);

assert.match(rankMigration, /create or replace function public\.tester_rank/);
assert.match(rankMigration, /create or replace function public\.get_my_testing_progress/);
for (const source of [rankMigration.slice(0, rankMigration.indexOf("create or replace function public.get_my_testing_progress")), rankMigration.slice(rankMigration.indexOf("create or replace function public.get_my_testing_progress"))]) {
  assert.match(source, /_m26_legacy_fixture_hidden/);
  assert.match(source, /m26_test_listing/);
}
assert.match(rankMigration, /select o\.rank from playtested_studios\.tester_rank_overrides/, "Manual rank overrides remain authoritative.");


console.log("PASS: verified tester directory uses the database rank, counts accepted non-fixture free tests, avoids hard-coded zeroes, and keeps stats service-only.");
