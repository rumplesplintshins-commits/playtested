export const TRANSACTIONAL_EMAIL_FOOTER_COPY =
  "You are receiving this one-time transactional email because of an update to your game submission or playtest on Playtested. This is not a newsletter and does not subscribe you to marketing emails.";

export function transactionalEmailFooterHtml() {
  return `<tr><td style="background:#f7faf8;border-top:1px solid #e4ebe6;padding:20px 34px;color:#77837a;font-size:12px;line-height:1.7"><strong style="color:#46554b">Questions?</strong> Email us at <a href="mailto:support@playtested.co.uk" style="color:#267844;text-decoration:underline">support@playtested.co.uk</a>.<br><a href="https://playtested.co.uk" style="color:#267844;font-weight:700;text-decoration:underline">Playtested.co.uk</a><br><span style="display:inline-block;margin-top:8px;color:#77837a">${TRANSACTIONAL_EMAIL_FOOTER_COPY}</span></td></tr>`;
}
