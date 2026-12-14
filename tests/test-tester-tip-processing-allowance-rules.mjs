import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL(
  "../supabase/migrations/20261213170000_tester_tip_processing_allowance_rules.sql", import.meta.url,
), "utf8");
const db = new PGlite();
await db.exec(`
  CREATE SCHEMA playtested_studios;
  CREATE ROLE anon;
  CREATE ROLE authenticated;
  CREATE ROLE service_role;
`);
await db.exec(migration);

const empty = await db.query(
  "SELECT count(*)::integer AS count FROM playtested_studios.tester_tip_processing_allowance_rules WHERE enabled",
);
assert.equal(Number(empty.rows[0].count), 0, "No processing rate may be enabled by default.");

await db.query(`
  INSERT INTO playtested_studios.tester_tip_processing_allowance_rules
    (payout_country,charge_currency,card_origin,processing_rate_bps,processing_fixed_pence,
     fx_rate_bps,fx_fixed_pence,enabled,verification_reference)
  VALUES ('GB','gbp','domestic',150,20,0,0,true,'Stripe connected-account pricing confirmation')
`);
const exact = await db.query(
  "SELECT * FROM public.tester_tip_get_processing_allowance_rule('gb','GBP','DOMESTIC')",
);
assert.equal(exact.rows.length, 1);
assert.equal(exact.rows[0].enabled, true);
assert.ok(exact.rows[0].id, "The exact matched rule identity must be returned for the checkout ledger snapshot.");
assert.equal(Number(exact.rows[0].processing_rate_bps), 150);
assert.equal(Number(exact.rows[0].processing_fixed_pence), 20);

const wrongOrigin = await db.query(
  "SELECT * FROM public.tester_tip_get_processing_allowance_rule('GB','gbp','international')",
);
assert.equal(wrongOrigin.rows.length, 0, "A different card-origin corridor must not inherit another rate.");
const unknownOrigin = await db.query(
  "SELECT * FROM public.tester_tip_get_processing_allowance_rule('GB','gbp','unknown')",
);
assert.equal(unknownOrigin.rows.length, 0, "Unknown card origin must have its own explicit conservative rule.");

await assert.rejects(
  db.query(`
    INSERT INTO playtested_studios.tester_tip_processing_allowance_rules
      (payout_country,charge_currency,card_origin,processing_rate_bps,enabled)
    VALUES ('US','usd','domestic',300,true)
  `),
  /check constraint/i,
  "A rate cannot be enabled without a verification reference.",
);

const privileges = await db.query(`
  SELECT
    has_table_privilege('anon','playtested_studios.tester_tip_processing_allowance_rules','SELECT') AS anon_select,
    has_function_privilege('service_role','public.tester_tip_get_processing_allowance_rule(text,text,text)','EXECUTE') AS service_exec,
    has_function_privilege('anon','public.tester_tip_get_processing_allowance_rule(text,text,text)','EXECUTE') AS anon_exec
`);
assert.equal(privileges.rows[0].anon_select, false);
assert.equal(privileges.rows[0].service_exec, true);
assert.equal(privileges.rows[0].anon_exec, false);

await db.close();

// Verify that the fee estimator calculates a separate, grossed-up developer
// allowance using each payout-country/card-origin corridor. The estimate
// includes processing plus currency conversion and is rounded up to pence.
async function loadTypeScript(path, requires = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = {};
  new Function("exports", "require", js)(loaded, name => {
    if (Object.hasOwn(requires, name)) return requires[name];
    throw new Error("Unexpected import: " + name);
  });
  return loaded;
}
const feeMath = await loadTypeScript("../lib/tester-tips/processing-fee.ts");
const allowanceMath = await loadTypeScript("../lib/tester-tips/processing-allowance.ts", {
  "@/lib/tester-tips/processing-fee": feeMath,
});
const calculateAllowance = allowanceMath.calculateTesterTipProcessingAllowancePence;
const rule = (payout_country, card_origin, processing_rate_bps, processing_fixed_pence, fx_rate_bps) => ({
  payout_country, charge_currency:"gbp", card_origin,
  processing_rate_bps, processing_fixed_pence, fx_rate_bps, fx_fixed_pence:0,
  enabled:true, verification_reference:"Stripe published pricing",
});
assert.equal(calculateAllowance(1000,150,rule("US","domestic",290,30,100)),78,
  "US domestic 2.9% + $0.30 processing plus 1% currency conversion");
