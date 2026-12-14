import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../app/components/FeedbackUsefulness.tsx", import.meta.url), "utf8");
const checkout = await readFile(new URL("../app/api/tester-tips/checkout/route.ts", import.meta.url), "utf8");
const quote = await readFile(new URL("../app/api/tester-tips/quote/route.ts", import.meta.url), "utf8");

assert.match(quote, /if \(!\/\^\\d\+\$\/.test\(amount\)\)/,
  "the quote endpoint must accept numeric tip amounts");
assert.match(component, /Estimated Stripe processing and FX \(included\)/,
  "the developer quote must show the estimated processing cost as an included fee component");
assert.match(component, /Country where your payment card was issued/,
  "the developer must identify the card country used for the fee estimate");
assert.match(component, /cardCountryEstimate/,
  "the selected card country must be sent to the quote and checkout endpoints");
assert.match(quote, /cardCountry/,
  "the quote endpoint must use the payment card issuing country rather than developer country");
assert.match(component, /Total you pay/,
  "the quote must show the full developer checkout total");
assert.match(component, /Tester receives/,
  "the quote must make clear that the tester receives the full tip");
assert.match(component, /Stripe confirms the actual processing and currency-conversion charges after payment/,
  "the quote must explain that Stripe confirms the actual payment costs after payment");
assert.match(checkout, /"line_items\[1\]\[price_data\]\[product_data\]\[name\]": "Playtested fee \(includes estimated payment costs\)"/,
  "Stripe Checkout must present one all-in Playtested fee line");
assert.match(checkout, /"line_items\[1\]\[price_data\]\[unit_amount\]": String\(tip\.application_fee_amount_pence\)/,
  "the all-in fee line must equal the application fee including the processing allowance");
assert.doesNotMatch(checkout, /line_items\[2\]/,
  "Stripe Checkout must not charge the included processing allowance as a second line item");
assert.match(checkout, /"payment_intent_data\[application_fee_amount\]": String\(tip\.application_fee_amount_pence\)/,
  "the application fee must include the platform fee and processing allowance");
assert.match(await readFile(new URL("../lib/tester-tips/processing-allowance.ts", import.meta.url), "utf8"),
  /Math\.ceil\(minimumAllowance \/ 10\) \* 10/,
  "the included allowance must be rounded up to whole 10p steps");
console.log("Tester-tip checkout processing-fee display tests passed.");
