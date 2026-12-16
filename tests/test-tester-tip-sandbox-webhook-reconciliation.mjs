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

const processingHelpers = await loadTypeScript("../lib/tester-tips/processing-fee.ts");
const feeHelpers = await loadTypeScript("../lib/tester-tips/sandbox-processing-reconciliation.ts", {
  "@/lib/tester-tips/processing-fee": processingHelpers,
});
const webhookSource = await readFile(new URL("../app/api/stripe/sandbox-webhook/route.ts", import.meta.url), "utf8");
const webhookJs = ts.transpileModule(webhookSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function createHarness({ actualFee = 54, allowance = 54, platformFee = 100, cardCountry = "GB", fx = false, settlementCurrency = "gbp", exchangeRate = null, platformSettlementFee = 0 } = {}) {
  const ledger = {
    id: "00000000-0000-4000-8000-000000000001",
    status: "checkout_created",
    stripe_account_id: "acct_sandbox_123",
    stripe_payment_intent_id: null,
    total_amount_pence: 1000 + platformFee + allowance,
    tip_amount_pence: 1000,
    platform_fee_pence: platformFee,
    processing_fee_allowance_pence: allowance,
    estimated_card_country: cardCountry,
    stripe_application_fee_id: null,
    stripe_application_fee_refund_id: null,
    stripe_developer_refund_id: null,
    tester_reimbursement_status: "not_started",
    developer_allowance_refund_status: "not_started",
    processing_reconciliation_status: "not_started",
  };
  const updates = [];
  const events = [];
  const stripeGets = [];
  const stripePosts = [];
  const duplicateEventIds = new Set();

  const admin = {
    schema(schemaName) {
      assert.equal(schemaName, "playtested_studios");
      return {
        from(tableName) {
          if (tableName === "tester_tip_sandbox_ledger") {
            return {
              select() {
                const query = {
                  eq() { return query; },
                  async maybeSingle() { return { data: ledger, error: null }; },
                };
                return query;
              },
              update(patch) {
                const apply = () => {
                  Object.assign(ledger, structuredClone(patch));
                  updates.push(structuredClone(patch));
                  return { error: null };
                };
                const chain = {
                  eq(_column, id) { assert.equal(id, ledger.id); return chain; },
                  neq(_column, value) {
                    if (value === "refunded" && ledger.status === "refunded") return chain;
                    return chain;
                  },
                  then(resolve, reject) { return Promise.resolve(apply()).then(resolve, reject); },
                };
                return chain;
              },
            };
          }
          if (tableName === "tester_tip_sandbox_events") {
            return {
              async insert(row) {
                if (duplicateEventIds.has(row.stripe_event_id)) return { error: { code: "23505" } };
                duplicateEventIds.add(row.stripe_event_id);
                events.push(structuredClone(row));
                return { error: null };
              },
              async upsert(row) {
                const index = events.findIndex(existing => existing.stripe_event_id === row.stripe_event_id);
                if (index >= 0) {
                  events[index] = structuredClone(row);
                } else {
                  duplicateEventIds.add(row.stripe_event_id);
                  events.push(structuredClone(row));
                }
                return { error: null };
              },
            };
          }
          throw new Error("Unexpected sandbox table: " + tableName);
        },
      };
    },
  };

  const mockRequire = name => {
    if (name === "next/server") {
      return { NextResponse: { json: (body, init) => Response.json(body, init) } };
    }
    if (name === "@/lib/tester-tips/server") {
      return {
        createAdminClient: () => admin,
        verifyStripeWebhook: () => true,
      };
    }
    if (name === "@/lib/tester-tips/sandbox") {
      return {
        stripeSandboxV1Get: async (path, connectedAccountId) => {
          stripeGets.push({ path, connectedAccountId });
          if (path.startsWith("payment_intents/")) {
            return {
              latest_charge: "ch_sandbox_123",
              metadata: { card_country_estimate: cardCountry },
            };
          }
          if (path.startsWith("charges/")) {
            return {
              id: "ch_sandbox_123",
              application_fee: "fee_sandbox_123",
              amount: ledger.total_amount_pence,
              amount_refunded: 0,
              currency: "gbp",
              balance_transaction: "txn_sandbox_123",
              payment_method_details: {
                type: "card",
                card: { country: cardCountry, brand: "visa", funding: "debit" },
              },
            };
          }
          if (path === "balance_transactions/txn_platform_123") {
            return {
              currency: "gbp", amount: platformFee + allowance, fee: platformSettlementFee,
              net: platformFee + allowance - platformSettlementFee, exchange_rate: null, fee_details: [],
            };
          }
          if (path.startsWith("balance_transactions/")) {
            const applicationFeeSettlementMinor = settlementCurrency === "gbp"
              ? platformFee + allowance
              : Math.ceil((platformFee + allowance) * exchangeRate);
            const fxFeeMinor = fx ? 5 : 0;
            return {
              currency: settlementCurrency,
              exchange_rate: exchangeRate,
              fee: actualFee + applicationFeeSettlementMinor + fxFeeMinor,
              net: ledger.total_amount_pence - (actualFee + applicationFeeSettlementMinor + fxFeeMinor),
              fee_details: [
                { type: "stripe_fee", amount: actualFee, currency: settlementCurrency, description: "Stripe processing fees" },
                ...(fx ? [{ type: "stripe_fee", amount: fxFeeMinor, currency: settlementCurrency, description: "Stripe currency conversion fee" }] : []),
                { type: "application_fee", amount: applicationFeeSettlementMinor, currency: settlementCurrency, description: "Playtested application fee" },
              ],
            };
          }
          if (path.startsWith("application_fees/")) {
            return {
              id: "fee_sandbox_123",
              amount: platformFee + allowance,
              amount_refunded: 0,
              currency: "gbp",
              balance_transaction: "txn_platform_123",
            };
          }
          throw new Error("Unexpected Stripe GET: " + path);
        },
        stripeSandboxV1Post: async (path, values, idempotencyKey, connectedAccountId) => {
          stripePosts.push({ path, values: structuredClone(values), idempotencyKey, connectedAccountId });
          const id = path.startsWith("application_fees/") ? "fr_application_123" : "re_charge_123";
          return { id, amount: Number(values.amount), status: "succeeded" };
        },
      };
    }
    if (name === "@/lib/tester-tips/sandbox-processing-reconciliation") return feeHelpers;
    throw new Error("Unexpected import: " + name);
  };

  const exports = {};
  new Function("exports", "require", webhookJs)(exports, mockRequire);
  return {
    webhook: exports, ledger, updates, events, stripeGets, stripePosts,
    seedExistingSnapshot(payload = { actualCardCountry: null, expectedTesterNetRewardPence: null }) {
      const row = {
        stripe_event_id: "sandbox_fee_snapshot_evt_sandbox_paid_1",
        event_type: "sandbox.fee_snapshot",
        sandbox_ledger_id: ledger.id,
        payload,
      };
      duplicateEventIds.add(row.stripe_event_id);
      events.push(row);
    },
  };
}

async function deliver(harness, eventId = "evt_sandbox_paid_1") {
  const event = {
    id: eventId,
    type: "checkout.session.completed",
    livemode: false,
    account: "acct_sandbox_123",
    data: {
      object: {
        object: "checkout.session",
        id: "cs_sandbox_123",
        payment_status: "paid",
        payment_intent: "pi_sandbox_123",
        metadata: { tester_tip_sandbox_id: harness.ledger.id },
      },
    },
  };
  return harness.webhook.POST(new Request("https://playtested-preview.onrender.com/api/stripe/sandbox-webhook", {
    method: "POST",
    headers: { "stripe-signature": "sandbox-test-signature" },
    body: JSON.stringify(event),
  }));
}

process.env.STRIPE_SANDBOX_WEBHOOK_SECRET = "whsec_sandbox_test";

// A £5 UK payout with a US-issued card was quoted using the domestic
// 37p estimate. Stripe charged 40p. The £1.00 Playtested fee cannot absorb
// the 3p overrun without breaching the £1.00 retained floor, so no partial
// reimbursement is attempted and the record is explicitly held for review.
{
  const h = createHarness({ actualFee: 40, allowance: 37, platformFee: 100, cardCountry: "US" });
  const response = await deliver(h, "evt_sandbox_shortfall_1");
  assert.equal(response.status, 200);
  assert.equal(h.ledger.status, "paid");
  assert.equal(h.ledger.actual_processing_fee_pence, 40);
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
  assert.equal(h.ledger.tester_reimbursement_status, "manual_review");
  assert.equal(h.ledger.developer_allowance_refund_status, "manual_review");
  assert.equal(h.stripePosts.length, 0,
    "the system must not partially reimburse or breach the minimum retained margin");
  const snapshot = h.events.find(row => row.event_type === "sandbox.fee_snapshot");
  assert.equal(snapshot.payload.platformShortfallPence, 3);
  assert.equal(snapshot.payload.platformFeeRetainedPence, 100);
}

// A UK £10 tip uses a 60p allowance (the 54p estimate rounded up to 10p).
// The unused 6p goes back to the developer after the tester is reimbursed.
{
  const h = createHarness({ actualFee: 54, allowance: 60, platformFee: 100, cardCountry: "GB" });
  const response = await deliver(h);
  assert.equal(response.status, 200);
  assert.equal(h.ledger.status, "paid");
  assert.equal(h.ledger.stripe_card_country, "GB");
  assert.equal(h.ledger.estimated_card_country, "GB");
  assert.equal(h.ledger.actual_processing_fee_pence, 54);
  assert.equal(h.ledger.application_fee_refund_pence, 60);
  assert.equal(h.ledger.developer_allowance_refund_pence, 6);
  assert.equal(h.ledger.tester_reimbursement_status, "succeeded");
  assert.equal(h.ledger.developer_allowance_refund_status, "succeeded");
  assert.equal(h.ledger.processing_reconciliation_status, "reconciled");
  assert.equal(h.ledger.platform_fee_balance_transaction_id, "txn_platform_123");
  assert.equal(h.ledger.platform_fee_settlement_currency, "gbp");
  assert.equal(h.ledger.platform_fee_settlement_amount_minor, 160);
  assert.equal(h.ledger.platform_fee_settlement_net_minor, 160);
  assert.equal(h.ledger.platform_fee_net_gbp_minor, 160);
  assert.equal(h.stripePosts.length, 2);
  assert.match(h.stripePosts[0].path, /^application_fees\/fee_sandbox_123\/refunds$/);
  assert.equal(h.stripePosts[0].values.amount, "60");
  assert.match(h.stripePosts[1].path, /^charges\/ch_sandbox_123\/refunds$/);
  assert.equal(h.stripePosts[1].values.amount, "6");
  assert.equal(h.stripePosts[1].values.refund_application_fee, "false");
  assert.equal(h.stripePosts[1].connectedAccountId, "acct_sandbox_123");
  assert.equal(h.stripePosts[0].connectedAccountId, undefined,
    "application-fee refunds must be made on the platform account, not with Stripe-Account");
  const snapshot = h.events.find(row => row.event_type === "sandbox.fee_snapshot");
  assert.equal(snapshot.payload.balanceTransactionTotalFeeMinor, 214,
    "BalanceTransaction.fee includes the application fee as well as the Stripe fee");
  assert.equal(snapshot.payload.actualProcessingFeePence, 54);
  assert.equal(snapshot.payload.expectedTesterNetRewardPence, 1000);
  assert.equal(snapshot.payload.connectedTesterNetAfterReconciliationSettlementMinor, 1000);
}

// An unused 40p allowance is returned to the developer as a charge refund,
// while the tester reimbursement remains large enough to restore £10 net.
{
  const h = createHarness({ actualFee: 50, allowance: 90, platformFee: 100, cardCountry: "FR" });
  const response = await deliver(h);
  assert.equal(response.status, 200);
  assert.equal(h.ledger.stripe_card_country, "FR");
  assert.equal(h.ledger.actual_processing_fee_pence, 50);
  assert.equal(h.ledger.actual_fx_fee_pence, 0);
  assert.equal(h.ledger.platform_fee_retained_pence, 100);
  assert.equal(h.ledger.application_fee_refund_pence, 90);
  assert.equal(h.ledger.developer_allowance_refund_pence, 40);
  assert.equal(h.ledger.processing_reconciliation_status, "reconciled");
  assert.equal(h.stripePosts.length, 2);
  assert.match(h.stripePosts[1].path, /^charges\/ch_sandbox_123\/refunds$/);
  assert.equal(h.stripePosts[1].values.amount, "40");
  assert.equal(h.stripePosts[1].values.refund_application_fee, "false");
  assert.equal(h.stripePosts[1].connectedAccountId, "acct_sandbox_123");
  const snapshot = h.events.find(row => row.event_type === "sandbox.fee_snapshot").payload;
  assert.equal(snapshot.expectedTesterNetRewardPence, 1000);
  assert.equal(snapshot.connectedTesterNetAfterReconciliationSettlementMinor, 1000);
}

// A 6p overrun can be absorbed while preserving the £1 minimum.
{
  const h = createHarness({ actualFee: 66, allowance: 60, platformFee: 106 });
  const response = await deliver(h);
  assert.equal(response.status, 200);
  assert.equal(h.ledger.application_fee_refund_pence, 66);
  assert.equal(h.ledger.developer_allowance_refund_pence, 0);
  assert.equal(h.ledger.processing_shortfall_pence, 0);
  assert.equal(h.ledger.platform_fee_absorbed_pence, 6);
  assert.equal(h.ledger.platform_fee_retained_pence, 100);
  assert.equal(h.ledger.processing_reconciliation_status, "reconciled");
}

// The connected charge may reconcile, but the platform must independently
// retain at least £1 after Stripe's own application-fee settlement costs.
{
  const h = createHarness({ actualFee: 54, allowance: 60, platformFee: 100, platformSettlementFee: 1 });
  const response = await deliver(h);
  assert.equal(response.status, 200);
  assert.equal(h.ledger.platform_fee_settlement_net_minor, 159);
  assert.equal(h.ledger.platform_fee_net_gbp_minor, 159);
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
  assert.equal(h.ledger.tester_reimbursement_status, "manual_review");
  assert.equal(h.ledger.developer_allowance_refund_status, "manual_review");
  assert.equal(h.stripePosts.length, 0,
    "the webhook must not refund the tester if platform-side Stripe costs leave less than £1 net");
}

// An overrun beyond the 10p buffer is held for manual review.
{
  const h = createHarness({ actualFee: 125, allowance: 70, platformFee: 110 });
  const response = await deliver(h);
  assert.equal(response.status, 200);
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
  assert.equal(h.ledger.tester_reimbursement_status, "manual_review");
  assert.equal(h.ledger.application_fee_refund_pence, 0);
  assert.equal(h.ledger.developer_allowance_refund_status, "manual_review");
  assert.equal(h.ledger.platform_fee_absorbed_pence, 10);
  assert.equal(h.ledger.platform_fee_retained_pence, 100);
  assert.equal(h.stripePosts.length, 0);
}

// Cross-currency fee details are recorded in settlement currency and converted
// to GBP pence for audit, but automatic refunds remain held for review.
{
  const h = createHarness({ actualFee: 73, allowance: 78, platformFee: 100, fx: true, settlementCurrency: "usd", exchangeRate: 1.28508 });
  const response = await deliver(h);
  assert.equal(response.status, 200);
  assert.equal(h.ledger.processing_reconciliation_status, "manual_review");
  assert.equal(h.ledger.tester_reimbursement_status, "manual_review");
  assert.equal(h.ledger.application_fee_refund_pence, 0);
  assert.equal(h.stripePosts.length, 0);
}

// Replaying an event from before reconciliation was deployed must refresh
// its existing fee snapshot, not leave the old incomplete payload in place.
{
  const h = createHarness({ actualFee: 56, allowance: 80, platformFee: 100, cardCountry: "US" });
  h.seedExistingSnapshot();
  const response = await deliver(h);
  assert.equal(response.status, 200);
  const snapshots = h.events.filter(row => row.event_type === "sandbox.fee_snapshot");
  assert.equal(snapshots.length, 1, "a replay must update the existing snapshot rather than duplicate it");
  assert.equal(snapshots[0].payload.actualCardCountry, "US");
  assert.equal(snapshots[0].payload.actualProcessingFeePence, 56);
  assert.equal(snapshots[0].payload.expectedTesterNetRewardPence, 1000);
  assert.equal(snapshots[0].payload.connectedTesterNetAfterReconciliationSettlementMinor, 1000);
  assert.equal(h.ledger.processing_reconciliation_status, "reconciled");
}

// An event retry must not create a second application-fee refund.
{
  const h = createHarness({ actualFee: 54, allowance: 60, platformFee: 100 });
  assert.equal((await deliver(h)).status, 200);
  assert.equal((await deliver(h)).status, 200);
  assert.equal(h.stripePosts.length, 2);
  assert.equal(h.stripePosts[0].values.amount, "60");
  assert.equal(h.stripePosts[1].values.amount, "6");
  assert.equal(h.ledger.stripe_application_fee_refund_id, "fr_application_123");
  assert.equal(h.ledger.processing_reconciliation_status, "reconciled");
}

console.log("PASS sandbox webhook reconciliation: full tester net reward, unused-allowance return, £1 retained-margin floor, FX hold, and duplicate-event idempotency.");
