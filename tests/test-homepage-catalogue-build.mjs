import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const homepageSeed = readFileSync(
  fileURLToPath(new URL("../lib/homepage-catalogue.ts", import.meta.url)),
  "utf8"
);
const catalogue = readFileSync(
  fileURLToPath(new URL("../app/components/GameCatalogue.tsx", import.meta.url)),
  "utf8"
);

assert(!homepageSeed.includes("publicProfileClient"), "Static homepage seed must not create a Supabase client.");
assert(!/\\.rpc\\s*\\(/.test(homepageSeed), "Static homepage seed must not query Supabase during prerender.");
assert(homepageSeed.includes('return { rows: [], total: 0, error: false }'), "Homepage prerender should return an empty, non-error seed.");
assert(catalogue.includes("const hasInitialCatalogue = Boolean(initialCatalogue"), "Catalogue must distinguish a populated seed from the empty prerender seed.");
assert(catalogue.includes("const useInitialCatalogue=Boolean(hasInitialCatalogue"), "An empty prerender seed must not suppress the browser catalogue request.");
assert(catalogue.includes('supabase.rpc("get_public_catalogue",argsFor(pageNumber))'), "The browser must still request real catalogue results.");
assert(catalogue.includes("const [loadError, setLoadError] = useState(false);"), "The deferred initial request must not flash a false error.");

console.log("PASS homepage static build does not query Supabase; browser loads the live catalogue.");
