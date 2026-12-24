import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(
  fileURLToPath(new URL("../app/components/StartPlaytest.tsx", import.meta.url)),
  "utf8"
);

const metricsStart = source.indexOf('className="mt-3 flex flex-wrap items-stretch gap-2"');
assert.notEqual(metricsStart, -1, "Feedback metrics should use a compact wrapping row.");
const metricsEnd = source.indexOf('{includesPlaytestedTesters(playtest.audience)', metricsStart);
assert.notEqual(metricsEnd, -1, "Feedback metrics section should have a clear end.");
const metrics = source.slice(metricsStart, metricsEnd);

assert.equal((metrics.match(/min-w-\[112px\]/g) || []).length, 2, "Gameplay and Performance should be compact, consistently sized cards.");
assert(metrics.includes("w-full min-w-0 max-w-none flex-[1_1_100%] grid-cols-[auto_minmax(0,1fr)]"), "Technical issues should occupy a full-width row on mobile and protect the explanatory text.");
assert(metrics.includes("sm:min-w-[220px] sm:max-w-[280px] sm:flex-none"), "Technical issues should return to a compact card on wider screens.");
assert(metrics.includes("[overflow-wrap:normal]"), "The technical issue description must wrap at word boundaries, never one character per line.");
assert(metrics.includes("col-span-2 inline-flex min-h-8 w-fit"), "The bug-report action should sit on its own row instead of squeezing the explanatory text.");
assert(metrics.includes("View bug reports"), "The bug-report action must remain available.");

assert(source.includes("const allBuilds = [currentPlaytest, ...historicalBuilds]"), "Current build must always be first.");
assert(source.includes("const recentBuilds = allBuilds.slice(0, 3)"), "Only the current and two most recent builds should show initially.");
assert(source.includes("More builds ({hiddenBuildCount})"), "Older builds must remain accessible through More builds.");
assert(source.includes("visibleBuilds.map((playtest)"), "The selector must render the visible build list.");
assert(source.includes("selectedPlaytest.id"), "A selected older build must remain visible when the list is collapsed.");

console.log("PASS compact feedback cards and current-first build history selector.");
