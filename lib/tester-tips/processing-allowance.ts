import { MINIMUM_PLATFORM_RETAINED_PENCE } from "@/lib/tester-tips/processing-fee";

export type TesterTipProcessingAllowanceRule = {
  payout_country: string;
  charge_currency: string;
  settlement_currency: string;
  card_origin: string;
  processing_rate_bps: number;
  processing_fixed_pence: number;
  fx_rate_bps: number;
  fx_fixed_pence: number;
  enabled: boolean;
  verification_reference: string | null;
};

/**
 * Estimate the underlying Stripe processing and FX charges separately from
 * the developer-funded safety allowance. Amounts are calculated on the full
 * Checkout total (including the allowance), with each percentage component
 * rounded up to the next penny as Stripe may itemise them independently.
 */
/**
 * Estimate Stripe processing and FX costs on the complete developer charge.
 * The developer pays this estimate as a separate amount in addition to the
 * Playtested fee. The estimate includes its own effect on percentage fees,
 * but is not rounded into a safety buffer.
 */
export function calculateTesterTipEstimatedStripeCostPence(
  tipAmountPence: number,
  playtestedFeePence: number,
  rule: TesterTipProcessingAllowanceRule,
) {
  const values = [tipAmountPence, playtestedFeePence,
    rule.processing_rate_bps, rule.processing_fixed_pence,
    rule.fx_rate_bps, rule.fx_fixed_pence];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("Invalid amounts for the estimated Stripe cost.");
  }
  const base = tipAmountPence + playtestedFeePence;
  const costAt = (checkoutTotal: number) =>
    Math.ceil(checkoutTotal * rule.processing_rate_bps / 10000) + rule.processing_fixed_pence +
    Math.ceil(checkoutTotal * rule.fx_rate_bps / 10000) + rule.fx_fixed_pence;
  let estimate = costAt(base);
  for (let i = 0; i < 100; i++) {
    const next = costAt(base + estimate);
    if (!Number.isSafeInteger(next)) throw new Error("The estimated Stripe cost exceeds the supported amount range.");
    if (next === estimate) return estimate;
    if (next < estimate) return estimate;
    estimate = next;
  }
  throw new Error("The estimated Stripe cost did not converge safely.");
}

export function calculateTesterTipProcessingAllowancePence(
  tipAmountPence: number,
  platformFeePence: number,
  rule: TesterTipProcessingAllowanceRule,
  options: { allowSandboxOnlyReference?: boolean } = {},
) {
  const verificationReference = rule.verification_reference?.trim() ?? "";
  const hasAccountVerification =
    /^(ACCOUNT_VERIFIED|STRIPE_SUPPORT_CASE):\d{4}-\d{2}-\d{2}:.+$/.test(verificationReference);
  const hasSandboxOnlyReference = options.allowSandboxOnlyReference === true &&
    verificationReference.startsWith("SANDBOX_ONLY:");
  if ((!rule.enabled && !hasSandboxOnlyReference) ||
      (!hasAccountVerification && !hasSandboxOnlyReference)) {
    throw new Error("Stripe processing pricing has not been verified for this tester payout route. No payment has been started.");
  }
  if (typeof rule.charge_currency !== "string" || !/^[a-z]{3}$/.test(rule.charge_currency) ||
      typeof rule.settlement_currency !== "string" || !/^[a-z]{3}$/.test(rule.settlement_currency)) {
    throw new Error("The Stripe pricing rule does not identify its exact charge and settlement currencies. No payment has been started.");
  }
  if (!Number.isSafeInteger(platformFeePence) || platformFeePence < MINIMUM_PLATFORM_RETAINED_PENCE) {
    throw new Error("The Playtested fee is below its configured minimum. No payment has been started.");
  }

  const amounts = [tipAmountPence, platformFeePence];
  if (amounts.some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("The tester tip or Playtested fee is invalid. No payment has been started.");
  }

  const values = [
    rule.processing_rate_bps, rule.processing_fixed_pence,
    rule.fx_rate_bps, rule.fx_fixed_pence,
  ];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0) ||
      rule.processing_rate_bps > 10000 || rule.fx_rate_bps > 10000) {
    throw new Error("The configured Stripe processing allowance is invalid. No payment has been started.");
  }

  const totalRateBps = rule.processing_rate_bps + rule.fx_rate_bps;
  if (totalRateBps >= 10000) {
    throw new Error("The combined Stripe processing and FX rates must be below 100%. No payment has been started.");
  }

  // Card origin and settlement conversion cannot be known before card entry in
  // hosted Checkout. The explicit 'unknown' rule must therefore be a verified
  // conservative ceiling for every card origin and any expected FX exposure.
  //
  // The allowance itself is a Checkout line item, so Stripe charges percentage
  // fees on it too. Gross up against the full amount (tip + platform fee +
  // allowance). When both percentage components apply, reserve one extra penny
  // for the sum of their independent round-ups. Any unused allowance is
  // returned to the developer after Stripe confirms the actual fee.
  const variableBase = tipAmountPence + platformFeePence;
  const fixedTotalPence = rule.processing_fixed_pence + rule.fx_fixed_pence;
  const activePercentageRates =
    Number(rule.processing_rate_bps > 0) + Number(rule.fx_rate_bps > 0);
  const roundingReservePence = Math.max(0, activePercentageRates - 1);
  const denominator = 10000 - totalRateBps;
  const numerator =
    variableBase * totalRateBps +
    (fixedTotalPence + roundingReservePence) * 10000;

  if (!Number.isSafeInteger(variableBase) || !Number.isSafeInteger(fixedTotalPence) ||
      !Number.isSafeInteger(numerator) || denominator <= 0) {
    throw new Error("The Stripe processing allowance could not be calculated safely.");
  }

  const minimumAllowance = Math.ceil(numerator / denominator);
  // Round the developer-funded allowance up to the next 10p. Never round
  // down: Stripe's actual cost must be covered. Any unused amount is refunded.
  const allowance = Math.ceil(minimumAllowance / 10) * 10;
  const fullCheckoutAmountPence = variableBase + allowance;
  if (!Number.isSafeInteger(allowance) || allowance < 0 ||
      !Number.isSafeInteger(fullCheckoutAmountPence)) {
    throw new Error("The Stripe processing allowance could not be calculated safely.");
  }

  const processingRequired = Math.ceil(fullCheckoutAmountPence * rule.processing_rate_bps / 10000) +
    rule.processing_fixed_pence;
  const fxRequired = Math.ceil(fullCheckoutAmountPence * rule.fx_rate_bps / 10000) +
    rule.fx_fixed_pence;
  if (allowance < processingRequired + fxRequired) {
    throw new Error("The Stripe processing allowance did not cover the full Checkout amount.");
  }

  return allowance;
}
