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
  { rule_order:1, from_pence:0, to_pence:500, fee_type:"fixed", fee_value:100, description:"£1.00 through £5" },
  { rule_order:2, from_pence:500, to_pence:1000, fee_type:"percentage", fee_value:200, description:"2% from £5 to £10, reaching £1.10" },
  { rule_order:3, from_pence:1000, to_pence:null, fee_type:"percentage", fee_value:600, description:"6% above £10" },
];
const calculateAllowance = allowanceHelpers.calculateTesterTipProcessingAllowancePence;
const calculateEstimatedStripeCost = allowanceHelpers.calculateTesterTipEstimatedStripeCostPence;
const supportedCountryHelpers = await loadTs("../lib/tester-tips/supported-countries.ts");
const cardOriginHelpers = await loadTs("../lib/tester-tips/card-origin.ts", {
  "@/lib/tester-tips/supported-countries": supportedCountryHelpers,
});
const getCardOrigin = cardOriginHelpers.getTesterTipCardOriginPricingGroup;
const nonEuroEeaPricingGuard = await readFile(new URL(
  "../supabase/migrations/20261216003000_tester_tip_block_unpriced_non_eur_eea_routes.sql",
  import.meta.url,
), "utf8");

const verifiedUkRule = {
  payout_country: "GB", charge_currency: "gbp", settlement_currency: "gbp", card_origin: "unknown",
  processing_rate_bps: 315, processing_fixed_pence: 20,
  fx_rate_bps: 0, fx_fixed_pence: 0,
  enabled: true, verification_reference: "ACCOUNT_VERIFIED:2026-12-14:Stripe Connect support confirmation",
};
const ukAllowance = calculateAllowance(1000, 110, verifiedUkRule);
assert.equal(ukAllowance, 60,
  "the processing allowance must gross up for the percentage fee on its own Checkout line");
assert.equal(calculateEstimatedStripeCost(1000, 170, {
  ...verifiedUkRule, processing_rate_bps: 280, processing_fixed_pence: 20,
  fx_rate_bps: 0, fx_fixed_pence: 0,
]), 55, "show the grossed-up UK premium-card Stripe estimate separately from the £1.70 Playtested fee");
assert.equal(calculateEstimatedStripeCost(1000, 170, {
  ...verifiedUkRule, payout_country: "CA", settlement_currency: "cad",
  processing_rate_bps: 370, processing_fixed_pence: 25, fx_rate_bps: 200, fx_fixed_pence: 0,
]), 98, "show Canada's grossed-up processing and FX estimate separately from the Playtested fee");
const estimateCases = [
  ["UK premium", 170, 280, 20, 0, 0, 55],
  ["UK EEA card", 160, 250, 20, 0, 0, 51],
  ["UK international", 170, 315, 20, 0, 0, 59],
  ["France EEA with FX", 200, 280, 30, 200, 0, 93],
  ["France UK card with FX", 200, 250, 30, 200, 0, 89],
  ["France international with FX", 210, 315, 30, 200, 0, 99],
  ["US domestic with FX", 190, 290, 30, 100, 0, 80],
  ["US international with FX", 210, 440, 30, 100, 0, 102],
  ["Canada domestic with FX", 200, 290, 25, 200, 0, 89],
  ["Canada international with FX", 210, 370, 25, 200, 0, 101],
];
for (const [name, playtestedFee, processingRate, processingFixed, fxRate, fxFixed, expected] of estimateCases) {
  assert.equal(calculateEstimatedStripeCost(1000, playtestedFee, {
    ...verifiedUkRule, processing_rate_bps: processingRate,
    processing_fixed_pence: processingFixed, fx_rate_bps: fxRate, fx_fixed_pence: fxFixed,
  }), expected, name + " estimate must use the selected Stripe pricing band without a safety uplift");
}

