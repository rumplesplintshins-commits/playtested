import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const page = readFileSync(
  fileURLToPath(new URL("../app/page.tsx", import.meta.url)),
  "utf8"
);
const homepageSeed = readFileSync(
  fileURLToPath(new URL("../lib/homepage-catalogue.ts", import.meta.url)),
  "utf8"
);
const catalogue = readFileSync(
  fileURLToPath(new URL("../app/components/GameCatalogue.tsx", import.meta.url)),
  "utf8"
);

assert(page.includes('import { connection } from "next/server"'), "Homepage must use Next.js request-time rendering.");
const homeStart = page.indexOf("export default async function Home(");
const connectionCall = page.indexOf("await connection();", homeStart);
const seedCall = page.indexOf("homepageCatalogueSeed()", homeStart);
assert(homeStart >= 0 && connectionCall > homeStart && seedCall > connectionCall, "The request boundary must be awaited before querying the cached catalogue.");
assert(page.includes("<GameCatalogue initialCatalogue={initialCatalogue} />"), "Catalogue must render directly in the page, not behind a streamed Suspense fallback.");

assert(homepageSeed.includes("unstable_cache"), "Homepage catalogue data must use the shared server cache.");
assert(homepageSeed.includes("revalidate: 60"), "Homepage catalogue cache must revalidate at least once per minute.");
assert(homepageSeed.includes("loadCachedHomepageCatalogue()"), "Homepage requests must reuse the bounded shared catalogue cache.");
assert(homepageSeed.includes('publicProfileClient().rpc("get_public_catalogue_fallback"'), "The homepage uses the fast full-catalogue RPC as its normal server-side data source.");
assert(!homepageSeed.includes('publicProfileClient().rpc("get_public_catalogue"'), "The timeout-prone enriched RPC must not block the public homepage.");
assert(catalogue.includes("initialCatalogue&&!initialCatalogue.error"), "The server-rendered seed must be passed into the catalogue client.");
assert(catalogue.includes('supabase.rpc("get_public_catalogue_fallback",argsFor(pageNumber))'), "Every interactive catalogue page uses the fast full-catalogue feed.");
assert(!catalogue.includes('supabase.rpc("get_public_catalogue",argsFor(pageNumber))'), "Interactive browsing must not call the timeout-prone enriched catalogue RPC.");

console.log("PASS homepage catalogue stays request-rendered and uses a 60-second shared data cache.");

assert(homepageSeed.includes('rpc("get_public_catalogue_fallback"'), "The fast homepage feed must return approved and eligible Steam listings.");
assert(catalogue.includes('supabase.rpc("get_public_catalogue_fallback",argsFor(pageNumber))'), "Every interactive catalogue page uses the full eligible catalogue.");
assert(catalogue.includes('loadError && totalCount === 0 ? "Catalogue temporarily unavailable"'), "A database error must never be displayed as a zero-game catalogue.");
