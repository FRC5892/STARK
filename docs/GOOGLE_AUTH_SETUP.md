# STARK Google sign-in setup — synthetic deployment only

## Owner steps before merging the OAuth PR

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) in a team-owned Google Cloud project. Configure Branding (STARK), Audience (External / Testing unless the team has an approved Workspace organization and chooses Internal), and approved test users. Use a team-owned support/contact email. Request only openid, email and profile. No billing or additional Google APIs are required for this flow.
2. Under Clients create a **Web application** OAuth client. Authorized redirect URI: `https://app.energy-stark.com/api/v1/auth/google/callback` (exact, no trailing slash). JavaScript origins are not used in this server-side flow. Do not authorize the provider URL. Separate local test client callback: `http://localhost:3000/api/v1/auth/google/callback`.
3. In Prisma Console choose the existing STARK project and its production environment variables. Add the following values (do not paste secrets into GitHub, chat or logs):

| Key | Value |
|---|---|
| GOOGLE_CLIENT_ID | OAuth client ID |
| GOOGLE_CLIENT_SECRET | OAuth client secret, protected |
| STARK_SESSION_SECRET | At least 32 cryptographically random bytes, encoded base64url (43+ chars); a randomly generated 64-character password-manager secret also works |
| STARK_BOOTSTRAP_EMAIL | Approved initial administrator's exact Gmail or Workspace address, protected |

   Composer declares all four variables as inputs (the last three are secret). The workflow will refuse a deploy if required inputs are missing. Keep the existing stack root unchanged. No new resources except the session table are intended.
4. Merge the reviewed OAuth PR after the tests pass; verify the health and both URL release checks. Navigate to https://app.energy-stark.com/admin/, choose Sign in with Google and select the exact configured administrator account. This creates the first SYSTEM_ADMIN once and writes an audit record. Verify sign-out, re-login and device isolation. The first admin is only a synthetic/test administrator at this stage; retain bootstrap configuration privately (the durable marker prevents reuse). Do not create real student records or grant other access yet.

## Security and limitations

- Google OAuth server-side authorization code flow, PKCE S256, session-bound OAuth state, minimal scopes, no provider access/refresh-token persistence. Only trusted Google userinfo is used to bind a stable subject to an approved email.
- Restrict initial binding to verified Gmail or Google Workspace addresses that Google is authoritative for; non-Google-hosted email addresses linked to Google are rejected. No self-registration.
- Human cookie is host-only, Secure in hosted deployment, HttpOnly, SameSite=Lax, path /, with an eight-hour lifetime; OAuth session rotates on successful login. Session secret changes invalidate prior cookies. Logout requires canonical Origin.
- Server looks up active account and role per authenticated request. No student or kiosk actions are exposed by these routes. Kiosk and enrollment do not use the human session.
- OAuth endpoints are bounded by an in-memory per-instance limiter; it does not trust client-supplied forwarded IP addresses. Verify provider-level throttling and proxy behavior on the hosted deployment before real data.
- Recovery if the first admin loses access, subsequent user management and audited last-admin protection remain separate tasks. Do not delete bootstrap markers or change database rows by hand.
- No actual Google credentials or interactive Google sign-in are part of CI; test the real callback, secure cookie handling and restart behavior after deploy.

Sources: https://developers.google.com/identity/protocols/oauth2/web-server ; https://developers.google.com/identity/gsi/web/guides/verify-google-id-token ; https://www.prisma.io/docs/composer/deploying.

## First live sign-in and additional staff

On December 17, 2026, the owner confirmed the first Google sign-in and system administrator bootstrap succeeded at the custom domain. Additional staff management is implemented through the staff access screen; authorize approved Google addresses and make sure they can sign in before changing an existing administrator. In External / Testing mode, add the intended accounts in Google's test-user list too. Access is not an email invitation, and no API or UI allows replacing a bound email or Google subject. Keep at least two signed-in system administrators before relying on self-service recovery. A complete loss of all approved Google accounts still requires a separately reviewed recovery procedure.