// Full 4 payout-country x 4 card-origin x 7 tip-amount matrix. Each quote
// preserves the route's existing Playtested fee and adds one separate Stripe
// estimate. This exercises all displayed regions and the complete £3-£30 range.
const corridors = [
  { payout:"GB", settlement:"gbp", fixed:20, fx:0,
    rates:{ GB:280, FR:250, US:315, CA:315 } },
  { payout:"FR", settlement:"eur", fixed:30, fx:200,
    rates:{ GB:250, FR:280, US:315, CA:315 } },
  { payout:"US", settlement:"usd", fixed:30, fx:100,
    rates:{ GB:440, FR:440, US:290, CA:440 } },
  { payout:"CA", settlement:"cad", fixed:25, fx:200,
    rates:{ GB:370, FR:370, US:370, CA:290 } },
];
for (const corridor of corridors) {
  for (const cardCountry of ["GB", "FR", "US", "CA"]) {
    for (const tipPence of [300, 500, 1000, 1500, 2000, 2500, 3000]) {
      const serviceFee = calculatePlatformMargin(tipPence, scaledFeeRules);
      const rule = {
        ...verifiedUkRule,
        payout_country: corridor.payout,
        settlement_currency: corridor.settlement,
        card_origin: cardCountry,
        processing_rate_bps: corridor.rates[cardCountry],
        processing_fixed_pence: corridor.fixed,
        fx_rate_bps: corridor.fx,
        fx_fixed_pence: 0,
      };
      const formerReserve = calculateAllowance(tipPence, serviceFee, rule);
      const playtestedFee = serviceFee + formerReserve;
      const stripeEstimate = calculateEstimatedStripeCost(tipPence, playtestedFee, rule);
      const developerTotal = tipPence + playtestedFee + stripeEstimate;
      assert.ok(playtestedFee >= 100, corridor.payout + "/" + cardCountry + " retains at least £1.00");
      assert.ok(stripeEstimate > 0, corridor.payout + "/" + cardCountry + " must not quote zero Stripe costs");
      assert.equal(developerTotal, tipPence + playtestedFee + stripeEstimate,
        corridor.payout + "/" + cardCountry + " £" + (tipPence / 100).toFixed(2) + " total must equal tip + Playtested fee + Stripe cost");
    }
  }
}

const ukFullCheckoutAmount = 1000 + 110 + ukAllowance;
assert.equal(ukFullCheckoutAmount, 1170,
  "the former reserve is now part of the single Playtested fee amount");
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
assert.equal(calculateAllowance(1000, 110, ukDomesticPremiumCeiling), 60,
  "a £10 UK domestic sandbox reward with a £1.10 retained margin should reserve the 60p premium-card estimate rounded up to 10p");
assert.equal(calculateAllowance(1000, 110, ukDomesticStandard), 40,
  "the same £10 UK domestic payment at the standard 1.5% rate estimates 37p before the 10p safety rounding");
const ukEeaCardRule = {
  ...ukDomesticPremiumCeiling,
  card_origin: "eea",
  processing_rate_bps: 250,
};
assert.equal(calculateAllowance(1000, 110, ukEeaCardRule), 50,
  "a £10 UK account charge with an EEA-issued card uses the 2.5% EEA rate and a 50p allowance rounded up to 10p");
const ukInternationalCardRule = {
  ...verifiedUkRule,
  card_origin: "international",
  processing_rate_bps: 315,
  processing_fixed_pence: 20,
  fx_rate_bps: 0,
  fx_fixed_pence: 0,
};
assert.equal(calculateAllowance(1500, 140, ukInternationalCardRule), 80,
  "a £15 UK payout with a US-issued card must show an 80p allowance, separate from the £1.40 Playtested margin");
assert.ok(calculateAllowance(1000, 110, ukDomesticPremiumCeiling) >
  calculateAllowance(1000, 110, ukDomesticStandard),
  "the premium-card ceiling must safely over-reserve relative to the standard UK rate");

// The retained Playtested margin is £1.00 through £5, rises by 2% of the
// portion above £5 to reach £1.10 at £10, then rises by 6% above £10.
// The retained-margin allowance is rounded up to the next 10p; the separate Stripe estimate is grossed up exactly without a discretionary buffer.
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
  { tip:300, platformMargin:100, allowance:40, allInFee:140, checkoutTotal:440 },
  { tip:500, platformMargin:100, allowance:40, allInFee:140, checkoutTotal:640 },
  { tip:1000, platformMargin:110, allowance:60, allInFee:170, checkoutTotal:1170 },
  { tip:1500, platformMargin:140, allowance:70, allInFee:210, checkoutTotal:1710 },
  { tip:2000, platformMargin:170, allowance:90, allInFee:260, checkoutTotal:2260 },
  { tip:2500, platformMargin:200, allowance:100, allInFee:300, checkoutTotal:2800 },
  { tip:3000, platformMargin:230, allowance:120, allInFee:350, checkoutTotal:3350 },
]);
assert.ok(ukDomesticSchedule.every(row => Number.isSafeInteger(row.allowance) && row.allowance % 10 === 0),
  "every processing allowance must round up to a whole 10p step");
