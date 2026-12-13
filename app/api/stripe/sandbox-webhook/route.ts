import { NextResponse } from "next/server";
import { createAdminClient, verifyStripeWebhook } from "@/lib/tester-tips/server";
export const dynamic = "force-dynamic";
type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue => typeof value === "object" && value !== null && !Array.isArray(value);
export async function POST(request: Request) {
  const secret = process.env.STRIPE_SANDBOX_WEBHOOK_SECRET;
  if (!secret || !secret.startsWith("whsec_")) return NextResponse.json({ error: "Sandbox webhook is not configured." }, { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > 1024 * 1024) return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  if (!verifyStripeWebhook(rawBody, request.headers.get("stripe-signature"), secret)) {
    return NextResponse.json({ error: "Invalid sandbox webhook signature." }, { status: 400 });
  }
  try {
    const event = JSON.parse(rawBody) as RecordValue;
    if (typeof event.id !== "string" || typeof event.type !== "string" || !isRecord(event.data) || !isRecord(event.data.object)) {
      return NextResponse.json({ error: "Invalid event." }, { status: 400 });
    }
    const object = event.data.object;
    if (object.livemode !== false) return NextResponse.json({ error: "Live-mode events are not accepted by the sandbox endpoint." }, { status: 400 });
    const metadata = isRecord(object.metadata) ? object.metadata : {};
    const ledgerId = typeof metadata.tester_tip_sandbox_id === "string" ? metadata.tester_tip_sandbox_id : null;
    if (!ledgerId) return NextResponse.json({ received: true, ignored: true });
    const admin = createAdminClient();
    const { data: ledger, error: lookupError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_ledger").select("id,status").eq("id", ledgerId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!ledger) return NextResponse.json({ error: "Sandbox ledger record not found." }, { status: 404 });
    const { error: eventError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_events")
      .insert({ stripe_event_id: event.id, event_type: event.type, sandbox_ledger_id: ledgerId, payload: event });
    if (eventError && eventError.code !== "23505") throw eventError;
    if (event.type === "checkout.session.completed" && object.payment_status === "paid") {
      const intent = typeof object.payment_intent === "string" ? object.payment_intent :
        isRecord(object.payment_intent) && typeof object.payment_intent.id === "string" ? object.payment_intent.id : null;
      const { error } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
        .update({ status: "paid", stripe_payment_intent_id: intent, updated_at: new Date().toISOString() }).eq("id", ledgerId);
      if (error) throw error;
    } else if (event.type === "checkout.session.expired") {
      const { error } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
        .update({ status: "expired", updated_at: new Date().toISOString() }).eq("id", ledgerId).neq("status", "paid");
      if (error) throw error;
    } else if (event.type === "payment_intent.payment_failed") {
      const { error } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
        .update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", ledgerId).neq("status", "paid");
      if (error) throw error;
    }
    return NextResponse.json({ received: true });
  } catch {
    return NextResponse.json({ error: "Sandbox webhook processing failed." }, { status: 500 });
  }
}
