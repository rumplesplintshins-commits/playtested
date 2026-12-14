import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [checkout, connect, sandboxClient, webhook, usefulness, payoutUi, multiCountryMigration, perCountryLedgerMigration] = await Promise.all([
  read("../app/api/tester-tips/sandbox/checkout/route.ts"),
  read("../app/api/tester-tips/sandbox/connect/route.ts"),
  read("../lib/tester-tips/sandbox.ts"),
  read("../app/api/stripe/sandbox-webhook/route.ts"),
  read("../app/components/FeedbackUsefulness.tsx"),
  read("../app/components/TesterPayoutSetup.tsx"),
  read("../supabase/migrations/20261214120000_tester_tip_sandbox_multi_country_accounts.sql"),
  read("../supabase/migrations/20261214130000_tester_tip_sandbox_per_country_ledger.sql"),
]);

const uiCountries = [...payoutUi.match(/const payoutCountries = \[([\s\S]*?)\n  \];/)[1].matchAll(/\["([A-Z]{2})","[^"]+"\]/g)].map(match => match[1]).sort();
const apiCountriesMatch = connect.match(/const allowed = new Set\(\[([^\]]+)\]\)/);
const apiCountries = [...apiCountriesMatch[1].matchAll(/"([A-Z]{2})"/g)].map(match => match[1]).sort();
assert.deepEqual(uiCountries, apiCountries,
  "the sandbox country selector and server allowlist must be identical");
assert.match(payoutUi, /id="sandbox-payout-country"/,
  "sandbox country selection must be independent of the production payout-country selector");
assert.match(payoutUi, /setSandboxPayoutCountry\(event\.target\.value\)/,
  "sandbox country changes must update only the test account country");
assert.ok(["GB","US","CA","AT","BE","FR","DE","IE","IT","NL","ES","SE"].every(code => apiCountries.includes(code)),
  "UK, USA, Canada and core EEA countries must be available in sandbox onboarding");
assert.match(connect, /\.eq\("tester_id", TESTER_ID\)\.eq\("payout_country", country\)/,
  "sandbox onboarding must create or resume a separate account for each country");
assert.match(connect, /playtested-tip-sandbox-account-" \+ TESTER_ID \+ "-" \+ country/,
  "Stripe account idempotency must be country-scoped so different country accounts are not collapsed into one");
assert.match(checkout, /\.order\("updated_at", \{ ascending: false \}\)\.limit\(1\)/,
  "sandbox checkout must use the latest country account selected for the test");
assert.match(multiCountryMigration, /PRIMARY KEY \(tester_id, payout_country\)/,
  "sandbox schema must permit one account per tester and country");
assert.match(checkout, /\.eq\("feedback_id", FEEDBACK_ID\)\.eq\("stripe_account_id", account\.stripe_account_id\)/,
  "the duplicate checkout guard must be scoped to the selected country account");
assert.match(perCountryLedgerMigration, /feedback_id, stripe_account_id/,
  "sandbox ledger must allow one payment per feedback and country account while preventing same-country duplicates");
assert.match(checkout, /feeDiscoveryMode = !hasVerifiedAllowance/,
  "a missing verified rule must enter the explicit private sandbox discovery path");
assert.match(checkout, /const allowance = feeDiscoveryMode\s*\?\s*0/,
  "discovery mode must never invent or add a processing allowance");
assert.match(connect, /fees_collector:\s*"stripe"/,
  "the sandbox Merchant account must use Stripe-collected processing fees");
assert.match(sandboxClient, /STRIPE_SANDBOX_SECRET_KEY/,
  "sandbox operations must use a dedicated test-mode secret");
assert.match(checkout, /metadata\[fee_discovery_mode\]/,
  "the discovery mode must be auditable in Stripe metadata");
assert.match(sandboxClient, /startsWith\("sk_test_"\)/,
  "sandbox calls must reject live-mode keys");
assert.match(sandboxClient, /stripeSandboxV1Get/,
  "fee evidence must be retrieved through a sandbox-only API helper");
assert.ok(webhook.includes('`balance_transactions/${encodeURIComponent(balanceTransactionId)}`'),
  "the webhook must retrieve the actual connected-account BalanceTransaction");
assert.match(webhook, /sandbox\.fee_snapshot/,
  "the actual test-mode fee snapshot must be stored in the isolated sandbox events table");
assert.match(webhook, /requiresManualFxReview/,
  "cross-currency or possible FX fees must be flagged rather than guessed");
assert.match(webhook, /stripe_fx_fee/,
  "structured Stripe FX fee entries must be identified explicitly");
assert.match(usefulness, /Run sandbox inspection test/,
  "the private sandbox UI must clearly label the payment as a test-mode inspection");
assert.match(usefulness, /do not move real money and cannot establish the live processing or FX price/,
  "the UI must state that sandbox fee fields are not live pricing evidence");
assert.match(usefulness, /No real processing fee is charged or reimbursed/,
  "the discovery checkout must not imply that the tester has been reimbursed");
assert.match(usefulness, /Target tester tip/,
  "the inspection quote must distinguish the target tip from a reimbursed amount");
assert.match(usefulness, /feeDiscoveryMode !== true/,
  "a missing pricing rule may only bypass the disabled quote gate in explicit sandbox discovery mode");

console.log("PASS private sandbox fee inspection: test-key boundary, no invented allowance, connected-account BalanceTransaction snapshot, FX review, and no-live-pricing disclosure.");
