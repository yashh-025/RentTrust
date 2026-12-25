const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR } = require('./storage');

const DB_PATH = path.join(DATA_DIR, 'renttrust.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('tenant', 'owner', 'admin')),
      verification_status TEXT NOT NULL DEFAULT 'unsubmitted' CHECK(verification_status IN ('unsubmitted', 'pending', 'verified', 'rejected')),
      verification_note TEXT,
      occupation TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL,
      doc_number_masked TEXT,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'verified', 'rejected')),
      admin_note TEXT,
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      uploaded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      locality TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Pune',
      address TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Rentals', 'Rooms', 'Homes')),
      property_type TEXT NOT NULL,
      furnishing TEXT NOT NULL CHECK(furnishing IN ('Unfurnished', 'Semi-furnished', 'Furnished')),
      rent_monthly INTEGER NOT NULL,
      deposit INTEGER NOT NULL DEFAULT 0,
      area_sqft INTEGER DEFAULT 450,
      bedrooms INTEGER DEFAULT 1,
      bathrooms INTEGER DEFAULT 1,
      floor_info TEXT DEFAULT '2nd of 4 floors',
      preferred_tenant TEXT DEFAULT 'Any',
      availability TEXT NOT NULL DEFAULT 'Available' CHECK(availability IN ('Available', 'Unavailable')),
      verification_tier TEXT NOT NULL DEFAULT 'sample' CHECK(verification_tier IN ('sample', 'pending', 'verified', 'rejected')),
      verification_note TEXT,
      image_url TEXT NOT NULL,
      description TEXT NOT NULL,
      amenities_json TEXT NOT NULL DEFAULT '[]',
      contact_phone TEXT,
      contact_email TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rental_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_type TEXT NOT NULL DEFAULT 'visit' CHECK(request_type IN ('visit', 'tenancy')),
      move_in_date TEXT,
      duration_months INTEGER DEFAULT 11,
      message TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled')),
      owner_note TEXT,
      decided_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_id INTEGER NOT NULL REFERENCES rental_requests(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      title TEXT NOT NULL,
      comment TEXT NOT NULL,
      is_verified_stay INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(property_id, tenant_id)
    );

    CREATE TABLE IF NOT EXISTS saved_properties (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY(user_id, property_id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_properties_locality ON properties(locality);
    CREATE INDEX IF NOT EXISTS idx_properties_tier ON properties(verification_tier);
    CREATE INDEX IF NOT EXISTS idx_requests_property ON rental_requests(property_id);
    CREATE INDEX IF NOT EXISTS idx_requests_tenant ON rental_requests(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_property ON reviews(property_id);
    CREATE INDEX IF NOT EXISTS idx_docs_user ON tenant_documents(user_id);
  `);

  const userColumns = new Set(
    db.prepare('PRAGMA table_info(users)').all().map((column) => column.name)
  );
  if (!userColumns.has('email_verified')) {
    db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1');
  }
  if (!userColumns.has('phone_verified')) {
    db.exec('ALTER TABLE users ADD COLUMN phone_verified INTEGER NOT NULL DEFAULT 1');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS contact_verification_codes (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('email', 'phone')),
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, channel)
    );

    CREATE TABLE IF NOT EXISTS contact_verification_rate_limits (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('email', 'phone')),
      window_started_at TEXT NOT NULL,
      sent_count INTEGER NOT NULL DEFAULT 1,
      last_sent_at TEXT NOT NULL,
      PRIMARY KEY (user_id, channel)
    );
  `);
}

function logAudit(actorId, action, entityType, entityId, details) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(actorId || null, action, entityType, entityId || null, details || '', new Date().toISOString());
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

initSchema();

module.exports = { db, logAudit };
