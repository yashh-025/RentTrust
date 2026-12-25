const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { DATA_DIR } = require('./storage');

const AUDIT_LOG_PATH = path.join(DATA_DIR, 'audit.log');
const SCHEMA_SQL_PATH = path.resolve(__dirname, '..', 'Backend', 'database', 'renttrust.sql');

const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || 'renttrust_db',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
  connectionLimit: Math.max(2, Number(process.env.DB_CONNECTION_LIMIT || 10)),
  waitForConnections: true,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  timezone: 'Z',
  charset: 'utf8mb4',
  multipleStatements: false,
  connectTimeout: Number(process.env.DB_CONNECT_TIMEOUT_MS || 10000),
  ...(String(process.env.DB_SSL || '').toLowerCase() === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
};

const SAFE_DB_IDENTIFIER = /^[A-Za-z0-9_]+$/;
if (!SAFE_DB_IDENTIFIER.test(DB_CONFIG.database)) {
  throw new Error(`Invalid DB_NAME "${DB_CONFIG.database}". Use only letters, numbers, and underscores.`);
}

let pool = null;

function getPool() {
  if (!pool) {
    pool = mysql.createPool(DB_CONFIG);
  }
  return pool;
}

function toSqlDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,3})?$/.test(value)) {
    return value;
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 23).replace('T', ' ');
}

function normalizeError(err) {
  const code = err && err.code;
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ETIMEDOUT' || code === 'PROTOCOL_CONNECTION_LOST' || code === 'ECONNRESET') {
    return `Cannot connect to MySQL 8 at ${DB_CONFIG.host}:${DB_CONFIG.port} (${code}). Start the MySQL80 service and check DB_HOST/DB_PORT in .env.`;
  }
  if (code === 'ER_ACCESS_DENIED_ERROR') {
    return `MySQL access denied for user "${DB_CONFIG.user}" at ${DB_CONFIG.host}:${DB_CONFIG.port}. Check DB_USER and DB_PASSWORD in .env.`;
  }
  if (code === 'ER_BAD_DB_ERROR') {
    return `MySQL database "${DB_CONFIG.database}" does not exist. Import Backend/database/renttrust.sql first.`;
  }
  if (err && (err.errno === 3734 || code === 'ER_FK_COLUMN_NOT_NULL' || code === 'ER_FK_INCOMPATIBLE_COLUMNS' || /Missing column .* for constraint/i.test(String(err.message || '')))) {
    return `${err.message} — This usually means "${DB_CONFIG.database}" still contains an older schema (e.g. users.user_id instead of users.id). Back up the existing database first before running Backend/database/renttrust.sql.`;
  }
  return err ? err.message : 'Unknown MySQL database error.';
}

function parseSqlStatements(sqlText) {
  const cleaned = sqlText
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  return cleaned
    .split(';')
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0);
}

async function query(sql, params = [], conn = null) {
  const executor = conn || getPool();
  const [rows] = await executor.execute(sql, params);
  return rows;
}

async function queryOne(sql, params = [], conn = null) {
  const rows = await query(sql, params, conn);
  return rows[0] || null;
}

async function execute(sql, params = [], conn = null) {
  const executor = conn || getPool();
  const [result] = await executor.execute(sql, params);
  return result;
}

async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn({
      query: (sql, params = []) => query(sql, params, conn),
      queryOne: (sql, params = []) => queryOne(sql, params, conn),
      execute: (sql, params = []) => execute(sql, params, conn),
      connection: conn,
    });
    await conn.commit();
    return out;
  } catch (err) {
    try { await conn.rollback(); } catch {}
    throw err;
  } finally {
    conn.release();
  }
}

