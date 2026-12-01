import nodemailer from "nodemailer";

export const COMPLETION_EMAIL_SUBJECT = "Your playtest is complete!";
export const COMPLETION_EMAIL_FROM = '"Playtested" <support@playtested.co.uk>';
export const COMPLETION_EMAIL_LOGO = 'PLAYTESTED<span style="color:#77f29b">_</span>';

export function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function completionEmailHtml({ campaignTitle, reviewUrl, nextLaunchAt = null, now = Date.now() }) {
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const title = escape(campaignTitle || "your game");
  const url = escape(reviewUrl);
  const eligibleAt = nextLaunchAt === null ? null : Date.parse(nextLaunchAt);
  const checkedAt = typeof now === "number" ? now : Date.parse(now);
  const launchTiming = nextLaunchAt !== null && Number.isFinite(eligibleAt) && eligibleAt > checkedAt
    ? `Your next campaign is available to launch on <strong>${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London", timeZoneName: "short" }).format(new Date(eligibleAt))}.</strong>`
    : "You can launch another Tester Hub campaign now.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media screen and (max-width:640px){.email-shell{padding:12px!important}.email-card{width:100%!important}.email-content{padding:24px 20px!important}.email-heading{font-size:28px!important}.email-cta{display:block!important;text-align:center!important}}</style></head><body style="margin:0;padding:0;background:#f1f5f2;color:#18231d;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f1f5f2"><tr><td class="email-shell" align="center" style="padding:36px 16px"><table role="presentation" class="email-card" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dfe8e1;border-radius:16px;overflow:hidden"><tr><td style="background:#10241a;padding:28px 36px 26px"><div style="font-family:Arial,Helvetica,sans-serif;font-size:25px;font-weight:800;letter-spacing:2px;color:#ffffff">${COMPLETION_EMAIL_LOGO}</div><div style="margin-top:8px;color:#b9c9bd;font-size:11px;font-weight:700;letter-spacing:2px">FIND THE GEMS. SKIP THE SLOP.</div></td></tr><tr><td class="email-content" style="padding:34px 36px 32px"><h1 class="email-heading" style="margin:0 0 18px;color:#14251b;font-size:32px;line-height:1.2">Your playtest is complete!</h1><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 25px;background:#edf8f0;border:1px solid #d1ead8;border-radius:12px"><tr><td style="padding:18px 20px"><div style="margin:0 0 7px;color:#277346;font-size:11px;font-weight:700;letter-spacing:1.5px">YOUR NEXT LAUNCH</div><div style="color:#173522;font-size:16px;line-height:1.5">${launchTiming}</div></td></tr></table><p style="margin:0 0 12px;color:#26352b;font-size:16px;line-height:1.65">The feedback target for <strong>${title}</strong> has been reached, and individual player responses are ready to review.</p><p style="margin:0 0 28px;color:#647168;font-size:15px;line-height:1.65">Take time to understand what players enjoyed and where the game could improve.</p><h2 style="margin:0 0 9px;color:#1b3424;font-size:19px">Your next step</h2><p style="margin:0 0 18px;color:#56645a;font-size:15px;line-height:1.65">Review each response in My Games to see what stood out to players and where you can make the experience stronger.</p><table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 30px"><tr><td bgcolor="#278548" style="border-radius:9px"><a class="email-cta" href="${url}" style="display:inline-block;padding:14px 21px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;border-radius:9px">View feedback in My Games &rarr;</a></td></tr></table><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 23px;background:#f4f8f5;border:1px solid #e2ebe4;border-radius:12px"><tr><td style="padding:20px 21px"><h2 style="margin:0 0 8px;color:#1b3424;font-size:18px">Help make Playtested better</h2><p style="margin:0;color:#56645a;font-size:14px;line-height:1.65">Mark each response useful or not useful, and add a reason where appropriate. Your feedback helps developers learn what is working and helps us improve the Playtested experience.</p></td></tr></table><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 29px;background:#f4f8f5;border:1px solid #e2ebe4;border-radius:12px"><tr><td style="padding:20px 21px"><h2 style="margin:0 0 8px;color:#1b3424;font-size:18px">Great testers deserve recognition</h2><p style="margin:0;color:#56645a;font-size:14px;line-height:1.65">You can choose to tip testers whose feedback is genuinely useful. Tips reward the time and care they put into a response, encourage great testers to return, and help Playtested grow.</p></td></tr></table><div style="height:1px;background:#e5ebe6;margin:0 0 22px"></div><h2 style="margin:0 0 8px;color:#1b3424;font-size:19px">Ready for another round?</h2><p style="margin:0 0 11px;color:#56645a;font-size:14px;line-height:1.65">When you are ready, visit My Games to manage your campaigns and decide whether to start another playtest.</p><p style="margin:0"><a href="${url}" style="color:#267844;font-size:14px;font-weight:700;text-decoration:underline">Go to My Games &rarr;</a></p></td></tr><tr><td style="background:#f7faf8;border-top:1px solid #e4ebe6;padding:20px 36px;color:#77837a;font-size:12px;line-height:1.6">Thank you for choosing Playtested.<br><span style="color:#657168">The Playtested team</span></td></tr></table></td></tr></table></body></html>`;
}

