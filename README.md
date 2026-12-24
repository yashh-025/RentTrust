# RentTrust Platform — Full-Stack Web App

Full-stack rental marketplace built from the **RentTrust Platform** Figma Make design for **Kothrud, Karve Nagar, and Warje (Pune, Maharashtra)**.

## Tech Stack
- **Backend**: Node.js 22, Express 4, SQLite (`node:sqlite` built-in `DatabaseSync`), `multer` 2 (file uploads), `cookie-parser`
- **Auth & Security**: Salted `scrypt` password hashing, signed HMAC-SHA256 JWT tokens (HTTP-only cookie + Bearer support), strict role separation (`tenant` / `owner` / `admin`), private document serving, parameterized SQL queries, audit logging
- **Frontend**: Responsive HTML / Vanilla CSS design system / modular ES JavaScript SPA with hash routing (`#/`, `#/browse`, `#/property/:id`, `#/how-it-works`, `#/design-system`, `#/dashboard`, `#/owner`, `#/admin`)

## Quick Start

```bash
npm install
npm start
```

The server automatically initializes and seeds `data/renttrust.db` on first boot (15 exact Figma sample listings + 5 verified listings + 1 pending listing + demo accounts + sample documents + requests + verified review).

Default URL: `http://localhost:3000`

Copy `.env.example` to `.env` before local development (`Copy-Item .env.example .env` in PowerShell, or `cp .env.example .env` on macOS/Linux). Set `RENTTRUST_SECRET` to a random secret and keep `RENTTRUST_DEV_OTP=true` only on your local machine; the development mode shows the generated codes in the verification dialog instead of sending real messages. Do not enable development OTP mode on a public server.

Local demo accounts (also accessible via **View prototype** drawer in the app):

| Role | Email | Password | Portal |
|---|---|---|---|
| **Verified Tenant** | `tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Pending Tenant** | `priya.tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Unverified Tenant** | `rohan.tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Property Owner** | `owner@renttrust.in` | `Owner@123` | `#/owner` |
| **Admin (Restricted)** | `admin@renttrust.in` | `Admin@123` | `#/admin` *(via Admin Login only)* |

## Verify email and phone

New tenant and owner registrations must verify both their email address and phone number before signing in. The phone number must include its country calling code in E.164 format, for example `+919876543210`. Codes expire after 10 minutes, allow five incorrect attempts, and are limited to five sends per contact per hour with at least one minute between sends.

Production email delivery uses the Resend API. Configure `RESEND_API_KEY` and `RENTTRUST_EMAIL_FROM`; the sender address must belong to a verified domain in Resend. Production SMS delivery uses Twilio; configure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER`. Twilio trial accounts may only send to verified recipient numbers, SMS charges may apply, and sending to India may require enabling India in Twilio's geographic permissions.

Set these provider credentials as private environment variables in the hosting dashboard, never in the repository. The app does not expose OTPs in production responses. Existing seeded and migrated accounts remain verified.

## Deploy on Render

The `render.yaml` Blueprint deploys the Node app and attaches a persistent 1 GB disk for its SQLite database and uploaded files. Render requires a paid web service plan for persistent disks; check Render's current pricing before deploying.

1. Push or select the `fullstack-app` branch in GitHub.
2. In Render, choose **New → Blueprint**, connect this repository, and select the `fullstack-app` branch.
3. Before confirming, set the requested `RENTTRUST_ADMIN_PASSWORD` to a unique password of at least 16 characters and enter the Resend and Twilio provider settings. Keep all credentials private; the Blueprint generates the session-signing secret.
4. Deploy the Blueprint. Render builds the app, creates the persistent disk, initializes and seeds the SQLite database on first startup, and supplies the public URL when deployment is healthy.
5. Open that URL and sign in to the Admin Portal as `admin@renttrust.in` with the password you supplied.

Production demo-account quick-login controls are hidden, and the seeded tenant/owner demo passwords are randomized. The administrator password must be supplied as a secret for the first production seed. The disk preserves the database and uploaded files across deploys; keep backups of important user data.

New account registration cannot deliver codes until both providers are configured.

## Core Trust Workflows Implemented
1. **Free-to-browse sample listings**: No login required to browse the 15 unverified Pune listings.
2. **Document verified access**: Direct owner phone/email and request submission on **Verified** listings are redacted/blocked at the API level until a tenant uploads an ID document and an administrator marks it `verified`.
3. **Approval controlled**: Owners review incoming visit/tenancy requests (seeing each tenant's verification badge) and approve/reject with a note.
4. **Review protected**: API blocks posting reviews unless the logged-in tenant holds an owner-approved request for that specific property.
5. **Separate Admin Login**: Public registration rejects `role: "admin"` (`403 Forbidden`). Administrators authenticate via `/api/auth/admin-login` only.
6. **Private document storage**: Uploaded verification files are never exposed under `express.static`; they are streamed only by `/api/documents/:id/file` to the document's owner or an admin.

## Key API Endpoints
- `GET /api/health` · `GET /api/stats`
- `POST /api/auth/register` · `POST /api/auth/verify/send` · `POST /api/auth/verify/confirm` · `POST /api/auth/login` · `POST /api/auth/admin-login` · `POST /api/auth/logout` · `GET /api/auth/me`
- `DELETE /api/auth/account` · Authenticated tenants and owners must provide their current password and exact account email; owner properties and related history are deleted with the account.
- `GET /api/properties` · `GET /api/properties/:id` · `POST /api/properties/:id/save`
- `POST /api/properties/:id/requests` · `PATCH /api/requests/:id/cancel`
- `POST /api/properties/:id/reviews` · `DELETE /api/reviews/:id`
- `GET /api/tenant/dashboard` · `POST /api/tenant/documents` · `GET /api/documents/:id/file`
- `GET /api/owner/dashboard` · `POST /api/owner/properties` · `PATCH /api/owner/properties/:id` · `DELETE /api/owner/properties/:id` · `PATCH /api/owner/requests/:id/decision`

Owners can delete one listing independently with `DELETE /api/owner/properties/:id`; deleting a listing does not delete the owner account.
- `GET /api/admin/overview` · `PATCH /api/admin/documents/:id/review` · `PATCH /api/admin/properties/:id/verify` · `PATCH /api/admin/users/:id/status`
