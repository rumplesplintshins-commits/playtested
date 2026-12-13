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
  const values = [
    rule.processing_rate_bps, rule.processing_fixed_pence,
    rule.fx_rate_bps, rule.fx_fixed_pence,
  ];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0) ||
      rule.processing_rate_bps > 10000 || rule.fx_rate_bps > 10000) {
    throw new Error("The configured Stripe processing allowance is invalid. No payment has been started.");
  }
  // Card origin and settlement conversion cannot be known before card entry in
  // hosted Checkout. The explicit 'unknown' rule must therefore be a verified
  // conservative ceiling for every card origin and any expected FX exposure.
  const variableBase = tipAmountPence + platformFeePence;
  const processing = Math.ceil(variableBase * rule.processing_rate_bps / 10000) +
    rule.processing_fixed_pence;
  const fx = Math.ceil(variableBase * rule.fx_rate_bps / 10000) + rule.fx_fixed_pence;
  const allowance = processing + fx;
  if (!Number.isSafeInteger(allowance) || allowance < 0) {
    throw new Error("The Stripe processing allowance could not be calculated safely.");
  }
  return allowance;
}
