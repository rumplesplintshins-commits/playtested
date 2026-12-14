import { STRIPE_API_VERSION } from "@/lib/tester-tips/server";
type JsonRecord = Record<string, unknown>;
export function stripeSandboxSecret() {
  const secret = process.env.STRIPE_SANDBOX_SECRET_KEY;
  if (!secret || !secret.startsWith("sk_test_")) throw new Error("A Stripe test-mode secret key is required. Sandbox requests never fall back to the live key.");
  return secret;
}
export async function stripeSandboxV2Post(path: string, body: JsonRecord, idempotencyKey: string) {
  const response = await fetch(`https://api.stripe.com/v2/${path}`, {
    method: "POST", headers: { Authorization: `Bearer ${stripeSandboxSecret()}`, "Content-Type": "application/json", "Stripe-Version": STRIPE_API_VERSION, "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body), cache: "no-store",
  });
  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) { const message = payload && typeof payload === "object" && "error" in payload ? (payload as {error?:{message?:string}}).error?.message : null; throw new Error(message || "Stripe sandbox request failed."); }
  return payload as JsonRecord;
}
export async function stripeSandboxV2Get(path: string) {
  const response = await fetch(`https://api.stripe.com/v2/${path}`, { headers: { Authorization: `Bearer ${stripeSandboxSecret()}`, "Stripe-Version": STRIPE_API_VERSION }, cache: "no-store" });
  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Stripe sandbox account could not be retrieved.");
  return payload as JsonRecord;
}

export async function stripeSandboxV1Get(path: string, connectedAccountId?: string) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    headers: {
      Authorization: `Bearer ${stripeSandboxSecret()}`,
      "Stripe-Version": STRIPE_API_VERSION,
      ...(connectedAccountId ? { "Stripe-Account": connectedAccountId } : {}),
    },
    cache: "no-store",
  });
  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload
      ? (payload as {error?:{message?:string}}).error?.message : null;
    throw new Error(message || "Stripe sandbox fee details could not be retrieved.");
  }
  return payload as JsonRecord;
}

export async function stripeSandboxV1Post(path: string, values: Record<string,string>, idempotencyKey: string, connectedAccountId?: string) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${stripeSandboxSecret()}`, "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": STRIPE_API_VERSION, "Idempotency-Key": idempotencyKey,
      ...(connectedAccountId ? { "Stripe-Account": connectedAccountId } : {}) },
    body: new URLSearchParams(values).toString(), cache: "no-store",
  });
  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload ? (payload as {error?:{message?:string}}).error?.message : null;
    throw new Error(message || "Stripe sandbox checkout could not be created.");
  }
  return payload as JsonRecord;
}
