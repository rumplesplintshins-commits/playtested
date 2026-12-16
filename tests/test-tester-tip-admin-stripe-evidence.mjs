import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [route, component] = await Promise.all([readFile(new URL(
  "../app/api/admin/payment-management/stripe-evidence/route.ts",
  import.meta.url,
), "utf8"), readFile(new URL("../app/components/AdminPaymentManagement.tsx", import.meta.url), "utf8")]);

assert.match(route, /requireAdmin\(\)/, "Stripe evidence must be admin-only");
assert.match(route, /stripe_payment_intent_id,stripe_charge_id/, "evidence lookup must start from the saved ledger reference");
assert.match(route, /metadata\.tester_tip_id !== tipId/, "PaymentIntent metadata must match the requested ledger row");
assert.match(route, /stripeV1Get\(\`payment_intents\//, "retrieve the historical PaymentIntent from the platform account");
assert.match(route, /stripeV1Get\(\`charges\//, "retrieve the platform-side Charge");
assert.match(route, /stripeV1Get\(\`balance_transactions\//, "retrieve the actual Stripe BalanceTransaction fee");
assert.match(route, /application_fees\//, "retrieve the application fee for destination-charge context");
assert.match(route, /feeDetails: feeDetails\.map/, "return itemised fee evidence for audit");
assert.match(route, /readOnly: true/, "the endpoint must declare read-only behaviour");
assert.match(component, /payment-management\\/stripe-evidence\\?tipId=/, "the admin report must offer a direct evidence lookup for each stored PaymentIntent");
assert.match(component, /Itemised Stripe fee details/, "the admin report must display the actual fee breakdown");
assert.doesNotMatch(route, /stripePostForm|\.rpc\(|\.insert\(|\.update\(/,
  "the evidence endpoint must not mutate Stripe or the payment ledger");
console.log("PASS admin historical Stripe evidence endpoint: platform destination-charge lookup is read-only and validates ledger ownership.");
