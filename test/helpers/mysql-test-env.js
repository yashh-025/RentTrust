const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const mysql = require('mysql2/promise');

const ROOT_DIR = path.resolve(__dirname, '..', '..');

async function getAvailablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((e) => (e ? reject(e) : resolve())));
  return port;
}

function getTestMysqlConfig(dbName) {
  return {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
    database: dbName,
  };
}

async function startTestServer(prefix) {
  const dbName = `renttrust_test_${prefix}_${crypto.randomBytes(4).toString('hex')}`;
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), `renttrust-${prefix}-`));
  const port = await getAvailablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dbConfig = getTestMysqlConfig(dbName);

  const server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      BCRYPT_ROUNDS: '10',
      DB_HOST: dbConfig.host,
      DB_PORT: String(dbConfig.port),
      DB_USER: dbConfig.user,
      DB_PASSWORD: dbConfig.password,
      DB_NAME: dbName,
      RENTTRUST_SECRET: crypto.randomBytes(32).toString('hex'),
      RENTTRUST_DEV_OTP: 'true',
      PHONE_OTP_CHANNEL: 'whatsapp',
      RENTTRUST_DATA_DIR: path.join(dataDirectory, 'data'),
      RENTTRUST_UPLOAD_DIR: path.join(dataDirectory, 'uploads'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  server.stderr.on('data', (chunk) => { stderrBuf += chunk.toString(); });

  const deadline = Date.now() + 25000;
  let ready = false;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      fs.rmSync(dataDirectory, { recursive: true, force: true });
      throw new Error(`Test server exited (${server.exitCode}): ${stderrBuf.trim()}`);
    }
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!ready) {
    server.kill('SIGTERM');
    fs.rmSync(dataDirectory, { recursive: true, force: true });
    throw new Error(`Test server timed out waiting for MySQL 8. ${stderrBuf.trim()}`);
  }

  return {
    server,
    port,
    baseUrl,
    dbName,
    dbConfig,
    dataDirectory,
    async cleanup() {
      if (server && server.exitCode === null) {
        await new Promise((resolve) => {
          server.once('exit', resolve);
          server.kill('SIGTERM');
          setTimeout(resolve, 3000);
        });
      }
      try {
        const conn = await mysql.createConnection({
          host: dbConfig.host,
          port: dbConfig.port,
          user: dbConfig.user,
          password: dbConfig.password,
        });
        await conn.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
        await conn.end();
      } catch (err) {
        console.error('Cleanup failed for test DB', dbName, err.message);
      }
      if (dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
    },
  };
}

module.exports = { startTestServer, getTestMysqlConfig };
