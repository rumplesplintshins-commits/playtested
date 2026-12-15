import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { testerTipNotificationsEnabled } from "../lib/tester-tips/notifications-enabled.mjs";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [route, selector, status, checkout, quote, migration, notificationGate, feedbackUsefulness, supportedCountries, managedMerchant, sandboxConnect] = await Promise.all([
  read("../app/api/tester-tips/connect/route.ts"),
  read("../app/components/TesterPayoutSetup.tsx"),
  read("../app/api/tester-tips/connect/status/route.ts"),
  read("../app/api/tester-tips/checkout/route.ts"),
  read("../app/api/tester-tips/quote/route.ts"),
  read("../supabase/migrations/20261214095000_tester_tip_standard_managed_accounts.sql"),
  read("../lib/tester-tips/notifications-enabled.mjs"),
  read("../app/components/FeedbackUsefulness.tsx"),
  read("../lib/tester-tips/supported-countries.ts"),
  read("../lib/tester-tips/stripe-managed-merchant.ts"),
  read("../app/api/tester-tips/sandbox/connect/route.ts"),
]);

const serverCountries = [...supportedCountries.matchAll(/\["([A-Z]{2})",\s*"[^"]+"\]/g)].map(match => match[1]).sort();
assert.match(route, /new Set<string>\(TESTER_TIP_PAYOUT_COUNTRIES\)/,
  "the live payout API must use the shared four-region country allowlist");
assert.match(selector, /TESTER_TIP_PAYOUT_COUNTRY_GROUPS\.map/,
  "the payout selector must group actual countries under UK, EEA / Europe, USA and Canada");
assert.equal(serverCountries.length, 32, "supported payout countries must be GB, 30 EEA members, US and CA");
assert.ok(serverCountries.includes("US"), "United States must be selectable");
assert.ok(serverCountries.includes("CA"), "Canada must be selectable");
assert.ok(serverCountries.includes("LI") && serverCountries.includes("NO"),
  "the Stripe-supported EEA EFTA account countries must be selectable");
assert.ok(!serverCountries.includes("IS"),
  "Iceland is an EEA card-pricing country but is not currently offered for Stripe payout-account onboarding");
assert.ok(!serverCountries.includes("CH") && !serverCountries.includes("GI"),
  "Switzerland and Gibraltar must not be presented as EEA payout countries");

assert.match(route, /profiles"\)\.select\("roles"\)[\s\S]*roles\?\.includes\("tester"\)/,
  "only authenticated tester profiles may start onboarding");
assert.match(route, /tester_tip_get_standard_merchant_account/,
  "onboarding must check the separate Standard mapping");
assert.match(route, /fees_collector:\s*"stripe"/);
assert.match(route, /losses_collector:\s*"stripe"/);
assert.match(route, /dashboard:\s*"full"/);
assert.match(route, /type:\s*"account_onboarding"/);
assert.match(route, /existingCountry !== country[\s\S]*return reply\(409/,
  "an existing Stripe account country must not be silently changed");
assert.match(route, /getStripeManagedMerchantPricing\(existingAccount\)/,
  "an existing Standard account must be re-verified directly with Stripe before onboarding continues");
assert.match(route, /if \(!managedPricing\.ready\)[\s\S]*cannot be converted in place/,
  "an incorrectly configured existing Standard account must fail closed with a replacement-account recovery message");
assert.match(route, /createdCountry !== country[\s\S]*createdPricing = getStripeManagedMerchantPricing\(account\)[\s\S]*if \(!createdPricing\.ready\)/,
  "new account creation must verify the returned country and immutable Stripe-managed settings before saving the mapping");
assert.match(route, /if \(!existingCountry\)[\s\S]*could not verify the country/,
  "an existing account must fail closed when its Stripe country cannot be verified");
assert.match(sandboxConnect, /getStripeManagedMerchantPricing\(existingAccount\)/,
  "reopened sandbox accounts must be checked against their immutable Stripe-managed settings");
assert.match(sandboxConnect, /createdCountry !== country[\s\S]*getStripeManagedMerchantPricing\(account\)[\s\S]*if \(!getStripeManagedMerchantPricing\(account\)\.ready\)/,
  "new sandbox accounts must be checked against Stripe's returned country and immutable pricing settings before mapping");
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
assert.match(status, /tester_tip_has_legacy_express_account/,
  "status endpoint must identify legacy Express testers who need a new Standard account");
assert.match(status, /hasLegacyExpressAccount/,
  "status endpoint must expose the legacy migration state to the account UI");
assert.match(selector, /hasLegacyExpressAccount && status === "not_connected"/,
  "legacy Express testers must see a dedicated migration explanation");
assert.match(selector, /cannot be converted in place/,
  "the migration explanation must clarify that Express accounts are not converted in place");
assert.match(selector, /historical Playtested tip records are not deleted/,
  "the migration explanation must reassure testers that historical tip records are preserved");
assert.match(status, /cardPaymentsActive:\s*cardPaymentsStatus === "active"/);
for (const [name, source] of [["onboarding", route], ["status", status], ["quote", quote], ["checkout", checkout], ["sandbox onboarding", sandboxConnect]]) {
  assert.doesNotMatch(source, /["']controller["']/, name + " must not request the Accounts v1 controller field from the Accounts v2 API");
}
assert.match(managedMerchant, /record\.dashboard/,
  "Stripe Accounts v2 readiness must use the top-level dashboard field");
assert.doesNotMatch(managedMerchant, /record\.controller|stripe_dashboard/,
  "Stripe Accounts v2 readiness must not depend on the legacy Accounts v1 controller shape");

assert.match(status, /getStripeManagedMerchantPricing/,
  "payout-ready status must use the shared Stripe-managed account settings resolver");
assert.match(status, /stripePricingModelReady/,
  "payout-ready status must include the shared Stripe pricing-model readiness result");

assert.match(status, /const ready = cardPaymentsStatus === "active"/,
  "a Merchant account is ready when its v2 card_payments capability is active");
assert.match(status, /\n\s+ready,/);
assert.doesNotMatch(status, /capabilities\?\.\s*stripe_balance|payoutsStatus|payoutsActive/,
  "Merchant readiness must not depend on Recipient stripe_balance transfer capabilities");
assert.match(checkout, /tester_tip_get_merchant_account/);
assert.match(checkout, /getStripeManagedMerchantPricing/,
  "production checkout must use the shared Stripe-managed account settings resolver");
assert.match(checkout, /if \(!managedPricing\.ready\)/,
  "production checkout must fail closed unless the account is configured for Stripe-managed pricing");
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
assert.match(quote, /getStripeManagedMerchantPricing/,
  "the quote must use the shared Stripe-managed account settings resolver");
assert.match(quote, /if \(!managedPricing\.ready\)/,
  "the quote must fail closed unless the account is configured for Stripe-managed pricing");
assert.match(quote, /if \(cardPaymentsStatus !== "active"\)/,
  "quote must require an active Merchant card_payments capability");
assert.doesNotMatch(quote, /capabilities\?\.\s*stripe_balance|stripePayoutsStatus/,
  "direct-charge Merchant quote must not check Recipient transfer capabilities");

assert.match(feedbackUsefulness, /quoteOnly: true/,
  "private sandbox fee calculation must call the isolated test API in quote-only mode");
assert.match(feedbackUsefulness, /data\.feeVerificationPending === true/,
  "the UI must keep checkout disabled when the sandbox API has no verified allowance");
assert.match(feedbackUsefulness, /privateSandboxMode && Boolean\(tipQuote\.feeVerificationPending\)/,
  "the private sandbox checkout button must stay disabled while fee verification is pending");

assert.match(migration, /standard_merchant_stripe_account_id/);
assert.match(migration, /standard_merchant_stripe_account_id IS NULL/,
  "saving a Standard mapping must not overwrite a different existing mapping");
assert.match(migration, /standard_merchant_account_id_uidx|standard_merchant_stripe_account_id_uidx/,
  "Standard account IDs must be unique");

console.log("PASS Stripe Standard onboarding route regressions: UI/server country parity, US/Canada availability, tester-only access, Stripe-managed fee/loss responsibility, immutable account country, stable account idempotency, Standard-only status and checkout gating.");
