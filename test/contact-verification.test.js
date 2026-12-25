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

async function request(pathname, { method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

async function register(email, phone, password = 'a-test-password', confirmPassword = password) {
  return request('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Verification Test User',
      email,
      phone,
      password,
      confirm_password: confirmPassword,
      role: 'tenant',
    },
  });
}

async function sendCode(verificationToken, channel) {
  return request('/api/auth/verify/send', {
    method: 'POST',
    body: { verification_token: verificationToken, channel },
  });
}

async function confirmCode(verificationToken, channel, code) {
  return request('/api/auth/verify/confirm', {
    method: 'POST',
    body: { verification_token: verificationToken, channel, code },
  });
}

before(async () => {
  dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'renttrust-contact-verification-'));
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
    if (server.exitCode !== null) throw new Error(`Test server exited with status ${server.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('Test server did not become ready.');
});

after(() => {
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
  }
  if (dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test('requires email and phone verification before account login', async () => {
  const invalidPhone = await request('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Invalid Phone User',
      email: 'invalid-phone@example.test',
      phone: '9876543210',
      password: 'a-test-password',
      confirm_password: 'a-test-password',
      role: 'tenant',
    },
  });
  assert.equal(invalidPhone.status, 400);

  const missingConfirm = await request('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'No Confirm User',
      email: 'no-confirm@example.test',
      phone: '+919876543299',
      password: 'a-test-password',
      role: 'tenant',
    },
  });
  assert.equal(missingConfirm.status, 400);

  const mismatchedConfirm = await register('mismatch@example.test', '+919876543298', 'a-test-password', 'different-password');
  assert.equal(mismatchedConfirm.status, 400);

  const limitedUser = await register('limited@example.test', '+919876543210');
  assert.equal(limitedUser.status, 201);
  assert.equal(limitedUser.body.verification_required, true);

  const limitedCode = await sendCode(limitedUser.body.verification_token, 'email');
  assert.equal(limitedCode.status, 200);
  assert.match(limitedCode.body.development_code, /^\d{6}$/);
  assert.equal((await sendCode(limitedUser.body.verification_token, 'email')).status, 429);

  const wrongCode = limitedCode.body.development_code === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal(
      (await confirmCode(limitedUser.body.verification_token, 'email', wrongCode)).status,
      400
    );
  }
  assert.equal((await confirmCode(limitedUser.body.verification_token, 'email', wrongCode)).status, 429);

  const user = await register('verified@example.test', '+919876543211');
  assert.equal(user.status, 201);
  const blockedLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'verified@example.test', password: 'a-test-password' },
  });
  assert.equal(blockedLogin.status, 403);
  assert.equal(blockedLogin.body.verification_required, true);
  assert.ok(blockedLogin.body.verification_token);

  const verificationToken = blockedLogin.body.verification_token;
  const emailCode = await sendCode(verificationToken, 'email');
  const phoneCode = await sendCode(verificationToken, 'phone');
  assert.match(emailCode.body.development_code, /^\d{6}$/);
  assert.match(phoneCode.body.development_code, /^\d{6}$/);

  const firstContact = await confirmCode(
    verificationToken,
    'email',
    emailCode.body.development_code
  );
  assert.equal(firstContact.status, 200);
  assert.equal(firstContact.body.complete, false);

  const secondContact = await confirmCode(
    verificationToken,
    'phone',
    phoneCode.body.development_code
  );
  assert.equal(secondContact.status, 200);
  assert.equal(secondContact.body.complete, true);
  assert.equal(secondContact.body.user.email_verified, true);
  assert.equal(secondContact.body.user.phone_verified, true);

  const successfulLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'verified@example.test', password: 'a-test-password' },
  });
  assert.equal(successfulLogin.status, 200);
});
