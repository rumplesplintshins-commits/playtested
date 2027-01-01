import "server-only";
import { unstable_cache } from "next/cache";
import { publicProfileClient } from "./public-profile-links";
import type { HomepageCatalogueSeed, PublicCatalogueRow } from "./public-catalogue-types";

async function loadHomepageCatalogue(): Promise<Omit<HomepageCatalogueSeed, "error" | "degraded">> {
  // The catalogue is public and can tolerate a 60-second freshness window.
  // A shared Next.js cache prevents every homepage request from repeating the
  // expensive full-catalogue aggregate and its temporary disk I/O.

  // Use the indexed, full-catalogue query as the normal public feed. The
  // enriched legacy RPC can time out on large Steam imports, so it is no
  // longer on the critical path for visitors.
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

  if (error) throw new Error("Public catalogue unavailable", { cause: error });
  const rows = (data ?? []) as PublicCatalogueRow[];
  return { rows, total: rows.length ? Number(rows[0].total_count ?? 0) : 0 };
}

const loadCachedHomepageCatalogue = unstable_cache(
  loadHomepageCatalogue,
  [
    "homepage-public-catalogue-v1",
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  ],
  { revalidate: 60, tags: ["homepage-catalogue"] }
);

export async function homepageCatalogueSeed(): Promise<HomepageCatalogueSeed> {
  // CI builds do not have a reachable Supabase service. The isolated discoverability
  // test opts in explicitly; production rendering is deferred to the incoming request.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if ((process.env.CI === "true" && process.env.PLAYTESTED_CI_CATALOGUE_SEED !== "true") || !supabaseUrl) {
    return { rows: [], total: 0, error: true };
  }

  try {
    return { ...(await loadCachedHomepageCatalogue()), error: false };
  } catch (error) {
    console.error("Could not load the public game catalogue:", error);
    return { rows: [], total: 0, error: true };
  }
}
