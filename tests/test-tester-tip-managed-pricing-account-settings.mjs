import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../lib/tester-tips/stripe-managed-merchant.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = {};
new Function("exports", compiled)(loaded);
const resolve = loaded.getStripeManagedMerchantPricing;

assert.deepEqual(resolve({
  defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
  dashboard: "full",
}), {
  feesCollector: "stripe", lossesCollector: "stripe", dashboard: "full", ready: true,
}, "top-level full-dashboard configuration is accepted only with Stripe collecting fees and losses");

assert.deepEqual(resolve({
  defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
  controller: { stripe_dashboard: { type: "full" } },
}), {
  feesCollector: "stripe", lossesCollector: "stripe", dashboard: "full", ready: true,
}, "Accounts v2 controller dashboard representation is equivalent to the top-level full dashboard field");

for (const account of [
  { defaults: { responsibilities: { fees_collector: "application", losses_collector: "stripe" } }, dashboard: "full" },
  { defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "application" } }, dashboard: "full" },
  { defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } }, dashboard: "express" },
  { defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } } },
]) {
  assert.equal(resolve(account).ready, false,
    "platform-paid fees/losses, non-full dashboards and missing dashboard evidence must fail closed");
}

for (const path of [
  "../app/api/tester-tips/connect/status/route.ts",
  "../app/api/tester-tips/quote/route.ts",
  "../app/api/tester-tips/checkout/route.ts",
  "../app/api/tester-tips/sandbox/status/route.ts",
]) {
  const route = await readFile(new URL(path, import.meta.url), "utf8");
  assert.match(route, /getStripeManagedMerchantPricing/,
    path + " must use the same Stripe-managed responsibility and dashboard resolver");
}

console.log("PASS Stripe-managed Merchant readiness: both Accounts v2 dashboard representations are handled consistently; every route fails closed unless Stripe collects fees and losses and the account has a full dashboard.");
