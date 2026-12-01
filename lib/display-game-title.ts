/**
 * Repair imported titles where source metadata separates every character with
 * whitespace (for example, "S e a l o f t h e S e v e n R e a l m s").
 * Normal words and intentional punctuation spacing are left unchanged.
 */
export function displayGameTitle(value: string | null | undefined): string {
  const title = (value ?? "").replace(/\s+/g, " ").trim();
  if (!title) return "Untitled game";
  return title.replace(/\b(?:[A-Za-z]\s+){2,}[A-Za-z]\b/g, (word) =>
    word.replace(/\s+/g, ""),
  );
}
