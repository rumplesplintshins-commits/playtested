import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [checkout, connect, sandboxClient, webhook, usefulness, payoutUi, multiCountryMigration, perCountryLedgerMigration, feeReconciliationMigration, processingHelper, processingFeeHelper, supportedCountries, sandboxConnect, sandboxStatus] = await Promise.all([
  read("../app/api/tester-tips/sandbox/checkout/route.ts"),
  read("../app/api/tester-tips/sandbox/connect/route.ts"),
  read("../lib/tester-tips/sandbox.ts"),
  read("../app/api/stripe/sandbox-webhook/route.ts"),
  read("../app/components/FeedbackUsefulness.tsx"),
  read("../app/components/TesterPayoutSetup.tsx"),
  read("../supabase/migrations/20261214120000_tester_tip_sandbox_multi_country_accounts.sql"),
  read("../supabase/migrations/20261214130000_tester_tip_sandbox_per_country_ledger.sql"),
  read("../supabase/migrations/20261214150000_tester_tip_sandbox_fee_reconciliation.sql"),
  read("../lib/tester-tips/sandbox-processing-reconciliation.ts"),
  read("../lib/tester-tips/processing-fee.ts"),
  read("../lib/tester-tips/supported-countries.ts"),
  read("../app/api/tester-tips/sandbox/connect/route.ts"),
  read("../app/api/tester-tips/sandbox/status/route.ts"),
]);

