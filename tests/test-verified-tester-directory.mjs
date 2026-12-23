import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("app/book-a-tester/page.tsx", "utf8");
const migration = readFileSync("supabase/migrations/20261223192000_verified_tester_directory_stats.sql", "utf8");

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

console.log("PASS: verified tester directory uses the database rank, counts accepted non-fixture free tests, avoids hard-coded zeroes, and keeps stats service-only.");
