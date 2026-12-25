const crypto = require('crypto');
const express = require('express');
const { db, logAudit } = require('./db');
const {
  sanitizeUser,
  setSessionCookie,
  signToken,
  verifyToken,
} = require('./auth');

const router = express.Router();
const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_DELAY_MS = 60 * 1000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;
const OTP_SECRET = process.env.RENTTRUST_SECRET || 'renttrust-local-dev-secret-v1';

function hashCode(code) {
  return crypto.createHmac('sha256', OTP_SECRET).update(code).digest('hex');
}

function getVerificationUser(req, res) {
  const payload = verifyToken((req.body || {}).verification_token);
  if (!payload || payload.purpose !== 'contact-verification' || !Number.isInteger(payload.uid)) {
    res.status(401).json({ error: 'Your verification session expired. Please register again.' });
    return null;
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.uid);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return null;
  }
  if (!user.is_active) {
    res.status(403).json({ error: 'This account has been deactivated.' });
    return null;
  }
  return user;
}

function getPhoneChannel() {
  const configured = String(process.env.PHONE_OTP_CHANNEL || '').trim().toLowerCase();
  if (configured === 'whatsapp') return 'whatsapp';
  if (configured === 'sms') return 'sms';
  if (process.env.TWILIO_WHATSAPP_FROM || (process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID)) {
    return 'whatsapp';
  }
  return 'sms';
}

function toWhatsAppAddress(value) {
  const trimmed = String(value || '').trim();
  return trimmed.startsWith('whatsapp:') ? trimmed : `whatsapp:${trimmed}`;
}

async function deliverWhatsAppCode(destination, code) {
  const providerPref = String(process.env.WHATSAPP_PROVIDER || '').trim().toLowerCase();
  const hasTwilioWhatsApp = Boolean(
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_WHATSAPP_FROM
  );
  const hasMetaWhatsApp = Boolean(
    process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );

  const useMeta = providerPref === 'meta' || (!providerPref && !hasTwilioWhatsApp && hasMetaWhatsApp);

  if (useMeta) {
    const token = process.env.WHATSAPP_CLOUD_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const templateName = String(process.env.WHATSAPP_TEMPLATE_NAME || '').trim();
    const templateLang = String(process.env.WHATSAPP_TEMPLATE_LANG || 'en_US').trim();
    if (!token || !phoneNumberId) {
      throw new Error('Meta WhatsApp Cloud API is not configured.');
    }

    const toDigits = String(destination).replace(/\D/g, '');
    const payload = templateName
      ? {
          messaging_product: 'whatsapp',
          to: toDigits,
          type: 'template',
          template: {
            name: templateName,
            language: { code: templateLang },
            components: [
              {
                type: 'body',
                parameters: [{ type: 'text', text: code }],
              },
              {
                type: 'button',
                sub_type: 'url',
                index: '0',
                parameters: [{ type: 'text', text: code }],
              },
            ],
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: toDigits,
          type: 'text',
          text: {
            body: `Your RentTrust verification code is ${code}. It expires in 10 minutes.`,
          },
        };

    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );
    if (!response.ok) {
      throw new Error(`WhatsApp Cloud API delivery failed with status ${response.status}.`);
    }
    return {};
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (!accountSid || !authToken || !from) {
    throw new Error('WhatsApp verification is not configured.');
  }

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        To: toWhatsAppAddress(destination),
        From: toWhatsAppAddress(from),
        Body: `Your RentTrust verification code is ${code}. It expires in 10 minutes.`,
      }),
    }
  );
  if (!response.ok) {
    throw new Error(`Twilio WhatsApp delivery failed with status ${response.status}.`);
  }
  return {};
}

async function deliverCode(channel, destination, code) {
  if (process.env.NODE_ENV !== 'production' && process.env.RENTTRUST_DEV_OTP === 'true') {
    return { development_code: code };
  }

  if (channel === 'email') {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RENTTRUST_EMAIL_FROM;
    if (!apiKey || !from) {
      throw new Error('Email verification is not configured.');
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [destination],
        subject: 'Your RentTrust verification code',
        text: `Your RentTrust verification code is ${code}. It expires in 10 minutes.`,
      }),
    });
    if (!response.ok) {
      throw new Error(`Email delivery failed with status ${response.status}.`);
    }
    return {};
  }

  if (getPhoneChannel() === 'whatsapp') {
    return deliverWhatsAppCode(destination, code);
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!accountSid || !authToken || !from) {
    throw new Error('SMS verification is not configured.');
  }

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        To: destination,
        From: from,
        Body: `Your RentTrust verification code is ${code}. It expires in 10 minutes.`,
      }),
    }
  );
  if (!response.ok) {
    throw new Error(`SMS delivery failed with status ${response.status}.`);
  }
  return {};
}

