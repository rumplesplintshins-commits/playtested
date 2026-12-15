import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../app/components/FeedbackUsefulness.tsx", import.meta.url), "utf8");
const checkout = await readFile(new URL("../app/api/tester-tips/checkout/route.ts", import.meta.url), "utf8");
const quote = await readFile(new URL("../app/api/tester-tips/quote/route.ts", import.meta.url), "utf8");

assert.match(quote, /if \(!\/\^\\d\+\$\/.test\(amount\)\)/,
  "the quote endpoint must accept numeric tip amounts");
assert.match(component, /Estimated Stripe processing and FX/,
  "the developer quote must show the Stripe cost allowance as a separate temporary amount");
assert.match(component, /Playtested service fee/,
  "the developer quote must distinguish the Playtested service fee from the Stripe cost allowance");
assert.match(component, /service fee is separate from the estimated Stripe processing/,
  "the quote must explain that the allowance is not deducted from the Playtested service fee");
assert.match(component, /Country or region where your payment card was issued/,
  "the developer must identify the card region used for the fee estimate");
assert.match(component, /<option value="GB">United Kingdom<\/option>[\s\S]*?<option value="FR">EEA \/ Europe<\/option>[\s\S]*?<option value="US">United States<\/option>[\s\S]*?<option value="CA">Canada<\/option>/,
  "the customer-facing card selector must offer only UK, EEA / Europe, US and Canada");
assert.match(component, /cardCountryEstimate/,
  "the selected card country must be sent to the quote and checkout endpoints");
assert.match(quote, /cardCountry/,
  "the quote endpoint must use the payment card issuing country rather than developer country");
assert.match(component, /Total you pay/,
  "the quote must show the full developer checkout total");
assert.match(component, /Tester receives/,
  "the quote must make clear that the tester receives the full tip");
assert.doesNotMatch(component, /£1\.00 retained amount|£1\.00 retained|retained fee/,
  "the customer-facing modal must not disclose internal margin or retained-profit mechanics");
assert.match(component, /The Playtested service fee is separate from the estimated Stripe processing and currency-conversion cost/,
  "the quote must make clear that the service fee remains separate from payment costs");
assert.match(component, /Stripe confirms the actual fee after payment and returns any unused allowance to you/,
  "the quote must explain that Stripe confirms actual costs and any unused allowance is returned after checkout");
assert.match(checkout, /"line_items\[1\]\[price_data\]\[product_data\]\[name\]": "Playtested fee \(includes estimated payment costs\)"/,
  "Stripe Checkout must present one all-in Playtested fee line");
assert.doesNotMatch(checkout, /retained fee|£1\.00/,
  "the Stripe-hosted Checkout description must not disclose internal retained-margin amounts");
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
