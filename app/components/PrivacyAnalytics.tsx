"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { acquisitionContext, campaignLabel, purposeAllowed, steamReferralsAllowed, analyticsAllowed, saveAnalyticsChoice, AnalyticsPurpose, analyticsSessionKey } from "@/lib/acquisition";

const GA4_MEASUREMENT_ID = "G-B4C6F4W8XV";
type GtagFunction = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: GtagFunction;
  }
}

const googleAnalyticsPages = new Set([
  "/", "/playtesting", "/find-playtesters", "/become-a-playtester",
  "/guides/playtest-feedback", "/community", "/featured-streamers",
  "/contact", "/login", "/submit", "/tester", "/privacy", "/terms",
]);

function googleAnalyticsPage(pathname: string): string | null {
  if (googleAnalyticsPages.has(pathname)) return pathname;
  if (/^\/submissions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pathname)) return "/submissions/detail";
  if (/^\/games\/steam-\d+$/.test(pathname)) return "/games/detail";
  return null;
}

// Keep page URLs useful for reporting without transmitting query strings,
// private route identifiers or arbitrary referral text.
function googleAnalyticsPageLocation(page: string): string {
  const url = new URL(page, window.location.origin);
  const current = new URL(window.location.href);
  for (const key of ["utm_source", "utm_medium", "utm_campaign"]) {
    const value = campaignLabel(current.searchParams.get(key));
    if (value) url.searchParams.set(key, value);
  }
  return url.href;
}

function googleAnalyticsReferrer(): string {
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin === window.location.origin) {
      return `${referrer.origin}${googleAnalyticsPage(referrer.pathname) ?? "/"}`;
    }
    return `${referrer.origin}/`;
  } catch {
    return "";
  }
}

function clearGoogleAnalyticsCookies() {
  const names = document.cookie
    .split(";")
    .map(cookie => cookie.split("=")[0]?.trim() || "")
    .filter(name => /^_ga(?:_|$)/.test(name));
  for (const name of names) {
    document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
    document.cookie = `${name}=; Max-Age=0; path=/; domain=playtested.co.uk; SameSite=Lax`;
  }
}

