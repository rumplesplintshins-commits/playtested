import {
  convertBalanceFeeToChargeMinorUnits,
  extractStripeFeeComponents,
  MINIMUM_PLATFORM_RETAINED_PENCE,
  type StripeFeeDetailInput,
} from "@/lib/tester-tips/processing-fee";

export type StripeFeeDetail = StripeFeeDetailInput;

export type SandboxStripeFeeBreakdown = {
  actualProcessingFeeSettlementMinor: number;
  actualFxFeeSettlementMinor: number;
  actualUnclassifiedFeeSettlementMinor: number;
  settlementCurrency: string;
  actualProcessingFeePence: number;
  actualFxFeePence: number;
  actualUnclassifiedFeePence: number;
  requiresManualFxReview: boolean;
  manualReviewReason: string | null;
};

export function extractSandboxStripeFeeBreakdown(input: {
  feeDetails: StripeFeeDetail[];
  chargeCurrency: string;
  settlementCurrency: string;
  exchangeRate?: unknown;
  totalBalanceFeeMinor?: number | null;
}): SandboxStripeFeeBreakdown {
  const chargeCurrency = input.chargeCurrency.trim().toLowerCase();
  const settlementCurrency = input.settlementCurrency.trim().toLowerCase();
  if (!chargeCurrency || !settlementCurrency) {
    throw new Error("Stripe omitted a charge or settlement currency.");
  }

  const totalBalanceFeeMinor = Number(input.totalBalanceFeeMinor ?? 0);
  const components = extractStripeFeeComponents(
    input.feeDetails,
    settlementCurrency,
    totalBalanceFeeMinor,
  );
  const actualProcessingFeePence = convertBalanceFeeToChargeMinorUnits(
    components.processingFeeSettlementMinor,
    settlementCurrency,
    chargeCurrency,
    input.exchangeRate,
  );
  const actualFxFeePence = convertBalanceFeeToChargeMinorUnits(
    components.fxFeeSettlementMinor,
    settlementCurrency,
    chargeCurrency,
    input.exchangeRate,
  );
  const actualUnclassifiedFeePence = convertBalanceFeeToChargeMinorUnits(
    components.unclassifiedFeeSettlementMinor,
    settlementCurrency,
    chargeCurrency,
    input.exchangeRate,
  );

  let manualReviewReason: string | null = null;
  if (components.hasUnknownFeeTypes) {
    manualReviewReason = "Stripe returned a fee component that has not been classified.";
  } else if (!components.itemizationMatchesBalanceFee) {
    manualReviewReason = "Stripe's itemized fee details do not reconcile to the BalanceTransaction total.";
  } else if (chargeCurrency !== settlementCurrency) {
    manualReviewReason = "The charge and settlement currencies differ; refund FX conversion must be verified.";
  }

  return {
    actualProcessingFeeSettlementMinor: components.processingFeeSettlementMinor,
    actualFxFeeSettlementMinor: components.fxFeeSettlementMinor,
    actualUnclassifiedFeeSettlementMinor: components.unclassifiedFeeSettlementMinor,
    settlementCurrency,
    actualProcessingFeePence,
    actualFxFeePence,
    actualUnclassifiedFeePence,
    requiresManualFxReview: Boolean(manualReviewReason),
    manualReviewReason,
  };
}

export type SandboxFeeReconciliation = {
  applicationFeeRefundPence: number;
  developerAllowanceRefundPence: number;
  platformShortfallPence: number;
  platformFeeAbsorbedPence: number;
  platformFeeRetainedPence: number;
  canReconcileAutomatically: boolean;
};

/**
 * Reimburse the connected tester's actual Stripe processing and FX cost from
 * the application fee, return unused developer allowance, and preserve the configured minimum Playtested margin. Never partially reimburse automatically when
 * that floor cannot be met.
 */
export function calculateSandboxFeeReconciliation(
  actualCostPence: number,
  allowancePence: number,
  platformFeePence: number,
  minimumPlatformRetainedPence = MINIMUM_PLATFORM_RETAINED_PENCE,
): SandboxFeeReconciliation {
  const values = [actualCostPence, allowancePence, platformFeePence, minimumPlatformRetainedPence];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("Invalid sandbox processing-fee reconciliation amounts.");
  }
  const overAllowance = Math.max(0, actualCostPence - allowancePence);
  const maximumAbsorption = Math.max(0, platformFeePence - minimumPlatformRetainedPence);
  const platformFeeAbsorbedPence = Math.min(maximumAbsorption, overAllowance);
  const platformShortfallPence = Math.max(0, overAllowance - maximumAbsorption);
  const canReconcileAutomatically =
    platformFeePence >= minimumPlatformRetainedPence && platformShortfallPence === 0;

  return {
    applicationFeeRefundPence: canReconcileAutomatically ? Math.max(actualCostPence, allowancePence) : 0,
    developerAllowanceRefundPence: canReconcileAutomatically ? Math.max(0, allowancePence - actualCostPence) : 0,
    platformShortfallPence,
    platformFeeAbsorbedPence,
    platformFeeRetainedPence: platformFeePence - platformFeeAbsorbedPence,
    canReconcileAutomatically,
  };
}
