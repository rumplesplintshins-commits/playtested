import { NextRequest, NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { analyticsService } from "@/lib/admin-server";
import { sendZohoMailApi } from "@/lib/zoho-mail-api.mjs";

const TEST_RECIPIENT = "rumplesplintshins@gmail.com";

function authorised(request: NextRequest): boolean {
  const expected = process.env.ZOHO_SMTP_TEST_TOKEN;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!authorised(request)) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }

  if (!analyticsService() || !process.env.ZOHO_CPAAS_API_KEY?.trim()) {
    return NextResponse.json({ error: "Zoho CPaaS is not configured." }, { status: 503 });
  }

  const idempotencyKey = "playtested-test:" + randomUUID();
  const result = await sendZohoMailApi({
    env: process.env,
    recipient: TEST_RECIPIENT,
    subject: "Playtested Zoho CPaaS transactional email test",
    html: '<p>Hello,</p><p>This is a test of Playtested transactional email through Zoho CPaaS.</p><p><a href="https://playtested.co.uk/">Visit Playtested</a></p><p>Kind regards,<br>Playtested Support<br>Playtested | Indie Game Playtesting<br><a href="https://playtested.co.uk/">https://playtested.co.uk/</a><br>support@playtested.co.uk</p>',
    text: "Hello, this is a test of Playtested transactional email through Zoho CPaaS. Visit https://playtested.co.uk/. Kind regards, Playtested Support.",
    idempotencyKey,
  });

  if (result.kind !== "sent") {
    return NextResponse.json({
      error: result.error || "Zoho CPaaS rejected the test email.",
      status: result.kind,
    }, { status: 502 });
  }

  return NextResponse.json({
    success: true,
    recipient: TEST_RECIPIENT,
    requestId: result.providerMessageId,
    provider: "Zoho CPaaS EU",
  });
}