function queueGoogleAnalytics(): boolean {
  if (window.gtag) return false;
  const dataLayer = window.dataLayer || [];
  window.dataLayer = dataLayer;
  window.gtag = (...args: unknown[]) => { dataLayer.push(args); };
  window.gtag("consent", "default", {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  window.gtag("js", new Date());
  window.gtag("config", GA4_MEASUREMENT_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  return true;
}

function loadGoogleAnalyticsScript() {
  if (document.getElementById("playtested-google-analytics")) return;
  const script = document.createElement("script");
  script.id = "playtested-google-analytics";
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;
  document.head.appendChild(script);
}


function subscribePreference(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("analytics-preference", notify);
  return () => { window.removeEventListener("storage", notify); window.removeEventListener("analytics-preference", notify); };
}
export default function PrivacyAnalytics() {
  const path = usePathname();
  const enabled = useSyncExternalStore(subscribePreference, analyticsAllowed, () => false);
  const referralsEnabled=useSyncExternalStore(subscribePreference,steamReferralsAllowed,()=>false);
  const proEnabled = useSyncExternalStore(subscribePreference, () => purposeAllowed("pro"), () => false);
  const googleEnabled = useSyncExternalStore(subscribePreference, () => purposeAllowed("google"), () => false);
  const lastGoogleRoute = useRef<string | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!analyticsAllowed() || navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
    // No private account/admin/token paths, URL parameters, user IDs or IP addresses.
    const page = path === "/" ? "/" : /^\/games\/[^/]+$/.test(path) ? "/games/detail" : /^\/submissions\/[^/]+$/.test(path) ? "/submissions/detail" : ["/tester", "/submit", "/login", "/privacy", "/terms", "/contact"].includes(path) ? path : null;
    if (!page) return;
    try {
      let session = JSON.parse(sessionStorage.getItem(analyticsSessionKey) || "null");
      if (!session || Date.now() - session.last > 30 * 60000) session = { id: crypto.randomUUID(), context: acquisitionContext(location.href, document.referrer), last: Date.now() };
      // React development effects and rerenders must not create duplicate page views.
      if (session.path === path && Date.now() - session.last < 1500) return;
      session.last = Date.now(); session.path = path;
      sessionStorage.setItem(analyticsSessionKey, JSON.stringify(session));
      void fetch("/api/analytics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ consent: true, event_id: crypto.randomUUID(), visitor_id: session.id, page, ...session.context }), keepalive: true }).catch(() => {});
    } catch { /* Storage restrictions never prevent use of the service. */ }
  }, [path, enabled]);
  useEffect(() => {
    const privacySignal = navigator.doNotTrack === "1" || Boolean((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl);
    if (!googleEnabled || privacySignal || window.location.hostname !== "playtested.co.uk") {
      lastGoogleRoute.current = null;
      if (window.gtag) {
        window.gtag("consent", "update", {
          analytics_storage: "denied",
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied",
        });
      }
      clearGoogleAnalyticsCookies();
      return;
    }

    const page = googleAnalyticsPage(path);
    if (!page) {
      lastGoogleRoute.current = null;
      return;
    }
    // React development effects and rerenders must not double-count the same route.
    if (lastGoogleRoute.current === path) return;
    lastGoogleRoute.current = path;

    const createdQueue = queueGoogleAnalytics();
    window.gtag?.("consent", "update", {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    window.gtag?.("event", "page_view", {
      page_location: googleAnalyticsPageLocation(page),
      page_title: document.title,
      page_referrer: googleAnalyticsReferrer(),
    });
    if (createdQueue) loadGoogleAnalyticsScript();
  }, [path, googleEnabled]);

  function choose(purpose: AnalyticsPurpose, allowed: boolean) {
    try {
      saveAnalyticsChoice(purpose, allowed);
      window.dispatchEvent(new Event("analytics-preference")); setNotice(`${purpose === "pages" ? "Page analytics" : purpose === "pro" ? "Pro interest measurement" : purpose === "google" ? "Google Analytics" : "Steam referral measurement"} ${allowed ? "enabled" : "disabled"}.`);
    } catch {
      window.dispatchEvent(new Event("analytics-preference"));
      setNotice(allowed ? "Your browser could not save permission; no new permission was granted." : "Withdrawal applies in this tab, but could not be saved. Check your choice after reopening the site.");
    }
  }
  return <details className="mx-auto mb-6 max-w-3xl px-5 text-sm text-zinc-400"><summary className="cursor-pointer py-3">Privacy &amp; optional analytics</summary>
    <p className="mt-3">Optional first-party analytics are off until you allow them. With permission, we count page views and approximate visits using a random identifier in this tab for up to 30 minutes of inactivity, plus campaign labels and a broad referral category. No fingerprinting, advertising pixels or analytics cookies. We remember your choice for 180 days in browser storage. You can withdraw here at any time. Privacy signals may suppress collection even when enabled.</p>
    <p className="mt-2">Google Analytics is a separate optional service and stays off until you explicitly allow it below. If allowed, Google receives page-view statistics from public page categories, a normalised page URL and limited browser/device and referral information. Query strings are omitted except validated UTM source, medium and campaign labels. Account IDs, report IDs, form contents and search terms are not sent. Google advertising signals and ad personalisation are disabled. Google may use first-party measurement cookies. You can reject or withdraw this choice independently; see the <a href="/privacy" className="underline">Privacy Notice</a> for details.</p>
    <p className="mt-2">Google Analytics: {googleEnabled ? "Allowed" : "Off"}.</p>
    <p className="mt-2">Separately, Steam referral measurement counts intentional View Steam Page clicks from Testing Activity for aggregate game reporting, without account, report or session identifiers. Events are kept for 90 days. Steam opens normally if you decline. Earlier permissions are not carried into these new choices.</p>
    <p className="mt-2">Steam referral measurement: {referralsEnabled?'Allowed':'Off'}.</p>
    <p className="mt-2">Separately, optional Pro interest measurement records Ask about Pro clicks with your account ID and time for up to 90 days to count unique developers. Only admins see aggregate counts. It does not record email enquiries or payments. Existing permissions do not enable it. Contact opens normally if you decline.</p>
    <p className="mt-2">Pro interest measurement: {proEnabled ? "Allowed" : "Off"}.</p>
    <p className="mt-2">Current choice: {enabled ? "Allowed" : "Off"}. See the <a href="/privacy" className="underline">Privacy Notice</a>.</p>
    {([['pages', 'page analytics'], ['google', 'Google Analytics'], ['steam', 'Steam referrals'], ['pro', 'Pro interest measurement']] as const).map(([purpose, label]) => <fieldset key={purpose} className="mt-3 rounded border border-zinc-700 p-3"><legend className="px-1 capitalize">{label}</legend><div className="flex flex-wrap gap-3"><button onClick={() => choose(purpose, true)} className="rounded border border-zinc-600 px-4 py-2">Allow {label}</button><button onClick={() => choose(purpose, false)} className="rounded border border-zinc-600 px-4 py-2">Reject {label}</button></div></fieldset>)}
    {notice && <p role="status" className="mt-3">{notice}</p>}
  </details>;
}
