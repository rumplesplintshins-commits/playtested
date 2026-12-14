import { createClient } from "@supabase/supabase-js";

export const SANDBOX_ALLOWED_ORIGINS = [
  "https://playtested.co.uk",
  "https://playtested-preview.onrender.com",
] as const;

export function isSandboxAllowedOrigin(origin: string | null): boolean {
  return origin !== null && (SANDBOX_ALLOWED_ORIGINS as readonly string[]).includes(origin);
}

export function sandboxCorsHeaders(origin: string | null): Record<string, string> {
  if (!isSandboxAllowedOrigin(origin)) return { "Vary": "Origin", "Cache-Control": "private, no-store" };
  return {
    "Access-Control-Allow-Origin": SANDBOX_ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
    "Cache-Control": "private, no-store",
  };
}

export function sandboxOptions(request: Request) {
  const origin = request.headers.get("origin");
  if (!isSandboxAllowedOrigin(origin)) {
    return new Response(null, { status: 403, headers: sandboxCorsHeaders(origin) });
  }
  return new Response(null, { status: 204, headers: sandboxCorsHeaders(origin) });
}

export async function authenticateSandboxRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!isSandboxAllowedOrigin(origin)) return { user: null, error: "Request origin could not be verified." };
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return { user: null, error: "Please sign in first." };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { user: null, error: "Authentication service is not configured." };
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return { user: null, error: "Your sign-in session is invalid or has expired." };
  return { user: data.user, error: null };
}
