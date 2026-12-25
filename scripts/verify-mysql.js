/*
 * Verifies the live MySQL 8 database (renttrust_db), schema tables,
 * row counts, bcrypt password hashes, foreign-key integrity, and
 * confirms the server refuses to fall back to SQLite when MySQL is unreachable.
 *
 * Run on Windows PowerShell: npm run verify:mysql
 */
const { spawn } = require('node:child_process');
const path = require('node:path');
const mysql = require('mysql2/promise');

const EXPECTED_TABLES = [
  'bookings',
  'favourites',
  'notifications',
  'properties',
  'reviews',
  'subscriptions_payments',
  'tenancy_proofs',
  'users',
  'verifications',
];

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
    const missing = EXPECTED_TABLES.filter((t) => !tables.includes(t));
    if (missing.length) {
      throw new Error(`Missing expected table(s): ${missing.join(', ')}. Import Backend/database/renttrust.sql.`);
    }
    console.log('PASS: All 9 RentTrust tables exist.');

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

    const [[fkProps]] = await conn.query(
      'SELECT COUNT(*) AS orphans FROM properties p LEFT JOIN users u ON u.id = p.owner_id WHERE u.id IS NULL'
    );
    const [[fkBookings]] = await conn.query(
      'SELECT COUNT(*) AS orphans FROM bookings b LEFT JOIN properties p ON p.id = b.property_id LEFT JOIN users u ON u.id = b.tenant_id WHERE p.id IS NULL OR u.id IS NULL'
    );
    const [[fkReviews]] = await conn.query(
      'SELECT COUNT(*) AS orphans FROM reviews r LEFT JOIN properties p ON p.id = r.property_id LEFT JOIN users u ON u.id = r.tenant_id WHERE p.id IS NULL OR u.id IS NULL'
    );
    const totalOrphans = Number(fkProps.orphans) + Number(fkBookings.orphans) + Number(fkReviews.orphans);
    if (totalOrphans > 0) {
      throw new Error(`Foreign key orphan records detected: ${totalOrphans}`);
    }
    console.log('PASS: Foreign key integrity check passed (0 orphans).');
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
