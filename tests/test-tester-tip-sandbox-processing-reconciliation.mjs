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
  settlementCurrency: "gbp",
  actualProcessingFeePence: 56,
  actualFxFeePence: 0,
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

// With a 78p developer-funded allowance, the real observed 69p fee is
// reimbursed in full and the unused 9p goes back to the developer. Playtested
// retains its full £1.00 fee.
assert.deepEqual(reconcile(69, 78, 100), {
  applicationFeeRefundPence: 78,
  developerAllowanceRefundPence: 9,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: true,
});

// The UK domestic £10 quote now rounds its 53p premium-card estimate to 60p.
// Whether the actual card fee is 53p or 37p, the tester is reimbursed for the
// allowance, the excess is returned to the developer, and Playtested retains £1.
assert.deepEqual(reconcile(53, 60, 100), {
  applicationFeeRefundPence: 60,
  developerAllowanceRefundPence: 7,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: true,
});
assert.deepEqual(reconcile(37, 60, 100), {
  applicationFeeRefundPence: 60,
  developerAllowanceRefundPence: 23,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: true,
});
assert.deepEqual(reconcile(90, 78, 100), {
  applicationFeeRefundPence: 0,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 12,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: false,
});
assert.deepEqual(reconcile(120, 70, 100), {
  applicationFeeRefundPence: 0,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 50,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: false,
});
assert.deepEqual(reconcile(121, 70, 100), {
  applicationFeeRefundPence: 0,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 51,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 100,
  canReconcileAutomatically: false,
});
assert.equal(reconcile(0, 70, 99).canReconcileAutomatically, false,
  "platform fees below £1 must not enter automatic reconciliation");
assert.throws(() => reconcile(-1, 54, 100), /Invalid sandbox processing-fee/);

console.log("PASS sandbox fee extraction and reconciliation: application fees excluded, USD processing/FX converted to GBP pence, £1 retained-profit floor enforced, and FX refunds held pending verification.");
