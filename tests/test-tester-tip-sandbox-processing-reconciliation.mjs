import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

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

const processing = await loadTypeScript("../lib/tester-tips/processing-fee.ts");
const helpers = await loadTypeScript("../lib/tester-tips/sandbox-processing-reconciliation.ts", {
  "@/lib/tester-tips/processing-fee": processing,
});
const extract = helpers.extractSandboxStripeFeeBreakdown;
const reconcile = helpers.calculateSandboxFeeReconciliation;

// GBP settlement: Stripe processing is distinct from the application fee.
assert.deepEqual(extract({
  chargeCurrency: "gbp",
  settlementCurrency: "gbp",
  exchangeRate: null,
  totalBalanceFeeMinor: 156,
  feeDetails: [
    { type: "stripe_fee", amount: 56, currency: "gbp", description: "Stripe processing fees" },
    { type: "application_fee", amount: 100, currency: "gbp", description: "Playtested sandbox application fee" },
  ],
}), {
  actualProcessingFeeSettlementMinor: 56,
  actualFxFeeSettlementMinor: 0,
  actualUnclassifiedFeeSettlementMinor: 0,
  settlementCurrency: "gbp",
  actualProcessingFeePence: 56,
  actualFxFeePence: 0,
  actualUnclassifiedFeePence: 0,
  requiresManualFxReview: false,
  manualReviewReason: null,
});

// The real US £11.50 discovery transaction: 73 USD cents processing and
// 15 USD cents currency conversion, with the $1.93 converted application fee
// excluded from Stripe's operating costs.
const usBreakdown = extract({
  chargeCurrency: "gbp",
  settlementCurrency: "usd",
  exchangeRate: 1.28508,
  totalBalanceFeeMinor: 281,
  feeDetails: [
    { type: "stripe_fee", amount: 15, currency: "usd", description: "Stripe currency conversion fee" },
    { type: "application_fee", amount: 193, currency: "usd", description: "Playtested sandbox application fee" },
    { type: "stripe_fee", amount: 73, currency: "usd", description: "Stripe processing fees" },
  ],
});
assert.equal(usBreakdown.actualProcessingFeeSettlementMinor, 73);
assert.equal(usBreakdown.actualFxFeeSettlementMinor, 15);
assert.equal(usBreakdown.actualProcessingFeePence, 57);
assert.equal(usBreakdown.actualFxFeePence, 12);
assert.equal(usBreakdown.requiresManualFxReview, true);
assert.equal(usBreakdown.manualReviewReason, "The charge and settlement currencies differ; refund FX conversion must be verified.");

// Unclassified fee details and non-reconciled itemized totals must fail closed.
assert.equal(extract({
  chargeCurrency: "gbp", settlementCurrency: "gbp", exchangeRate: null,
  totalBalanceFeeMinor: 59,
  feeDetails: [
    { type: "stripe_fee", amount: 56, currency: "gbp" },
    { type: "other_fee", amount: 3, currency: "gbp" },
  ],
}).requiresManualFxReview, true);
assert.equal(extract({
  chargeCurrency: "gbp", settlementCurrency: "gbp", exchangeRate: null,
  totalBalanceFeeMinor: 60,
  feeDetails: [{ type: "stripe_fee", amount: 56, currency: "gbp" }],
}).requiresManualFxReview, true);
assert.throws(() => extract({
  chargeCurrency: "gbp", settlementCurrency: "usd",
  totalBalanceFeeMinor: 56,
  feeDetails: [{ type: "stripe_fee", amount: 56, currency: "usd" }],
}), /exchange rate/);

// Stripe multi-currency settlement is a separate fee category, not ordinary FX.
// Even if Stripe labels it as a generic stripe_fee, its exact account-specific
// rate/minimum is unpriced here, so no automatic reimbursement is allowed.
const multiCurrencySettlement = extract({
  chargeCurrency: "gbp",
  settlementCurrency: "gbp",
  exchangeRate: null,
  totalBalanceFeeMinor: 56,
  feeDetails: [{
    type: "stripe_fee", amount: 56, currency: "gbp",
    description: "Stripe multi-currency settlement fee",
  }],
});
assert.equal(multiCurrencySettlement.requiresManualFxReview, true);
assert.equal(multiCurrencySettlement.manualReviewReason, "Stripe returned a fee component that has not been classified.");
assert.equal(multiCurrencySettlement.actualProcessingFeePence, 0,
  "an unpriced MCS fee must never be silently classified as a normal processing fee");
