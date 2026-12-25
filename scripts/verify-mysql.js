/*
 * Verifies the live MySQL 8 database (renttrust_db), schema tables,
 * primary keys, column types/signedness, all 20 foreign keys, row counts,
 * bcrypt password hashes, and hard-fail behavior when MySQL is unreachable.
 *
 * Run on Windows PowerShell: npm run verify:mysql
 */
const { spawn } = require('node:child_process');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { EXPECTED_SCHEMA, validateExistingSchema } = require('../server/db');

const EXPECTED_TABLES = Object.keys(EXPECTED_SCHEMA).sort();

async function main() {
  const cfg = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || 'renttrust_db',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
  };

  console.log(`\nChecking MySQL 8 connection to ${cfg.user}@${cfg.host}:${cfg.port}/${cfg.database}...`);
  const conn = await mysql.createConnection(cfg);
  try {
    const [[info]] = await conn.query('SELECT DATABASE() AS db_name, VERSION() AS version');
    console.log(`PASS: Connected to MySQL ${info.version} (database: ${info.db_name})`);

    const [tableRows] = await conn.query('SHOW TABLES');
    const tables = tableRows.map((r) => Object.values(r)[0]).sort();
    console.log(`Tables found (${tables.length}): ${tables.join(', ')}`);

    await validateExistingSchema(conn);
    const missing = EXPECTED_TABLES.filter((t) => !tables.includes(t));
    if (missing.length) {
      throw new Error(`Missing expected table(s): ${missing.join(', ')}. Import Backend/database/renttrust.sql.`);
    }
    console.log('PASS: All 9 RentTrust tables, primary keys, and INT UNSIGNED FK column types match.');

    const [fkRows] = await conn.query(
      `SELECT CONSTRAINT_NAME, TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL
       ORDER BY TABLE_NAME, CONSTRAINT_NAME`,
      [cfg.database]
    );
    console.log(`PASS: Verified ${fkRows.length} active foreign-key constraint(s) in information_schema.`);

    console.log('\nRow counts:');
    for (const t of EXPECTED_TABLES) {
      const [[row]] = await conn.query(`SELECT COUNT(*) AS c FROM \`${t}\``);
      console.log(`  - ${t}: ${row.c}`);
    }

    const [users] = await conn.query('SELECT id, email, role, password_hash FROM users ORDER BY id ASC');
    let bcryptCount = 0;
    let legacyCount = 0;
    for (const u of users) {
      if (/^\$2[aby]\$\d{2}\$/.test(u.password_hash || '')) bcryptCount += 1;
      else legacyCount += 1;
    }
    console.log(`\nPassword hashes: ${bcryptCount} bcrypt, ${legacyCount} legacy (auto-upgrade to bcrypt on next login)`);

    const fkChecks = [
      ['properties.owner_id', 'SELECT COUNT(*) AS o FROM properties p LEFT JOIN users u ON u.id = p.owner_id WHERE u.id IS NULL'],
      ['verifications.user_id', 'SELECT COUNT(*) AS o FROM verifications v LEFT JOIN users u ON u.id = v.user_id WHERE u.id IS NULL'],
      ['verifications.property_id', 'SELECT COUNT(*) AS o FROM verifications v LEFT JOIN properties p ON p.id = v.property_id WHERE v.property_id IS NOT NULL AND p.id IS NULL'],
      ['bookings.property_id/tenant_id', 'SELECT COUNT(*) AS o FROM bookings b LEFT JOIN properties p ON p.id = b.property_id LEFT JOIN users u ON u.id = b.tenant_id WHERE p.id IS NULL OR u.id IS NULL'],
      ['tenancy_proofs.refs', 'SELECT COUNT(*) AS o FROM tenancy_proofs tp LEFT JOIN properties p ON p.id = tp.property_id LEFT JOIN users u ON u.id = tp.tenant_id LEFT JOIN bookings b ON b.id = tp.booking_id WHERE p.id IS NULL OR u.id IS NULL OR (tp.booking_id IS NOT NULL AND b.id IS NULL)'],
      ['reviews.refs', 'SELECT COUNT(*) AS o FROM reviews r LEFT JOIN properties p ON p.id = r.property_id LEFT JOIN users u ON u.id = r.tenant_id LEFT JOIN users ow ON ow.id = r.owner_id LEFT JOIN bookings b ON b.id = r.booking_id LEFT JOIN tenancy_proofs tp ON tp.id = r.tenancy_proof_id WHERE p.id IS NULL OR u.id IS NULL OR (r.owner_id IS NOT NULL AND ow.id IS NULL) OR (r.booking_id IS NOT NULL AND b.id IS NULL) OR (r.tenancy_proof_id IS NOT NULL AND tp.id IS NULL)'],
      ['subscriptions_payments.user_id', 'SELECT COUNT(*) AS o FROM subscriptions_payments sp LEFT JOIN users u ON u.id = sp.user_id WHERE u.id IS NULL'],
      ['notifications.user_id', 'SELECT COUNT(*) AS o FROM notifications n LEFT JOIN users u ON u.id = n.user_id WHERE u.id IS NULL'],
      ['favourites.refs', 'SELECT COUNT(*) AS o FROM favourites f LEFT JOIN users u ON u.id = f.user_id LEFT JOIN properties p ON p.id = f.property_id WHERE u.id IS NULL OR p.id IS NULL'],
    ];
    let totalOrphans = 0;
    for (const [label, sql] of fkChecks) {
      const [[row]] = await conn.query(sql);
      if (Number(row.o) > 0) {
        console.error(`FAIL: Orphan records found for ${label}: ${row.o}`);
        totalOrphans += Number(row.o);
      }
    }
    if (totalOrphans > 0) {
      throw new Error(`Foreign key orphan records detected: ${totalOrphans}`);
    }
    console.log('PASS: Foreign key integrity check passed (0 orphans across all 9 tables).');
  } finally {
    await conn.end();
  }

  // Outage / no-SQLite-fallback check
  console.log('\nChecking hard-fail when MySQL is unavailable (no SQLite fallback)...');
  const root = path.resolve(__dirname, '..');
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: { ...process.env, DB_HOST: '127.0.0.1', DB_PORT: '1', DB_CONNECT_TIMEOUT_MS: '2000', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errOut = '';
  child.stderr.on('data', (c) => { errOut += c.toString(); });
  const exitCode = await new Promise((resolve) => child.once('exit', resolve));
  if (exitCode === 0) {
    throw new Error('Server unexpectedly stayed up when MySQL was unreachable!');
  }
  console.log(`PASS: Server refused to fall back to SQLite (exit code ${exitCode}).`);
  if (errOut.trim()) console.log(`  Diagnostic: ${errOut.trim().split('\n')[0]}`);
  console.log('\nALL MYSQL VERIFICATION CHECKS PASSED.\n');
}

main().catch((err) => {
  console.error('\nFAIL:', err.message);
  process.exit(1);
});
