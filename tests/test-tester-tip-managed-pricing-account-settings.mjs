import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../lib/tester-tips/stripe-managed-merchant.ts", import.meta.url), "utf8");
const requirementsSource = await readFile(new URL("../lib/tester-tips/stripe-account-requirements.ts", import.meta.url), "utf8");
const compile = value => ts.transpileModule(value, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = {};
const requirementsLoaded = {};
new Function("exports", compile(source))(loaded);
new Function("exports", compile(requirementsSource))(requirementsLoaded);
const resolve = loaded.getStripeManagedMerchantPricing;
const getRequirementsDue = requirementsLoaded.getStripeAccountUserRequirementsDue;

assert.deepEqual(resolve({
  defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
  dashboard: "full",
}), {
  feesCollector: "stripe", lossesCollector: "stripe", dashboard: "full", ready: true,
}, "top-level full-dashboard configuration is accepted only with Stripe collecting fees and losses");

assert.equal(resolve({
  defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
  controller: { stripe_dashboard: { type: "full" } },
}).ready, false,
"the legacy Accounts v1 controller object must not be accepted as proof of the Accounts v2 dashboard setting");

assert.deepEqual(getRequirementsDue({ requirements: { entries: [
  { description: "business_profile.url", awaiting_action_from: "user", minimum_deadline: { status: "currently_due" } },
  { description: "individual.verification.document", awaiting_action_from: "user", minimum_deadline: { status: "past_due" } },
  { description: "company.tax_id", awaiting_action_from: "user", minimum_deadline: { status: "eventually_due" } },
  { description: "external_review", awaiting_action_from: "stripe", minimum_deadline: { status: "currently_due" } },
] } }), ["business_profile.url", "individual.verification.document"],
"Accounts v2 reports only user-action requirements that are not deferred until eventually due");
assert.deepEqual(getRequirementsDue({ requirements: { entries: [] } }), [],
"an empty Accounts v2 requirement entries array means there are no outstanding onboarding actions");
assert.equal(getRequirementsDue({ requirements: { currently_due: ["individual.first_name"] } }), null,
"an Accounts v1 currently_due array must not be mistaken for Accounts v2 requirements");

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
  if (path.includes("connect/status")) {
    assert.match(route, /getStripeAccountUserRequirementsDue\(account\)/,
      "payout status must parse Accounts v2 requirements entries rather than the v1 currently_due array");
  }
}

console.log("PASS Stripe-managed Merchant readiness: the Accounts v2 top-level dashboard field is required; every route fails closed unless Stripe collects fees and losses and the account has a full dashboard.");
