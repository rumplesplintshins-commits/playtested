import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { runInNewContext } from "node:vm";
import * as ts from "typescript";


async function loadTs(path, dependencies = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  runInNewContext(compiled, {
    module: loaded,
    exports: loaded.exports,
    require: name => {
      if (Object.hasOwn(dependencies, name)) return dependencies[name];
      throw new Error("Unexpected TypeScript dependency: " + name);
    },
  });
  return loaded.exports;
}

const feeHelpers = await loadTs("../lib/tester-tips/processing-fee.ts");
const allowanceHelpers = await loadTs("../lib/tester-tips/processing-allowance.ts", {
  "@/lib/tester-tips/processing-fee": feeHelpers,
});
const feeCalculator = await loadTs("../lib/tester-tips/fees.ts", {
  "@/lib/tester-tips/processing-fee": feeHelpers,
});
const calculatePlatformMargin = feeCalculator.calculateTesterTipFeePence;
const scaledFeeRules = [
  { rule_order:1, from_pence:0, to_pence:500, fee_type:"fixed", fee_value:90, description:"base margin" },
  { rule_order:2, from_pence:500, to_pence:1000, fee_type:"percentage", fee_value:200, description:"2% from £5 to £10" },
  { rule_order:3, from_pence:1000, to_pence:null, fee_type:"percentage", fee_value:100, description:"1% above £10" },
];
const calculateAllowance = allowanceHelpers.calculateTesterTipProcessingAllowancePence;
const supportedCountryHelpers = await loadTs("../lib/tester-tips/supported-countries.ts");
const cardOriginHelpers = await loadTs("../lib/tester-tips/card-origin.ts", {
  "@/lib/tester-tips/supported-countries": supportedCountryHelpers,
});
const getCardOrigin = cardOriginHelpers.getTesterTipCardOriginPricingGroup;

const verifiedUkRule = {
  payout_country: "GB", charge_currency: "gbp", settlement_currency: "gbp", card_origin: "unknown",
  processing_rate_bps: 315, processing_fixed_pence: 20,
  fx_rate_bps: 0, fx_fixed_pence: 0,
  enabled: true, verification_reference: "ACCOUNT_VERIFIED:2026-12-14:Stripe Connect support confirmation",
};
const ukAllowance = calculateAllowance(1000, 100, verifiedUkRule);
assert.equal(ukAllowance, 60,
  "the processing allowance must gross up for the percentage fee on its own Checkout line");
const ukFullCheckoutAmount = 1000 + 100 + ukAllowance;
assert.equal(ukFullCheckoutAmount, 1160);
assert.ok(ukAllowance >= Math.ceil(ukFullCheckoutAmount * 315 / 10000) + 20,
  "the allowance must cover Stripe's percentage and fixed fee on the full amount charged");

// The private GB domestic sandbox estimate deliberately uses the published
// premium-UK-card rate as a conservative ceiling. Standard UK cards have a
// lower published rate; any excess allowance is returned after Stripe reports
// the actual BalanceTransaction fee.
const ukDomesticPremiumCeiling = {
  ...verifiedUkRule,
  card_origin: "domestic",
  processing_rate_bps: 280,
  processing_fixed_pence: 20,
  fx_rate_bps: 0,
  fx_fixed_pence: 0,
};
const ukDomesticStandard = { ...ukDomesticPremiumCeiling, processing_rate_bps: 150 };
assert.equal(calculateAllowance(1000, 100, ukDomesticPremiumCeiling), 60,
  "a £10 UK domestic sandbox reward with a £1 platform fee should reserve 60p, rounded up from the 2.8% premium-card estimate");
assert.equal(calculateAllowance(1000, 100, ukDomesticStandard), 40,
  "the same £10 UK domestic payment at the standard 1.5% rate estimates 37p, rounded up to a 40p allowance");
const ukEeaCardRule = {
  ...ukDomesticPremiumCeiling,
  card_origin: "eea",
  processing_rate_bps: 250,
};
assert.equal(calculateAllowance(1000, 100, ukEeaCardRule), 50,
  "a £10 UK account charge with an EEA-issued card uses the 2.5% EEA rate and a 50p rounded allowance");
const ukInternationalCardRule = {
  ...verifiedUkRule,
  card_origin: "international",
  processing_rate_bps: 315,
  processing_fixed_pence: 20,
  fx_rate_bps: 0,
  fx_fixed_pence: 0,
};
assert.equal(calculateAllowance(1500, 105, ukInternationalCardRule), 80,
  "a £15 UK payout with a US-issued card must show an 80p temporary allowance, separate from the £1.05 net Playtested margin");
