import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEST_RECIPIENT = "rumplesplintshins@gmail.com";

function authorised(request: NextRequest): boolean {
  const expected = process.env.ZOHO_SMTP_TEST_TOKEN;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!expected || !supplied) return false;

  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export async function POST(request: NextRequest) {
  if (!authorised(request)) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }

  const host = process.env.ZOHO_SMTP_HOST || "smtppro.zoho.uk";
  const port = Number(process.env.ZOHO_SMTP_PORT || "465");
  const user = process.env.ZOHO_SMTP_USER;
  const password = process.env.ZOHO_SMTP_PASSWORD;
  const from = process.env.ZOHO_SMTP_FROM || "Playtested Support <support@playtested.co.uk>";

  if (!user || !password || !Number.isInteger(port)) {
    return NextResponse.json(
      { error: "Zoho SMTP configuration is incomplete. Check the Render environment variables." },
      { status: 503 },
    );
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass: password },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });

  try {
    await transporter.verify();
    const info = await transporter.sendMail({
      from,
      to: TEST_RECIPIENT,
      subject: "Playtested Zoho SMTP link test",
      text: [
        "Hello,",
        "",
        "This is a test of Playtested's direct Zoho SMTP sending route.",
        "The website link should open Playtested directly: https://playtested.co.uk/",
        "",
        "Kind regards,",
        "Playtested Support",
        "Playtested | Indie Game Playtesting",
        "https://playtested.co.uk/",
        "support@playtested.co.uk",
      ].join("\n"),
      html: [
        "<p>Hello,</p>",
        "<p>This is a test of Playtested's direct Zoho SMTP sending route.</p>",
        '<p><a href="https://playtested.co.uk/">Visit Playtested</a></p>',
        "<p>Kind regards,<br>Playtested Support<br>Playtested | Indie Game Playtesting<br>",
        '<a href="https://playtested.co.uk/">https://playtested.co.uk/</a><br>',
        "support@playtested.co.uk</p>",
      ].join(""),
    });

    return NextResponse.json({
      success: true,
      recipient: TEST_RECIPIENT,
      messageId: info.messageId,
      accepted: info.accepted,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown SMTP error";
    console.error("[zoho-smtp-test] Sending failed:", message);
    return NextResponse.json(
      { error: "Zoho SMTP test failed. Check the SMTP host, port, username, and app password in Render.", detail: message },
      { status: 502 },
    );
  } finally {
    transporter.close();
  }
}
