import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../app/components/FeedbackUsefulness.tsx", import.meta.url), "utf8");
const checkout = await readFile(new URL("../app/api/tester-tips/checkout/route.ts", import.meta.url), "utf8");
const quote = await readFile(new URL("../app/api/tester-tips/quote/route.ts", import.meta.url), "utf8");
const sandboxCheckout = await readFile(new URL("../app/api/tester-tips/sandbox/checkout/route.ts", import.meta.url), "utf8");

assert.match(quote, /if \(!\/\^\\d\+\$\/.test\(amount\)\)/,
  "the quote endpoint must accept numeric tip amounts");
assert.match(component, /Estimated Stripe costs/,
  "the quote must show the estimated underlying Stripe costs separately");
assert.doesNotMatch(component, /Safety allowance/,
  "the quote must not show a safety allowance");
assert.match(component, /estimatedStripeCostPence/,
  "the quote UI must consume the raw estimated Stripe cost returned by the API");
assert.match(component, /Playtested fee/,
  "the quote must show exactly one Playtested fee");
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
assert.match(component, /Any unused Stripe estimate is returned to you/,
  "the quote must explain the unused Stripe estimate return after Stripe confirms actual fees");
assert.match(component, /Playtested covers any shortfall/,
  "Playtested must cover an estimate shortfall");
assert.match(checkout, /"line_items\[1\]\[price_data\]\[product_data\]\[name\]": "Playtested fee"/,
  "Stripe Checkout must present the Playtested fee separately");
assert.match(checkout, /"line_items\[2\]\[price_data\]\[product_data\]\[name\]": "Estimated Stripe costs"/,
  "Stripe Checkout must present estimated Stripe costs as a separate line");
assert.doesNotMatch(checkout, /retained fee|£1\.00/,
  "the Stripe-hosted Checkout description must not disclose internal retained-margin amounts");
assert.match(checkout, /"line_items\[1\]\[price_data\]\[unit_amount\]": String\(tip\.platform_fee_pence\)/,
  "the Playtested line must equal the single Playtested fee");
assert.match(checkout, /"line_items\[2\]\[price_data\]\[unit_amount\]": String\(tip\.processing_fee_allowance_pence\)/,
  "Stripe Checkout must charge the separately estimated Stripe cost");
assert.match(checkout, /"payment_intent_data\[application_fee_amount\]": String\(tip\.application_fee_amount_pence\)/,
  "the application fee must include the Playtested fee and separate Stripe cost");
assert.match(checkout, /applicationFeeAmountPence = platformFeePence \+ processingFeeAllowancePence/,
  "the total application fee must be the Playtested fee plus the separate Stripe cost");
assert.match(checkout, /pricing_model_version: "separate_stripe_cost_v1"/,
  "new ledger snapshots must record the separate-fee pricing version");
assert.match(checkout, /savedPricingSnapshot\?\.pricing_model_version !== "separate_stripe_cost_v1"/,
  "a pending checkout created under the old combined-fee model must not be resumed with new pricing");
assert.match(sandboxCheckout, /"line_items\[1\]\[price_data\]\[product_data\]\[name\]": "Playtested fee"/,
  "sandbox Checkout must show one separate Playtested fee line");
assert.match(sandboxCheckout, /"line_items\[2\]\[price_data\]\[product_data\]\[name\]": "Estimated Stripe costs"/,
  "sandbox Checkout must show a separate Stripe cost line");
assert.doesNotMatch(await readFile(new URL("../lib/tester-tips/processing-allowance.ts", import.meta.url), "utf8"),
  /rounded up to the next 10p step/,
  "the Stripe estimate must not add a 10p safety allowance");
console.log("Tester-tip checkout processing-fee display tests passed.");