export function zohoSmtpOptions(env = process.env) {
  const password = typeof env.ZOHO_SMTP_PASSWORD === "string" ? env.ZOHO_SMTP_PASSWORD.trim() : "";
  if (!password) return null;
  return { host: "smtppro.zoho.uk", port: 465, secure: true, auth: { user: "support@playtested.co.uk", pass: password } };
}

function classifySmtpFailure(error) {
  const command = typeof error?.command === "string" ? error.command.toUpperCase() : "";
  const responseCode = Number(error?.responseCode);
  const code = typeof error?.code === "string" && /^[A-Z0-9_]{2,32}$/i.test(error.code) ? error.code : "UNKNOWN";
  const diagnostic = `[SMTP code=${code}; command=${command || "UNKNOWN"}; response=${Number.isFinite(responseCode) && responseCode > 0 ? responseCode : "none"}]`;
  if (command === "DATA" || !command) return { kind: "unknown", error: `Zoho SMTP delivery outcome is unknown; check the recipient mailbox before retrying. ${diagnostic}` };
  if (responseCode >= 500) return { kind: "failed", error: `Zoho SMTP rejected the message (${responseCode}). ${diagnostic}` };
  if (responseCode >= 400 || ["ECONNECTION", "ESOCKET", "ETIMEDOUT", "ETLS"].includes(error?.code)) return { kind: "retry", error: `Zoho SMTP could not accept the message; it is safe to retry. ${diagnostic}` };
  return { kind: "failed", error: `Zoho SMTP could not start the message; no email was sent. ${diagnostic}` };
}

export async function sendZohoCompletionEmail({ env = process.env, row, recipient, getNextLaunchAt, createTransport = nodemailer.createTransport }) {
  const smtpOptions = zohoSmtpOptions(env);
  if (!smtpOptions) return { kind: "failed", error: "Zoho SMTP credentials are not configured; no email was sent." };
  if (!validEmail(recipient)) return { kind: "failed", error: "The campaign completion recipient is invalid; no email was sent." };
  if (typeof getNextLaunchAt !== "function") return { kind: "retry", error: "Campaign launch eligibility could not be checked; no email was sent." };

  let reviewUrl;
  try {
    const site = new URL(env.PLAYTESTED_SITE_URL || "https://playtested.co.uk");
    if (site.protocol !== "https:") return { kind: "failed", error: "The campaign review link is not configured safely; no email was sent." };
    const path = typeof row.review_href === "string" && row.review_href.startsWith("/") && !row.review_href.startsWith("//") ? row.review_href : "/my-submissions?tab=games";
    reviewUrl = new URL(path, site).toString();
  } catch {
    return { kind: "failed", error: "The campaign review link is invalid; no email was sent." };
  }
  let transporter;
  try { transporter = createTransport(smtpOptions); }
  catch { return { kind: "failed", error: "Zoho SMTP could not be configured; no email was sent." }; }
  let nextLaunchAt;
  try { nextLaunchAt = await getNextLaunchAt(row.developer_id); }
  catch { return { kind: "retry", error: "Campaign launch eligibility could not be checked; no email was sent." }; }
  if (nextLaunchAt !== null && (typeof nextLaunchAt !== "string" || !Number.isFinite(Date.parse(nextLaunchAt)))) return { kind: "retry", error: "Campaign launch eligibility returned an invalid date; no email was sent." };

  let info;
  try {
    info = await transporter.sendMail({
      from: COMPLETION_EMAIL_FROM,
      to: recipient,
      subject: COMPLETION_EMAIL_SUBJECT,
      html: completionEmailHtml({ campaignTitle: row.campaign_title, reviewUrl, nextLaunchAt }),
    });
  } catch (error) {
    return classifySmtpFailure(error);
  }
  const accepted = Array.isArray(info?.accepted) && info.accepted.some(address => String(address).toLowerCase() === recipient.toLowerCase());
  if (!accepted) return { kind: "failed", error: "Zoho SMTP did not accept the campaign completion recipient." };
  const messageId = typeof info.messageId === "string" && info.messageId ? info.messageId : null;
  if (!messageId) return { kind: "unknown", error: "Zoho SMTP accepted the recipient but returned no message ID; check the mailbox before retrying." };
  return { kind: "sent", providerMessageId: messageId };
}