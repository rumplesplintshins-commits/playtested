import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import * as ts from "typescript";

const source = await readFile(new URL("../lib/tester-tips/settlement-currency.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
runInNewContext(compiled, { module: loaded, exports: loaded.exports });
const resolve = loaded.exports.resolveTesterTipSettlementCurrency;
const readSnapshot = loaded.exports.readTesterTipSettlementCurrencySnapshot;
const checkoutRoute = await readFile(new URL("../app/api/tester-tips/checkout/route.ts", import.meta.url), "utf8");

assert.deepEqual(
  JSON.parse(JSON.stringify(resolve({
    defaultCurrency: "gbp",
    chargeCurrency: "gbp",
    externalAccounts: { data: [{ object: "bank_account", currency: "gbp" }], has_more: false },
  }))),
  { settlementCurrency: "gbp", currencyConversionRequired: false },
  "UK direct charges settle in the account's primary GBP currency without FX conversion",
);

assert.deepEqual(
  JSON.parse(JSON.stringify(resolve({
    defaultCurrency: "usd",
    chargeCurrency: "gbp",
    externalAccounts: { data: [{ object: "bank_account", currency: "usd" }], has_more: false },
  }))),
  { settlementCurrency: "usd", currencyConversionRequired: true },
  "a US account with only a USD settlement bank account converts GBP charges into USD",
);

assert.deepEqual(
  JSON.parse(JSON.stringify(resolve({
    defaultCurrency: "eur",
    chargeCurrency: "gbp",
    externalAccounts: { data: [{ object: "bank_account", currency: "eur" }], has_more: false },
  }))),
  { settlementCurrency: "eur", currencyConversionRequired: true },
  "an EEA account with only a EUR settlement bank account converts GBP charges into EUR",
);

assert.throws(
  () => resolve({
    defaultCurrency: "usd",
    chargeCurrency: "gbp",
    externalAccounts: {
      data: [
        { object: "bank_account", currency: "usd" },
        { object: "bank_account", currency: "gbp" },
      ],
      has_more: false,
    },
  }),
  /Multi-currency settlement fees are not yet priced/,
  "GBP settlement enabled on a foreign connected account must fail closed until its separate fee is priced",
);

assert.throws(
  () => resolve({
    defaultCurrency: "usd",
    chargeCurrency: "gbp",
    externalAccounts: { data: [], has_more: true },
  }),
  /more settlement bank accounts than could be checked/,
  "an incomplete bank-account list must never be assumed to have no GBP settlement account",
);

assert.throws(
  () => resolve({
    defaultCurrency: null,
    chargeCurrency: "gbp",
    externalAccounts: { data: [], has_more: false },
  }),
  /valid account settlement currency/,
  "a missing default currency must fail closed",
);

assert.throws(
  () => resolve({
    defaultCurrency: "usd",
    chargeCurrency: "gbp",
    externalAccounts: {},
  }),
  /settlement bank accounts could not be verified/,
  "a missing external-account list must fail closed",
);

assert.equal(
  readSnapshot([{ rule_order: 1 }, { settlement_currency: "USD" }]),
  "usd",
  "a saved checkout snapshot must preserve its original settlement currency",
);
assert.throws(
  () => readSnapshot([{ rule_order: 1 }]),
  /no settlement-currency evidence/,
  "legacy or incomplete checkout snapshots must not be silently reused",
);
assert.throws(
  () => readSnapshot([{ settlement_currency: "US" }]),
  /invalid settlement currency/,
  "malformed saved settlement currencies must fail closed",
);
assert.match(checkoutRoute, /readTesterTipSettlementCurrencySnapshot/,
  "checkout recovery must read the saved settlement-currency snapshot");
assert.match(checkoutRoute, /savedSettlementCurrency !== settlementCurrency/,
  "checkout recovery must reject reuse after the tester changes their settlement currency");
console.log("PASS tester-tip settlement currency: account default currency is explicit and unpriced multi-currency settlement is blocked.");
