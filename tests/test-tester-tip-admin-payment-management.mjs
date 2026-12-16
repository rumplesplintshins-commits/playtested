import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [route, component] = await Promise.all([
  read("../app/api/admin/payment-management/route.ts"),
  read("../app/components/AdminPaymentManagement.tsx"),
]);

assert.match(route, /stripe_payment_intent_id,stripe_charge_id/,
  "the admin-only report must retrieve the Stripe references for historical payment investigation");
assert.match(route, /stripePaymentIntentId: row\.stripe_payment_intent_id \?\? null/,
  "the report must expose the saved PaymentIntent reference");
assert.match(route, /stripeChargeId: row\.stripe_charge_id \?\? null/,
  "the report must expose the saved Charge reference when available");
assert.match(component, /stripePaymentIntentId: string \| null/);
assert.match(component, /stripeChargeId: string \| null/);
assert.match(component, /Stripe references/);
assert.match(component, /<code>\{tip\.stripePaymentIntentId\}<\/code>/,
  "the admin must be able to identify a historical payment in Stripe Dashboard");
assert.match(component, /<code>\{tip\.stripeChargeId\}<\/code>/);
assert.match(component, /Not recorded/);

console.log("PASS admin payment report exposes historical Stripe PaymentIntent and Charge references for reconciliation.");