const supportedPayoutCountries = [...supportedCountries.matchAll(/\["([A-Z]{2})",\s*"[^"]+"\]/g)].map(match => match[1]).sort();
assert.equal(supportedPayoutCountries.length, 32,
  "payout coverage must be UK, Stripe-supported EEA countries, USA and Canada only");
assert.ok(["GB","US","CA","AT","BE","FR","DE","IE","IT","NL","ES","SE","LI","NO"].every(code => supportedPayoutCountries.includes(code)),
  "UK, USA, Canada and Stripe-supported EEA countries must be available for real tester accounts");
assert.ok(!supportedPayoutCountries.includes("GI") && !supportedPayoutCountries.includes("CH"),
  "Gibraltar and Switzerland are outside the requested EEA card corridor and are not included");
assert.match(connect, /new Set<string>\(TESTER_TIP_PAYOUT_COUNTRIES\)/,
  "sandbox account creation must use the shared supported-country list");
assert.match(sandboxConnect, /new Set<string>\(TESTER_TIP_PAYOUT_COUNTRIES\)/,
  "sandbox onboarding must use the shared supported-country list");
assert.match(sandboxStatus, /new Set<string>\(TESTER_TIP_PAYOUT_COUNTRIES\)/,
  "sandbox status must use the shared supported-country list");
assert.match(payoutUi, /TESTER_TIP_PAYOUT_COUNTRY_GROUPS\.map/,
  "tester payout selectors must group exact Stripe account countries into UK, EEA, USA and Canada");
assert.match(usefulness, /TESTER_TIP_PAYOUT_COUNTRY_GROUPS\.map/,
  "the private checkout payout selector must use the same grouped real account countries");
const cardOptions = [...usefulness.matchAll(/<option value="(GB|FR|US|CA)">/g)].map(match => match[1]);
assert.ok(["GB","FR","US","CA"].every(code => cardOptions.includes(code)),
  "card selectors must offer UK, EEA / Europe, USA and Canada");
assert.doesNotMatch(usefulness, /<option value="OTHER">/,
  "the customer-facing card selectors must not offer Other international");
assert.match(usefulness, /<option value="FR">EEA \/ Europe<\/option>/,
  "the customer sees one EEA / Europe card option rather than a France-only option");
assert.match(checkout, /!\["GB","FR","US","CA"\]\.includes\(body\.cardCountry\)/,
  "the sandbox API must reject card regions outside the four supported corridors");
assert.match(payoutUi, /id="sandbox-payout-country"/,
  "sandbox country selection must be independent of the production payout-country selector");
assert.match(payoutUi, /setSandboxPayoutCountry\(event\.target\.value\)/,
  "sandbox country changes must update only the test account country");
assert.ok(["GB","US","CA","AT","BE","FR","DE","IE","IT","NL","ES","SE","LI","NO"].every(code => supportedPayoutCountries.includes(code)),
  "UK, USA, Canada and core EEA countries must be available in sandbox onboarding");
assert.match(connect, /\.eq\("tester_id", TESTER_ID\)\.eq\("payout_country", country\)/,
  "sandbox onboarding must create or resume a separate account for each country");
assert.match(connect, /playtested-tip-sandbox-account-" \+ TESTER_ID \+ "-" \+ country/,
  "Stripe account idempotency must be country-scoped so different country accounts are not collapsed into one");
assert.match(checkout, /SANDBOX_PAYOUT_COUNTRIES\.has\(payoutCountry\)/,
  "sandbox checkout must require an explicit supported tester payout country");
assert.match(usefulness, /const privateSandboxAllowed = testId === "899de923-42bf-4388-89bd-62d85afbed2f"/,
  "the dedicated preview fixture must select the private sandbox quote path deterministically");
assert.doesNotMatch(usefulness, /authenticatedUserId|auth\.getUser\(\)/,
  "sandbox UI selection must not race a separate client-side user lookup; the sandbox API is the security boundary");
assert.match(checkout, /if \(user\.id !== DEVELOPER_ID\)/,
  "the sandbox API must continue enforcing the designated developer identity");
assert.match(checkout, /platformFee < minimumPlatformRetainedMinor/,
  "the sandbox API must enforce the currency-aware retained-margin floor rather than a hard-coded GBP pence value");
assert.match(checkout, /\.eq\("tester_id", TESTER_ID\)\.eq\("payout_country", payoutCountry\)\.maybeSingle\(\)/,
  "sandbox checkout must retrieve only the exact tester payout-country account, never the most recently refreshed account");
assert.doesNotMatch(checkout, /\.order\("updated_at", \{ ascending: false \}\)\.limit\(1\)/,
  "sandbox checkout must not infer payout country from update timestamps");
assert.match(usefulness, /sandboxPayoutCountry.*useState\("GB"\)/,
  "the private checkout defaults to the active UK tester account");
assert.match(usefulness, /sandbox-payout-country-/,
  "the developer can explicitly select the tester's payout account country");
assert.match(usefulness, /UK card rates vary: standard cards are 1\.5% \+ 20p and premium cards are 2\.8% \+ 20p/,
  "the UK card estimate must explain that the quote uses the higher premium-card ceiling");
assert.match(usefulness, /payoutCountry: sandboxPayoutCountry,[\s\S]*?cardCountry: sandboxCardCountry/,
  "both quote and checkout requests carry payout and card countries separately");
assert.match(usefulness, /returnUrl: window\.location\.pathname \+ window\.location\.search \+ window\.location\.hash/,
  "sandbox checkout must preserve the developer's originating feedback page");
assert.match(checkout, /candidate\.origin === origin && !candidate\.pathname\.startsWith\("\/api\/"\)/,
  "sandbox return URLs must be restricted to safe same-origin application pages");
assert.match(checkout, /successUrl\.searchParams\.set\("tip_sandbox", "success"\)/,
  "successful sandbox checkout must return with an explicit success marker");
assert.match(usefulness, /Your tip payment was successful\. Stripe is confirming the final costs\./,
  "the feedback page must confirm the sandbox checkout return to the developer");
assert.match(multiCountryMigration, /PRIMARY KEY \(tester_id, payout_country\)/,
  "sandbox schema must permit one account per tester and country");
assert.match(checkout, /\.eq\("feedback_id", FEEDBACK_ID\)[\s\S]*?\.eq\("stripe_account_id", account\.stripe_account_id\)[\s\S]*?\.order\("created_at", \{ ascending: false \}\)/,
  "sandbox attempts must be scoped to the selected feedback/account and inspect the latest attempt");
assert.match(perCountryLedgerMigration, /feedback_id, stripe_account_id/,
  "the first sandbox ledger version scoped duplicate prevention to each feedback/account pair");
assert.doesNotMatch(checkout, /feeDiscoveryMode = !hasSandboxAllowance/,
  "missing corridor pricing must not trigger a zero-cost discovery checkout");
assert.match(checkout, /if \(!hasSandboxAllowance\)[\s\S]*?No checkout has been created/,
  "sandbox checkout must fail closed when no explicit conservative estimate exists");
assert.match(checkout, /previousPaidAttemptIsStillProcessing/,
  "a sandbox attempt whose webhook is still processing must block another checkout");
assert.match(checkout, /processing_reconciliation_status === "pending"/,
  "only an in-progress sandbox reconciliation blocks the next isolated test");
assert.match(checkout, /permit the[\s\S]*?another isolated test after a prior attempt has[\s\S]*?manual_review/,
  "the private test fixture must retain manual-review history while allowing a new sequential sandbox attempt");
assert.match(checkout, /one-paid-tip-per-feedback database constraint wins/,
  "the repeat-test exception must remain isolated from live checkout");
assert.match(checkout, /calculateTesterTipProcessingAllowancePence/,
  "every eligible sandbox checkout must calculate an explicit processing allowance");
assert.match(checkout, /if \(settlement\.currencyConversionRequired\)[\s\S]*?No payment has been started/,
  "the server must reject cross-currency sandbox charges until FX reconciliation and both refund legs are verified");
assert.match(usefulness, /privateSandboxMode && tipQuote\.currencyConversionRequired/,
  "the UI must show a cross-currency safety warning for sandbox quotes");
assert.match(usefulness, /tipQuote\.currencyConversionRequired === true\) \|\| tipCheckoutBusy/,
  "the UI must disable sandbox checkout when settlement requires an unverified currency conversion");
assert.match(payoutUi, /body: JSON\.stringify\(\{ country: sandboxPayoutCountry \}\)/,
  "sandbox status must check the country currently selected in the UI");
assert.match(payoutUi, /fetch\("https:\/\/playtested-preview\.onrender\.com\/api\/tester-tips\/sandbox\/status"/,
  "sandbox status checks must target the isolated preview API, not the production site's API routes");
assert.match(payoutUi, /session\.user\.id !== "a4c98044-61ea-4999-a3cf-1d029a05bb32"/,
  "the sandbox account status API must only be called for the designated test tester");
assert.match(payoutUi, /data\.user\?\.id === "a4c98044-61ea-4999-a3cf-1d029a05bb32"/,
  "the sandbox payout controls must only be displayed to the designated test tester");
assert.match(payoutUi, /sandboxStatus === "not_connected"/,
  "a country with no sandbox account must be distinguished from incomplete Stripe onboarding");
assert.match(payoutUi, /\}, \[sandboxPayoutCountry\]\);/,
  "changing the sandbox country must refresh the matching account status");
