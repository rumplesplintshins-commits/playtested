import { convertMinorUnitsCeil } from "./currency.mjs";

export type LocalCurrencyFeeFxQuote = {
  rate: number;
  source: string;
  verifiedAt: string;
};

export type LocalCurrencyFeeRule = {
  id?: string;
  rule_order?: number;
  from_pence: number;
  to_pence: number | null;
  fee_type: "fixed" | "percentage";
  fee_value: number;
  active?: boolean;
  description?: string | null;
};

export function convertGbpFeeRulesToChargeCurrency(
  rules: LocalCurrencyFeeRule[],
  currency: string,
  fxQuote: LocalCurrencyFeeFxQuote,
): LocalCurrencyFeeRule[] {
  const normalizedCurrency = currency.trim().toLowerCase();
  if (!normalizedCurrency || !fxQuote || !Number.isFinite(fxQuote.rate) || fxQuote.rate <= 0) {
    throw new Error("A valid charge currency and FX rate are required to convert the tip fee schedule.");
  }
  if (normalizedCurrency === "gbp") return rules.map((rule) => ({ ...rule }));
  return rules.map((rule) => ({
    ...rule,
    from_pence: convertMinorUnitsCeil(rule.from_pence, "gbp", normalizedCurrency, fxQuote),
    to_pence: rule.to_pence === null
      ? null
      : convertMinorUnitsCeil(rule.to_pence, "gbp", normalizedCurrency, fxQuote),
    fee_value: rule.fee_type === "fixed"
      ? convertMinorUnitsCeil(rule.fee_value, "gbp", normalizedCurrency, fxQuote)
      : rule.fee_value,
  }));
}

export function convertGbpSurchargeToChargeCurrency(
  surchargeGbpMinor: number,
  currency: string,
  fxQuote: LocalCurrencyFeeFxQuote,
): number {
  if (!Number.isFinite(surchargeGbpMinor) || surchargeGbpMinor < 0) {
    throw new Error("The GBP country surcharge must be a non-negative amount.");
  }
  if (currency.trim().toLowerCase() === "gbp") return surchargeGbpMinor;
  return convertMinorUnitsCeil(surchargeGbpMinor, "gbp", currency.trim().toLowerCase(), fxQuote);
}

export function getLocalTipAmountBounds(
  currency: string,
  bufferedGbpToChargeRate: number,
): { minimumTipMinor: number; maximumTipMinor: number } {
  const normalizedCurrency = currency.trim().toLowerCase();
  if (!normalizedCurrency || !Number.isFinite(bufferedGbpToChargeRate) || bufferedGbpToChargeRate <= 0) {
    throw new Error("A valid charge currency and FX rate are required to calculate tip limits.");
  }
  const unbufferedRate = normalizedCurrency === "gbp"
    ? 1
    : bufferedGbpToChargeRate / 1.05;
  return {
    minimumTipMinor: Math.ceil(300 * unbufferedRate),
    maximumTipMinor: Math.floor(3000 * unbufferedRate),
  };
}
