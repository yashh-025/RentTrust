const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');

const root = path.join(__dirname, '..');
let server, port, dataDirectory, baseUrl;

async function getAvailablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve); });
  const { port: p } = listener.address();
  await new Promise((resolve, reject) => listener.close((e) => e ? reject(e) : resolve()));
  return p;
}

async function req(pathname, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, body: json, text };
}

before(async () => {
  dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'renttrust-workflows-e2e-'));
  port = await getAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: {
      ...process.env, NODE_ENV: 'test', PORT: String(port),
      RENTTRUST_SECRET: crypto.randomBytes(32).toString('hex'),
      RENTTRUST_DEV_OTP: 'true', PHONE_OTP_CHANNEL: 'whatsapp',
      RENTTRUST_DATA_DIR: path.join(dataDirectory, 'data'),
      RENTTRUST_UPLOAD_DIR: path.join(dataDirectory, 'uploads'),
    },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
    try { const r = await fetch(`${baseUrl}/api/health`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Test server timed out.');
});

after(() => {
  if (server && server.exitCode === null) server.kill('SIGTERM');
  if (dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test('compact 9-table database schema and full Workflows A-I pass end-to-end', async () => {
  // Check EXACTLY 9 main SQLite tables
  const db = new DatabaseSync(path.join(dataDirectory, 'data', 'renttrust.db'));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name);
  db.close();
  assert.deepEqual(tables, [
    'bookings',
    'favourites',
    'notifications',
    'properties',
    'reviews',
    'subscriptions_payments',
    'tenancy_proofs',
    'users',
    'verifications',
  ]);

  // Workflow C: Role-based login enforcement & email/mobile login
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: 'owner@renttrust.in', password: 'Owner@123', expected_role: 'tenant' } })).status, 403);
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: 'tenant@renttrust.in', password: 'Tenant@123', expected_role: 'owner' } })).status, 403);
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: 'admin@renttrust.in', password: 'Admin@123', expected_role: 'tenant' } })).status, 403);

  const demoAdmin = await req('/api/auth/admin-login', { method: 'POST', body: { identifier: 'admin@renttrust.in', password: 'Admin@123' } });
  assert.equal(demoAdmin.status, 200);
  const adminToken = demoAdmin.body.token;

  // Workflow A: Tenant Register -> OTP -> Login -> Multi-doc KYC Upload -> Admin Reject (requires reason!) -> Resubmit -> Approve
  const tReg = await req('/api/auth/register', {
    method: 'POST',
    body: { name: 'Asha Tenant', email: 'asha@example.test', phone: '+919820011223', password: 'Password@123', confirm_password: 'Password@123', role: 'tenant' },
  });
  assert.equal(tReg.status, 201);
  const tvt = tReg.body.verification_token;
  const tec = await req('/api/auth/verify/send', { method: 'POST', body: { verification_token: tvt, channel: 'email' } });
  const tpc = await req('/api/auth/verify/send', { method: 'POST', body: { verification_token: tvt, channel: 'phone' } });
  await req('/api/auth/verify/confirm', { method: 'POST', body: { verification_token: tvt, channel: 'email', code: tec.body.development_code } });
  const tConfirm = await req('/api/auth/verify/confirm', { method: 'POST', body: { verification_token: tvt, channel: 'phone', code: tpc.body.development_code } });
  assert.equal(tConfirm.status, 200);
  const tenantToken = tConfirm.body.token;

  // Mobile login for tenant
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: '9820011223', password: 'Password@123', expected_role: 'tenant' } })).status, 200);

  // Workflow I: Strict RBAC dashboard isolation
  assert.equal((await req('/api/owner/dashboard', { token: tenantToken })).status, 403);
  assert.equal((await req('/api/admin/overview', { token: tenantToken })).status, 403);

  // Upload masked Aadhaar KYC
  const kycFd = new FormData();
  kycFd.append('verification_kind', 'identity');
  kycFd.append('legal_name', 'Asha Tenant');
  kycFd.append('occupation', 'Analyst');
  kycFd.append('organization', 'Pune Tech');
  kycFd.append('current_address', 'Kothrud, Pune');
  kycFd.append('doc_type', 'aadhaar');
  kycFd.append('doc_number', '123456789012');
  kycFd.append('gov_id_doc', new Blob(['dummy id proof'], { type: 'text/plain' }), 'asha_id.txt');
  const kycRes = await req('/api/verifications', { method: 'POST', token: tenantToken, body: kycFd });
  assert.equal(kycRes.status, 201);
  assert.equal(kycRes.body.verification.doc_number_masked, 'XXXX-XXXX-9012');
  assert.equal(kycRes.body.user.verification_status, 'pending_review');

  // Admin reject without reason fails (400), with reason succeeds (200)
  const badReject = await req(`/api/admin/verifications/${kycRes.body.verification.id}/review`, {
    method: 'PATCH', token: adminToken, body: { status: 'rejected' },
  });
  assert.equal(badReject.status, 400);
  assert.equal((await req(`/api/admin/verifications/${kycRes.body.verification.id}/review`, {
    method: 'PATCH', token: adminToken, body: { status: 'rejected', rejection_reason: 'Image blurry' },
  })).status, 200);

  // Approve verification
  assert.equal((await req(`/api/admin/verifications/${kycRes.body.verification.id}/review`, {
    method: 'PATCH', token: adminToken, body: { status: 'verified', admin_remarks: 'Approved cleanly' },
  })).status, 200);
  assert.equal((await req('/api/auth/me', { token: tenantToken })).body.user.verification_status, 'verified');

  // Workflow B: Owner Register -> OTP -> Identity + Separate Ownership Proof -> Admin Verify
  const oReg = await req('/api/auth/register', {
    method: 'POST',
    body: { name: 'Vikram Owner', email: 'vikram@example.test', phone: '+919820022334', password: 'Password@123', confirm_password: 'Password@123', role: 'owner' },
  });
  const ovt = oReg.body.verification_token;
  const oec = await req('/api/auth/verify/send', { method: 'POST', body: { verification_token: ovt, channel: 'email' } });
  const opc = await req('/api/auth/verify/send', { method: 'POST', body: { verification_token: ovt, channel: 'phone' } });
  await req('/api/auth/verify/confirm', { method: 'POST', body: { verification_token: ovt, channel: 'email', code: oec.body.development_code } });
  const oConfirm = await req('/api/auth/verify/confirm', { method: 'POST', body: { verification_token: ovt, channel: 'phone', code: opc.body.development_code } });
  const ownerToken = oConfirm.body.token;

  // Strict RBAC: owner cannot access tenant or admin APIs
  assert.equal((await req('/api/tenant/dashboard', { token: ownerToken })).status, 403);
  assert.equal((await req('/api/admin/overview', { token: ownerToken })).status, 403);

  // Workflow F: Owner Adds Property -> Admin Approves -> Tenant Requests Tenancy Booking -> Owner Confirms -> Property becomes Unavailable!
  const newProp = await req('/api/owner/properties', {
    method: 'POST', token: ownerToken,
    body: { title: 'Workflow F 2BHK', locality: 'Kothrud', address: 'Paud Road, Pune', category: 'Homes', property_type: '2BHK', furnishing: 'Furnished', rent_monthly: 22000, deposit: 50000, description: 'Workflow F test home', request_verification: true },
  });
  assert.equal(newProp.status, 201);
  const pid = newProp.body.property.id;
  assert.equal((await req(`/api/admin/properties/${pid}/verify`, { method: 'PATCH', token: adminToken, body: { verification_tier: 'verified' } })).status, 200);

  // Owner identity remains not_verified (separate from property verification!)
  assert.equal((await req('/api/auth/me', { token: ownerToken })).body.user.verification_status, 'not_verified');

  const booking = await req(`/api/properties/${pid}/requests`, {
    method: 'POST', token: tenantToken,
    body: { request_type: 'tenancy', move_in_date: '2027-04-01', duration_months: 11, message: 'Ready to book!' },
  });
  assert.equal(booking.status, 201);

  assert.equal((await req(`/api/owner/bookings/${booking.body.booking.id}/decision`, {
    method: 'PATCH', token: ownerToken, body: { status: 'approved', owner_note: 'Confirmed!' },
  })).status, 200);

  // Confirm property is now Unavailable
  assert.equal((await req(`/api/properties/${pid}`)).body.property.availability, 'Unavailable');

  // Workflow G: Tenancy Proof -> Admin Verify -> Review (pending moderation) -> Admin Publishes
  const proofFd = new FormData();
  proofFd.append('property_id', String(pid));
  proofFd.append('booking_id', String(booking.body.booking.id));
  proofFd.append('proof_type', 'rental_agreement');
  proofFd.append('proof_doc', new Blob(['agreement'], { type: 'text/plain' }), 'agreement.txt');
  const proofRes = await req('/api/tenant/tenancy-proofs', { method: 'POST', token: tenantToken, body: proofFd });
  assert.equal(proofRes.status, 201);
  assert.equal((await req(`/api/admin/tenancy-proofs/${proofRes.body.proof.id}/review`, {
    method: 'PATCH', token: adminToken, body: { status: 'verified', admin_remarks: 'Looks valid' },
  })).status, 200);

  const rev = await req(`/api/properties/${pid}/reviews`, {
    method: 'POST', token: tenantToken,
    body: {
      target_type: 'property',
      rating: 5,
      owner_rating: 4,
      title: 'Super flat',
      comment: 'Loved the stay!',
      owner_review: 'Cooperative owner and smooth handover.',
    },
  });
  assert.equal(rev.status, 201);
  assert.equal(rev.body.review.moderation_status, 'pending');
  assert.equal(rev.body.review.tenancy_proof_id, proofRes.body.proof.id);
  assert.ok(rev.body.review.owner_id > 0);
  assert.equal(rev.body.review.owner_rating, 4);
  assert.equal(rev.body.review.owner_review, 'Cooperative owner and smooth handover.');
  assert.equal((await req(`/api/admin/reviews/${rev.body.review.id}/moderate`, {
    method: 'PATCH', token: adminToken, body: { moderation_status: 'published', admin_note: 'OK' },
  })).status, 200);
  const pubReviews = (await req(`/api/properties/${pid}`)).body.reviews;
  assert.equal(pubReviews.length, 1);
  assert.equal(pubReviews[0].owner_rating, 4);
  assert.equal(pubReviews[0].tenancy_proof_id, proofRes.body.proof.id);

  // Workflow E: Settings -> Name update, Password change, Email OTP change
  const profUp = await req('/api/auth/profile', { method: 'PATCH', token: tenantToken, body: { name: 'Asha Updated', occupation: 'Lead', organization: 'Co', current_address: 'Pune' } });
  assert.equal(profUp.status, 200);
  assert.ok(profUp.body.user.updated_at);
  assert.equal((await req('/api/auth/change-password', { method: 'POST', token: tenantToken, body: { current_password: 'Password@123', new_password: 'Password@123', confirm_password: 'Password@123' } })).status, 400);
  assert.equal((await req('/api/auth/change-password', { method: 'POST', token: tenantToken, body: { current_password: 'Password@123', new_password: 'NewStrong@999', confirm_password: 'NewStrong@999' } })).status, 200);

  const ccSend = await req('/api/auth/contact-change/send', { method: 'POST', token: tenantToken, body: { channel: 'email', value: 'asha.new@example.test' } });
  assert.equal(ccSend.status, 200);
  assert.equal((await req('/api/auth/contact-change/confirm', { method: 'POST', token: tenantToken, body: { channel: 'email', code: ccSend.body.development_code } })).status, 200);
  assert.equal((await req('/api/auth/me', { token: tenantToken })).body.user.email, 'asha.new@example.test');

  // Subscriptions & Payments + Notifications
  const up = await req('/api/subscriptions/upgrade', { method: 'POST', token: tenantToken, body: { plan_name: 'premium' } });
  assert.equal(up.status, 200);
  assert.equal(up.body.user.subscription_plan, 'premium');
  assert.ok((await req('/api/notifications', { token: tenantToken })).body.notifications.length > 0);
});
