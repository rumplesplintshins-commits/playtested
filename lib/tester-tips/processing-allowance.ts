import { MINIMUM_PLATFORM_RETAINED_PENCE } from "@/lib/tester-tips/processing-fee";

export type TesterTipProcessingAllowanceRule = {
  payout_country: string;
  charge_currency: string;
  card_origin: string;
  processing_rate_bps: number;
  processing_fixed_pence: number;
  fx_rate_bps: number;
  fx_fixed_pence: number;
  enabled: boolean;
  verification_reference: string | null;
};

export function calculateTesterTipProcessingAllowancePence(
  tipAmountPence: number,
  platformFeePence: number,
  rule: TesterTipProcessingAllowanceRule,
) {
  if (!rule.enabled || !rule.verification_reference?.trim()) {
    throw new Error("Stripe processing pricing has not been verified for this tester payout route. No payment has been started.");
  }
  if (!Number.isSafeInteger(platformFeePence) || platformFeePence < MINIMUM_PLATFORM_RETAINED_PENCE) {
    throw new Error("The Playtested fee must be at least £1.00 before processing costs. No payment has been started.");
  }
  const values = [
    rule.processing_rate_bps, rule.processing_fixed_pence,
    rule.fx_rate_bps, rule.fx_fixed_pence,
  ];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0) ||
      rule.processing_rate_bps > 10000 || rule.fx_rate_bps > 10000) {
    throw new Error("The configured Stripe processing allowance is invalid. No payment has been started.");
  }
  // Stripe calculates processing on the full amount charged, including the
  // processing allowance itself. Gross the allowance up so the connected
  // tester's balance retains the full tip after Stripe deducts its fee.
  const baseAmount = tipAmountPence + platformFeePence;
  const combinedRateBps = rule.processing_rate_bps + rule.fx_rate_bps;
  const combinedFixedPence = rule.processing_fixed_pence + rule.fx_fixed_pence;
  if (combinedRateBps >= 10000) {
    throw new Error("The configured Stripe processing and FX rates are too high.");
  }
  const rate = combinedRateBps / 10000;
  const grossedUpAllowance = Math.ceil(
    (baseAmount * rate + combinedFixedPence) / (1 - rate),
  );
  const allowance = grossedUpAllowance;
  if (!Number.isSafeInteger(allowance) || allowance < 0) {
    throw new Error("The Stripe processing allowance could not be calculated safely.");
  }
  return allowance;
}
