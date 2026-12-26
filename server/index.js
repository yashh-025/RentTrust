const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const multer = require('multer');

const {
  query,
  queryOne,
  execute,
  withTransaction,
  connectAndInit,
  closeDb,
  toSqlDate,
  normalizeError,
  logAudit,
  getRecentAuditLogs,
  createNotification,
} = require('./db');
const { seed } = require('./seed');
const contactVerificationRoutes = require('./contact-verification');
const passwordResetRoutes = require('./password-reset');
const {
  loginLimiter,
  adminLoginLimiter,
  registerLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
} = require('./rate-limit');
const {
  hashPassword,
  verifyPassword,
  needsPasswordRehash,
  validatePasswordStrength,
  normalizeIndianPhone,
  encryptSensitive,
  maskIdNumber,
  DEFAULT_NOTIF_PREFS,
  parseNotifPrefs,
  signToken,
  verifyToken,
  sanitizeUser,
  normalizeVerificationStatus,
  setSessionCookie,
  clearSessionCookie,
  extractToken,
} = require('./auth');
const { ROOT_DIR, DOC_UPLOAD_DIR, PROP_UPLOAD_DIR } = require('./storage');

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PROFILE_UPLOAD_DIR = path.join(PROP_UPLOAD_DIR, 'profiles');
if (!fs.existsSync(PROFILE_UPLOAD_DIR)) fs.mkdirSync(PROFILE_UPLOAD_DIR, { recursive: true });

const app = express();

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Security headers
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

// Public static assets & property photos (private KYC/tenancy docs are NEVER served statically!)
app.use(express.static(PUBLIC_DIR));
app.use('/uploads/properties', express.static(PROP_UPLOAD_DIR));

// Multer storage configs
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

const profileStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, PROFILE_UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.jpg';
    cb(null, `avatar-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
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

const uploadAvatar = multer({
  storage: profileStorage,
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowed.has(file.mimetype)) {
      return cb(new Error('Only JPG, PNG, or WebP profile photos up to 3 MB are allowed.'));
    }
    cb(null, true);
  },
});

// Session middleware
async function attachUser(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) { req.user = null; return next(); }
    const payload = verifyToken(token);
    if (!payload || !payload.uid || payload.purpose) { req.user = null; return next(); }
    const user = await queryOne('SELECT * FROM users WHERE id = ? AND is_active = 1', [payload.uid]);
    req.user = user || null;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in to continue.' });
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in to continue.' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource.' });
    }
    next();
  };
}

app.use(attachUser);

// Constants & helpers
const VALID_LOCALITIES = new Set(['Kothrud', 'Karve Nagar', 'Warje']);
const VALID_CATEGORIES = new Set(['Rentals', 'Rooms', 'Homes']);
const VALID_FURNISHING = new Set(['Unfurnished', 'Semi-furnished', 'Furnished']);
const VALID_PROPERTY_TYPES = new Set(['1RK', 'Room', 'Shared Room', 'Studio', 'PG', '1BHK', '2BHK', '3BHK']);
const VALID_GOV_ID_TYPES = new Set(['aadhaar', 'passport', 'driving_licence', 'voter_id']);
const VALID_OWNER_DOC_TYPES = new Set(['ownership_proof', 'authorization', 'aadhaar', 'passport', 'driving_licence', 'voter_id']);

const PLANS = {
  tenant: [
    {
      id: 'standard',
      name: 'Standard Tenant',
      price_inr: 0,
      billing_cycle: 'monthly',
      features: [
        'Browse all free sample Pune rentals',
        'Document verification & Verified badge',
        'Submit visit & tenancy bookings',
        'Post protected stay reviews',
      ],
    },
    {
      id: 'premium',
      name: 'Premium Tenant',
      price_inr: 499,
      billing_cycle: 'monthly',
      features: [
        'Everything in Standard Tenant',
        'Priority document verification queue',
        'Instant verified-listing alerts in Pune',
        'Digital tenancy proof vault & receipts',
        'Highlighted verified-tenant profile to owners',
      ],
    },
  ],
  owner: [
    {
      id: 'standard',
      name: 'Standard Owner',
      price_inr: 0,
      billing_cycle: 'monthly',
      features: [
        'List up to 5 Pune properties',
        'Verified tenant booking approvals',
        'Separate identity & ownership badges',
        'Property & review management',
      ],
    },
    {
      id: 'premium',
      name: 'Premium Owner',
      price_inr: 999,
      billing_cycle: 'monthly',
      features: [
        'Unlimited Pune property listings',
        'Priority property verification review',
        'Featured placement in Verified Homes',
        'Tenant management & proof tracking tools',
        'Payment receipts & analytics summary',
      ],
    },
  ],
};

function safeParseAmenities(jsonStr) {
  try {
    const parsed = JSON.parse(jsonStr || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function findUserByIdentifier(rawIdentifier) {
  const value = String(rawIdentifier || '').trim();
  if (!value) return null;
  if (value.includes('@')) {
    return (await queryOne('SELECT * FROM users WHERE LOWER(email) = ?', [value.toLowerCase()])) || null;
  }
  const normalizedPhone = normalizeIndianPhone(value);
  if (!normalizedPhone) return null;
  const users = await query('SELECT * FROM users');
  return users.find((u) => normalizeIndianPhone(u.phone) === normalizedPhone) || null;
}

async function phoneExists(normalizedPhone, excludeUserId = null) {
  const users = await query('SELECT id, phone FROM users');
  return users.some((u) => u.id !== excludeUserId && normalizeIndianPhone(u.phone) === normalizedPhone);
}

async function getSavedSet(userId) {
  if (!userId) return new Set();
  const rows = await query('SELECT property_id FROM favourites WHERE user_id = ?', [userId]);
  return new Set(rows.map((r) => r.property_id));
}

async function getApprovedPropertySet(userId) {
  if (!userId) return new Set();
  const rows = await query("SELECT property_id FROM bookings WHERE tenant_id = ? AND status = 'approved'", [userId]);
  return new Set(rows.map((r) => r.property_id));
}

async function getVerifiedProofPropertySet(userId) {
  if (!userId) return new Set();
  const rows = await query("SELECT property_id FROM tenancy_proofs WHERE tenant_id = ? AND status = 'verified'", [userId]);
  return new Set(rows.map((r) => r.property_id));
}

const VISIT_MARKER_RE = /(?:\s*\|\s*|^)\[VISIT:(visited|not_visited)@([^\]]+)\]\s*$/;

function splitVisitMarker(ownerNote) {
  const raw = String(ownerNote || '');
  const m = VISIT_MARKER_RE.exec(raw);
  if (!m) return { clean: raw.trim(), outcome: null, confirmedAt: null };
  return {
    clean: raw.replace(VISIT_MARKER_RE, '').trim(),
    outcome: m[1],
    confirmedAt: m[2],
  };
}

function setVisitMarker(ownerNote, outcome, isoTimestamp) {
  const { clean } = splitVisitMarker(ownerNote);
  const base = clean || '';
  const marker = `[VISIT:${outcome}@${isoTimestamp}]`;
  return base ? `${base} | ${marker}` : marker;
}

function getVisitDeadlineMs(dateStr) {
  const s = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const ms = Date.parse(`${s}T10:00:00+05:30`);
  return Number.isNaN(ms) ? null : ms;
}

function enrichBookingVisit(b, nowMs = Date.now()) {
  if (!b) return b;
  const parsed = splitVisitMarker(b.owner_note);
  const deadlineMs = getVisitDeadlineMs(b.move_in_date);
  const cutoffPassed = deadlineMs !== null ? nowMs > deadlineMs : false;
  let visitStatus = 'none';
  let visitCanConfirm = false;
  const visitDeadlineLabel = deadlineMs !== null ? `10:00 AM IST on ${b.move_in_date}` : 'No visit date';
  if (b.status === 'approved') {
    if (parsed.outcome === 'visited') {
      visitStatus = 'visited';
    } else if (parsed.outcome === 'not_visited') {
      visitStatus = 'not_visited';
    } else if (deadlineMs === null) {
      visitStatus = 'invalid_date';
    } else if (cutoffPassed) {
      visitStatus = 'missed';
    } else {
      visitStatus = 'awaiting';
      visitCanConfirm = true;
    }
  }
  return {
    ...b,
    owner_note_clean: parsed.clean,
    visit_status: visitStatus,
    visit_confirmed_at: parsed.confirmedAt,
    visit_cutoff_passed: cutoffPassed,
    visit_can_confirm: visitCanConfirm,
    visit_deadline_label: visitDeadlineLabel,
  };
}

async function getTenantReviewEligibility(user, propId) {
  const isProfileVerified = Boolean(user && user.verification_status === 'verified');
  const bookings = await query(
    "SELECT * FROM bookings WHERE property_id = ? AND tenant_id = ? AND status = 'approved' ORDER BY id DESC",
    [propId, user.id]
  );
  const enriched = bookings.map((b) => enrichBookingVisit(b));
  const visitedBooking = enriched.find((b) => b.visit_status === 'visited') || null;
  const latest = enriched[0] || null;

  if (!isProfileVerified && !visitedBooking) {
    return {
      eligible: false,
      code: 'PROFILE_AND_VISIT_REQUIRED',
      visited_booking: null,
      reason: 'Both are mandatory to post a review: (1) verify your tenant profile in My Profile & Verification, and (2) Owner must confirm your visit as Visited by 10:00 AM IST on your selected visit date.',
    };
  }
  if (!isProfileVerified) {
    return {
      eligible: false,
      code: 'PROFILE_VERIFICATION_REQUIRED',
      visited_booking: visitedBooking,
      reason: 'Your visit was confirmed! Now complete Identity Verification in My Profile & Verification to unlock property and owner reviews.',
    };
  }
  if (!visitedBooking) {
    if (latest && latest.visit_status === 'not_visited') {
      return {
        eligible: false,
        code: 'VISIT_NOT_COMPLETED',
        visited_booking: null,
        reason: `You cannot review this property or owner because the Owner marked your visit on ${latest.move_in_date || 'your visit date'} as Not Visited.`,
      };
    }
    if (latest && latest.visit_status === 'missed') {
      return {
        eligible: false,
        code: 'VISIT_CUTOFF_PASSED',
        visited_booking: null,
        reason: `The 10:00 AM IST visit confirmation window passed on ${latest.move_in_date} without Owner confirmation. Reviews are locked for this visit.`,
      };
    }
    if (latest && latest.visit_status === 'awaiting') {
      return {
        eligible: false,
        code: 'VISIT_AWAITING_CONFIRMATION',
        visited_booking: null,
        reason: `Your profile is verified! Reviews unlock once the Owner confirms you Visited by 10:00 AM IST on ${latest.move_in_date}.`,
      };
    }
    return {
      eligible: false,
      code: 'VISIT_CONFIRMATION_REQUIRED',
      visited_booking: null,
      reason: 'Book a visit and have the Owner confirm you Visited (by 10:00 AM IST on your selected visit date) to unlock reviews.',
    };
  }
  return { eligible: true, code: 'OK', visited_booking: visitedBooking, reason: '' };
}

function formatProperty(row, viewer, savedSet = new Set(), approvedPropertySet = new Set()) {
  const isOwner = viewer && viewer.id === row.owner_id;
  const isAdmin = viewer && viewer.role === 'admin';
  const isVerifiedTenant = viewer && viewer.role === 'tenant' && viewer.verification_status === 'verified';
  const hasApprovedBooking = approvedPropertySet.has(row.id);

  const isVerifiedListing = row.verification_tier === 'verified';
  const contactUnlocked = !isVerifiedListing || isOwner || isAdmin || isVerifiedTenant || hasApprovedBooking;

  return {
    id: row.id,
    owner_id: row.owner_id,
    owner_name: row.owner_name || 'RentTrust Owner',
    owner_verification_status: normalizeVerificationStatus(row.owner_verification_status),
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
    contact: contactUnlocked
      ? { phone: row.contact_phone || row.owner_phone || '', email: row.contact_email || row.owner_email || '', unlocked: true }
      : { phone: '+91 ••••• •••••', email: 'Verify tenant profile to unlock', unlocked: false },
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function slugifyUnique(title) {
  const base = String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'listing';
  let slug = base;
  let counter = 1;
  while (await queryOne('SELECT id FROM properties WHERE slug = ?', [slug])) {
    counter += 1;
    slug = `${base}-${counter}`;
  }
  return slug;
}

async function notifyAdmins(type, title, message, link = '#/admin') {
  const admins = await query("SELECT id FROM users WHERE role = 'admin' AND is_active = 1");
  for (const a of admins) {
    await createNotification(a.id, type, title, message, link);
  }
}

function formatVerificationRow(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    user_name: row.user_name || row.legal_name || '',
    user_email: row.user_email || row.email || '',
    user_phone: row.user_phone || row.phone || '',
    user_role: row.user_role || row.role,
    user_status: row.user_status || row.status,
    role: row.role,
    verification_kind: row.verification_kind,
    property_id: row.property_id,
    property_title: row.property_title || '',
    legal_name: row.legal_name || row.user_name || '',
    email: row.email || row.user_email || '',
    phone: row.phone || row.user_phone || '',
    occupation: row.occupation || '',
    organization: row.organization || '',
    current_address: row.current_address || '',
    property_address: row.property_address || '',
    doc_type: row.doc_type,
    doc_number_masked: row.doc_number_masked || '',
    original_filename: row.original_filename,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    has_profile_photo: Boolean(row.profile_photo_filename),
    has_selfie: Boolean(row.selfie_filename),
    has_address_proof: Boolean(row.address_proof_filename),
    has_ownership_doc: Boolean(row.ownership_doc_filename),
    has_authorization_doc: Boolean(row.authorization_doc_filename),
    status: row.status,
    admin_remarks: row.admin_remarks || '',
    rejection_reason: row.rejection_reason || '',
    reviewed_by: row.reviewed_by,
    reviewer_name: row.reviewer_name || '',
    reviewed_at: row.reviewed_at,
    submitted_at: row.submitted_at,
  };
}

function safeStreamFile(res, dir, filename, mimeType, downloadName) {
  const safeName = path.basename(String(filename || ''));
  if (!safeName || safeName !== filename) return res.status(400).json({ error: 'Invalid file reference.' });
  const filePath = path.join(dir, safeName);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Stored file not found.' });
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${String(downloadName || safeName).replace(/["\r\n]/g, '')}"`);
  fs.createReadStream(filePath).pipe(res);
}

