# StoreFront Vault (React + Express + PostgreSQL)

- `client/`: React (Vite) + Tailwind. Landing page, Proof of Reserves (`/reserves`), Public Status (`/status`), sign-up / log-in / email verification / password reset, client portal, admin panel, light/dark/auto theme bar, and onboarding video (`public/onboarding.mp4`).
- `server/`: Express API, PostgreSQL (`pg`) database (with `DB_DRIVER=memory` fallback for zero-config tests), cookie-based login with TOTP 2FA, user/admin roles, KYC uploads, signed PDF certificates, release/dispatch with second-signatory approval, price alerts, referrals, support chat, and Email/SMS notifications.

## Run locally

Requires Node 18+ and PostgreSQL 14+ (or set `DB_DRIVER=memory` in `server/.env` to run without a Postgres server). Set `PGSSL=false` when connecting to a local PostgreSQL instance without TLS; production requires `PGSSL=true`.

    cd server && cp .env.example .env     # then edit .env
    npm install && npm run dev            # API on http://localhost:4000

    cd client && npm install && npm run dev   # app on http://localhost:5173

In `server/.env` set at least:
- `JWT_SECRET`: at least 48 random bytes.
- `DATABASE_URL`: PostgreSQL connection string.
- `CERT_SIGNING_PRIVATE_KEY` and `CERT_SIGNING_PUBLIC_KEY`: Ed25519 PEM keys for certificate signing and public verification.
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (10+ chars): optional one-time initial admin bootstrap.

## Security configuration

In production, inject `JWT_SECRET` and `CERT_SIGNING_PRIVATE_KEY` from the hosting provider's secrets manager; do not keep production credentials in `.env` or source control. Generate the JWT secret from 48 cryptographically random bytes. Generate the certificate keypair with `openssl genpkey -algorithm ED25519 -out cert-private.pem` and `openssl pkey -in cert-private.pem -pubout -out cert-public.pem`. Keep the private key in the secrets manager and publish only the public key. If existing HMAC certificates must remain verifiable, temporarily inject their old key as `LEGACY_CERT_SIGNING_SECRET`.

