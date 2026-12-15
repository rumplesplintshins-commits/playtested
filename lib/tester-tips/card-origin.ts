import { EEA_COUNTRY_CODES } from "@/lib/tester-tips/supported-countries";

const EEA_COUNTRIES = new Set<string>(EEA_COUNTRY_CODES);

// These are the only card-origin regions Playtested supports for tester tips.
// EEA is deliberately a region rather than a single example country.
export const TESTER_TIP_CARD_COUNTRY_ESTIMATES = ["GB","EEA","US","CA"] as const;
export type TesterTipCardCountryEstimate = typeof TESTER_TIP_CARD_COUNTRY_ESTIMATES[number];
export type TesterTipCardOriginPricingGroup = "domestic" | "eea" | "international";

/**
 * Selects a conservative pricing band from the payer's stated card region.
 * A UK card estimate reserves against the premium UK card rate so the fee is
 * not underfunded. Stripe's actual card country and fee remain authoritative.
 */
export function getTesterTipCardOriginPricingGroup(
  payoutCountry: string,
  cardCountryEstimate: TesterTipCardCountryEstimate,
): TesterTipCardOriginPricingGroup {
  const payout = payoutCountry.trim().toUpperCase();
  if (!TESTER_TIP_CARD_COUNTRY_ESTIMATES.includes(cardCountryEstimate)) {
    throw new Error("Choose a supported payment card region: UK, EEA, US or Canada.");
  }
  if (cardCountryEstimate === "EEA") {
    return payout === "GB" || EEA_COUNTRIES.has(payout) ? "eea" : "international";
  }
  if (cardCountryEstimate === payout) return "domestic";
  return "international";
}
