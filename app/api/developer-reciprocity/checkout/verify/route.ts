import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient, stripeV1Get } from "@/lib/tester-tips/server";

const reply = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const SESSION_ID = /^cs_(?:live|test)_[A-Za-z0-9]+$/;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return reply(401, { error: "Please sign in to verify your payment." });

  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id") ?? "";
  const gameLinkId = url.searchParams.get("game_link_id") ?? "";
  if (!SESSION_ID.test(sessionId) || !UUID.test(gameLinkId)) {
    return reply(400, { error: "The payment return details are invalid." });
  }

  try {
    const session = await stripeV1Get(`checkout/sessions/${encodeURIComponent(sessionId)}`);
    const metadata = asRecord(session.metadata);
    const unlockId = typeof metadata.developer_reciprocity_unlock_id === "string"
      ? metadata.developer_reciprocity_unlock_id : "";
    const metadataUserId = typeof metadata.developer_user_id === "string"
      ? metadata.developer_user_id : "";
    const metadataGameLinkId = typeof metadata.game_link_id === "string"
      ? metadata.game_link_id : "";
    const paymentIntent = typeof session.payment_intent === "string"
      ? session.payment_intent
      : typeof asRecord(session.payment_intent).id === "string"
        ? asRecord(session.payment_intent).id as string : "";

    if (
      session.id !== sessionId ||
      session.status !== "complete" ||
      session.payment_status !== "paid" ||
      session.amount_total !== 699 ||
      String(session.currency ?? "").toLowerCase() !== "gbp" ||
      metadataUserId !== user.id ||
      metadataGameLinkId !== gameLinkId ||
      !unlockId ||
      session.client_reference_id !== unlockId
    ) {
      return reply(409, { error: "Stripe has not confirmed a completed £6.99 payment for this account and game yet." });
    }

    const admin = createAdminClient();
    const { data: link, error: linkError } = await admin
      .from("game_developer_links")
      .select("id")
      .eq("id", gameLinkId)
      .eq("developer_id", user.id)
      .maybeSingle();
    if (linkError) return reply(500, { error: "The selected game could not be verified." });
    if (!link) return reply(403, { error: "This payment return does not match a game in your developer account." });

    const { data: completed, error: completeError } = await admin.rpc(
      "complete_developer_reciprocity_unlock_payment",
      {
        p_unlock_id: unlockId,
        p_session_id: sessionId,
        p_payment_intent_id: paymentIntent || "",
      },
    );
    if (completeError || completed !== true) {
      return reply(409, { error: "Payment was received, but the campaign unlock could not yet be confirmed. Refresh this page shortly." });
    }

    return reply(200, { paid: true, amount_pence: 699, currency: "gbp", game_link_id: gameLinkId });
  } catch {
    return reply(502, { error: "Stripe could not confirm the payment return. Your payment has not been marked as a campaign unlock yet." });
  }
}
