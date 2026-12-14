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
): { testerReimbursementPence: number; unusedAllowancePence: number; shortfallPence: number } {
  for (const amount of [actualProcessingFeePence, allowancePence]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Invalid processing-fee reconciliation amounts.");
    }
  }
  return {
    testerReimbursementPence: Math.min(actualProcessingFeePence, allowancePence),
    unusedAllowancePence: Math.max(0, allowancePence - actualProcessingFeePence),
    shortfallPence: Math.max(0, actualProcessingFeePence - allowancePence),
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



export type StripeFeeDetail = {
  amount?: unknown;
  currency?: unknown;
  type?: unknown;
  description?: unknown;
};

export type StripeFxBalanceTransaction = {
  amount?: unknown;
  currency?: unknown;
  type?: unknown;
  source?: unknown;
};

/**
 * Stripe's fee_details descriptions are arbitrary text and do not expose a
 * structured FX-fee category. Therefore this helper only calculates the
 * charge's reported balance-transaction fee and flags any possible FX fee
 * evidence or cross-currency settlement for manual review. It deliberately
 * never estimates an FX amount or assumes an exchange rate proves the FX fee.
 */
export function calculateStripeChargeFeeBreakdown(input: {
  balanceFeeMinor: number;
  settlementCurrency: string;
  chargeCurrency: string;
  exchangeRate: unknown;
  feeDetails: StripeFeeDetail[];
  separateFxTransactions: StripeFxBalanceTransaction[];
  chargeId: string;
}): {
  processingFeeChargeMinor: number;
  fxFeeChargeMinor: 0;
  totalFeeChargeMinor: number;
  requiresManualReview: boolean;
} {
  const { balanceFeeMinor, settlementCurrency, chargeCurrency, exchangeRate, feeDetails,
    separateFxTransactions, chargeId } = input;
  if (!Number.isSafeInteger(balanceFeeMinor) || balanceFeeMinor < 0 ||
      !settlementCurrency.trim() || !chargeCurrency.trim() || !Array.isArray(feeDetails) ||
      !Array.isArray(separateFxTransactions)) {
    throw new Error("Stripe returned incomplete fee reconciliation data.");
  }

  let possibleEmbeddedFx = false;
  for (const detail of feeDetails) {
    const amount = Number(detail.amount);
    const currency = typeof detail.currency === "string" ? detail.currency.toLowerCase() : "";
    if (!Number.isSafeInteger(amount) || amount < 0 || !currency) {
      throw new Error("Stripe returned an invalid fee detail.");
    }
    if (detail.type !== "stripe_fee" && detail.type !== "application_fee" &&
        detail.type !== "payment_method_passthrough_fee" && detail.type !== "tax") {
      throw new Error("Stripe returned an unrecognised fee-detail type.");
    }
    const description = typeof detail.description === "string" ? detail.description : "";
    if (/currency conversion|\bfx fee\b|foreign exchange/i.test(description)) {
      possibleEmbeddedFx = true;
    }
  }

  let possibleSeparateFx = false;
  for (const transaction of separateFxTransactions) {
    if (transaction.type !== "stripe_fx_fee" ||
        (typeof transaction.source === "string" && transaction.source !== chargeId)) {
      throw new Error("Stripe returned an ambiguous standalone FX fee transaction.");
    }
    possibleSeparateFx = true;
  }

  const processingFeeChargeMinor = convertBalanceFeeToChargeMinorUnits(
    balanceFeeMinor, settlementCurrency, chargeCurrency, exchangeRate,
  );
  return {
    processingFeeChargeMinor,
    fxFeeChargeMinor: 0,
    totalFeeChargeMinor: processingFeeChargeMinor,
    requiresManualReview: possibleEmbeddedFx || possibleSeparateFx ||
      settlementCurrency.toLowerCase() !== chargeCurrency.toLowerCase(),
  };
}
