import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
function loadTypeScript(path) {
  const source = readFileSync(path, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const loaded = { exports: {} };
  new Function("module", "exports", compiled)(loaded, loaded.exports);
  return loaded.exports;
}

const values = new Map();
globalThis.localStorage = {
  getItem: key => values.has(key) ? values.get(key) : null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: key => values.delete(key),
};
const acquisition = loadTypeScript(fileURLToPath(new URL("../lib/acquisition.ts", import.meta.url)));
const now = Date.now();
localStorage.setItem(acquisition.analyticsPreferenceKey, JSON.stringify({
  version: acquisition.analyticsNoticeVersion,
  pages: { allowed: true, at: now },
  steam: { allowed: true, at: now },
  pro: { allowed: true, at: now },
}));

// Existing permissions for other purposes must not authorise the new Google purpose.
assert.equal(acquisition.purposeAllowed("pages"), true);
assert.equal(acquisition.purposeAllowed("steam"), true);
assert.equal(acquisition.purposeAllowed("pro"), true);
assert.equal(acquisition.purposeAllowed("google"), false);
acquisition.saveAnalyticsChoice("google", true);
assert.equal(acquisition.purposeAllowed("google"), true);
acquisition.saveAnalyticsChoice("google", false);
assert.equal(acquisition.purposeAllowed("google"), false);

const component = readFileSync(
  fileURLToPath(new URL("../app/components/PrivacyAnalytics.tsx", import.meta.url)),
  "utf8"
);
const privacy = readFileSync(
  fileURLToPath(new URL("../lib/site-information.ts", import.meta.url)),
  "utf8"
);
assert(component.includes('const GA4_MEASUREMENT_ID = "G-B4C6F4W8XV"'));
assert(component.includes('purposeAllowed("google")'));
assert(component.includes('if (!googleEnabled || privacySignal || window.location.hostname !== "playtested.co.uk")'));
assert(component.includes('script.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`'));
assert(component.includes("send_page_view: false"));
assert(component.includes("allow_google_signals: false"));
assert(component.includes("allow_ad_personalization_signals: false"));
assert(component.includes('window.gtag("consent", "default"'));
assert(component.includes('analytics_storage: "denied"'));
assert(component.includes('window.gtag?.("event", "page_view"'));
assert(component.includes('for (const key of ["utm_source", "utm_medium", "utm_campaign"])'));
assert(component.includes('return "/submissions/detail"'));
assert(component.includes('return "/games/detail"'));
assert(component.includes("['google', 'Google Analytics']"));
assert(component.includes("Google Analytics: {googleEnabled ? \"Allowed\" : \"Off\"}"));
assert(!component.includes("user_id"));
assert(!component.includes("form_submit"));

assert(privacy.includes('["Optional Google Analytics 4"'));
assert(privacy.includes("does not enable Google Analytics"));
assert(privacy.includes("Google Analytics data is held separately"));
assert(privacy.includes("first-party _ga cookies"));

console.log("PASS GA4 consent regression: existing choices do not opt in to Google; only a separate affirmative choice loads the tag; page URLs are normalised; advertising signals remain denied; privacy disclosures are present.");
