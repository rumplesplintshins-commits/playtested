import assert from "node:assert/strict";
import { transactionalEmailFooterHtml, TRANSACTIONAL_EMAIL_FOOTER_COPY } from "../lib/transactional-email-footer.mjs";
import { gameApprovalEmailHtml } from "../lib/game-approval-email.mjs";
import { developerFeedbackEmailHtml } from "../lib/developer-feedback-email.mjs";
import { completionEmailHtml } from "../lib/campaign-completion-email.mjs";
import { submissionNeedsInfoEmailHtml } from "../lib/submission-needs-info-email.mjs";

const footer = transactionalEmailFooterHtml();
assert.match(footer, /Questions\?/);
assert.match(footer, /mailto:support@playtested\.co\.uk/);
assert.match(footer, /https:\/\/playtested\.co\.uk/);
assert.match(footer, /one-time transactional email/);
assert.match(footer, /not a newsletter/);
assert.match(footer, /does not subscribe you to marketing emails/);

const outputs = [
  gameApprovalEmailHtml({ gameTitle: "Approved", reviewUrl: "https://playtested.co.uk/my-submissions" }),
  developerFeedbackEmailHtml({ gameTitle: "Feedback", reviewUrl: "https://playtested.co.uk/my-submissions" }),
  completionEmailHtml({ campaignTitle: "Complete", reviewUrl: "https://playtested.co.uk/my-submissions" }),
  submissionNeedsInfoEmailHtml({ gameTitle: "Needs info", reviewUrl: "https://playtested.co.uk/my-submissions", missingFields: [] }),
];
for (const html of outputs) assert.ok(html.includes(footer), "Every transactional developer email uses the same footer");
for (const html of outputs) assert.ok(html.includes(TRANSACTIONAL_EMAIL_FOOTER_COPY));
console.log("PASS one shared transactional email footer across all developer email templates");
