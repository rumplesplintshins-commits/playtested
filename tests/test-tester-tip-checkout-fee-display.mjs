import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../app/components/FeedbackUsefulness.tsx", import.meta.url), "utf8");
const checkout = await readFile(new URL("../app/api/tester-tips/checkout/route.ts", import.meta.url), "utf8");
const quote = await readFile(new URL("../app/api/tester-tips/quote/route.ts", import.meta.url), "utf8");

assert.match(quote, /if \(!\/\^\\d\+\$\/.test\(amount\)\)/,
  "the quote endpoint must accept numeric tip amounts");
assert.match(component, /Estimated Stripe processing and FX/,
  "the developer quote must show a separate estimated Stripe processing-fee line");
assert.match(component, /Total you pay/,
  "the quote must show the full developer checkout total");
assert.match(component, /Tester receives/,
  "the quote must make clear that the tester receives the full tip");
assert.match(component, /not the final Stripe fee/,
  "the quote must distinguish the estimate from Stripe's final assessed fee");
assert.match(checkout, /"line_items\[2\]\[price_data\]\[product_data\]\[name\]": "Estimated Stripe processing and FX"/,
  "Stripe Checkout must show the processing fee as its own line item");
assert.match(checkout, /"line_items\[2\]\[price_data\]\[unit_amount\]": String\(tip\.processing_fee_allowance_pence\)/,
  "the processing-fee line must be included in the amount charged to the developer");
assert.match(checkout, /"payment_intent_data\[application_fee_amount\]": String\(tip\.application_fee_amount_pence\)/,
  "the application fee must include the platform fee and processing allowance");
console.log("Tester-tip checkout processing-fee display tests passed.");
