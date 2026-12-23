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

assert(homepageSeed.includes('"use cache"'), "Homepage catalogue should remain cached after the first request.");
assert(homepageSeed.includes('publicProfileClient().rpc("get_public_catalogue"'), "The initial catalogue must still be loaded server-side.");
assert(catalogue.includes("initialCatalogue&&!initialCatalogue.error"), "The server-rendered seed must be passed into the catalogue client.");
assert(catalogue.includes('supabase.rpc("get_public_catalogue",argsFor(pageNumber))'), "Interactive filtering must retain the browser-side catalogue request.");

console.log("PASS homepage catalogue stays server-rendered, is cached at runtime, and is excluded from the production build.");

assert(homepageSeed.includes("loadFullCatalogueFallback"), "A full-catalogue fallback must exist if the featured catalogue RPC times out.");
assert(homepageSeed.includes('rpc("get_public_catalogue_fallback"'), "The fallback must return approved and eligible Steam listings through the fast catalogue RPC.");
assert(homepageSeed.includes("degraded: true"), "The homepage must identify a partial fallback rather than report a true empty catalogue.");
assert(catalogue.includes("All approved and eligible Steam listings remain available"), "Visitors must be told that the complete catalogue remains available during fallback.");
assert(catalogue.includes('supabase.rpc("get_public_catalogue_fallback",argsFor(pageNumber))'), "Every interactive catalogue page falls back to the full eligible catalogue.");
assert(catalogue.includes('loadError && totalCount === 0 ? "Catalogue temporarily unavailable"'), "A database error must never be displayed as a zero-game catalogue.");
