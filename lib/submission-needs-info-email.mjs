import { createZohoIdempotencyKey } from "./zoho-mail-api.mjs";
import { sendTransactionalEmail } from "./transactional-email-api.mjs";
import { transactionalEmailFooterHtml } from "./transactional-email-footer.mjs";

export const SUBMISSION_NEEDS_INFO_EMAIL_SUBJECT = "Action needed: update your Playtested game submission";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

export function submissionNeedsInfoEmailHtml({ gameTitle, reviewUrl, missingFields = [], reviewReason = "" }) {
  const title = escapeHtml(gameTitle || "your game");
  const url = escapeHtml(reviewUrl);
  const issues = Array.isArray(missingFields)
    ? missingFields.filter(item => item && typeof item === "object").slice(0, 15)
    : [];
  const issueRows = issues.map(item => {
    const label = escapeHtml(item.label || item.field || "Information");
    const reason = escapeHtml(item.reason || "Please update this field.");
    return `<li style="margin:0 0 10px;color:#405047;font-size:14px;line-height:1.6"><strong style="color:#20382a">${label}:</strong> ${reason}</li>`;
  }).join("");
  const note = String(reviewReason || "").trim();
  const noteHtml = note
    ? `<div style="margin-top:18px;padding:16px 18px;background:#fff8eb;border:1px solid #f0dfb9;border-radius:10px"><strong style="display:block;margin-bottom:6px;color:#6a4c18;font-size:13px">Reviewer note</strong><p style="margin:0;color:#665638;font-size:14px;line-height:1.65">${escapeHtml(note).replace(/\r?\n/g,"<br>")}</p></div>`
    : "";
  const listHtml = issueRows
    ? `<ul style="margin:12px 0 0;padding-left:20px">${issueRows}</ul>`
    : `<p style="margin:10px 0 0;color:#56645a;font-size:14px;line-height:1.65">Open your submission in My Games and read the review notes shown on the page. They explain what needs updating before we can continue.</p>`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media screen and (max-width:640px){.shell{padding:12px!important}.content{padding:25px 20px!important}.cta{display:block!important;text-align:center!important}}</style></head><body style="margin:0;padding:0;background:#f1f5f2;color:#18231d;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f2"><tr><td class="shell" align="center" style="padding:36px 16px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fff;border:1px solid #dfe8e1;border-radius:16px;overflow:hidden"><tr><td style="background:#10241a;padding:27px 34px"><div style="font-size:25px;font-weight:800;letter-spacing:2px;color:#fff">PLAYTESTED<span style="color:#77f29b">_</span></div><div style="margin-top:8px;color:#b9c9bd;font-size:11px;font-weight:700;letter-spacing:2px">FIND THE GEMS. SKIP THE SLOP.</div></td></tr><tr><td class="content" style="padding:34px"><div style="color:#bd8123;font-size:11px;font-weight:700;letter-spacing:1.5px;margin-bottom:12px">ACTION NEEDED</div><h1 style="margin:0 0 17px;color:#14251b;font-size:29px;line-height:1.2">A few details need updating</h1><p style="margin:0 0 14px;color:#26352b;font-size:16px;line-height:1.65">Before we can continue reviewing <strong>${title}</strong>, we need a little more information.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:22px 0 24px;background:#fff8eb;border:1px solid #f0dfb9;border-radius:12px"><tr><td style="padding:19px 20px"><h2 style="margin:0 0 8px;color:#6a4c18;font-size:18px">What needs updating</h2>${listHtml}</td></tr></table>${noteHtml}<p style="margin:23px 0 18px;color:#56645a;font-size:14px;line-height:1.65">Go to My Games, find your submission and update the missing information shown on the website. When you have finished, select <strong>Resubmit for review</strong> so we can check the changes.</p><table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 27px"><tr><td bgcolor="#278548" style="border-radius:9px"><a class="cta" href="${url}" style="display:inline-block;padding:14px 21px;color:#fff;text-decoration:none;font-size:15px;font-weight:700;border-radius:9px">Open My Games &rarr;</a></td></tr></table><p style="margin:0;color:#77837a;font-size:13px;line-height:1.6">Once the information is updated and resubmitted, your game can return to the review process.</p></td></tr>${transactionalEmailFooterHtml()}</table></td></tr></table></body></html>`;
}

export async function sendSubmissionNeedsInfoEmail({ env = process.env, row, recipient, client, fetchImpl = fetch }) {
  if (typeof recipient !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.trim())) {
    return { kind: "failed", error: "The submission update email recipient is invalid; no email was sent." };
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
  return sendTransactionalEmail({
    env, recipient, subject: SUBMISSION_NEEDS_INFO_EMAIL_SUBJECT,
    idempotencyKey: createZohoIdempotencyKey("submission-needs-info", row.submission_id + ":" + row.submission_revision),
    html: submissionNeedsInfoEmailHtml({
      gameTitle: row.game_title,
      reviewUrl,
      missingFields: row.missing_fields,
      reviewReason: row.review_reason,
    }),
    fetchImpl,
  });
}
