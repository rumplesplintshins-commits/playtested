import assert from "node:assert/strict";
import { getPublicRegionSelfTestProcessingPreviewRule } from "../lib/tester-tips/public-region-preview.mjs";

const cases = [
  ["GB", "gbp", "gbp", "domestic", 280, 20],
  ["GB", "gbp", "gbp", "eea", 250, 20],
  ["GB", "gbp", "gbp", "international", 315, 20],
  ["FR", "eur", "eur", "domestic", 280, 25],
  ["FR", "eur", "eur", "uk", 250, 25],
  ["FR", "eur", "eur", "international", 315, 25],
  ["US", "usd", "usd", "domestic", 290, 30],
  ["US", "usd", "usd", "international", 440, 30],
  ["CA", "cad", "cad", "domestic", 290, 30],
  ["CA", "cad", "cad", "international", 370, 30],
];

for (const [country, currency, settlement, origin, rate, fixed] of cases) {
  const rule = getPublicRegionSelfTestProcessingPreviewRule(
    country, currency, settlement, origin,
  );
  assert.ok(rule, `missing preview rule for ${country}/${origin}`);
  assert.equal(rule.processing_rate_bps, rate);
  assert.equal(rule.processing_fixed_pence, fixed);
  assert.equal(rule.enabled, false);
  assert.equal(rule.verification_reference, null);
  assert.equal(rule.fx_rate_bps, 0);
  assert.equal(rule.fx_fixed_pence, 0);
  assert.ok(rule.public_pricing_source_url.startsWith("https://stripe.com/"));
}

assert.equal(getPublicRegionSelfTestProcessingPreviewRule("GB", "gbp", "eur", "domestic"), null);
assert.equal(getPublicRegionSelfTestProcessingPreviewRule("US", "usd", "usd", "eea"), null);
assert.equal(getPublicRegionSelfTestProcessingPreviewRule("CA", "cad", "cad", "uk"), null);
assert.equal(getPublicRegionSelfTestProcessingPreviewRule("DE", "eur", "eur", "domestic"), null);

console.log("Multi-region public Stripe preview pricing matrix passed.");
