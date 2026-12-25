const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function parsePositiveInt(rawValue, fallback) {
  const num = Number.parseInt(String(rawValue ?? ''), 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function defaultKeyGenerator(req) {
  return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

/**
 * Creates a lightweight Express-compatible fixed-window rate limiter.
 * Zero external dependencies — compatible with Express 4.x and Node.js 22+.
 * Sets standard RateLimit-* headers and Retry-After on HTTP 429 responses.
 */
function createRateLimiter({
  name = 'auth',
  windowMs = DEFAULT_WINDOW_MS,
  max = 10,
  message = 'Too many requests. Please try again later.',
  code = 'RATE_LIMIT_EXCEEDED',
  keyGenerator = defaultKeyGenerator,
} = {}) {
  const hits = new Map();
  const safeWindowMs = parsePositiveInt(windowMs, DEFAULT_WINDOW_MS);
  const safeMax = parsePositiveInt(max, 10);

  // Periodically prune expired windows so memory stays bounded without blocking shutdown
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  }, Math.max(safeWindowMs, 60 * 1000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  function middleware(req, res, next) {
    const now = Date.now();
    const key = `${name}:${keyGenerator(req)}`;
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + safeWindowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, safeMax - entry.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(safeMax));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSeconds));

    if (entry.count > safeMax) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: message,
        code,
        retry_after_seconds: retryAfterSeconds,
      });
    }

    return next();
  }

  middleware.reset = () => hits.clear();
  middleware.close = () => clearInterval(cleanupTimer);
  middleware.limit = safeMax;
  middleware.windowMs = safeWindowMs;
  return middleware;
}

const loginLimiter = createRateLimiter({
  name: 'login',
  windowMs: parsePositiveInt(process.env.RATE_LIMIT_LOGIN_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.RATE_LIMIT_LOGIN_MAX, 10),
  message: 'Too many login attempts. Please wait before trying again.',
});

const adminLoginLimiter = createRateLimiter({
  name: 'admin-login',
  windowMs: parsePositiveInt(process.env.RATE_LIMIT_ADMIN_LOGIN_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.RATE_LIMIT_ADMIN_LOGIN_MAX, 5),
  message: 'Too many administrator login attempts. Please wait before trying again.',
});

const registerLimiter = createRateLimiter({
  name: 'register',
  windowMs: parsePositiveInt(process.env.RATE_LIMIT_REGISTER_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.RATE_LIMIT_REGISTER_MAX, 10),
  message: 'Too many registration attempts. Please wait before trying again.',
});

const otpSendLimiter = createRateLimiter({
  name: 'otp-send',
  windowMs: parsePositiveInt(process.env.RATE_LIMIT_OTP_SEND_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.RATE_LIMIT_OTP_SEND_MAX, 10),
  message: 'Too many OTP requests. Please wait before requesting another code.',
});

const otpVerifyLimiter = createRateLimiter({
  name: 'otp-verify',
  windowMs: parsePositiveInt(process.env.RATE_LIMIT_OTP_VERIFY_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.RATE_LIMIT_OTP_VERIFY_MAX, 15),
  message: 'Too many OTP verification attempts. Please wait before trying again.',
});

const passwordResetRequestLimiter = createRateLimiter({
  name: 'password-reset-request',
  windowMs: parsePositiveInt(process.env.RATE_LIMIT_RESET_REQUEST_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.RATE_LIMIT_RESET_REQUEST_MAX, 6),
  message: 'Too many password reset requests. Please wait before requesting another code.',
});

const passwordResetConfirmLimiter = createRateLimiter({
  name: 'password-reset-confirm',
  windowMs: parsePositiveInt(process.env.RATE_LIMIT_RESET_CONFIRM_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.RATE_LIMIT_RESET_CONFIRM_MAX, 10),
  message: 'Too many password reset confirmation attempts. Please wait before trying again.',
});

module.exports = {
  createRateLimiter,
  loginLimiter,
  adminLoginLimiter,
  registerLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  passwordResetRequestLimiter,
  passwordResetConfirmLimiter,
};
