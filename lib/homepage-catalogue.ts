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


async function loadApprovedCatalogueFallback(): Promise<Omit<HomepageCatalogueSeed, "error" | "degraded">> {
  "use cache";
  cacheLife("minutes");

  // Safety net: keep approved games visible when the full Steam + reception RPC
  // times out. This deliberately avoids imported-game joins and global scoring.
  const { data, error, count } = await publicProfileClient()
    .from("approved_games")
    .select("id,title,developer_name,genre,description,image_url,game_link,ai_type,submitted_at,steam_app_id,platform", { count: "exact" })
    .order("submitted_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .range(0, 23);

  if (error) throw new Error("Approved-game catalogue fallback unavailable", { cause: error });

  const total = count ?? data?.length ?? 0;
  const rows: PublicCatalogueRow[] = (data ?? []).map((game) => ({
    source_type: "approved",
    game_id: game.id,
    steam_app_id: game.steam_app_id,
    title: game.title ?? "Untitled game",
    developer_name: game.developer_name ?? "Unknown developer",
    genre: game.genre ?? "Uncategorised",
    description: game.description ?? "",
    image_url: game.image_url ?? "",
    game_link: game.game_link ?? "",
    ai_type: game.ai_type ?? "AI use unknown",
    verification_status: "Not yet verified",
    quality_score: 0,
    submitted_at: game.submitted_at,
    is_nsfw: false,
    has_playtested_profile: true,
    total_count: total,
    platform: game.platform ?? null,
  }));

  return { rows, total };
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
    console.error("Could not load the full server-rendered public catalogue; using approved-game fallback:", error);
    try {
      const fallback = await loadApprovedCatalogueFallback();
      return { ...fallback, error: false, degraded: true };
    } catch (fallbackError) {
      console.error("Approved-game catalogue fallback also failed:", fallbackError);
      return { rows: [], total: 0, error: true };
    }
  }
}
