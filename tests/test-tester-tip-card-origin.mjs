import assert from "node:assert/strict";
import {
  getTesterTipCardOriginPricingGroup,
  TESTER_TIP_CARD_COUNTRY_ESTIMATES,
} from "../lib/tester-tips/card-origin.ts";

assert.deepEqual(TESTER_TIP_CARD_COUNTRY_ESTIMATES, ["GB", "FR", "US", "CA"]);
assert.equal(getTesterTipCardOriginPricingGroup("GB", "GB"), "domestic");
assert.equal(getTesterTipCardOriginPricingGroup("GB", "FR"), "eea");
assert.equal(getTesterTipCardOriginPricingGroup("FR", "DE"), "eea");
assert.equal(getTesterTipCardOriginPricingGroup("FR", "GB"), "uk",
  "UK-issued cards need their own verified band for EEA payout accounts");
assert.equal(getTesterTipCardOriginPricingGroup("FR", "FR"), "eea");
assert.equal(getTesterTipCardOriginPricingGroup("US", "US"), "domestic");
assert.equal(getTesterTipCardOriginPricingGroup("CA", "CA"), "domestic");
assert.equal(getTesterTipCardOriginPricingGroup("US", "GB"), "international");
assert.equal(getTesterTipCardOriginPricingGroup("GB", "US"), "international");
assert.equal(getTesterTipCardOriginPricingGroup("GB", "CA"), "international");
assert.equal(getTesterTipCardOriginPricingGroup("GB", "FR"), "eea");
assert.equal(getTesterTipCardOriginPricingGroup("GB", "FR"), "eea");
console.log("Tester-tip supported card-origin pricing group tests passed.");
