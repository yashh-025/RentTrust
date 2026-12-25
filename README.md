# RentTrust Platform

RentTrust is a rental property platform designed to make renting safer, easier, and more transparent — connecting property owners and tenants across **Kothrud, Karve Nagar, and Warje (Pune, Maharashtra)** with verified listings, approval controls, and protected reviews.

This repository currently contains **two runnable tracks side-by-side**:
1. **Full-Stack Web App (`server/`, `public/`, root `package.json`)** — Node.js 22 + Express + built-in SQLite (`node:sqlite`) matching the Figma Make design, complete with Auth, Password Confirmation, Email/Phone OTP verification, Document Upload Verification, Owner Portal (Create/Edit/Delete + Approvals), Protected Reviews, Admin Portal, and Self-Service Account Deletion.
2. **MySQL Owner API (`Backend/`, `docker-compose.yml`)** — Express + MySQL 8 owner/property API with Docker Compose setup.

---

## Option 1: Run the Full-Stack App Locally (Node.js 22+, zero DB setup)

```bash
npm install
```

Copy `.env.example` to `.env`:
- **PowerShell:** `Copy-Item .env.example .env`
- **macOS / Linux:** `cp .env.example .env`

Keep `RENTTRUST_DEV_OTP=true` in `.env` for local development (codes show right inside the verification popup instead of sending real email/SMS). Do **not** enable `RENTTRUST_DEV_OTP=true` on a public server.

Start the app:
```bash
npm start
```

Open `http://localhost:3000`. The SQLite database (`data/renttrust.db`) initializes and seeds automatically on first boot (15 Figma sample listings + 5 verified listings + 1 pending listing + demo accounts + sample documents + requests + verified review).

Run automated tests:
```bash
npm test
```

### Local Demo Accounts (also available in the **View prototype** drawer)

| Role | Email | Password | Portal |
|---|---|---|---|
| **Verified Tenant** | `tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Pending Tenant** | `priya.tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Unverified Tenant** | `rohan.tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Property Owner** | `owner@renttrust.in` | `Owner@123` | `#/owner` |
| **Admin (Restricted)** | `admin@renttrust.in` | `Admin@123` | `#/admin` *(via Admin Login only)* |

### Verify Email & Phone (WhatsApp or SMS)
New tenant and owner registrations require **password confirmation** plus verifying both their email address and phone number before signing in. Phone numbers must use international E.164 format (e.g., `+919876543210`). Codes expire after 10 minutes, allow 5 incorrect attempts, and are rate-limited to 5 sends per contact per hour (1 minute between sends).