assert.ok(calculateAllowance(1000, 100, ukDomesticPremiumCeiling) >
  calculateAllowance(1000, 100, ukDomesticStandard),
  "the premium-card ceiling must safely over-reserve relative to the standard UK rate");

// The net Playtested margin scales from 90p at the lower tip amounts to
// £1.20 at the largest tip. The Stripe allowance is added on top and rounded
// up to 10p; any unused estimate is returned after Stripe confirms the fee.
const ukDomesticSchedule = [300, 500, 1000, 1500, 2000, 2500, 3000].map(tip => {
  const platformMargin = calculatePlatformMargin(tip, scaledFeeRules);
  const allowance = calculateAllowance(tip, platformMargin, ukDomesticPremiumCeiling);
  return {
    tip,
    platformMargin,
    allowance,
    allInFee: platformMargin + allowance,
    checkoutTotal: tip + platformMargin + allowance,
  };
});
assert.deepEqual(ukDomesticSchedule, [
  { tip:300, platformMargin:90, allowance:40, allInFee:130, checkoutTotal:430 },
  { tip:500, platformMargin:90, allowance:40, allInFee:130, checkoutTotal:630 },
  { tip:1000, platformMargin:100, allowance:60, allInFee:160, checkoutTotal:1160 },
  { tip:1500, platformMargin:105, allowance:70, allInFee:175, checkoutTotal:1675 },
  { tip:2000, platformMargin:110, allowance:90, allInFee:200, checkoutTotal:2200 },
  { tip:2500, platformMargin:115, allowance:100, allInFee:215, checkoutTotal:2715 },
  { tip:3000, platformMargin:120, allowance:120, allInFee:240, checkoutTotal:3240 },
]);
assert.ok(ukDomesticSchedule.every(row => row.allowance % 10 === 0),
  "every customer-facing processing allowance must use 10p increments");
assert.ok(ukDomesticSchedule.every(row => row.platformMargin >= 90 && row.platformMargin <= 120),
  "the net margin must scale within the intended 90p to £1.20 range");
assert.equal(ukDomesticSchedule[0].platformMargin, 90, "£3 tips retain a 90p Playtested margin.");
assert.equal(ukDomesticSchedule[1].platformMargin, 90, "£5 tips retain a 90p Playtested margin.");
assert.equal(ukDomesticSchedule[3].platformMargin, 105, "£15 tips retain a £1.05 Playtested margin, separate from the Stripe allowance.");
assert.equal(ukDomesticSchedule[6].platformMargin, 120, "£30 tips retain a £1.20 Playtested margin.");
assert.equal(feeCalculator.testerTipCountrySurchargePence("FR"), 0,
  "country-specific FX and settlement cost must be priced in the processing allowance, not added as a second retained surcharge");

const fxRule = {
  ...verifiedUkRule,
  processing_rate_bps: 315, processing_fixed_pence: 20,
  fx_rate_bps: 200, fx_fixed_pence: 5,
};
const combinedAllowance = calculateAllowance(1000, 100, fxRule);
const combinedFullAmount = 1000 + 100 + combinedAllowance;
const combinedActualFees =
  Math.ceil(combinedFullAmount * 315 / 10000) + 20 +
  Math.ceil(combinedFullAmount * 200 / 10000) + 5;
assert.equal(combinedAllowance, 90,
  "processing and FX allowances must both be grossed up on the full Checkout amount");
assert.ok(combinedAllowance >= combinedActualFees,
  "both independently rounded percentage fees must be covered");

const countryCorridors = [
  { name:"US domestic", rule:{ ...verifiedUkRule, payout_country:"US", settlement_currency:"usd", processing_rate_bps:290, processing_fixed_pence:30, fx_rate_bps:100 }, expected:80 },
  { name:"US international", rule:{ ...verifiedUkRule, payout_country:"US", settlement_currency:"usd", processing_rate_bps:440, processing_fixed_pence:30, fx_rate_bps:100 }, expected:100 },
  { name:"Canada domestic", rule:{ ...verifiedUkRule, payout_country:"CA", settlement_currency:"cad", processing_rate_bps:290, processing_fixed_pence:25, fx_rate_bps:200 }, expected:90 },
  { name:"Canada international", rule:{ ...verifiedUkRule, payout_country:"CA", settlement_currency:"cad", processing_rate_bps:370, processing_fixed_pence:25, fx_rate_bps:200 }, expected:100 },
  { name:"France EEA premium-card ceiling with GBP-to-EUR conversion", rule:{ ...verifiedUkRule, payout_country:"FR", settlement_currency:"eur", processing_rate_bps:280, processing_fixed_pence:30, fx_rate_bps:200 }, expected:90 },
  { name:"France UK-issued card pricing with GBP-to-EUR conversion", rule:{ ...verifiedUkRule, payout_country:"FR", settlement_currency:"eur", processing_rate_bps:250, processing_fixed_pence:30, fx_rate_bps:200 }, expected:90 },
  { name:"France international-card ceiling with GBP-to-EUR conversion", rule:{ ...verifiedUkRule, payout_country:"FR", settlement_currency:"eur", processing_rate_bps:315, processing_fixed_pence:30, fx_rate_bps:200 }, expected:100 },
];
for (const corridor of countryCorridors) {
  assert.equal(calculateAllowance(1000, 100, corridor.rule), corridor.expected,
    corridor.name + " gross-up for a £10 reward and £1 Playtested fee");
}

