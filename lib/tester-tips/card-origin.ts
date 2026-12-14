const EEA_COUNTRIES = new Set([
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GI","GR","HU","IS",
  "IE","IT","LV","LI","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE",
]);

export type CardCountryEstimate = "GB" | "US" | "CA" | "FR" | "OTHER";
export type CardOriginPricingGroup = "domestic" | "eea" | "international";

/**
 * Estimate the card-origin pricing band relative to the connected Stripe
 * account's country. Stripe's actual card.country from the Charge remains the
 * source of truth after payment.
 */
export function getCardOriginPricingGroup(
  payoutCountry: string,
  cardCountryEstimate: CardCountryEstimate,
): CardOriginPricingGroup {
  const payout = payoutCountry.trim().toUpperCase();
  if (cardCountryEstimate === "OTHER") return "international";
  const card = cardCountryEstimate;
  if (card === payout) return "domestic";
  // For UK-connected accounts, Stripe's UK schedule has a distinct EEA
  // issuing-country band even though the UK is no longer an EEA member.
  if (payout === "GB" && EEA_COUNTRIES.has(card)) return "eea";
  if (EEA_COUNTRIES.has(card) && EEA_COUNTRIES.has(payout)) return "eea";
  return "international";
}
