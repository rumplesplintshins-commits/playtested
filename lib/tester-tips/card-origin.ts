const EEA_COUNTRIES = new Set([
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GI","GR","HU","IS",
  "IE","IT","LV","LI","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE",
]);

export const TESTER_TIP_CARD_COUNTRY_ESTIMATES = ["GB","FR","US","CA","OTHER"] as const;
export type TesterTipCardCountryEstimate = typeof TESTER_TIP_CARD_COUNTRY_ESTIMATES[number];
export type TesterTipCardOriginPricingGroup = "domestic" | "eea" | "international";

/**
 * Selects a conservative published pricing band from the developer's stated
 * card issuing country. Stripe's actual Charge.card.country remains the
 * authoritative evidence after payment.
 */
export function getTesterTipCardOriginPricingGroup(
  payoutCountry: string,
  cardCountryEstimate: TesterTipCardCountryEstimate,
): TesterTipCardOriginPricingGroup {
  const payout = payoutCountry.trim().toUpperCase();
  if (cardCountryEstimate === "OTHER") return "international";
  const card = cardCountryEstimate;
  if (card === payout) return "domestic";
  if (payout === "GB" && EEA_COUNTRIES.has(card)) return "eea";
  if (EEA_COUNTRIES.has(payout) && EEA_COUNTRIES.has(card)) return "eea";
  return "international";
}
