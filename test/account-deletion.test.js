const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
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
let databasePath;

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

async function request(pathname, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

async function login(email, password) {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(result.status, 200);
  return result.body.token;
}

function query(sql, ...params) {
  const db = new DatabaseSync(databasePath);
  try {
    return db.prepare(sql).all(...params);
  } finally {
    db.close();
  }
}

before(async () => {
  dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'renttrust-account-deletion-'));
  port = await getAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  databasePath = path.join(dataDirectory, 'data', 'renttrust.db');
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      RENTTRUST_SECRET: crypto.randomBytes(32).toString('hex'),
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
  if (server && server.exitCode === null) server.kill('SIGTERM');
  if (dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test('requires authentication, password, and exact email confirmation', async () => {
  assert.equal((await request('/api/auth/account', { method: 'DELETE' })).status, 401);
  const token = await login('tenant@renttrust.in', 'Tenant@123');
  assert.equal((await request('/api/auth/account', {
    method: 'DELETE',
    token,
    body: { confirmation: 'tenant@renttrust.in' },
  })).status, 400);
  assert.equal((await request('/api/auth/account', {
    method: 'DELETE',
    token,
    body: { confirmation: 'tenant@renttrust.in', password: 'wrong-password' },
  })).status, 401);
  assert.equal((await request('/api/auth/account', {
    method: 'DELETE',
    token,
    body: { confirmation: 'wrong@example.test', password: 'Tenant@123' },
  })).status, 400);

  const admin = await request('/api/auth/admin-login', {
    method: 'POST',
    body: { email: 'admin@renttrust.in', password: 'Admin@123' },
  });
  assert.equal(admin.status, 200);
  assert.equal((await request('/api/auth/account', {
    method: 'DELETE',
    token: admin.body.token,
    body: { confirmation: 'admin@renttrust.in', password: 'Admin@123' },
  })).status, 403);
});

test('tenant account deletion removes the user and cascaded records', async () => {
  const token = await login('tenant@renttrust.in', 'Tenant@123');
  const user = query('SELECT id FROM users WHERE email = ?', 'tenant@renttrust.in')[0];
  assert.ok(user);
  const document = query('SELECT stored_filename FROM tenant_documents WHERE user_id = ?', user.id)[0];
  assert.ok(document);
  const documentPath = path.join(dataDirectory, 'uploads', 'documents', document.stored_filename);
  assert.equal(fs.existsSync(documentPath), true);
  assert.equal((await request('/api/auth/account', {
    method: 'DELETE',
    token,
    body: { confirmation: 'tenant@renttrust.in', password: 'Tenant@123' },
  })).status, 200);

  assert.equal(query('SELECT id FROM users WHERE id = ?', user.id).length, 0);
  for (const table of ['tenant_documents', 'rental_requests', 'reviews', 'saved_properties']) {
    const column = table === 'saved_properties' ? 'user_id' : table === 'tenant_documents' ? 'user_id' : 'tenant_id';
    assert.equal(query(`SELECT * FROM ${table} WHERE ${column} = ?`, user.id).length, 0, `${table} should cascade`);
  }
  assert.equal(fs.existsSync(documentPath), false);
  assert.equal((await request('/api/auth/me', { token })).body.user, null);
});

test('deleting a single property preserves its owner; deleting an owner cascades all their listings', async () => {
  const propertyOwnerToken = await login('snehal.owner@renttrust.in', 'Owner@123');
  const beforeProperties = query(
    `SELECT id FROM properties WHERE owner_id = (SELECT id FROM users WHERE email = ?)`,
    'snehal.owner@renttrust.in'
  );
  assert.ok(beforeProperties.length > 1);
  assert.equal((await request(`/api/owner/properties/${beforeProperties[0].id}`, {
    method: 'DELETE',
    token: propertyOwnerToken,
  })).status, 200);
  assert.equal(query('SELECT id FROM users WHERE email = ?', 'snehal.owner@renttrust.in').length, 1);
  assert.equal(query('SELECT id FROM properties WHERE id = ?', beforeProperties[0].id).length, 0);

  const ownerId = query('SELECT id FROM users WHERE email = ?', 'owner@renttrust.in')[0].id;
  const ownerProperties = query('SELECT id FROM properties WHERE owner_id = ?', ownerId);
  assert.ok(ownerProperties.length > 0);
  const ownerToken = await login('owner@renttrust.in', 'Owner@123');
  assert.equal((await request('/api/auth/account', {
    method: 'DELETE',
    token: ownerToken,
    body: { confirmation: 'owner@renttrust.in', password: 'Owner@123' },
  })).status, 200);
  assert.equal(query('SELECT id FROM users WHERE id = ?', ownerId).length, 0);
  assert.equal(query('SELECT id FROM properties WHERE owner_id = ?', ownerId).length, 0);
  for (const property of ownerProperties) {
    assert.equal(query('SELECT id FROM rental_requests WHERE property_id = ?', property.id).length, 0);
    assert.equal(query('SELECT id FROM reviews WHERE property_id = ?', property.id).length, 0);
  }
});
