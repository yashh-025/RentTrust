const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');

const contactVerification = require('../server/contact-verification');

const originalFetch = global.fetch;
const originalEnv = { ...process.env };

afterEach(() => {
  global.fetch = originalFetch;
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

test('getPhoneChannel honors PHONE_OTP_CHANNEL and auto-detects WhatsApp config', () => {
  delete process.env.PHONE_OTP_CHANNEL;
  delete process.env.TWILIO_WHATSAPP_FROM;
  delete process.env.WHATSAPP_CLOUD_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  assert.equal(contactVerification.getPhoneChannel(), 'sms');

  process.env.TWILIO_WHATSAPP_FROM = 'whatsapp:+14155238886';
  assert.equal(contactVerification.getPhoneChannel(), 'whatsapp');

  process.env.PHONE_OTP_CHANNEL = 'sms';
  assert.equal(contactVerification.getPhoneChannel(), 'sms');

  process.env.PHONE_OTP_CHANNEL = 'whatsapp';
  assert.equal(contactVerification.getPhoneChannel(), 'whatsapp');
});

test('deliverCode sends Twilio WhatsApp message with whatsapp: prefix', async () => {
  process.env.NODE_ENV = 'test';
  process.env.RENTTRUST_DEV_OTP = 'false';
  process.env.PHONE_OTP_CHANNEL = 'whatsapp';
  process.env.TWILIO_ACCOUNT_SID = 'AC123456';
  process.env.TWILIO_AUTH_TOKEN = 'secret-token';
  process.env.TWILIO_WHATSAPP_FROM = '+14155238886';
  delete process.env.WHATSAPP_PROVIDER;
  delete process.env.WHATSAPP_CLOUD_TOKEN;

  let captured = null;
  global.fetch = async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 201 };
  };

  await contactVerification.deliverCode('phone', '+919876543210', '654321');
  assert.equal(captured.url, 'https://api.twilio.com/2010-04-01/Accounts/AC123456/Messages.json');
  assert.equal(captured.options.method, 'POST');
  const body = new URLSearchParams(captured.options.body);
  assert.equal(body.get('To'), 'whatsapp:+919876543210');
  assert.equal(body.get('From'), 'whatsapp:+14155238886');
  assert.match(body.get('Body'), /654321/);
});

test('deliverCode sends Meta WhatsApp Cloud API text and template messages', async () => {
  process.env.NODE_ENV = 'test';
  process.env.RENTTRUST_DEV_OTP = 'false';
  process.env.PHONE_OTP_CHANNEL = 'whatsapp';
  process.env.WHATSAPP_PROVIDER = 'meta';
  process.env.WHATSAPP_CLOUD_TOKEN = 'meta-test-token';
  process.env.WHATSAPP_PHONE_NUMBER_ID = '99887766';
  delete process.env.WHATSAPP_TEMPLATE_NAME;

  let captured = null;
  global.fetch = async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200 };
  };

  await contactVerification.deliverCode('phone', '+919876543210', '112233');
  assert.equal(captured.url, 'https://graph.facebook.com/v21.0/99887766/messages');
  assert.equal(captured.options.headers.Authorization, 'Bearer meta-test-token');
  const textPayload = JSON.parse(captured.options.body);
  assert.equal(textPayload.to, '919876543210');
  assert.equal(textPayload.type, 'text');
  assert.match(textPayload.text.body, /112233/);

  process.env.WHATSAPP_TEMPLATE_NAME = 'renttrust_otp';
  await contactVerification.deliverCode('phone', '+919876543210', '445566');
  const tplPayload = JSON.parse(captured.options.body);
  assert.equal(tplPayload.type, 'template');
  assert.equal(tplPayload.template.name, 'renttrust_otp');
  assert.equal(tplPayload.template.components[0].parameters[0].text, '445566');
});