const EXPECTED_SCHEMA = {
  users: {
    pk: ['id'],
    keyColumns: ['id', 'verified_by', 'name', 'email', 'password_hash', 'role', 'verification_status', 'notification_prefs_json', 'auth_challenges_json', 'created_at', 'updated_at'],
    intUnsignedCols: ['id', 'verified_by'],
  },
  properties: {
    pk: ['id'],
    keyColumns: ['id', 'owner_id', 'title', 'slug', 'locality', 'availability', 'verification_tier', 'rent_monthly', 'amenities_json', 'created_at', 'updated_at'],
    intUnsignedCols: ['id', 'owner_id'],
  },
  verifications: {
    pk: ['id'],
    keyColumns: ['id', 'user_id', 'role', 'verification_kind', 'property_id', 'doc_type', 'stored_filename', 'status', 'reviewed_by', 'submitted_at'],
    intUnsignedCols: ['id', 'user_id', 'property_id', 'reviewed_by'],
  },
  bookings: {
    pk: ['id'],
    keyColumns: ['id', 'property_id', 'tenant_id', 'request_type', 'status', 'created_at'],
    intUnsignedCols: ['id', 'property_id', 'tenant_id'],
  },
  tenancy_proofs: {
    pk: ['id'],
    keyColumns: ['id', 'booking_id', 'property_id', 'tenant_id', 'stored_filename', 'status', 'reviewed_by', 'submitted_at'],
    intUnsignedCols: ['id', 'booking_id', 'property_id', 'tenant_id', 'reviewed_by'],
  },
  reviews: {
    pk: ['id'],
    keyColumns: ['id', 'property_id', 'owner_id', 'tenant_id', 'booking_id', 'tenancy_proof_id', 'target_type', 'rating', 'owner_rating', 'title', 'comment', 'owner_review', 'moderation_status', 'created_at'],
    intUnsignedCols: ['id', 'property_id', 'owner_id', 'tenant_id', 'booking_id', 'tenancy_proof_id'],
  },
  subscriptions_payments: {
    pk: ['id'],
    keyColumns: ['id', 'user_id', 'record_type', 'amount_inr', 'payment_status', 'created_at'],
    intUnsignedCols: ['id', 'user_id'],
  },
  notifications: {
    pk: ['id'],
    keyColumns: ['id', 'user_id', 'type', 'title', 'message', 'is_read', 'created_at'],
    intUnsignedCols: ['id', 'user_id'],
  },
  favourites: {
    pk: ['user_id', 'property_id'],
    keyColumns: ['user_id', 'property_id', 'created_at'],
    intUnsignedCols: ['user_id', 'property_id'],
  },
};

async function validateExistingSchema(conn) {
  const [existingTableRows] = await conn.query(
    `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'`,
    [DB_CONFIG.database]
  );
  const existingTables = new Set(existingTableRows.map((r) => String(r.TABLE_NAME || r.table_name).toLowerCase()));
  if (existingTables.size === 0) return;

  const issues = [];
  for (const [tableName, spec] of Object.entries(EXPECTED_SCHEMA)) {
    if (!existingTables.has(tableName)) continue;

    const [colRows] = await conn.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE, DATA_TYPE, IS_NULLABLE
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
      [DB_CONFIG.database, tableName]
    );
    const colMap = new Map();
    for (const r of colRows) {
      const name = String(r.COLUMN_NAME || r.column_name).toLowerCase();
      colMap.set(name, {
        columnType: String(r.COLUMN_TYPE || r.column_type).toLowerCase(),
        dataType: String(r.DATA_TYPE || r.data_type).toLowerCase(),
      });
    }

    const [pkRows] = await conn.query(
      `SELECT COLUMN_NAME
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY'
       ORDER BY ORDINAL_POSITION`,
      [DB_CONFIG.database, tableName]
    );
    const actualPk = pkRows.map((r) => String(r.COLUMN_NAME || r.column_name).toLowerCase());
    if (actualPk.join(',') !== spec.pk.join(',')) {
      issues.push(
        `Table "${tableName}" has PRIMARY KEY (${actualPk.join(', ') || 'none'}), expected (${spec.pk.join(', ')}).`
      );
    }

    const missingCols = spec.keyColumns.filter((c) => !colMap.has(c));
    if (missingCols.length > 0) {
      issues.push(`Table "${tableName}" is missing column(s): ${missingCols.join(', ')}.`);
    }

    for (const col of spec.intUnsignedCols) {
      const info = colMap.get(col);
      if (info && (!info.columnType.includes('int') || !info.columnType.includes('unsigned'))) {
        issues.push(`Table "${tableName}.${col}" has type "${info.columnType}", expected "int unsigned" for foreign-key compatibility.`);
      }
    }
  }

  if (issues.length > 0) {
    const legacyExtras = Array.from(existingTables).filter((t) => !EXPECTED_SCHEMA[t]).sort();
    const lines = [
      `Incompatible existing schema detected in MySQL database "${DB_CONFIG.database}".`,
      `No tables were dropped, altered, or deleted.`,
      '',
      'Detected mismatches across the 9 RentTrust tables:',
      ...issues.map((i) => `  - ${i}`),
    ];
    if (legacyExtras.length > 0) {
      lines.push('', `Other non-matching tables currently in "${DB_CONFIG.database}" (${legacyExtras.length}): ${legacyExtras.join(', ')}`);
    }
    lines.push(
      '',
      'Safe fix (no data lost):',
      `  1. Back up "${DB_CONFIG.database}" in MySQL Workbench: Server -> Data Export -> Export to Self-Contained File.`,
      '  2. Do NOT run Backend/database/renttrust.sql on top of an older incompatible schema.',
      '  3. Either restore/clear the old tables only after confirming your backup is safe, then run Backend/database/renttrust.sql so all 9 tables match (users.id, properties.id, etc.).'
    );
    const err = new Error(lines.join('\n'));
    err.code = 'RENTTRUST_SCHEMA_MISMATCH';
    throw err;
  }
}