// =======================
// Health & Stats
// =======================
app.get('/api/health', asyncRoute(async (_, res) => {
  try {
    const ping = await queryOne('SELECT 1 AS ok, DATABASE() AS db_name, VERSION() AS version');
    return res.json({
      ok: true,
      service: 'renttrust-platform',
      database: 'mysql',
      db_name: ping.db_name,
      db_version: ping.version,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(503).json({
      ok: false,
      service: 'renttrust-platform',
      database: 'mysql',
      error: normalizeError(err),
      timestamp: new Date().toISOString(),
    });
  }
}));

app.get('/api/stats', asyncRoute(async (_, res) => {
  const [
    totalPropertiesRow,
    sampleCountRow,
    verifiedCountRow,
    availableCountRow,
    verifiedTenantsRow,
    verifiedOwnersRow,
    approvedBookingsRow,
    reviewCountRow,
    localities,
  ] = await Promise.all([
    queryOne('SELECT COUNT(*) AS c FROM properties'),
    queryOne("SELECT COUNT(*) AS c FROM properties WHERE verification_tier = 'sample'"),
    queryOne("SELECT COUNT(*) AS c FROM properties WHERE verification_tier = 'verified'"),
    queryOne("SELECT COUNT(*) AS c FROM properties WHERE availability = 'Available'"),
    queryOne("SELECT COUNT(*) AS c FROM users WHERE role = 'tenant' AND verification_status = 'verified'"),
    queryOne("SELECT COUNT(*) AS c FROM users WHERE role = 'owner' AND verification_status = 'verified'"),
    queryOne("SELECT COUNT(*) AS c FROM bookings WHERE status = 'approved'"),
    queryOne("SELECT COUNT(*) AS c FROM reviews WHERE moderation_status = 'published'"),
    query('SELECT locality, COUNT(*) AS count FROM properties GROUP BY locality ORDER BY count DESC'),
  ]);

  res.json({
    total_properties: Number(totalPropertiesRow.c),
    sample_listings: Number(sampleCountRow.c),
    verified_listings: Number(verifiedCountRow.c),
    available_listings: Number(availableCountRow.c),
    verified_tenants: Number(verifiedTenantsRow.c),
    verified_owners: Number(verifiedOwnersRow.c),
    approved_requests: Number(approvedBookingsRow.c),
    protected_reviews: Number(reviewCountRow.c),
    localities,
  });
}));

app.get('/api/plans', (req, res) => {
  const role = req.user ? req.user.role : (req.query.role === 'owner' ? 'owner' : 'tenant');
  res.json({
    role,
    plans: role === 'owner' ? PLANS.owner : PLANS.tenant,
    current_plan: req.user ? (req.user.subscription_plan || 'standard') : 'standard',
  });
});

// =======================
// Auth Routes (Strict Role Separation + Email/Mobile Login)
// =======================
app.post('/api/auth/register', registerLimiter, asyncRoute(async (req, res) => {
  const { name, email, phone, password, confirm_password, role, occupation } = req.body || {};

  if (!name || String(name).trim().length < 2) {
    return res.status(400).json({ error: 'Full name is required (at least 2 characters).' });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }
  const normalizedPhone = normalizeIndianPhone(phone);
  if (!normalizedPhone) {
    return res.status(400).json({ error: 'Enter a valid Indian mobile number (e.g., +919876543210 or 9876543210).' });
  }
  const strength = validatePasswordStrength(password);
  if (!strength.valid) {
    return res.status(400).json({ error: strength.error });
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
    return res.status(403).json({ error: 'Administrator accounts cannot be created via public sign-up.' });
  }
  if (!['tenant', 'owner'].includes(chosenRole)) {
    return res.status(400).json({ error: 'Please choose Tenant or Property Owner.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  if (await queryOne('SELECT id FROM users WHERE LOWER(email) = ?', [normalizedEmail])) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  if (await phoneExists(normalizedPhone)) {
    return res.status(409).json({ error: 'An account with this mobile number already exists.' });
  }

  const now = toSqlDate(new Date());
  const result = await execute(
    `INSERT INTO users (
      name, email, phone, password_hash, role, verification_status, verification_note,
      occupation, notification_prefs_json, auth_challenges_json, email_verified, phone_verified, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'not_verified', '', ?, ?, '{}', 0, 0, 1, ?, ?)`,
    [
      String(name).trim(),
      normalizedEmail,
      normalizedPhone,
      hashPassword(password),
      chosenRole,
      String(occupation || '').trim(),
      JSON.stringify(DEFAULT_NOTIF_PREFS),
      now,
      now,
    ]
  );

  const user = await queryOne('SELECT * FROM users WHERE id = ?', [Number(result.insertId)]);
  await logAudit(user.id, 'USER_REGISTER', 'user', user.id, `New ${chosenRole} account created: ${normalizedEmail}`);

  const verificationToken = signToken(
    { uid: user.id, role: user.role, purpose: 'contact-verification' },
    15 * 60 * 1000
  );
  res.status(201).json({
    verification_required: true,
    verification_token: verificationToken,
    user: sanitizeUser(user),
  });
}));

app.use('/api/auth/verify', contactVerificationRoutes);
app.use('/api/auth/forgot-password', passwordResetRoutes);

app.post('/api/auth/login', loginLimiter, asyncRoute(async (req, res) => {
  const { identifier, email, phone, password, expected_role } = req.body || {};
  const loginId = String(identifier || email || phone || '').trim();
  if (!loginId || !password) {
    return res.status(400).json({ error: 'Email or mobile number and password are required.' });
  }

  const user = await findUserByIdentifier(loginId);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials. Check your email/mobile and password.' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'This account has been deactivated. Contact RentTrust support.' });
  }
  if (user.role === 'admin') {
    return res.status(403).json({ error: 'Administrators must sign in through the dedicated Admin Login portal.' });
  }

  // Strictly verify actual DB role matches the selected login portal (never trust frontend role!)
  const portalRole = String(expected_role || '').trim().toLowerCase();
  if (portalRole === 'tenant' && user.role !== 'tenant') {
    return res.status(403).json({
      error: 'This account is registered as a Property Owner, not a Tenant. Please use Owner Login.',
    });
  }
  if (portalRole === 'owner' && user.role !== 'owner') {
    return res.status(403).json({
      error: 'This account is registered as a Tenant, not a Property Owner. Please use Tenant Login.',
    });
  }

  if (!user.email_verified || !user.phone_verified) {
    const verificationToken = signToken(
      { uid: user.id, role: user.role, purpose: 'contact-verification' },
      15 * 60 * 1000
    );
    return res.status(403).json({
      error: 'Verify both your email address and mobile number before signing in.',
      verification_required: true,
      verification_token: verificationToken,
      user: sanitizeUser(user),
    });
  }

  if (needsPasswordRehash(user.password_hash)) {
    await execute('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hashPassword(password), toSqlDate(new Date()), user.id]);
  }

  const token = signToken({ uid: user.id, role: user.role });
  setSessionCookie(res, token);
  await logAudit(user.id, 'USER_LOGIN', 'user', user.id, `${user.role} signed in`);
  res.json({ user: sanitizeUser(user), token });
}));

app.post('/api/auth/admin-login', adminLoginLimiter, asyncRoute(async (req, res) => {
  const { identifier, email, phone, password } = req.body || {};
  const loginId = String(identifier || email || phone || '').trim();
  if (!loginId || !password) {
    return res.status(400).json({ error: 'Administrator email/mobile and password are required.' });
  }
  const user = await findUserByIdentifier(loginId);
  if (!user || user.role !== 'admin' || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid administrator credentials.' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'This administrator account is disabled.' });
  }

  if (needsPasswordRehash(user.password_hash)) {
    await execute('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hashPassword(password), toSqlDate(new Date()), user.id]);
  }

  const token = signToken({ uid: user.id, role: user.role });
  setSessionCookie(res, token);
  await logAudit(user.id, 'ADMIN_LOGIN', 'user', user.id, 'Administrator signed in via restricted portal.');
  res.json({ user: sanitizeUser(user), token });
}));

app.post('/api/auth/logout', (_, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', asyncRoute(async (req, res) => {
  if (!req.user) return res.json({ user: null, saved_ids: [], unread_notifications: 0 });
  const [savedSet, unreadRow, latestDoc] = await Promise.all([
    getSavedSet(req.user.id),
    queryOne('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [req.user.id]),
    queryOne('SELECT * FROM verifications WHERE user_id = ? ORDER BY id DESC LIMIT 1', [req.user.id]),
  ]);
  res.json({
    user: sanitizeUser(req.user),
    saved_ids: Array.from(savedSet),
    unread_notifications: Number(unreadRow.c),
    latest_document: latestDoc ? formatVerificationRow(latestDoc) : null,
  });
}));

// Profile & Settings
app.patch('/api/auth/profile', requireAuth, asyncRoute(async (req, res) => {
  const { name, occupation, organization, current_address } = req.body || {};
  const trimmedName = String(name || '').trim();
  if (!trimmedName || trimmedName.length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  }
  await execute(
    'UPDATE users SET name = ?, occupation = ?, organization = ?, current_address = ?, updated_at = ? WHERE id = ?',
    [
      trimmedName,
      String(occupation || '').trim().slice(0, 120),
      String(organization || '').trim().slice(0, 120),
      String(current_address || '').trim().slice(0, 260),
      toSqlDate(new Date()),
      req.user.id,
    ]
  );
  const updated = await queryOne('SELECT * FROM users WHERE id = ?', [req.user.id]);
  await logAudit(req.user.id, 'PROFILE_UPDATE', 'user', req.user.id, 'Updated profile details.');
  res.json({ user: sanitizeUser(updated) });
}));

app.post('/api/auth/profile/photo', requireAuth, (req, res, next) => {
  uploadAvatar.single('photo')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Select a profile photograph (JPG/PNG/WebP).' });
  const photoUrl = `/uploads/properties/profiles/${req.file.filename}`;
  await execute('UPDATE users SET profile_photo_url = ?, updated_at = ? WHERE id = ?', [photoUrl, toSqlDate(new Date()), req.user.id]);
  const updated = await queryOne('SELECT * FROM users WHERE id = ?', [req.user.id]);
  await logAudit(req.user.id, 'PROFILE_PHOTO_UPDATE', 'user', req.user.id, 'Updated profile photo.');
  res.json({ user: sanitizeUser(updated) });
}));

// Email / Mobile change with mandatory OTP re-verification
app.post('/api/auth/contact-change/send', requireAuth, otpSendLimiter, asyncRoute(async (req, res) => {
  const { channel, value } = req.body || {};
  if (!['email', 'phone'].includes(channel)) {
    return res.status(400).json({ error: 'Choose email or phone to update.' });
  }

  let normalized = '';
  if (channel === 'email') {
    normalized = String(value || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (normalized === req.user.email.toLowerCase()) {
      return res.status(400).json({ error: 'That is already your registered email address.' });
    }
    const existing = await queryOne('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?', [normalized, req.user.id]);
    if (existing) return res.status(409).json({ error: 'That email address is already registered.' });
    await execute('UPDATE users SET pending_email = ?, updated_at = ? WHERE id = ?', [normalized, toSqlDate(new Date()), req.user.id]);
  } else {
    normalized = normalizeIndianPhone(value);
    if (!normalized) {
      return res.status(400).json({ error: 'Enter a valid Indian mobile number (e.g., +919876543210).' });
    }
    if (normalized === normalizeIndianPhone(req.user.phone)) {
      return res.status(400).json({ error: 'That is already your registered mobile number.' });
    }
    if (await phoneExists(normalized, req.user.id)) {
      return res.status(409).json({ error: 'That mobile number is already registered.' });
    }
    await execute('UPDATE users SET pending_phone = ?, updated_at = ? WHERE id = ?', [normalized, toSqlDate(new Date()), req.user.id]);
  }

  const issued = await contactVerificationRoutes.issueChallenge(req.user.id, `change_${channel}`, normalized);
  if (!issued.ok) return res.status(issued.status).json({ error: issued.error });

  try {
    const phoneChannel = contactVerificationRoutes.getPhoneChannel();
    const delivery = await contactVerificationRoutes.deliverCode(channel, normalized, issued.code);
    const label = channel === 'email' ? 'email' : (phoneChannel === 'whatsapp' ? 'WhatsApp' : 'phone');
    return res.json({
      message: `Verification code sent to your new ${label} (${normalized}).`,
      pending_value: normalized,
      ...(delivery.development_code ? { development_code: delivery.development_code } : {}),
    });
  } catch (error) {
    console.error('Contact change delivery failed:', error.message);
    return res.status(503).json({ error: 'Could not send verification code. Check delivery configuration.' });
  }
}));

app.post('/api/auth/contact-change/confirm', requireAuth, otpVerifyLimiter, asyncRoute(async (req, res) => {
  const { channel, code } = req.body || {};
  if (!['email', 'phone'].includes(channel) || !/^\d{6}$/.test(String(code || ''))) {
    return res.status(400).json({ error: 'Enter the 6-digit verification code.' });
  }
  const result = await contactVerificationRoutes.verifyChallenge(req.user.id, `change_${channel}`, code);
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  const newVal = result.destination;
  if (!newVal) return res.status(400).json({ error: 'No pending contact change found.' });

  if (channel === 'email') {
    if (await queryOne('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?', [newVal.toLowerCase(), req.user.id])) {
      return res.status(409).json({ error: 'That email was claimed by another account.' });
    }
    await execute('UPDATE users SET email = ?, pending_email = NULL, email_verified = 1, updated_at = ? WHERE id = ?', [newVal, toSqlDate(new Date()), req.user.id]);
  } else {
    if (await phoneExists(newVal, req.user.id)) {
      return res.status(409).json({ error: 'That mobile number was claimed by another account.' });
    }
    await execute('UPDATE users SET phone = ?, pending_phone = NULL, phone_verified = 1, updated_at = ? WHERE id = ?', [newVal, toSqlDate(new Date()), req.user.id]);
  }

  const updated = await queryOne('SELECT * FROM users WHERE id = ?', [req.user.id]);
  await createNotification(req.user.id, 'system', `${channel === 'email' ? 'Email' : 'Mobile number'} updated`, `Your verified ${channel} was updated to ${newVal}.`);
  await logAudit(req.user.id, `CONTACT_CHANGE_${channel.toUpperCase()}`, 'user', req.user.id, `Updated verified ${channel}.`);
  res.json({ user: sanitizeUser(updated), message: `${channel === 'email' ? 'Email address' : 'Mobile number'} verified and updated!` });
}));

app.patch('/api/auth/notifications-prefs', requireAuth, asyncRoute(async (req, res) => {
  const incoming = req.body && typeof req.body === 'object' ? req.body : {};
  const current = parseNotifPrefs(req.user.notification_prefs_json);
  const next = {
    verification: incoming.verification !== undefined ? Boolean(incoming.verification) : current.verification,
    booking: incoming.booking !== undefined ? Boolean(incoming.booking) : current.booking,
    review: incoming.review !== undefined ? Boolean(incoming.review) : current.review,
    payment: incoming.payment !== undefined ? Boolean(incoming.payment) : current.payment,
    system: incoming.system !== undefined ? Boolean(incoming.system) : current.system,
  };
  await execute('UPDATE users SET notification_prefs_json = ?, updated_at = ? WHERE id = ?', [JSON.stringify(next), toSqlDate(new Date()), req.user.id]);
  res.json({ notification_prefs: next });
}));

app.post('/api/auth/change-password', requireAuth, asyncRoute(async (req, res) => {
  const { current_password, new_password, confirm_password } = req.body || {};
  if (typeof current_password !== 'string' || !current_password) {
    return res.status(400).json({ error: 'Current password is required.' });
  }
  if (!verifyPassword(current_password, req.user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  const strength = validatePasswordStrength(new_password);
  if (!strength.valid) {
    return res.status(400).json({ error: strength.error });
  }
  if (typeof confirm_password !== 'string' || new_password !== confirm_password) {
    return res.status(400).json({ error: 'New password and confirmation do not match.' });
  }
  if (current_password === new_password) {
    return res.status(400).json({ error: 'New password must be different from your current password.' });
  }
  await execute('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hashPassword(new_password), toSqlDate(new Date()), req.user.id]);
  await createNotification(req.user.id, 'system', 'Password changed', 'Your account password was changed from Settings.');
  await logAudit(req.user.id, 'PASSWORD_CHANGE', 'user', req.user.id, 'Account password updated.');
  res.json({ ok: true, message: 'Password updated successfully.' });
}));

app.delete('/api/auth/account', requireAuth, asyncRoute(async (req, res) => {
  if (!['tenant', 'owner'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Only tenant and owner accounts can be deleted here.' });
  }
  const { password, confirmation } = req.body || {};
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Enter your password to delete your account.' });
  }
  if (String(confirmation || '').trim().toLowerCase() !== req.user.email.toLowerCase()) {
    return res.status(400).json({ error: 'Type your account email exactly to confirm deletion.' });
  }
  if (!verifyPassword(password, req.user.password_hash)) {
    return res.status(401).json({ error: 'The password you entered is incorrect.' });
  }

  await logAudit(req.user.id, 'ACCOUNT_DELETE', 'user', req.user.id, `${req.user.role} permanently deleted their account.`);
  const { verifFiles, proofFiles, propFiles, deleted } = await withTransaction(async (tx) => {
    const vFiles = await tx.query('SELECT stored_filename, profile_photo_filename, selfie_filename, address_proof_filename, ownership_doc_filename, authorization_doc_filename FROM verifications WHERE user_id = ?', [req.user.id]);
    const pFiles = await tx.query('SELECT stored_filename FROM tenancy_proofs WHERE tenant_id = ?', [req.user.id]);
    const rawProps = req.user.role === 'owner'
      ? await tx.query('SELECT image_url FROM properties WHERE owner_id = ?', [req.user.id])
      : [];
    const prFiles = rawProps
      .map((r) => r.image_url && r.image_url.startsWith('/uploads/properties/') ? r.image_url.slice('/uploads/properties/'.length) : null)
      .filter(Boolean);
    const delRes = await tx.execute('DELETE FROM users WHERE id = ?', [req.user.id]);
    return { verifFiles: vFiles, proofFiles: pFiles, propFiles: prFiles, deleted: delRes.affectedRows };
  });
  if (!deleted) return res.status(404).json({ error: 'Account not found.' });

  const docList = [];
  for (const v of verifFiles) {
    [v.stored_filename, v.profile_photo_filename, v.selfie_filename, v.address_proof_filename, v.ownership_doc_filename, v.authorization_doc_filename].filter(Boolean).forEach((f) => docList.push({ dir: DOC_UPLOAD_DIR, f }));
  }
  for (const p of proofFiles) docList.push({ dir: DOC_UPLOAD_DIR, f: p.stored_filename });
  for (const f of propFiles) docList.push({ dir: PROP_UPLOAD_DIR, f });

  for (const { dir, f } of docList) {
    const safe = path.basename(f);
    if (safe && safe === f && !safe.startsWith('sample-')) {
      try { fs.unlinkSync(path.join(dir, safe)); } catch {}
    }
  }

  clearSessionCookie(res);
  res.json({ ok: true });
}));

// =======================
// Properties & Favourites
// =======================
app.get('/api/properties', asyncRoute(async (req, res) => {
  const { q, locality, category, property_type, furnishing, availability, tier, min_rent, max_rent, sort, limit } = req.query;
  const conditions = [];
  const params = [];

  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim()}%`;
    conditions.push('(p.title LIKE ? OR p.locality LIKE ? OR p.address LIKE ? OR p.property_type LIKE ? OR p.description LIKE ?)');
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (locality && locality !== 'All') { conditions.push('p.locality = ?'); params.push(String(locality)); }
  if (category && category !== 'All') { conditions.push('p.category = ?'); params.push(String(category)); }
  if (property_type && property_type !== 'All') { conditions.push('p.property_type = ?'); params.push(String(property_type)); }
  if (furnishing && furnishing !== 'All') { conditions.push('p.furnishing = ?'); params.push(String(furnishing)); }
  if (availability && availability !== 'All') { conditions.push('p.availability = ?'); params.push(String(availability)); }
  if (tier && tier !== 'all') {
    if (!req.user || req.user.role !== 'admin') {
      if (['pending', 'rejected'].includes(String(tier))) {
        return res.json({ properties: [], total: 0 });
      }
    }
    conditions.push('p.verification_tier = ?');
    params.push(String(tier));
  } else if (!req.user || req.user.role !== 'admin') {
    conditions.push("p.verification_tier IN ('verified', 'sample')");
  }
  if (min_rent !== undefined && min_rent !== '' && !Number.isNaN(Number(min_rent))) {
    conditions.push('p.rent_monthly >= ?'); params.push(Number(min_rent));
  }
  if (max_rent !== undefined && max_rent !== '' && !Number.isNaN(Number(max_rent))) {
    conditions.push('p.rent_monthly <= ?'); params.push(Number(max_rent));
  }

  let orderBy = 'ORDER BY p.id ASC';
  if (sort === 'price_asc') orderBy = 'ORDER BY p.rent_monthly ASC';
  else if (sort === 'price_desc') orderBy = 'ORDER BY p.rent_monthly DESC';
  else if (sort === 'newest') orderBy = 'ORDER BY p.created_at DESC, p.id DESC';
  else if (sort === 'title') orderBy = 'ORDER BY p.title ASC';

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitNum = limit ? Math.min(Math.max(Number(limit) || 50, 1), 100) : 100;

  const safeLimit = Math.min(Math.max(Number.parseInt(limitNum, 10) || 50, 1), 100);
  const rows = await query(`
    SELECT p.*, u.name AS owner_name, u.phone AS owner_phone, u.email AS owner_email, u.verification_status AS owner_verification_status,
      AVG(CASE WHEN r.moderation_status = 'published' THEN r.rating END) AS avg_rating,
      COUNT(DISTINCT CASE WHEN r.moderation_status = 'published' THEN r.id END) AS review_count
    FROM properties p
    LEFT JOIN users u ON u.id = p.owner_id
    LEFT JOIN reviews r ON r.property_id = p.id
    ${whereClause}
    GROUP BY p.id, u.name, u.phone, u.email, u.verification_status
    ${orderBy}
    LIMIT ${safeLimit}
  `, params);

  const [savedSet, approvedSet] = await Promise.all([
    getSavedSet(req.user ? req.user.id : null),
    getApprovedPropertySet(req.user ? req.user.id : null),
  ]);
  res.json({ properties: rows.map((row) => formatProperty(row, req.user, savedSet, approvedSet)), total: rows.length });
}));

app.get('/api/properties/:id', asyncRoute(async (req, res) => {
  const propId = Number(req.params.id);
  const row = await queryOne(`
    SELECT p.*, u.name AS owner_name, u.phone AS owner_phone, u.email AS owner_email, u.verification_status AS owner_verification_status,
      AVG(CASE WHEN r.moderation_status = 'published' THEN r.rating END) AS avg_rating,
      COUNT(DISTINCT CASE WHEN r.moderation_status = 'published' THEN r.id END) AS review_count
    FROM properties p
    LEFT JOIN users u ON u.id = p.owner_id
    LEFT JOIN reviews r ON r.property_id = p.id
    WHERE p.id = ?
    GROUP BY p.id, u.name, u.phone, u.email, u.verification_status
  `, [propId]);
  if (!row) return res.status(404).json({ error: 'Property listing not found.' });

  const [savedSet, approvedSet, proofSet] = await Promise.all([
    getSavedSet(req.user ? req.user.id : null),
    getApprovedPropertySet(req.user ? req.user.id : null),
    getVerifiedProofPropertySet(req.user ? req.user.id : null),
  ]);

  const isAdmin = req.user && req.user.role === 'admin';
  const reviews = await query(`
    SELECT r.id, r.owner_id, r.tenancy_proof_id, r.rating, r.owner_rating, r.title, r.comment, r.owner_review, r.target_type, r.moderation_status, r.admin_note,
      r.is_verified_stay, r.created_at, r.tenant_id, u.name AS tenant_name, u.verification_status AS tenant_verification
    FROM reviews r
    JOIN users u ON u.id = r.tenant_id
    WHERE r.property_id = ? AND (r.moderation_status = 'published' ${isAdmin ? 'OR 1=1' : ''} ${req.user ? 'OR r.tenant_id = ?' : ''})
    ORDER BY r.created_at DESC
  `, req.user ? [propId, req.user.id] : [propId]);

  let myRequest = null;
  let myReview = null;
  let canReview = false;
  let reviewBlockReason = '';
  let canRequest = false;
  let requestBlockReason = '';

  if (req.user) {
    const rawMyReq = await queryOne('SELECT * FROM bookings WHERE property_id = ? AND tenant_id = ? ORDER BY id DESC LIMIT 1', [propId, req.user.id]);
    myRequest = rawMyReq ? enrichBookingVisit(rawMyReq) : null;
    myReview = await queryOne("SELECT * FROM reviews WHERE property_id = ? AND tenant_id = ? AND target_type = 'property'", [propId, req.user.id]);

    if (req.user.role === 'tenant') {
      const elig = await getTenantReviewEligibility(req.user, propId);
      if (elig.eligible && !myReview) canReview = true;
      else if (!myReview) reviewBlockReason = elig.reason;

      if (row.availability !== 'Available') {
        requestBlockReason = 'This property is currently marked Unavailable.';
      } else if (myRequest && ['pending', 'approved'].includes(myRequest.status)) {
        requestBlockReason = `You already have an active ${myRequest.status} booking for this property.`;
      } else if (row.verification_tier === 'verified' && req.user.verification_status !== 'verified') {
        requestBlockReason = 'Verified listings require a document-verified tenant profile before requesting a visit or tenancy.';
      } else {
        canRequest = true;
      }
    } else if (req.user.id === row.owner_id) {
      requestBlockReason = 'You are the owner of this listing.';
      reviewBlockReason = 'Property owners cannot review their own listing.';
    } else {
      requestBlockReason = 'Bookings are available to Tenant accounts only.';
      reviewBlockReason = 'Only verified tenants with a confirmed visit can post reviews.';
    }
  } else {
    requestBlockReason = row.verification_tier === 'verified'
      ? 'Log in via Tenant Login with a verified tenant profile to unlock owner contact and submit a booking.'
      : 'Log in via Tenant Login to save this home or request a visit.';
    reviewBlockReason = 'Log in as a Verified Tenant and get the Owner to confirm your visit (by 10:00 AM IST on your selected visit date) to post a review.';
  }

  const similarRows = await query(`
    SELECT p.*, u.name AS owner_name,
      AVG(CASE WHEN r.moderation_status = 'published' THEN r.rating END) AS avg_rating,
      COUNT(DISTINCT CASE WHEN r.moderation_status = 'published' THEN r.id END) AS review_count
    FROM properties p
    LEFT JOIN users u ON u.id = p.owner_id
    LEFT JOIN reviews r ON r.property_id = p.id
    WHERE p.id != ? AND p.locality = ? AND p.verification_tier IN ('verified', 'sample')
    GROUP BY p.id, u.name
    LIMIT 3
  `, [propId, row.locality]);

  res.json({
    property: formatProperty(row, req.user, savedSet, approvedSet),
    reviews,
    my_request: myRequest || null,
    my_review: myReview || null,
    can_review: canReview,
    review_block_reason: reviewBlockReason,
    can_request: canRequest,
    request_block_reason: requestBlockReason,
    similar: similarRows.map((s) => formatProperty(s, req.user, savedSet, approvedSet)),
  });
}));

app.post('/api/properties/:id/save', requireRole('tenant'), asyncRoute(async (req, res) => {
  const propId = Number(req.params.id);
  if (!(await queryOne('SELECT id FROM properties WHERE id = ?', [propId]))) {
    return res.status(404).json({ error: 'Property not found.' });
  }
  const already = await queryOne('SELECT 1 FROM favourites WHERE user_id = ? AND property_id = ?', [req.user.id, propId]);
  if (already) {
    await execute('DELETE FROM favourites WHERE user_id = ? AND property_id = ?', [req.user.id, propId]);
    return res.json({ saved: false });
  }
  await execute('INSERT INTO favourites (user_id, property_id, created_at) VALUES (?, ?, ?)', [req.user.id, propId, toSqlDate(new Date())]);
  res.json({ saved: true });
}));

// =======================
// Bookings & Protected Reviews
// =======================
async function createBookingHandler(req, res) {
  const propId = Number(req.params.id || req.body?.property_id);
  const property = await queryOne('SELECT * FROM properties WHERE id = ?', [propId]);
  if (!property) return res.status(404).json({ error: 'Property not found.' });
  if (property.availability !== 'Available') return res.status(400).json({ error: 'This listing is currently unavailable.' });
  if (property.owner_id === req.user.id) return res.status(400).json({ error: 'You cannot book your own listing.' });

  if (property.verification_tier === 'verified' && req.user.verification_status !== 'verified') {
    return res.status(403).json({
      error: 'A document-verified tenant profile is required to book verified listings.',
      code: 'VERIFICATION_REQUIRED',
    });
  }

  const active = await queryOne("SELECT id, status FROM bookings WHERE property_id = ? AND tenant_id = ? AND status IN ('pending', 'approved')", [propId, req.user.id]);
  if (active) return res.status(409).json({ error: `You already have an active ${active.status} booking for this listing.` });

  const { request_type, move_in_date, duration_months, message } = req.body || {};
  const reqType = request_type === 'tenancy' ? 'tenancy' : 'visit';
  const selectedDate = String(move_in_date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
    return res.status(400).json({ error: 'Please select a valid visit / move-in date.' });
  }
  const deadlineMs = Date.parse(`${selectedDate}T10:00:00+05:30`);
  if (reqType === 'visit' && !Number.isNaN(deadlineMs) && Date.now() > deadlineMs) {
    return res.status(400).json({
      error: `The 10:00 AM IST visit confirmation window for ${selectedDate} has already passed. Please select tomorrow or a later date.`,
    });
  }
  const duration = Math.min(Math.max(Number(duration_months) || 11, 1), 36);
  const now = toSqlDate(new Date());

  const result = await execute(
    `INSERT INTO bookings (property_id, tenant_id, request_type, move_in_date, duration_months, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [propId, req.user.id, reqType, selectedDate, duration, String(message || '').trim().slice(0, 1000), now]
  );

  const created = await queryOne('SELECT * FROM bookings WHERE id = ?', [Number(result.insertId)]);
  await createNotification(property.owner_id, 'booking', 'New Booking Request', `${req.user.name} requested a ${reqType} for "${property.title}" on ${selectedDate}.`, '#/owner/bookings');
  await createNotification(req.user.id, 'booking', 'Booking Request Sent', `Your ${reqType} request for "${property.title}" (${selectedDate}) was sent. Reviews unlock only after your profile is Verified and Owner confirms Visited by 10:00 AM IST on that date.`, '#/dashboard/bookings');
  await logAudit(req.user.id, 'BOOKING_CREATE', 'booking', created.id, `Tenant submitted ${reqType} booking for "${property.title}" on ${selectedDate}`);
  res.status(201).json({ request: created, booking: created });
}

app.post('/api/properties/:id/requests', requireRole('tenant'), asyncRoute(createBookingHandler));
app.post('/api/bookings', requireRole('tenant'), asyncRoute(createBookingHandler));

async function cancelBookingHandler(req, res) {
  const reqId = Number(req.params.id);
  const row = await queryOne('SELECT b.*, p.owner_id, p.title FROM bookings b JOIN properties p ON p.id = b.property_id WHERE b.id = ? AND b.tenant_id = ?', [reqId, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Booking not found.' });
  if (row.status !== 'pending') return res.status(400).json({ error: 'Only pending bookings can be cancelled.' });
  await execute("UPDATE bookings SET status = 'cancelled', decided_at = ? WHERE id = ?", [toSqlDate(new Date()), reqId]);
  await createNotification(row.owner_id, 'booking', 'Booking Cancelled', `${req.user.name} cancelled their request for "${row.title}".`, '#/owner/bookings');
  await logAudit(req.user.id, 'BOOKING_CANCEL', 'booking', reqId, 'Tenant cancelled pending booking.');
  res.json({ ok: true });
}

app.patch('/api/requests/:id/cancel', requireRole('tenant'), asyncRoute(cancelBookingHandler));
app.patch('/api/bookings/:id/cancel', requireRole('tenant'), asyncRoute(cancelBookingHandler));

app.post('/api/properties/:id/reviews', requireRole('tenant'), asyncRoute(async (req, res) => {
  const propId = Number(req.params.id);
  const property = await queryOne('SELECT id, title, owner_id FROM properties WHERE id = ?', [propId]);
  if (!property) return res.status(404).json({ error: 'Property not found.' });

  const elig = await getTenantReviewEligibility(req.user, propId);
  const verifiedProof = await queryOne("SELECT id FROM tenancy_proofs WHERE property_id = ? AND tenant_id = ? AND status = 'verified' ORDER BY id DESC LIMIT 1", [propId, req.user.id]);

  if (!elig.eligible) {
    return res.status(403).json({
      error: elig.reason,
      code: elig.code,
    });
  }
  const approvedBooking = elig.visited_booking;

  const targetType = req.body?.target_type === 'owner' ? 'owner' : 'property';
  const existing = await queryOne('SELECT id FROM reviews WHERE property_id = ? AND tenant_id = ? AND target_type = ?', [propId, req.user.id, targetType]);
  if (existing) {
    return res.status(409).json({ error: `You have already submitted a ${targetType} review for this listing.` });
  }

  const ratingNum = Number(req.body?.rating);
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const comment = String(req.body?.comment || '').trim().slice(0, 1200);
  const hasOwnerRating = req.body?.owner_rating !== undefined && req.body?.owner_rating !== null && String(req.body.owner_rating).trim() !== '';
  const ownerRatingNum = hasOwnerRating ? Number(req.body.owner_rating) : null;
  const ownerReview = String(req.body?.owner_review || '').trim().slice(0, 1200) || null;
  if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) return res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
  if (ownerRatingNum !== null && (!Number.isInteger(ownerRatingNum) || ownerRatingNum < 1 || ownerRatingNum > 5)) {
    return res.status(400).json({ error: 'Owner rating must be between 1 and 5 stars.' });
  }
  if (!title || !comment) return res.status(400).json({ error: 'Review title and comment are required.' });

  const now = toSqlDate(new Date());
  const result = await execute(
    `INSERT INTO reviews (property_id, owner_id, tenant_id, booking_id, tenancy_proof_id, target_type, rating, owner_rating, title, comment, owner_review, moderation_status, is_verified_stay, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?)`,
    [
      propId,
      property.owner_id,
      req.user.id,
      approvedBooking ? approvedBooking.id : null,
      verifiedProof ? verifiedProof.id : null,
      targetType,
      ratingNum,
      ownerRatingNum,
      title,
      comment,
      ownerReview,
      now,
    ]
  );

  const review = await queryOne(`
    SELECT r.*, u.name AS tenant_name, u.verification_status AS tenant_verification
    FROM reviews r JOIN users u ON u.id = r.tenant_id WHERE r.id = ?
  `, [Number(result.insertId)]);

  await notifyAdmins('review', 'Review Pending Moderation', `${req.user.name} submitted a ${ratingNum}★ review for "${property.title}".`, '#/admin');
  await createNotification(req.user.id, 'review', 'Review Submitted', `Your review for "${property.title}" is pending admin moderation.`, '#/dashboard/reviews');
  await logAudit(req.user.id, 'REVIEW_CREATE', 'review', review.id, `Submitted ${targetType} review for "${property.title}" (${ratingNum}/5, pending moderation)`);
  res.status(201).json({ review });
}));

app.delete('/api/reviews/:id', requireAuth, asyncRoute(async (req, res) => {
  const reviewId = Number(req.params.id);
  const review = await queryOne('SELECT * FROM reviews WHERE id = ?', [reviewId]);
  if (!review) return res.status(404).json({ error: 'Review not found.' });
  if (req.user.role !== 'admin' && req.user.id !== review.tenant_id) {
    return res.status(403).json({ error: 'You cannot delete this review.' });
  }
  await execute('DELETE FROM reviews WHERE id = ?', [reviewId]);
  await logAudit(req.user.id, 'REVIEW_DELETE', 'review', reviewId, `Removed review #${reviewId}`);
  res.json({ ok: true });
}));

// =======================
// Verification Documents (Tenant Identity + Owner Identity + Owner Ownership Proof)
// =======================
const verificationUploadFields = uploadDoc.fields([
  { name: 'gov_id_doc', maxCount: 1 },
  { name: 'document', maxCount: 1 },
  { name: 'profile_photo', maxCount: 1 },
  { name: 'selfie_photo', maxCount: 1 },
  { name: 'address_proof_doc', maxCount: 1 },
  { name: 'ownership_doc', maxCount: 1 },
  { name: 'authorization_doc', maxCount: 1 },
]);

async function handleVerificationSubmit(req, res) {
  const files = req.files || {};
  const govDoc = (files.gov_id_doc && files.gov_id_doc[0]) || (files.document && files.document[0]) || null;
  const profilePhoto = (files.profile_photo && files.profile_photo[0]) || null;
  const selfiePhoto = (files.selfie_photo && files.selfie_photo[0]) || null;
  const addressProof = (files.address_proof_doc && files.address_proof_doc[0]) || null;
  const ownershipDoc = (files.ownership_doc && files.ownership_doc[0]) || null;
  const authDoc = (files.authorization_doc && files.authorization_doc[0]) || null;

  const b = req.body || {};
  const isOwner = req.user.role === 'owner';
  const kind = (isOwner && b.verification_kind === 'ownership') ? 'ownership' : 'identity';
  const primaryFile = kind === 'ownership' ? (ownershipDoc || govDoc) : govDoc;

  if (!primaryFile) {
    return res.status(400).json({
      error: kind === 'ownership'
        ? 'Please upload your property ownership proof document.'
        : 'Please upload your government ID document.',
    });
  }

  const rawDocType = String(b.doc_type || (kind === 'ownership' ? 'ownership_proof' : 'aadhaar')).toLowerCase();
  const docType = kind === 'ownership'
    ? (VALID_OWNER_DOC_TYPES.has(rawDocType) ? rawDocType : 'ownership_proof')
    : (VALID_GOV_ID_TYPES.has(rawDocType) ? rawDocType : 'aadhaar');

  const rawIdNum = String(b.doc_number || b.doc_number_masked || '').trim();
  const maskedId = maskIdNumber(docType, rawIdNum);
  // Encrypt sensitive ID reference with AES-256-GCM; NEVER store raw full Aadhaar plaintext!
  const encryptedId = (docType === 'aadhaar' ? encryptSensitive(maskedId) : encryptSensitive(rawIdNum));

  const legalName = String(b.legal_name || req.user.name).trim().slice(0, 120);
  const occupation = String(b.occupation || req.user.occupation || '').trim().slice(0, 120);
  const organization = String(b.organization || req.user.organization || '').trim().slice(0, 120);
  const currentAddress = String(b.current_address || req.user.current_address || '').trim().slice(0, 300);
  const propertyAddress = String(b.property_address || '').trim().slice(0, 300);
  const propertyId = b.property_id ? Number(b.property_id) || null : null;

  // Save profile photo URL if provided so user's avatar updates cleanly (only non-sensitive avatar)
  if (profilePhoto) {
    // Store privately inside DOC_UPLOAD_DIR for KYC review; keep user avatar URL separate or via settings photo endpoint
  }

  const now = toSqlDate(new Date());
  const { row, updatedUser } = await withTransaction(async (tx) => {
    const result = await tx.execute(
      `INSERT INTO verifications (
        user_id, role, verification_kind, property_id, legal_name, email, phone,
        occupation, organization, current_address, property_address,
        doc_type, doc_number_masked, doc_number_encrypted,
        original_filename, stored_filename, mime_type, size_bytes,
        profile_photo_filename, profile_photo_mime,
        selfie_filename, selfie_mime,
        address_proof_filename, address_proof_mime,
        ownership_doc_filename, ownership_doc_mime,
        authorization_doc_filename, authorization_doc_mime,
        status, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?)`,
      [
        req.user.id,
        isOwner ? 'owner' : 'tenant',
        kind,
        propertyId,
        legalName,
        req.user.email,
        req.user.phone,
        occupation,
        organization,
        currentAddress,
        propertyAddress,
        docType,
        maskedId,
        encryptedId,
        path.basename(primaryFile.originalname),
        primaryFile.filename,
        primaryFile.mimetype,
        primaryFile.size,
        profilePhoto ? profilePhoto.filename : null,
        profilePhoto ? profilePhoto.mimetype : null,
        selfiePhoto ? selfiePhoto.filename : null,
        selfiePhoto ? selfiePhoto.mimetype : null,
        addressProof ? addressProof.filename : null,
        addressProof ? addressProof.mimetype : null,
        ownershipDoc ? ownershipDoc.filename : null,
        ownershipDoc ? ownershipDoc.mimetype : null,
        authDoc ? authDoc.filename : null,
        authDoc ? authDoc.mimetype : null,
        now,
      ]
    );

    if (kind === 'identity') {
      await tx.execute(
        `UPDATE users SET occupation = ?, organization = ?, current_address = ?,
          verification_status = 'pending_review', verification_note = 'Documents submitted and pending admin review.', rejection_reason = '', updated_at = ?
        WHERE id = ?`,
        [occupation, organization, currentAddress, now, req.user.id]
      );
    }

    const inserted = await tx.queryOne('SELECT * FROM verifications WHERE id = ?', [Number(result.insertId)]);
    const userRow = await tx.queryOne('SELECT * FROM users WHERE id = ?', [req.user.id]);
    return { row: inserted, updatedUser: userRow };
  });

  await notifyAdmins(
    'verification',
    `New ${isOwner ? 'Owner' : 'Tenant'} ${kind === 'ownership' ? 'Ownership' : 'Identity'} Verification`,
    `${req.user.name} submitted ${docType.replace('_', ' ')} for review.`,
    '#/admin'
  );
  await createNotification(
    req.user.id,
    'verification',
    'Verification Submitted',
    `Your ${kind === 'ownership' ? 'property ownership' : 'identity'} documents are pending admin review.`,
    isOwner ? '#/owner/verification' : '#/dashboard/verification'
  );
  await logAudit(req.user.id, 'VERIFICATION_SUBMIT', 'verification', row.id, `Submitted ${req.user.role} ${kind} verification (${docType})`);

  res.status(201).json({
    verification: formatVerificationRow(row),
    document: formatVerificationRow(row),
    user: sanitizeUser(updatedUser),
  });
}

app.post('/api/verifications', requireRole('tenant', 'owner'), (req, res, next) => {
  verificationUploadFields(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, asyncRoute(handleVerificationSubmit));

// Backward-compatible alias
app.post('/api/tenant/documents', requireRole('tenant', 'owner'), (req, res, next) => {
  verificationUploadFields(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, asyncRoute(handleVerificationSubmit));

// Private document streaming (owning user or Admin ONLY)
app.get('/api/verifications/:id/file/:slot', requireAuth, asyncRoute(async (req, res) => {
  const row = await queryOne('SELECT * FROM verifications WHERE id = ?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: 'Verification record not found.' });
  if (req.user.role !== 'admin' && req.user.id !== row.user_id) {
    return res.status(403).json({ error: 'Access denied to this private document.' });
  }
  const slotMap = {
    primary: [row.stored_filename, row.mime_type, row.original_filename],
    profile_photo: [row.profile_photo_filename, row.profile_photo_mime, 'profile_photo'],
    selfie: [row.selfie_filename, row.selfie_mime, 'selfie'],
    address_proof: [row.address_proof_filename, row.address_proof_mime, 'address_proof'],
    ownership: [row.ownership_doc_filename, row.ownership_doc_mime, 'ownership_proof'],
    authorization: [row.authorization_doc_filename, row.authorization_doc_mime, 'authorization_doc'],
  };
  const target = slotMap[req.params.slot];
  if (!target || !target[0]) return res.status(404).json({ error: 'Requested document file not available.' });
  safeStreamFile(res, DOC_UPLOAD_DIR, target[0], target[1], target[2]);
}));

app.get('/api/documents/:id/file', requireAuth, asyncRoute(async (req, res) => {
  const row = await queryOne('SELECT * FROM verifications WHERE id = ?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: 'Document not found.' });
  if (req.user.role !== 'admin' && req.user.id !== row.user_id) {
    return res.status(403).json({ error: 'Access denied to this private document.' });
  }
  safeStreamFile(res, DOC_UPLOAD_DIR, row.stored_filename, row.mime_type, row.original_filename);
}));

// =======================
// Tenancy Proof Uploads
// =======================
app.post('/api/tenant/tenancy-proofs', requireRole('tenant'), (req, res, next) => {
  uploadDoc.single('proof_doc')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please select a tenancy proof document to upload.' });
  const propId = Number(req.body?.property_id);
  const property = await queryOne('SELECT id, title FROM properties WHERE id = ?', [propId]);
  if (!property) return res.status(404).json({ error: 'Please select a valid property.' });

  const bookingId = req.body?.booking_id ? Number(req.body.booking_id) || null : null;
  const proofType = ['rental_agreement', 'rent_receipt', 'utility_bill', 'move_in_letter'].includes(req.body?.proof_type)
    ? req.body.proof_type
    : 'rental_agreement';
  const notes = String(req.body?.notes || '').trim().slice(0, 500);
  const now = toSqlDate(new Date());

  const result = await execute(
    `INSERT INTO tenancy_proofs (booking_id, property_id, tenant_id, proof_type, original_filename, stored_filename, mime_type, size_bytes, notes, status, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?)`,
    [bookingId, propId, req.user.id, proofType, path.basename(req.file.originalname), req.file.filename, req.file.mimetype, req.file.size, notes, now]
  );

  const proof = await queryOne('SELECT * FROM tenancy_proofs WHERE id = ?', [Number(result.insertId)]);
  await notifyAdmins('verification', 'New Tenancy Proof Submitted', `${req.user.name} submitted tenancy proof for "${property.title}".`, '#/admin');
  await createNotification(req.user.id, 'verification', 'Tenancy Proof Submitted', `Your tenancy proof for "${property.title}" is pending admin review.`, '#/dashboard/tenancy-proof');
  await logAudit(req.user.id, 'TENANCY_PROOF_SUBMIT', 'tenancy_proof', proof.id, `Submitted ${proofType} for "${property.title}"`);
  res.status(201).json({ proof });
}));

app.get('/api/tenancy-proofs/:id/file', requireAuth, asyncRoute(async (req, res) => {
  const row = await queryOne(
    'SELECT tp.*, p.owner_id FROM tenancy_proofs tp JOIN properties p ON p.id = tp.property_id WHERE tp.id = ?',
    [Number(req.params.id)]
  );
  if (!row) return res.status(404).json({ error: 'Tenancy proof not found.' });
  if (req.user.role !== 'admin' && req.user.id !== row.tenant_id && req.user.id !== row.owner_id) {
    return res.status(403).json({ error: 'Access denied to this tenancy proof.' });
  }
  safeStreamFile(res, DOC_UPLOAD_DIR, row.stored_filename, row.mime_type, row.original_filename);
}));

// =======================
// Notifications
// =======================
app.get('/api/notifications', requireAuth, asyncRoute(async (req, res) => {
  const list = await query('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 80', [req.user.id]);
  const unread = list.filter((n) => !n.is_read).length;
  res.json({ notifications: list, unread_count: unread });
}));

app.patch('/api/notifications/:id/read', requireAuth, asyncRoute(async (req, res) => {
  await execute('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
}));

app.post('/api/notifications/read-all', requireAuth, asyncRoute(async (req, res) => {
  await execute('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user.id]);
  res.json({ ok: true });
}));

// =======================
// Subscriptions & Payments (Online-only Premium -> Admin, Cash/Online Tenant -> Owner, Verified Property -> Owner & Admin)
// =======================
const ONLINE_PAYMENT_METHODS = new Set(['Online - UPI', 'Online - Card', 'Online - Net Banking']);
const ALLOWED_PURPOSES = new Set(['Rent', 'Security Deposit', 'Rent + Deposit', 'Booking Advance']);

function parseBookingId(planName) {
  const m = /^booking:(\d+)$/.exec(String(planName || ''));
  return m ? Number(m[1]) : null;
}

function parsePropertyId(billingCycle) {
  const m = /^property:(\d+)$/.exec(String(billingCycle || ''));
  return m ? Number(m[1]) : null;
}

function splitPaymentNote(description) {
  const raw = String(description || '');
  const idx = raw.indexOf(' | Note: ');
  if (idx === -1) return { base: raw, note: '' };
  return { base: raw.slice(0, idx), note: raw.slice(idx + 9).trim() };
}

function appendPaymentNote(description, note) {
  const { base } = splitPaymentNote(description);
  const cleanNote = String(note || '').replace(/\s+/g, ' ').trim();
  if (!cleanNote) return base.slice(0, 350);
  const suffix = ` | Note: ${cleanNote}`;
  return (base.slice(0, Math.max(0, 350 - suffix.length)) + suffix).slice(0, 350);
}

function validateAndFormatOnlineMethod(body) {
  const method = String(body?.payment_method || '').trim();
  if (!ONLINE_PAYMENT_METHODS.has(method)) {
    return { error: 'Please select a valid online payment method (UPI, Card, or Net Banking).' };
  }
  const detail = String(body?.payment_detail || '').trim();
  if (method === 'Online - UPI') {
    if (!detail || !/^[^\s@]+@[^\s@]+$/.test(detail)) {
      return { error: 'Enter a valid demo UPI ID (for example: demo@upi).' };
    }
    return { method, detailLabel: `UPI ${detail.slice(0, 40)}` };
  }
  if (method === 'Online - Card') {
    const digits = detail.replace(/\D/g, '');
    if (digits.length < 12 || digits.length > 19) {
      return { error: 'Enter a valid 12–19 digit demo card number (no real card needed).' };
    }
    const last4 = digits.slice(-4);
    // Never store raw card number or CVV — masked last 4 digits only.
    return { method, detailLabel: `Card ****${last4}` };
  }
  if (!detail || detail.length < 2) {
    return { error: 'Please select a bank for Net Banking.' };
  }
  return { method, detailLabel: `Bank: ${detail.slice(0, 40)}` };
}

const LISTING_FEE_INR = 1000;

function enrichPaymentRow(row) {
  if (!row) return row;
  const bookingId = parseBookingId(row.plan_name);
  const propertyId = parsePropertyId(row.billing_cycle);
  const { base, note } = splitPaymentNote(row.description);
  const isListingFee = row.plan_name === 'listing_fee';
  const isPremium = row.plan_name === 'premium' && (row.record_type === 'subscription' || row.record_type === 'payment');
  const isBookingPayment = bookingId !== null;
  const paymentCategory = isListingFee
    ? 'listing_fee'
    : isBookingPayment
      ? (row.property_verification_tier === 'verified' ? 'verified_property' : 'booking')
      : isPremium
        ? 'premium'
        : 'plan';
  return {
    ...row,
    booking_id: bookingId,
    property_id: propertyId,
    description_clean: base,
    decision_note: note,
    is_listing_fee: isListingFee,
    is_premium: isPremium,
    is_booking_payment: isBookingPayment,
    is_verified_property: row.property_verification_tier === 'verified',
    payment_category: paymentCategory,
    display_status: row.payment_status === 'failed' && row.subscription_status === 'rejected'
      ? 'rejected'
      : row.payment_status,
  };
}

app.get('/api/payments', requireAuth, asyncRoute(async (req, res) => {
  const rows = await query(`
    SELECT sp.*, p.title AS property_title, p.verification_tier AS property_verification_tier,
      o.name AS owner_name, o.id AS owner_id
    FROM subscriptions_payments sp
    LEFT JOIN properties p ON p.id = CASE WHEN sp.billing_cycle LIKE 'property:%' THEN CAST(SUBSTRING(sp.billing_cycle, 10) AS UNSIGNED) ELSE NULL END
    LEFT JOIN users o ON o.id = p.owner_id
    WHERE sp.user_id = ?
    ORDER BY sp.created_at DESC, sp.id DESC
  `, [req.user.id]);
  const records = rows.map(enrichPaymentRow);
  res.json({
    current_plan: req.user.subscription_plan || 'standard',
    plans: req.user.role === 'owner' ? [] : PLANS.tenant,
    listing_fee_inr: LISTING_FEE_INR,
    records,
  });
}));

// Premium subscription checkout -> Tenant only (Owners pay ₹1,000 per property listing instead of Standard/Premium plans!)
app.post('/api/subscriptions/upgrade', requireRole('tenant', 'owner'), asyncRoute(async (req, res) => {
  if (req.user.role === 'owner') {
    return res.status(400).json({
      error: `Owners do not pay for Standard or Premium plans. Pay the ₹${LISTING_FEE_INR.toLocaleString('en-IN')} listing fee when submitting each property.`,
    });
  }
  const targetPlan = req.body?.plan_name === 'standard' ? 'standard' : 'premium';
  const planList = PLANS.tenant;
  const plan = planList.find((p) => p.id === targetPlan) || planList[0];
  const now = new Date();
  const nowSql = toSqlDate(now);
  const txnRef = `TXN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const receipt = `RT-REC-${Math.floor(100000 + Math.random() * 900000)}`;

  if (targetPlan === 'standard') {
    const { record, updatedUser } = await withTransaction(async (tx) => {
      await tx.execute('UPDATE users SET subscription_plan = ?, updated_at = ? WHERE id = ?', ['standard', nowSql, req.user.id]);
      const ins = await tx.execute(
        `INSERT INTO subscriptions_payments (user_id, record_type, plan_name, billing_cycle, subscription_status, amount_inr, payment_method, payment_status, transaction_ref, receipt_number, description, valid_until, created_at)
         VALUES (?, 'subscription', 'standard', 'monthly', 'active', 0, 'Free Plan', 'paid', ?, ?, ?, NULL, ?)`,
        [req.user.id, txnRef, receipt, `Switched to ${plan.name} (Free plan)`, nowSql]
      );
      const rec = await tx.queryOne('SELECT * FROM subscriptions_payments WHERE id = ?', [Number(ins.insertId)]);
      const usr = await tx.queryOne('SELECT * FROM users WHERE id = ?', [req.user.id]);
      return { record: rec, updatedUser: usr };
    });
    await logAudit(req.user.id, 'PLAN_SWITCH_STANDARD', 'subscription', record.id, `Switched to Standard (${receipt})`);
    return res.json({ ok: true, user: sanitizeUser(updatedUser), record: enrichPaymentRow(record), message: `Switched to ${plan.name}.` });
  }

  // Premium: strictly ONLINE ONLY (no Cash) and must be accepted by Admin before unlocking
  const rawMethod = String(req.body?.payment_method || '').trim();
  if (/cash/i.test(rawMethod)) {
    return res.status(400).json({ error: 'Premium subscription accepts online payments only (UPI, Card, or Net Banking).' });
  }
  const validated = validateAndFormatOnlineMethod(req.body);
  if (validated.error) return res.status(400).json({ error: validated.error });

  const pendingExisting = await queryOne(
    `SELECT id FROM subscriptions_payments
     WHERE user_id = ? AND record_type = 'subscription' AND plan_name = 'premium' AND payment_status = 'pending'
     LIMIT 1`,
    [req.user.id]
  );
  if (pendingExisting) {
    return res.status(409).json({ error: 'You already have a Premium payment pending Admin confirmation. Please wait for approval or rejection.' });
  }

  const desc = `${plan.name} monthly subscription (Demo Online · ${validated.detailLabel})`.slice(0, 350);
  const ins = await execute(
    `INSERT INTO subscriptions_payments (user_id, record_type, plan_name, billing_cycle, subscription_status, amount_inr, payment_method, payment_status, transaction_ref, receipt_number, description, valid_until, created_at)
     VALUES (?, 'subscription', 'premium', 'monthly', 'pending_admin', ?, ?, 'pending', ?, ?, ?, NULL, ?)`,
    [req.user.id, plan.price_inr, validated.method, txnRef, receipt, desc, nowSql]
  );
  const rec = await queryOne('SELECT * FROM subscriptions_payments WHERE id = ?', [Number(ins.insertId)]);

  await notifyAdmins(
    'payment',
    `New Premium Payment (${req.user.role === 'owner' ? 'Owner' : 'Tenant'})`,
    `${req.user.name} submitted ₹${plan.price_inr} via ${validated.method} (${receipt}) for ${plan.name}. Accept or reject to unlock Premium access.`,
    '#/admin'
  );
  await createNotification(
    req.user.id,
    'payment',
    'Premium Payment Pending Admin Approval',
    `Your online payment of ₹${plan.price_inr} (${receipt}) was sent to Admin. Premium access will unlock once Admin accepts it.`,
    req.user.role === 'owner' ? '#/owner/premium' : '#/dashboard/premium'
  );
  await logAudit(req.user.id, 'PREMIUM_PAYMENT_SUBMITTED', 'payment', rec.id, `Submitted ₹${plan.price_inr} ${validated.method} (${receipt}) for ${plan.name} — pending admin`);
  res.status(201).json({
    ok: true,
    pending: true,
    user: sanitizeUser(req.user),
    record: enrichPaymentRow(rec),
    message: `Payment of ₹${plan.price_inr} submitted to Admin. Premium access unlocks after Admin accepts it.`,
  });
}));

// Tenant -> Owner booking/rent payment (Cash OR Online sandbox; ALWAYS pending until Owner/Admin accepts)
app.post('/api/tenant/bookings/:id/pay', requireRole('tenant'), asyncRoute(async (req, res) => {
  const bookingId = Number(req.params.id);
  const booking = await queryOne(`
    SELECT b.*, p.id AS prop_id, p.title AS property_title, p.owner_id, p.rent_monthly, p.deposit, p.verification_tier
    FROM bookings b
    JOIN properties p ON p.id = b.property_id
    WHERE b.id = ? AND b.tenant_id = ?
  `, [bookingId, req.user.id]);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  if (booking.status !== 'approved') {
    return res.status(400).json({ error: 'You can only make payments after the Owner approves your booking.' });
  }

  const pendingDup = await queryOne(
    `SELECT id FROM subscriptions_payments
     WHERE user_id = ? AND record_type = 'payment' AND plan_name = ? AND payment_status = 'pending'
     LIMIT 1`,
    [req.user.id, `booking:${bookingId}`]
  );
  if (pendingDup) {
    return res.status(409).json({ error: 'Payment pending — you already have a payment awaiting confirmation for this booking.' });
  }

  const rawMethod = String(req.body?.payment_method || '').trim();
  const isCash = rawMethod.toLowerCase() === 'cash';
  let method = 'Cash';
  let detailLabel = 'Cash handover';
  if (!isCash) {
    const validated = validateAndFormatOnlineMethod(req.body);
    if (validated.error) return res.status(400).json({ error: validated.error });
    method = validated.method;
    detailLabel = `Demo ${validated.detailLabel}`;
  } else {
    const note = String(req.body?.payment_detail || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (note) detailLabel = `Cash (${note})`;
  }

  const amount = Math.round(Number(req.body?.amount_inr || 0));
  if (!Number.isFinite(amount) || amount < 100 || amount > 1000000) {
    return res.status(400).json({ error: 'Enter a valid payment amount between ₹100 and ₹10,00,000.' });
  }

  const purpose = ALLOWED_PURPOSES.has(String(req.body?.purpose || '')) ? String(req.body.purpose) : 'Rent';
  const isVerifiedProp = booking.verification_tier === 'verified';
  const nowSql = toSqlDate(new Date());
  const txnPrefix = isCash ? 'CASH' : 'TXN';
  const txnRef = `${txnPrefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const receipt = `RT-PAY-${Math.floor(100000 + Math.random() * 900000)}`;
  const desc = `${purpose} payment for "${booking.property_title.slice(0, 90)}" (${detailLabel})${isVerifiedProp ? ' [Verified Property]' : ''}`.slice(0, 350);

  const ins = await execute(
    `INSERT INTO subscriptions_payments (user_id, record_type, plan_name, billing_cycle, subscription_status, amount_inr, payment_method, payment_status, transaction_ref, receipt_number, description, valid_until, created_at)
     VALUES (?, 'payment', ?, ?, 'pending_owner', ?, ?, 'pending', ?, ?, ?, NULL, ?)`,
    [req.user.id, `booking:${bookingId}`, `property:${booking.prop_id}`, amount, method, txnRef, receipt, desc, nowSql]
  );
  const rec = await queryOne(`
    SELECT sp.*, p.title AS property_title, p.verification_tier AS property_verification_tier, o.name AS owner_name, o.id AS owner_id
    FROM subscriptions_payments sp
    LEFT JOIN properties p ON p.id = ?
    LEFT JOIN users o ON o.id = p.owner_id
    WHERE sp.id = ?
  `, [booking.prop_id, Number(ins.insertId)]);

  const kindText = isCash ? 'Cash payment' : `${method} payment`;
  await createNotification(
    booking.owner_id,
    'payment',
    `New ${isCash ? 'Cash' : 'Online'} Payment Received`,
    `${req.user.name} submitted a ₹${amount.toLocaleString('en-IN')} ${kindText} for "${booking.property_title}" (${purpose}, ${receipt}). Please Accept or Reject.`,
    '#/owner/payments'
  );
  await createNotification(
    req.user.id,
    'payment',
    'Payment Pending Confirmation',
    `Your ₹${amount.toLocaleString('en-IN')} ${kindText} for "${booking.property_title}" (${receipt}) is pending until the Owner${isVerifiedProp ? ' or Admin' : ''} confirms receipt.`,
    '#/dashboard/payments'
  );
  if (isVerifiedProp) {
    await notifyAdmins(
      'payment',
      'Verified Property Payment Pending',
      `${req.user.name} submitted ₹${amount.toLocaleString('en-IN')} (${method}, ${receipt}) for verified property "${booking.property_title}". Accept or reject in Admin Payments.`,
      '#/admin'
    );
  }
  await logAudit(req.user.id, 'TENANT_PAYMENT_SUBMITTED', 'payment', rec.id, `Booking #${bookingId} ₹${amount} via ${method} (${receipt})`);
  res.status(201).json({
    ok: true,
    record: enrichPaymentRow(rec),
    message: isCash
      ? 'Cash payment recorded! Status stays Pending until the Owner confirms receiving your cash.'
      : 'Online payment submitted! Status stays Pending until the Owner confirms receipt.',
  });
}));

// Owner Accept / Reject incoming Tenant booking payment
app.patch('/api/owner/payments/:id/decision', requireRole('owner'), asyncRoute(async (req, res) => {
  const paymentId = Number(req.params.id);
  const decision = String(req.body?.decision || '').toLowerCase();
  if (!['accept', 'reject'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be accept or reject.' });
  }
  const note = String(req.body?.note || '').trim().slice(0, 200);
  if (decision === 'reject' && !note) {
    return res.status(400).json({ error: 'Please provide a reason for rejecting this payment.' });
  }

  const payment = await queryOne(`
    SELECT sp.*, p.id AS prop_id, p.title AS property_title, p.owner_id, p.verification_tier, u.name AS tenant_name
    FROM subscriptions_payments sp
    JOIN properties p ON p.id = CASE WHEN sp.billing_cycle LIKE 'property:%' THEN CAST(SUBSTRING(sp.billing_cycle, 10) AS UNSIGNED) ELSE NULL END
    JOIN users u ON u.id = sp.user_id
    WHERE sp.id = ? AND sp.record_type = 'payment' AND sp.plan_name LIKE 'booking:%'
  `, [paymentId]);
  if (!payment) return res.status(404).json({ error: 'Tenant payment record not found.' });
  if (payment.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only manage payments for your own properties.' });
  }
  if (payment.payment_status !== 'pending') {
    return res.status(400).json({ error: `This payment has already been marked ${payment.payment_status}.` });
  }

  const nextPaymentStatus = decision === 'accept' ? 'paid' : 'failed';
  const nextSubStatus = decision === 'accept' ? 'accepted' : 'rejected';
  const updatedDesc = appendPaymentNote(payment.description, note || (decision === 'accept' ? `Accepted by owner ${req.user.name}` : ''));

  await execute(
    'UPDATE subscriptions_payments SET payment_status = ?, subscription_status = ?, description = ? WHERE id = ?',
    [nextPaymentStatus, nextSubStatus, updatedDesc, paymentId]
  );

  await createNotification(
    payment.user_id,
    'payment',
    decision === 'accept' ? 'Payment Accepted — Done!' : 'Payment Rejected — Remake Required',
    decision === 'accept'
      ? `Payment done! Owner confirmed your ₹${payment.amount_inr.toLocaleString('en-IN')} ${payment.payment_method} payment for "${payment.property_title}" (${payment.receipt_number}).`
      : `Owner rejected your ₹${payment.amount_inr.toLocaleString('en-IN')} payment for "${payment.property_title}" (${payment.receipt_number}). Reason: ${note}. You can remake the payment.`,
    '#/dashboard/payments'
  );
  if (payment.verification_tier === 'verified') {
    await notifyAdmins(
      'payment',
      `Verified Property Payment ${decision === 'accept' ? 'Accepted' : 'Rejected'}`,
      `Owner ${req.user.name} ${decision === 'accept' ? 'accepted' : 'rejected'} ₹${payment.amount_inr.toLocaleString('en-IN')} (${payment.receipt_number}) from ${payment.tenant_name}.`,
      '#/admin'
    );
  }
  await logAudit(req.user.id, `OWNER_PAYMENT_${decision.toUpperCase()}ED`, 'payment', paymentId, `${payment.receipt_number} ₹${payment.amount_inr} ${decision}ed. ${note}`);
  res.json({ ok: true, payment_status: nextPaymentStatus, subscription_status: nextSubStatus });
}));

// Admin Accept / Reject Premium subscription payments AND Verified-property/booking payments
app.patch('/api/admin/payments/:id/decision', requireRole('admin'), asyncRoute(async (req, res) => {
  const paymentId = Number(req.params.id);
  const decision = String(req.body?.decision || '').toLowerCase();
  if (!['accept', 'reject'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be accept or reject.' });
  }
  const note = String(req.body?.note || '').trim().slice(0, 200);
  if (decision === 'reject' && !note) {
    return res.status(400).json({ error: 'Please provide a reason for rejecting this payment.' });
  }

  const payment = await queryOne(`
    SELECT sp.*, u.name AS payer_name, u.role AS payer_role,
      p.title AS property_title, p.owner_id, p.verification_tier
    FROM subscriptions_payments sp
    JOIN users u ON u.id = sp.user_id
    LEFT JOIN properties p ON p.id = CASE WHEN sp.billing_cycle LIKE 'property:%' THEN CAST(SUBSTRING(sp.billing_cycle, 10) AS UNSIGNED) ELSE NULL END
    WHERE sp.id = ?
  `, [paymentId]);
  if (!payment) return res.status(404).json({ error: 'Payment record not found.' });
  if (payment.payment_status !== 'pending') {
    return res.status(400).json({ error: `This payment has already been marked ${payment.payment_status}.` });
  }

  const isListingFee = payment.plan_name === 'listing_fee';
  const propertyId = parsePropertyId(payment.billing_cycle);
  const rawListingTier = String(req.body?.listing_tier || '').toLowerCase();
  const listingTier = rawListingTier === 'verified' ? 'verified' : 'sample';
  const isPremium = payment.record_type === 'subscription' && payment.plan_name === 'premium';
  const nextPaymentStatus = decision === 'accept' ? 'paid' : 'failed';
  const nextSubStatus = decision === 'accept' ? (isPremium ? 'active' : 'accepted') : 'rejected';
  const validUntil = (isPremium && decision === 'accept')
    ? toSqlDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
    : null;
  const defaultAcceptNote = isListingFee
    ? (listingTier === 'verified'
      ? 'Physically verified by RentTrust Admin — direct verified booking enabled.'
      : 'Approved as Standard listing (not physically inspected yet).')
    : `Accepted by admin ${req.user.name}`;
  const updatedDesc = appendPaymentNote(payment.description, note || (decision === 'accept' ? defaultAcceptNote : ''));
  const nowSql = toSqlDate(new Date());

  await withTransaction(async (tx) => {
    await tx.execute(
      'UPDATE subscriptions_payments SET payment_status = ?, subscription_status = ?, valid_until = ?, description = ? WHERE id = ?',
      [nextPaymentStatus, nextSubStatus, validUntil, updatedDesc, paymentId]
    );
    if (isPremium && decision === 'accept') {
      await tx.execute('UPDATE users SET subscription_plan = ?, updated_at = ? WHERE id = ?', ['premium', nowSql, payment.user_id]);
    }
    if (isListingFee && propertyId) {
      if (decision === 'accept') {
        await tx.execute(
          "UPDATE properties SET verification_tier = ?, availability = 'Available', verification_note = ?, updated_at = ? WHERE id = ?",
          [listingTier, note || defaultAcceptNote, nowSql, propertyId]
        );
      } else {
        await tx.execute(
          "UPDATE properties SET verification_tier = 'rejected', availability = 'Unavailable', verification_note = ?, updated_at = ? WHERE id = ?",
          [note, nowSql, propertyId]
        );
      }
    }
  });

  if (isListingFee) {
    const tierLabel = listingTier === 'verified' ? 'Verified (Physically Inspected)' : 'Standard';
    await createNotification(
      payment.user_id,
      'verification',
      decision === 'accept' ? `Property Approved as ${tierLabel}!` : 'Property Listing Rejected — Remake Payment',
      decision === 'accept'
        ? `Your ₹${LISTING_FEE_INR.toLocaleString('en-IN')} listing fee (${payment.receipt_number}) was accepted! "${payment.property_title || 'Your property'}" is now LIVE as ${tierLabel}.${note ? ` Note: ${note}` : ''}`
        : `Admin rejected your listing request and ₹${LISTING_FEE_INR.toLocaleString('en-IN')} fee (${payment.receipt_number}) for "${payment.property_title || 'property'}". Reason: ${note}. You can remake the ₹1,000 payment from My Properties.`,
      '#/owner/properties'
    );
  } else if (isPremium) {
    const link = payment.payer_role === 'owner' ? '#/owner/payments' : '#/dashboard/premium';
    await createNotification(
      payment.user_id,
      'payment',
      decision === 'accept' ? 'Premium Access Unlocked!' : 'Premium Payment Rejected',
      decision === 'accept'
        ? `Admin accepted your ₹${payment.amount_inr.toLocaleString('en-IN')} payment (${payment.receipt_number}). You now have full Premium access!`
        : `Admin rejected your Premium payment (${payment.receipt_number}). Reason: ${note}. Please remake the online payment to unlock Premium.`,
      link
    );
  } else {
    await createNotification(
      payment.user_id,
      'payment',
      decision === 'accept' ? 'Payment Accepted — Done!' : 'Payment Rejected — Remake Required',
      decision === 'accept'
        ? `Payment done! Admin confirmed your ₹${payment.amount_inr.toLocaleString('en-IN')} payment for "${payment.property_title || 'booking'}" (${payment.receipt_number}).`
        : `Admin rejected your ₹${payment.amount_inr.toLocaleString('en-IN')} payment (${payment.receipt_number}). Reason: ${note}. You can remake the payment.`,
      '#/dashboard/payments'
    );
    if (payment.owner_id) {
      await createNotification(
        payment.owner_id,
        'payment',
        `Admin ${decision === 'accept' ? 'Confirmed' : 'Rejected'} Tenant Payment`,
        `Admin ${decision === 'accept' ? 'accepted' : 'rejected'} ${payment.payer_name}'s ₹${payment.amount_inr.toLocaleString('en-IN')} payment (${payment.receipt_number}) for "${payment.property_title || 'property'}".`,
        '#/owner/payments'
      );
    }
  }

  await logAudit(
    req.user.id,
    `ADMIN_PAYMENT_${decision.toUpperCase()}ED`,
    'payment',
    paymentId,
    `${payment.receipt_number} (${isListingFee ? `listing_fee:${listingTier}` : isPremium ? 'premium' : 'booking'}) ₹${payment.amount_inr} ${decision}ed. ${note}`
  );
  res.json({ ok: true, payment_status: nextPaymentStatus, subscription_status: nextSubStatus, listing_tier: isListingFee && decision === 'accept' ? listingTier : null });
}));

// =======================
// Tenant Dashboard (Strictly Tenant role!)
// =======================
app.get('/api/tenant/dashboard', requireRole('tenant'), asyncRoute(async (req, res) => {
  const [
    rawDocs,
    rawBookings,
    tenancyProofs,
    savedRows,
    approvedSet,
    reviews,
    notifications,
    payments,
    eligibleProperties,
  ] = await Promise.all([
    query(`
      SELECT v.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone, r.name AS reviewer_name
      FROM verifications v
      JOIN users u ON u.id = v.user_id
      LEFT JOIN users r ON r.id = v.reviewed_by
      WHERE v.user_id = ?
      ORDER BY v.id DESC
    `, [req.user.id]),
    query(`
      SELECT b.*, p.title AS property_title, p.locality, p.property_type, p.rent_monthly, p.deposit,
        p.image_url, p.verification_tier, p.availability, p.contact_phone, p.contact_email, u.name AS owner_name,
        (SELECT id FROM reviews rv WHERE rv.property_id = p.id AND rv.tenant_id = b.tenant_id AND rv.target_type = 'property' LIMIT 1) AS review_id
      FROM bookings b
      JOIN properties p ON p.id = b.property_id
      JOIN users u ON u.id = p.owner_id
      WHERE b.tenant_id = ?
      ORDER BY b.created_at DESC
    `, [req.user.id]),
    query(`
      SELECT tp.*, p.title AS property_title, p.locality, r.name AS reviewer_name
      FROM tenancy_proofs tp
      JOIN properties p ON p.id = tp.property_id
      LEFT JOIN users r ON r.id = tp.reviewed_by
      WHERE tp.tenant_id = ?
      ORDER BY tp.submitted_at DESC
    `, [req.user.id]),
    query(`
      SELECT p.*, u.name AS owner_name, sp.created_at AS saved_at,
        AVG(CASE WHEN rv.moderation_status = 'published' THEN rv.rating END) AS avg_rating,
        COUNT(DISTINCT CASE WHEN rv.moderation_status = 'published' THEN rv.id END) AS review_count
      FROM favourites sp
      JOIN properties p ON p.id = sp.property_id
      LEFT JOIN users u ON u.id = p.owner_id
      LEFT JOIN reviews rv ON rv.property_id = p.id
      WHERE sp.user_id = ?
      GROUP BY p.id, u.name, sp.created_at
      ORDER BY sp.created_at DESC
    `, [req.user.id]),
    getApprovedPropertySet(req.user.id),
    query(`
      SELECT r.*, p.title AS property_title, p.locality
      FROM reviews r JOIN properties p ON p.id = r.property_id
      WHERE r.tenant_id = ? ORDER BY r.created_at DESC
    `, [req.user.id]),
    query('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 60', [req.user.id]),
    query(`
      SELECT sp.*, p.title AS property_title, p.verification_tier AS property_verification_tier,
        o.name AS owner_name, o.id AS owner_id
      FROM subscriptions_payments sp
      LEFT JOIN properties p ON p.id = CASE WHEN sp.billing_cycle LIKE 'property:%' THEN CAST(SUBSTRING(sp.billing_cycle, 10) AS UNSIGNED) ELSE NULL END
      LEFT JOIN users o ON o.id = p.owner_id
      WHERE sp.user_id = ?
      ORDER BY sp.created_at DESC, sp.id DESC
    `, [req.user.id]),
    query(`
      SELECT DISTINCT p.id, p.title, p.locality
      FROM properties p
      LEFT JOIN bookings b ON b.property_id = p.id AND b.tenant_id = ? AND b.status = 'approved'
      LEFT JOIN tenancy_proofs tp ON tp.property_id = p.id AND tp.tenant_id = ? AND tp.status = 'verified'
      WHERE b.id IS NOT NULL OR tp.id IS NOT NULL
    `, [req.user.id, req.user.id]),
  ]);

  const docs = rawDocs.map(formatVerificationRow);
  const enrichedPayments = payments.map(enrichPaymentRow);
  const latestPaymentByBooking = new Map();
  for (const pay of enrichedPayments) {
    if (pay.booking_id && !latestPaymentByBooking.has(pay.booking_id)) {
      latestPaymentByBooking.set(pay.booking_id, pay);
    }
  }
  const isProfileVerified = req.user.verification_status === 'verified';
  const bookings = rawBookings.map((r) => enrichBookingVisit({
    ...r,
    owner_contact: r.status === 'approved'
      ? { phone: r.contact_phone, email: r.contact_email, unlocked: true }
      : { phone: 'Unlocked on approval', email: '', unlocked: false },
    latest_payment: latestPaymentByBooking.get(r.id) || null,
  }));
  const visitedPropIds = new Set(bookings.filter((b) => b.visit_status === 'visited').map((b) => b.property_id));
  const strictEligibleProperties = isProfileVerified
    ? bookings
      .filter((b) => b.visit_status === 'visited' && visitedPropIds.has(b.property_id))
      .reduce((acc, b) => {
        if (!acc.some((p) => p.id === b.property_id)) {
          acc.push({ id: b.property_id, title: b.property_title, locality: b.locality });
        }
        return acc;
      }, [])
    : [];
  const savedSet = new Set(savedRows.map((s) => s.id));

  res.json({
    user: sanitizeUser(req.user),
    documents: docs,
    verifications: docs,
    requests: bookings,
    bookings,
    tenancy_proofs: tenancyProofs,
    saved_properties: savedRows.map((p) => formatProperty(p, req.user, savedSet, approvedSet)),
    reviews,
    eligible_review_properties: strictEligibleProperties,
    notifications,
    unread_notifications: notifications.filter((n) => !n.is_read).length,
    payments: enrichedPayments,
    plans: PLANS.tenant,
  });
}));

// =======================
// Owner Dashboard (Strictly Owner role!)
// =======================
app.get('/api/owner/dashboard', requireRole('owner'), asyncRoute(async (req, res) => {
  const [rawProperties, incomingBookings, rawVerifications, ownerReviews, notifications, payments, rawIncomingPayments] = await Promise.all([
    query(`
      SELECT p.*,
        (SELECT COUNT(*) FROM bookings rr WHERE rr.property_id = p.id AND rr.status = 'pending') AS pending_requests,
        (SELECT COUNT(*) FROM bookings rr WHERE rr.property_id = p.id AND rr.status = 'approved') AS approved_requests,
        (SELECT COUNT(*) FROM reviews rv WHERE rv.property_id = p.id AND rv.moderation_status = 'published') AS review_count,
        (SELECT AVG(rating) FROM reviews rv WHERE rv.property_id = p.id AND rv.moderation_status = 'published') AS avg_rating
      FROM properties p
      WHERE p.owner_id = ?
      ORDER BY p.created_at DESC, p.id DESC
    `, [req.user.id]),
    query(`
      SELECT b.*, p.title AS property_title, p.locality, p.property_type, p.verification_tier,
        u.name AS tenant_name, u.email AS tenant_email, u.phone AS tenant_phone,
        u.occupation AS tenant_occupation, u.organization AS tenant_organization,
        u.verification_status AS tenant_verification,
        (SELECT status FROM tenancy_proofs tp WHERE tp.property_id = b.property_id AND tp.tenant_id = b.tenant_id ORDER BY tp.id DESC LIMIT 1) AS proof_status
      FROM bookings b
      JOIN properties p ON p.id = b.property_id
      JOIN users u ON u.id = b.tenant_id
      WHERE p.owner_id = ?
      ORDER BY CASE b.status WHEN 'pending' THEN 0 ELSE 1 END, b.created_at DESC
    `, [req.user.id]),
    query(`
      SELECT v.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone, p.title AS property_title, r.name AS reviewer_name
      FROM verifications v
      JOIN users u ON u.id = v.user_id
      LEFT JOIN properties p ON p.id = v.property_id
      LEFT JOIN users r ON r.id = v.reviewed_by
      WHERE v.user_id = ?
      ORDER BY v.id DESC
    `, [req.user.id]),
    query(`
      SELECT r.*, p.title AS property_title, p.locality, u.name AS tenant_name
      FROM reviews r
      JOIN properties p ON p.id = r.property_id
      JOIN users u ON u.id = r.tenant_id
      WHERE p.owner_id = ?
      ORDER BY r.created_at DESC
    `, [req.user.id]),
    query('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 60', [req.user.id]),
    query('SELECT * FROM subscriptions_payments WHERE user_id = ? ORDER BY created_at DESC, id DESC', [req.user.id]),
    query(`
      SELECT sp.*, p.title AS property_title, p.verification_tier AS property_verification_tier,
        t.name AS tenant_name, t.email AS tenant_email, t.phone AS tenant_phone
      FROM subscriptions_payments sp
      JOIN properties p ON p.id = CASE WHEN sp.billing_cycle LIKE 'property:%' THEN CAST(SUBSTRING(sp.billing_cycle, 10) AS UNSIGNED) ELSE NULL END
      JOIN users t ON t.id = sp.user_id
      WHERE sp.record_type = 'payment' AND sp.plan_name LIKE 'booking:%' AND p.owner_id = ?
      ORDER BY CASE sp.payment_status WHEN 'pending' THEN 0 ELSE 1 END, sp.created_at DESC, sp.id DESC
    `, [req.user.id]),
  ]);

  const verifications = rawVerifications.map(formatVerificationRow);
  const enrichedPayments = payments.map(enrichPaymentRow);
  const incomingPayments = rawIncomingPayments.map(enrichPaymentRow);
  const latestListingPayByProp = new Map();
  for (const pay of enrichedPayments) {
    if (pay.is_listing_fee && pay.property_id && !latestListingPayByProp.has(pay.property_id)) {
      latestListingPayByProp.set(pay.property_id, pay);
    }
  }
  const properties = rawProperties.map((p) => ({
    ...p,
    amenities: safeParseAmenities(p.amenities_json),
    avg_rating: p.avg_rating ? Number(Number(p.avg_rating).toFixed(1)) : null,
    latest_listing_payment: latestListingPayByProp.get(p.id) || null,
  }));

  const enrichedBookings = incomingBookings.map((b) => enrichBookingVisit(b));

  res.json({
    user: sanitizeUser(req.user),
    stats: {
      total_listings: properties.length,
      verified_listings: properties.filter((p) => p.verification_tier === 'verified').length,
      pending_listings: properties.filter((p) => p.verification_tier === 'pending').length,
      pending_requests: enrichedBookings.filter((r) => r.status === 'pending').length,
      approved_requests: enrichedBookings.filter((r) => r.status === 'approved').length,
      pending_payments: incomingPayments.filter((p) => p.payment_status === 'pending').length,
    },
    properties,
    incoming_requests: enrichedBookings,
    tenants: enrichedBookings.filter((b) => b.status === 'approved'),
    verifications,
    reviews: ownerReviews,
    notifications,
    unread_notifications: notifications.filter((n) => !n.is_read).length,
    payments: enrichedPayments,
    incoming_payments: incomingPayments,
    plans: [],
    listing_fee_inr: LISTING_FEE_INR,
  });
}));

app.post('/api/owner/properties', requireRole('owner', 'admin'), (req, res, next) => {
  uploadPropImage.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, asyncRoute(async (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  const locality = String(b.locality || '').trim();
  const address = String(b.address || '').trim();
  const category = String(b.category || 'Homes');
  const propertyType = String(b.property_type || '1BHK');
  const furnishing = String(b.furnishing || 'Semi-furnished');
  const rentMonthly = Number(b.rent_monthly);
  const deposit = Number(b.deposit || rentMonthly * 2);

  if (!title || title.length < 3) return res.status(400).json({ error: 'Property title must be at least 3 characters.' });
  if (!VALID_LOCALITIES.has(locality)) return res.status(400).json({ error: 'Locality must be Kothrud, Karve Nagar, or Warje.' });
  if (!address) return res.status(400).json({ error: 'Property address is required.' });
  if (!VALID_CATEGORIES.has(category)) return res.status(400).json({ error: 'Invalid category.' });
  if (!VALID_PROPERTY_TYPES.has(propertyType)) return res.status(400).json({ error: 'Invalid property type.' });
  if (!VALID_FURNISHING.has(furnishing)) return res.status(400).json({ error: 'Invalid furnishing option.' });
  if (Number.isNaN(rentMonthly) || rentMonthly < 1000) return res.status(400).json({ error: 'Monthly rent must be at least ₹1,000.' });

  // Owners MUST pay the ₹1,000 online listing fee to Admin before submitting a property.
  let validatedPay = null;
  if (req.user.role === 'owner') {
    const rawMethod = String(b.payment_method || '').trim();
    if (/cash/i.test(rawMethod)) {
      return res.status(400).json({ error: `Property listing fee (₹${LISTING_FEE_INR.toLocaleString('en-IN')}) accepts online payments only (UPI, Card, or Net Banking).` });
    }
    validatedPay = validateAndFormatOnlineMethod(b);
    if (validatedPay.error) {
      return res.status(400).json({ error: `Complete the ₹${LISTING_FEE_INR.toLocaleString('en-IN')} listing fee payment: ${validatedPay.error}` });
    }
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
  const imageUrl = req.file ? `/uploads/properties/${req.file.filename}` : (defaultImages[propertyType] || '/assets/apartment_1bhk.jpg');
  const amenities = String(b.amenities || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 15);
  const isOwnerSubmit = req.user.role === 'owner';
  const tier = isOwnerSubmit ? 'pending' : (b.request_verification === 'true' || b.request_verification === true ? 'pending' : 'sample');
  const availability = isOwnerSubmit ? 'Unavailable' : (b.availability === 'Unavailable' ? 'Unavailable' : 'Available');
  const note = isOwnerSubmit
    ? `Listing fee ₹${LISTING_FEE_INR.toLocaleString('en-IN')} paid online — awaiting Admin review & physical verification decision (Verified or Standard).`
    : 'Created by Admin.';
  const now = toSqlDate(new Date());
  const slug = await slugifyUnique(title);
  const txnRef = `TXN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const receipt = `RT-LST-${Math.floor(100000 + Math.random() * 900000)}`;

  const { created, paymentRec } = await withTransaction(async (tx) => {
    const result = await tx.execute(
      `INSERT INTO properties (
        owner_id, title, slug, locality, city, address, category, property_type,
        furnishing, rent_monthly, deposit, area_sqft, bedrooms, bathrooms,
        floor_info, preferred_tenant, availability, verification_tier, verification_note,
        image_url, description, amenities_json, contact_phone, contact_email, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'Pune', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id, title, slug, locality, address, category, propertyType, furnishing,
        Math.round(rentMonthly), Math.max(0, Math.round(deposit || 0)), Math.max(80, Number(b.area_sqft) || 450),
        Math.max(1, Number(b.bedrooms) || 1), Math.max(1, Number(b.bathrooms) || 1),
        String(b.floor_info || '2nd of 4 floors').trim(), String(b.preferred_tenant || 'Any').trim(),
        availability, tier, note, imageUrl,
        String(b.description || `${propertyType} rental in ${locality}, Pune.`).trim(), JSON.stringify(amenities),
        String(b.contact_phone || req.user.phone || '').trim(), String(b.contact_email || req.user.email || '').trim(), now, now,
      ]
    );
    const propId = Number(result.insertId);
    const propRow = await tx.queryOne('SELECT * FROM properties WHERE id = ?', [propId]);
    let payRow = null;
    if (isOwnerSubmit && validatedPay) {
      const desc = `Property listing fee (₹${LISTING_FEE_INR.toLocaleString('en-IN')}) for "${title.slice(0, 90)}" (Demo Online · ${validatedPay.detailLabel})`.slice(0, 350);
      const insPay = await tx.execute(
        `INSERT INTO subscriptions_payments (user_id, record_type, plan_name, billing_cycle, subscription_status, amount_inr, payment_method, payment_status, transaction_ref, receipt_number, description, valid_until, created_at)
         VALUES (?, 'payment', 'listing_fee', ?, 'pending_admin', ?, ?, 'pending', ?, ?, ?, NULL, ?)`,
        [req.user.id, `property:${propId}`, LISTING_FEE_INR, validatedPay.method, txnRef, receipt, desc, now]
      );
      payRow = await tx.queryOne('SELECT * FROM subscriptions_payments WHERE id = ?', [Number(insPay.insertId)]);
    }
    return { created: propRow, paymentRec: payRow };
  });

  if (isOwnerSubmit && paymentRec) {
    await notifyAdmins(
      'payment',
      'New Property Listing Fee (₹1,000)',
      `${req.user.name} listed "${title}" (${locality}) with ₹${LISTING_FEE_INR.toLocaleString('en-IN')} fee (${receipt}). Review & accept as Verified (Physical) or Standard, or Reject.`,
      '#/admin'
    );
    await createNotification(
      req.user.id,
      'payment',
      'Property Submitted — Listing Fee Pending Admin',
      `Your ₹${LISTING_FEE_INR.toLocaleString('en-IN')} listing fee (${receipt}) for "${title}" was sent to Admin. Once accepted, Admin will publish it as Verified or Standard.`,
      '#/owner/properties'
    );
  }
  await logAudit(req.user.id, 'PROPERTY_CREATE', 'property', created.id, `Listed "${title}" in ${locality} (${tier})${paymentRec ? ` with listing fee ${receipt}` : ''}`);
  res.status(201).json({
    property: { ...created, amenities, latest_listing_payment: paymentRec ? enrichPaymentRow(paymentRec) : null },
    payment: paymentRec ? enrichPaymentRow(paymentRec) : null,
    message: paymentRec
      ? `Property submitted with ₹${LISTING_FEE_INR.toLocaleString('en-IN')} listing fee (${receipt}). Waiting for Admin to accept as Verified (Physical) or Standard!`
      : 'Property published!',
  });
}));

// Remake ₹1,000 online listing fee after Admin rejection
app.post('/api/owner/properties/:id/pay-listing', requireRole('owner'), asyncRoute(async (req, res) => {
  const propId = Number(req.params.id);
  const prop = await queryOne('SELECT * FROM properties WHERE id = ? AND owner_id = ?', [propId, req.user.id]);
  if (!prop) return res.status(404).json({ error: 'Property not found.' });
  if (['verified', 'sample'].includes(prop.verification_tier)) {
    return res.status(400).json({ error: 'This property is already approved and live.' });
  }
  const existingPending = await queryOne(
    `SELECT id FROM subscriptions_payments
     WHERE user_id = ? AND plan_name = 'listing_fee' AND billing_cycle = ? AND payment_status = 'pending'
     LIMIT 1`,
    [req.user.id, `property:${propId}`]
  );
  if (existingPending) {
    return res.status(409).json({ error: 'A listing fee payment is already pending Admin review for this property.' });
  }
  const rawMethod = String(req.body?.payment_method || '').trim();
  if (/cash/i.test(rawMethod)) {
    return res.status(400).json({ error: `Listing fee (₹${LISTING_FEE_INR.toLocaleString('en-IN')}) accepts online payments only.` });
  }
  const validatedPay = validateAndFormatOnlineMethod(req.body);
  if (validatedPay.error) return res.status(400).json({ error: validatedPay.error });

  const now = toSqlDate(new Date());
  const txnRef = `TXN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const receipt = `RT-LST-${Math.floor(100000 + Math.random() * 900000)}`;
  const desc = `Property listing fee (₹${LISTING_FEE_INR.toLocaleString('en-IN')}) for "${prop.title.slice(0, 90)}" (Demo Online · ${validatedPay.detailLabel})`.slice(0, 350);

  const paymentRec = await withTransaction(async (tx) => {
    await tx.execute(
      "UPDATE properties SET verification_tier = 'pending', availability = 'Unavailable', verification_note = ?, updated_at = ? WHERE id = ?",
      [`Listing fee ₹${LISTING_FEE_INR.toLocaleString('en-IN')} resubmitted (${receipt}) — pending Admin review.`, now, propId]
    );
    const ins = await tx.execute(
      `INSERT INTO subscriptions_payments (user_id, record_type, plan_name, billing_cycle, subscription_status, amount_inr, payment_method, payment_status, transaction_ref, receipt_number, description, valid_until, created_at)
       VALUES (?, 'payment', 'listing_fee', ?, 'pending_admin', ?, ?, 'pending', ?, ?, ?, NULL, ?)`,
      [req.user.id, `property:${propId}`, LISTING_FEE_INR, validatedPay.method, txnRef, receipt, desc, now]
    );
    return tx.queryOne('SELECT * FROM subscriptions_payments WHERE id = ?', [Number(ins.insertId)]);
  });

  await notifyAdmins(
    'payment',
    'Resubmitted Listing Fee (₹1,000)',
    `${req.user.name} resubmitted ₹${LISTING_FEE_INR.toLocaleString('en-IN')} (${receipt}) for "${prop.title}". Accept as Verified or Standard, or Reject.`,
    '#/admin'
  );
  await logAudit(req.user.id, 'LISTING_FEE_RESUBMITTED', 'payment', paymentRec.id, `Property #${propId} listing fee resubmitted (${receipt})`);
  res.status(201).json({
    ok: true,
    payment: enrichPaymentRow(paymentRec),
    message: `Listing fee ₹${LISTING_FEE_INR.toLocaleString('en-IN')} (${receipt}) resubmitted to Admin!`,
  });
}));

app.patch('/api/owner/properties/:id', requireRole('owner', 'admin'), asyncRoute(async (req, res) => {
  const propId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM properties WHERE id = ?', [propId]);
  if (!existing) return res.status(404).json({ error: 'Property not found.' });
  if (req.user.role !== 'admin' && existing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only edit your own listings.' });
  }

  const b = req.body || {};
  const updates = [];
  const params = [];

  if (b.title !== undefined && String(b.title).trim().length >= 3) { updates.push('title = ?'); params.push(String(b.title).trim()); }
  if (b.locality !== undefined) {
    if (!VALID_LOCALITIES.has(b.locality)) return res.status(400).json({ error: 'Locality must be Kothrud, Karve Nagar, or Warje.' });
    updates.push('locality = ?'); params.push(b.locality);
  }
  if (b.category !== undefined) {
    if (!VALID_CATEGORIES.has(b.category)) return res.status(400).json({ error: 'Invalid category.' });
    updates.push('category = ?'); params.push(b.category);
  }
  if (b.property_type !== undefined) {
    if (!VALID_PROPERTY_TYPES.has(b.property_type)) return res.status(400).json({ error: 'Invalid property type.' });
    updates.push('property_type = ?'); params.push(b.property_type);
  }
  if (b.address !== undefined && String(b.address).trim()) { updates.push('address = ?'); params.push(String(b.address).trim()); }
  if (b.availability !== undefined && ['Available', 'Unavailable'].includes(b.availability)) {
    if (req.user.role === 'owner' && b.availability === 'Available' && ['pending', 'rejected'].includes(existing.verification_tier)) {
      return res.status(400).json({ error: 'Admin must approve your property listing before it can be marked Available.' });
    }
    updates.push('availability = ?'); params.push(b.availability);
  }
  if (b.rent_monthly !== undefined) {
    const r = Number(b.rent_monthly);
    if (Number.isNaN(r) || r < 1000) return res.status(400).json({ error: 'Monthly rent must be at least ₹1,000.' });
    updates.push('rent_monthly = ?'); params.push(Math.round(r));
  }
  if (b.deposit !== undefined && !Number.isNaN(Number(b.deposit))) { updates.push('deposit = ?'); params.push(Math.max(0, Math.round(Number(b.deposit)))); }
  if (b.area_sqft !== undefined && !Number.isNaN(Number(b.area_sqft))) { updates.push('area_sqft = ?'); params.push(Math.max(80, Math.round(Number(b.area_sqft)))); }
  if (b.preferred_tenant !== undefined) { updates.push('preferred_tenant = ?'); params.push(String(b.preferred_tenant).trim().slice(0, 120)); }
  if (b.amenities !== undefined) {
    const list = Array.isArray(b.amenities)
      ? b.amenities.map((s) => String(s).trim()).filter(Boolean)
      : String(b.amenities).split(',').map((s) => s.trim()).filter(Boolean);
    updates.push('amenities_json = ?'); params.push(JSON.stringify(list.slice(0, 15)));
  }
  if (b.description !== undefined) { updates.push('description = ?'); params.push(String(b.description).trim()); }
  if (b.furnishing !== undefined && VALID_FURNISHING.has(b.furnishing)) { updates.push('furnishing = ?'); params.push(b.furnishing); }
  if (b.request_verification === true && existing.verification_tier === 'sample') {
    updates.push("verification_tier = 'pending'");
    updates.push('verification_note = ?'); params.push('Owner requested physical inspection upgrade to Verified.');
    await notifyAdmins('verification', 'Physical Verification Upgrade Requested', `${req.user.name} requested physical inspection for "${existing.title}" to upgrade from Standard to Verified.`, '#/admin');
  }

  if (updates.length === 0) return res.status(400).json({ error: 'No valid fields to update.' });
  updates.push('updated_at = ?');
  params.push(toSqlDate(new Date()), propId);

  await execute(`UPDATE properties SET ${updates.join(', ')} WHERE id = ?`, params);
  const updated = await queryOne('SELECT * FROM properties WHERE id = ?', [propId]);
  await logAudit(req.user.id, 'PROPERTY_UPDATE', 'property', propId, `Updated listing "${updated.title}"`);
  res.json({ property: { ...updated, amenities: safeParseAmenities(updated.amenities_json) } });
}));

app.delete('/api/owner/properties/:id', requireRole('owner', 'admin'), asyncRoute(async (req, res) => {
  const propId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM properties WHERE id = ?', [propId]);
  if (!existing) return res.status(404).json({ error: 'Property not found.' });
  if (req.user.role !== 'admin' && existing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own listings.' });
  }
  await execute('DELETE FROM properties WHERE id = ?', [propId]);
  await logAudit(req.user.id, 'PROPERTY_DELETE', 'property', propId, `Deleted listing "${existing.title}"`);
  res.json({ ok: true });
}));

async function decideBookingHandler(req, res) {
  const reqId = Number(req.params.id);
  const { status, owner_note } = req.body || {};
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Decision must be approved or rejected.' });
  }
  const row = await queryOne(
    'SELECT b.*, p.owner_id, p.title AS property_title FROM bookings b JOIN properties p ON p.id = b.property_id WHERE b.id = ?',
    [reqId]
  );
  if (!row) return res.status(404).json({ error: 'Booking not found.' });
  if (req.user.role !== 'admin' && row.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only decide bookings for your own properties.' });
  }

  const now = toSqlDate(new Date());
  const updated = await withTransaction(async (tx) => {
    await tx.execute(
      'UPDATE bookings SET status = ?, owner_note = ?, decided_at = ? WHERE id = ?',
      [status, String(owner_note || '').trim().slice(0, 600), now, reqId]
    );
    if (status === 'approved' && row.request_type === 'tenancy') {
      await tx.execute("UPDATE properties SET availability = 'Unavailable', updated_at = ? WHERE id = ?", [now, row.property_id]);
    }
    return tx.queryOne('SELECT * FROM bookings WHERE id = ?', [reqId]);
  });

  await createNotification(
    row.tenant_id,
    'booking',
    `Booking ${status === 'approved' ? 'Confirmed' : 'Rejected'}`,
    status === 'approved'
      ? `Your ${row.request_type} request for "${row.property_title}" (${row.move_in_date || 'scheduled date'}) was approved! Owner must confirm Visited by 10:00 AM IST on ${row.move_in_date || 'your visit date'} to unlock reviews.${owner_note ? ` Note: ${owner_note}` : ''}`
      : `Your ${row.request_type} request for "${row.property_title}" was rejected.${owner_note ? ` Note: ${owner_note}` : ''}`,
    '#/dashboard/bookings'
  );
  await logAudit(req.user.id, status === 'approved' ? 'BOOKING_APPROVE' : 'BOOKING_REJECT', 'booking', reqId, `${status.toUpperCase()} booking #${reqId} for "${row.property_title}"`);
  res.json({ request: enrichBookingVisit(updated), booking: enrichBookingVisit(updated) });
}

app.patch('/api/owner/requests/:id/decision', requireRole('owner', 'admin'), asyncRoute(decideBookingHandler));
app.patch('/api/owner/bookings/:id/decision', requireRole('owner', 'admin'), asyncRoute(decideBookingHandler));

// Owner confirms whether tenant Visited or Not Visited (strict 10:00 AM IST cutoff on selected visit date!)
app.patch('/api/owner/bookings/:id/visit', requireRole('owner', 'admin'), asyncRoute(async (req, res) => {
  const bookingId = Number(req.params.id);
  const outcome = String(req.body?.outcome || '').toLowerCase();
  if (!['visited', 'not_visited'].includes(outcome)) {
    return res.status(400).json({ error: 'Outcome must be visited or not_visited.' });
  }
  const booking = await queryOne(
    `SELECT b.*, p.owner_id, p.title AS property_title, u.name AS tenant_name, u.verification_status AS tenant_verification
     FROM bookings b
     JOIN properties p ON p.id = b.property_id
     JOIN users u ON u.id = b.tenant_id
     WHERE b.id = ?`,
    [bookingId]
  );
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  if (req.user.role !== 'admin' && booking.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only update visits for your own properties.' });
  }
  if (booking.status !== 'approved') {
    return res.status(400).json({ error: 'Only approved bookings can be marked Visited or Not Visited.' });
  }

  const deadlineMs = getVisitDeadlineMs(booking.move_in_date);
  if (outcome === 'visited') {
    if (deadlineMs === null) {
      return res.status(400).json({ error: 'This booking has no valid visit date (YYYY-MM-DD). Cannot confirm visit.' });
    }
    if (Date.now() > deadlineMs) {
      return res.status(400).json({
        error: `Visit confirmation deadline expired at 10:00 AM IST on ${booking.move_in_date}. The tenant can no longer be marked Visited or submit reviews.`,
      });
    }
  }

  const extraNote = String(req.body?.note || '').trim().slice(0, 220);
  const existingClean = splitVisitMarker(booking.owner_note).clean;
  const combinedNote = extraNote ? (existingClean ? `${existingClean} · ${extraNote}` : extraNote) : existingClean;
  const isoStamp = new Date().toISOString();
  const nextOwnerNote = setVisitMarker(combinedNote, outcome, isoStamp);

  await execute('UPDATE bookings SET owner_note = ?, decided_at = ? WHERE id = ?', [nextOwnerNote, toSqlDate(new Date()), bookingId]);
  const updated = enrichBookingVisit(await queryOne('SELECT * FROM bookings WHERE id = ?', [bookingId]));

  if (outcome === 'visited') {
    const profileOk = booking.tenant_verification === 'verified';
    await createNotification(
      booking.tenant_id,
      'booking',
      'Visit Confirmed — Successful!',
      profileOk
        ? `Owner confirmed your visit to "${booking.property_title}" (${booking.move_in_date}). Since your profile is verified, you can now submit a review!`
        : `Owner confirmed your visit to "${booking.property_title}" (${booking.move_in_date}). Complete Identity Verification to unlock reviews!`,
      profileOk ? '#/dashboard/reviews' : '#/dashboard/verification'
    );
  } else {
    await createNotification(
      booking.tenant_id,
      'booking',
      'Visit Marked Not Visited',
      `Owner marked your visit to "${booking.property_title}" (${booking.move_in_date || 'scheduled date'}) as Not Visited.${extraNote ? ` Note: ${extraNote}` : ''} Reviews are locked for this property.`,
      '#/dashboard/bookings'
    );
  }

  await logAudit(req.user.id, `OWNER_VISIT_${outcome.toUpperCase()}`, 'booking', bookingId, `Marked booking #${bookingId} for "${booking.property_title}" as ${outcome}. ${extraNote}`);
  res.json({ ok: true, booking: updated, visit_status: updated.visit_status });
}));

// =======================
// Admin Portal (Strictly Admin role!)
// =======================
app.get('/api/admin/overview', requireRole('admin'), asyncRoute(async (req, res) => {
  const [rawVerifications, tenancyProofs, properties, users, bookings, reviews, payments] = await Promise.all([
    query(`
      SELECT v.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
        u.role AS user_role, u.verification_status AS user_status,
        p.title AS property_title, r.name AS reviewer_name
      FROM verifications v
      JOIN users u ON u.id = v.user_id
      LEFT JOIN properties p ON p.id = v.property_id
      LEFT JOIN users r ON r.id = v.reviewed_by
      ORDER BY CASE v.status WHEN 'pending_review' THEN 0 WHEN 'action_required' THEN 1 ELSE 2 END, v.submitted_at DESC
    `),
    query(`
      SELECT tp.*, p.title AS property_title, p.locality, u.name AS tenant_name, u.email AS tenant_email, r.name AS reviewer_name
      FROM tenancy_proofs tp
      JOIN properties p ON p.id = tp.property_id
      JOIN users u ON u.id = tp.tenant_id
      LEFT JOIN users r ON r.id = tp.reviewed_by
      ORDER BY CASE tp.status WHEN 'pending_review' THEN 0 WHEN 'action_required' THEN 1 ELSE 2 END, tp.submitted_at DESC
    `),
    query(`
      SELECT p.*, u.name AS owner_name, u.email AS owner_email
      FROM properties p JOIN users u ON u.id = p.owner_id
      ORDER BY CASE p.verification_tier WHEN 'pending' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END, p.id DESC
    `),
    query(`
      SELECT id, name, email, phone, role, verification_status, email_verified, phone_verified,
        occupation, organization, subscription_plan, is_active, created_at, updated_at
      FROM users ORDER BY id ASC
    `),
    query(`
      SELECT b.*, p.title AS property_title, p.locality, t.name AS tenant_name, o.name AS owner_name
      FROM bookings b
      JOIN properties p ON p.id = b.property_id
      JOIN users t ON t.id = b.tenant_id
      JOIN users o ON o.id = p.owner_id
      ORDER BY b.created_at DESC
    `),
    query(`
      SELECT r.*, u.name AS tenant_name, p.title AS property_title, p.locality
      FROM reviews r
      JOIN users u ON u.id = r.tenant_id
      JOIN properties p ON p.id = r.property_id
      ORDER BY CASE r.moderation_status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
    `),
    query(`
      SELECT sp.*, u.name AS user_name, u.email AS user_email, u.role AS user_role,
        p.title AS property_title, p.verification_tier AS property_verification_tier,
        o.name AS owner_name, o.id AS owner_id
      FROM subscriptions_payments sp
      JOIN users u ON u.id = sp.user_id
      LEFT JOIN properties p ON p.id = CASE WHEN sp.billing_cycle LIKE 'property:%' THEN CAST(SUBSTRING(sp.billing_cycle, 10) AS UNSIGNED) ELSE NULL END
      LEFT JOIN users o ON o.id = p.owner_id
      ORDER BY CASE sp.payment_status WHEN 'pending' THEN 0 ELSE 1 END, sp.created_at DESC, sp.id DESC
    `),
  ]);

  const verifications = rawVerifications.map(formatVerificationRow);
  const enrichedPayments = payments.map(enrichPaymentRow);
  const latestListingByProp = new Map();
  for (const pay of enrichedPayments) {
    if (pay.is_listing_fee && pay.property_id && !latestListingByProp.has(pay.property_id)) {
      latestListingByProp.set(pay.property_id, pay);
    }
  }
  const propertiesWithFee = properties.map((p) => ({
    ...p,
    latest_listing_payment: latestListingByProp.get(p.id) || null,
  }));

  const stats = {
    total_users: users.length,
    verified_tenants: users.filter((u) => u.role === 'tenant' && u.verification_status === 'verified').length,
    verified_owners: users.filter((u) => u.role === 'owner' && u.verification_status === 'verified').length,
    pending_docs: verifications.filter((v) => v.status === 'pending_review').length,
    pending_tenant_verifications: verifications.filter((v) => v.role === 'tenant' && v.status === 'pending_review').length,
    pending_owner_verifications: verifications.filter((v) => v.role === 'owner' && v.status === 'pending_review').length,
    pending_proofs: tenancyProofs.filter((tp) => tp.status === 'pending_review').length,
    pending_properties: properties.filter((p) => p.verification_tier === 'pending').length,
    verified_properties: properties.filter((p) => p.verification_tier === 'verified').length,
    pending_reviews: reviews.filter((r) => r.moderation_status === 'pending').length,
    pending_payments: enrichedPayments.filter((p) => p.payment_status === 'pending').length,
    total_properties: properties.length,
    total_requests: bookings.length,
    total_reviews: reviews.length,
  };

  res.json({
    stats,
    documents: verifications,
    verifications,
    tenant_verifications: verifications.filter((v) => v.role === 'tenant'),
    owner_verifications: verifications.filter((v) => v.role === 'owner'),
    tenancy_proofs: tenancyProofs,
    properties: propertiesWithFee,
    bookings: bookings.map((b) => enrichBookingVisit(b)),
    users,
    reviews,
    payments: enrichedPayments,
    audit_logs: getRecentAuditLogs(80),
  });
}));

async function reviewVerificationHandler(req, res) {
  const verifId = Number(req.params.id);
  const rawStatus = String(req.body?.status || '').toLowerCase();
  const status = rawStatus === 'approved' ? 'verified' : rawStatus;
  if (!['verified', 'rejected', 'action_required'].includes(status)) {
    return res.status(400).json({ error: 'Status must be verified, rejected, or action_required.' });
  }

  const adminRemarks = String(req.body?.admin_remarks || req.body?.admin_note || '').trim().slice(0, 600);
  const rejectionReason = String(req.body?.rejection_reason || (status === 'rejected' ? adminRemarks : '')).trim().slice(0, 600);
  if (status === 'rejected' && !rejectionReason) {
    return res.status(400).json({ error: 'A rejection reason is required when rejecting verification.' });
  }
  if (status === 'action_required' && !adminRemarks) {
    return res.status(400).json({ error: 'Please specify which additional documents are required.' });
  }

  const record = await queryOne('SELECT * FROM verifications WHERE id = ?', [verifId]);
  if (!record) return res.status(404).json({ error: 'Verification request not found.' });

  const now = toSqlDate(new Date());
  await withTransaction(async (tx) => {
    await tx.execute(
      `UPDATE verifications
       SET status = ?, admin_remarks = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = ?
       WHERE id = ?`,
      [status, adminRemarks, status === 'rejected' ? rejectionReason : '', req.user.id, now, verifId]
    );
    if (record.verification_kind === 'identity') {
      await tx.execute(
        `UPDATE users
         SET verification_status = ?, verification_note = ?, rejection_reason = ?, verified_by = ?, verified_at = ?, updated_at = ?
         WHERE id = ?`,
        [
          status,
          adminRemarks || (status === 'verified' ? 'Identity verified by RentTrust Admin.' : status === 'action_required' ? 'Additional documents requested by Admin.' : ''),
          status === 'rejected' ? rejectionReason : '',
          req.user.id,
          status === 'verified' ? now : null,
          now,
          record.user_id,
        ]
      );
    }
  });

  const notifTitle = status === 'verified'
    ? `${record.verification_kind === 'ownership' ? 'Ownership Proof' : 'Identity'} Verified!`
    : status === 'rejected'
      ? `${record.verification_kind === 'ownership' ? 'Ownership Proof' : 'Identity Verification'} Rejected`
      : 'Additional Documents Requested';
  const notifMsg = status === 'verified'
    ? (adminRemarks || 'Your verification request was approved.')
    : status === 'rejected'
      ? `Reason: ${rejectionReason}`
      : (adminRemarks || 'Please upload the requested supporting documents.');

  await createNotification(
    record.user_id,
    'verification',
    notifTitle,
    notifMsg,
    record.role === 'owner' ? '#/owner/verification' : '#/dashboard/verification'
  );
  await logAudit(req.user.id, `VERIFICATION_${status.toUpperCase()}`, 'verification', verifId, `Set #${verifId} (${record.role} ${record.verification_kind}) to ${status}. ${rejectionReason || adminRemarks}`);
  res.json({ ok: true, status });
}

app.patch('/api/admin/verifications/:id/review', requireRole('admin'), asyncRoute(reviewVerificationHandler));
app.patch('/api/admin/documents/:id/review', requireRole('admin'), asyncRoute(reviewVerificationHandler));

app.patch('/api/admin/tenancy-proofs/:id/review', requireRole('admin'), asyncRoute(async (req, res) => {
  const proofId = Number(req.params.id);
  const status = String(req.body?.status || '').toLowerCase();
  if (!['verified', 'rejected', 'action_required'].includes(status)) {
    return res.status(400).json({ error: 'Status must be verified, rejected, or action_required.' });
  }
  const adminRemarks = String(req.body?.admin_remarks || '').trim().slice(0, 500);
  const rejectionReason = String(req.body?.rejection_reason || (status === 'rejected' ? adminRemarks : '')).trim().slice(0, 500);
  if (status === 'rejected' && !rejectionReason) {
    return res.status(400).json({ error: 'Rejection reason is required.' });
  }
  if (status === 'action_required' && !adminRemarks) {
    return res.status(400).json({ error: 'Please specify what needs to be resubmitted.' });
  }
  const proof = await queryOne('SELECT tp.*, p.title FROM tenancy_proofs tp JOIN properties p ON p.id = tp.property_id WHERE tp.id = ?', [proofId]);
  if (!proof) return res.status(404).json({ error: 'Tenancy proof not found.' });

  const now = toSqlDate(new Date());
  await execute(
    'UPDATE tenancy_proofs SET status = ?, admin_remarks = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?',
    [status, adminRemarks, status === 'rejected' ? rejectionReason : '', req.user.id, now, proofId]
  );

  await createNotification(
    proof.tenant_id,
    'verification',
    `Tenancy Proof ${status === 'verified' ? 'Verified' : status === 'rejected' ? 'Rejected' : 'Needs Action'}`,
    status === 'verified'
      ? `Your tenancy proof for "${proof.title}" is verified. Review access is enabled!`
      : (rejectionReason || adminRemarks || 'Please resubmit a clearer tenancy proof.'),
    '#/dashboard/tenancy-proof'
  );
  await logAudit(req.user.id, `TENANCY_PROOF_${status.toUpperCase()}`, 'tenancy_proof', proofId, `Tenancy proof #${proofId} set to ${status}.`);
  res.json({ ok: true, status });
}));

app.patch('/api/admin/reviews/:id/moderate', requireRole('admin'), asyncRoute(async (req, res) => {
  const reviewId = Number(req.params.id);
  const status = String(req.body?.moderation_status || req.body?.status || '').toLowerCase();
  if (!['published', 'rejected', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Moderation status must be published, rejected, or pending.' });
  }
  const note = String(req.body?.admin_note || '').trim().slice(0, 400);
  const review = await queryOne('SELECT r.*, p.title AS prop_title, p.owner_id FROM reviews r JOIN properties p ON p.id = r.property_id WHERE r.id = ?', [reviewId]);
  if (!review) return res.status(404).json({ error: 'Review not found.' });

  await execute('UPDATE reviews SET moderation_status = ?, admin_note = ? WHERE id = ?', [status, note, reviewId]);
  await createNotification(review.tenant_id, 'review', `Review ${status === 'published' ? 'Published' : 'Updated'}`, `Your review for "${review.prop_title}" is now ${status}.${note ? ` Note: ${note}` : ''}`, '#/dashboard/reviews');
  if (status === 'published') {
    await createNotification(review.owner_id, 'review', 'New Published Review', `A verified tenant review was published for "${review.prop_title}".`, '#/owner/reviews');
  }
  await logAudit(req.user.id, `REVIEW_${status.toUpperCase()}`, 'review', reviewId, `Moderated review #${reviewId} -> ${status}`);
  res.json({ ok: true, moderation_status: status });
}));

app.patch('/api/admin/properties/:id/verify', requireRole('admin'), asyncRoute(async (req, res) => {
  const propId = Number(req.params.id);
  const { verification_tier, verification_note } = req.body || {};
  if (!['verified', 'rejected', 'sample', 'pending'].includes(verification_tier)) {
    return res.status(400).json({ error: 'Invalid verification tier.' });
  }
  const prop = await queryOne('SELECT * FROM properties WHERE id = ?', [propId]);
  if (!prop) return res.status(404).json({ error: 'Property not found.' });
  const rawNote = String(verification_note || '').trim().slice(0, 500);
  if (verification_tier === 'rejected' && !rawNote) {
    return res.status(400).json({ error: 'Please provide a reason when rejecting a property listing.' });
  }
  const defaultNote = verification_tier === 'verified'
    ? 'Physically verified by RentTrust Admin — direct verified booking enabled.'
    : verification_tier === 'sample'
      ? 'Approved as Standard listing (not physically inspected yet).'
      : '';
  const note = rawNote || defaultNote;
  const nowSql = toSqlDate(new Date());

  await withTransaction(async (tx) => {
    const nextAvail = verification_tier === 'rejected'
      ? 'Unavailable'
      : ['pending', 'rejected'].includes(prop.verification_tier)
        ? 'Available'
        : prop.availability;
    await tx.execute(
      'UPDATE properties SET verification_tier = ?, availability = ?, verification_note = ?, updated_at = ? WHERE id = ?',
      [verification_tier, nextAvail, note, nowSql, propId]
    );

    if (['verified', 'sample', 'rejected'].includes(verification_tier)) {
      const pendingFee = await tx.queryOne(
        "SELECT * FROM subscriptions_payments WHERE plan_name = 'listing_fee' AND billing_cycle = ? AND payment_status = 'pending' ORDER BY id DESC LIMIT 1",
        [`property:${propId}`]
      );
      if (pendingFee) {
        const nextPayStatus = verification_tier === 'rejected' ? 'failed' : 'paid';
        const nextSubStatus = verification_tier === 'rejected' ? 'rejected' : 'accepted';
        const updatedDesc = appendPaymentNote(pendingFee.description, note);
        await tx.execute(
          'UPDATE subscriptions_payments SET payment_status = ?, subscription_status = ?, description = ? WHERE id = ?',
          [nextPayStatus, nextSubStatus, updatedDesc, pendingFee.id]
        );
      }
    }
  });

  const tierLabel = verification_tier === 'verified'
    ? 'Verified (Physically Inspected)'
    : verification_tier === 'sample'
      ? 'Standard'
      : verification_tier === 'rejected'
        ? 'Rejected'
        : 'Pending';
  const notifTitle = verification_tier === 'rejected'
    ? 'Property Listing Rejected — Remake Payment'
    : `Property Live as ${tierLabel}!`;
  const notifMsg = verification_tier === 'rejected'
    ? `"${prop.title}" was rejected. Reason: ${note}. You can remake the ₹${LISTING_FEE_INR.toLocaleString('en-IN')} listing payment from My Properties.`
    : `"${prop.title}" is now published as ${tierLabel}!${note ? ` ${note}` : ''}`;
  await createNotification(prop.owner_id, 'verification', notifTitle, notifMsg, '#/owner/properties');
  await logAudit(req.user.id, 'PROPERTY_VERIFY', 'property', propId, `Set "${prop.title}" tier to ${tierLabel}. ${note}`);
  res.json({ ok: true, verification_tier, label: tierLabel });
}));

app.patch('/api/admin/users/:id/status', requireRole('admin'), asyncRoute(async (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user.id) return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
  const target = await queryOne('SELECT id, name, is_active FROM users WHERE id = ?', [userId]);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const nextActive = req.body && typeof req.body.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : (target.is_active ? 0 : 1);
  await execute('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?', [nextActive, toSqlDate(new Date()), userId]);
  await logAudit(req.user.id, nextActive ? 'USER_ACTIVATE' : 'USER_DEACTIVATE', 'user', userId, `${nextActive ? 'Activated' : 'Deactivated'} user ${target.name}`);
  res.json({ ok: true, is_active: Boolean(nextActive) });
}));

app.use('/api/*', (_, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.get('*', (_, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  if (res.headersSent) return next(err);
  const code = err && err.code;
  if (code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ error: 'A record with that unique value already exists.' });
  }
  if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR'].includes(code)) {
    return res.status(503).json({ error: normalizeError(err) });
  }
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  try {
    const dbInfo = await connectAndInit();
    console.log(`MySQL 8 connected: ${dbInfo.database} @ ${dbInfo.host}:${dbInfo.port} (v${dbInfo.version})`);
    await seed();
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`RentTrust Platform server running at http://localhost:${PORT} (Database: MySQL 8 / ${dbInfo.database})`);
    });

    const shutdown = async () => {
      server.close(async () => {
        await closeDb();
        process.exit(0);
      });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('FATAL: MySQL database connection failed. RentTrust refuses to fall back to SQLite.');
    console.error(err.message);
    process.exit(1);
  }
}

startServer();
