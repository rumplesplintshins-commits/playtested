export type CardOriginSelection = "GB" | "EEA" | "US" | "CA" | "OTHER";
export type CardOriginPricingGroup = "domestic" | "eea" | "international";

export function normalizeCardOriginSelection(value: unknown): CardOriginPricingGroup | null {
  switch (value) {
    case "GB": return "domestic";
    case "EEA": return "eea";
    case "US":
    case "CA":
    case "OTHER": return "international";
    default: return null;
  }
}
