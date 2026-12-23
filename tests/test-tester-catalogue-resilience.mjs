import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import vm from "node:vm";

function loadTypeScriptModule(path) {
  const source = fs.readFileSync(path, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports });
  return exports;
}

const { loadTesterCatalogue } = loadTypeScriptModule("lib/tester-game-catalogue.ts");
const { sortTesterGamesOldestFirst } = loadTypeScriptModule("lib/tester-game-order.ts");

// A healthy primary discovery response must not trigger the fallback.
let fallbackCalls = 0;
const primaryRows = [{ submission_id: "primary", published_at: "2026-11-01T00:00:00Z" }];
const primaryResult = await loadTesterCatalogue(
  async () => ({ data: primaryRows, error: null }),
  async () => {
    fallbackCalls += 1;
    return { data: [], error: null };
  },
);
assert.deepEqual(primaryResult.data, primaryRows);
assert.equal(fallbackCalls, 0);

// Timeouts and RPC errors use the independent fallback, retaining card metadata.
const fallbackRows = [
  { submission_id: "older", published_at: "2026-11-01T00:00:00Z", platform: "PC" },
  { submission_id: "newer", published_at: "2026-11-02T00:00:00Z", platform: "Steam" },
];
const recovered = await loadTesterCatalogue(
  async () => ({ data: null, error: new Error("57014 statement timeout") }),
  async () => {
    fallbackCalls += 1;
    return { data: fallbackRows, error: null };
  },
);
assert.equal(fallbackCalls, 1);
assert.deepEqual(recovered.data, fallbackRows);
assert.equal(recovered.data[0].published_at, "2026-11-01T00:00:00Z");
assert.equal(recovered.data[0].platform, "PC");

// Malformed responses and thrown primary requests also fall back.
let malformedFallbackCalls = 0;
const malformed = await loadTesterCatalogue(
  async () => ({ data: { unexpected: true }, error: null }),
  async () => {
    malformedFallbackCalls += 1;
    return { data: fallbackRows, error: null };
  },
);
assert.equal(malformedFallbackCalls, 1);
assert.deepEqual(malformed.data, fallbackRows);

let thrownFallbackCalls = 0;
const thrown = await loadTesterCatalogue(
  async () => { throw new Error("network failure"); },
  async () => {
    thrownFallbackCalls += 1;
    return { data: fallbackRows, error: null };
  },
);
assert.equal(thrownFallbackCalls, 1);
assert.deepEqual(thrown.data, fallbackRows);

// Oldest-first publication order is deterministic, non-mutating and stable
// for equal timestamps. Undated and malformed dates sort last.
const original = [
  { submission_id: "newer", published_at: "2026-11-02T00:00:00Z" },
  { submission_id: "tie-b", published_at: "2026-11-01T00:00:00Z" },
  { submission_id: "undated", published_at: null },
  { submission_id: "tie-a", published_at: "2026-11-01T00:00:00Z" },
  { submission_id: "invalid-date", published_at: "not-a-date" },
  { submission_id: "older", published_at: "2026-10-31T00:00:00Z" },
];
const sorted = sortTesterGamesOldestFirst(original);
assert.deepEqual(
  sorted.map((game) => game.submission_id),
  ["older", "tie-a", "tie-b", "newer", "invalid-date", "undated"],
);
assert.deepEqual(original.map((game) => game.submission_id), [
  "newer", "tie-b", "undated", "tie-a", "invalid-date", "older",
]);

// Guard all three production paths: initial load, background refresh and
// post-claim reload must share the same tested failover implementation.
const page = fs.readFileSync("app/tester/page.tsx", "utf8");
assert.equal(page.split("loadTesterCatalogue(").length - 1, 3);
assert.equal(page.split("get_discoverable_community_test_games_fallback").length - 1, 3);
assert.doesNotMatch(page, /get_available_community_test_games/);

// Keep the database-side contract alongside the client recovery tests.
const migration = fs.readFileSync(
  "supabase/migrations/20261223234721_tester_discovery_resilient_fallback.sql",
  "utf8",
);
assert.ok(migration.includes("CREATE OR REPLACE FUNCTION private.tester_discovery_catalogue_fallback"));
assert.match(migration, /'published_at'/);
assert.match(migration, /'platform'/);
assert.ok(migration.includes("ORDER BY") && migration.includes("NULLS LAST"));
assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public.get_discoverable_community_test_games_fallback() TO authenticated"));
assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.get_discoverable_community_test_games_fallback() FROM PUBLIC, anon, service_role"));

console.log("PASS: Tester Hub primary/fallback recovery, thrown and malformed requests, publication metadata, oldest-first ordering, authenticated-only SQL contract and all three catalogue call paths.");