assert.match(await read("../app/api/tester-tips/sandbox/status/route.ts"), /\.eq\("payout_country", country\)/,
  "sandbox status must look up the selected country rather than always checking the UK account");
assert.match(connect, /fees_collector:\s*"stripe"/,
  "the sandbox Merchant account must use Stripe-collected processing fees");
assert.match(sandboxClient, /STRIPE_SANDBOX_SECRET_KEY/,
  "sandbox operations must use a dedicated test-mode secret");
assert.match(checkout, /feesCollector !== "stripe"/,
  "sandbox checkout must block accounts that are not configured for Stripe-collected processing fees");
assert.match(checkout, /lossesCollector !== "stripe"/,
  "sandbox checkout must block accounts without Stripe negative-balance liability");
assert.match(checkout, /dashboard !== "full"/,
  "sandbox checkout must require the full Stripe dashboard configuration");
assert.match(await read("../app/api/tester-tips/sandbox/status/route.ts"), /stripePricingModelReady/,
  "sandbox status must verify the Stripe-managed pricing configuration directly");
assert.match(await read("../app/api/tester-tips/sandbox/status/route.ts"), /payoutsEnabled/,
  "sandbox status must confirm payout activation in addition to card capability");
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
assert.match(processingFeeHelper, /stripe_fx_fee/,
  "structured Stripe FX fee entries must be identified in the shared fee classifier");
