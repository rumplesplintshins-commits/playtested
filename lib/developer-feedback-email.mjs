import { createZohoIdempotencyKey } from "./zoho-mail-api.mjs";
import { sendTransactionalEmail } from "./transactional-email-api.mjs";
import { transactionalEmailFooterHtml } from "./transactional-email-footer.mjs";

export const DEVELOPER_FEEDBACK_EMAIL_SUBJECT = "New playtest feedback is ready to review";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function developerFeedbackEmailHtml({ gameTitle, reviewUrl }) {
  const title = escapeHtml(gameTitle || "your game");
  const url = escapeHtml(reviewUrl);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media screen and (max-width:640px){.shell{padding:12px!important}.content{padding:25px 20px!important}.cta{display:block!important;text-align:center!important}}</style></head><body style="margin:0;padding:0;background:#f1f5f2;color:#18231d;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f2"><tr><td class="shell" align="center" style="padding:36px 16px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fff;border:1px solid #dfe8e1;border-radius:16px;overflow:hidden"><tr><td style="background:#10241a;padding:27px 34px"><div style="font-size:25px;font-weight:800;letter-spacing:2px;color:#fff">PLAYTESTED<span style="color:#77f29b">_</span></div><div style="margin-top:8px;color:#b9c9bd;font-size:11px;font-weight:700;letter-spacing:2px">FIND THE GEMS. SKIP THE SLOP.</div></td></tr><tr><td class="content" style="padding:34px"><div style="color:#278548;font-size:11px;font-weight:700;letter-spacing:1.5px;margin-bottom:12px">NEW FEEDBACK RECEIVED</div><h1 style="margin:0 0 17px;color:#14251b;font-size:29px;line-height:1.2">A player has completed a playtest</h1><p style="margin:0 0 14px;color:#26352b;font-size:16px;line-height:1.65">New approved feedback is ready for <strong>${title}</strong>.</p><p style="margin:0 0 24px;color:#647168;font-size:15px;line-height:1.65">Head to My Games to read the response, then mark it useful or not useful. Your ratings help highlight the feedback that is most valuable.</p><table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 26px"><tr><td bgcolor="#278548" style="border-radius:9px"><a class="cta" href="${url}" style="display:inline-block;padding:14px 21px;color:#fff;text-decoration:none;font-size:15px;font-weight:700;border-radius:9px">Review feedback in My Games &rarr;</a></td></tr></table><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f8f5;border:1px solid #e2ebe4;border-radius:12px"><tr><td style="padding:19px 20px"><h2 style="margin:0 0 8px;color:#1b3424;font-size:17px">Bring more players to your next round</h2><p style="margin:0;color:#56645a;font-size:14px;line-height:1.65">You can share your campaign directly with your community. Open the campaign in My Games and use its Share this playtest link to invite more testers.</p></td></tr></table></td></tr>${transactionalEmailFooterHtml()}</table></td></tr></table></body></html>`;
}

export async function sendDeveloperFeedbackEmail({ env = process.env, row, recipient, client, fetchImpl = fetch }) {
  if (typeof recipient !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.trim())) {
    return { kind: "failed", error: "The feedback email recipient is invalid; no email was sent." };
  }
  let reviewUrl;
  try {
    const site = new URL(env.PLAYTESTED_SITE_URL || "https://playtested.co.uk");
    if (site.protocol !== "https:") return { kind: "failed", error: "The feedback review link is not configured safely; no email was sent." };
    const path = typeof row.review_href === "string" && row.review_href.startsWith("/") && !row.review_href.startsWith("//")
      ? row.review_href : "/my-submissions?tab=games";
    reviewUrl = new URL(path, site).toString();
  } catch {
    return { kind: "failed", error: "The feedback review link is invalid; no email was sent." };
  }
  return sendTransactionalEmail({
    env, recipient, subject: DEVELOPER_FEEDBACK_EMAIL_SUBJECT,
    html: developerFeedbackEmailHtml({ gameTitle: row.game_title, reviewUrl }),
    idempotencyKey: createZohoIdempotencyKey("developer-feedback", row.test_id),
    fetchImpl,
  });
}
