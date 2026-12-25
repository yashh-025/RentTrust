const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const root = path.join(__dirname, '..');
let server, port, dataDirectory, baseUrl;
const STRONG_PW = 'StrongPass@123';

async function getAvailablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve); });
  const { port: p } = listener.address();
  await new Promise((resolve, reject) => listener.close((e) => e ? reject(e) : resolve()));
  return p;
}

async function request(pathname, { method = 'GET', body } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

async function register(email, phone, password = STRONG_PW, confirmPassword = password, role = 'tenant') {
  return request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Verification Test User', email, phone, password, confirm_password: confirmPassword, role },
  });
}

async function sendCode(verificationToken, channel) {
  return request('/api/auth/verify/send', { method: 'POST', body: { verification_token: verificationToken, channel } });
}

async function confirmCode(verificationToken, channel, code) {
  return request('/api/auth/verify/confirm', { method: 'POST', body: { verification_token: verificationToken, channel, code } });
}

before(async () => {
  dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'renttrust-contact-verification-'));
  port = await getAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: {
      ...process.env, NODE_ENV: 'test', PORT: String(port),
      RENTTRUST_SECRET: crypto.randomBytes(32).toString('hex'),
      RENTTRUST_DEV_OTP: 'true',
      RENTTRUST_DATA_DIR: path.join(dataDirectory, 'data'),
      RENTTRUST_UPLOAD_DIR: path.join(dataDirectory, 'uploads'),
    },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Test server exited with status ${server.exitCode}`);
    try { const r = await fetch(`${baseUrl}/api/health`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Test server did not become ready.');
});

after(() => {
  if (server && server.exitCode === null) server.kill('SIGTERM');
  if (dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test('enforces Indian mobile, strong password, password confirmation, and email/mobile OTP before login', async () => {
  assert.equal((await register('invalid-phone@example.test', '123456')).status, 400);
  assert.equal((await register('weak-pw@example.test', '+919876543297', 'simple', 'simple')).status, 400);
  assert.equal((await register('no-spec@example.test', '+919876543296', 'Password123', 'Password123')).status, 400);
  assert.equal((await register('mismatch@example.test', '+919876543298', STRONG_PW, 'WrongPass@999')).status, 400);

  const missingConfirm = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'No Confirm', email: 'no-confirm@example.test', phone: '+919876543299', password: STRONG_PW, role: 'tenant' },
  });
  assert.equal(missingConfirm.status, 400);

  // Rate limits & lockout
  const limited = await register('limited@example.test', '+919876543210');
  assert.equal(limited.status, 201);
  const limitedCode = await sendCode(limited.body.verification_token, 'email');
  assert.equal(limitedCode.status, 200);
  assert.match(limitedCode.body.development_code, /^\d{6}$/);
  assert.equal((await sendCode(limited.body.verification_token, 'email')).status, 429);

  const wrong = limitedCode.body.development_code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await confirmCode(limited.body.verification_token, 'email', wrong)).status, 400);
  }
  assert.equal((await confirmCode(limited.body.verification_token, 'email', wrong)).status, 429);

  // Duplicate email & mobile rejected
  assert.equal((await register('limited@example.test', '+919876543219')).status, 409);
  assert.equal((await register('unique@example.test', '+919876543210')).status, 409);

  // Full registration + email & phone OTP + email AND mobile login
  const user = await register('verified@example.test', '+919876543211');
  assert.equal(user.status, 201);
  const blocked = await request('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'verified@example.test', password: STRONG_PW, expected_role: 'tenant' },
  });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.verification_required, true);

  const vt = blocked.body.verification_token;
  const ec = await sendCode(vt, 'email');
  const pc = await sendCode(vt, 'phone');
  assert.equal((await confirmCode(vt, 'email', ec.body.development_code)).body.complete, false);
  const done = await confirmCode(vt, 'phone', pc.body.development_code);
  assert.equal(done.status, 200);
  assert.equal(done.body.complete, true);

  // Login by email AND by verified mobile number
  assert.equal((await request('/api/auth/login', { method: 'POST', body: { identifier: 'verified@example.test', password: STRONG_PW, expected_role: 'tenant' } })).status, 200);
  assert.equal((await request('/api/auth/login', { method: 'POST', body: { identifier: '9876543211', password: STRONG_PW, expected_role: 'tenant' } })).status, 200);
  assert.equal((await request('/api/auth/login', { method: 'POST', body: { identifier: '+91 98765 43211', password: STRONG_PW, expected_role: 'tenant' } })).status, 200);
});
