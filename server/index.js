const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const multer = require('multer');

const { db, logAudit } = require('./db');
const { seed } = require('./seed');
const contactVerificationRoutes = require('./contact-verification');
const {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  sanitizeUser,
  setSessionCookie,
  clearSessionCookie,
  extractToken,
} = require('./auth');

// Ensure upload directories exist
const { ROOT_DIR, DOC_UPLOAD_DIR, PROP_UPLOAD_DIR } = require('./storage');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

// Auto-seed database on first boot
seed();

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/runtime-config.js', (_, res) => {
  res
    .type('application/javascript')
    .set('Cache-Control', 'no-store')
    .send(
      `window.RENTTRUST_DEMO_MODE = ${process.env.NODE_ENV !== 'production'};` +
      `window.RENTTRUST_PHONE_CHANNEL = ${JSON.stringify(contactVerificationRoutes.getPhoneChannel())};`
    );
});

// Public static files & property images (verification docs are NEVER served statically!)
app.use(express.static(PUBLIC_DIR));
app.use('/uploads/properties', express.static(PROP_UPLOAD_DIR));

// Multer storage config
const docStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, DOC_UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
    cb(null, `doc-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const propStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, PROP_UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.jpg';
    cb(null, `prop-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const uploadDoc = multer({
  storage: docStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain']);
    if (!allowed.has(file.mimetype)) {
      return cb(new Error('Only JPG, PNG, WebP, PDF, or TXT files up to 5 MB are allowed.'));
    }
    cb(null, true);
  },
});

const uploadPropImage = multer({
  storage: propStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowed.has(file.mimetype)) {
      return cb(new Error('Only JPG, PNG, or WebP images up to 5 MB are allowed.'));
    }
    cb(null, true);
  },
});

// Helper: parse user session
function attachUser(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  const payload = verifyToken(token);
  if (!payload || !payload.uid) {
    req.user = null;
    return next();
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(payload.uid);
  req.user = user || null;
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Please log in to continue.' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Please log in to continue.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource.' });
    }
    next();
  };
}

app.use(attachUser);

// Helpers
const VALID_LOCALITIES = new Set(['Kothrud', 'Karve Nagar', 'Warje']);
const VALID_CATEGORIES = new Set(['Rentals', 'Rooms', 'Homes']);
const VALID_FURNISHING = new Set(['Unfurnished', 'Semi-furnished', 'Furnished']);
const VALID_PROPERTY_TYPES = new Set(['1RK', 'Room', 'Shared Room', 'Studio', 'PG', '1BHK', '2BHK', '3BHK']);

