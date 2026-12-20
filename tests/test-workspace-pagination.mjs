import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const exports = {};
const source = fs.readFileSync("lib/workspace-pagination.ts", "utf8");
new Function("exports", ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText)(exports);

const fixtures = Array.from({ length: 27 }, (_, index) => ({
  id: `submission-${String(index).padStart(2,"0")}`,
  submittedAt: new Date(Date.UTC(2026, 11, 20, 0, index)).toISOString()
})).reverse();
const newest = exports.sortWorkspaceSubmissions(fixtures);
assert.equal(newest[0].id, "submission-26");
assert.equal(newest.at(-1).id, "submission-00");
const first = exports.paginateItems(newest, 1, 10);
const second = exports.paginateItems(newest, 2, 10);
const last = exports.paginateItems(newest, 3, 10);
assert.equal(first.items.length, 10);
assert.equal(first.items[0].id, "submission-26");
assert.equal(first.items.at(-1).id, "submission-17");
assert.equal(first.startIndex, 0);
assert.equal(first.endIndex, 10);
assert.equal(second.items.length, 10);
assert.equal(second.items[0].id, "submission-16");
assert.equal(second.startIndex, 10);
assert.equal(second.endIndex, 20);
assert.equal(last.items.length, 7);
assert.equal(last.startIndex, 20);
assert.equal(last.endIndex, 27);
assert.equal(exports.paginateItems(newest, 99, 10).currentPage, 3, "Out-of-range pages clamp to the final page");
assert.equal(exports.paginateItems(newest, 0, 10).currentPage, 1, "Page numbers clamp to the first page");
assert.deepEqual(exports.paginateItems([], 4, 10), {items:[],currentPage:1,pageCount:1,startIndex:0,endIndex:0});
assert.throws(() => exports.paginateItems(newest, 1, 0), /positive integer/);
const workspace = fs.readFileSync("app/components/DeveloperWorkspace.tsx", "utf8");
assert.match(workspace, /selection.tab==="submissions"?sortWorkspaceSubmissions(filteredItems)/);
assert.match(workspace, /selection.tab==="submissions"?submissionPagination.items:orderedItems/);
assert.match(workspace, /aria-label="Game submission pages"/);
assert.match(workspace, /aria-label="Previous submissions page"/);
assert.match(workspace, /aria-label="Next submissions page"/);
assert.match(workspace, /submissionPagination.startIndex+1/);
const myGames = fs.readFileSync("app/my-submissions/page.tsx", "utf8");
assert.match(myGames, /submittedAt:game.submitted_at/);
console.log("PASS developer submission newest-first ordering, 10-item pagination, final partial page, clamped deep links, and themed navigation controls.");
