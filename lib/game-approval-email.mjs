import { sendZohoMailApi } from "./zoho-mail-api.mjs";

export const GAME_APPROVAL_EMAIL_SUBJECT = "Your game has been approved on Playtested";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

export function gameApprovalEmailHtml({ gameTitle, reviewUrl }) {
  const title = escapeHtml(gameTitle || "your game");
  const url = escapeHtml(reviewUrl);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media screen and (max-width:640px){.shell{padding:12px!important}.content{padding:25px 20px!important}.cta{display:block!important;text-align:center!important}}</style></head><body style="margin:0;padding:0;background:#f1f5f2;color:#18231d;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f2"><tr><td class="shell" align="center" style="padding:36px 16px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fff;border:1px solid #dfe8e1;border-radius:16px;overflow:hidden"><tr><td style="background:#10241a;padding:27px 34px"><div style="font-size:25px;font-weight:800;letter-spacing:2px;color:#fff">PLAYTESTED<span style="color:#77f29b">_</span></div><div style="margin-top:8px;color:#b9c9bd;font-size:11px;font-weight:700;letter-spacing:2px">FIND THE GEMS. SKIP THE SLOP.</div></td></tr><tr><td class="content" style="padding:34px"><div style="color:#278548;font-size:11px;font-weight:700;letter-spacing:1.5px;margin-bottom:12px">GAME APPROVED</div><h1 style="margin:0 0 17px;color:#14251b;font-size:29px;line-height:1.2">Your game has been approved!</h1><p style="margin:0 0 14px;color:#26352b;font-size:16px;line-height:1.65">Good news. <strong>${title}</strong> has been approved and added to the Playtested catalogue.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:23px 0 25px;background:#edf8f0;border:1px solid #d1ead8;border-radius:12px"><tr><td style="padding:19px 20px"><h2 style="margin:0 0 8px;color:#173522;font-size:18px">Start your first playtest</h2><p style="margin:0;color:#56645a;font-size:14px;line-height:1.65">Open My Games, find your approved game and start a playtest. Choose how many players you need and tell them what you would most like feedback on.</p></td></tr></table><table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 28px"><tr><td bgcolor="#278548" style="border-radius:9px"><a class="cta" href="${url}" style="display:inline-block;padding:14px 21px;color:#fff;text-decoration:none;font-size:15px;font-weight:700;border-radius:9px">Open My Games &rarr;</a></td></tr></table><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f8f5;border:1px solid #e2ebe4;border-radius:12px"><tr><td style="padding:19px 20px"><h2 style="margin:0 0 8px;color:#1b3424;font-size:17px">Bring your community into the playtest</h2><p style="margin:0 0 10px;color:#56645a;font-size:14px;line-height:1.65">Once your campaign is live, share its playtest link with communities where players already talk about games like yours. Relevant Reddit communities and Discord servers can be great places to find interested testers.</p><p style="margin:0;color:#56645a;font-size:14px;line-height:1.65">Explain what feedback you are looking for, invite people to take part and follow each community's self-promotion rules. Your shares help bring testers to your game and introduce more players to Playtested.</p></td></tr></table></td></tr><tr><td style="background:#f7faf8;border-top:1px solid #e4ebe6;padding:20px 34px;color:#77837a;font-size:12px;line-height:1.7"><strong style="color:#46554b">Questions?</strong> Email us at <a href="mailto:support@playtested.co.uk" style="color:#267844;text-decoration:underline">support@playtested.co.uk</a>.<br><a href="https://playtested.co.uk" style="color:#267844;font-weight:700;text-decoration:underline">Playtested.co.uk</a><br><span style="display:inline-block;margin-top:8px;color:#77837a">You are receiving this one-time confirmation because you submitted a game for review on Playtested. This is a transactional email about your submission, not a newsletter, and it does not subscribe you to marketing emails.</span></td></tr></table></td></tr></table></body></html>`;
}

export async function sendGameApprovalEmail({ env = process.env, row, recipient, client, fetchImpl = fetch }) {
  if (typeof recipient !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.trim())) {
    return { kind: "failed", error: "The game approval email recipient is invalid; no email was sent." };
  }
  let reviewUrl;
  try {
    const site = new URL(env.PLAYTESTED_SITE_URL || "https://playtested.co.uk");
    if (site.protocol !== "https:") return { kind: "failed", error: "The My Games link is not configured safely; no email was sent." };
    const path = typeof row.review_href === "string" && row.review_href.startsWith("/") && !row.review_href.startsWith("//")
      ? row.review_href : "/my-submissions";
    reviewUrl = new URL(path, site).toString();
  } catch {
    return { kind: "failed", error: "The My Games link is invalid; no email was sent." };
  }
  return sendZohoMailApi({
    client, env, recipient, subject: GAME_APPROVAL_EMAIL_SUBJECT,
    html: gameApprovalEmailHtml({ gameTitle: row.game_title, reviewUrl }), fetchImpl,
  });
}
