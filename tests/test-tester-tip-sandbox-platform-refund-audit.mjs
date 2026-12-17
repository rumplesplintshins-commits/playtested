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
assert.match(componentSource, /platform-refund-audit/);
assert.match(componentSource, /sandboxPayoutCountry === "CA" \|\| sandboxPayoutCountry === "US"/,
  "the refund audit control must be limited to the designated US/CAD sandbox account selections");
assert.match(componentSource, /Audit existing US sandbox refunds/);
assert.match(componentSource, /does not issue a developer refund or enable live payments/);

const developerId = "64acc8c1-c78d-47b8-b1d7-4fd9ac6e89d9";
const ledgerId = "dccd6bc2-3c01-42eb-b8b3-fc57e1b63fb2";
const feeId = "fee_1UnKUlPwNzsO3fyjGpgzeSw1";
const refundId = "fr_sandbox_cad_tester_refund";
const originalTxnId = "txn_1UnKUoPwNzpC8Mx8OXBeFEa4";
const refundTxnId = "txn_sandbox_fee_refund";

function harness({ userId = developerId, refundNet = -42, liveSecret = false, chargeLedgerId = ledgerId } = {}) {
  const ledger = {
    id: ledgerId,
    feedback_id: "899de923-42bf-4388-89bd-62d85afbed2f",
    developer_id: developerId,
    tester_id: "a4c98044-61ea-4999-a3cf-1d029a05bb32",
    stripe_account_id: "acct_test_sandbox",
    stripe_payment_intent_id: "pi_test_sandbox_cad",
    currency: "cad",
    status: "paid",
    stripe_livemode: false,
    tip_amount_pence: 1000,
    platform_fee_pence: 225,
    processing_fee_allowance_pence: 68,
    total_amount_pence: 1293,
    actual_processing_fee_pence: 78,
    actual_fx_fee_pence: 0,
    actual_unclassified_fee_pence: 0,
    stripe_card_country: "US",
    stripe_application_fee_id: feeId,
    stripe_application_fee_refund_id: null,
    application_fee_refund_pence: 0,
    tester_reimbursement_status: "manual_review",
    developer_allowance_refund_pence: 0,
    developer_allowance_refund_status: "manual_review",
    processing_reconciliation_status: "manual_review",
    platform_fee_balance_transaction_id: originalTxnId,
    platform_fee_settlement_currency: "gbp",
    platform_fee_settlement_amount_minor: 159,
    platform_fee_settlement_fee_minor: 3,
    platform_fee_settlement_net_minor: 156,
    platform_fee_net_gbp_minor: 156,
    platform_fee_refund_status: "not_started",
  };
  const updates = [];
  const stripeGets = [];
  const stripePosts = [];
  let created = false;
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
                  assert.equal(id, ledgerId);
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
        created = true;
        return { id: refundId, amount: Number(values.amount), currency: "cad", fee: feeId, balance_transaction: refundTxnId };
      },
      stripeSandboxV1Get: async path => {
        stripeGets.push(path);
        if (path === "payment_intents/pi_test_sandbox_cad") return {
          id: "pi_test_sandbox_cad", livemode: false, latest_charge: "ch_test_sandbox_cad",
          metadata: { tester_tip_sandbox_id: chargeLedgerId },
        };
        if (path === "charges/ch_test_sandbox_cad") return {
          id: "ch_test_sandbox_cad", livemode: false, payment_intent: "pi_test_sandbox_cad",
          application_fee: feeId, amount: 1293, currency: "cad",
        };
        if (path === "application_fees/fee_1UnKUlPwNzsO3fyjGpgzeSw1") return {
          id: feeId, livemode: false, charge: "ch_test_sandbox_cad",
          amount: 293, amount_refunded: created ? 78 : 0, currency: "cad",
          balance_transaction: originalTxnId,
        };
        if (path === "balance_transactions/txn_1UnKUoPwNzpC8Mx8OXBeFEa4") return {
          id: originalTxnId, type: "application_fee", amount: 159, fee: 3, net: 156,
          currency: "gbp", exchange_rate: 0.541639, source: feeId, fee_details: [],
        };
        if (path === "application_fees/fee_1UnKUlPwNzsO3fyjGpgzeSw1/refunds?limit=100") return {
          data: created ? [{
            id: refundId, amount: 78, currency: "cad", fee: feeId,
            balance_transaction: refundTxnId,
            metadata: { tester_tip_sandbox_id: ledgerId, purpose: "tester_processing_fee_reimbursement" },
          }] : [],
          has_more: false,
        };
        if (path === "application_fees/fee_1UnKUlPwNzsO3fyjGpgzeSw1/refunds/fr_sandbox_cad_tester_refund") return {
          id: refundId, amount: 78, currency: "cad", fee: feeId, balance_transaction: refundTxnId,
          metadata: { tester_tip_sandbox_id: ledgerId, purpose: "tester_processing_fee_reimbursement" },
        };
        if (path === "balance_transactions/txn_sandbox_fee_refund") return {
          id: refundTxnId, type: "application_fee_refund", amount: refundNet, fee: 0,
          net: refundNet, currency: "gbp", source: refundId, exchange_rate: 0.54,
          fee_details: [],
        };
        if (path.startsWith("balance_transactions?")) return { data: [], has_more: false };
        throw new Error("Unexpected Stripe sandbox GET: " + path);
      },
    };
    throw new Error("Unexpected import: " + name);
  };
  const exports = {};
  new Function("exports", "require", routeJs)(exports, mockRequire);
  return { route: exports, ledger, updates, stripeGets, stripePosts };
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

