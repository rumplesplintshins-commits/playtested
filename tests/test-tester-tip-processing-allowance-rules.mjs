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
  "UK domestic published card pricing");
assert.throws(
  () => calculateAllowance(1000,99,rule("US","domestic",290,30,100)),
  /at least £1.00/,
  "the fee estimator must reject a Playtested fee below the retained-profit floor",
);
console.log("Tester-tip processing allowance configuration and UK/US/Canada fee estimate tests passed.");
