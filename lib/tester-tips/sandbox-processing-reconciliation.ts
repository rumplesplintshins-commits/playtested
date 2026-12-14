export type StripeFeeDetail = {
  type?: unknown;
  amount?: unknown;
  currency?: unknown;
  description?: unknown;
};

export type SandboxStripeFeeBreakdown = {
  actualProcessingFeePence: number;
  actualFxFeePence: number;
  requiresManualFxReview: boolean;
  manualReviewReason: string | null;
};

export function extractSandboxStripeFeeBreakdown(input: {
  feeDetails: StripeFeeDetail[];
  chargeCurrency: string;
  settlementCurrency: string;
  totalBalanceFeeMinor?: number | null;
}): SandboxStripeFeeBreakdown {
  const chargeCurrency = input.chargeCurrency.toLowerCase();
  const settlementCurrency = input.settlementCurrency.toLowerCase();
  if (!chargeCurrency || !settlementCurrency) {
    throw new Error("Stripe omitted a charge or settlement currency.");
  }

  let processing = 0;
  let fx = 0;
  let hasProcessingEntry = false;
  let hasUnclassifiedEntry = false;
  let fxDescriptionFound = false;

  for (const detail of input.feeDetails) {
    const type = typeof detail.type === "string" ? detail.type : "";
    const amount = Number(detail.amount);
    const currency = typeof detail.currency === "string" ? detail.currency.toLowerCase() : "";
    const description = typeof detail.description === "string" ? detail.description : "";

    // BalanceTransaction.fee can include the connected-account application fee.
    // Only Stripe's stripe_fee entries represent the card-processing expense.
    if (type === "application_fee") continue;

    if (type === "stripe_fee") {
      if (!Number.isSafeInteger(amount) || amount < 0 || currency !== settlementCurrency) {
        throw new Error("Stripe returned an invalid processing-fee detail.");
      }
      processing += amount;
      hasProcessingEntry = true;
      if (/currency conversion|foreign exchange|\bfx fee\b/i.test(description)) {
        fxDescriptionFound = true;
      }
      continue;
    }

    if (type === "stripe_fx_fee") {
      if (!Number.isSafeInteger(amount) || amount < 0 || currency !== settlementCurrency) {
        throw new Error("Stripe returned an invalid FX-fee detail.");
      }
      fx += amount;
      continue;
    }

    hasUnclassifiedEntry = true;
  }

  if (!Number.isSafeInteger(processing) || !Number.isSafeInteger(fx)) {
    throw new Error("Stripe fee details exceed the supported amount range.");
  }

  let manualReviewReason: string | null = null;
  if (chargeCurrency !== settlementCurrency) {
    manualReviewReason = "The charge and settlement currencies differ.";
  } else if (fx > 0 || fxDescriptionFound) {
    manualReviewReason = "Stripe returned a separate or possible currency-conversion fee.";
  } else if (hasUnclassifiedEntry) {
    manualReviewReason = "Stripe returned a fee component that has not been classified.";
  } else if (!hasProcessingEntry && Number(input.totalBalanceFeeMinor ?? 0) > 0) {
    manualReviewReason = "Stripe did not provide a distinct card-processing fee component.";
  }

  return {
    actualProcessingFeePence: processing,
    actualFxFeePence: fx,
    requiresManualFxReview: Boolean(manualReviewReason),
    manualReviewReason,
  };
}

export type SandboxFeeReconciliation = {
  applicationFeeRefundPence: number;
  developerAllowanceRefundPence: number;
  platformShortfallPence: number;
  canReconcileAutomatically: boolean;
};

/**
 * For a direct charge, the tester is debited for Stripe's processing fee.
 * Refund max(actual fee, allowance) from the application fee to restore the
 * tester's net reward. When the estimate was high, also refund the unused
 * allowance to the developer's card. The Playtested fee absorbs any overrun.
 */
export function calculateSandboxFeeReconciliation(
  actualProcessingFeePence: number,
  allowancePence: number,
  platformFeePence: number,
): SandboxFeeReconciliation {
  const values = [actualProcessingFeePence, allowancePence, platformFeePence];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("Invalid sandbox processing-fee reconciliation amounts.");
  }

  const platformShortfallPence = Math.max(
    0,
    actualProcessingFeePence - allowancePence - platformFeePence,
  );
  if (platformShortfallPence > 0) {
    return {
      applicationFeeRefundPence: 0,
      developerAllowanceRefundPence: 0,
      platformShortfallPence,
      canReconcileAutomatically: false,
    };
  }

  return {
    applicationFeeRefundPence: Math.max(actualProcessingFeePence, allowancePence),
    developerAllowanceRefundPence: Math.max(0, allowancePence - actualProcessingFeePence),
    platformShortfallPence: 0,
    canReconcileAutomatically: true,
  };
}
