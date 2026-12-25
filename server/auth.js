const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const BCRYPT_ROUNDS = Math.max(10, Math.min(14, Number(process.env.BCRYPT_ROUNDS || 12)));

const TOKEN_SECRET = process.env.RENTTRUST_SECRET || (
  process.env.NODE_ENV === 'production'
    ? ''
    : crypto.createHash('sha256').update('renttrust-local-dev-secret-v1').digest('hex')
);

if (TOKEN_SECRET.length < 32) {
  throw new Error('RENTTRUST_SECRET must be set to at least 32 characters in production.');
}

const ENC_KEY = crypto.createHash('sha256').update(`enc:${TOKEN_SECRET}`).digest();
const COOKIE_NAME = 'rt_session';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function isBcryptHash(storedHash) {
  return typeof storedHash === 'string' && /^\$2[aby]\$\d{2}\$/.test(storedHash);
}

function hashPassword(password) {
  return bcrypt.hashSync(String(password), BCRYPT_ROUNDS);
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  if (isBcryptHash(storedHash)) {
    return bcrypt.compareSync(String(password), storedHash);
  }
  // Safely verify legacy SQLite scrypt hashes (salt:hex) so migrated accounts keep working
  // and get upgraded transparently to bcrypt on successful login.
  if (!storedHash.includes(':')) return false;
  try {
    const [salt, originalHex] = storedHash.split(':');
    const derived = crypto.scryptSync(String(password), salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

function needsPasswordRehash(storedHash) {
  if (!isBcryptHash(storedHash)) return true;
  try {
    return bcrypt.getRounds(storedHash) < BCRYPT_ROUNDS;
  } catch {
    return true;
  }
}

function validatePasswordStrength(password) {
  const s = typeof password === 'string' ? password : '';
  const errors = [];
  if (s.length < 8) errors.push('at least 8 characters');
  if (!/[A-Z]/.test(s)) errors.push('one uppercase letter');
  if (!/[a-z]/.test(s)) errors.push('one lowercase letter');
  if (!/[0-9]/.test(s)) errors.push('one number');
  if (!/[^A-Za-z0-9]/.test(s)) errors.push('one special character');
  return {
    valid: errors.length === 0,
    error: errors.length ? `Password must contain ${errors.join(', ')}.` : '',
  };
}

function normalizeIndianPhone(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  let digits = '';
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    digits = cleaned.slice(3);
  } else if (/^91[6-9]\d{9}$/.test(cleaned)) {
    digits = cleaned.slice(2);
  } else if (/^0[6-9]\d{9}$/.test(cleaned)) {
    digits = cleaned.slice(1);
  } else if (/^[6-9]\d{9}$/.test(cleaned)) {
    digits = cleaned;
  } else {
    return null;
  }
  return `+91${digits}`;
}

function encryptSensitive(plainText) {
  const value = String(plainText || '').trim();
  if (!value) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptSensitive(cipherText) {
  if (!cipherText || !String(cipherText).includes('.')) return '';
  try {
    const [ivB64, tagB64, encB64] = String(cipherText).split('.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function maskIdNumber(docType, raw) {
  const clean = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return '';
  const last4 = clean.slice(-4);
  if (docType === 'aadhaar') {
    return `XXXX-XXXX-${last4}`;
  }
  const maskedLen = Math.max(4, clean.length - 4);
  return `${'X'.repeat(Math.min(maskedLen, 8))}${last4}`;
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString('base64url');
}

function base64UrlDecode(value) {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function signToken(payload, ttlMs = TOKEN_TTL_MS) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify({
    ...payload,
    iat: Date.now(),
    exp: Date.now() + ttlMs,
  }));
  const signature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const DEFAULT_NOTIF_PREFS = {
  verification: true,
  booking: true,
  review: true,
  payment: true,
  system: true,
};

function parseNotifPrefs(jsonStr) {
  try {
    const parsed = JSON.parse(jsonStr || '{}');
    return { ...DEFAULT_NOTIF_PREFS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_NOTIF_PREFS };
  }
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    verification_status: normalizeVerificationStatus(user.verification_status),
    verification_note: user.verification_note || '',
    rejection_reason: user.rejection_reason || '',
    verified_at: user.verified_at || null,
    email_verified: Boolean(user.email_verified),
    phone_verified: Boolean(user.phone_verified),
    occupation: user.occupation || '',
    organization: user.organization || '',
    current_address: user.current_address || '',
    profile_photo_url: user.profile_photo_url || '',
    subscription_plan: user.subscription_plan || 'standard',
    notification_prefs: parseNotifPrefs(user.notification_prefs_json),
    pending_email: user.pending_email || '',
    pending_phone: user.pending_phone || '',
    is_active: Boolean(user.is_active),
    created_at: user.created_at,
    updated_at: user.updated_at || user.created_at,
  };
}

function normalizeVerificationStatus(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'verified') return 'verified';
  if (s === 'pending' || s === 'pending_review') return 'pending_review';
  if (s === 'rejected') return 'rejected';
  if (s === 'action_required') return 'action_required';
  return 'not_verified';
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: TOKEN_TTL_MS,
    path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  return null;
}

module.exports = {
  COOKIE_NAME,
  TOKEN_SECRET,
  DEFAULT_NOTIF_PREFS,
  hashPassword,
  verifyPassword,
  isBcryptHash,
  needsPasswordRehash,
  validatePasswordStrength,
  normalizeIndianPhone,
  normalizeVerificationStatus,
  encryptSensitive,
  decryptSensitive,
  maskIdNumber,
  parseNotifPrefs,
  signToken,
  verifyToken,
  sanitizeUser,
  setSessionCookie,
  clearSessionCookie,
  extractToken,
};