assert.equal(calculateAllowance(1000,150,rule("US","international",440,30,100)),98,
  "US international 1.5% card surcharge plus 1% currency conversion");
assert.equal(calculateAllowance(1000,150,rule("CA","domestic",290,25,200)),86,
  "Canadian domestic 2.9% + C$0.30 plus 2% currency conversion");
assert.equal(calculateAllowance(1000,150,rule("CA","international",370,25,200)),97,
  "Canadian international card surcharge plus 2% currency conversion");
assert.equal(calculateAllowance(1000,150,rule("GB","domestic",280,20,0)),54,
  "UK domestic conservative premium-card pricing");

// Tip tiers: £5, £10, £15, £20, £25 and £30. Platform fee schedule is
// £1.50, £1.50, £2.50, £2.75, £3.00 and £3.50 respectively.
const tiers = [
  { tip:500, platform:150 },
  { tip:1000, platform:150 },
  { tip:1500, platform:250 },
  { tip:2000, platform:275 },
  { tip:2500, platform:300 },
  { tip:3000, platform:350 },
];
const corridors = [
  { name:"UK domestic", pricing:rule("GB","domestic",280,20,0), expected:[40,54,71,87,102,118] },
  { name:"UK EEA", pricing:rule("GB","eea",250,20,0), expected:[38,50,66,79,93,107] },
  { name:"UK international", pricing:rule("GB","international",315,20,0), expected:[42,59,78,95,112,130] },
  { name:"US domestic", pricing:rule("US","domestic",290,30,100), expected:[58,78,103,124,145,168] },
  { name:"US international", pricing:rule("US","international",440,30,100), expected:[69,98,132,162,192,223] },
  { name:"Canada domestic", pricing:rule("CA","domestic",290,25,200), expected:[60,86,117,144,171,199] },
  { name:"Canada international", pricing:rule("CA","international",370,25,200), expected:[66,97,133,165,196,230] },
];
for (const corridor of corridors) {
  const actual = tiers.map(tier => calculateAllowance(tier.tip,tier.platform,corridor.pricing));
  assert.deepEqual(actual,corridor.expected.map(value=>value),
    corridor.name + " grossed-up allowance across all six tip tiers");
}
assert.throws(
  () => calculateAllowance(1000,99,rule("US","domestic",290,30,100)),
  /at least £1.00/,
  "the fee estimator must reject a Playtested fee below the retained-profit floor",
);

const sandboxDb = new PGlite();
await sandboxDb.exec(`
  CREATE SCHEMA playtested_studios;
  CREATE ROLE anon;
  CREATE ROLE authenticated;
  CREATE ROLE service_role;
  CREATE TABLE playtested_studios.tester_tip_processing_allowance_rules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payout_country char(2) NOT NULL,
    charge_currency char(3) NOT NULL,
    card_origin text NOT NULL,
    processing_rate_bps integer NOT NULL,
    processing_fixed_pence integer NOT NULL DEFAULT 0,
    fx_rate_bps integer NOT NULL DEFAULT 0,
    fx_fixed_pence integer NOT NULL DEFAULT 0,
    enabled boolean NOT NULL DEFAULT false,
    verification_reference text,
    verification_notes text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (payout_country,charge_currency,card_origin)
  );
  CREATE TABLE playtested_studios.tester_tip_sandbox_ledger (
    id uuid PRIMARY KEY,
    stripe_livemode boolean NOT NULL DEFAULT false,
    processing_reconciliation_status text,
    actual_processing_fee_pence integer,
    actual_fx_fee_pence integer,
    updated_at timestamptz
  );
`);
const sandboxMigration = await readFile(new URL(
  "../supabase/migrations/20261214210000_tester_tip_fee_currency_and_profit_floor.sql", import.meta.url,
), "utf8");
await sandboxDb.exec(sandboxMigration);
const sandboxRows = await sandboxDb.query(`
  SELECT payout_country,enabled,verification_reference
  FROM playtested_studios.tester_tip_processing_allowance_rules
  WHERE payout_country IN ('US','CA')
`);
assert.equal(sandboxRows.rows.length, 4);
assert.ok(sandboxRows.rows.every(row => row.enabled === false));
assert.ok(sandboxRows.rows.every(row => String(row.verification_reference).startsWith("SANDBOX_ONLY:")));
await sandboxDb.close();

console.log("Tester-tip processing allowance configuration and UK/US/Canada sandbox estimate tests passed.");
