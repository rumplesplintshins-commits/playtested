import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../lib/tester-tips/ecb-fx.ts", import.meta.url), "utf8");
const checkoutRoute = await readFile(new URL("../app/api/tester-tips/sandbox/checkout/route.ts", import.meta.url), "utf8");
const auditMigration = await readFile(new URL("../supabase/migrations/20261216214924_tester_tip_sandbox_fx_quote_audit.sql", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = {};
new Function("exports", "require", js)(loaded, name => {
  if (name === "./currency.mjs") return {
    calculateMinimumRetainedMinorUnits: (currency, quote) =>
      Math.ceil(100 * quote.rate),
  };
  throw new Error("Unexpected import " + name);
});

const csv = [
  "KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE",
  "EXR.D.GBP.EUR.SP00.A,D,GBP,EUR,SP00,A,2026-12-15,0.875",
  "EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-15,1.17",
  "EXR.D.CAD.EUR.SP00.A,D,CAD,EUR,SP00,A,2026-12-15,1.61",
].join("\n");

const parsed = loaded.parseEcbDailyReferenceCsv(csv);
assert.equal(parsed.length, 3);
assert.equal(parsed.find(x => x.currency === "gbp")?.value, 0.875);

const fetchImpl = async url => {
  assert.match(String(url), /^https:\/\/data-api\.ecb\.europa\.eu\/service\/data\/EXR\//);
  return { ok: true, text: async () => csv };
};
const quotes = await loaded.fetchEcbTesterTipMinimumMarginQuotes({
  fetchImpl, now: new Date("2026-12-16T10:00:00.000Z"),
});
assert.equal(quotes.usd.source, "ECB_EXR_DAILY_REFERENCE_PLUS_500BPS");
assert.equal(quotes.usd.referenceDate, "2026-12-15");
assert.equal(quotes.usd.bufferBps, 500);
assert.ok(quotes.usd.rate > 1.17 / 0.875);
assert.ok(quotes.cad.rate > 1.61 / 0.875);
assert.ok(quotes.eur.rate > 1 / 0.875, "EUR is the ECB denominator currency and must be derived as 1 EUR per EUR");
assert.ok(await loaded.getMinimumRetainedMinorForCurrency("usd", {
  fetchImpl, now: new Date("2026-12-16T10:00:00.000Z"),
}) >= 100);

await assert.rejects(() => loaded.fetchEcbTesterTipMinimumMarginQuotes({
  fetchImpl: async () => ({ ok: false, text: async () => "" }),
  now: new Date("2026-12-16T10:00:00.000Z"),
}), /unavailable/);
await assert.rejects(() => loaded.fetchEcbTesterTipMinimumMarginQuotes({
  fetchImpl: async () => ({ ok: true, text: async () => csv.replaceAll("2026-12-15", "2026-12-01") }),
  now: new Date("2026-12-16T10:00:00.000Z"),
}), /stale/);
await assert.rejects(() => loaded.fetchEcbTesterTipMinimumMarginQuotes({
  fetchImpl: async () => ({ ok: true, text: async () => csv.split("\n").filter(line => !line.includes(",CAD,EUR,SP00,A,")).join("\n") }),
  now: new Date("2026-12-16T10:00:00.000Z"),
}), /complete/);
await assert.rejects(() => loaded.getMinimumRetainedMinorForCurrency("dkk", { fetchImpl }),
  /Unsupported/);

console.log("PASS ECB FX source: fixed ECB endpoint, cross-rate calculation, 5% safety buffer, freshness and fail-closed handling.");
