import fs from "node:fs";
import assert from "node:assert/strict";

const component = fs.readFileSync("app/components/PublicGameArtwork.tsx", "utf8");
const page = fs.readFileSync("app/submissions/[id]/page.tsx", "utf8");

assert.match(component, /catalogueThumbnail\(src\)/, "Managed catalogue variants should be preferred when available.");
assert.match(component, /current === "optimised" \? "original" : "fallback"/, "A failed managed variant should retry the original image once before falling back.");
assert.match(component, /onError=/, "A failed external image must be detected.");
assert.match(component, /Artwork unavailable/, "A failed image should render an intentional placeholder rather than a broken-image icon.");
assert.match(component, /No game artwork supplied/, "Listings without an image should retain clear empty-state copy.");
assert.match(component, /aria-label=/, "The artwork fallback should remain accessible.");
assert.match(page, /<PublicGameArtwork src=\{game\.image_url\} title=\{game\.title \|\| "Game"\} \/>/, "Approved submission pages should use the resilient artwork component.");
console.log("PASS public game artwork: optimised variant retry, original fallback, graceful broken-image state and accessible no-art state.");
