function decimalRational(value: number): { numerator: bigint; denominator: bigint } {
  const match = value.toString().toLowerCase().match(/^(\\d+)(?:\\.(\\d+))?(?:e([+-]?\\d+))?$/);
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

export const MINIMUM_PLATFORM_RETAINED_PENCE = 100;

export type StripeFeeDetailInput = {
  type?: unknown;
  amount?: unknown;
  currency?: unknown;
  description?: unknown;
};

export type StripeFeeComponents = {
  processingFeeSettlementMinor: number;
  fxFeeSettlementMinor: number;
  itemizedFeeSettlementMinor: number;
  hasUnknownFeeTypes: boolean;
  itemizationMatchesBalanceFee: boolean;
};

/**
 * Split Stripe's itemized BalanceTransaction fee details. Application fees are
 * not Stripe processing costs and must never be counted as such.
 */
export function extractStripeFeeComponents(
  feeDetails: StripeFeeDetailInput[],
  settlementCurrency: string,
  balanceFeeMinor: number,
): StripeFeeComponents {
  const currency = settlementCurrency.trim().toLowerCase();
  if (!currency || !Number.isSafeInteger(balanceFeeMinor) || balanceFeeMinor < 0) {
    throw new Error("Stripe returned an invalid balance-transaction fee or currency.");
  }

  let processing = 0;
  let fx = 0;
  let itemizedTotal = 0;
  let hasUnknownFeeTypes = false;

  for (const detail of feeDetails) {
    const type = typeof detail.type === "string" ? detail.type : "";
    const amount = Number(detail.amount);
    const detailCurrency = typeof detail.currency === "string" ? detail.currency.toLowerCase() : "";
    const description = typeof detail.description === "string" ? detail.description : "";
    if (!Number.isSafeInteger(amount) || amount < 0 || detailCurrency !== currency) {
      throw new Error("Stripe returned an invalid or mismatched fee detail.");
    }
    itemizedTotal += amount;
    if (!Number.isSafeInteger(itemizedTotal)) {
      throw new Error("Stripe fee details exceed the supported amount range.");
    }

    if (type === "application_fee") continue;
    if (type === "stripe_fx_fee" || type === "currency_conversion_fee" ||
        /currency conversion|foreign exchange|\\bfx fee\\b/i.test(description)) {
      fx += amount;
    } else if (type === "stripe_fee") {
      processing += amount;
    } else {
      hasUnknownFeeTypes = true;
    }
  }

  if (!Number.isSafeInteger(processing) || !Number.isSafeInteger(fx)) {
    throw new Error("Stripe fee details exceed the supported amount range.");
  }

  return {
    processingFeeSettlementMinor: processing,
    fxFeeSettlementMinor: fx,
    itemizedFeeSettlementMinor: itemizedTotal,
    hasUnknownFeeTypes,
    itemizationMatchesBalanceFee: itemizedTotal === balanceFeeMinor,
  };
}

/**
 * Stripe's BalanceTransaction exchange_rate multiplies charge/source minor
 * units by the rate to produce settlement/destination minor units. Convert a
 * settlement-currency fee back to the GBP charge currency and round up.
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
 * Reconcile a developer-funded allowance while protecting a hard minimum
 * platform retention. The allowance is passed through to cover Stripe costs;
 * only an overrun may consume the Playtested fee.
 *
 * If the overrun would take retained Playtested fee below the configured
 * floor, no automatic partial reimbursement is made: all refund legs require
 * manual review so the tester is not left with a knowingly reduced reward.
 */
export function calculateProcessingAllowanceReconciliation(
  actualProcessingFeePence: number,
  allowancePence: number,
  platformFeePence = 0,
  minimumPlatformRetainedPence = MINIMUM_PLATFORM_RETAINED_PENCE,
): {
  testerReimbursementPence: number;
  unusedAllowancePence: number;
  shortfallPence: number;
  platformFeeAbsorbedPence: number;
  platformFeeRetainedPence: number;
  canReconcileAutomatically: boolean;
} {
  for (const amount of [actualProcessingFeePence, allowancePence, platformFeePence, minimumPlatformRetainedPence]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Invalid processing-fee reconciliation amounts.");
    }
  }
  const overAllowance = Math.max(0, actualProcessingFeePence - allowancePence);
  const maximumAbsorption = Math.max(0, platformFeePence - minimumPlatformRetainedPence);
  const platformFeeAbsorbedPence = Math.min(maximumAbsorption, overAllowance);
  const shortfallPence = Math.max(0, overAllowance - maximumAbsorption);
  const canReconcileAutomatically =
    platformFeePence >= minimumPlatformRetainedPence && shortfallPence === 0;

  return {
    testerReimbursementPence: canReconcileAutomatically ? actualProcessingFeePence : 0,
    unusedAllowancePence: canReconcileAutomatically ? Math.max(0, allowancePence - actualProcessingFeePence) : 0,
    shortfallPence,
    platformFeeAbsorbedPence,
    platformFeeRetainedPence: platformFeePence - platformFeeAbsorbedPence,
    canReconcileAutomatically,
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