async function initSchema() {
  if (!fs.existsSync(SCHEMA_SQL_PATH)) {
    throw new Error(`Missing MySQL schema file: ${SCHEMA_SQL_PATH}`);
  }
  const statements = parseSqlStatements(fs.readFileSync(SCHEMA_SQL_PATH, 'utf8'));
  const conn = await getPool().getConnection();
  try {
    // Fail fast & safely before executing any CREATE TABLE if existing tables have an older incompatible schema
    await validateExistingSchema(conn);
    for (const stmt of statements) {
      if (/^(CREATE\s+DATABASE|USE\s+)/i.test(stmt)) continue;
      await conn.query(stmt);
    }
  } finally {
    conn.release();
  }
}

async function connectAndInit({ ensureDatabase = true, initTables = true } = {}) {
  try {
    if (ensureDatabase) {
      const bootstrap = await mysql.createConnection({
        host: DB_CONFIG.host,
        port: DB_CONFIG.port,
        user: DB_CONFIG.user,
        password: DB_CONFIG.password,
        connectTimeout: DB_CONFIG.connectTimeout,
        ...(DB_CONFIG.ssl ? { ssl: DB_CONFIG.ssl } : {}),
      });
      try {
        await bootstrap.query(
          `CREATE DATABASE IF NOT EXISTS \`${DB_CONFIG.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
      } finally {
        await bootstrap.end();
      }
    }

    const ping = await queryOne('SELECT 1 AS ok, DATABASE() AS db_name, VERSION() AS version');
    if (!ping || Number(ping.ok) !== 1) {
      throw new Error('MySQL ping query failed.');
    }

    if (initTables) {
      await initSchema();
    }

    return {
      engine: 'mysql',
      database: ping.db_name || DB_CONFIG.database,
      version: ping.version,
      host: DB_CONFIG.host,
      port: DB_CONFIG.port,
    };
  } catch (err) {
    const wrapped = new Error(normalizeError(err));
    wrapped.code = err && err.code;
    wrapped.cause = err;
    throw wrapped;
  }
}

async function closeDb() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

async function logAudit(actorId, action, entityType, entityId, details) {
  try {
    let actorName = 'System';
    let actorRole = '';
    if (actorId) {
      const u = await queryOne('SELECT name, role FROM users WHERE id = ?', [actorId]);
      if (u) {
        actorName = u.name;
        actorRole = u.role;
      }
    }
    const entry = {
      id: Date.now(),
      actor_id: actorId || null,
      actor_name: actorName,
      actor_role: actorRole,
      action,
      entity_type: entityType,
      entity_id: entityId || null,
      details: details || '',
      created_at: new Date().toISOString(),
    };
    fs.appendFileSync(AUDIT_LOG_PATH, JSON.stringify(entry) + '\n', 'utf8');
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

function getRecentAuditLogs(limit = 60) {
  try {
    if (!fs.existsSync(AUDIT_LOG_PATH)) return [];
    const lines = fs.readFileSync(AUDIT_LOG_PATH, 'utf8').trim().split('\n').filter(Boolean);
    return lines
      .slice(-limit)
      .reverse()
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function createNotification(userId, type, title, message, link = '') {
  if (!userId) return;
  try {
    const u = await queryOne('SELECT notification_prefs_json FROM users WHERE id = ?', [userId]);
    if (!u) return;
    let prefs = {};
    try { prefs = JSON.parse(u.notification_prefs_json || '{}'); } catch {}
    if (prefs[type] === false) return;

    const validTypes = new Set(['verification', 'booking', 'review', 'payment', 'system']);
    const safeType = validTypes.has(type) ? type : 'system';
    await execute(
      `INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
      [userId, safeType, String(title).slice(0, 160), String(message).slice(0, 2000), link, toSqlDate(new Date())]
    );
  } catch (err) {
    console.error('Notification error:', err.message);
  }
}

// Per-user OTP challenge storage inside users.auth_challenges_json
async function getAuthChallenges(userId) {
  const row = await queryOne('SELECT auth_challenges_json FROM users WHERE id = ?', [userId]);
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.auth_challenges_json || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function setAuthChallenges(userId, challenges) {
  await execute(
    'UPDATE users SET auth_challenges_json = ?, updated_at = ? WHERE id = ?',
    [JSON.stringify(challenges || {}), toSqlDate(new Date()), userId]
  );
}

module.exports = {
  DB_CONFIG,
  SCHEMA_SQL_PATH,
  EXPECTED_SCHEMA,
  getPool,
  query,
  queryOne,
  execute,
  withTransaction,
  validateExistingSchema,
  connectAndInit,
  initSchema,
  closeDb,
  toSqlDate,
  normalizeError,
  logAudit,
  getRecentAuditLogs,
  createNotification,
  getAuthChallenges,
  setAuthChallenges,
};
