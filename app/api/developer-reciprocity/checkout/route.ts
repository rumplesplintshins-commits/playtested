import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient, stripePostForm } from "@/lib/tester-tips/server";
import { hasTrustedOrigin } from "@/lib/request-origin";

const reply = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) return reply(403, { error: "Request origin could not be verified." });
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return reply(401, { error: "Please sign in first." });

  try {
    const testStripeSecret = process.env.STRIPE_RECIPROCITY_TEST_SECRET_KEY;
    if (!testStripeSecret || !testStripeSecret.startsWith("sk_test_")) {
      return reply(503, { error: "Campaign unlock test payments are not configured yet. No payment has been started." });
    }
    const admin = createAdminClient();
    const { data: unlockId, error: createError } = await admin.rpc(
      "create_developer_reciprocity_unlock_payment", { p_user_id: user.id },
    );
    if (createError || typeof unlockId !== "string") {
      const message = createError?.message ?? "Could not prepare the campaign unlock.";
      const safeMessage = message.includes("available campaign unlock")
        ? "You already have an available campaign unlock."
        : message.includes("first campaign")
          ? "Your first campaign after activation is free."
          : message.includes("not enabled")
            ? "This payment option is not enabled for your account."
            : "A campaign unlock could not be started. Please refresh and try again.";
      return reply(409, { error: safeMessage });
    }

    const origin = request.headers.get("origin");
    if (!origin) return reply(400, { error: "Checkout origin is missing." });
    const successUrl = new URL("/my-submissions?reciprocity_unlock=success&session_id={CHECKOUT_SESSION_ID}", origin);
    const cancelUrl = new URL("/my-submissions?reciprocity_unlock=cancelled", origin);
    const session = await stripePostForm("checkout/sessions", {
      mode: "payment",
      "payment_method_types[0]": "card",
      "line_items[0][price_data][currency]": "gbp",
      "line_items[0][price_data][unit_amount]": "699",
      "line_items[0][price_data][product_data][name]": "Playtested campaign unlock",
      "line_items[0][price_data][product_data][description]": "One-time unlock for one additional Playtested campaign.",
      "line_items[0][quantity]": "1",
      "metadata[developer_reciprocity_unlock_id]": unlockId,
      "metadata[developer_user_id]": user.id,
      "payment_intent_data[metadata][developer_reciprocity_unlock_id]": unlockId,
      "payment_intent_data[metadata][developer_user_id]": user.id,
      client_reference_id: unlockId,
      expires_at: String(Math.floor(Date.now() / 1000) + 30 * 60),
      success_url: successUrl.toString(),
      cancel_url: cancelUrl.toString(),
    }, `playtested-reciprocity-unlock-${unlockId}`, undefined, testStripeSecret);

    if (typeof session.id !== "string" || typeof session.url !== "string") {
      throw new Error("Stripe did not return a valid Checkout Session.");
    }
    const { data: saved, error: saveError } = await admin.rpc("set_developer_reciprocity_unlock_session", {
      p_unlock_id: unlockId, p_user_id: user.id, p_session_id: session.id,
    });
    if (saveError || saved !== true) throw saveError ?? new Error("Checkout Session could not be linked to the unlock.");
    return reply(200, { url: session.url });
  } catch {
    return reply(500, { error: "Stripe Checkout could not be started. No campaign unlock has been issued." });
  }
}