- **Local Development (`RENTTRUST_DEV_OTP=true`):** No provider keys needed — codes display directly inside the verification popup.
- **Email (Resend):** set `RESEND_API_KEY` and `RENTTRUST_EMAIL_FROM`
- **WhatsApp Option A — Twilio WhatsApp Sandbox *(easiest for demos)*:**
  - Set `PHONE_OTP_CHANNEL=whatsapp`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_WHATSAPP_FROM=whatsapp:+14155238886` (your Twilio Sandbox sender number).
  - Have each tester send the Twilio Sandbox join code (e.g., `join <words>`) from their WhatsApp to `+1 415 523 8886` once before registering.
- **WhatsApp Option B — Meta WhatsApp Cloud API:**
  - Set `PHONE_OTP_CHANNEL=whatsapp`, `WHATSAPP_PROVIDER=meta`, `WHATSAPP_CLOUD_TOKEN`, and `WHATSAPP_PHONE_NUMBER_ID` (plus optional `WHATSAPP_TEMPLATE_NAME` and `WHATSAPP_TEMPLATE_LANG` for an approved authentication template).
- **SMS Fallback (Twilio):** set `PHONE_OTP_CHANNEL=sms` and `TWILIO_FROM_NUMBER`.

### Core Trust Workflows
1. **Strict role-based authentication:** Separate **Tenant Login**, **Owner Login**, and protected **Admin Login**. Users can sign in with their registered **email or Indian mobile number**. The backend enforces the account's real database role and rejects cross-role logins (`403`). Owners do not see the Tenant-only `Find Home` link.
2. **Strong registration & OTP verification:** Mandatory full name, unique email, unique Indian mobile (`+91XXXXXXXXXX`), strong password (8+ chars, upper, lower, digit, special), confirm password match, and OTP verification for both email and mobile/WhatsApp.
3. **Forgot password for Tenant, Owner, and Admin:** Three-step OTP recovery (`/send` → `/verify` → `/confirm`) with expiry, attempt limits, rate limiting, and non-enumerating messages.
4. **Compact 9-table database:** `users`, `verifications`, `properties`, `bookings`, `tenancy_proofs`, `reviews`, `subscriptions_payments`, `notifications`, and `favourites` (legacy tables migrate automatically without data loss). Audit logs append to `data/audit.log`.
5. **Private multi-document verification:** Accepts Aadhaar (masked + AES-256-GCM encrypted), Passport, Driving Licence, or Voter ID alongside profile photo, selfie, and address proof. Owner **property ownership proof** and **authorization documents** are tracked separately from identity verification. Admin can **Approve**, **Reject** (reason required), or mark **Action Required**.
6. **Dashboards & moderation:** 11-section Tenant sidebar (`Find Home`, `My Bookings`, `Notifications`, `Tenancy Proof`, `Reviews & Ratings`, `Favourites`, `Premium`, `Payments`, `My Profile & Verification`, `Settings`, `Logout`), 12-section Owner sidebar (no `Find Home`), and 9-tab Admin Portal. Approving a `tenancy` booking marks the property `Unavailable`; reviews require an approved booking or verified tenancy proof and are published after Admin moderation.

### Key Full-Stack API Endpoints
- `GET /api/health` · `GET /api/stats` · `GET /runtime-config.js`
- `POST /api/auth/register` · `POST /api/auth/verify/send` · `POST /api/auth/verify/confirm` · `POST /api/auth/login` · `POST /api/auth/admin-login` · `POST /api/auth/logout` · `GET /api/auth/me`
- `PATCH /api/auth/profile` · `POST /api/auth/profile/photo` · `POST /api/auth/contact-change/send` · `POST /api/auth/contact-change/confirm` · `PATCH /api/auth/notifications-prefs` · `POST /api/auth/change-password` · `DELETE /api/auth/account`
- `POST /api/auth/forgot-password/send` · `POST /api/auth/forgot-password/verify` · `POST /api/auth/forgot-password/confirm`
- `GET /api/properties` · `GET /api/properties/:id` · `POST /api/properties/:id/save`
- `POST /api/properties/:id/requests` (`/api/bookings`) · `PATCH /api/requests/:id/cancel` (`/api/bookings/:id/cancel`)
- `POST /api/properties/:id/reviews` · `DELETE /api/reviews/:id`
- `GET /api/notifications` · `PATCH /api/notifications/:id/read` · `POST /api/notifications/read-all`
- `GET /api/plans` · `GET /api/payments` · `POST /api/subscriptions/upgrade`
- `GET /api/tenant/dashboard` · `POST /api/verifications` (`/api/tenant/documents`) · `GET /api/verifications/:id/file/:slot` (`/api/documents/:id/file`)
- `POST /api/tenant/tenancy-proofs` · `GET /api/tenancy-proofs/:id/file`
- `GET /api/owner/dashboard` · `POST /api/owner/properties` · `PATCH /api/owner/properties/:id` · `DELETE /api/owner/properties/:id` · `PATCH /api/owner/requests/:id/decision` (`/api/owner/bookings/:id/decision`)
- `GET /api/admin/overview` · `PATCH /api/admin/verifications/:id/review` (`/api/admin/documents/:id/review`) · `PATCH /api/admin/tenancy-proofs/:id/review` · `PATCH /api/admin/reviews/:id/moderate` · `PATCH /api/admin/properties/:id/verify` · `PATCH /api/admin/users/:id/status`

### Deploy on Render
The `render.yaml` Blueprint deploys the Node app with a persistent 1 GB disk for SQLite and uploaded files.
1. Select the `fullstack-app` (or merged `main`) branch in GitHub.
2. In Render, choose **New → Blueprint** and connect this repository.
3. Supply `RENTTRUST_ADMIN_PASSWORD` (16+ chars) plus Resend/Twilio credentials as private env vars.
4. Deploy and sign in to the Admin Portal as `admin@renttrust.in`.

---

## Option 2: Run the MySQL Owner API (`Backend/` + Docker Compose)

Install Docker Desktop (or Docker Engine with the Compose plugin), then from the repository root run:

```sh
docker compose up --build
```

This starts MySQL 8, initializes `Backend/db/schema.sql`, seeds a sample owner and property (`Backend/db/002-local-dev-seed.sql`), and starts the Owner API at `http://127.0.0.1:3000`.
- `GET /api/owners/:ownerId` — fetch owner profile
- `PUT /api/owners/:ownerId` — update owner name, mobile number, or address
- `GET /api/owners/:ownerId/properties` — list owner properties
- `GET /api/owners/:ownerId/dashboard` — fetch property statistics

*(Note: Both options default to port `3000`, so run one at a time or set `PORT=3001` for the full-stack app. The MySQL Compose API endpoints currently have no authentication and bind to loopback only.)*
