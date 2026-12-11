import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";
const nodeRequire = createRequire(import.meta.url);

const confirmation = fs.readFileSync("supabase/templates/confirmation.html", "utf8");
const recovery = fs.readFileSync("supabase/templates/recovery.html", "utf8");
const confirmRoute = fs.readFileSync("app/auth/confirm/route.ts", "utf8");
const recoveryHandler = fs.readFileSync("app/auth/recovery/RecoveryLinkHandler.tsx", "utf8");
const passwordSettings = fs.readFileSync("app/components/PasswordSettings.tsx", "utf8");

assert.match(confirmation, /https:\/\/playtested\.co\.uk\/auth\/confirm\?token_hash=\{\{ \.TokenHash \}\}&type=signup/);
assert.match(confirmation, /urlquery \.RedirectTo/);
assert.doesNotMatch(confirmation, /\.ConfirmationURL|supabase\.co/);
assert.doesNotMatch(confirmation, /copy and paste this link/i);

assert.match(recovery, /https:\/\/playtested\.co\.uk\/auth\/recovery\?token_hash=\{\{ \.TokenHash \}\}/);
assert.doesNotMatch(recovery, /\.ConfirmationURL|supabase\.co/);
assert.doesNotMatch(recovery, /copy and paste this link/i);

assert.match(confirmRoute, /rawType === "signup" \|\| rawType === "email"/);
assert.match(confirmRoute, /verifyOtp\(\{[\s\S]*token_hash: tokenHash,[\s\S]*type,/);
assert.match(confirmRoute, /record_streamer_signup/);
assert.match(recoveryHandler, /type: "recovery"/);
assert.match(recoveryHandler, /window\.history\.replaceState\(null, "", "\/auth\/recovery"\)/);
assert.match(recoveryHandler, /<PasswordSettings mode="reset" initialRecoverySession=\{session\} \/>/);
assert.match(passwordSettings, /initialRecoverySession\?:Session\|null/);
assert.match(passwordSettings, /recovery\.current=initialRecoverySession/);
assert.match(passwordSettings, /event==="PASSWORD_RECOVERY"&&session/);

const navigation = (() => {
  const exports = {};
  const source = fs.readFileSync("lib/auth-navigation.ts", "utf8");
  new Function("exports", "require", ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, nodeRequire);
  return exports;
})();
const require = (name) => {
  if (name === "@supabase/supabase-js") return {};
  if (name === "next/server") return { NextResponse: { redirect: (url) => Response.redirect(url, 302) } };
  if (name.endsWith("/supabase-server")) return { createClient: async () => client };
  if (name.endsWith("/auth-navigation")) return navigation;
  throw new Error("Unexpected test dependency: " + name);
};
let lastVerify = null;
let shouldFail = false;
let referralCalls = 0;
const client = {
  auth: {
    verifyOtp: async (args) => {
      lastVerify = args;
      return shouldFail
        ? { data: { user: null }, error: new Error("invalid fixture") }
        : { data: { user: { id: "fixture", user_metadata: { streamer_referral_slug: "community-test" } } }, error: null };
    },
  },
  rpc: async (name, args) => {
    assert.equal(name, "record_streamer_signup");
    assert.equal(args.p_slug, "community-test");
    referralCalls++;
    return { error: null };
  },
};
const routeExports = {};
const routeSource = fs.readFileSync("app/auth/confirm/route.ts", "utf8");
new Function("exports", "require", ts.transpileModule(routeSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(routeExports, require);

const origin = "https://playtested.co.uk";
const callback = new URL("/auth/callback?next=%2Fmy-submissions", origin);
const signupUrl = new URL("/auth/confirm", origin);
signupUrl.searchParams.set("token_hash", "fixture-token-hash");
signupUrl.searchParams.set("type", "signup");
signupUrl.searchParams.set("redirect_to", callback.toString());
const response = await routeExports.GET(new Request(signupUrl));
assert.equal(lastVerify.type, "signup");
assert.equal(lastVerify.token_hash, "fixture-token-hash");
assert.equal(new URL(response.headers.get("location")).href, origin + "/my-submissions");
assert.equal(referralCalls, 1);

const missing = await routeExports.GET(new Request(origin + "/auth/confirm?type=signup"));
assert.equal(new URL(missing.headers.get("location")).pathname, "/login");
assert.equal(referralCalls, 1, "Missing tokens must not create referral attribution");

const invalidUrl = new URL("/auth/confirm", origin);
invalidUrl.searchParams.set("token_hash", "fixture-token-hash");
invalidUrl.searchParams.set("type", "signup");
invalidUrl.searchParams.set("redirect_to", "https://evil.example/auth/callback?next=%2Fadmin");
const invalid = await routeExports.GET(new Request(invalidUrl));
assert.equal(lastVerify.type, "signup");
assert.equal(new URL(invalid.headers.get("location")).origin, origin);
assert.equal(new URL(invalid.headers.get("location")).pathname, "/");

shouldFail = true;
const failed = await routeExports.GET(new Request(signupUrl));
assert.equal(new URL(failed.headers.get("location")).pathname, "/login");
assert.equal(new URL(failed.headers.get("location")).searchParams.get("error"), "auth_callback_failed");

console.log("PASS first-party signup/recovery templates, token-hash routes, safe redirect, referral attribution and no Supabase URLs in either email. Auth calls mocked; no real email sent.");
