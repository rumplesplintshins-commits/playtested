# Connect Playtested Mail to a ChatGPT custom GPT

This integration sends one plain-text email at a time from `support@playtested.co.uk`. It uses a separate Zoho OAuth connection and does not change the existing campaign-completion SMTP integration.

## 1. Register a separate Zoho OAuth application

In the Zoho UK API Console, create a **Server-based Application**. Do not reuse the existing `Playtested Campaign Emails` SMTP app.

Set the authorised redirect URI to exactly:

`https://playtested.co.uk/api/integrations/zoho-mail/oauth/callback`

The app needs these scopes only:

- `ZohoMail.accounts.READ`
- `ZohoMail.messages.CREATE`

Use the UK accounts server (`https://accounts.zoho.uk`) and UK Mail API (`https://mail.zoho.uk`). In the application's Multi-DC settings, enable the UK data centre and use its UK-specific client secret unless you explicitly select shared credentials for all data centres.

## 2. Generate two secrets

Run these commands locally in a terminal with Node.js. Keep the outputs private.

Encryption key (base64-encoded 32 bytes):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

ChatGPT Action API key (64-character hex string):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Do not paste either secret into a chat or commit it to Git.

## 3. Add Render environment variables

Add these to the existing `playtested` web service in Render. Do not replace the existing environment variables.

| Variable | Value |
| --- | --- |
| `ZOHO_OAUTH_CLIENT_ID` | Client ID from the new Zoho Server-based Application |
| `ZOHO_OAUTH_CLIENT_SECRET` | UK-specific client secret from that application, or shared secret if Multi-DC shared credentials is enabled |
| `ZOHO_OAUTH_REDIRECT_URI` | `https://playtested.co.uk/api/integrations/zoho-mail/oauth/callback` |
| `ZOHO_OAUTH_ENCRYPTION_KEY` | Generated base64 encryption key |
| `PLAYTESTED_CHATGPT_MAIL_API_KEY` | Generated hex API key |

The SMTP password used by campaign-completion emails is not changed or reused.

## 4. Authorise the mailbox

After the code and database migrations are deployed, sign in to Playtested as an administrator and open:

`https://playtested.co.uk/api/integrations/zoho-mail/oauth/start`

Approve the requested access for the Zoho UK account containing `support@playtested.co.uk`. The callback verifies the mailbox address and stores the refresh token encrypted in Supabase. It does not send an email.

## 5. Add the ChatGPT Action

In the ChatGPT custom GPT editor:

1. Add a new Action.
2. Import `docs/chatgpt-zoho-mail-openapi.yaml` from this repository.
3. Set Authentication to **API Key**, **Bearer**, and enter the same value used for `PLAYTESTED_CHATGPT_MAIL_API_KEY` in Render.
4. Save the Action.

The action accepts one recipient, a subject and a plain-text body. It has a 25-message rolling 24-hour limit and idempotency protection. If a send result is uncertain, check the Zoho Sent folder before attempting anything else.

## Operational safeguards

- OAuth connection and token storage are server-side only.
- Refresh tokens are encrypted using AES-256-GCM.
- The send endpoint requires a separate bearer API key and does not expose Zoho credentials.
- Only `support@playtested.co.uk` is accepted as the sender.
- Messages are sent as plain text, not interpreted HTML.
- A unique idempotency key prevents accidental duplicate sends.
- A daily sending limit is enforced.
- The existing Zoho SMTP configuration is separate.
