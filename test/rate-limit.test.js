const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { afterEach, test } = require('node:test');
const express = require('express');
const {
  createRateLimiter,
  loginLimiter,
  adminLoginLimiter,
  registerLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  passwordResetRequestLimiter,
  passwordResetConfirmLimiter,
} = require('../server/rate-limit');

const ALL_LIMITERS = [
  loginLimiter,
  adminLoginLimiter,
  registerLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  passwordResetRequestLimiter,
  passwordResetConfirmLimiter,
];

afterEach(() => {
  for (const limiter of ALL_LIMITERS) limiter.reset();
});

async function withApp(configure, run) {
  const app = express();
  app.use(express.json());
  configure(app);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('applies separate rate limits to login, admin login, registration, OTP, and password reset routes without limiting other routes', async () => {
  await withApp((app) => {
    app.post('/api/auth/login', loginLimiter, (_, res) => res.json({ ok: true }));
    app.post('/api/auth/admin-login', adminLoginLimiter, (_, res) => res.json({ ok: true }));
    app.post('/api/auth/register', registerLimiter, (_, res) => res.json({ ok: true }));
    app.post('/api/auth/verify/send', otpSendLimiter, (_, res) => res.json({ ok: true }));
    app.post('/api/auth/verify/confirm', otpVerifyLimiter, (_, res) => res.json({ ok: true }));
    app.post('/api/auth/forgot-password/send', passwordResetRequestLimiter, (_, res) => res.json({ ok: true }));
    app.post('/api/auth/forgot-password/verify', passwordResetConfirmLimiter, (_, res) => res.json({ ok: true }));
    app.post('/api/auth/forgot-password/confirm', passwordResetConfirmLimiter, (_, res) => res.json({ ok: true }));
    app.get('/api/health', (_, res) => res.json({ ok: true }));
    app.get('/api/properties', (_, res) => res.json({ properties: [] }));
  }, async (baseUrl) => {
    const cases = [
      ['/api/auth/login', loginLimiter.limit, 'login'],
      ['/api/auth/admin-login', adminLoginLimiter.limit, 'administrator login'],
      ['/api/auth/register', registerLimiter.limit, 'registration'],
      ['/api/auth/verify/send', otpSendLimiter.limit, 'OTP requests'],
      ['/api/auth/verify/confirm', otpVerifyLimiter.limit, 'OTP verification'],
      ['/api/auth/forgot-password/send', passwordResetRequestLimiter.limit, 'password reset requests'],
      ['/api/auth/forgot-password/confirm', passwordResetConfirmLimiter.limit, 'password reset confirmation'],
    ];

    for (const [route, max, expectedText] of cases) {
      for (let i = 1; i <= max; i += 1) {
        const res = await fetch(`${baseUrl}${route}`, { method: 'POST' });
        assert.equal(res.status, 200, `${route} request #${i}/${max} should pass`);
        assert.equal(res.headers.get('ratelimit-limit'), String(max));
        assert.equal(res.headers.get('ratelimit-remaining'), String(max - i));
      }

      const blocked = await fetch(`${baseUrl}${route}`, { method: 'POST' });
      assert.equal(blocked.status, 429, `${route} request #${max + 1} should return 429`);
      assert.equal(blocked.headers.get('ratelimit-remaining'), '0');
      assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
      const body = await blocked.json();
      assert.equal(body.code, 'RATE_LIMIT_EXCEEDED');
      assert.ok(body.retry_after_seconds >= 1);
      assert.match(body.error.toLowerCase(), new RegExp(expectedText.toLowerCase()));
    }

    // Password reset /verify shares the confirm bucket
    const blockedVerify = await fetch(`${baseUrl}/api/auth/forgot-password/verify`, { method: 'POST' });
    assert.equal(blockedVerify.status, 429);

    // Non-auth routes remain completely unaffected even after all auth limiters are exhausted
    assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/properties`)).status, 200);
  });
});

test('limits are isolated per client key and reset after the window expires', async () => {
  const shortLimiter = createRateLimiter({
    name: 'short-test',
    windowMs: 120,
    max: 2,
    message: 'Too many test requests.',
    keyGenerator: (req) => req.headers['x-test-client'] || 'default',
  });

  try {
    await withApp((app) => {
      app.post('/limited', shortLimiter, (_, res) => res.json({ ok: true }));
    }, async (baseUrl) => {
      const hit = (client) => fetch(`${baseUrl}/limited`, {
        method: 'POST',
        headers: { 'x-test-client': client },
      });

      assert.equal((await hit('client-a')).status, 200);
      assert.equal((await hit('client-a')).status, 200);
      assert.equal((await hit('client-a')).status, 429);

      // Different client is unaffected
      assert.equal((await hit('client-b')).status, 200);

      // After window elapses, client-a is allowed again
      await new Promise((r) => setTimeout(r, 150));
      assert.equal((await hit('client-a')).status, 200);
    });
  } finally {
    shortLimiter.close();
  }
});

test('auth route modules wire all required rate limiters', () => {
  const root = path.resolve(__dirname, '..');
  const indexSrc = fs.readFileSync(path.join(root, 'server', 'index.js'), 'utf8');
  const verifySrc = fs.readFileSync(path.join(root, 'server', 'contact-verification.js'), 'utf8');
  const resetSrc = fs.readFileSync(path.join(root, 'server', 'password-reset.js'), 'utf8');

  assert.match(indexSrc, /app\.post\('\/api\/auth\/register',\s*registerLimiter,/);
  assert.match(indexSrc, /app\.post\('\/api\/auth\/login',\s*loginLimiter,/);
  assert.match(indexSrc, /app\.post\('\/api\/auth\/admin-login',\s*adminLoginLimiter,/);
  assert.match(indexSrc, /app\.post\('\/api\/auth\/contact-change\/send',\s*requireAuth,\s*otpSendLimiter,/);
  assert.match(indexSrc, /app\.post\('\/api\/auth\/contact-change\/confirm',\s*requireAuth,\s*otpVerifyLimiter,/);
  assert.match(verifySrc, /router\.post\('\/send',\s*otpSendLimiter,/);
  assert.match(verifySrc, /router\.post\('\/confirm',\s*otpVerifyLimiter,/);
  assert.match(resetSrc, /router\.post\('\/send',\s*passwordResetRequestLimiter,/);
  assert.match(resetSrc, /router\.post\('\/verify',\s*passwordResetConfirmLimiter,/);
  assert.match(resetSrc, /router\.post\('\/confirm',\s*passwordResetConfirmLimiter,/);
});
