const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const root = path.join(__dirname, '..');
let server;
let port;
let dataDirectory;
let baseUrl;

async function getAvailablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port: availablePort } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return availablePort;
}

async function req(pathname, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, body: json, text };
}

before(async () => {
  dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'renttrust-modules-e2e-'));
  port = await getAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      RENTTRUST_SECRET: crypto.randomBytes(32).toString('hex'),
      RENTTRUST_DEV_OTP: 'true',
      RENTTRUST_DATA_DIR: path.join(dataDirectory, 'data'),
      RENTTRUST_UPLOAD_DIR: path.join(dataDirectory, 'uploads'),
    },
    stdio: 'ignore',
  });

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Test server exited with ${server.exitCode}`);
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Test server timed out.');
});

after(() => {
  if (server && server.exitCode === null) server.kill('SIGTERM');
  if (dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test('all 9 RentTrust modules work end-to-end', async () => {
  // Module 1 & 2: Stats + public browse + availability filter
  const stats = await req('/api/stats');
  assert.equal(stats.status, 200);
  assert.equal(stats.body.sample_listings, 15);
  assert.equal(stats.body.verified_listings, 5);

  const avail = await req('/api/properties?availability=Available');
  assert.equal(avail.status, 200);
  assert.ok(avail.body.properties.every((p) => p.availability === 'Available'));

  // Module 3: Verified listing contact locked for guest
  const verifiedList = await req('/api/properties?tier=verified');
  const verifiedProp = verifiedList.body.properties[0];
  assert.equal(verifiedProp.contact.unlocked, false);

  // Module 4: Register with password confirmation + OTP + login + profile + change password + admin separation
  const badAdmin = await req('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Fake Admin',
      email: 'fakeadmin@example.test',
      phone: '+919870000001',
      password: 'Password@123',
      confirm_password: 'Password@123',
      role: 'admin',
    },
  });
  assert.equal(badAdmin.status, 403);

  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'E2E Tenant',
      email: 'e2e@example.test',
      phone: '+919870000002',
      password: 'Password@123',
      confirm_password: 'Password@123',
      role: 'tenant',
    },
  });
  assert.equal(reg.status, 201);
  const vTok = reg.body.verification_token;
  const eCode = await req('/api/auth/verify/send', { method: 'POST', body: { verification_token: vTok, channel: 'email' } });
  const pCode = await req('/api/auth/verify/send', { method: 'POST', body: { verification_token: vTok, channel: 'phone' } });
  await req('/api/auth/verify/confirm', { method: 'POST', body: { verification_token: vTok, channel: 'email', code: eCode.body.development_code } });
  const verifiedConfirm = await req('/api/auth/verify/confirm', { method: 'POST', body: { verification_token: vTok, channel: 'phone', code: pCode.body.development_code } });
  assert.equal(verifiedConfirm.status, 200);
  const tenantToken = verifiedConfirm.body.token;

  // Profile update
  const prof = await req('/api/auth/profile', {
    method: 'PATCH',
    token: tenantToken,
    body: { name: 'E2E Tenant Updated', occupation: 'QA Engineer' },
  });
  assert.equal(prof.status, 200);
  assert.equal(prof.body.user.name, 'E2E Tenant Updated');

  // Change password mismatch -> 400; valid -> 200
  const cpBad = await req('/api/auth/change-password', {
    method: 'POST',
    token: tenantToken,
    body: { current_password: 'Password@123', new_password: 'NewPassword@456', confirm_password: 'Nope' },
  });
  assert.equal(cpBad.status, 400);
  const cpOk = await req('/api/auth/change-password', {
    method: 'POST',
    token: tenantToken,
    body: { current_password: 'Password@123', new_password: 'NewPassword@456', confirm_password: 'NewPassword@456' },
  });
  assert.equal(cpOk.status, 200);

  // Module 5 & 8: Admin login + tenant verification blocks/unlocks verified requests + private doc security
  const adminLogin = await req('/api/auth/admin-login', {
    method: 'POST',
    body: { email: 'admin@renttrust.in', password: 'Admin@123' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.token;

  const docBlocked = await req('/api/documents/2/file', { token: tenantToken });
  assert.equal(docBlocked.status, 403);

  const reqBlocked = await req(`/api/properties/${verifiedProp.id}/requests`, {
    method: 'POST',
    token: tenantToken,
    body: { request_type: 'visit', move_in_date: '2027-03-01', message: 'Trying early' },
  });
  assert.equal(reqBlocked.status, 403);

  // Module 6: Owner create + full PATCH edit + delete
  const ownerLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'owner@renttrust.in', password: 'Owner@123' },
  });
  const ownerToken = ownerLogin.body.token;

  const createdProp = await req('/api/owner/properties', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'E2E Test Studio',
      locality: 'Kothrud',
      address: 'Lane 9, Kothrud, Pune',
      category: 'Rentals',
      property_type: '1RK',
      furnishing: 'Unfurnished',
      rent_monthly: 9500,
      deposit: 20000,
      description: 'Clean studio for automated E2E verification.',
    },
  });
  assert.equal(createdProp.status, 201);
  const pid = createdProp.body.property.id;

  const editedProp = await req(`/api/owner/properties/${pid}`, {
    method: 'PATCH',
    token: ownerToken,
    body: {
      title: 'E2E Edited 1BHK',
      locality: 'Warje',
      property_type: '1BHK',
      category: 'Homes',
      rent_monthly: 14500,
      furnishing: 'Furnished',
      area_sqft: 620,
      amenities: 'Lift, Balcony, Wi-Fi',
    },
  });
  assert.equal(editedProp.status, 200);
  assert.equal(editedProp.body.property.title, 'E2E Edited 1BHK');
  assert.equal(editedProp.body.property.locality, 'Warje');
  assert.deepEqual(editedProp.body.property.amenities, ['Lift', 'Balcony', 'Wi-Fi']);

  // Module 7: Request -> Owner approve -> Protected review -> Delete review
  const fakeReview = await req(`/api/properties/${pid}/reviews`, {
    method: 'POST',
    token: tenantToken,
    body: { rating: 5, title: 'Unauthorized', comment: 'Should be blocked' },
  });
  assert.equal(fakeReview.status, 403);

  const visitReq = await req(`/api/properties/${pid}/requests`, {
    method: 'POST',
    token: tenantToken,
    body: { request_type: 'visit', move_in_date: '2027-03-10', duration_months: 11, message: 'Interested!' },
  });
  assert.equal(visitReq.status, 201);

  const approved = await req(`/api/owner/requests/${visitReq.body.request.id}/decision`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'approved', owner_note: 'Confirmed for Saturday.' },
  });
  assert.equal(approved.status, 200);

  const okReview = await req(`/api/properties/${pid}/reviews`, {
    method: 'POST',
    token: tenantToken,
    body: { rating: 4, title: 'Great stay', comment: 'Clean place and smooth process.' },
  });
  assert.equal(okReview.status, 201);
  const delRev = await req(`/api/reviews/${okReview.body.review.id}`, { method: 'DELETE', token: tenantToken });
  assert.equal(delRev.status, 200);

  // Clean up test property
  const delProp = await req(`/api/owner/properties/${pid}`, { method: 'DELETE', token: ownerToken });
  assert.equal(delProp.status, 200);

  // Module 8: Admin overview & audit log contains our actions
  const ov = await req('/api/admin/overview', { token: adminToken });
  assert.equal(ov.status, 200);
  assert.ok(ov.body.audit_logs.some((l) => l.action === 'PASSWORD_CHANGE'));
  assert.ok(ov.body.audit_logs.some((l) => l.action === 'PROPERTY_UPDATE'));

  // Self-service account deletion (with confirmation & password)
  const delBad = await req('/api/auth/account', {
    method: 'DELETE',
    token: tenantToken,
    body: { confirmation: 'wrong@example.test', password: 'NewPassword@456' },
  });
  assert.equal(delBad.status, 400);

  const delOk = await req('/api/auth/account', {
    method: 'DELETE',
    token: tenantToken,
    body: { confirmation: 'e2e@example.test', password: 'NewPassword@456' },
  });
  assert.equal(delOk.status, 200);

  const afterDelLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'e2e@example.test', password: 'NewPassword@456' },
  });
  assert.equal(afterDelLogin.status, 401);
});
