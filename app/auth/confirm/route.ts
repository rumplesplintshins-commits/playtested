import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createClient } from "../../../lib/supabase-server";
import { confirmationFailurePath, getSafeNextPath } from "../../../lib/auth-navigation";

function getSafeDestination(value: string | null, origin: string): string {
  if (!value) return "/";
  if (value.startsWith("/") && !value.startsWith("//")) return getSafeNextPath(value);

  try {
    const redirectUrl = new URL(value);
    if (redirectUrl.origin !== origin || redirectUrl.pathname !== "/auth/callback") return "/";
    return getSafeNextPath(redirectUrl.searchParams.get("next"));
  } catch {
    return "/";
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type");
  const type: EmailOtpType | null = rawType === "signup" || rawType === "email" ? rawType : null;
  const next = getSafeDestination(url.searchParams.get("redirect_to") || url.searchParams.get("next"), url.origin);

  if (!tokenHash || !type) {
    return NextResponse.redirect(new URL(confirmationFailurePath(next), url.origin));
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });

    if (error || !data.user) {
      return NextResponse.redirect(new URL(confirmationFailurePath(next), url.origin));
    }

    // Signup referrals are stored in user metadata before the confirmation email
    // is sent, so attribution survives the first-party confirmation URL.
    const referralSlug = data.user.user_metadata?.streamer_referral_slug;
    if (typeof referralSlug === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(referralSlug)) {
      await supabase.rpc("record_streamer_signup", { p_slug: referralSlug.toLowerCase() });
    }

    return NextResponse.redirect(new URL(next, url.origin));
  } catch {
    return NextResponse.redirect(new URL(confirmationFailurePath(next), url.origin));
  }
}
