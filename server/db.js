const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR } = require('./storage');

const DB_PATH = path.join(DATA_DIR, 'renttrust.db');
const AUDIT_LOG_PATH = path.join(DATA_DIR, 'audit.log');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function tableExists(name) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
  );
}

function ensureColumn(table, column, definition) {
  const cols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  if (!cols.has(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function mapLegacyStatus(s) {
  const v = String(s || '').toLowerCase();
  if (v === 'verified') return 'verified';
  if (v === 'pending' || v === 'pending_review') return 'pending_review';
  if (v === 'rejected') return 'rejected';
  if (v === 'action_required') return 'action_required';
  return 'not_verified';
}

function initSchema() {
  // ==========================================================
  // Compact 9-Table Academic + Production Schema:
  // 1. users                   (accounts, roles, auth challenges JSON, prefs)
  // 2. verifications           (tenant/owner KYC & owner ownership proof)
  // 3. properties              (listings, availability, separate prop tier)
  // 4. bookings                (visit/tenancy booking requests & history)
  // 5. tenancy_proofs          (rental proof submissions & admin review)
  // 6. reviews                 (property/owner reviews & moderation)
  // 7. subscriptions_payments  (Standard/Premium plans & payment records)
  // 8. notifications           (user notifications & read/unread status)
  // 9. favourites              (tenant saved properties)
  // ==========================================================

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('tenant', 'owner', 'admin')),
      verification_status TEXT NOT NULL DEFAULT 'not_verified',
      verification_note TEXT,
      rejection_reason TEXT,
      verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      verified_at TEXT,
      occupation TEXT,
      organization TEXT,
      current_address TEXT,
      profile_photo_url TEXT,
      subscription_plan TEXT NOT NULL DEFAULT 'standard',
      notification_prefs_json TEXT NOT NULL DEFAULT '{}',
      pending_email TEXT,
      pending_phone TEXT,
      auth_challenges_json TEXT NOT NULL DEFAULT '{}',
      email_verified INTEGER NOT NULL DEFAULT 1,
      phone_verified INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
  `);

  // Migrate existing users table columns safely
  ensureColumn('users', 'rejection_reason', 'TEXT');
  ensureColumn('users', 'verified_by', 'INTEGER');
  ensureColumn('users', 'verified_at', 'TEXT');
  ensureColumn('users', 'organization', 'TEXT');
  ensureColumn('users', 'current_address', 'TEXT');
  ensureColumn('users', 'profile_photo_url', 'TEXT');
  ensureColumn('users', 'subscription_plan', "TEXT NOT NULL DEFAULT 'standard'");
  ensureColumn('users', 'notification_prefs_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('users', 'pending_email', 'TEXT');
  ensureColumn('users', 'pending_phone', 'TEXT');
  ensureColumn('users', 'auth_challenges_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'phone_verified', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'updated_at', 'TEXT');

  // If an existing legacy users table enforces the old CHECK constraint on verification_status,
  // rebuild it safely with the updated schema while preserving every user row and id.
  const usersSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (usersSqlRow && /verification_status[\s\S]*unsubmitted/.test(String(usersSqlRow.sql || ''))) {
    const legacyUsers = db.prepare('SELECT * FROM users').all();
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('DROP TABLE users;');
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('tenant', 'owner', 'admin')),
        verification_status TEXT NOT NULL DEFAULT 'not_verified',
        verification_note TEXT,
        rejection_reason TEXT,
        verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        verified_at TEXT,
        occupation TEXT,
        organization TEXT,
        current_address TEXT,
        profile_photo_url TEXT,
        subscription_plan TEXT NOT NULL DEFAULT 'standard',
        notification_prefs_json TEXT NOT NULL DEFAULT '{}',
        pending_email TEXT,
        pending_phone TEXT,
        auth_challenges_json TEXT NOT NULL DEFAULT '{}',
        email_verified INTEGER NOT NULL DEFAULT 1,
        phone_verified INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT
      );
    `);
    const insUser = db.prepare(`
      INSERT INTO users (
        id, name, email, phone, password_hash, role,
        verification_status, verification_note, rejection_reason, verified_by, verified_at,
        occupation, organization, current_address, profile_photo_url,
        subscription_plan, notification_prefs_json, pending_email, pending_phone,
        auth_challenges_json, email_verified, phone_verified, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const u of legacyUsers) {
      const createdAt = u.created_at || new Date().toISOString();
      insUser.run(
        u.id,
        u.name,
        u.email,
        u.phone || null,
        u.password_hash,
        u.role,
        mapLegacyStatus(u.verification_status),
        u.verification_note || null,
        u.rejection_reason || null,
        u.verified_by || null,
        u.verified_at || null,
        u.occupation || null,
        u.organization || null,
        u.current_address || null,
        u.profile_photo_url || null,
        u.subscription_plan || 'standard',
        u.notification_prefs_json || '{}',
        u.pending_email || null,
        u.pending_phone || null,
        u.auth_challenges_json || '{}',
        u.email_verified ?? 1,
        u.phone_verified ?? 1,
        u.is_active ?? 1,
        createdAt,
        u.updated_at || createdAt
      );
    }
    db.exec('PRAGMA foreign_keys = ON;');
  } else {
    // Normalize any legacy user verification statuses
    db.exec(`
      UPDATE users SET verification_status = 'not_verified' WHERE verification_status = 'unsubmitted';
      UPDATE users SET verification_status = 'pending_review' WHERE verification_status = 'pending';
    `);
  }
  db.exec('UPDATE users SET updated_at = created_at WHERE updated_at IS NULL;');

  db.exec(`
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

    CREATE TABLE IF NOT EXISTS verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'tenant' CHECK(role IN ('tenant', 'owner')),
      verification_kind TEXT NOT NULL DEFAULT 'identity' CHECK(verification_kind IN ('identity', 'ownership')),
      property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
      legal_name TEXT,
      email TEXT,
      phone TEXT,
      occupation TEXT,
      organization TEXT,
      current_address TEXT,
      property_address TEXT,
      doc_type TEXT NOT NULL,
      doc_number_masked TEXT,
      doc_number_encrypted TEXT,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      profile_photo_filename TEXT,
      profile_photo_mime TEXT,
      selfie_filename TEXT,
      selfie_mime TEXT,
      address_proof_filename TEXT,
      address_proof_mime TEXT,
      ownership_doc_filename TEXT,
      ownership_doc_mime TEXT,
      authorization_doc_filename TEXT,
      authorization_doc_mime TEXT,
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('not_verified', 'pending_review', 'verified', 'rejected', 'action_required')),
      admin_remarks TEXT,
      rejection_reason TEXT,
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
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

    CREATE TABLE IF NOT EXISTS tenancy_proofs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      proof_type TEXT NOT NULL DEFAULT 'rental_agreement',
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review', 'verified', 'rejected', 'action_required')),
      admin_remarks TEXT,
      rejection_reason TEXT,
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
      tenancy_proof_id INTEGER REFERENCES tenancy_proofs(id) ON DELETE SET NULL,
      target_type TEXT NOT NULL DEFAULT 'property' CHECK(target_type IN ('property', 'owner')),
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      owner_rating INTEGER CHECK(owner_rating IS NULL OR (owner_rating >= 1 AND owner_rating <= 5)),
      title TEXT NOT NULL,
      comment TEXT NOT NULL,
      owner_review TEXT,
      moderation_status TEXT NOT NULL DEFAULT 'published' CHECK(moderation_status IN ('pending', 'published', 'rejected')),
      admin_note TEXT,
      is_verified_stay INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      record_type TEXT NOT NULL CHECK(record_type IN ('subscription', 'payment')),
      plan_name TEXT,
      billing_cycle TEXT,
      subscription_status TEXT,
      amount_inr INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      payment_method TEXT,
      payment_status TEXT NOT NULL DEFAULT 'paid' CHECK(payment_status IN ('pending', 'paid', 'failed', 'refunded')),
      transaction_ref TEXT,
      receipt_number TEXT,
      description TEXT,
      valid_until TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'system' CHECK(type IN ('verification', 'booking', 'review', 'payment', 'system')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favourites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY(user_id, property_id)
    );
  `);

  // Ensure reviews columns exist on upgraded DBs
  ensureColumn('reviews', 'booking_id', 'INTEGER');
  ensureColumn('reviews', 'owner_id', 'INTEGER');
  ensureColumn('reviews', 'tenancy_proof_id', 'INTEGER');
  ensureColumn('reviews', 'target_type', "TEXT NOT NULL DEFAULT 'property'");
  ensureColumn('reviews', 'owner_rating', 'INTEGER');
  ensureColumn('reviews', 'owner_review', 'TEXT');
  ensureColumn('reviews', 'moderation_status', "TEXT NOT NULL DEFAULT 'published'");
  ensureColumn('reviews', 'admin_note', 'TEXT');

  // Backfill ERD foreign key links on existing review rows
  db.exec(`
    UPDATE reviews
    SET owner_id = (SELECT p.owner_id FROM properties p WHERE p.id = reviews.property_id)
    WHERE owner_id IS NULL;
    UPDATE reviews
    SET tenancy_proof_id = (
      SELECT tp.id FROM tenancy_proofs tp
      WHERE tp.property_id = reviews.property_id AND tp.tenant_id = reviews.tenant_id AND tp.status = 'verified'
      ORDER BY tp.id DESC LIMIT 1
    )
    WHERE tenancy_proof_id IS NULL;
  `);

  // One-time non-destructive migrations from legacy tables into the 9-table schema
  if (tableExists('tenant_documents')) {
    const legacyDocs = db.prepare(`
      SELECT d.*, u.name AS u_name, u.email AS u_email, u.phone AS u_phone, u.role AS u_role, u.occupation AS u_occ
      FROM tenant_documents d
      LEFT JOIN users u ON u.id = d.user_id
    `).all();
    const existingVerifCount = db.prepare('SELECT COUNT(*) AS c FROM verifications').get().c;
    if (existingVerifCount === 0 && legacyDocs.length > 0) {
      const ins = db.prepare(`
        INSERT INTO verifications (
          user_id, role, verification_kind, legal_name, email, phone, occupation,
          doc_type, doc_number_masked, original_filename, stored_filename, mime_type, size_bytes,
          status, admin_remarks, reviewed_by, reviewed_at, submitted_at
        ) VALUES (?, ?, 'identity', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const d of legacyDocs) {
        ins.run(
          d.user_id,
          d.u_role === 'owner' ? 'owner' : 'tenant',
          d.u_name || '',
          d.u_email || '',
          d.u_phone || '',
          d.u_occ || '',
          d.doc_type === 'college_id' ? 'voter_id' : d.doc_type,
          d.doc_number_masked || '',
          d.original_filename,
          d.stored_filename,
          d.mime_type,
          d.size_bytes || 0,
          mapLegacyStatus(d.status),
          d.admin_note || '',
          d.reviewed_by || null,
          d.reviewed_at || null,
          d.uploaded_at || new Date().toISOString()
        );
      }
    }
    db.exec('DROP TABLE tenant_documents;');
  }

  if (tableExists('rental_requests')) {
    const legacyReqs = db.prepare('SELECT * FROM rental_requests').all();
    const existingBookingsCount = db.prepare('SELECT COUNT(*) AS c FROM bookings').get().c;
    if (existingBookingsCount === 0 && legacyReqs.length > 0) {
      const ins = db.prepare(`
        INSERT INTO bookings (id, property_id, tenant_id, request_type, move_in_date, duration_months, message, status, owner_note, decided_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of legacyReqs) {
        ins.run(
          r.id,
          r.property_id,
          r.tenant_id,
          r.request_type,
          r.move_in_date,
          r.duration_months,
          r.message,
          r.status,
          r.owner_note,
          r.decided_at,
          r.created_at
        );
      }
    }
    // Rebuild reviews if it still holds FK to rental_requests
    const revSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'reviews'").get();
    if (revSql && String(revSql.sql).includes('rental_requests')) {
      const oldReviews = db.prepare('SELECT * FROM reviews').all();
      db.exec('PRAGMA foreign_keys = OFF;');
      db.exec('DROP TABLE reviews;');
      db.exec(`
        CREATE TABLE reviews (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
          owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
          tenancy_proof_id INTEGER REFERENCES tenancy_proofs(id) ON DELETE SET NULL,
          target_type TEXT NOT NULL DEFAULT 'property' CHECK(target_type IN ('property', 'owner')),
          rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
          owner_rating INTEGER CHECK(owner_rating IS NULL OR (owner_rating >= 1 AND owner_rating <= 5)),
          title TEXT NOT NULL,
          comment TEXT NOT NULL,
          owner_review TEXT,
          moderation_status TEXT NOT NULL DEFAULT 'published' CHECK(moderation_status IN ('pending', 'published', 'rejected')),
          admin_note TEXT,
          is_verified_stay INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
      `);
      const insRev = db.prepare(`
        INSERT INTO reviews (id, property_id, owner_id, tenant_id, booking_id, tenancy_proof_id, target_type, rating, owner_rating, title, comment, owner_review, moderation_status, is_verified_stay, created_at)
        VALUES (?, ?, (SELECT owner_id FROM properties WHERE id = ?), ?, ?, NULL, 'property', ?, NULL, ?, ?, NULL, 'published', ?, ?)
      `);
      for (const rv of oldReviews) {
        insRev.run(rv.id, rv.property_id, rv.property_id, rv.tenant_id, rv.request_id || rv.booking_id || null, rv.rating, rv.title, rv.comment, rv.is_verified_stay ?? 1, rv.created_at);
      }
      db.exec('PRAGMA foreign_keys = ON;');
    }
    db.exec('DROP TABLE rental_requests;');
  }

  if (tableExists('saved_properties')) {
    const legacySaved = db.prepare('SELECT * FROM saved_properties').all();
    const ins = db.prepare('INSERT OR IGNORE INTO favourites (user_id, property_id, created_at) VALUES (?, ?, ?)');
    for (const s of legacySaved) {
      ins.run(s.user_id, s.property_id, s.created_at || new Date().toISOString());
    }
    db.exec('DROP TABLE saved_properties;');
  }

  // Export legacy audit_logs rows into audit.log JSONL file before dropping auxiliary tables
  if (tableExists('audit_logs')) {
    try {
      const oldLogs = db.prepare('SELECT a.*, u.name AS actor_name, u.role AS actor_role FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id ASC').all();
      if (oldLogs.length > 0 && !fs.existsSync(AUDIT_LOG_PATH)) {
        const lines = oldLogs.map((l) => JSON.stringify({
          id: l.id,
          actor_id: l.actor_id,
          actor_name: l.actor_name || 'System',
          actor_role: l.actor_role || '',
          action: l.action,
          entity_type: l.entity_type,
          entity_id: l.entity_id,
          details: l.details || '',
          created_at: l.created_at,
        }));
        fs.writeFileSync(AUDIT_LOG_PATH, lines.join('\n') + '\n', 'utf8');
      }
    } catch {}
    db.exec('DROP TABLE audit_logs;');
  }

  // Drop obsolete OTP auxiliary tables (challenges now live securely in users.auth_challenges_json)
  ['contact_verification_codes', 'contact_verification_rate_limits', 'password_reset_codes', 'password_reset_rate_limits'].forEach((t) => {
    if (tableExists(t)) db.exec(`DROP TABLE ${t};`);
  });

  // Indexes for performance
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_properties_locality ON properties(locality);
    CREATE INDEX IF NOT EXISTS idx_properties_tier ON properties(verification_tier);
    CREATE INDEX IF NOT EXISTS idx_verifications_user ON verifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_verifications_status ON verifications(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_property ON bookings(property_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_tenant ON bookings(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_proofs_tenant ON tenancy_proofs(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_property ON reviews(property_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_owner ON reviews(owner_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_proof ON reviews(tenancy_proof_id);
    CREATE INDEX IF NOT EXISTS idx_payments_user ON subscriptions_payments(user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
  `);
}

function logAudit(actorId, action, entityType, entityId, details) {
  try {
    let actorName = 'System';
    let actorRole = '';
    if (actorId) {
      const u = db.prepare('SELECT name, role FROM users WHERE id = ?').get(actorId);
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

function createNotification(userId, type, title, message, link = '') {
  if (!userId) return;
  try {
    const u = db.prepare('SELECT notification_prefs_json FROM users WHERE id = ?').get(userId);
    if (!u) return;
    let prefs = {};
    try { prefs = JSON.parse(u.notification_prefs_json || '{}'); } catch {}
    if (prefs[type] === false) return;

    const validTypes = new Set(['verification', 'booking', 'review', 'payment', 'system']);
    const safeType = validTypes.has(type) ? type : 'system';
    db.prepare(`
      INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(userId, safeType, String(title).slice(0, 120), String(message).slice(0, 500), link, new Date().toISOString());
  } catch (err) {
    console.error('Notification error:', err.message);
  }
}

// Helpers for compact per-user OTP challenge storage inside users.auth_challenges_json
function getAuthChallenges(userId) {
  const row = db.prepare('SELECT auth_challenges_json FROM users WHERE id = ?').get(userId);
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.auth_challenges_json || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function setAuthChallenges(userId, challenges) {
  db.prepare('UPDATE users SET auth_challenges_json = ? WHERE id = ?').run(JSON.stringify(challenges || {}), userId);
}

initSchema();

module.exports = {
  db,
  logAudit,
  getRecentAuditLogs,
  createNotification,
  getAuthChallenges,
  setAuthChallenges,
};
