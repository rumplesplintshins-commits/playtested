import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const route = await readFile(new URL("../app/api/tester-tips/sandbox/checkout/route.ts", import.meta.url), "utf8");
const webhook = await readFile(new URL("../app/api/stripe/sandbox-webhook/route.ts", import.meta.url), "utf8");
const ui = await readFile(new URL("../app/components/FeedbackUsefulness.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261216125915_tester_tip_sandbox_cad_domestic.sql", import.meta.url), "utf8");

assert.doesNotMatch(route, /payoutCountry === "US" \|\| payoutCountry === "CA"/,
  "CAD domestic sandbox discovery must no longer be blocked at checkout");
assert.match(route, /const feeDiscoveryMode = chargeCurrency === "usd" \|\| chargeCurrency === "cad"/,
  "CAD checkout must be explicitly marked as fee-discovery mode");
assert.match(route, /account\.payout_country === "CA" \? "cad"/,
  "Canadian tester accounts must use CAD direct charges in the private sandbox");
assert.match(route, /minimumPlatformRetainedMinor = chargeCurrency === "usd" \? 160\s*: chargeCurrency === "cad" \? 200/,
  "CAD sandbox charges must preserve a C$2.00 retained platform floor");
assert.match(route, /chargeCurrency === "cad" \? 25/,
  "CAD sandbox fee must leave a C$0.25 buffer above the retained floor");
assert.match(route, /loadTesterTipSettlementCurrency\([\s\S]*?chargeCurrency/,
  "The CAD route must verify the connected account's actual settlement currency");
assert.match(route, /p_charge_currency: chargeCurrency/,
  "The CAD route must select an exact CAD processing allowance rule");
assert.match(route, /currency: chargeCurrency/,
  "The sandbox ledger must store the actual CAD charge currency");
assert.match(route, /line_items\[0\]\[price_data\]\[currency\]": chargeCurrency/,
  "Every checkout line item must use the CAD charge currency");
assert.match(webhook, /if \(ledgerCurrency === "usd" \|\| ledgerCurrency === "cad"\)[\s\S]*?no automatic refunds or reimbursements are permitted/,
  "USD and CAD discovery payments must be held for manual review without automatic refunds");
assert.ok(webhook.includes("application_fees/") && webhook.includes("encodeURIComponent(applicationFeeId)"),
  "The webhook must retrieve the platform application-fee record");
assert.match(webhook, /platformApplicationFeeBalanceTransactionId[\s\S]*?balance_transactions/,
  "The webhook must retrieve and snapshot the platform-side application-fee BalanceTransaction");
assert.match(webhook, /ledgerCurrency === "cad" \? 200/,
  "The webhook must apply the CAD retained-margin floor during reconciliation");
assert.match(webhook, /currencyMismatch = chargeCurrency !== ledgerCurrency \|\| settlementCurrency !== ledgerCurrency/,
  "The webhook must reject any charge, ledger or tester settlement currency mismatch");
assert.match(ui, /sandboxPayoutCountry === "CA" \? "CAD"/,
  "The private sandbox UI must quote Canadian tester tips in CAD");
assert.match(ui, /currency\.toUpperCase\(\) === "CAD" \? "en-CA"/,
  "The quote UI must use Canadian currency formatting");
assert.match(migration, /CHECK \(currency IN \('gbp','usd','cad'\)\)/,
  "Only GBP, USD and explicitly supported CAD sandbox currencies may be stored");
assert.match(migration, /'CA','cad','cad','domestic',\s*290,30,0,0/,
  "The CAD domestic sandbox rule must use Stripe Canada's published 2.9% + C$0.30 baseline");
assert.match(migration, /enabled = false/,
  "The public CAD list-price estimate must remain disabled outside the private sandbox");
assert.match(migration, /SANDBOX_ONLY:/,
  "The CAD public-price estimate must be explicitly sandbox-only");
console.log("PASS CAD domestic sandbox: CAD quote, checkout, ledger currency, retained margin and reconciliation guards.");
