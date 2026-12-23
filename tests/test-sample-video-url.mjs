import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const source = fs.readFileSync("lib/sample-video-url.ts", "utf8");
const exports = {};
new Function("exports", ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText)(exports);

const valid = [
  "https://www.youtube.com/watch?v=abc123",
  "https://youtu.be/abc123",
  "https://m.youtube.com/watch?v=abc123",
  "https://drive.google.com/file/d/1MY2SCQ3riYvVKEQXowa4es0z/view?usp=drive_link",
  "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing",
  "https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345"
];
for (const value of valid) assert.equal(exports.isAllowedSampleVideo(value), true, value);

const invalid = [
  "http://www.youtube.com/watch?v=abc123",
  "http://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view",
  "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345",
  "https://drive.google.com/file/d/not-a-valid-id/view",
  "https://drive.google.com.evil.example/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view",
  "https://evil.example/https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view",
  "javascript:alert(1)",
  "not a URL"
];
for (const value of invalid) assert.equal(exports.isAllowedSampleVideo(value), false, value);
assert.equal(exports.isAllowedSampleVideo(""), true, "A sample video remains optional");

const component = fs.readFileSync("app/components/TesterRateSettings.tsx", "utf8");
assert.match(component, /isAllowedSampleVideo\(sampleVideoUrl\)/);
assert.match(component, /YouTube or Google Drive video link/);
assert.match(component, /anyone with the link can view it/i);
assert.match(component, /aria-label="Developer rating status"/, "Account tester profile includes a separate developer rating status tile");
assert.match(component, /<p className="text-2xl text-amber-300">—<\\/p>[\\s\\S]*?<p className="text-xs text-zinc-500">Not yet rated<\\/p>/, "Unrated developer score is explicit in Account tester profile");


const bookPage = fs.readFileSync("app/book-a-tester/page.tsx", "utf8");
assert.match(bookPage, /Dev rating/);
assert.match(bookPage, /Not yet rated/, "Book a Tester profile shows the unrated state when no developer ratings exist");

console.log("PASS sample-video validation accepts HTTPS YouTube and Google Drive video share links, rejects unsafe/non-video URLs, and preserves the Book a Tester Not yet rated state.");

const profileMigration = fs.readFileSync("supabase/migrations/20261223180312_allow_google_drive_tester_sample_videos.sql", "utf8");
assert.ok(profileMigration.includes("drive[.]google[.]com/file/d/"), "The database constraint accepts Google Drive video share links");
assert.match(component, /<p className="text-xl leading-6 text-amber-300">—<\\/p>[\\s\\S]*?<p className="text-\\[11px\\] text-zinc-500">Not yet rated<\\/p>/, "The Account editor shows the compact not-yet-rated developer score");
assert.match(component, /min-w-\\[150px\\]/, "The developer-rating status tile has a compact fixed width");
assert.doesNotMatch(component, /Based on developer feedback/, "The redundant explanatory copy is removed from the tile");
