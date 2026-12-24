import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";

const confirmation = fs.readFileSync("supabase/templates/confirmation.html", "utf8");
const recovery = fs.readFileSync("supabase/templates/recovery.html", "utf8");
const confirmHandler = fs.readFileSync("app/auth/confirm-link/ConfirmLinkHandler.tsx", "utf8");
const confirmPage = fs.readFileSync("app/auth/confirm-link/page.tsx", "utf8");
const recoveryHandler = fs.readFileSync("app/auth/recovery/RecoveryLinkHandler.tsx", "utf8");
const recoveryPage = fs.readFileSync("app/auth/recovery/page.tsx", "utf8");
const passwordSettings = fs.readFileSync("app/components/PasswordSettings.tsx", "utf8");

assert.match(confirmation, /https:\/\/playtested\.co\.uk\/auth\/confirm-link\?token_hash=\{\{ \.TokenHash \}\}&type=signup/);
assert.match(confirmation, /urlquery \.RedirectTo/);
assert.doesNotMatch(confirmation, /\.ConfirmationURL|supabase\.co|copy and paste this link/i);

assert.match(recovery, /https:\/\/playtested\.co\.uk\/auth\/recovery\?token_hash=\{\{ \.TokenHash \}\}/);
assert.doesNotMatch(recovery, /\.ConfirmationURL|supabase\.co|copy and paste this link/i);

const confirmEffect = confirmHandler.slice(confirmHandler.indexOf("useEffect(() => {"), confirmHandler.indexOf("async function confirmEmail()"));
assert.doesNotMatch(confirmEffect, /verifyOtp/, "Email prefetch must not consume signup token");
assert.match(confirmHandler, /verifyOtp\(\{[\s\S]*token_hash: tokenHash,[\s\S]*type: "signup"/);
assert.match(confirmHandler, /onClick=\{\(\) => void confirmEmail\(\)\}/);
assert.match(confirmHandler, /submitting\.current/);
assert.match(confirmHandler, /record_streamer_signup/);
assert.match(confirmHandler, /getSafeConfirmationDestination/);
assert.match(confirmPage, /searchParams: Promise</);
assert.match(confirmPage, /await connection\(\)/);
assert.match(confirmPage, /tokenHash=\{params\.token_hash \|\| ""\}/);
assert.match(confirmHandler, /history\.replaceState\(null, "", "\/auth\/confirm-link"\)/);
assert.match(confirmPage, /referrer: "no-referrer"/);

const recoveryEffect = recoveryHandler.slice(recoveryHandler.indexOf("useEffect(() => {"), recoveryHandler.indexOf("async function continueToReset()"));
assert.doesNotMatch(recoveryEffect, /verifyOtp/, "Email prefetch must not consume recovery token");
assert.match(recoveryHandler, /verifyOtp\(\{[\s\S]*token_hash: tokenHash,[\s\S]*type: "recovery"/);
assert.match(recoveryHandler, /onClick=\{\(\) => void continueToReset\(\)\}/);
assert.match(recoveryHandler, /<PasswordSettings mode="reset" initialRecoverySession=\{session\} \/>/);
assert.match(recoveryHandler, /history\.replaceState\(null, "", "\/auth\/recovery"\)/);
assert.match(recoveryPage, /referrer: "no-referrer"/);
assert.match(recoveryPage, /searchParams: Promise</);
assert.match(recoveryPage, /await connection\(\)/);
assert.match(recoveryPage, /tokenHash=\{params\.token_hash \|\| ""\}/);
assert.match(passwordSettings, /initialRecoverySession\?:Session\|null/);
assert.match(passwordSettings, /useRef<Session\|null>\(initialRecoverySession\)/);
assert.match(passwordSettings, /useState\(initialRecoverySession\?\.user\.email\|\|""\)/);
assert.match(passwordSettings, /event==="PASSWORD_RECOVERY"&&session/);

const nodeRequire = createRequire(import.meta.url);
const navigation = {};
new Function("exports", "require", ts.transpileModule(
  fs.readFileSync("lib/auth-navigation.ts", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText)(navigation, nodeRequire);

const origin = "https://playtested.co.uk";
assert.equal(
  navigation.getSafeConfirmationDestination(origin + "/auth/callback?next=%2Fmy-submissions", origin),
  "/my-submissions",
);
assert.equal(
  navigation.getSafeConfirmationDestination("https://evil.example/auth/callback?next=%2Fadmin", origin),
  "/",
);
assert.equal(
  navigation.getSafeConfirmationDestination(origin + "/admin?next=%2Fadmin", origin),
  "/",
);
assert.equal(
  navigation.getSafeConfirmationDestination(origin + "/auth/callback?next=%2F%2Fevil.example", origin),
  "/",
);
assert.equal(navigation.getSafeConfirmationDestination(null, origin), "/");

console.log("PASS first-party confirmation and recovery templates; click-only token verification; no Supabase URLs or fallback links; recovery session handoff; safe redirects; referral retention. No live Auth calls or emails.");
