const express = require('express');
const { query, queryOne, execute, toSqlDate, logAudit, createNotification } = require('./db');
const {
  hashPassword,
  validatePasswordStrength,
  normalizeIndianPhone,
  signToken,
  verifyToken,
} = require('./auth');
const contactVerification = require('./contact-verification');
const { passwordResetRequestLimiter, passwordResetConfirmLimiter } = require('./rate-limit');

const router = express.Router();
const GENERIC_SEND_MESSAGE = 'If an account matches those details, a 6-digit reset code has been sent.';
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

async function findUserByIdentifier(rawIdentifier) {
  const value = String(rawIdentifier || '').trim();
  if (!value) return null;

  if (value.includes('@')) {
    const email = value.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    return (await queryOne('SELECT * FROM users WHERE LOWER(email) = ? AND is_active = 1', [email])) || null;
  }

  const normalizedPhone = normalizeIndianPhone(value);
  if (!normalizedPhone) return null;
  const allUsers = await query('SELECT * FROM users WHERE is_active = 1');
  return allUsers.find((u) => normalizeIndianPhone(u.phone) === normalizedPhone) || null;
}

// Step 1: Send 6-digit OTP to registered email or mobile/WhatsApp (supports Tenant, Owner, AND Admin)
router.post('/send', passwordResetRequestLimiter, asyncRoute(async (req, res) => {
  const rawIdentifier = String(req.body?.identifier || req.body?.email || '').trim();
  const channel = String(req.body?.channel || '').trim().toLowerCase();
  const expectedRole = String(req.body?.role || '').trim().toLowerCase();

  if (!rawIdentifier) {
    return res.status(400).json({ error: 'Enter your registered email address or Indian mobile number.' });
  }
  if (!['email', 'phone'].includes(channel)) {
    return res.status(400).json({ error: 'Choose email or WhatsApp/SMS recovery.' });
  }

  const user = await findUserByIdentifier(rawIdentifier);
  const phoneChannel = contactVerification.getPhoneChannel();

  // Do NOT reveal whether the account exists or belongs to a different role
  if (!user || (expectedRole && ['tenant', 'owner', 'admin'].includes(expectedRole) && user.role !== expectedRole)) {
    return res.json({ message: GENERIC_SEND_MESSAGE, phone_channel: phoneChannel });
  }

  const destination = channel === 'email' ? user.email : (normalizeIndianPhone(user.phone) || user.phone);
  if (!destination) {
    return res.json({ message: GENERIC_SEND_MESSAGE, phone_channel: phoneChannel });
  }

  const issued = await contactVerification.issueChallenge(user.id, `reset_${channel}`, destination);
  if (!issued.ok) {
    return res.status(issued.status).json({ error: issued.error });
  }

  try {
    const delivery = await contactVerification.deliverCode(channel, destination, issued.code);
    const channelLabel = channel === 'email'
      ? 'email'
      : (phoneChannel === 'whatsapp' ? 'WhatsApp' : 'phone');
    await logAudit(user.id, 'PASSWORD_RESET_REQUEST', 'user', user.id, `Reset code requested for ${user.role} via ${channelLabel}.`);
    return res.json({
      message: `If an account matches those details, a reset code was sent to your ${channelLabel}.`,
      phone_channel: phoneChannel,
      ...(delivery.development_code ? { development_code: delivery.development_code } : {}),
    });
  } catch (error) {
    console.error('Password reset code delivery failed:', error.message);
    return res.status(503).json({
      error: 'Could not send reset code. Check your configured email/WhatsApp/SMS delivery service and try again.',
    });
  }
}));

// Step 2a: Verify OTP and exchange for a short-lived 10-min single-use reset_token
router.post('/verify', passwordResetConfirmLimiter, asyncRoute(async (req, res) => {
  const rawIdentifier = String(req.body?.identifier || req.body?.email || '').trim();
  const channel = String(req.body?.channel || '').trim().toLowerCase();
  const code = String(req.body?.code || '').trim();

  if (!rawIdentifier || !['email', 'phone'].includes(channel) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Enter your email/mobile and the 6-digit reset code.' });
  }

  const user = await findUserByIdentifier(rawIdentifier);
  if (!user) {
    return res.status(400).json({ error: 'Invalid or expired reset code.' });
  }

  const check = await contactVerification.verifyChallenge(user.id, `reset_${channel}`, code);
  if (!check.ok) {
    return res.status(check.status).json({ error: check.error });
  }

  const resetToken = signToken(
    { uid: user.id, role: user.role, purpose: 'password-reset', pwd_fp: user.password_hash.slice(-12) },
    RESET_TOKEN_TTL_MS
  );
  return res.json({ ok: true, reset_token: resetToken, message: 'Code verified. Set your new password.' });
}));

// Step 2/3: Confirm OTP (or short-lived reset_token) and set strong new password
router.post('/confirm', passwordResetConfirmLimiter, asyncRoute(async (req, res) => {
  const {
    identifier,
    email,
    channel,
    code,
    reset_token,
    new_password,
    confirm_password,
    role: expectedRole,
  } = req.body || {};

  const strength = validatePasswordStrength(new_password);
  if (!strength.valid) {
    return res.status(400).json({ error: strength.error });
  }
  if (typeof confirm_password !== 'string' || !confirm_password) {
    return res.status(400).json({ error: 'Please confirm your new password.' });
  }
  if (new_password !== confirm_password) {
    return res.status(400).json({ error: 'New password and confirmation do not match.' });
  }

  let user = null;

  if (reset_token) {
    const payload = verifyToken(reset_token);
    if (!payload || payload.purpose !== 'password-reset' || !Number.isInteger(payload.uid)) {
      return res.status(401).json({ error: 'Your password reset session expired. Please request a new code.' });
    }
    user = await queryOne('SELECT * FROM users WHERE id = ? AND is_active = 1', [payload.uid]);
    if (!user || (payload.pwd_fp && user.password_hash.slice(-12) !== payload.pwd_fp)) {
      return res.status(401).json({ error: 'This reset token has already been used or expired.' });
    }
  } else {
    const rawIdentifier = String(identifier || email || '').trim();
    const ch = String(channel || '').trim().toLowerCase();
    if (!rawIdentifier || !['email', 'phone'].includes(ch) || !/^\d{6}$/.test(String(code || ''))) {
      return res.status(400).json({ error: 'Enter your registered email/mobile, channel, and 6-digit reset code.' });
    }
    user = await findUserByIdentifier(rawIdentifier);
    if (!user || (expectedRole && ['tenant', 'owner', 'admin'].includes(expectedRole) && user.role !== expectedRole)) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }
    const check = await contactVerification.verifyChallenge(user.id, `reset_${ch}`, code);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }
  }

  await execute(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
    [hashPassword(new_password), toSqlDate(new Date()), user.id]
  );
  await createNotification(
    user.id,
    'system',
    'Password updated',
    'Your RentTrust account password was reset successfully.',
    user.role === 'admin' ? '#/admin' : user.role === 'owner' ? '#/owner/settings' : '#/dashboard/settings'
  );
  await logAudit(user.id, 'PASSWORD_RESET_COMPLETE', 'user', user.id, `Password reset completed for ${user.role}.`);

  return res.json({
    ok: true,
    message: 'Password reset successful! You can now log in with your new password.',
  });
}));

module.exports = router;
