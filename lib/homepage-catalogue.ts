import "server-only";
import { cacheLife } from "next/cache";
import { publicProfileClient } from "./public-profile-links";
import type { HomepageCatalogueSeed, PublicCatalogueRow } from "./public-catalogue-types";

async function loadHomepageCatalogue(): Promise<Omit<HomepageCatalogueSeed, "error" | "degraded">> {
  "use cache";
  cacheLife("minutes");

  const { data, error } = await publicProfileClient().rpc("get_public_catalogue", {
    p_page: 1,
    p_page_size: 24,
    p_search: "",
    p_genre: "All genres",
    p_verification: "All verification statuses",
    p_ai_type: "All AI types",
    p_include_nsfw: false,
    p_sort: "Featured",
    p_platform: "all",
  });

  if (error) {
    throw new Error("Homepage public catalogue unavailable", { cause: error });
  }

  const rows = (data ?? []) as PublicCatalogueRow[];
  return {
    rows,
    total: rows.length ? Number(rows[0].total_count ?? 0) : 0,
  };
}


async function loadFullCatalogueFallback(): Promise<Omit<HomepageCatalogueSeed, "error" | "degraded">> {
  // This emergency path is deliberately uncached: it runs directly on the
  // incoming request whenever the enriched catalogue times out. The SQL RPC
  // is designed for a sub-second page read and preserves full pagination.

  // Safety net: this feed includes approved games and eligible Steam imports,
  // without the global feedback-enrichment and featured-score work.
  const { data, error } = await publicProfileClient().rpc("get_public_catalogue_fallback", {
    p_page: 1,
    p_page_size: 24,
    p_search: "",
    p_genre: "All genres",
    p_verification: "All verification statuses",
    p_ai_type: "All AI types",
    p_include_nsfw: false,
    p_sort: "Featured",
    p_platform: "all",
  });

  if (error) throw new Error("Full catalogue fallback unavailable", { cause: error });
  const rows = (data ?? []) as PublicCatalogueRow[];
  return { rows, total: rows.length ? Number(rows[0].total_count ?? 0) : 0 };
}

export async function homepageCatalogueSeed(): Promise<HomepageCatalogueSeed> {
  // CI builds do not have a reachable Supabase service. The isolated discoverability
  // test opts in explicitly; production rendering is deferred to the incoming request.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if ((process.env.CI === "true" && process.env.PLAYTESTED_CI_CATALOGUE_SEED !== "true") || !supabaseUrl) {
    return { rows: [], total: 0, error: true };
  }

  try {
    return { ...(await loadHomepageCatalogue()), error: false };
  } catch (error) {
    console.error("Could not load the full server-rendered public catalogue; using full-catalogue fallback:", error);
    try {
      const fallback = await loadFullCatalogueFallback();
      return { ...fallback, error: false, degraded: true };
    } catch (fallbackError) {
      console.error("Full catalogue fallback failed:", {
        message: fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
        cause: fallbackError instanceof Error ? fallbackError.cause : undefined,
      });
      return { rows: [], total: 0, error: true };
    }
  }
}
