export const DEVELOPER_RECIPROCITY_CARD_CURRENCY = Object.freeze({
  GB: "gbp",
  FR: "eur",
  US: "usd",
  CA: "cad",
});

export function roundUpToEnding99(amountMinor) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error("The converted campaign unlock price is invalid.");
  }
  const lowerEnding = Math.floor(amountMinor / 100) * 100 + 99;
  return lowerEnding >= amountMinor ? lowerEnding : lowerEnding + 100;
}

export function calculateCampaignUnlockLocalPrice(baseGbpMinor, gbpToLocalRate) {
  if (!Number.isSafeInteger(baseGbpMinor) || baseGbpMinor <= 0 ||
      !Number.isFinite(gbpToLocalRate) || gbpToLocalRate <= 0) {
    throw new Error("A valid campaign unlock amount and verified exchange rate are required.");
  }
  return roundUpToEnding99(Math.ceil(baseGbpMinor * gbpToLocalRate));
}
