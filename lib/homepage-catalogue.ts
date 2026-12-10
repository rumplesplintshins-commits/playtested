import type { HomepageCatalogueSeed } from "./public-catalogue-types";

/**
 * The public catalogue is fetched by the browser after the homepage mounts.
 * Do not query Supabase while Next.js prerenders the homepage on Render:
 * production builds must not depend on database availability or query latency.
 */
export async function homepageCatalogueSeed(): Promise<HomepageCatalogueSeed> {
  return { rows: [], total: 0, error: false };
}