function safeParseAmenities(jsonStr) {
  try {
    const parsed = JSON.parse(jsonStr || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatProperty(row, viewer, savedSet = new Set(), approvedPropertySet = new Set()) {
  const isOwner = viewer && viewer.id === row.owner_id;
  const isAdmin = viewer && viewer.role === 'admin';
  const isVerifiedTenant = viewer && viewer.role === 'tenant' && viewer.verification_status === 'verified';
  const hasApprovedRequest = approvedPropertySet.has(row.id);

  // Verified listings hide direct owner contact until viewer is a verified tenant, owner, or admin
  const isVerifiedListing = row.verification_tier === 'verified';
  const contactUnlocked = !isVerifiedListing || isOwner || isAdmin || isVerifiedTenant || hasApprovedRequest;

  // Mask phone/email gently for locked verified listings
  const ownerContact = contactUnlocked
    ? {
        phone: row.contact_phone || row.owner_phone || '',
        email: row.contact_email || row.owner_email || '',
        unlocked: true,
      }
    : {
        phone: '+91 ••••• •••••',
        email: 'Verify tenant profile to unlock',
        unlocked: false,
      };

  return {
    id: row.id,
    owner_id: row.owner_id,
    owner_name: row.owner_name || 'RentTrust Owner',
    title: row.title,
    slug: row.slug,
    locality: row.locality,
    city: row.city,
    address: row.address,
    category: row.category,
    property_type: row.property_type,
    furnishing: row.furnishing,
    rent_monthly: row.rent_monthly,
    deposit: row.deposit,
    area_sqft: row.area_sqft,
    bedrooms: row.bedrooms,
    bathrooms: row.bathrooms,
    floor_info: row.floor_info,
    preferred_tenant: row.preferred_tenant,
    availability: row.availability,
    verification_tier: row.verification_tier,
    verification_note: row.verification_note || '',
    image_url: row.image_url,
    description: row.description,
    amenities: safeParseAmenities(row.amenities_json),
    avg_rating: row.avg_rating ? Number(Number(row.avg_rating).toFixed(1)) : null,
    review_count: Number(row.review_count || 0),
    is_saved: savedSet.has(row.id),
    contact: ownerContact,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function getSavedSet(userId) {
  if (!userId) return new Set();
  const rows = db.prepare('SELECT property_id FROM saved_properties WHERE user_id = ?').all(userId);
  return new Set(rows.map((r) => r.property_id));
}

function getApprovedPropertySet(userId) {
  if (!userId) return new Set();
  const rows = db
    .prepare("SELECT property_id FROM rental_requests WHERE tenant_id = ? AND status = 'approved'")
    .all(userId);
  return new Set(rows.map((r) => r.property_id));
}

function slugifyUnique(title) {
  const base = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'listing';
  let slug = base;
  let counter = 1;
  while (db.prepare('SELECT id FROM properties WHERE slug = ?').get(slug)) {
    counter += 1;
    slug = `${base}-${counter}`;
  }
  return slug;
}

// =======================
// Health & Stats
// =======================
app.get('/api/health', (_, res) => {
  res.json({ ok: true, service: 'renttrust-platform', timestamp: new Date().toISOString() });
});

app.get('/api/stats', (_, res) => {
  const totalProperties = db.prepare('SELECT COUNT(*) AS c FROM properties').get().c;
  const sampleCount = db.prepare("SELECT COUNT(*) AS c FROM properties WHERE verification_tier = 'sample'").get().c;
  const verifiedCount = db.prepare("SELECT COUNT(*) AS c FROM properties WHERE verification_tier = 'verified'").get().c;
  const availableCount = db.prepare("SELECT COUNT(*) AS c FROM properties WHERE availability = 'Available'").get().c;
  const verifiedTenants = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'tenant' AND verification_status = 'verified'").get().c;
  const approvedRequests = db.prepare("SELECT COUNT(*) AS c FROM rental_requests WHERE status = 'approved'").get().c;
  const reviewCount = db.prepare('SELECT COUNT(*) AS c FROM reviews').get().c;
  const localities = db
    .prepare('SELECT locality, COUNT(*) AS count FROM properties GROUP BY locality ORDER BY count DESC')
    .all();

  res.json({
    total_properties: totalProperties,
    sample_listings: sampleCount,
    verified_listings: verifiedCount,
    available_listings: availableCount,
    verified_tenants: verifiedTenants,
    approved_requests: approvedRequests,
    protected_reviews: reviewCount,
    localities,
  });
});

// =======================
// Auth Routes
// =======================
app.post('/api/auth/register', (req, res) => {
  const { name, email, phone, password, confirm_password, role, occupation } = req.body || {};

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Full name is required.' });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }
  if (!phone || !/^\+[1-9]\d{7,14}$/.test(String(phone).trim())) {
    return res.status(400).json({ error: 'Enter a phone number in international format, such as +919876543210.' });
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }
  if (typeof confirm_password !== 'string' || !confirm_password) {
    return res.status(400).json({ error: 'Please confirm your password.' });
  }
  if (String(password) !== String(confirm_password)) {
    return res.status(400).json({ error: 'Passwords do not match.' });
  }

  // Strictly block public admin sign-up
  const chosenRole = String(role || 'tenant').toLowerCase();
  if (chosenRole === 'admin') {
    return res.status(403).json({
      error: 'Administrator accounts cannot be created via public sign-up.',
    });
  }
  if (!['tenant', 'owner'].includes(chosenRole)) {
    return res.status(400).json({ error: 'Please choose Tenant or Property Owner.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const normalizedPhone = String(phone).trim();
  const existingPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(normalizedPhone);
  if (existingPhone) {
    return res.status(409).json({ error: 'An account with this phone number already exists.' });
  }

  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, verification_status, verification_note, occupation, is_active, email_verified, phone_verified, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?)
  `).run(
    String(name).trim(),
    normalizedEmail,
    normalizedPhone,
    hashPassword(password),
    chosenRole,
    chosenRole === 'owner' ? 'verified' : 'unsubmitted',
    chosenRole === 'owner' ? 'Owner account active. Submit property documents for verified badge.' : '',
    String(occupation || '').trim(),
    now
  );

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  logAudit(user.id, 'USER_REGISTER', 'user', user.id, `New ${chosenRole} account created: ${normalizedEmail}`);

  const verificationToken = signToken(
    { uid: user.id, role: user.role, purpose: 'contact-verification' },
    15 * 60 * 1000
  );
  res.status(201).json({
    verification_required: true,
    verification_token: verificationToken,
    user: sanitizeUser(user),
  });
});

app.use('/api/auth/verify', contactVerificationRoutes);

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'This account has been deactivated. Contact RentTrust support.' });
  }
  if (!user.email_verified || !user.phone_verified) {
    const verificationToken = signToken(
      { uid: user.id, role: user.role, purpose: 'contact-verification' },
      15 * 60 * 1000
    );
    return res.status(403).json({
      error: 'Verify both your email address and phone number before signing in.',
      verification_required: true,
      verification_token: verificationToken,
      user: sanitizeUser(user),
    });
  }
  if (user.role === 'admin') {
    return res.status(403).json({
      error: 'Administrators must sign in through the dedicated Admin Login portal.',
    });
  }

  const token = signToken({ uid: user.id, role: user.role });
  setSessionCookie(res, token);
  logAudit(user.id, 'USER_LOGIN', 'user', user.id, `${user.role} signed in`);

  res.json({ user: sanitizeUser(user), token });
});

app.post('/api/auth/admin-login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Administrator email and password are required.' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);

  if (!user || user.role !== 'admin' || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid administrator credentials.' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'This administrator account is disabled.' });
  }

  const token = signToken({ uid: user.id, role: user.role });
  setSessionCookie(res, token);
  logAudit(user.id, 'ADMIN_LOGIN', 'user', user.id, 'Administrator signed in via restricted portal.');

  res.json({ user: sanitizeUser(user), token });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.patch('/api/auth/profile', requireAuth, (req, res) => {
  const { name, occupation } = req.body || {};
  const trimmedName = String(name || '').trim();
  if (!trimmedName || trimmedName.length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  }
  const trimmedOccupation = String(occupation || '').trim().slice(0, 120);
  db.prepare('UPDATE users SET name = ?, occupation = ? WHERE id = ?').run(
    trimmedName,
    trimmedOccupation,
    req.user.id
  );
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  logAudit(req.user.id, 'PROFILE_UPDATE', 'user', req.user.id, 'Updated profile details.');
  res.json({ user: sanitizeUser(updated) });
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const { current_password, new_password, confirm_password } = req.body || {};
  if (typeof current_password !== 'string' || !current_password) {
    return res.status(400).json({ error: 'Current password is required.' });
  }
  if (!verifyPassword(current_password, req.user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  if (typeof new_password !== 'string' || new_password.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
  }
  if (typeof confirm_password !== 'string' || new_password !== confirm_password) {
    return res.status(400).json({ error: 'New password and confirmation do not match.' });
  }
  if (current_password === new_password) {
    return res.status(400).json({ error: 'New password must be different from your current password.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(new_password), req.user.id);
  logAudit(req.user.id, 'PASSWORD_CHANGE', 'user', req.user.id, 'Account password updated.');
  res.json({ ok: true });
});

app.delete('/api/auth/account', requireAuth, (req, res) => {
  if (!['tenant', 'owner'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Only tenant and owner accounts can be deleted here.' });
  }

  const { password, confirmation } = req.body || {};
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Enter your password to delete your account.' });
  }
  if (confirmation !== req.user.email) {
    return res.status(400).json({ error: 'Type your account email exactly to confirm deletion.' });
  }
  if (!verifyPassword(password, req.user.password_hash)) {
    return res.status(401).json({ error: 'The password you entered is incorrect.' });
  }

  const documentFiles = db.prepare('SELECT stored_filename FROM tenant_documents WHERE user_id = ?')
    .all(req.user.id)
    .map((row) => ({ directory: DOC_UPLOAD_DIR, filename: row.stored_filename }));
  const propertyFiles = req.user.role === 'owner'
    ? db.prepare('SELECT image_url FROM properties WHERE owner_id = ?')
      .all(req.user.id)
      .map((row) => {
        const prefix = '/uploads/properties/';
        return row.image_url.startsWith(prefix)
          ? { directory: PROP_UPLOAD_DIR, filename: row.image_url.slice(prefix.length) }
          : null;
      })
      .filter(Boolean)
    : [];

  logAudit(req.user.id, 'ACCOUNT_DELETE', 'user', req.user.id, `${req.user.role} permanently deleted their account.`);
  const result = db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
  if (!result.changes) {
    return res.status(404).json({ error: 'Account not found.' });
  }

  for (const { directory, filename } of [...documentFiles, ...propertyFiles]) {
    const safeFilename = path.basename(filename);
    if (!safeFilename || safeFilename !== filename) continue;
    try {
      fs.unlinkSync(path.join(directory, safeFilename));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Account upload cleanup error:', error);
    }
  }

  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.user) {
    return res.json({ user: null, saved_ids: [] });
  }
  const savedSet = getSavedSet(req.user.id);
  const latestDoc = db
    .prepare('SELECT id, doc_type, doc_number_masked, original_filename, status, admin_note, uploaded_at, reviewed_at FROM tenant_documents WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .get(req.user.id);
  res.json({
    user: sanitizeUser(req.user),
    saved_ids: Array.from(savedSet),
    latest_document: latestDoc || null,
  });
});

// =======================
// Properties (Public + Auth-enhanced)
// =======================
app.get('/api/properties', (req, res) => {
  const {
    q,
    locality,
    category,
    property_type,
    furnishing,
    availability,
    tier,
    min_rent,
    max_rent,
    sort,
    limit,
  } = req.query;

  const conditions = [];
  const params = [];

  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim()}%`;
    conditions.push('(p.title LIKE ? OR p.locality LIKE ? OR p.address LIKE ? OR p.property_type LIKE ? OR p.description LIKE ?)');
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (locality && locality !== 'All') {
    conditions.push('p.locality = ?');
    params.push(String(locality));
  }
  if (category && category !== 'All') {
    conditions.push('p.category = ?');
    params.push(String(category));
  }
  if (property_type && property_type !== 'All') {
    conditions.push('p.property_type = ?');
    params.push(String(property_type));
  }
  if (furnishing && furnishing !== 'All') {
    conditions.push('p.furnishing = ?');
    params.push(String(furnishing));
  }
  if (availability && availability !== 'All') {
    conditions.push('p.availability = ?');
    params.push(String(availability));
  }
  if (tier && tier !== 'all') {
    conditions.push('p.verification_tier = ?');
    params.push(String(tier));
  } else {
    // Public listing hides rejected listings unless admin requests
    if (!req.user || req.user.role !== 'admin') {
      conditions.push("p.verification_tier != 'rejected'");
    }
  }
  if (min_rent !== undefined && min_rent !== '') {
    const min = Number(min_rent);
    if (!Number.isNaN(min)) {
      conditions.push('p.rent_monthly >= ?');
      params.push(min);
    }
  }
  if (max_rent !== undefined && max_rent !== '') {
    const max = Number(max_rent);
    if (!Number.isNaN(max)) {
      conditions.push('p.rent_monthly <= ?');
      params.push(max);
    }
  }

  let orderBy = 'ORDER BY p.id ASC';
  if (sort === 'price_asc') orderBy = 'ORDER BY p.rent_monthly ASC';
  else if (sort === 'price_desc') orderBy = 'ORDER BY p.rent_monthly DESC';
  else if (sort === 'newest') orderBy = 'ORDER BY p.created_at DESC, p.id DESC';
  else if (sort === 'title') orderBy = 'ORDER BY p.title ASC';

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitNum = limit ? Math.min(Math.max(Number(limit) || 50, 1), 100) : 100;

  const rows = db.prepare(`
    SELECT p.*,
      u.name AS owner_name,
      u.phone AS owner_phone,
      u.email AS owner_email,
      AVG(r.rating) AS avg_rating,
      COUNT(DISTINCT r.id) AS review_count
    FROM properties p
    LEFT JOIN users u ON u.id = p.owner_id
    LEFT JOIN reviews r ON r.property_id = p.id
    ${whereClause}
    GROUP BY p.id
    ${orderBy}
    LIMIT ?
  `).all(...params, limitNum);

  const savedSet = getSavedSet(req.user ? req.user.id : null);
  const approvedSet = getApprovedPropertySet(req.user ? req.user.id : null);

  res.json({
    properties: rows.map((row) => formatProperty(row, req.user, savedSet, approvedSet)),
    total: rows.length,
  });
});

app.get('/api/properties/:id', (req, res) => {
  const propId = Number(req.params.id);
  const row = db.prepare(`
    SELECT p.*,
      u.name AS owner_name,
      u.phone AS owner_phone,
      u.email AS owner_email,
      AVG(r.rating) AS avg_rating,
      COUNT(DISTINCT r.id) AS review_count
    FROM properties p
    LEFT JOIN users u ON u.id = p.owner_id
    LEFT JOIN reviews r ON r.property_id = p.id
    WHERE p.id = ?
    GROUP BY p.id
  `).get(propId);

  if (!row) {
    return res.status(404).json({ error: 'Property listing not found.' });
  }

  const savedSet = getSavedSet(req.user ? req.user.id : null);
  const approvedSet = getApprovedPropertySet(req.user ? req.user.id : null);

  const reviews = db.prepare(`
    SELECT r.id, r.rating, r.title, r.comment, r.is_verified_stay, r.created_at,
      r.tenant_id, u.name AS tenant_name, u.verification_status AS tenant_verification
    FROM reviews r
    JOIN users u ON u.id = r.tenant_id
    WHERE r.property_id = ?
    ORDER BY r.created_at DESC
  `).all(propId);

  let myRequest = null;
  let myReview = null;
  let canReview = false;
  let canRequest = false;
  let requestBlockReason = '';

  if (req.user) {
    myRequest = db.prepare(`
      SELECT * FROM rental_requests
      WHERE property_id = ? AND tenant_id = ?
      ORDER BY id DESC LIMIT 1
    `).get(propId, req.user.id);

    myReview = db.prepare(`
      SELECT * FROM reviews WHERE property_id = ? AND tenant_id = ?
    `).get(propId, req.user.id);

    if (req.user.role === 'tenant') {
      if (myRequest && myRequest.status === 'approved' && !myReview) {
        canReview = true;
      }

      if (row.availability !== 'Available') {
        requestBlockReason = 'This property is currently marked Unavailable.';
      } else if (myRequest && ['pending', 'approved'].includes(myRequest.status)) {
        requestBlockReason = `You already have an active ${myRequest.status} request for this property.`;
      } else if (row.verification_tier === 'verified' && req.user.verification_status !== 'verified') {
        requestBlockReason = 'Verified listings require a document-verified tenant profile before requesting a visit or tenancy.';
      } else {
        canRequest = true;
      }
    } else if (req.user.id === row.owner_id) {
      requestBlockReason = 'You are the owner of this listing.';
    } else {
      requestBlockReason = 'Switch to a Tenant account to submit visit or rental requests.';
    }
  } else {
    requestBlockReason = row.verification_tier === 'verified'
      ? 'Log in with a verified tenant profile to unlock owner contact and submit a request.'
      : 'Log in as a tenant to save this home or request a visit.';
  }

  const similarRows = db.prepare(`
    SELECT p.*, u.name AS owner_name, AVG(r.rating) AS avg_rating, COUNT(DISTINCT r.id) AS review_count
    FROM properties p
    LEFT JOIN users u ON u.id = p.owner_id
    LEFT JOIN reviews r ON r.property_id = p.id
    WHERE p.id != ? AND p.locality = ? AND p.verification_tier != 'rejected'
    GROUP BY p.id
    LIMIT 3
  `).all(propId, row.locality);

  res.json({
    property: formatProperty(row, req.user, savedSet, approvedSet),
    reviews,
    my_request: myRequest || null,
    my_review: myReview || null,
    can_review: canReview,
    can_request: canRequest,
    request_block_reason: requestBlockReason,
    similar: similarRows.map((s) => formatProperty(s, req.user, savedSet, approvedSet)),
  });
});

app.post('/api/properties/:id/save', requireAuth, (req, res) => {
  const propId = Number(req.params.id);
  const exists = db.prepare('SELECT id FROM properties WHERE id = ?').get(propId);
  if (!exists) return res.status(404).json({ error: 'Property not found.' });

  const already = db
    .prepare('SELECT 1 FROM saved_properties WHERE user_id = ? AND property_id = ?')
    .get(req.user.id, propId);

  if (already) {
    db.prepare('DELETE FROM saved_properties WHERE user_id = ? AND property_id = ?').run(req.user.id, propId);
    return res.json({ saved: false });
  }
  db.prepare('INSERT INTO saved_properties (user_id, property_id, created_at) VALUES (?, ?, ?)').run(
    req.user.id,
    propId,
    new Date().toISOString()
  );
  res.json({ saved: true });
});

// =======================
// Tenant Requests & Protected Reviews
// =======================
app.post('/api/properties/:id/requests', requireRole('tenant'), (req, res) => {
  const propId = Number(req.params.id);
  const property = db.prepare('SELECT * FROM properties WHERE id = ?').get(propId);
  if (!property) return res.status(404).json({ error: 'Property not found.' });

  if (property.availability !== 'Available') {
    return res.status(400).json({ error: 'This listing is currently unavailable.' });
  }
  if (property.owner_id === req.user.id) {
    return res.status(400).json({ error: 'You cannot request your own listing.' });
  }
  if (property.verification_tier === 'verified' && req.user.verification_status !== 'verified') {
    return res.status(403).json({
      error: 'A document-verified tenant profile is required to request verified listings. Upload your ID in your Tenant Dashboard.',
      code: 'VERIFICATION_REQUIRED',
    });
  }

  const active = db
    .prepare("SELECT id, status FROM rental_requests WHERE property_id = ? AND tenant_id = ? AND status IN ('pending', 'approved')")
    .get(propId, req.user.id);
  if (active) {
    return res.status(409).json({ error: `You already have an active ${active.status} request for this listing.` });
  }

  const { request_type, move_in_date, duration_months, message } = req.body || {};
  const reqType = request_type === 'tenancy' ? 'tenancy' : 'visit';
  const duration = Math.min(Math.max(Number(duration_months) || 11, 1), 36);
  const now = new Date().toISOString();

  const result = db.prepare(`
    INSERT INTO rental_requests (property_id, tenant_id, request_type, move_in_date, duration_months, message, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(
    propId,
    req.user.id,
    reqType,
    move_in_date || '',
    duration,
    String(message || '').trim().slice(0, 1000),
    now
  );

  const created = db.prepare('SELECT * FROM rental_requests WHERE id = ?').get(Number(result.lastInsertRowid));
  logAudit(req.user.id, 'REQUEST_CREATE', 'rental_request', created.id, `Tenant submitted ${reqType} request for "${property.title}"`);
  res.status(201).json({ request: created });
});

app.patch('/api/requests/:id/cancel', requireRole('tenant'), (req, res) => {
  const reqId = Number(req.params.id);
  const row = db.prepare('SELECT * FROM rental_requests WHERE id = ? AND tenant_id = ?').get(reqId, req.user.id);
  if (!row) return res.status(404).json({ error: 'Request not found.' });
  if (row.status !== 'pending') {
    return res.status(400).json({ error: 'Only pending requests can be cancelled.' });
  }
  db.prepare("UPDATE rental_requests SET status = 'cancelled', decided_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    reqId
  );
  logAudit(req.user.id, 'REQUEST_CANCEL', 'rental_request', reqId, 'Tenant cancelled pending request.');
  res.json({ ok: true });
});

app.post('/api/properties/:id/reviews', requireRole('tenant'), (req, res) => {
  const propId = Number(req.params.id);
  const property = db.prepare('SELECT id, title FROM properties WHERE id = ?').get(propId);
  if (!property) return res.status(404).json({ error: 'Property not found.' });

  // Review Protection: only tenants with an APPROVED request for this property may post a review
  const approvedRequest = db.prepare(`
    SELECT id FROM rental_requests
    WHERE property_id = ? AND tenant_id = ? AND status = 'approved'
    ORDER BY id DESC LIMIT 1
  `).get(propId, req.user.id);

  if (!approvedRequest) {
    return res.status(403).json({
      error: 'Reviews are protected on RentTrust. Only tenants with an owner-approved visit or tenancy request for this home can post a review.',
    });
  }

  const existing = db.prepare('SELECT id FROM reviews WHERE property_id = ? AND tenant_id = ?').get(propId, req.user.id);
  if (existing) {
    return res.status(409).json({ error: 'You have already submitted a verified review for this property.' });
  }

  const { rating, title, comment } = req.body || {};
  const ratingNum = Number(rating);
  if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
  }
  if (!title || !String(title).trim() || !comment || !String(comment).trim()) {
    return res.status(400).json({ error: 'Review title and comment are required.' });
  }

  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO reviews (property_id, tenant_id, request_id, rating, title, comment, is_verified_stay, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    propId,
    req.user.id,
    approvedRequest.id,
    ratingNum,
    String(title).trim().slice(0, 120),
    String(comment).trim().slice(0, 1200),
    now
  );

  const review = db.prepare(`
    SELECT r.*, u.name AS tenant_name, u.verification_status AS tenant_verification
    FROM reviews r JOIN users u ON u.id = r.tenant_id
    WHERE r.id = ?
  `).get(Number(result.lastInsertRowid));

  logAudit(req.user.id, 'REVIEW_CREATE', 'review', review.id, `Verified review posted for "${property.title}" (${ratingNum}/5)`);
  res.status(201).json({ review });
});

app.delete('/api/reviews/:id', requireAuth, (req, res) => {
  const reviewId = Number(req.params.id);
  const review = db.prepare('SELECT * FROM reviews WHERE id = ?').get(reviewId);
  if (!review) return res.status(404).json({ error: 'Review not found.' });
  if (req.user.role !== 'admin' && req.user.id !== review.tenant_id) {
    return res.status(403).json({ error: 'You cannot delete this review.' });
  }
  db.prepare('DELETE FROM reviews WHERE id = ?').run(reviewId);
  logAudit(req.user.id, 'REVIEW_DELETE', 'review', reviewId, `Removed review #${reviewId}`);
  res.json({ ok: true });
});

// =======================
// Tenant Dashboard & Document Verification
// =======================
app.get('/api/tenant/dashboard', requireAuth, (req, res) => {
  const docs = db.prepare(`
    SELECT id, doc_type, doc_number_masked, original_filename, mime_type, size_bytes, status, admin_note, reviewed_at, uploaded_at
    FROM tenant_documents
    WHERE user_id = ?
    ORDER BY id DESC
  `).all(req.user.id);

  const requests = db.prepare(`
    SELECT r.*, p.title AS property_title, p.locality, p.property_type, p.rent_monthly,
      p.image_url, p.verification_tier, p.availability,
      p.contact_phone, p.contact_email, u.name AS owner_name,
      (SELECT id FROM reviews rv WHERE rv.property_id = p.id AND rv.tenant_id = r.tenant_id LIMIT 1) AS review_id
    FROM rental_requests r
    JOIN properties p ON p.id = r.property_id
    JOIN users u ON u.id = p.owner_id
    WHERE r.tenant_id = ?
    ORDER BY r.created_at DESC
  `).all(req.user.id).map((r) => ({
    ...r,
    owner_contact: r.status === 'approved'
      ? { phone: r.contact_phone, email: r.contact_email, unlocked: true }
      : { phone: 'Unlocked on approval', email: '', unlocked: false },
  }));

  const savedRows = db.prepare(`
    SELECT p.*, u.name AS owner_name, AVG(rv.rating) AS avg_rating, COUNT(DISTINCT rv.id) AS review_count
    FROM saved_properties sp
    JOIN properties p ON p.id = sp.property_id
    LEFT JOIN users u ON u.id = p.owner_id
    LEFT JOIN reviews rv ON rv.property_id = p.id
    WHERE sp.user_id = ?
    GROUP BY p.id
    ORDER BY sp.created_at DESC
  `).all(req.user.id);

  const savedSet = new Set(savedRows.map((s) => s.id));
  const approvedSet = getApprovedPropertySet(req.user.id);

  const reviews = db.prepare(`
    SELECT r.*, p.title AS property_title, p.locality
    FROM reviews r
    JOIN properties p ON p.id = r.property_id
    WHERE r.tenant_id = ?
    ORDER BY r.created_at DESC
  `).all(req.user.id);

  res.json({
    user: sanitizeUser(req.user),
    documents: docs,
    requests,
    saved_properties: savedRows.map((p) => formatProperty(p, req.user, savedSet, approvedSet)),
    reviews,
  });
});

app.post('/api/tenant/documents', requireAuth, (req, res, next) => {
  uploadDoc.single('document')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select a verification document file to upload.' });
  }
  const { doc_type, doc_number_masked, occupation } = req.body || {};
  const allowedDocTypes = new Set(['aadhaar', 'pan', 'passport', 'college_id', 'employment_letter']);
  const docType = allowedDocTypes.has(doc_type) ? doc_type : 'aadhaar';

  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO tenant_documents (user_id, doc_type, doc_number_masked, original_filename, stored_filename, mime_type, size_bytes, status, uploaded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(
    req.user.id,
    docType,
    String(doc_number_masked || '').trim().slice(0, 40),
    path.basename(req.file.originalname),
    req.file.filename,
    req.file.mimetype,
    req.file.size,
    now
  );

  // Update user profile occupation & queue for admin verification
  if (occupation && String(occupation).trim()) {
    db.prepare('UPDATE users SET occupation = ?, verification_status = ?, verification_note = ? WHERE id = ?').run(
      String(occupation).trim().slice(0, 120),
      'pending',
      'Document uploaded and awaiting administrator review.',
      req.user.id
    );
  } else {
    db.prepare('UPDATE users SET verification_status = ?, verification_note = ? WHERE id = ?').run(
      'pending',
      'Document uploaded and awaiting administrator review.',
      req.user.id
    );
  }

  const doc = db.prepare('SELECT id, doc_type, doc_number_masked, original_filename, mime_type, size_bytes, status, uploaded_at FROM tenant_documents WHERE id = ?')
    .get(Number(result.lastInsertRowid));
  const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

  logAudit(req.user.id, 'DOC_UPLOAD', 'tenant_document', doc.id, `Uploaded ${docType} (${doc.original_filename}) for verification.`);

  res.status(201).json({ document: doc, user: sanitizeUser(updatedUser) });
});

// Protected document preview/download (owner of doc or admin ONLY)
app.get('/api/documents/:id/file', requireAuth, (req, res) => {
  const docId = Number(req.params.id);
  const doc = db.prepare('SELECT * FROM tenant_documents WHERE id = ?').get(docId);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (req.user.role !== 'admin' && req.user.id !== doc.user_id) {
    return res.status(403).json({ error: 'Access denied to this private document.' });
  }
  const safeName = path.basename(doc.stored_filename);
  const filePath = path.join(DOC_UPLOAD_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Stored document file is missing.' });
  }
  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${doc.original_filename.replace(/["\r\n]/g, '')}"`);
  fs.createReadStream(filePath).pipe(res);
});

// =======================
// Owner Dashboard & Listing Management
// =======================
app.get('/api/owner/dashboard', requireRole('owner', 'admin'), (req, res) => {
  const properties = db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM rental_requests rr WHERE rr.property_id = p.id AND rr.status = 'pending') AS pending_requests,
      (SELECT COUNT(*) FROM rental_requests rr WHERE rr.property_id = p.id AND rr.status = 'approved') AS approved_requests,
      (SELECT COUNT(*) FROM reviews rv WHERE rv.property_id = p.id) AS review_count,
      (SELECT AVG(rating) FROM reviews rv WHERE rv.property_id = p.id) AS avg_rating
    FROM properties p
    WHERE p.owner_id = ?
    ORDER BY p.created_at DESC, p.id DESC
  `).all(req.user.id).map((p) => ({
    ...p,
    amenities: safeParseAmenities(p.amenities_json),
    avg_rating: p.avg_rating ? Number(Number(p.avg_rating).toFixed(1)) : null,
  }));

  const incomingRequests = db.prepare(`
    SELECT r.*, p.title AS property_title, p.locality, p.property_type, p.verification_tier,
      u.name AS tenant_name, u.email AS tenant_email, u.phone AS tenant_phone,
      u.occupation AS tenant_occupation, u.verification_status AS tenant_verification
    FROM rental_requests r
    JOIN properties p ON p.id = r.property_id
    JOIN users u ON u.id = r.tenant_id
    WHERE p.owner_id = ?
    ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
  `).all(req.user.id);

  res.json({
    stats: {
      total_listings: properties.length,
      verified_listings: properties.filter((p) => p.verification_tier === 'verified').length,
      pending_listings: properties.filter((p) => p.verification_tier === 'pending').length,
      pending_requests: incomingRequests.filter((r) => r.status === 'pending').length,
      approved_requests: incomingRequests.filter((r) => r.status === 'approved').length,
    },
    properties,
    incoming_requests: incomingRequests,
  });
});

app.post('/api/owner/properties', requireRole('owner', 'admin'), (req, res, next) => {
  uploadPropImage.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  const locality = String(b.locality || '').trim();
  const address = String(b.address || '').trim();
  const category = String(b.category || 'Homes');
  const propertyType = String(b.property_type || '1BHK');
  const furnishing = String(b.furnishing || 'Semi-furnished');
  const rentMonthly = Number(b.rent_monthly);
  const deposit = Number(b.deposit || rentMonthly * 2);

  if (!title || title.length < 3) {
    return res.status(400).json({ error: 'Property title must be at least 3 characters.' });
  }
  if (!VALID_LOCALITIES.has(locality)) {
    return res.status(400).json({ error: 'Locality must be Kothrud, Karve Nagar, or Warje.' });
  }
  if (!address) {
    return res.status(400).json({ error: 'Property address is required.' });
  }
  if (!VALID_CATEGORIES.has(category)) {
    return res.status(400).json({ error: 'Invalid category.' });
  }
  if (!VALID_PROPERTY_TYPES.has(propertyType)) {
    return res.status(400).json({ error: 'Invalid property type.' });
  }
  if (!VALID_FURNISHING.has(furnishing)) {
    return res.status(400).json({ error: 'Invalid furnishing option.' });
  }
  if (Number.isNaN(rentMonthly) || rentMonthly < 1000) {
    return res.status(400).json({ error: 'Monthly rent must be at least ₹1,000.' });
  }

  const defaultImages = {
    '1RK': '/assets/studio_1rk.jpg',
    Studio: '/assets/studio_1rk.jpg',
    Room: '/assets/furnished_room.jpg',
    'Shared Room': '/assets/coliving_pg.jpg',
    PG: '/assets/coliving_pg.jpg',
    '1BHK': '/assets/apartment_1bhk.jpg',
    '2BHK': '/assets/hero_living_room.jpg',
    '3BHK': '/assets/hero_living_room.jpg',
  };

  const imageUrl = req.file
    ? `/uploads/properties/${req.file.filename}`
    : (defaultImages[propertyType] || '/assets/apartment_1bhk.jpg');

  const amenities = String(b.amenities || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 15);

  const requestVerification = b.request_verification === 'true' || b.request_verification === true;
  const tier = requestVerification ? 'pending' : 'sample';
  const note = requestVerification ? 'Submitted for RentTrust verification review.' : '';
  const now = new Date().toISOString();

  const result = db.prepare(`
    INSERT INTO properties (
      owner_id, title, slug, locality, city, address, category, property_type,
      furnishing, rent_monthly, deposit, area_sqft, bedrooms, bathrooms,
      floor_info, preferred_tenant, availability, verification_tier, verification_note,
      image_url, description, amenities_json, contact_phone, contact_email, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'Pune', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user.id,
    title,
    slugifyUnique(title),
    locality,
    address,
    category,
    propertyType,
    furnishing,
    Math.round(rentMonthly),
    Math.max(0, Math.round(deposit || 0)),
    Math.max(80, Number(b.area_sqft) || 450),
    Math.max(1, Number(b.bedrooms) || 1),
    Math.max(1, Number(b.bathrooms) || 1),
    String(b.floor_info || '2nd of 4 floors').trim(),
    String(b.preferred_tenant || 'Any').trim(),
    b.availability === 'Unavailable' ? 'Unavailable' : 'Available',
    tier,
    note,
    imageUrl,
    String(b.description || `${propertyType} rental in ${locality}, Pune.`).trim(),
    JSON.stringify(amenities),
    String(b.contact_phone || req.user.phone || '').trim(),
    String(b.contact_email || req.user.email || '').trim(),
    now,
    now
  );

  const created = db.prepare('SELECT * FROM properties WHERE id = ?').get(Number(result.lastInsertRowid));
  logAudit(req.user.id, 'PROPERTY_CREATE', 'property', created.id, `Listed "${title}" in ${locality} (${tier})`);

  res.status(201).json({ property: { ...created, amenities } });
});

app.patch('/api/owner/properties/:id', requireRole('owner', 'admin'), (req, res) => {
  const propId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM properties WHERE id = ?').get(propId);
  if (!existing) return res.status(404).json({ error: 'Property not found.' });
  if (req.user.role !== 'admin' && existing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only edit your own listings.' });
  }

  const b = req.body || {};
  const updates = [];
  const params = [];

  if (b.title !== undefined && String(b.title).trim().length >= 3) {
    updates.push('title = ?');
    params.push(String(b.title).trim());
  }
  if (b.locality !== undefined) {
    if (!VALID_LOCALITIES.has(b.locality)) return res.status(400).json({ error: 'Locality must be Kothrud, Karve Nagar, or Warje.' });
    updates.push('locality = ?');
    params.push(b.locality);
  }
  if (b.category !== undefined) {
    if (!VALID_CATEGORIES.has(b.category)) return res.status(400).json({ error: 'Invalid category.' });
    updates.push('category = ?');
    params.push(b.category);
  }
  if (b.property_type !== undefined) {
    if (!VALID_PROPERTY_TYPES.has(b.property_type)) return res.status(400).json({ error: 'Invalid property type.' });
    updates.push('property_type = ?');
    params.push(b.property_type);
  }
  if (b.address !== undefined && String(b.address).trim()) {
    updates.push('address = ?');
    params.push(String(b.address).trim());
  }
  if (b.availability !== undefined && ['Available', 'Unavailable'].includes(b.availability)) {
    updates.push('availability = ?');
    params.push(b.availability);
  }
  if (b.rent_monthly !== undefined) {
    const r = Number(b.rent_monthly);
    if (Number.isNaN(r) || r < 1000) return res.status(400).json({ error: 'Monthly rent must be at least ₹1,000.' });
    updates.push('rent_monthly = ?');
    params.push(Math.round(r));
  }
  if (b.deposit !== undefined && !Number.isNaN(Number(b.deposit))) {
    updates.push('deposit = ?');
    params.push(Math.max(0, Math.round(Number(b.deposit))));
  }
  if (b.area_sqft !== undefined && !Number.isNaN(Number(b.area_sqft))) {
    updates.push('area_sqft = ?');
    params.push(Math.max(80, Math.round(Number(b.area_sqft))));
  }
  if (b.preferred_tenant !== undefined) {
    updates.push('preferred_tenant = ?');
    params.push(String(b.preferred_tenant).trim().slice(0, 120));
  }
  if (b.amenities !== undefined) {
    const list = Array.isArray(b.amenities)
      ? b.amenities.map((s) => String(s).trim()).filter(Boolean)
      : String(b.amenities).split(',').map((s) => s.trim()).filter(Boolean);
    updates.push('amenities_json = ?');
    params.push(JSON.stringify(list.slice(0, 15)));
  }
  if (b.description !== undefined) {
    updates.push('description = ?');
    params.push(String(b.description).trim());
  }
  if (b.furnishing !== undefined && VALID_FURNISHING.has(b.furnishing)) {
    updates.push('furnishing = ?');
    params.push(b.furnishing);
  }
  if (b.request_verification === true && existing.verification_tier !== 'verified') {
    updates.push("verification_tier = 'pending'");
    updates.push('verification_note = ?');
    params.push('Submitted for RentTrust admin verification.');
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No valid fields to update.' });
  }

  updates.push('updated_at = ?');
  params.push(new Date().toISOString(), propId);

  db.prepare(`UPDATE properties SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  const updated = db.prepare('SELECT * FROM properties WHERE id = ?').get(propId);
  logAudit(req.user.id, 'PROPERTY_UPDATE', 'property', propId, `Updated listing "${updated.title}"`);
  res.json({ property: { ...updated, amenities: safeParseAmenities(updated.amenities_json) } });
});

app.delete('/api/owner/properties/:id', requireRole('owner', 'admin'), (req, res) => {
  const propId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM properties WHERE id = ?').get(propId);
  if (!existing) return res.status(404).json({ error: 'Property not found.' });
  if (req.user.role !== 'admin' && existing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own listings.' });
  }
  db.prepare('DELETE FROM properties WHERE id = ?').run(propId);
  logAudit(req.user.id, 'PROPERTY_DELETE', 'property', propId, `Deleted listing "${existing.title}"`);
  res.json({ ok: true });
});

app.patch('/api/owner/requests/:id/decision', requireRole('owner', 'admin'), (req, res) => {
  const reqId = Number(req.params.id);
  const { status, owner_note } = req.body || {};
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Decision must be approved or rejected.' });
  }

  const row = db.prepare(`
    SELECT rr.*, p.owner_id, p.title AS property_title
    FROM rental_requests rr
    JOIN properties p ON p.id = rr.property_id
    WHERE rr.id = ?
  `).get(reqId);

  if (!row) return res.status(404).json({ error: 'Rental request not found.' });
  if (req.user.role !== 'admin' && row.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only decide requests for your own properties.' });
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE rental_requests SET status = ?, owner_note = ?, decided_at = ? WHERE id = ?').run(
    status,
    String(owner_note || '').trim().slice(0, 600),
    now,
    reqId
  );

  logAudit(
    req.user.id,
    status === 'approved' ? 'REQUEST_APPROVE' : 'REQUEST_REJECT',
    'rental_request',
    reqId,
    `${status.toUpperCase()} request #${reqId} for "${row.property_title}"`
  );

  const updated = db.prepare('SELECT * FROM rental_requests WHERE id = ?').get(reqId);
  res.json({ request: updated });
});

// =======================
// Admin Portal Routes
// =======================
app.get('/api/admin/overview', requireRole('admin'), (req, res) => {
  const stats = {
    total_users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    verified_tenants: db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'tenant' AND verification_status = 'verified'").get().c,
    pending_docs: db.prepare("SELECT COUNT(*) AS c FROM tenant_documents WHERE status = 'pending'").get().c,
    pending_properties: db.prepare("SELECT COUNT(*) AS c FROM properties WHERE verification_tier = 'pending'").get().c,
    verified_properties: db.prepare("SELECT COUNT(*) AS c FROM properties WHERE verification_tier = 'verified'").get().c,
    total_properties: db.prepare('SELECT COUNT(*) AS c FROM properties').get().c,
    total_requests: db.prepare('SELECT COUNT(*) AS c FROM rental_requests').get().c,
    total_reviews: db.prepare('SELECT COUNT(*) AS c FROM reviews').get().c,
  };

  const documents = db.prepare(`
    SELECT d.id, d.user_id, d.doc_type, d.doc_number_masked, d.original_filename,
      d.mime_type, d.size_bytes, d.status, d.admin_note, d.uploaded_at, d.reviewed_at,
      u.name AS user_name, u.email AS user_email, u.occupation AS user_occupation,
      u.verification_status AS user_status
    FROM tenant_documents d
    JOIN users u ON u.id = d.user_id
    ORDER BY CASE d.status WHEN 'pending' THEN 0 ELSE 1 END, d.uploaded_at DESC
  `).all();

  const properties = db.prepare(`
    SELECT p.*, u.name AS owner_name, u.email AS owner_email
    FROM properties p
    JOIN users u ON u.id = p.owner_id
    ORDER BY CASE p.verification_tier WHEN 'pending' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END, p.id DESC
  `).all();

  const users = db.prepare(`
    SELECT id, name, email, phone, role, verification_status, occupation, is_active, created_at
    FROM users
    ORDER BY id ASC
  `).all();

  const reviews = db.prepare(`
    SELECT r.*, u.name AS tenant_name, p.title AS property_title, p.locality
    FROM reviews r
    JOIN users u ON u.id = r.tenant_id
    JOIN properties p ON p.id = r.property_id
    ORDER BY r.created_at DESC
  `).all();

  const auditLogs = db.prepare(`
    SELECT a.*, u.name AS actor_name, u.role AS actor_role
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.id DESC
    LIMIT 60
  `).all();

  res.json({ stats, documents, properties, users, reviews, audit_logs: auditLogs });
});

app.patch('/api/admin/documents/:id/review', requireRole('admin'), (req, res) => {
  const docId = Number(req.params.id);
  const { status, admin_note } = req.body || {};
  if (!['verified', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be verified or rejected.' });
  }

  const doc = db.prepare('SELECT * FROM tenant_documents WHERE id = ?').get(docId);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });

  const now = new Date().toISOString();
  const note = String(admin_note || '').trim().slice(0, 500);

  db.prepare(`
    UPDATE tenant_documents
    SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = ?
    WHERE id = ?
  `).run(status, note, req.user.id, now, docId);

  db.prepare(`
    UPDATE users
    SET verification_status = ?, verification_note = ?
    WHERE id = ?
  `).run(
    status,
    note || (status === 'verified' ? 'Identity document verified by administrator.' : 'Document rejected. Please re-upload a clearer copy.'),
    doc.user_id
  );

  logAudit(req.user.id, status === 'verified' ? 'DOC_VERIFY' : 'DOC_REJECT', 'tenant_document', docId, `Marked document #${docId} (${doc.doc_type}) as ${status}. ${note}`);
  res.json({ ok: true, status });
});

app.patch('/api/admin/properties/:id/verify', requireRole('admin'), (req, res) => {
  const propId = Number(req.params.id);
  const { verification_tier, verification_note } = req.body || {};
  if (!['verified', 'rejected', 'sample', 'pending'].includes(verification_tier)) {
    return res.status(400).json({ error: 'Invalid verification tier.' });
  }

  const prop = db.prepare('SELECT * FROM properties WHERE id = ?').get(propId);
  if (!prop) return res.status(404).json({ error: 'Property not found.' });

  const note = String(verification_note || '').trim().slice(0, 500);
  db.prepare('UPDATE properties SET verification_tier = ?, verification_note = ?, updated_at = ? WHERE id = ?').run(
    verification_tier,
    note,
    new Date().toISOString(),
    propId
  );

  logAudit(req.user.id, 'PROPERTY_VERIFY', 'property', propId, `Set "${prop.title}" tier to ${verification_tier}. ${note}`);
  res.json({ ok: true, verification_tier });
});

app.patch('/api/admin/users/:id/status', requireRole('admin'), (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user.id) {
    return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
  }
  const target = db.prepare('SELECT id, name, is_active FROM users WHERE id = ?').get(userId);
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const nextActive = req.body && typeof req.body.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : (target.is_active ? 0 : 1);
  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(nextActive, userId);
  logAudit(req.user.id, nextActive ? 'USER_ACTIVATE' : 'USER_DEACTIVATE', 'user', userId, `${nextActive ? 'Activated' : 'Deactivated'} user ${target.name}`);
  res.json({ ok: true, is_active: Boolean(nextActive) });
});

// Unknown API route handler
app.use('/api/*', (_, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// SPA fallback for client-side routes
app.get('*', (_, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`RentTrust Platform server running at http://localhost:${PORT}`);
});
