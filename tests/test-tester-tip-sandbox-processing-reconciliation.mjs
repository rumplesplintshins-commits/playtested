import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL(
  "../lib/tester-tips/sandbox-processing-reconciliation.ts", import.meta.url,
), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
new Function("exports", js)(exports);

const extract = exports.extractSandboxStripeFeeBreakdown;
const reconcile = exports.calculateSandboxFeeReconciliation;

// Stripe BalanceTransaction.fee includes the application fee on this direct
// charge. The tester's actual processing cost is only the stripe_fee entry.
assert.deepEqual(extract({
  chargeCurrency: "gbp",
  settlementCurrency: "gbp",
  totalBalanceFeeMinor: 206,
  feeDetails: [
    { type: "stripe_fee", amount: 56, currency: "gbp", description: "Stripe processing fees" },
    { type: "application_fee", amount: 150, currency: "gbp", description: "Playtested sandbox application fee" },
  ],
}), {
  actualProcessingFeePence: 56,
  actualFxFeePence: 0,
  requiresManualFxReview: false,
  manualReviewReason: null,
});

// FX, unknown fee types and cross-currency settlement must not trigger guesses
// or automatic refunds.
assert.equal(extract({
  chargeCurrency: "gbp", settlementCurrency: "gbp",
  feeDetails: [
    { type: "stripe_fee", amount: 56, currency: "gbp" },
    { type: "stripe_fx_fee", amount: 5, currency: "gbp" },
    { type: "application_fee", amount: 150, currency: "gbp" },
  ],
}).requiresManualFxReview, true);

assert.equal(extract({
  chargeCurrency: "gbp", settlementCurrency: "eur",
  feeDetails: [{ type: "stripe_fee", amount: 56, currency: "eur" }],
}).requiresManualFxReview, true);

assert.equal(extract({
  chargeCurrency: "gbp", settlementCurrency: "gbp",
  feeDetails: [
    { type: "stripe_fee", amount: 56, currency: "gbp" },
    { type: "other_fee", amount: 3, currency: "gbp" },
  ],
}).requiresManualFxReview, true);

assert.deepEqual(reconcile(54, 54, 150), {
  applicationFeeRefundPence: 54,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 0,
  canReconcileAutomatically: true,
});

assert.deepEqual(reconcile(50, 54, 150), {
  applicationFeeRefundPence: 54,
  developerAllowanceRefundPence: 4,
  platformShortfallPence: 0,
  canReconcileAutomatically: true,
});

assert.deepEqual(reconcile(60, 54, 150), {
  applicationFeeRefundPence: 60,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 0,
  canReconcileAutomatically: true,
});

assert.deepEqual(reconcile(210, 54, 150), {
  applicationFeeRefundPence: 0,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 6,
  canReconcileAutomatically: false,
});

assert.throws(() => reconcile(-1, 54, 150), /Invalid sandbox processing-fee/);

console.log("PASS sandbox fee extraction and reconciliation: processing fees exclude application fees, tester reward is restored, unused allowance is returned, and shortfalls/FX fail closed.");
