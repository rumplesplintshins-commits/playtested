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

assert(page.includes('import { connection } from "next/server"'), "Homepage catalogue must use Next.js request-time rendering.");
assert(page.includes("<Suspense fallback={<HomepageCatalogueFallback />}>"), "Request-time catalogue must sit inside a Suspense boundary.");
assert(page.includes("<HomepageCatalogueSection />"), "Homepage must render the request-time server catalogue section.");
const sectionStart = page.indexOf("async function HomepageCatalogueSection()");
const connectionCall = page.indexOf("await connection();", sectionStart);
const seedCall = page.indexOf("await homepageCatalogueSeed();", sectionStart);
assert(sectionStart >= 0 && connectionCall > sectionStart && seedCall > connectionCall, "The incoming request must be awaited before querying the cached catalogue.");

assert(homepageSeed.includes('"use cache"'), "Homepage catalogue should remain cached after the first request.");
assert(homepageSeed.includes('publicProfileClient().rpc("get_public_catalogue"'), "The initial catalogue must still be loaded server-side.");
assert(catalogue.includes("initialCatalogue&&!initialCatalogue.error"), "The server-rendered seed must be passed into the catalogue client.");
assert(catalogue.includes('supabase.rpc("get_public_catalogue",argsFor(pageNumber))'), "Interactive filtering must retain the browser-side catalogue request.");

console.log("PASS homepage catalogue stays server-rendered, is cached at runtime, and is excluded from the production build.");