assert.ok(ukDomesticSchedule.every(row => row.platformMargin >= 100 && row.platformMargin <= 230),
  "the retained margin must start at £1.00 and scale progressively with larger tips");
assert.equal(ukDomesticSchedule[0].platformMargin, 100, "£3 tips retain a £1.00 Playtested margin.");
assert.equal(ukDomesticSchedule[1].platformMargin, 100, "£5 tips retain a £1.00 Playtested margin.");
assert.equal(ukDomesticSchedule[2].platformMargin, 110, "£10 tips target a £1.10 Playtested margin.");
assert.equal(ukDomesticSchedule[6].platformMargin, 230, "£30 tips retain a £2.30 Playtested margin.");
assert.equal(feeCalculator.testerTipCountrySurchargePence("FR"), 0,
  "country-specific FX and settlement cost must be priced in the processing allowance, not added as a second retained surcharge");

const fxRule = {
  ...verifiedUkRule,
  processing_rate_bps: 315, processing_fixed_pence: 20,
  fx_rate_bps: 200, fx_fixed_pence: 5,
};
const combinedAllowance = calculateAllowance(1000, 110, fxRule);
const combinedFullAmount = 1000 + 110 + combinedAllowance;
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
  assert.equal(calculateAllowance(1000, 110, corridor.rule), corridor.expected,
    corridor.name + " gross-up for a £10 reward and £1.10 Playtested service margin");
}

const fixedOnlyRule = {
  ...verifiedUkRule,
  processing_rate_bps: 0, processing_fixed_pence: 20,
  fx_rate_bps: 0, fx_fixed_pence: 0,
};
assert.equal(calculateAllowance(1000, 110, fixedOnlyRule), 20);
assert.throws(() => calculateAllowance(1000, 150, {
  ...verifiedUkRule, processing_rate_bps: 7000, fx_rate_bps: 3000,
}), /combined Stripe processing and FX rates must be below 100%/);
assert.throws(() => calculateAllowance(-1, 150, verifiedUkRule), /tip or Playtested fee is invalid/);
assert.throws(() => calculateAllowance(1000, 150, {
  ...verifiedUkRule, enabled: false,
}), /pricing has not been verified/);
assert.throws(() => calculateAllowance(1000, 110, {
  ...verifiedUkRule, verification_reference: "https://stripe.com/gb/pricing",
}), /pricing has not been verified/,
  "a public Stripe list-price URL must not authorize live checkout");
const sandboxOnlyRule = {
  ...verifiedUkRule,
  verification_reference: "SANDBOX_ONLY: https://stripe.com/gb/pricing",
  enabled: false,
};
assert.throws(() => calculateAllowance(1000, 110, sandboxOnlyRule),
  /pricing has not been verified/,
  "sandbox-only references must be rejected by the live/default calculator");
assert.equal(calculateAllowance(1000, 110, sandboxOnlyRule, {
  allowSandboxOnlyReference: true,
}), 60,
  "the isolated sandbox uses a conservative published-price estimate, rounded up to the next 10p");
assert.throws(() => calculateAllowance(1000, 99, verifiedUkRule),
  /configured minimum/, "Playtested must not quote below its £1.00 retained-margin floor.");

assert.deepEqual([...cardOriginHelpers.TESTER_TIP_CARD_COUNTRY_ESTIMATES], ["GB","FR","US","CA"],
  "the only supported card regions are UK, EEA / Europe, USA and Canada");
assert.equal(getCardOrigin("GB", "GB"), "domestic");
assert.equal(getCardOrigin("GB", "FR"), "eea");
assert.equal(getCardOrigin("DE", "FR"), "eea");
assert.equal(getCardOrigin("FR", "FR"), "eea",
  "the visible EEA region estimate must stay in the EEA corridor even for a French tester account");
assert.equal(getCardOrigin("US", "FR"), "international");
assert.equal(getCardOrigin("FR", "US"), "international");
assert.match(nonEuroEeaPricingGuard, /UNPRICED_SANDBOX_ONLY:/,
  "non-EUR EEA settlement corridors must fail closed until their local fixed card fees are verified");
assert.match(nonEuroEeaPricingGuard, /'CZ','DK','HU','LI','NO','PL','RO','SE'/,
  "only the non-EUR EEA settlement currencies are blocked; EUR-settling France remains available");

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

assert.throws(() => calculateAllowance(1000, 110, {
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
