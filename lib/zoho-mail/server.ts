import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const MAIL_API = "https://mail.zoho.uk";
const ACCOUNTS_API = "https://accounts.zoho.uk";

function encryptionKey(): Buffer {
  const raw = process.env.ZOHO_OAUTH_ENCRYPTION_KEY;
  if (!raw) throw new Error("Zoho token encryption is not configured.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("Zoho token encryption key must be 32 bytes.");
  return key;
}

export function encryptZohoToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptZohoToken(value: {
  ciphertext: string;
  iv: string;
  tag: string;
}) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(value.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(value.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export async function exchangeZohoCode(code: string) {
  const clientId = process.env.ZOHO_OAUTH_CLIENT_ID;
  const clientSecret = process.env.ZOHO_OAUTH_CLIENT_SECRET;
  const redirectUri = process.env.ZOHO_OAUTH_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Zoho OAuth credentials are not configured.");
  }

  const body = new URLSearchParams({
    code,
    grant_type: "authorization_code",
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
  });
  const response = await fetch(`${ACCOUNTS_API}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });
  const result = await response.json() as {
    access_token?: unknown;
    refresh_token?: unknown;
    error?: unknown;
    error_description?: unknown;
  };
  if (!response.ok || typeof result.access_token !== "string" ||
      typeof result.refresh_token !== "string") {
    const providerError = typeof result.error === "string" ? result.error : "none";
    const description = typeof result.error_description === "string"
      ? result.error_description.slice(0, 240)
      : "none";
    const missing = [
      typeof result.access_token !== "string" ? "access_token" : null,
      typeof result.refresh_token !== "string" ? "refresh_token" : null,
    ].filter(Boolean).join(", ");
    throw new Error(
      `Zoho token exchange rejected (HTTP ${response.status}; error: ${providerError}; description: ${description}; missing: ${missing}).`,
    );
  }
  return result as { access_token: string; refresh_token: string; expires_in: number };
}

export async function getZohoAccounts(accessToken: string) {
  const response = await fetch(`${MAIL_API}/api/accounts`, {
    headers: { Authorization: `Zoho-oauthtoken ${accessToken}`, Accept: "application/json" },
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok || result?.status?.code !== 200 || !Array.isArray(result?.data)) {
    throw new Error("Zoho mailbox details could not be verified.");
  }
  return result.data as Array<{
    accountId: string | number;
    primaryEmailAddress?: string;
    emailAddress?: Array<{ mailId?: string; isPrimary?: boolean }>;
  }>;
}

export async function updateZohoDisplayName(accessToken: string, accountId: string | number, emailAddress: string, displayName: string) {
  const response = await fetch(`${MAIL_API}/api/accounts/${encodeURIComponent(String(accountId))}`, {
    method: "PUT",
    headers: {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      mode: "displaynameemailupdate",
      emailAddress,
      displayName,
    }),
    cache: "no-store",
  });
  let result: { status?: { code?: number; description?: string } } | null = null;
  try {
    result = await response.json() as { status?: { code?: number; description?: string } };
  } catch {
    // A non-JSON response is treated as a failed update, not success.
  }
  if (!response.ok || result?.status?.code !== 200) {
    throw new Error(`Zoho sender display name update failed (HTTP ${response.status}; code: ${result?.status?.code ?? "unknown"}).`);
  }
}

export async function refreshZohoAccessToken(refreshToken: string) {
  const clientId = process.env.ZOHO_OAUTH_CLIENT_ID;
  const clientSecret = process.env.ZOHO_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Zoho OAuth credentials are not configured.");
  const body = new URLSearchParams({
    refresh_token: refreshToken,
    grant_type: "refresh_token",
    client_id: clientId,
    client_secret: clientSecret,
  });
  const response = await fetch(`${ACCOUNTS_API}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok || typeof result.access_token !== "string") {
    throw new Error("Zoho access token refresh failed.");
  }
  return result.access_token as string;
}
