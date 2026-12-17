import { getMinimumRetainedMarginQuote } from "@/lib/tester-tips/ecb-fx";
import { formatMinorAmount } from "@/lib/tester-tips/currency.mjs";
import {
  DEVELOPER_RECIPROCITY_CARD_CURRENCY,
  calculateCampaignUnlockLocalPrice,
  roundUpToEnding99,
} from "./pricing.mjs";

export const DEVELOPER_RECIPROCITY_CARD_REGIONS = [
  { code: "GB", label: "United Kingdom", currency: DEVELOPER_RECIPROCITY_CARD_CURRENCY.GB },
  { code: "FR", label: "EEA / Europe", currency: DEVELOPER_RECIPROCITY_CARD_CURRENCY.FR },
  { code: "US", label: "United States", currency: DEVELOPER_RECIPROCITY_CARD_CURRENCY.US },
  { code: "CA", label: "Canada", currency: DEVELOPER_RECIPROCITY_CARD_CURRENCY.CA },
] as const;

export type DeveloperReciprocityCardCountry = typeof DEVELOPER_RECIPROCITY_CARD_REGIONS[number]["code"];

export type DeveloperReciprocityUnlockPrice = {
  cardCountryEstimate: DeveloperReciprocityCardCountry;
  currency: "gbp" | "eur" | "usd" | "cad";
  amountMinor: number;
  formattedAmount: string;
  fxRate: number;
  fxSource: string;
  fxReferenceDate: string | null;
};

function roundUpToEnding99(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error("The converted campaign unlock price is invalid.");
  }
  const lowerEnding = Math.floor(amountMinor / 100) * 100 + 99;
  return lowerEnding >= amountMinor ? lowerEnding : lowerEnding + 100;
}

/**
 * Base unlock is £6.99. Non-GBP prices use the current ECB quote with the
 * existing 5% Playtested FX safety buffer, then round UP to a .99 price point.
 * We fail closed if the official reference quote is stale or unavailable.
 */
export async function getDeveloperReciprocityUnlockPrice(
  cardCountryEstimate: string,
): Promise<DeveloperReciprocityUnlockPrice> {
  const region = DEVELOPER_RECIPROCITY_CARD_REGIONS.find(
    item => item.code === cardCountryEstimate.trim().toUpperCase(),
  );
  if (!region) throw new Error("Choose where your payment card was issued.");

  if (region.currency === "gbp") {
    return {
      cardCountryEstimate: region.code,
      currency: "gbp",
      amountMinor: 699,
      formattedAmount: formatMinorAmount(699, "gbp"),
      fxRate: 1,
      fxSource: "GBP_FIXED",
      fxReferenceDate: null,
    };
  }

  const quote = await getMinimumRetainedMarginQuote(region.currency);
  const amountMinor = calculateCampaignUnlockLocalPrice(699, quote.fxRate);
  return {
    cardCountryEstimate: region.code,
    currency: region.currency,
    amountMinor,
    formattedAmount: formatMinorAmount(amountMinor, region.currency),
    fxRate: quote.fxRate,
    fxSource: quote.fxSource,
    fxReferenceDate: quote.fxReferenceDate,
  };
}

export function roundUpCampaignUnlockTo99ForTest(amountMinor: number): number {
  return roundUpToEnding99(amountMinor);
}
