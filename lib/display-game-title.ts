/**
 * Keep public game titles readable when upstream metadata has inserted
 * character-level spacing. Canonical display labels are presentation-only:
 * stored catalogue metadata and search values are never changed.
 */
export function displayGameTitle(value: string | null | undefined): string {
  const title = (value ?? "").replace(/\s+/g, " ").trim();
  if (!title) return "Untitled game";

  const compact = title.replace(/\s+/g, "").toLocaleLowerCase("en");
  if (compact === "paix:sealofthesevenrealms") {
    return "PAIX: Seal of the Seven Realms";
  }

  return title;
}