assert.match(processingHelper, /extractStripeFeeComponents/,
  "sandbox reconciliation must use the shared itemized-fee classifier");
assert.match(await read("../lib/tester-tips/processing-allowance.ts"), /const allowance = Math\.ceil\(minimumAllowance \/ 10\) \* 10/,
  "the developer-funded processing allowance and all-in checkout fee must round up to the next 10p so the allowance cannot underfund Stripe costs");
assert.match(usefulness, /Estimated Stripe costs/,
  "the developer must see the separate estimated Stripe cost");
assert.doesNotMatch(usefulness, /Safety allowance|rounded up to 10p/,
  "the customer-facing quote must not show a safety allowance or 10p estimate rounding");
assert.doesNotMatch(usefulness, /£1\.00 retained amount|£1\.00 retained|retained fee/,
  "customer-facing checkout copy must not expose internal margin or allowance-rounding mechanics");
assert.match(await read("../app/api/tester-tips/sandbox/checkout/route.ts"), /line_items\[1\]\[price_data\]\[unit_amount\].*playtestedFee/,
  "Stripe hosted Checkout must show the Playtested fee as its own line item");
assert.match(await read("../app/api/tester-tips/sandbox/checkout/route.ts"), /line_items\[2\]\[price_data\]\[unit_amount\].*estimatedStripeCost/,
  "Stripe hosted Checkout must show the estimated Stripe cost as a separate line item");

assert.match(webhook, /extractSandboxStripeFeeBreakdown/,
  "only the Stripe processing-fee component, not the application fee, must be reimbursed");
assert.match(webhook, /application_fees\//,
  "the sandbox must refund the application fee to restore the tester net reward");
assert.match(webhook, /sandbox_unused_allowance_return/,
  "any unused allowance must be returned to the developer");
assert.match(feeReconciliationMigration, /WHERE status IN/,
  "the sandbox may keep only one active attempt while retaining completed payment history");
assert.match(feeReconciliationMigration, /DROP INDEX IF EXISTS playtested_studios\.tester_tip_sandbox_ledger_feedback_account_uidx/,
  "completed sandbox payment history must be retained while sequential attempts are enabled");
assert.match(usefulness, /Tipped \{formatGbp\(tipStatus\.tip_amount_pence\)\}/,
  "live feedback must show the paid tip amount and remove the repeat-tip action");
assert.match(usefulness, /Send a tip/,
  "the test account sees the same tip action label as the live site");
assert.doesNotMatch(usefulness, /Private sandbox checkout/,
  "the test-only checkout must not expose private sandbox wording");
assert.doesNotMatch(usefulness, /No live money moves|Private Stripe test mode/,
  "the test-only modal copy must match the customer-facing live wording");
assert.doesNotMatch(usefulness, /Tipping is optional\. Your tester receives the full tip\./,
  "the modal must not repeat the full-tip reassurance above the tester receives line");
assert.match(usefulness, /Any unused Stripe estimate is returned to you/,
  "the checkout breakdown must explain the unused Stripe estimate return after Stripe confirms actual fees");
assert.match(usefulness, /Playtested covers any shortfall/,
  "Playtested must cover any Stripe estimate shortfall");
assert.doesNotMatch(usefulness, /£1\.00 retained amount|Your tester receives the full tip\. Your tester receives the full tip/,
  "the modal must not expose internal retained-fee mechanics or repeat the full-tip reassurance");
assert.match(usefulness, /<span>Playtested fee<\/span>/,
  "the customer sees one Playtested fee separately from the Stripe cost estimate");
assert.match(usefulness, /Continue to secure checkout/,
  "the test-only checkout uses the same continuation action as the live checkout");

console.log("PASS tester-tip checkout: secure sandbox routing, retained-margin floor, fail-closed Stripe estimates, separate fee lines, and separate tester/card countries.");
