import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const routeSource = await readFile(new URL(
  "../app/api/tester-tips/sandbox/platform-refund-audit/route.ts", import.meta.url,
), "utf8");
const routeJs = ts.transpileModule(routeSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const componentSource = await readFile(new URL(
  "../app/components/FeedbackUsefulness.tsx", import.meta.url,
), "utf8");
assert.match(componentSource, /Verify Canadian sandbox refund/);
assert.match(componentSource, /Audit existing US sandbox refunds/);
assert.match(componentSource, /platform-refund-audit/);
assert.match(componentSource, /sandboxPayoutCountry === "CA" \|\| sandboxPayoutCountry === "US"/,
  "the refund audit control must be limited to the designated US/CAD sandbox account selections");
assert.match(componentSource, /body: JSON\.stringify\(\{ confirm: true, currency: currency\.toLowerCase\(\) \}\)/);
assert.match(componentSource, /does not issue a developer refund or affect live payments/);

const developerId = "64acc8c1-c78d-47b8-b1d7-4fd9ac6e89d9";
const testerId = "a4c98044-61ea-4999-a3cf-1d029a05bb32";
const feedbackId = "899de923-42bf-4388-89bd-62d85afbed2f";
const cadLedgerId = "dccd6bc2-3c01-42eb-b8b3-fc57e1b63fb2";
const usdLedgerId = "6739ac70-669d-4e3f-8ada-d2ffeac346cb";

const fixtures = {
  cad: {
    ledgerId: cadLedgerId, payoutCountry: "CA",
    accountId: "acct_1Un46YPwNzsO3fyj",
    paymentIntentId: "pi_3UnKUiPwNzsO3fyj2yvDityh",
    chargeId: "ch_test_sandbox_cad",
    feeId: "fee_1UnKUlPwNzsO3fyjGpgzeSw1",
    feeRefundId: "fr_sandbox_cad_tester_refund",
    feeRefundTxnId: "txn_sandbox_cad_fee_refund",
    originalTxnId: "txn_1UnKUoPwNzpC8Mx8OXBeFEa4",
    currency: "cad",
    tip: 1000, platformFee: 225, allowance: 68, total: 1293,
    processingFee: 78, fxFee: 0, unclassifiedFee: 0,
    cardCountry: "US",
    appFeeAmount: 293, appFeeRefundedBefore: 0, appFeeRefundedAfter: 78,
    originalPlatformAmount: 159, originalPlatformFee: 3, originalPlatformNet: 156,
    refundPlatformNet: -42,
    developerRefundId: null, developerRefundAmount: 0,
    existingFeeRefundId: null, existingFeeRefundAmount: 0,
    developerRefundAlreadySucceeded: false,
  },
  usd: {
    ledgerId: usdLedgerId, payoutCountry: "US",
    accountId: "acct_1UmdRGPwNzjESHbp",
    paymentIntentId: "pi_3UnHSAPwNzjESHbp1bwILxOY",
    chargeId: "ch_test_sandbox_usd",
    feeId: "fee_1UnHSDPwNzjESHbpICkaDUmx",
    feeRefundId: "fr_1UnHjDPwNzjESHbpThszg1tQ",
    feeRefundTxnId: "txn_sandbox_usd_fee_refund",
    connectedChargeTxnId: "txn_3UnHSAPwNzjESHbp1igxL9E9",
    connectedDeveloperRefundTxnId: "txn_sandbox_usd_dev_refund",
    originalTxnId: "txn_sandbox_usd_app_fee",
    currency: "usd",
    tip: 1000, platformFee: 180, allowance: 67, total: 1247,
    processingFee: 66, fxFee: 0, unclassifiedFee: 0,
    cardCountry: "US",
    appFeeAmount: 247, appFeeRefundedBefore: 67, appFeeRefundedAfter: 67,
    originalPlatformAmount: 154, originalPlatformFee: 4, originalPlatformNet: 150,
    refundPlatformNet: -35,
    developerRefundId: "re_3UnHSAPwNzjESHbp1cmoSNZX",
    developerRefundAmount: 1,
    existingFeeRefundId: "fr_1UnHjDPwNzjESHbpThszg1tQ",
    existingFeeRefundAmount: 67,
    developerRefundAlreadySucceeded: true,
  },
};

function harness({
  currency = "cad",
  userId = developerId,
  refundNet,
  liveSecret = false,
  chargeLedgerId = null,
  missingBalanceTransaction = false,
} = {}) {
  const fixture = fixtures[currency];
  if (!fixture) throw new Error("Unknown test currency " + currency);
  const actualRefundNet = refundNet ?? fixture.refundPlatformNet;
  const ledger = {
    id: fixture.ledgerId,
    feedback_id: feedbackId,
    developer_id: developerId,
    tester_id: testerId,
    stripe_account_id: fixture.accountId,
    stripe_payment_intent_id: fixture.paymentIntentId,
    currency: fixture.currency,
    status: "paid",
    stripe_livemode: false,
    tip_amount_pence: fixture.tip,
    platform_fee_pence: fixture.platformFee,
    processing_fee_allowance_pence: fixture.allowance,
    total_amount_pence: fixture.total,
    actual_processing_fee_pence: fixture.processingFee,
    actual_fx_fee_pence: fixture.fxFee,
    actual_unclassified_fee_pence: fixture.unclassifiedFee,
    stripe_card_country: fixture.cardCountry,
    stripe_application_fee_id: fixture.feeId,
    stripe_application_fee_refund_id: fixture.existingFeeRefundId,
    stripe_developer_refund_id: fixture.developerRefundId,
    application_fee_refund_pence: fixture.existingFeeRefundAmount,
    tester_reimbursement_status: fixture.developerRefundAlreadySucceeded ? "succeeded" : "manual_review",
    developer_allowance_refund_pence: fixture.developerRefundAmount,
    developer_allowance_refund_status: fixture.developerRefundAlreadySucceeded ? "succeeded" : "manual_review",
    processing_reconciliation_status: fixture.developerRefundAlreadySucceeded ? "reconciled" : "manual_review",
    platform_fee_balance_transaction_id: currency === "cad" ? fixture.originalTxnId : null,
    platform_fee_settlement_currency: currency === "cad" ? "gbp" : null,
    platform_fee_settlement_amount_minor: currency === "cad" ? fixture.originalPlatformAmount : null,
    platform_fee_settlement_fee_minor: currency === "cad" ? fixture.originalPlatformFee : null,
    platform_fee_settlement_net_minor: currency === "cad" ? fixture.originalPlatformNet : null,
    platform_fee_net_gbp_minor: currency === "cad" ? fixture.originalPlatformNet : null,
    platform_fee_refund_status: currency === "cad" ? "not_started" : "not_started",
  };
  const updates = [];
  const stripeGets = [];
  const stripePosts = [];
  let cadRefundCreated = false;
  const admin = {
    schema(name) {
      assert.equal(name, "playtested_studios");
      return {
        from(table) {
          assert.equal(table, "tester_tip_sandbox_ledger");
          return {
            select() {
              const query = { eq() { return query; }, async maybeSingle() { return { data: ledger, error: null }; } };
              return query;
            },
            update(patch) {
              return {
                async eq(column, id) {
                  assert.equal(column, "id");
                  assert.equal(id, fixture.ledgerId);
                  Object.assign(ledger, structuredClone(patch));
                  updates.push(structuredClone(patch));
                  return { error: null };
                },
              };
            },
          };
        },
      };
    },
  };

  const mockRequire = name => {
    if (name === "next/server") {
      return { NextResponse: { json: (body, init) => Response.json(body, init) } };
    }
    if (name === "@/lib/tester-tips/server") return { createAdminClient: () => admin };
    if (name === "@/lib/tester-tips/sandbox-auth") return {
      authenticateSandboxRequest: async () => ({ user: { id: userId }, error: null }),
      sandboxCorsHeaders: () => ({ "Cache-Control": "private, no-store" }),
      sandboxOptions: () => new Response(null, { status: 204 }),
    };
    if (name === "@/lib/tester-tips/sandbox") return {
      stripeSandboxSecret: () => {
        if (liveSecret) throw new Error("A Stripe test-mode secret key is required.");
        return "sk_test_placeholder";
      },
      stripeSandboxV1Post: async (path, values, idempotencyKey) => {
        stripePosts.push({ path, values: structuredClone(values), idempotencyKey });
        cadRefundCreated = true;
        return {
          id: fixture.feeRefundId,
          amount: Number(values.amount),
          currency: fixture.currency,
          fee: fixture.feeId,
          balance_transaction: fixture.feeRefundTxnId,
        };
      },
      stripeSandboxV1Get: async (path, connectedAccountId) => {
        stripeGets.push({ path, connectedAccountId });
        if (path === "payment_intents/" + fixture.paymentIntentId) return {
          id: fixture.paymentIntentId, livemode: false, latest_charge: fixture.chargeId,
          metadata: { tester_tip_sandbox_id: chargeLedgerId ?? fixture.ledgerId },
        };
        if (path === "charges/" + fixture.chargeId) return {
          id: fixture.chargeId, livemode: false, payment_intent: fixture.paymentIntentId,
          application_fee: fixture.feeId, amount: fixture.total, currency: fixture.currency,
          balance_transaction: currency === "usd" ? fixture.connectedChargeTxnId : null,
          payment_method_details: { type: "card", card: { country: fixture.cardCountry } },
        };
        if (path === "application_fees/" + fixture.feeId) return {
          id: fixture.feeId, livemode: false, charge: fixture.chargeId,
          amount: fixture.appFeeAmount,
          amount_refunded: currency === "cad"
            ? (cadRefundCreated ? fixture.appFeeRefundedAfter : fixture.appFeeRefundedBefore)
            : fixture.appFeeRefundedAfter,
          currency: fixture.currency,
          balance_transaction: fixture.originalTxnId,
        };
        if (path === "balance_transactions/" + fixture.originalTxnId) return {
          id: fixture.originalTxnId, type: "application_fee",
          amount: fixture.originalPlatformAmount, fee: fixture.originalPlatformFee,
          net: fixture.originalPlatformNet, currency: "gbp",
          exchange_rate: currency === "cad" ? 0.541639 : 0.54,
          source: fixture.feeId, fee_details: [],
        };
        if (currency === "usd" && path === "balance_transactions/" + fixture.connectedChargeTxnId) return {
          id: fixture.connectedChargeTxnId, type: "charge", amount: fixture.total,
          fee: 313, net: 934, currency: "usd",
          fee_details: [
            { type: "stripe_fee", amount: 66, currency: "usd", description: "Stripe processing fees" },
            { type: "application_fee", amount: 247, currency: "usd", description: "Playtested application fee" },
          ],
        };
        if (path === "application_fees/" + fixture.feeId + "/refunds?limit=100") return {
          data: cadRefundCreated ? [{
            id: fixture.feeRefundId, amount: fixture.processingFee + fixture.fxFee,
            currency: fixture.currency, fee: fixture.feeId,
            balance_transaction: fixture.feeRefundTxnId,
            metadata: { tester_tip_sandbox_id: fixture.ledgerId, purpose: "tester_processing_fee_reimbursement" },
          }] : [],
          has_more: false,
        };
        if (path === "application_fees/" + fixture.feeId + "/refunds/" + fixture.feeRefundId) return {
          id: fixture.feeRefundId, amount: currency === "cad" ? fixture.processingFee + fixture.fxFee : fixture.existingFeeRefundAmount,
          currency: fixture.currency, fee: fixture.feeId,
          balance_transaction: missingBalanceTransaction ? null : fixture.feeRefundTxnId,
          metadata: { tester_tip_sandbox_id: fixture.ledgerId, purpose: "tester_processing_fee_reimbursement" },
        };
        if (currency === "usd" && path === "balance_transactions/" + fixture.connectedDeveloperRefundTxnId) return {
          id: fixture.connectedDeveloperRefundTxnId, type: "refund",
          amount: -1, fee: 0, net: -1, currency: "usd",
          source: fixture.developerRefundId, fee_details: [],
        };
        if (currency === "usd" && path === "refunds/" + fixture.developerRefundId) return {
          id: fixture.developerRefundId, livemode: false, amount: 1,
          currency: "usd", charge: fixture.chargeId, status: "succeeded",
          balance_transaction: fixture.connectedDeveloperRefundTxnId,
          metadata: { tester_tip_sandbox_id: fixture.ledgerId, purpose: "sandbox_unused_allowance_return" },
        };
        if (path === "balance_transactions/" + fixture.feeRefundTxnId) return {
          id: fixture.feeRefundTxnId, type: "application_fee_refund",
          amount: actualRefundNet, fee: 0, net: actualRefundNet,
          currency: "gbp", source: fixture.feeRefundId,
          exchange_rate: currency === "cad" ? 0.54 : 0.54, fee_details: [],
        };
        if (path.startsWith("balance_transactions?")) return { data: [], has_more: false };
        if (fixture.developerRefundId &&
            path === "refunds/" + fixture.developerRefundId) return {
          id: fixture.developerRefundId, livemode: false,
          amount: fixture.developerRefundAmount, currency: fixture.currency,
          charge: fixture.chargeId, status: "succeeded",
          metadata: { tester_tip_sandbox_id: fixture.ledgerId, purpose: "sandbox_unused_allowance_return" },
        };
        throw new Error("Unexpected Stripe sandbox GET: " + path);
      },
    };
    throw new Error("Unexpected import: " + name);
  };
  const exports = {};
  new Function("exports", "require", routeJs)(exports, mockRequire);
  return { route: exports, ledger, updates, stripeGets, stripePosts, fixture };
}

const request = (currency = "cad") => new Request(
  "https://playtested-preview.onrender.com/api/tester-tips/sandbox/platform-refund-audit",
  {
    method: "POST",
    headers: {
      origin: "https://playtested-preview.onrender.com",
      "content-type": "application/json",
    },
    body: JSON.stringify({ confirm: true, currency }),
  },
);

// CAD: reimburse the tester's actual CAD processing fee and capture the real
// platform-side GBP debit. Do not issue a developer allowance refund.
{
  const h = harness({ currency: "cad" });
  const response = await h.route.POST(request("cad"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.sandbox, true);
  assert.equal(body.currency, "CAD");
  assert.equal(body.auditMode, "tester_refund");
  assert.equal(body.refundStatus, "succeeded");
  assert.equal(body.refundAmountMinor, 78);
  assert.equal(body.refundCurrency, "CAD");
  assert.equal(body.originalPlatformNetGbpMinor, 156);
  assert.equal(body.retainedAfterTesterRefundGbpMinor, 114);
  assert.equal(body.minimumMarginVerified, true);
  assert.equal(body.developerRefundVerified, false);
  assert.equal(body.developerAllowanceRefundMinor, 0);
  assert.equal(body.reconciliationStatus, "manual_review");
  assert.equal(h.stripePosts.length, 1);
  assert.equal(h.stripePosts[0].values.amount, "78");
  assert.equal(h.stripePosts[0].idempotencyKey, "playtested-sandbox-tester-fee-audit-" + cadLedgerId);
  assert.equal(h.ledger.tester_reimbursement_status, "succeeded");
  assert.equal(h.ledger.developer_allowance_refund_status, "not_required");
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
  assert.equal(h.ledger.platform_fee_refund_net_minor, -42);
  assert.equal(h.ledger.platform_fee_retained_after_tester_refund_gbp_minor, 114);
  assert.ok(!h.stripePosts.some(x => x.path.startsWith("charges/")),
    "the audit must not issue a developer allowance/charge refund");
  const retry = await h.route.POST(request("cad"));
  assert.equal(retry.status, 200);
  assert.equal(h.stripePosts.length, 1, "a retry must never create a second tester reimbursement");
}

// USD: read-only verification of the tester refund, developer unused-allowance
// refund and actual platform-side fee/refund BalanceTransactions.
{
  const h = harness({ currency: "usd" });
  const response = await h.route.POST(request("usd"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.sandbox, true);
  assert.equal(body.currency, "USD");
  assert.equal(body.auditMode, "read_only");
  assert.equal(body.refundStatus, "succeeded");
  assert.equal(body.refundAmountMinor, 67);
  assert.equal(body.refundCurrency, "USD");
  assert.equal(body.originalPlatformNetGbpMinor, 150);
  assert.equal(body.retainedAfterTesterRefundGbpMinor, 115);
  assert.equal(body.minimumMarginVerified, true);
  assert.equal(body.developerRefundVerified, true);
  assert.equal(body.developerAllowanceRefundMinor, 1);
  assert.equal(body.connectedChargeNetMinor, 934);
  assert.equal(body.connectedDeveloperRefundNetMinor, -1);
  assert.equal(body.connectedTesterNetAfterReconciliationMinor, 1000);
  assert.equal(body.reconciliationStatus, "reconciled");
  assert.equal(h.ledger.connected_tester_net_after_reconciliation_minor, 1000);
  assert.equal(h.stripePosts.length, 0, "the USD audit must not create any new Stripe refunds");
  assert.equal(h.stripePosts.length, 0, "the USD audit must not create any new Stripe refunds");
  assert.equal(h.ledger.processing_reconciliation_status, "reconciled");
  assert.equal(h.ledger.platform_fee_refund_net_minor, -35);
}

// If a refund's GBP impact leaves less than £1.00, it is recorded for review only.
{
  const h = harness({ currency: "cad", refundNet: -60 });
  const response = await h.route.POST(request("cad"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.retainedAfterTesterRefundGbpMinor, 96);
  assert.equal(body.minimumMarginVerified, false);
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
}

// A delayed Stripe BalanceTransaction is not treated as a successful reconciliation.
{
  const h = harness({ currency: "cad", missingBalanceTransaction: true });
  const response = await h.route.POST(request("cad"));
  assert.equal(response.status, 202);
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
  assert.equal(h.ledger.platform_fee_refund_status, "pending");
}

// The route is pinned to the designated developer, ledger records and test-mode Stripe key.
{
  const h = harness({ currency: "cad", userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  assert.equal((await h.route.POST(request("cad"))).status, 403);
  assert.equal(h.stripePosts.length, 0);
}
{
  const h = harness({ currency: "cad", chargeLedgerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
  assert.equal((await h.route.POST(request("cad"))).status, 409);
  assert.equal(h.stripePosts.length, 0);
}
{
  const h = harness({ currency: "cad", liveSecret: true });
  assert.equal((await h.route.POST(request("cad"))).status, 503);
  assert.equal(h.stripePosts.length, 0);
}

console.log("PASS private CAD tester refund and read-only USD audit: actual GBP platform margin, no duplicate or developer refunds.");