const fixedOnlyRule = {
  ...verifiedUkRule,
  processing_rate_bps: 0, processing_fixed_pence: 20,
  fx_rate_bps: 0, fx_fixed_pence: 0,
};
assert.equal(calculateAllowance(1000, 100, fixedOnlyRule), 20);
assert.throws(() => calculateAllowance(1000, 150, {
  ...verifiedUkRule, processing_rate_bps: 7000, fx_rate_bps: 3000,
}), /combined Stripe processing and FX rates must be below 100%/);
assert.throws(() => calculateAllowance(-1, 150, verifiedUkRule), /tip or Playtested fee is invalid/);
assert.throws(() => calculateAllowance(1000, 150, {
  ...verifiedUkRule, enabled: false,
}), /pricing has not been verified/);
assert.throws(() => calculateAllowance(1000, 100, {
  ...verifiedUkRule, verification_reference: "https://stripe.com/gb/pricing",
}), /pricing has not been verified/,
  "a public Stripe list-price URL must not authorize live checkout");
const sandboxOnlyRule = {
  ...verifiedUkRule,
  verification_reference: "SANDBOX_ONLY: https://stripe.com/gb/pricing",
  enabled: false,
};
assert.throws(() => calculateAllowance(1000, 100, sandboxOnlyRule),
  /pricing has not been verified/,
  "sandbox-only references must be rejected by the live/default calculator");
assert.equal(calculateAllowance(1000, 100, sandboxOnlyRule, {
  allowSandboxOnlyReference: true,
}), 60,
  "the isolated sandbox may explicitly opt in to a disabled public-price estimate and rounds the copied rule up to 10p");
assert.throws(() => calculateAllowance(1000, 89, verifiedUkRule),
  /configured minimum/, "Playtested must not quote below its 90p minimum margin.");

assert.deepEqual([...cardOriginHelpers.TESTER_TIP_CARD_COUNTRY_ESTIMATES], ["GB","FR","US","CA"],
  "the only supported card regions are UK, EEA / Europe, USA and Canada");
assert.equal(getCardOrigin("GB", "GB"), "domestic");
assert.equal(getCardOrigin("GB", "FR"), "eea");
assert.equal(getCardOrigin("DE", "FR"), "eea");
assert.equal(getCardOrigin("FR", "FR"), "eea",
  "the visible EEA region estimate must stay in the EEA corridor even for a French tester account");
assert.equal(getCardOrigin("US", "FR"), "international");
assert.equal(getCardOrigin("FR", "US"), "international");
assert.equal(getCardOrigin("FR", "GB"), "uk",
  "UK-issued cards on EEA accounts use the separate EEA cross-border card rate");
assert.equal(getCardOrigin("US", "US"), "domestic");
assert.equal(getCardOrigin("CA", "CA"), "domestic");
assert.equal(getCardOrigin("US", "GB"), "international");
assert.equal(getCardOrigin("CA", "US"), "international");
assert.throws(() => getCardOrigin("GB", "OTHER"), /supported payment card region/,
  "card countries outside the four supported regions must be rejected.");

const migration = await readFile(new URL(
  "../supabase/migrations/20261213203809_tester_tip_processing_allowance_rules.sql", import.meta.url,
), "utf8");
const verificationGuardMigration = await readFile(new URL(
  "../supabase/migrations/20261214231000_tester_tip_allowance_verified_reference_guard.sql",
  import.meta.url,
), "utf8");
const settlementCurrencyMigration = await readFile(new URL(
  "../supabase/migrations/20261215205000_tester_tip_settlement_currency_allowance_rules.sql",
  import.meta.url,
), "utf8");

const db = new PGlite();
await db.exec(`
  CREATE SCHEMA playtested_studios;
  CREATE ROLE anon;
  CREATE ROLE authenticated;
  CREATE ROLE service_role;
`);
await db.exec(migration);
await db.exec(verificationGuardMigration);
await db.exec(settlementCurrencyMigration);

