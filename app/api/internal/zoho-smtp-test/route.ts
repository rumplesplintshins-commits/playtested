import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { analyticsService } from "@/lib/admin-server";
import { decryptZohoToken, refreshZohoAccessToken } from "@/lib/zoho-mail/server";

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

  const admin = analyticsService();
  if (!admin) {
    return NextResponse.json({ error: "Mail service is not configured." }, { status: 503 });
  }

  const { data: connection, error } = await admin
    .from("zoho_mail_connections")
    .select("account_id,refresh_token_ciphertext,refresh_token_iv,refresh_token_tag")
    .eq("id", true)
    .maybeSingle();

  if (error || !connection) {
    return NextResponse.json({ error: "Zoho Mail is not connected. Reconnect Zoho Mail in the admin settings." }, { status: 503 });
  }

  try {
    const refreshToken = decryptZohoToken({
      ciphertext: connection.refresh_token_ciphertext,
      iv: connection.refresh_token_iv,
      tag: connection.refresh_token_tag,
    });
    const accessToken = await refreshZohoAccessToken(refreshToken);
    const accountResponse = await fetch(
      `https://mail.zoho.uk/api/accounts/${encodeURIComponent(connection.account_id)}`,
      {
        headers: {
          Authorization: `Zoho-oauthtoken ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
    const accountResult = await accountResponse.json();
    const sendMailDetails = Array.isArray(accountResult?.data?.sendMailDetails)
      ? accountResult.data.sendMailDetails
      : [];
    const configuredSender = sendMailDetails.find(
      (item: { fromAddress?: string }) =>
        item.fromAddress?.toLowerCase() === "support@playtested.co.uk",
    );
    const response = await fetch(
      `https://mail.zoho.uk/api/accounts/${encodeURIComponent(connection.account_id)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Zoho-oauthtoken ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          fromAddress: "Playtested <support@playtested.co.uk>",
          toAddress: TEST_RECIPIENT,
          subject: "Playtested Zoho Mail API formatted sender test",
          content: '<p>Hello,</p><p>This is a test of Playtested direct Zoho Mail API sending.</p><p><a href="https://playtested.co.uk/">Visit Playtested</a></p><p>Kind regards,<br>Playtested Support<br>Playtested | Indie Game Playtesting<br><a href="https://playtested.co.uk/">https://playtested.co.uk/</a><br>support@playtested.co.uk</p>',
          mailFormat: "html",
        }),
        cache: "no-store",
      },
    );
    const result = await response.json();
    if (!response.ok || result?.status?.code !== 200) {
      console.error("[zoho-mail-api-test] Provider rejected test:", response.status, result?.status);
      return NextResponse.json({ error: "Zoho Mail API rejected the test email.", providerStatus: response.status, providerCode: result?.status?.code ?? null }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      recipient: TEST_RECIPIENT,
      messageId: typeof result?.data?.messageId === "string" ? result.data.messageId : null,
      configuredDisplayName: typeof configuredSender?.displayName === "string"
        ? configuredSender.displayName
        : null,
      senderConfigurationFound: Boolean(configuredSender),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Zoho API error";
    console.error("[zoho-mail-api-test] Sending failed:", message);
    return NextResponse.json({ error: "Zoho Mail API test failed.", detail: message }, { status: 502 });
  }
}
