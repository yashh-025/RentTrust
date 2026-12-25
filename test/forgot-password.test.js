const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startTestServer } = require('./helpers/mysql-test-env');

let env, baseUrl;

async function req(pathname, { method = 'GET', body } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  env = await startTestServer('forgot');
  baseUrl = env.baseUrl;
});

after(async () => {
  if (env) await env.cleanup();
});

test('forgot password works securely for Tenant, Owner, AND Admin via email or mobile/WhatsApp', async () => {
  // Unknown account returns generic 200 with no code (no enumeration)
  const unknown = await req('/api/auth/forgot-password/send', {
    method: 'POST',
    body: { identifier: 'nobody@example.test', channel: 'email', role: 'tenant' },
  });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.development_code, undefined);

  // Tenant recovery via email
  const tSent = await req('/api/auth/forgot-password/send', {
    method: 'POST',
    body: { identifier: 'tenant@renttrust.in', channel: 'email', role: 'tenant' },
  });
  assert.equal(tSent.status, 200);
  assert.match(tSent.body.development_code, /^\d{6}$/);
  assert.equal((await req('/api/auth/forgot-password/send', { method: 'POST', body: { identifier: 'tenant@renttrust.in', channel: 'email', role: 'tenant' } })).status, 429);

  // Weak password & mismatch rejected
  assert.equal((await req('/api/auth/forgot-password/confirm', {
    method: 'POST',
    body: { identifier: 'tenant@renttrust.in', channel: 'email', role: 'tenant', code: tSent.body.development_code, new_password: 'weak', confirm_password: 'weak' },
  })).status, 400);
  assert.equal((await req('/api/auth/forgot-password/confirm', {
    method: 'POST',
    body: { identifier: 'tenant@renttrust.in', channel: 'email', role: 'tenant', code: tSent.body.development_code, new_password: 'NewPassword@123', confirm_password: 'Wrong@123' },
  })).status, 400);

  // Two-step verify -> reset_token -> confirm
  const verifyRes = await req('/api/auth/forgot-password/verify', {
    method: 'POST',
    body: { identifier: 'tenant@renttrust.in', channel: 'email', code: tSent.body.development_code },
  });
  assert.equal(verifyRes.status, 200);
  assert.ok(verifyRes.body.reset_token);

  assert.equal((await req('/api/auth/forgot-password/confirm', {
    method: 'POST',
    body: { reset_token: verifyRes.body.reset_token, new_password: 'NewPassword@123', confirm_password: 'NewPassword@123' },
  })).status, 200);

  // Reused reset_token rejected
  assert.equal((await req('/api/auth/forgot-password/confirm', {
    method: 'POST',
    body: { reset_token: verifyRes.body.reset_token, new_password: 'AgainPassword@123', confirm_password: 'AgainPassword@123' },
  })).status, 401);

  assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: 'tenant@renttrust.in', password: 'Tenant@123', expected_role: 'tenant' } })).status, 401);
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: 'tenant@renttrust.in', password: 'NewPassword@123', expected_role: 'tenant' } })).status, 200);

  // Owner recovery via mobile/WhatsApp
  const oSent = await req('/api/auth/forgot-password/send', {
    method: 'POST',
    body: { identifier: '9822144120', channel: 'phone', role: 'owner' },
  });
  assert.equal(oSent.status, 200);
  assert.equal(oSent.body.phone_channel, 'whatsapp');
  assert.match(oSent.body.development_code, /^\d{6}$/);
  assert.equal((await req('/api/auth/forgot-password/confirm', {
    method: 'POST',
    body: { identifier: '+919822144120', channel: 'phone', role: 'owner', code: oSent.body.development_code, new_password: 'OwnerNew@456', confirm_password: 'OwnerNew@456' },
  })).status, 200);
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: '+919822144120', password: 'OwnerNew@456', expected_role: 'owner' } })).status, 200);

  // Admin recovery via email
  const aSent = await req('/api/auth/forgot-password/send', {
    method: 'POST',
    body: { identifier: 'admin@renttrust.in', channel: 'email', role: 'admin' },
  });
  assert.equal(aSent.status, 200);
  assert.match(aSent.body.development_code, /^\d{6}$/);
  assert.equal((await req('/api/auth/forgot-password/confirm', {
    method: 'POST',
    body: { identifier: 'admin@renttrust.in', channel: 'email', role: 'admin', code: aSent.body.development_code, new_password: 'AdminNew@789', confirm_password: 'AdminNew@789' },
  })).status, 200);
  assert.equal((await req('/api/auth/admin-login', { method: 'POST', body: { identifier: 'admin@renttrust.in', password: 'AdminNew@789' } })).status, 200);
});
