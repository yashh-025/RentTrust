# RentTrust Platform — Full-Stack Web App

Full-stack rental marketplace built from the **RentTrust Platform** Figma Make design for **Kothrud, Karve Nagar, and Warje (Pune, Maharashtra)**.

## Tech Stack
- **Backend**: Node.js 22, Express 4, SQLite (`node:sqlite` built-in `DatabaseSync`), `multer` 2 (file uploads), `cookie-parser`
- **Auth & Security**: Salted `scrypt` password hashing, signed HMAC-SHA256 JWT tokens (HTTP-only cookie + Bearer support), strict role separation (`tenant` / `owner` / `admin`), private document serving, parameterized SQL queries, audit logging
- **Frontend**: Responsive HTML / Vanilla CSS design system / modular ES JavaScript SPA with hash routing (`#/`, `#/browse`, `#/property/:id`, `#/how-it-works`, `#/design-system`, `#/dashboard`, `#/owner`, `#/admin`)

## Quick Start

```bash
cd /home/antigravity/renttrust
npm install
npm start
```

The server automatically initializes and seeds `data/renttrust.db` on first boot (15 exact Figma sample listings + 5 verified listings + 1 pending listing + demo accounts + sample documents + requests + verified review).

Default URL: `http://localhost:3000`

## Demo Accounts (also accessible via **View prototype** drawer in the app)

| Role | Email | Password | Portal |
|---|---|---|---|
| **Verified Tenant** | `tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Pending Tenant** | `priya.tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Unverified Tenant** | `rohan.tenant@renttrust.in` | `Tenant@123` | `#/dashboard` |
| **Property Owner** | `owner@renttrust.in` | `Owner@123` | `#/owner` |
| **Admin (Restricted)** | `admin@renttrust.in` | `Admin@123` | `#/admin` *(via Admin Login only)* |

## Core Trust Workflows Implemented
1. **Free-to-browse sample listings**: No login required to browse the 15 unverified Pune listings.
2. **Document verified access**: Direct owner phone/email and request submission on **Verified** listings are redacted/blocked at the API level until a tenant uploads an ID document and an administrator marks it `verified`.
3. **Approval controlled**: Owners review incoming visit/tenancy requests (seeing each tenant's verification badge) and approve/reject with a note.
4. **Review protected**: API blocks posting reviews unless the logged-in tenant holds an owner-approved request for that specific property.
5. **Separate Admin Login**: Public registration rejects `role: "admin"` (`403 Forbidden`). Administrators authenticate via `/api/auth/admin-login` only.
6. **Private document storage**: Uploaded verification files are never exposed under `express.static`; they are streamed only by `/api/documents/:id/file` to the document's owner or an admin.

## Key API Endpoints
- `GET /api/health` · `GET /api/stats`
- `POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/admin-login` · `POST /api/auth/logout` · `GET /api/auth/me`
- `GET /api/properties` · `GET /api/properties/:id` · `POST /api/properties/:id/save`
- `POST /api/properties/:id/requests` · `PATCH /api/requests/:id/cancel`
- `POST /api/properties/:id/reviews` · `DELETE /api/reviews/:id`
- `GET /api/tenant/dashboard` · `POST /api/tenant/documents` · `GET /api/documents/:id/file`
- `GET /api/owner/dashboard` · `POST /api/owner/properties` · `PATCH /api/owner/properties/:id` · `DELETE /api/owner/properties/:id` · `PATCH /api/owner/requests/:id/decision`
- `GET /api/admin/overview` · `PATCH /api/admin/documents/:id/review` · `PATCH /api/admin/properties/:id/verify` · `PATCH /api/admin/users/:id/status`