const empty = await db.query(
  "SELECT count(*)::integer AS count FROM playtested_studios.tester_tip_processing_allowance_rules WHERE enabled",
);
assert.equal(Number(empty.rows[0].count), 0, "No processing rate may be enabled by default.");

await db.query(`
  INSERT INTO playtested_studios.tester_tip_processing_allowance_rules
    (payout_country,charge_currency,settlement_currency,card_origin,processing_rate_bps,processing_fixed_pence,
     fx_rate_bps,fx_fixed_pence,enabled,verification_reference)
  VALUES ('GB','gbp','gbp','domestic',150,20,0,0,true,'ACCOUNT_VERIFIED:2026-12-14:Stripe Connect support confirmation')
`);
const exact = await db.query(
  "SELECT * FROM public.tester_tip_get_processing_allowance_rule('gb','GBP','GBP','DOMESTIC')",
);
assert.equal(exact.rows.length, 1);
assert.equal(exact.rows[0].enabled, true);
assert.ok(exact.rows[0].id, "The exact matched rule identity must be returned for the checkout ledger snapshot.");
assert.equal(Number(exact.rows[0].processing_rate_bps), 150);
assert.equal(Number(exact.rows[0].processing_fixed_pence), 20);

const wrongOrigin = await db.query(
  "SELECT * FROM public.tester_tip_get_processing_allowance_rule('GB','gbp','gbp','international')",
);
assert.equal(wrongOrigin.rows.length, 0, "A different card-origin corridor must not inherit another rate.");
const unknownOrigin = await db.query(
  "SELECT * FROM public.tester_tip_get_processing_allowance_rule('GB','gbp','gbp','unknown')",
);
assert.equal(unknownOrigin.rows.length, 0, "Unknown card origin must have its own explicit conservative rule.");

await assert.rejects(
  db.query(`
    INSERT INTO playtested_studios.tester_tip_processing_allowance_rules
      (payout_country,charge_currency,settlement_currency,card_origin,processing_rate_bps,enabled,verification_reference)
    VALUES ('US','gbp','usd','domestic',300,true,'https://stripe.com/payments/pricing')
  `),
  /check constraint/i,
  "A rate cannot be enabled without a dated account-verification reference.",
);

assert.throws(() => calculateAllowance(1000, 100, {
  ...verifiedUkRule, verification_reference: "ACCOUNT_VERIFIED:not-a-date:unconfirmed",
}), /pricing has not been verified/,
  "account verification references must include a date and evidence description");

const privileges = await db.query(`
  SELECT
    has_table_privilege('anon','playtested_studios.tester_tip_processing_allowance_rules','SELECT') AS anon_select,
    has_function_privilege('service_role','public.tester_tip_get_processing_allowance_rule(text,text,text,text)','EXECUTE') AS service_exec,
    has_function_privilege('anon','public.tester_tip_get_processing_allowance_rule(text,text,text,text)','EXECUTE') AS anon_exec
`);
assert.equal(privileges.rows[0].anon_select, false);
assert.equal(privileges.rows[0].service_exec, true);
assert.equal(privileges.rows[0].anon_exec, false);

// Apply the production margin-ledger evidence columns and processing allowance configuration.
await db.exec(`
  CREATE TABLE playtested_studios.tester_tips (
    id uuid PRIMARY KEY,
    actual_processing_fee_pence integer,
    actual_fx_fee_pence integer,
    processing_fee_platform_absorbed_pence integer NOT NULL DEFAULT 0
  );
`);
const countryPricingMigration = await readFile(new URL(
  "../supabase/migrations/20261214096400_tester_tip_fee_evidence.sql", import.meta.url,
), "utf8");
await db.exec(countryPricingMigration);
const countryRules = await db.query(`
  SELECT count(*)::integer AS count
  FROM playtested_studios.tester_tip_processing_allowance_rules
  WHERE enabled
`);
assert.equal(Number(countryRules.rows[0].count), 1,
  "only the explicit verified UK fixture may be enabled; public list-price estimates must remain disabled.");
const floorColumns = await db.query(`
  SELECT column_name FROM information_schema.columns
  WHERE table_schema='playtested_studios' AND table_name='tester_tips'
    AND column_name IN ('platform_fee_retained_pence','actual_processing_fee_settlement_minor',
      'actual_fx_fee_settlement_minor','fee_settlement_currency','fee_exchange_rate')
  ORDER BY column_name
`);
assert.equal(floorColumns.rows.length, 5,
  "the ledger stores actual settlement-currency costs and the retained platform fee.");

await db.close();
console.log("Tester-tip processing allowance configuration tests passed.");
