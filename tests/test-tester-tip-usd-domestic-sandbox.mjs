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
const reconcile = helpers.calculateSandboxFeeReconciliation;
assert.deepEqual(reconcile(65, 67, 160, 160), {
  applicationFeeRefundPence: 67,
  developerAllowanceRefundPence: 2,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 0,
  platformFeeRetainedPence: 160,
  canReconcileAutomatically: true,
}, "USD cents reconcile in USD cents and preserve the USD 1.60 sandbox floor");
assert.deepEqual(reconcile(68, 67, 170, 160), {
  applicationFeeRefundPence: 68,
  developerAllowanceRefundPence: 0,
  platformShortfallPence: 0,
  platformFeeAbsorbedPence: 1,
  platformFeeRetainedPence: 169,
  canReconcileAutomatically: true,
}, "a small US domestic fee overrun can be absorbed without breaching the USD floor");
assert.equal(reconcile(68, 67, 160, 160).canReconcileAutomatically, false,
  "do not auto-reconcile if the USD floor would be breached");

const route = await readFile(new URL("../app/api/tester-tips/sandbox/checkout/route.ts", import.meta.url), "utf8");
const webhook = await readFile(new URL("../app/api/stripe/sandbox-webhook/route.ts", import.meta.url), "utf8");
const ui = await readFile(new URL("../app/components/FeedbackUsefulness.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261216130000_tester_tip_sandbox_usd_domestic.sql", import.meta.url), "utf8");

assert.match(route, /account\.payout_country === "US" \? "usd"\s*: account\.payout_country === "CA" \? "cad"\s*: "gbp"/,
  "US tester accounts must use USD, Canadian tester accounts CAD, and remaining corridors GBP in the private sandbox");
assert.match(route, /loadTesterTipSettlementCurrency\([\s\S]*?chargeCurrency/,
  "settlement currency must be checked against the selected charge currency");
assert.match(route, /p_charge_currency: chargeCurrency/,
  "the pricing lookup must use the actual local charge currency");
assert.match(route, /minimumPlatformRetainedMinor = chargeCurrency === "usd" \? 160/,
  "USD sandbox charges must preserve the conservative 160-cent platform floor");
assert.match(route, /const sandboxBufferMinor = chargeCurrency === "usd" \? 20 : chargeCurrency === "cad" \? 25 : 0;[\s\S]*?minimumPlatformRetainedMinor \+ sandboxBufferMinor/,
  "USD and CAD sandbox fees must apply their currency-specific retained-floor buffers");
assert.match(route, /line_items\[0\]\[price_data\]\[currency\]": chargeCurrency/,
  "the tester reward must be charged in the selected local currency");
assert.match(route, /line_items\[1\]\[price_data\]\[currency\]": chargeCurrency/,
  "the Playtested fee must use the same charge currency");
assert.match(route, /line_items\[2\]\[price_data\]\[currency\]": chargeCurrency/,
  "the Stripe estimate must use the same charge currency");
assert.match(route, /currency: chargeCurrency/,
  "the ledger must persist the charge currency");
assert.match(webhook, /currencyMismatch = chargeCurrency !== ledgerCurrency \|\| settlementCurrency !== ledgerCurrency/,
  "webhook reconciliation must fail closed unless charge, settlement and ledger currencies match");
assert.match(webhook, /applicationFeeCurrency !== ledgerCurrency/,
  "application-fee currency must match the ledger currency");
assert.match(webhook, /ledgerCurrency === "usd" \|\| ledgerCurrency === "cad"/,
  "USD and CAD discovery charges must be held for manual review rather than triggering unverified refunds");
assert.match(webhook, /no automatic refunds or reimbursements are permitted until the GBP-equivalent platform margin/,
  "the webhook must explain why local-currency discovery cannot auto-reconcile");
assert.match(route, /const feeDiscoveryMode = chargeCurrency === "usd" \|\| chargeCurrency === "cad"/,
  "both USD and CAD domestic corridors must be explicitly marked discovery-only");
assert.match(webhook, /minimum_platform_retained_minor/,
  "the webhook must use the stored currency-specific retained floor");
assert.match(ui, /formatMinorCurrency/,
  "the quote UI must format the sandbox amount in its actual currency");
assert.match(ui, /currency: typeof breakdown\.currency === "string"/,
  "the UI must preserve the server-quoted currency");
assert.match(migration, /CHECK \(currency IN \('gbp','usd'\)\)/,
  "the USD migration enables only GBP and USD; CAD is added by its separate migration");
assert.match(migration, /'US','usd','usd','domestic'/,
  "the migration must add only the US domestic USD-to-USD test pricing rule");
assert.match(migration, /enabled, verification_reference, verification_notes[\s\S]*?false[\s\S]*?SANDBOX_ONLY/,
  "the public-price USD estimate must remain disabled outside the private sandbox");
console.log("PASS US domestic USD sandbox: same-currency quote, checkout, ledger, fee reconciliation and retained-margin floor.");
