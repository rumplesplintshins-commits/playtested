import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { testerTipNotificationsEnabled } from "../lib/tester-tips/notifications-enabled.mjs";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [route, selector, status, checkout, quote, migration, notificationGate, sandboxCheckout, sandboxAuth, sandboxConnect, feedbackUsefulness] = await Promise.all([
  read("../app/api/tester-tips/connect/route.ts"),
  read("../app/components/TesterPayoutSetup.tsx"),
  read("../app/api/tester-tips/connect/status/route.ts"),
  read("../app/api/tester-tips/checkout/route.ts"),
  read("../app/api/tester-tips/quote/route.ts"),
  read("../supabase/migrations/20261213100000_tester_tip_standard_managed_accounts.sql"),
  read("../lib/tester-tips/notifications-enabled.mjs"),
  read("../app/api/tester-tips/sandbox/checkout/route.ts"),
  read("../lib/tester-tips/sandbox-auth.ts"),
  read("../app/api/tester-tips/sandbox/connect/route.ts"),
  read("../app/components/FeedbackUsefulness.tsx"),
]);

const serverCountries = [...route.match(/ALLOWED_PAYOUT_COUNTRIES = new Set\(\[([^\]]+)\]/)[1].matchAll(/"([A-Z]{2})"/g)].map(match => match[1]).sort();
const uiCountries = [...selector.match(/const payoutCountries = \[([\s\S]*?)\n  \];/)[1].matchAll(/\["([A-Z]{2})","[^"]+"\]/g)].map(match => match[1]).sort();
assert.deepEqual(uiCountries, serverCountries, "UI country options must exactly match the server allowlist");
assert.ok(serverCountries.includes("US"), "United States must be selectable");
assert.ok(serverCountries.includes("CA"), "Canada must be selectable");

assert.match(route, /profiles"\)\.select\("roles"\)[\s\S]*roles\?\.includes\("tester"\)/,
  "only authenticated tester profiles may start onboarding");
assert.match(route, /tester_tip_get_standard_merchant_account/,
  "onboarding must check the separate Standard mapping");
assert.match(route, /fees_collector:\s*"stripe"/);
assert.match(route, /losses_collector:\s*"stripe"/);
assert.match(route, /dashboard:\s*"full"/);
assert.match(route, /fees_collector:\s*"stripe"/,
  "new Standard Merchant accounts must let Stripe collect its own processing fees");
assert.match(route, /losses_collector:\s*"stripe"/,
  "new Standard Merchant accounts must assign negative-balance liability to Stripe");
assert.match(route, /type:\s*"account_onboarding"/);
assert.match(route, /existingCountry !== country[\s\S]*return reply\(409/,
  "an existing Stripe account country must not be silently changed");
assert.match(route, /playtested-tester-merchant-v2-\$\{user\.id\}/,
  "Stripe account creation idempotency key must be stable across country retries");
assert.doesNotMatch(route, /playtested-tester-merchant-v2-\$\{country\}/,
  "country changes must not create a second account through a different idempotency key");

assert.match(notificationGate, /PLAYTESTED_TESTER_TIP_NOTIFICATIONS_ENABLED === "true"/,
  "outbound tester-tip notifications must require explicit owner opt-in");
assert.match(quote, /testerTipNotificationsEnabled\(\)/,
  "quote route must gate both notification records and setup emails");
assert.match(checkout, /testerTipNotificationsEnabled\(\)/,
  "checkout route must gate both notification records and setup emails");
assert.match(status, /testerTipNotificationsEnabled\(\)/,
  "payout-ready notifications must remain disabled until owner opt-in");
const priorNotificationFlag = process.env.PLAYTESTED_TESTER_TIP_NOTIFICATIONS_ENABLED;
delete process.env.PLAYTESTED_TESTER_TIP_NOTIFICATIONS_ENABLED;
assert.equal(testerTipNotificationsEnabled(), false, "notifications must be disabled by default");
process.env.PLAYTESTED_TESTER_TIP_NOTIFICATIONS_ENABLED = "true";
assert.equal(testerTipNotificationsEnabled(), true, "notifications may be enabled only by explicit opt-in");
if (priorNotificationFlag === undefined) delete process.env.PLAYTESTED_TESTER_TIP_NOTIFICATIONS_ENABLED;
else process.env.PLAYTESTED_TESTER_TIP_NOTIFICATIONS_ENABLED = priorNotificationFlag;

assert.match(status, /tester_tip_get_merchant_account/,
  "status endpoint must read the Standard account mapping");
assert.match(status, /cardPaymentsActive:\s*cardPaymentsStatus === "active"/);
assert.match(status, /feesCollector === "stripe"/,
  "payout-ready status must confirm Stripe collects processing fees");
assert.match(status, /lossesCollector === "stripe"/,
  "payout-ready status must confirm Stripe owns negative-balance liability");
assert.match(status, /dashboard === "full"/,
  "payout-ready status must confirm a full Stripe dashboard");
assert.match(status, /const ready = cardPaymentsStatus === "active"/,
  "a Merchant account is ready when its v2 card_payments capability is active");
assert.match(status, /\n\s+ready,/);
assert.doesNotMatch(status, /capabilities\?\.\s*stripe_balance|payoutsStatus|payoutsActive/,
  "Merchant readiness must not depend on Recipient stripe_balance transfer capabilities");
assert.match(checkout, /tester_tip_get_merchant_account/);
assert.match(checkout, /feesCollector !== "stripe"/,
  "production checkout must block accounts that are not on Stripe-managed pricing");
assert.match(checkout, /lossesCollector !== "stripe"/,
  "production checkout must block accounts that do not use Stripe-covered negative balances");
assert.match(checkout, /dashboard !== "full"/,
  "production checkout must block accounts without the full Stripe dashboard");
assert.match(checkout, /if \(cardPaymentsStatus !== "active"\)/,
  "tips must remain blocked until the Merchant card_payments capability is active");
assert.doesNotMatch(checkout, /capabilities\?\.\s*stripe_balance|stripePayoutsStatus/,
  "direct-charge Merchant checkout must not check Recipient transfer capabilities");
assert.match(checkout, /sendTesterPayoutSetupEmail/,
  "testers who need setup must receive an email notification");
assert.match(quote, /notify_tester_tip_standard_account_required/);
assert.match(quote, /notify_tester_tip_payout_setup_required/);
assert.match(quote, /sendTesterPayoutSetupEmail/,
  "the initial quote attempt must notify testers because checkout is not reached when quoting is blocked");
assert.match(quote, /feesCollector !== "stripe"/,
  "the quote must reject accounts not configured for Stripe-managed pricing");
assert.match(quote, /if \(cardPaymentsStatus !== "active"\)/,
  "quote must require an active Merchant card_payments capability");
assert.doesNotMatch(quote, /capabilities\?\.\s*stripe_balance|stripePayoutsStatus/,
  "direct-charge Merchant quote must not check Recipient transfer capabilities");

const sandboxOrigins = ["https://playtested.co.uk", "https://playtested-preview.onrender.com"].filter(origin => sandboxAuth.includes(`"${origin}"`));
assert.deepEqual(sandboxOrigins, [
  "https://playtested.co.uk",
  "https://playtested-preview.onrender.com",
], "only the production app and isolated preview app may call the private sandbox API");
assert.match(sandboxAuth, /supabase\.auth\.getUser\(token\)/,
  "sandbox requests must validate the caller bearer token with Supabase Auth");
assert.match(sandboxConnect, /user\.id !== TESTER_ID/,
  "sandbox account creation must remain restricted to the designated tester identity");
assert.doesNotMatch(sandboxAuth, /Access-Control-Allow-Origin": "\\*"/,
  "sandbox CORS must never allow every origin");

assert.match(feedbackUsefulness, /quoteOnly: true/,
  "private sandbox fee calculation must call the isolated test API in quote-only mode");
assert.match(feedbackUsefulness, /data\.feeVerificationPending === true/,
  "the UI must keep checkout disabled when the sandbox API has no verified allowance");
assert.match(feedbackUsefulness, /privateSandboxMode && Boolean\(tipQuote\.feeVerificationPending\)/,
  "the private sandbox checkout button must stay disabled while fee verification is pending");

assert.match(sandboxCheckout, /if \(cardStatus !== "active"\)/,
  "private sandbox Merchant checkout must require active card_payments capability");
assert.doesNotMatch(sandboxCheckout, /capabilities\?\.stripe_balance|payoutStatus/,
  "private sandbox Merchant checkout must not check Recipient transfer capabilities");

assert.match(migration, /standard_merchant_stripe_account_id/);
assert.match(migration, /standard_merchant_stripe_account_id IS NULL/,
  "saving a Standard mapping must not overwrite a different existing mapping");
assert.match(migration, /standard_merchant_account_id_uidx|standard_merchant_stripe_account_id_uidx/,
  "Standard account IDs must be unique");

console.log("PASS Stripe Standard onboarding route regressions: UI/server country parity, US/Canada availability, tester-only access, Stripe-managed fee/loss responsibility, immutable account country, stable account idempotency, Standard-only status and checkout gating.");