assert.equal(multiCurrencySettlement.actualUnclassifiedFeeSettlementMinor, 56,
  "the full unknown MCS fee remains visible in its original settlement currency");
assert.equal(multiCurrencySettlement.actualUnclassifiedFeePence, 56,
  "a GBP-settled MCS fee is converted into GBP pence for actual cost accounting");
assert.equal(
  multiCurrencySettlement.actualProcessingFeePence +
  multiCurrencySettlement.actualFxFeePence +
  multiCurrencySettlement.actualUnclassifiedFeePence,
  56,
  "the unknown MCS fee remains part of the total Stripe cost, even though automatic reimbursement is blocked",
);

const usdMultiCurrencySettlement = extract({
  chargeCurrency: "gbp",
  settlementCurrency: "usd",
  exchangeRate: 1.28508,
  totalBalanceFeeMinor: 56,
  feeDetails: [{
    type: "stripe_fee", amount: 56, currency: "usd",
    description: "Stripe multi-currency settlement fee",
  }],
});
assert.equal(usdMultiCurrencySettlement.actualUnclassifiedFeeSettlementMinor, 56,
  "the raw MCS fee is kept in the settlement currency");
assert.equal(usdMultiCurrencySettlement.actualUnclassifiedFeePence, 44,
  "the unclassified USD fee is conservatively converted to GBP for cost and margin accounting");
assert.equal(usdMultiCurrencySettlement.requiresManualFxReview, true,
  "unclassified multi-currency settlement fees remain manual-review only");

// Reconciliation arithmetic for a 77p estimate against a 69p observed
// same-currency Stripe cost: reimburse 77p to the tester, return the unused
// 8p to the developer, and retain the full £1.90 Playtested fee. Cross-currency
// evidence remains subject to the separate manual-review gate above.
assert.deepEqual(reconcile(69, 77, 190), {
  applicationFeeRefundPence: 77,
  developerAllowanceRefundPence: 8,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 190,
  canReconcileAutomatically: true,
});

// A £10 quote estimates 53p. If the actual fee is 56p, Playtested covers the
// 3p shortfall from its fee while still keeping above the £1.00 floor.
assert.deepEqual(reconcile(56, 53, 170), {
  applicationFeeRefundPence: 56,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 3,
  platformFeeRetainedPence: 167,
  canReconcileAutomatically: true,
});
assert.deepEqual(reconcile(53, 53, 170), {
  applicationFeeRefundPence: 53,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 170,
  canReconcileAutomatically: true,
});
assert.deepEqual(reconcile(37, 53, 170), {
  applicationFeeRefundPence: 53,
  developerAllowanceRefundPence: 16,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 170,
  canReconcileAutomatically: true,
});
// A £1.10 Playtested fee cannot reimburse a 90p actual cost plus a
// 78p allowance refund if doing so would leave only 98p retained. The £1.00
// floor is protected: retain £1.00 and hold the 2p shortfall for manual review.
assert.deepEqual(reconcile(90, 78, 110), {
  applicationFeeRefundPence: 0,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 2,
  platformFeeAbsorbedPence: 10,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: false,
});
assert.deepEqual(reconcile(120, 70, 110), {
  applicationFeeRefundPence: 0,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 40,
  platformFeeAbsorbedPence: 10,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: false,
});
assert.deepEqual(reconcile(121, 70, 110), {
  applicationFeeRefundPence: 0,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 41,
  platformFeeAbsorbedPence: 10,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: false,
});
assert.equal(reconcile(0, 70, 99).canReconcileAutomatically, false,
  "Playtested fees below the £1.00 retained-margin floor must not enter automatic reconciliation");
assert.throws(() => reconcile(-1, 54, 100), /Invalid sandbox processing-fee/);


const sandboxWebhookSource = await readFile(new URL("../app/api/stripe/sandbox-webhook/route.ts", import.meta.url), "utf8");
assert.match(sandboxWebhookSource, /actualProcessingFeePence \+ actualFxFeePence \+ actualUnclassifiedFeePence/,
  "sandbox webhook must include unclassified Stripe fee components in total cost");
assert.match(sandboxWebhookSource, /actual_unclassified_fee_settlement_minor/,
  "sandbox ledger must retain the unclassified fee in the original settlement currency");
assert.match(sandboxWebhookSource, /actual_unclassified_fee_pence/,
  "sandbox ledger must retain the unclassified fee converted into GBP pence");

console.log("PASS sandbox fee extraction and reconciliation: application fees excluded, separate Stripe estimates refunded/reconciled, Playtested absorbs small overruns, £1.00 floor enforced, and FX refunds held pending verification.");
