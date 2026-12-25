const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startTestServer } = require('./helpers/mysql-test-env');

let env, baseUrl;
const STRONG_PW = 'StrongPass@123';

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
  env = await startTestServer('contact');
  baseUrl = env.baseUrl;
});

after(async () => {
  if (env) await env.cleanup();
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
