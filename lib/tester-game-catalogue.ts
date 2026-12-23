export type TesterCatalogueRpcResult = {
  data: unknown;
  error: { message: string } | null;
};

type TesterCatalogueRequest = () => PromiseLike<TesterCatalogueRpcResult>;

/**
 * Keep the Tester Hub usable when the optimised discovery RPC is slow or
 * unavailable. Both RPCs return the same card shape; the fallback also
 * preserves publication metadata and oldest-first ordering.
 */
export async function loadTesterCatalogue(
  primaryRequest: TesterCatalogueRequest,
  fallbackRequest: TesterCatalogueRequest,
): Promise<TesterCatalogueRpcResult> {
  try {
    const primary = await primaryRequest();
    if (!primary.error && Array.isArray(primary.data)) {
      return primary;
    }
  } catch {
    // Continue to the independent fallback RPC.
  }

  return fallbackRequest();
}