All browser state-changing requests require a signed CSRF token; the bundled client obtains and sends it automatically. Helmet sets a restrictive Content Security Policy (scripts are same-origin; inline style attributes remain allowed for React's dynamic styles). If hosting the frontend separately, set `VITE_API_URL` at client build time and add its exact origin to `CORS_ALLOWED_ORIGINS` on the API. Configure `APP_URL` and `API_URL` to the corresponding HTTPS origins.

## Compliance and launch checklist

Before accepting customers, complete firm-specific legal and regulatory work. The application cannot obtain or verify these facts on your behalf:

- Set every public entity, address, VAT/ICO, AML supervisor and MLRO value in `client/.env.example`, then rebuild the client. Do not publish any "pending" or "not registered" value as a verified fact.
- Obtain written partner permission before naming or displaying any carrier, XRF, audit, insurance or facility partner. Replace the sample vault/auditor records in the database with the real entities and reports.
- Replace the default fee schedule only after it is approved and reflected in the customer contract. Set `VITE_FEE_*` values at client build time.
- Configure `KYC_PROVIDER_API_URL` and `KYC_PROVIDER_API_KEY` with a contracted identity/PEP/sanctions provider. The API sends an external-user, company, document, storage-reference and checksum payload. Production startup rejects missing provider configuration. Provider webhook/process ownership and response semantics must be agreed with the provider.
- Have UK counsel review and approve Terms & Conditions, bailment/custody wording, the Privacy/GDPR notice, Refund/AML policy, irreversible Bitcoin/Cash App payment terms, and FCA/FSCS perimeter disclosures. The landing page explicitly labels firm-specific disclosure wording as requiring sign-off.

Repeated password or 2FA failures trigger increasing lockout delays (30 seconds up to 15 minutes). Successful sessions are recorded server-side; logout, “Sign out everywhere,” and password resets revoke them. Admin API routes require TOTP and can additionally be restricted with a comma-separated `ADMIN_IP_ALLOWLIST` of exact IP addresses. The initial `ADMIN_PASSWORD` is removed from the server process after startup; remove it from the secrets manager after the first admin is created. Sign in once, visit the portal's Security tab to enable TOTP, then use the admin panel.

## Notifications and support

Keep `ALERTS_MODE=mock` for local work. For live email, use `EMAIL_PROVIDER=resend` or `postmark` with `EMAIL_API_KEY`, or `EMAIL_PROVIDER=webhook` with `EMAIL_WEBHOOK_URL` (and optionally `EMAIL_WEBHOOK_KEY`). Set `EMAIL_FROM` to a sender verified by the provider. Live mode fails startup if email configuration is incomplete rather than recording a mock delivery as sent. SMS uses Twilio when its three credentials are configured; SMS delivery fails explicitly when a user has opted in but Twilio is not configured.

Create and verify your sending domain in the email provider, then publish the exact SPF, DKIM, and DMARC DNS records it supplies at your domain registrar. These DNS records and provider accounts cannot be provisioned by this application. Keep provider keys in your hosting provider's secrets manager.

Support uses authenticated Server-Sent Events for client-side live updates. The API checks the shared database for new messages, so it works across application instances without a sticky in-memory event bus. Set reverse-proxy/read timeouts high enough to keep SSE connections open. Support attachments allow up to three PDF, PNG, or JPEG files per message (4 MB total); production requires ClamAV scanning, and files use the configured private upload/S3 storage. Downloads require ticket authorization. Local development skips scanning unless a ClamAV host is configured.

## Production data services

Production starts only with PostgreSQL (`DB_DRIVER=pg`, `PGSSL=true`), Redis (`REDIS_URL`), private S3-backed KYC storage, and a reachable ClamAV daemon. The first SQL schema is recorded as migration `001`; add future changes as new, numbered `.sql` files under `server/migrations/`. Migrations run transactionally under a PostgreSQL advisory lock at startup. Existing PostgreSQL installations are adopted by the initial migration without dropping data.

For Neon, create a managed PostgreSQL project, use its pooled or direct TLS connection URL as `DATABASE_URL`, and set the project's point-in-time restore retention to the required recovery window. Confirm the provider's at-rest encryption and backup settings in the Neon project; those controls are provisioned in the provider and cannot be enabled from this application. No cloud resources or account settings are changed by these code changes.

For AWS KYC objects, create a private S3 bucket with Block Public Access enabled and server-side encryption (`SSE-S3`/`AES256` or `SSE-KMS`). Grant the server's IAM role only the required bucket object read/write/delete permissions; do not use public ACLs or long-lived access keys. Set `AWS_REGION`, `KYC_S3_BUCKET`, and optionally `KYC_S3_ENCRYPTION=aws:kms` plus `KYC_S3_KMS_KEY_ID`. KYC downloads are authorized by the API and redirected to signed URLs that expire within 60 seconds. The API scans each upload with ClamAV before storing it; configure `CLAMAV_HOST` and `CLAMAV_PORT` to a private scanner endpoint.

Configure `REDIS_URL` to a private Redis endpoint reachable from the API instances (use `rediss://` when TLS is enabled). Both authentication and contact rate limits share Redis counters across instances.

If existing KYC files are in the old local upload directory, deploy the storage and ClamAV settings and run `cd server && npm run migrate:kyc-local` before switching production traffic. The script scans, copies, and checksum-verifies the files without deleting the local originals; verify S3 objects and backups before removing old files.

## Automated tests

    cd server && npm test

Uses Node's built-in `node:test` runner with `DB_DRIVER=memory` (zero external services required).

## Production

    npm run build
    npm start

The API serves `client/dist` itself. Set the following in Railway/Render service environment settings; do not commit a production `.env`:

- `NODE_ENV=production`, `DB_DRIVER=pg`, `PGSSL=true`, `APP_URL`, `API_URL`, and `DATABASE_URL` (use the platform's private PostgreSQL connection URL).
- `JWT_SECRET` with at least 48 random bytes.
- `CERT_SIGNING_PRIVATE_KEY` and `CERT_SIGNING_PUBLIC_KEY` as a matching Ed25519 PEM keypair. `CERT_SIGNING_SECRET` alone does not satisfy production certificate signing.
- Production dependencies required by startup: `REDIS_URL`, private S3 KYC storage (`KYC_STORAGE=s3`, `KYC_S3_BUCKET`), `CLAMAV_HOST`, and `KYC_PROVIDER_API_URL` / `KYC_PROVIDER_API_KEY`.
- `ADMIN_NAME`, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` of at least 10 characters for first-admin bootstrap.

The app exposes `GET /api/status` for deployment health checks and `/readyz` for database readiness. Configure the platform health-check path to `/api/status` or `/readyz`. TLS terminates at the platform edge; ensure HTTPS is enabled and `APP_URL` / `API_URL` use the final HTTPS origin.

## Infrastructure and observability

- Run clean installations with `cd server && npm ci`, `cd client && npm ci`, and `cd client && npm run build`.
- Use TLS 1.2 or newer at a reverse proxy or container edge. Caddy is provided in `Caddyfile`; it adds HSTS and reverse-proxies `/api/*`, `/healthz`, and `/readyz`.
- `GET /healthz` is an unauthenticated liveness probe. `GET /readyz` confirms database readiness and returns HTTP 503 when unavailable.
- `/api/status` remains the public status payload for uptime monitors.
- HTTP and application events use structured JSON logs. Set `ERROR_TRACKING_WEBHOOK_URL` and optional `ERROR_TRACKING_WEBHOOK_KEY` to forward application and failed webhook errors to a centralized incident system.
- GitHub Actions provides PostgreSQL-backed test infrastructure, `npm audit --omit=dev`, CodeQL, client tests/build, and server tests. Set repository secrets and real provider credentials only in deployment environments; never in CI for mocked tests.
# vaultt