router.post('/send', async (req, res) => {
  const user = getVerificationUser(req, res);
  if (!user) return;

  const channel = (req.body || {}).channel;
  if (!['email', 'phone'].includes(channel)) {
    return res.status(400).json({ error: 'Choose email or phone verification.' });
  }
  if (user[`${channel}_verified`]) {
    return res.status(409).json({ error: `${channel === 'email' ? 'Email' : 'Phone'} is already verified.` });
  }

  const rateLimit = db.prepare(
    'SELECT window_started_at, sent_count, last_sent_at FROM contact_verification_rate_limits WHERE user_id = ? AND channel = ?'
  ).get(user.id, channel);
  const now = Date.now();
  const windowStartedAt = rateLimit && now - Date.parse(rateLimit.window_started_at) < RATE_WINDOW_MS
    ? rateLimit.window_started_at
    : new Date(now).toISOString();
  const sendsInWindow = rateLimit && windowStartedAt === rateLimit.window_started_at
    ? rateLimit.sent_count
    : 0;
  if (sendsInWindow >= MAX_SENDS_PER_WINDOW) {
    return res.status(429).json({ error: 'You have requested too many codes. Try again in an hour.' });
  }
  if (rateLimit && now - Date.parse(rateLimit.last_sent_at) < RESEND_DELAY_MS) {
    return res.status(429).json({ error: 'Wait 60 seconds before requesting another code.' });
  }

  const destination = channel === 'email' ? user.email : user.phone;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const sentAt = new Date(now);
  db.prepare(`
    INSERT INTO contact_verification_codes (user_id, channel, code_hash, expires_at, attempts)
    VALUES (?, ?, ?, ?, 0)
    ON CONFLICT(user_id, channel) DO UPDATE SET
      code_hash = excluded.code_hash,
      expires_at = excluded.expires_at,
      attempts = 0
  `).run(
    user.id,
    channel,
    hashCode(code),
    new Date(sentAt.getTime() + CODE_TTL_MS).toISOString()
  );
  db.prepare(`
    INSERT INTO contact_verification_rate_limits (user_id, channel, window_started_at, sent_count, last_sent_at)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(user_id, channel) DO UPDATE SET
      window_started_at = excluded.window_started_at,
      sent_count = excluded.sent_count,
      last_sent_at = excluded.last_sent_at
  `).run(
    user.id,
    channel,
    windowStartedAt,
    sentAt.toISOString()
  );

  try {
    const phoneChannel = getPhoneChannel();
    const delivery = await deliverCode(channel, destination, code);
    const channelLabel = channel === 'email'
      ? 'email'
      : (phoneChannel === 'whatsapp' ? 'WhatsApp' : 'phone');
    return res.json({
      message: `Verification code sent to your ${channelLabel}.`,
      phone_channel: phoneChannel,
      ...(delivery.development_code ? { development_code: delivery.development_code } : {}),
    });
  } catch (error) {
    console.error('Verification code delivery failed:', error.message);
    return res.status(503).json({ error: 'Could not send your verification code. Check the configured delivery service and try again later.' });
  }
});

router.post('/confirm', (req, res) => {
  const user = getVerificationUser(req, res);
  if (!user) return;

  const { channel, code } = req.body || {};
  if (!['email', 'phone'].includes(channel) || !/^\d{6}$/.test(String(code || ''))) {
    return res.status(400).json({ error: 'Enter the six-digit verification code.' });
  }
  if (user[`${channel}_verified`]) {
    return res.status(409).json({ error: `${channel === 'email' ? 'Email' : 'Phone'} is already verified.` });
  }

  const challenge = db.prepare(
    'SELECT * FROM contact_verification_codes WHERE user_id = ? AND channel = ?'
  ).get(user.id, channel);
  if (!challenge) {
    return res.status(400).json({ error: 'Request a verification code first.' });
  }
  if (Date.parse(challenge.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM contact_verification_codes WHERE user_id = ? AND channel = ?').run(user.id, channel);
    return res.status(400).json({ error: 'That code expired. Request a new one.' });
  }
  if (challenge.attempts >= MAX_ATTEMPTS) {
    return res.status(429).json({ error: 'Too many incorrect attempts. Request a new code.' });
  }

  const expected = Buffer.from(challenge.code_hash, 'hex');
  const supplied = Buffer.from(hashCode(String(code)), 'hex');
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    db.prepare('UPDATE contact_verification_codes SET attempts = attempts + 1 WHERE user_id = ? AND channel = ?')
      .run(user.id, channel);
    return res.status(400).json({ error: 'That code is not correct.' });
  }

  const column = channel === 'email' ? 'email_verified' : 'phone_verified';
  db.prepare(`UPDATE users SET ${column} = 1 WHERE id = ?`).run(user.id);
  db.prepare('DELETE FROM contact_verification_codes WHERE user_id = ? AND channel = ?')
    .run(user.id, channel);

  const verifiedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  const complete = Boolean(verifiedUser.email_verified && verifiedUser.phone_verified);
  logAudit(user.id, `${channel.toUpperCase()}_VERIFY`, 'user', user.id, `${channel} contact verified.`);

  if (!complete) {
    return res.json({
      complete: false,
      email_verified: Boolean(verifiedUser.email_verified),
      phone_verified: Boolean(verifiedUser.phone_verified),
      message: 'One more contact method must be verified before you can sign in.',
    });
  }

  const token = signToken({ uid: verifiedUser.id, role: verifiedUser.role });
  setSessionCookie(res, token);
  return res.json({
    complete: true,
    user: sanitizeUser(verifiedUser),
    token,
  });
});

router.deliverCode = deliverCode;
router.getPhoneChannel = getPhoneChannel;

module.exports = router;
