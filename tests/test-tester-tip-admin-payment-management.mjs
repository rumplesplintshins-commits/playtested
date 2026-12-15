import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../app/api/admin/payment-management/route.ts", import.meta.url), "utf8");
const ui = await readFile(new URL("../app/components/AdminPaymentManagement.tsx", import.meta.url), "utf8");

assert.match(api, /actual_unclassified_fee_pence,actual_unclassified_fee_settlement_minor/,
  "the admin API must read both GBP and raw settlement-currency unclassified fee amounts");
assert.match(api, /settlement_currency,card_origin/,
  "the admin pricing-rule report must retrieve the settlement currency");
assert.match(api, /actualUnclassifiedFeesPence:\s*sum\(actualKnown, "actual_unclassified_fee_pence"\)/,
  "the admin summary must total unclassified fees separately");
assert.match(api, /actualTotalStripeFeesPence:[\s\S]*sum\(actualKnown, "actual_unclassified_fee_pence"\)/,
  "the total Stripe fee metric must include unclassified fees");
assert.match(api, /actualUnclassifiedFeePence:[\s\S]*row\.actual_unclassified_fee_pence/,
  "each recent tip must expose its unclassified fee amount");
assert.match(api, /actualTotalStripeFeePence:[\s\S]*pence\(row\.actual_unclassified_fee_pence\)/,
  "each recent tip total must include the unclassified fee");

assert.match(ui, /actualUnclassifiedFeesPence: number/,
  "the admin summary type must include unclassified fee totals");
assert.match(ui, /actualUnclassifiedFeePence: number \| null/,
  "each recent tip type must include the unclassified amount");
assert.match(ui, /Actual unclassified fees/,
  "the dashboard must display a separate unclassified-fees metric");
assert.match(ui, /Other Stripe fee components held for review/,
  "the dashboard must explain why unclassified fees are separately recorded");
assert.match(ui, /"Unclassified fee"/,
  "the recent-payment table must show unclassified fees per transaction");
assert.match(ui, /actualUnclassifiedFeePence/,
  "the recent-payment row must render the unclassified fee amount");
assert.match(ui, /settlementCurrency: string/,
  "the admin rule type must include settlement currency");
assert.match(ui, /"Settlement currency"/,
  "the pricing rules table must label the settlement currency");
assert.match(ui, /rule\.settlementCurrency\.toUpperCase\(\)/,
  "the pricing rules table must render the exact settlement currency");

console.log("PASS admin payment reporting: unclassified Stripe fees are visible and included in totals, and each allowance rule displays its settlement currency.");
