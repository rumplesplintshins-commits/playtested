import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const config = readFileSync(
  fileURLToPath(new URL("../next.config.ts", import.meta.url)),
  "utf8",
);
const manifest = JSON.parse(readFileSync(
  fileURLToPath(new URL("../lib/catalogue-thumbnails.json", import.meta.url)),
  "utf8",
));

const cacheRule = config.match(
  /\{ source: "\/catalogue-thumbnails\/:path\*", headers: \[\{ key: "Cache-Control", value: "([^"]+)" \}\] \}/,
);
assert.ok(cacheRule, "Content-hashed catalogue thumbnails must have an explicit cache rule.");
assert.equal(
  cacheRule[1],
  "public, max-age=31536000, immutable",
  "Content-hashed thumbnails should be cached for one year without revalidation.",
);

const variants = Object.values(manifest).flat();
assert.ok(variants.length > 0, "The catalogue thumbnail manifest should contain generated variants.");
for (const variant of variants) {
  assert.match(
    variant.url,
    /^\/catalogue-thumbnails\/[0-9a-f]{64}-(320|640|960)\.webp$/,
    "Only content-hashed WebP variants may use the immutable cache rule.",
  );
}

console.log(`PASS: ${variants.length} content-hashed catalogue thumbnail variants use a one-year immutable browser cache.`);