// An administrator/developer-confirmed CAD sandbox audit reimburses only the
// tester's actual CAD processing fee, then records the real GBP platform debit.
{
  const h = harness();
  const response = await h.route.POST(request("cad"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.sandbox, true);
  assert.equal(body.refundStatus, "succeeded");
  assert.equal(body.refundAmountMinor, 78);
  assert.equal(body.refundCurrency, "CAD");
  assert.equal(body.originalPlatformNetGbpMinor, 156);
  assert.equal(body.retainedAfterTesterRefundGbpMinor, 114);
  assert.equal(body.minimumMarginVerified, true);
  assert.equal(body.developerAllowanceRefundMinor, 0);
  assert.equal(body.reconciliationStatus, "manual_review");
  assert.equal(h.stripePosts.length, 1);
  assert.equal(h.stripePosts[0].values.amount, "78");
  assert.equal(h.stripePosts[0].idempotencyKey, "playtested-sandbox-cad-tester-fee-audit-" + ledgerId);
  assert.equal(h.ledger.tester_reimbursement_status, "succeeded");
  assert.equal(h.ledger.developer_allowance_refund_status, "not_required");
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
  assert.equal(h.ledger.platform_fee_refund_net_minor, -42);
  assert.equal(h.ledger.platform_fee_retained_after_tester_refund_gbp_minor, 114);
  assert.ok(!h.stripePosts.some(x => x.path.startsWith("charges/")),
    "the audit must not issue a developer allowance/charge refund");
  // A retry reuses the saved FeeRefund and never creates another reimbursement.
  const retry = await h.route.POST(request("cad"));
  assert.equal(retry.status, 200);
  assert.equal(h.stripePosts.length, 1);
}

// A real test-mode exchange/fee overrun can leave less than £1.00; the evidence
// is still saved, but the route must never label the minimum margin verified.
{
  const h = harness({ refundNet: -60 });
  const response = await h.route.POST(request());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.retainedAfterTesterRefundGbpMinor, 96);
  assert.equal(body.minimumMarginVerified, false);
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
}

// The route is pinned to the exact sandbox developer and test record.
{
  const h = harness({ userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  assert.equal((await h.route.POST(request())).status, 403);
  assert.equal(h.stripePosts.length, 0);
}
{
  const h = harness({ chargeLedgerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
  assert.equal((await h.route.POST(request())).status, 409);
  assert.equal(h.stripePosts.length, 0);
}
{
  const h = harness({ liveSecret: true });
  assert.equal((await h.route.POST(request())).status, 503);
  assert.equal(h.stripePosts.length, 0);
}

console.log("PASS private CAD sandbox refund audit: real platform refund BalanceTransaction, GBP retained margin and no developer refund.");
