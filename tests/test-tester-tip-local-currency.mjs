import assert from "node:assert/strict";
import {
  calculateMinimumRetainedMinorUnits,
  convertMinorUnitsCeil,
  formatMinorAmount,
  getTesterTipChargeCurrency,
} from "../lib/tester-tips/currency.mjs";

assert.equal(getTesterTipChargeCurrency("GB"), "gbp");
assert.equal(getTesterTipChargeCurrency("us"), "usd");
assert.equal(getTesterTipChargeCurrency("CA"), "cad");
assert.equal(getTesterTipChargeCurrency("FR"), "eur");
assert.equal(getTesterTipChargeCurrency("DE"), "eur");
assert.equal(getTesterTipChargeCurrency("BG"), "eur");
assert.equal(getTesterTipChargeCurrency("DK"), null, "non-euro EEA payout countries stay blocked until explicitly supported");
assert.equal(getTesterTipChargeCurrency("CH"), null);
assert.equal(getTesterTipChargeCurrency(""), null);

assert.equal(convertMinorUnitsCeil(100, "gbp", "usd", 1.27), 127);
assert.equal(convertMinorUnitsCeil(100, "gbp", "cad", 1.82), 182);
assert.equal(convertMinorUnitsCeil(100, "gbp", "eur", 1.17), 117);
assert.equal(convertMinorUnitsCeil(1, "gbp", "usd", 1.001), 2, "conversion rounds up to protect the minimum");
assert.equal(convertMinorUnitsCeil(100, "gbp", "gbp", null), 100);

assert.equal(calculateMinimumRetainedMinorUnits("gbp", null), 100);
assert.equal(calculateMinimumRetainedMinorUnits("usd", 1.27), 127);
assert.equal(calculateMinimumRetainedMinorUnits("cad", 1.82), 182);
assert.equal(calculateMinimumRetainedMinorUnits("eur", 1.17), 117);
assert.throws(() => calculateMinimumRetainedMinorUnits("usd", null), /verified positive/);
assert.throws(() => calculateMinimumRetainedMinorUnits("dkk", 0.85), /Unsupported/);
assert.equal(formatMinorAmount(1150, "GBP"), "£11.50");
assert.equal(formatMinorAmount(1150, "USD", "en-US"), "$11.50");
assert.throws(() => formatMinorAmount(100, "DKK"), /Unsupported/);

console.log("Tester-tip local-currency foundation tests passed.");
