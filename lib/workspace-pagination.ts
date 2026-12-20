export type DatedWorkspaceItem = { id: string; submittedAt?: string | null };

export function sortWorkspaceSubmissions<T extends DatedWorkspaceItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const aDate = Date.parse(a.submittedAt ?? "") || 0;
    const bDate = Date.parse(b.submittedAt ?? "") || 0;
    return bDate - aDate || a.id.localeCompare(b.id);
  });
}

export function paginateItems<T>(items: readonly T[], requestedPage: number, pageSize = 10): {
  items: T[];
  currentPage: number;
  pageCount: number;
  startIndex: number;
  endIndex: number;
} {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError("Page size must be a positive integer.");
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1;
  const currentPage = Math.min(pageCount, Math.max(1, safePage));
  const startIndex = items.length === 0 ? 0 : (currentPage - 1) * pageSize;
  const pageItems = items.slice(startIndex, startIndex + pageSize);
  return { items: pageItems, currentPage, pageCount, startIndex, endIndex: startIndex + pageItems.length };
}
