import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(
  fileURLToPath(new URL("../app/components/StartPlaytest.tsx", import.meta.url)),
  "utf8"
);
const start = source.indexOf("grid grid-cols-1 items-start gap-3 sm:grid-cols-[max-content_max-content_minmax(0,1fr)]");
assert.notEqual(start, -1, "Build feedback metrics should use compact content-sized columns.");

const end = source.indexOf("{includesPlaytestedTesters(playtest.audience)", start);
assert.notEqual(end, -1, "Build feedback metrics section should have a clear end.");
const metrics = source.slice(start, end);

assert(metrics.includes("items-start"), "Metric cards should not stretch to the height of the bug-report card.");
assert.equal((metrics.match(/sm:w-fit/g) || []).length, 2, "Gameplay and Performance should be content-sized on wider screens.");
assert(metrics.includes("Bugs &amp; Technical Issues"), "The wider technical-issues card must remain present.");
assert(metrics.includes("View bug reports"), "The bug-report action must remain available.");

console.log("PASS compact build feedback layout: gameplay/performance cards use compact widths, avoid row-height stretching, and preserve the full technical-issues card.");
