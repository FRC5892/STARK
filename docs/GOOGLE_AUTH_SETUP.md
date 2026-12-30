# Google sign-in setup

Use a team-owned Google Cloud project, approved Google accounts and synthetic data until the pilot is approved. These instructions cover Admin sign-in only; [Google Sheets sync](GOOGLE_SHEETS_PRD.md) uses separate service account authorization; follow the [service account setup guide](DEPLOYMENT.md#google-sheets-connection-test) for that credential.

## Owner setup or reconfiguration

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview). Set branding to STARK, a team-owned support contact, and the appropriate audience. Use External / Testing with approved test users, or Internal for an approved Workspace organization. Request only `openid`, `email` and `profile`.
2. Create a **Web application** OAuth client. Use the app's approved canonical HTTPS origin followed by `/api/v1/auth/google/callback` as the authorized redirect URI (exact, no trailing slash). For example, `https://stark.example.org/api/v1/auth/google/callback` is a placeholder, not a live URL. Do not authorize a provider-issued hostname. This server-side flow does not use JavaScript origins.
3. Create a separate development OAuth client with callback `http://localhost:3000/api/v1/auth/google/callback`.
4. Set these values in the approved Compute deployment environment. Do not paste actual values in Git, chat or logs.

| Key | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret |
| `STARK_SESSION_SECRET` | 32 or more cryptographically random bytes encoded as base64url (at least 43 characters) |
| `STARK_BOOTSTRAP_EMAIL` | Exact approved initial administrator Gmail or Workspace address |

Composer declares these inputs in `module.mjs`. Local Node additionally requires `STARK_ORIGIN=http://localhost:3000` with the four test values in .env. The current code allows the configured canonical production origin and localhost; a different production origin requires a reviewed configuration change. See [deployment operations](DEPLOYMENT.md#custom-domain).

5. Release through CI and verify readiness. Open `/admin/` on the canonical origin, choose **Sign in with Google**, then select the configured administrator account. This creates the initial System Admin once and adds an audit record. Verify sign-out, re-login and independent browser sessions.

## Security and limitations

- OAuth uses the server-side authorization code flow, PKCE S256, session-bound state and verified Google identity. The app doesn't retain Google access or refresh tokens.
- Only verified Gmail or Google Workspace addresses Google is authoritative for can bind. Externally hosted email addresses linked to Google are rejected. There is no self-registration.
- Human sessions use host-only, HttpOnly, SameSite=Lax cookies; production adds Secure. Sessions rotate on login and last 24 hours, or seven days with **Keep me signed in**. Activity doesn't extend them. Rotating the session secret invalidates old cookies.
- Each request checks the account's current active status and permission. State-changing Admin requests require the exact origin. Kiosk device access and enrollment links have separate policies.
- Per-instance OAuth starts share a public budget of 80 per minute; callbacks have a separate per-session budget. They don't rely on client-supplied forwarded IP addresses. Review provider protections before use with real data.
- CI uses synthetic provider responses, not actual Google credentials. Test real OAuth, cookies and restart separately, including school-network access.

## First live sign-in and additional staff

Manage approved Google addresses and roles in **Settings → Users**. The System Admin role manages technical settings and user accounts; Mentor manages roster and attendance. Add the intended users in Google's test-user list as well if the app is External / Testing.

Access is not an email invitation. Bound email/Google subject cannot be replaced in Admin. Keep at least two authorized System Admins, and confirm the new account works before disabling another. STARK protects the last active Google-bound System Admin. A total loss of approved Google accounts requires a separately reviewed recovery procedure; never delete the bootstrap marker or edit identity rows by hand.

References: [Google OAuth web server flow](https://developers.google.com/identity/protocols/oauth2/web-server), [Google identity verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), [Prisma Composer deployment](https://www.prisma.io/docs/composer/deploying).
