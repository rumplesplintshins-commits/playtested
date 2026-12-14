function decimalRational(value: number): { numerator: bigint; denominator: bigint } {
  const match = value.toString().toLowerCase().match(/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/);
  if (!match) throw new Error("Stripe returned an invalid exchange rate.");

  const fraction = match[2] ?? "";
  const exponent = Number(match[3] ?? 0);
  const scale = fraction.length - exponent;
  if (!Number.isSafeInteger(scale) || Math.abs(scale) > 400) {
    throw new Error("Stripe returned an unsupported exchange rate.");
  }

  let numerator = BigInt(`${match[1]}${fraction}`);
  let denominator = BigInt(1);
  if (scale > 0) denominator = BigInt(10) ** BigInt(scale);
  else if (scale < 0) numerator *= BigInt(10) ** BigInt(-scale);
  return { numerator, denominator };
}

/**
 * Stripe's BalanceTransaction exchange_rate multiplies source minor units by
 * the rate to produce destination minor units. Processing fees are reported
 * in the settlement transaction currency, so convert them back to the charge
 * currency by dividing and round up to the smallest charge currency unit.
 */
export function convertBalanceFeeToChargeMinorUnits(
  settlementFeeMinor: number,
  settlementCurrency: string,
  chargeCurrency: string,
  exchangeRate: unknown,
): number {
  if (!Number.isSafeInteger(settlementFeeMinor) || settlementFeeMinor < 0) {
    throw new Error("Stripe returned an invalid processing fee amount.");
  }
  if (settlementCurrency.toLowerCase() === chargeCurrency.toLowerCase()) return settlementFeeMinor;

  const rate = typeof exchangeRate === "number" ? exchangeRate : Number.NaN;
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("Unable to convert the Stripe processing fee because Stripe omitted a valid exchange rate.");
  }

  const { numerator, denominator } = decimalRational(rate);
  const converted = (BigInt(settlementFeeMinor) * denominator + numerator - BigInt(1)) / numerator;
  const result = Number(converted);
  if (!Number.isSafeInteger(result)) throw new Error("Converted Stripe processing fee is out of range.");
  return result;
}

/** Cap a processing-fee reimbursement at the unrefunded part of the fee. */
export function availableApplicationFeeRefund(
  processingFeeChargeMinor: number,
  applicationFeeMinor: number,
  applicationFeeRefundedMinor: number,
): number {
  for (const amount of [processingFeeChargeMinor, applicationFeeMinor, applicationFeeRefundedMinor]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Stripe returned invalid application fee amounts.");
    }
  }
  if (applicationFeeRefundedMinor > applicationFeeMinor) {
    throw new Error("Stripe reports more application-fee refunds than the collected fee.");
  }
  return Math.min(processingFeeChargeMinor, applicationFeeMinor - applicationFeeRefundedMinor);
}


/**
 * Split a developer-funded processing allowance without allowing Stripe fees
 * to consume the platform's configured fee. The tester reimbursement is
 * capped at the allowance; any remainder is eligible for return to the
 * developer after the corresponding application-fee refund is confirmed.
 */
export function calculateProcessingAllowanceReconciliation(
  actualProcessingFeePence: number,
  allowancePence: number,
  platformFeePence = 0,
): {
  testerReimbursementPence: number;
  unusedAllowancePence: number;
  shortfallPence: number;
  platformFeeAbsorbedPence: number;
} {
  for (const amount of [actualProcessingFeePence, allowancePence, platformFeePence]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Invalid processing-fee reconciliation amounts.");
    }
  }
  const overAllowance = Math.max(0, actualProcessingFeePence - allowancePence);
  const platformFeeAbsorbedPence = Math.min(platformFeePence, overAllowance);
  return {
    // Reimburse the full Stripe fee where the allowance plus platform fee can
    // cover it. The developer-funded allowance is used first; Playtested's
    // margin absorbs only the excess.
    testerReimbursementPence: Math.min(actualProcessingFeePence, allowancePence + platformFeePence),
    unusedAllowancePence: Math.max(0, allowancePence - actualProcessingFeePence),
    shortfallPence: Math.max(0, overAllowance - platformFeePence),
    platformFeeAbsorbedPence,
  };
}

/**
 * Return unused allowance only when both Stripe refund ledgers have room for
 * the complete matching pair. Never issue a partial pair automatically.
 */
export function calculateUnusedAllowanceReturn(
  unusedAllowancePence: number,
  chargeAmountPence: number,
  chargeAmountRefundedPence: number,
  applicationFeeAmountPence: number,
  applicationFeeAmountRefundedPence: number,
): { refundPence: number; manualReview: boolean } {
  for (const amount of [
    unusedAllowancePence,
    chargeAmountPence,
    chargeAmountRefundedPence,
    applicationFeeAmountPence,
    applicationFeeAmountRefundedPence,
  ]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Invalid unused-allowance refund amounts.");
    }
  }
  if (chargeAmountRefundedPence > chargeAmountPence ||
      applicationFeeAmountRefundedPence > applicationFeeAmountPence) {
    throw new Error("Stripe reports refunds above the original amount.");
  }
  if (unusedAllowancePence === 0) return { refundPence: 0, manualReview: false };
  const chargeCapacity = chargeAmountPence - chargeAmountRefundedPence;
  const applicationFeeCapacity = applicationFeeAmountPence - applicationFeeAmountRefundedPence;
  if (chargeCapacity < unusedAllowancePence || applicationFeeCapacity < unusedAllowancePence) {
    return { refundPence: 0, manualReview: true };
  }
  return { refundPence: unusedAllowancePence, manualReview: false };
}
