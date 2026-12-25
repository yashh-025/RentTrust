const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { queryOne, execute, connectAndInit, closeDb, toSqlDate, logAudit } = require('./db');
const { hashPassword } = require('./auth');
const { DOC_UPLOAD_DIR } = require('./storage');

const ADMIN_EMAIL = process.env.RENTTRUST_ADMIN_EMAIL || 'admin@renttrust.in';

function seedPassword(email, localPassword) {
  if (process.env.NODE_ENV !== 'production') return localPassword;

  if (email === ADMIN_EMAIL) {
    const password = process.env.RENTTRUST_ADMIN_PASSWORD || '';
    if (password.length < 16) {
      throw new Error('RENTTRUST_ADMIN_PASSWORD must be set to at least 16 characters for the first production seed.');
    }
    return password;
  }

  return crypto.randomBytes(32).toString('base64url');
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function ensureSampleDocFile(filename, content) {
  const fullPath = path.join(DOC_UPLOAD_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, content, 'utf8');
  }
}

async function seed() {
  const countRow = await queryOne('SELECT COUNT(*) AS count FROM users');
  if (Number(countRow?.count || 0) > 0) {
    console.log('Database already seeded. Skipping.');
    return;
  }

  const now = toSqlDate(new Date());
  const insertUserSql = `
    INSERT INTO users (
      name, email, phone, password_hash, role, verification_status, verification_note,
      occupation, notification_prefs_json, auth_challenges_json, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', '{}', 1, ?, ?)
  `;

  // Keep the shared demo passwords local-only; production accounts get random passwords.
  const adminRes = await execute(insertUserSql, [
    'Meera Kulkarni',
    ADMIN_EMAIL,
    '+91 98220 00001',
    hashPassword(seedPassword(ADMIN_EMAIL, 'Admin@123')),
    'admin',
    'verified',
    'Authorised RentTrust platform administrator.',
    'Trust & Safety Lead',
    now,
    now,
  ]);
  const adminId = Number(adminRes.insertId);

  const owner1Res = await execute(insertUserSql, [
    'Rajesh Deshmukh',
    'owner@renttrust.in',
    '+91 98221 44120',
    hashPassword(seedPassword('owner@renttrust.in', 'Owner@123')),
    'owner',
    'verified',
    'Ownership proof verified for Pune listings.',
    'Property Owner · Kothrud',
    now,
    now,
  ]);
  const owner1Id = Number(owner1Res.insertId);

  const owner2Res = await execute(insertUserSql, [
    'Snehal Joshi',
    'snehal.owner@renttrust.in',
    '+91 98223 55890',
    hashPassword(seedPassword('snehal.owner@renttrust.in', 'Owner@123')),
    'owner',
    'verified',
    'Ownership proof verified for Karve Nagar & Warje.',
    'Property Owner · Karve Nagar',
    now,
    now,
  ]);
  const owner2Id = Number(owner2Res.insertId);

  const tenantVerifiedRes = await execute(insertUserSql, [
    'Aarav Patil',
    'tenant@renttrust.in',
    '+91 97654 11223',
    hashPassword(seedPassword('tenant@renttrust.in', 'Tenant@123')),
    'tenant',
    'verified',
    'Government ID and employment letter verified by RentTrust team.',
    'Software Engineer, Hinjewadi IT Park',
    now,
    now,
  ]);
  const tenantVerifiedId = Number(tenantVerifiedRes.insertId);

  const tenantPendingRes = await execute(insertUserSql, [
    'Priya Nair',
    'priya.tenant@renttrust.in',
    '+91 97654 88990',
    hashPassword(seedPassword('priya.tenant@renttrust.in', 'Tenant@123')),
    'tenant',
    'pending_review',
    'Document uploaded and queued for admin review.',
    'M.Tech Student, MIT-WPU Kothrud',
    now,
    now,
  ]);
  const tenantPendingId = Number(tenantPendingRes.insertId);

  await execute(insertUserSql, [
    'Rohan Gokhale',
    'rohan.tenant@renttrust.in',
    '+91 98500 33445',
    hashPassword(seedPassword('rohan.tenant@renttrust.in', 'Tenant@123')),
    'tenant',
    'not_verified',
    '',
    'Product Designer',
    now,
    now,
  ]);

  // Sample verification documents on disk (plain text summary receipts for preview)
  ensureSampleDocFile(
    'sample-aarav-aadhaar.txt',
    'RENTTRUST VERIFICATION RECORD\nApplicant: Aarav Patil\nDocument: Aadhaar Card (Masked: XXXX-XXXX-4821)\nStatus: Verified by Meera Kulkarni\nNotes: Name and address match profile details.'
  );
  ensureSampleDocFile(
    'sample-priya-college-id.txt',
    'RENTTRUST VERIFICATION RECORD\nApplicant: Priya Nair\nDocument: Voter ID / Student Proof (MIT-WPU-2025-114)\nStatus: Pending Admin Verification\nNotes: Awaiting reviewer check.'
  );
  ensureSampleDocFile(
    'sample-rajesh-ownership.txt',
    'RENTTRUST OWNERSHIP PROOF\nOwner: Rajesh Deshmukh\nProperty: Bhusari Colony Verified 2BHK, Kothrud, Pune\nDocument: Index II Property Deed Summary\nStatus: Verified by Meera Kulkarni.'
  );
  ensureSampleDocFile(
    'sample-tenancy-proof.txt',
    'RENTTRUST TENANCY PROOF\nTenant: Aarav Patil\nProperty: Bhusari Colony Verified 2BHK\nDocument: Leave & License Registration Receipt\nStatus: Verified.'
  );

  const insertVerifSql = `
    INSERT INTO verifications (
      user_id, role, verification_kind, legal_name, email, phone, occupation, organization, current_address,
      property_address, doc_type, doc_number_masked, original_filename, stored_filename, mime_type, size_bytes,
      status, admin_remarks, reviewed_by, reviewed_at, submitted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  await execute(insertVerifSql, [
    tenantVerifiedId, 'tenant', 'identity', 'Aarav Patil', 'tenant@renttrust.in', '+91 97654 11223',
    'Software Engineer', 'Hinjewadi IT Park', 'Kothrud, Pune, Maharashtra', '',
    'aadhaar', 'XXXX-XXXX-4821', 'aarav_aadhaar_masked.txt', 'sample-aarav-aadhaar.txt', 'text/plain', 185,
    'verified', 'Identity and current address verified clearly.', adminId, now, now,
  ]);

  await execute(insertVerifSql, [
    tenantPendingId, 'tenant', 'identity', 'Priya Nair', 'priya.tenant@renttrust.in', '+91 97654 88990',
    'Student', 'MIT-WPU Kothrud', 'Karve Nagar, Pune, Maharashtra', '',
    'voter_id', 'XXXX1114', 'priya_id_card.txt', 'sample-priya-college-id.txt', 'text/plain', 162,
    'pending_review', '', null, null, now,
  ]);

  await execute(insertVerifSql, [
    owner1Id, 'owner', 'ownership', 'Rajesh Deshmukh', 'owner@renttrust.in', '+91 98221 44120',
    'Property Owner', 'Deshmukh Estates', 'Kothrud, Pune', 'Right Bhusari Colony, Paud Road, Kothrud, Pune',
    'ownership_proof', 'INDX-XXXX-2024', 'rajesh_index2_summary.txt', 'sample-rajesh-ownership.txt', 'text/plain', 190,
    'verified', 'Property ownership record verified independently of identity.', adminId, now, now,
  ]);

  // 15 exact free-to-browse sample listings from the Figma Make design + 6 verified Pune listings
  const listings = [
    // --- 15 Figma Make Sample Listings (Free to browse) ---
    {
      owner_id: owner1Id,
      title: 'Paud Road Studio',
      locality: 'Kothrud',
      address: 'Lane 4, Near Paud Road Metro, Kothrud, Pune',
      category: 'Rentals',
      property_type: '1RK',
      furnishing: 'Unfurnished',
      rent_monthly: 8500,
      deposit: 17000,
      area_sqft: 310,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '2nd of 4 floors',
      preferred_tenant: 'Students / Working Professionals',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/studio_1rk.jpg',
      description: 'Bright unfurnished 1RK studio off Paud Road with ample daylight, vitrified flooring, and a separate kitchenette. Walking distance to Kothrud bus stand and Vanaz Metro.',
      amenities: ['24x7 Water', 'Security Grill', 'Two-wheeler Parking', 'Metro Nearby', 'Ventilated Kitchen'],
    },
    {
      owner_id: owner2Id,
      title: 'Canal View Room',
      locality: 'Karve Nagar',
      address: 'Near Mutha Canal Road, Karve Nagar, Pune',
      category: 'Rooms',
      property_type: 'Room',
      furnishing: 'Furnished',
      rent_monthly: 6500,
      deposit: 12000,
      area_sqft: 185,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '1st of 3 floors',
      preferred_tenant: 'Students / Working Professionals',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/furnished_room.jpg',
      description: 'Quiet furnished single room overlooking the tree-lined canal stretch in Karve Nagar. Includes bed, study desk, chair, and wardrobe.',
      amenities: ['Study Desk', 'Wardrobe', 'Wi-Fi Ready', 'Power Backup', 'RO Drinking Water'],
    },
    {
      owner_id: owner2Id,
      title: 'Warje Hills Apartment',
      locality: 'Warje',
      address: 'Near NDA Road Junction, Warje Malwadi, Pune',
      category: 'Homes',
      property_type: '1BHK',
      furnishing: 'Semi-furnished',
      rent_monthly: 13500,
      deposit: 30000,
      area_sqft: 560,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '4th of 7 floors',
      preferred_tenant: 'Family / Couples',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/apartment_1bhk.jpg',
      description: 'Airy semi-furnished 1BHK with balcony facing the green hills of Warje. Ideal for young couples or professionals seeking calm surroundings with quick highway access.',
      amenities: ['Balcony', 'Lift', 'Covered Parking', 'Modular Kitchen', 'CCTV Security'],
    },
    {
      owner_id: owner1Id,
      title: 'Mayur Grove Studio',
      locality: 'Kothrud',
      address: 'Mayur Colony, Behind Karve Statue, Kothrud, Pune',
      category: 'Rentals',
      property_type: '1RK',
      furnishing: 'Unfurnished',
      rent_monthly: 9200,
      deposit: 20000,
      area_sqft: 335,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '3rd of 4 floors',
      preferred_tenant: 'Any',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/studio_1rk.jpg',
      description: 'Clean, freshly painted unfurnished 1RK tucked in a quiet lane of Mayur Colony. Close to cafes, grocery stores, and educational institutes.',
      amenities: ['24x7 Water', 'Gated Entry', 'Two-wheeler Parking', 'Solar Water Heater'],
    },
    {
      owner_id: owner1Id,
      title: 'Ideal Colony Terrace Flat',
      locality: 'Kothrud',
      address: 'Ideal Colony, Off Paud Road, Kothrud, Pune',
      category: 'Homes',
      property_type: '2BHK',
      furnishing: 'Semi-furnished',
      rent_monthly: 23500,
      deposit: 55000,
      area_sqft: 920,
      bedrooms: 2,
      bathrooms: 2,
      floor_info: '5th of 6 floors',
      preferred_tenant: 'Family',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/hero_living_room.jpg',
      description: 'Spacious 2BHK terrace flat in sought-after Ideal Colony with attached sit-out balcony, wooden wardrobes, and modular kitchen cabinets.',
      amenities: ['Terrace Balcony', 'Lift', 'Car Parking', 'Modular Kitchen', 'Intercom', '24x7 Security'],
    },
    {
      owner_id: owner1Id,
      title: 'Dahanukar Study Room',
      locality: 'Kothrud',
      address: 'Dahanukar Colony, Circle Road, Kothrud, Pune',
      category: 'Rooms',
      property_type: 'Room',
      furnishing: 'Furnished',
      rent_monthly: 6400,
      deposit: 12000,
      area_sqft: 170,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '2nd of 3 floors',
      preferred_tenant: 'Students',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/furnished_room.jpg',
      description: 'Sunlight-filled furnished room tailored for students and competitive exam aspirants in peaceful Dahanukar Colony.',
      amenities: ['Study Table', 'Bookshelf', 'High-speed Wi-Fi', 'RO Water', 'Quiet Locality'],
    },
    {
      owner_id: owner1Id,
      title: 'Kothrud Metro Co-living',
      locality: 'Kothrud',
      address: 'Near Anand Nagar Metro Station, Kothrud, Pune',
      category: 'Rooms',
      property_type: 'Shared Room',
      furnishing: 'Furnished',
      rent_monthly: 5900,
      deposit: 10000,
      area_sqft: 240,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '2nd of 5 floors',
      preferred_tenant: 'Working Professionals / Students',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/coliving_pg.jpg',
      description: 'Twin-sharing modern co-living room just 3 minutes from Anand Nagar Metro. Dedicated desk, locker wardrobe, and weekly housekeeping included.',
      amenities: ['Housekeeping', 'Wi-Fi Included', 'Washing Machine', 'Twin Beds', 'Biometric Entry'],
    },
    {
      owner_id: owner1Id,
      title: 'Ideal Park Studio',
      locality: 'Kothrud',
      address: 'Ideal Park Lane, Kothrud, Pune',
      category: 'Rentals',
      property_type: 'Studio',
      furnishing: 'Unfurnished',
      rent_monthly: 11600,
      deposit: 25000,
      area_sqft: 380,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '1st of 4 floors',
      preferred_tenant: 'Any',
      availability: 'Unavailable',
      verification_tier: 'sample',
      image_url: '/assets/studio_1rk.jpg',
      description: 'Corner studio unit currently leased out. Join the waitlist or browse nearby available studios in Kothrud.',
      amenities: ['Corner Ventilation', 'Water Purifier Point', 'CCTV', 'Two-wheeler Parking'],
    },
    {
      owner_id: owner2Id,
      title: 'Karve Nagar Reading Room',
      locality: 'Karve Nagar',
      address: 'Near Cummins College Road, Karve Nagar, Pune',
      category: 'Rooms',
      property_type: 'Room',
      furnishing: 'Semi-furnished',
      rent_monthly: 7200,
      deposit: 14000,
      area_sqft: 195,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '3rd of 4 floors',
      preferred_tenant: 'Students / Professionals',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/furnished_room.jpg',
      description: 'Well-ventilated private room close to Cummins College and Karve Nagar main bus route. Includes study ledge and cupboard.',
      amenities: ['Wardrobe', 'Study Ledge', '24x7 Water', 'Two-wheeler Parking', 'Balcony Access'],
    },
    {
      owner_id: owner2Id,
      title: 'College Road PG',
      locality: 'Karve Nagar',
      address: 'Lane 2, Hingane Home Colony, Karve Nagar, Pune',
      category: 'Rooms',
      property_type: 'PG',
      furnishing: 'Semi-furnished',
      rent_monthly: 7600,
      deposit: 10000,
      area_sqft: 220,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '1st of 3 floors',
      preferred_tenant: 'Students',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/coliving_pg.jpg',
      description: 'Friendly paying-guest accommodation with clean shared rooms, morning tea, Wi-Fi, and easy access to mess facilities nearby.',
      amenities: ['Wi-Fi', 'RO Water', 'Hot Water Geyser', 'Daily Cleaning', 'Curfew-free Entry'],
    },
    {
      owner_id: owner2Id,
      title: 'Riverside Family Flat',
      locality: 'Karve Nagar',
      address: 'DP Road, Near Rajaram Bridge, Karve Nagar, Pune',
      category: 'Homes',
      property_type: '3BHK',
      furnishing: 'Furnished',
      rent_monthly: 28500,
      deposit: 75000,
      area_sqft: 1280,
      bedrooms: 3,
      bathrooms: 3,
      floor_info: '6th of 9 floors',
      preferred_tenant: 'Family',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/hero_living_room.jpg',
      description: 'Premium furnished 3BHK family apartment on DP Road with spacious living area, TV unit, sofa set, modular kitchen, and reserved covered parking.',
      amenities: ['Covered Car Parking', 'AC in Master Bedroom', 'Lift with Backup', 'Clubhouse', '24x7 Security', 'Balcony'],
    },
    {
      owner_id: owner2Id,
      title: 'Karve Market Studio',
      locality: 'Karve Nagar',
      address: 'Near Karve Nagar Market, Pune',
      category: 'Rentals',
      property_type: '1RK',
      furnishing: 'Unfurnished',
      rent_monthly: 8800,
      deposit: 18000,
      area_sqft: 300,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '2nd of 3 floors',
      preferred_tenant: 'Any',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/studio_1rk.jpg',
      description: 'Practical 1RK right next to the daily vegetable market, medical stores, and transit stops.',
      amenities: ['24x7 Water', 'Two-wheeler Parking', 'Low Maintenance', 'Cross Ventilation'],
    },
    {
      owner_id: owner2Id,
      title: 'Campus Lane Apartment',
      locality: 'Karve Nagar',
      address: 'Near Kakade City Lane, Karve Nagar, Pune',
      category: 'Homes',
      property_type: '2BHK',
      furnishing: 'Semi-furnished',
      rent_monthly: 19500,
      deposit: 45000,
      area_sqft: 840,
      bedrooms: 2,
      bathrooms: 2,
      floor_info: '3rd of 5 floors',
      preferred_tenant: 'Family / Working Professionals',
      availability: 'Unavailable',
      verification_tier: 'sample',
      image_url: '/assets/apartment_1bhk.jpg',
      description: 'Bright 2BHK society apartment currently occupied. Expected availability next quarter.',
      amenities: ['Lift', 'Parking', 'Safety Door', 'Kitchen Trolleys'],
    },
    {
      owner_id: owner2Id,
      title: 'Canal View Co-living',
      locality: 'Karve Nagar',
      address: 'Mutha Canal Bank Road, Karve Nagar, Pune',
      category: 'Rooms',
      property_type: 'Shared Room',
      furnishing: 'Furnished',
      rent_monthly: 6200,
      deposit: 10000,
      area_sqft: 230,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '2nd of 4 floors',
      preferred_tenant: 'Students / Professionals',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/coliving_pg.jpg',
      description: 'Well-lit twin sharing room featuring solid wood beds, long shared desk overlooking greenery, and dedicated storage.',
      amenities: ['Dual Study Desk', 'Built-in Wardrobe', 'Wi-Fi', 'Washing Machine', 'Water Purifier'],
    },
    {
      owner_id: owner2Id,
      title: 'Warje Hillview Studio',
      locality: 'Warje',
      address: 'Hillview Enclave, Warje, Pune',
      category: 'Rentals',
      property_type: 'Studio',
      furnishing: 'Unfurnished',
      rent_monthly: 10800,
      deposit: 22000,
      area_sqft: 365,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '3rd of 5 floors',
      preferred_tenant: 'Any',
      availability: 'Available',
      verification_tier: 'sample',
      image_url: '/assets/studio_1rk.jpg',
      description: 'Open-plan studio unit in Warje with expansive window light, tiled flooring, and quiet residential lane surroundings.',
      amenities: ['Lift', '24x7 Water', 'CCTV Security', 'Two-wheeler Parking'],
    },

    // --- 5 Verified Listings (Full contact & booking unlocked for verified tenants) ---
    {
      owner_id: owner1Id,
      title: 'Bhusari Colony Verified 2BHK',
      locality: 'Kothrud',
      address: 'Right Bhusari Colony, Paud Road, Kothrud, Pune',
      category: 'Homes',
      property_type: '2BHK',
      furnishing: 'Furnished',
      rent_monthly: 26500,
      deposit: 60000,
      area_sqft: 980,
      bedrooms: 2,
      bathrooms: 2,
      floor_info: '4th of 8 floors',
      preferred_tenant: 'Family / Verified Professionals',
      availability: 'Available',
      verification_tier: 'verified',
      verification_note: 'Title deed, electricity bill, and physical inspection verified on RentTrust.',
      image_url: '/assets/hero_living_room.jpg',
      description: 'Document-verified 2BHK flat in Right Bhusari Colony with teak sofa set, balcony overlooking greenery, modular kitchen, and zero-brokerage direct owner approval.',
      amenities: ['Zero Brokerage', 'Covered Car Parking', 'Lift with Backup', 'Balcony', 'Modular Kitchen', '24x7 Security', 'Fiber Internet'],
    },
    {
      owner_id: owner1Id,
      title: 'Kothrud Depot Sunlit 1BHK',
      locality: 'Kothrud',
      address: 'Near Kothrud Depot, Paud Road, Pune',
      category: 'Homes',
      property_type: '1BHK',
      furnishing: 'Semi-furnished',
      rent_monthly: 16500,
      deposit: 35000,
      area_sqft: 610,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '2nd of 6 floors',
      preferred_tenant: 'Working Professionals / Couples',
      availability: 'Available',
      verification_tier: 'verified',
      verification_note: 'Owner KYC and society NOC verified by RentTrust Admin.',
      image_url: '/assets/apartment_1bhk.jpg',
      description: 'Verified modern 1BHK in a well-maintained gated society 400m from Kothrud Depot. Comes with sofa, coffee table, kitchen trolleys, and inverter backup.',
      amenities: ['Society NOC Verified', 'Inverter Backup', 'Lift', 'Covered Parking', 'Balcony', 'CCTV'],
    },
    {
      owner_id: owner2Id,
      title: 'Shahu Colony Executive Room',
      locality: 'Karve Nagar',
      address: 'Shahu Colony Lane 3, Karve Nagar, Pune',
      category: 'Rooms',
      property_type: 'Room',
      furnishing: 'Furnished',
      rent_monthly: 8900,
      deposit: 16000,
      area_sqft: 210,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '2nd of 4 floors',
      preferred_tenant: 'Verified Professionals / Postgrad Students',
      availability: 'Available',
      verification_tier: 'verified',
      verification_note: 'Owner identity and lease template verified.',
      image_url: '/assets/furnished_room.jpg',
      description: 'Private furnished room with attached bath and dedicated work desk in peaceful Shahu Colony. High-speed fiber ready for remote work.',
      amenities: ['Attached Bathroom', 'Work Desk', 'High-speed Wi-Fi', 'Wardrobe', 'RO Water', 'Quiet Street'],
    },
    {
      owner_id: owner2Id,
      title: 'Warje Highway Residency 1BHK',
      locality: 'Warje',
      address: 'Near Mai Mangeshkar Hospital, Warje, Pune',
      category: 'Homes',
      property_type: '1BHK',
      furnishing: 'Semi-furnished',
      rent_monthly: 14800,
      deposit: 32000,
      area_sqft: 590,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '5th of 9 floors',
      preferred_tenant: 'Family / Couples / Professionals',
      availability: 'Available',
      verification_tier: 'verified',
      verification_note: 'Physical photos, floor plan, and ownership verified.',
      image_url: '/assets/apartment_1bhk.jpg',
      description: 'Newly painted verified 1BHK near Mumbai–Bangalore Highway and Mai Mangeshkar Hospital. Great natural cross-ventilation and reliable water supply.',
      amenities: ['Highway Connectivity', 'Lift', '24x7 Security', 'Covered Parking', 'Balcony', 'Solar Hot Water'],
    },
    {
      owner_id: owner1Id,
      title: 'Kothrud Scholars Co-living Suite',
      locality: 'Kothrud',
      address: 'Near MIT Road, Rambaug Colony, Kothrud, Pune',
      category: 'Rooms',
      property_type: 'Shared Room',
      furnishing: 'Furnished',
      rent_monthly: 7400,
      deposit: 12000,
      area_sqft: 265,
      bedrooms: 1,
      bathrooms: 1,
      floor_info: '3rd of 5 floors',
      preferred_tenant: 'Verified Students / Professionals',
      availability: 'Available',
      verification_tier: 'verified',
      verification_note: 'Safety audit and fire compliance verified.',
      image_url: '/assets/coliving_pg.jpg',
      description: 'Verified twin-sharing co-living room on MIT Road with ergonomic study desks, natural daylight, housekeeping, and strict guest verification.',
      amenities: ['AC Room', 'Housekeeping', 'Fiber Wi-Fi', 'Washing Machine', 'Study Desks', 'Verified Co-residents'],
    },
    {
      owner_id: owner2Id,
      title: 'Warje Garden View 2BHK',
      locality: 'Warje',
      address: 'Atul Nagar Phase 2, Warje, Pune',
      category: 'Homes',
      property_type: '2BHK',
      furnishing: 'Semi-furnished',
      rent_monthly: 21000,
      deposit: 50000,
      area_sqft: 890,
      bedrooms: 2,
      bathrooms: 2,
      floor_info: '3rd of 7 floors',
      preferred_tenant: 'Family',
      availability: 'Available',
      verification_tier: 'pending',
      verification_note: 'Submitted by owner; awaiting RentTrust admin document verification.',
      image_url: '/assets/hero_living_room.jpg',
      description: 'Well-kept 2BHK facing society garden in Atul Nagar. Includes modular kitchen, safety door, and reserved parking. Submitted for RentTrust verification.',
      amenities: ['Garden View', 'Children Play Area', 'Lift', 'Covered Parking', '24x7 Security'],
    },
  ];

  const insertPropertySql = `
    INSERT INTO properties (
      owner_id, title, slug, locality, city, address, category, property_type,
      furnishing, rent_monthly, deposit, area_sqft, bedrooms, bathrooms,
      floor_info, preferred_tenant, availability, verification_tier, verification_note,
      image_url, description, amenities_json, contact_phone, contact_email, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'Pune', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const propertyIds = {};
  for (const item of listings) {
    const owner = item.owner_id === owner1Id
      ? { phone: '+91 98221 44120', email: 'owner@renttrust.in' }
      : { phone: '+91 98223 55890', email: 'snehal.owner@renttrust.in' };
    const res = await execute(insertPropertySql, [
      item.owner_id,
      item.title,
      slugify(item.title),
      item.locality,
      item.address,
      item.category,
      item.property_type,
      item.furnishing,
      item.rent_monthly,
      item.deposit,
      item.area_sqft,
      item.bedrooms,
      item.bathrooms,
      item.floor_info,
      item.preferred_tenant,
      item.availability,
      item.verification_tier,
      item.verification_note || '',
      item.image_url,
      item.description,
      JSON.stringify(item.amenities),
      owner.phone,
      owner.email,
      now,
      now,
    ]);
    propertyIds[item.title] = Number(res.insertId);
  }

  // Seed bookings (one approved tenancy so Aarav has protected review access & sample review)
  const insertBookingSql = `
    INSERT INTO bookings (property_id, tenant_id, request_type, move_in_date, duration_months, message, status, owner_note, decided_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const approvedReq1 = await execute(insertBookingSql, [
    propertyIds['Bhusari Colony Verified 2BHK'],
    tenantVerifiedId,
    'tenancy',
    '2027-01-05',
    11,
    'Hi Rajesh, I work as a software engineer and my RentTrust documents are verified. Would love to finalize this 2BHK.',
    'approved',
    'Welcome Aarav! Your profile is verified. Let us meet Saturday 11 AM for keys and agreement.',
    now,
    now,
  ]);

  await execute(insertBookingSql, [
    propertyIds['Kothrud Depot Sunlit 1BHK'],
    tenantVerifiedId,
    'visit',
    '2027-01-12',
    11,
    'Interested in a weekend visit to inspect the society and parking.',
    'approved',
    'Approved for Sunday 4 PM visit. Call me on reaching the main gate.',
    now,
    now,
  ]);

  await execute(insertBookingSql, [
    propertyIds['Shahu Colony Executive Room'],
    tenantVerifiedId,
    'visit',
    '2027-01-15',
    6,
    'Checking availability for a 6-month stay starting mid-January.',
    'pending',
    '',
    null,
    now,
  ]);

  // Seed tenancy proof
  const seededProof = await execute(
    `INSERT INTO tenancy_proofs (booking_id, property_id, tenant_id, proof_type, original_filename, stored_filename, mime_type, size_bytes, notes, status, admin_remarks, reviewed_by, reviewed_at, submitted_at)
     VALUES (?, ?, ?, 'rental_agreement', 'leave_license_receipt.txt', 'sample-tenancy-proof.txt', 'text/plain', 154, 'Registered agreement receipt for Bhusari Colony 2BHK.', 'verified', 'Agreement verified.', ?, ?, ?)`,
    [Number(approvedReq1.insertId), propertyIds['Bhusari Colony Verified 2BHK'], tenantVerifiedId, adminId, now, now]
  );

  // Seed protected reviews tied strictly to approved bookings / tenancy proof
  await execute(
    `INSERT INTO reviews (property_id, owner_id, tenant_id, booking_id, tenancy_proof_id, target_type, rating, owner_rating, title, comment, owner_review, moderation_status, is_verified_stay, created_at)
     VALUES (?, ?, ?, ?, ?, 'property', ?, ?, ?, ?, ?, 'published', 1, ?)`,
    [
      propertyIds['Bhusari Colony Verified 2BHK'],
      owner1Id,
      tenantVerifiedId,
      Number(approvedReq1.insertId),
      Number(seededProof.insertId),
      5,
      5,
      'Exact match to photos, super smooth approval',
      'Everything from the sofa to the balcony matched the listing accurately. Document verification saved hours of back-and-forth with brokers.',
      'Rajesh was responsive, transparent about society rules, and quick with handover documentation.',
      now,
    ]
  );

  // Seed subscriptions & payment records
  const insertPaySql = `
    INSERT INTO subscriptions_payments (user_id, record_type, plan_name, billing_cycle, subscription_status, amount_inr, payment_method, payment_status, transaction_ref, receipt_number, description, valid_until, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  await execute(insertPaySql, [
    tenantVerifiedId, 'payment', 'standard', 'monthly', 'active', 0, 'System', 'paid',
    'TXN-INIT-1001', 'RT-REC-1001', 'RentTrust Standard Tenant membership activation', null, now,
  ]);
  await execute(insertPaySql, [
    owner1Id, 'payment', 'standard', 'monthly', 'active', 0, 'System', 'paid',
    'TXN-INIT-1002', 'RT-REC-1002', 'RentTrust Standard Owner membership activation', null, now,
  ]);

  // Seed notifications
  const insertNotifSql = `
    INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `;
  await execute(insertNotifSql, [
    tenantVerifiedId, 'verification', 'Identity Verified!',
    'Your masked Aadhaar proof was approved by Meera Kulkarni. Verified Homes are now unlocked.', '#/dashboard/verification', now,
  ]);
  await execute(insertNotifSql, [
    tenantVerifiedId, 'booking', 'Booking Approved',
    'Rajesh Deshmukh approved your tenancy request for Bhusari Colony Verified 2BHK.', '#/dashboard/bookings', now,
  ]);
  await execute(insertNotifSql, [
    owner1Id, 'verification', 'Ownership Proof Verified',
    'Your property ownership proof for Bhusari Colony Verified 2BHK was approved.', '#/owner/verification', now,
  ]);
  await execute(insertNotifSql, [
    adminId, 'verification', 'Pending Tenant Verification',
    'Priya Nair submitted identity documents awaiting review.', '#/admin', now,
  ]);

  // Seed favourites for verified tenant
  await execute('INSERT INTO favourites (user_id, property_id, created_at) VALUES (?, ?, ?)', [
    tenantVerifiedId, propertyIds['Ideal Colony Terrace Flat'], now,
  ]);
  await execute('INSERT INTO favourites (user_id, property_id, created_at) VALUES (?, ?, ?)', [
    tenantVerifiedId, propertyIds['Warje Highway Residency 1BHK'], now,
  ]);

  await logAudit(adminId, 'SEED_INIT', 'system', 1, 'Seeded RentTrust 9-table MySQL DB with 21 Pune listings, demo accounts, verifications, bookings, tenancy proof, payments, and notifications.');
  await logAudit(adminId, 'VERIFICATION_APPROVE', 'user', tenantVerifiedId, 'Verified Aarav Patil identity document (Aadhaar masked).');
  await logAudit(owner1Id, 'BOOKING_APPROVE', 'booking', Number(approvedReq1.insertId), 'Approved tenancy booking from Aarav Patil for Bhusari Colony Verified 2BHK.');

  console.log(`Seeded RentTrust MySQL DB (9 tables): ${listings.length} properties, 6 users, 3 verifications, 3 bookings, 1 tenancy proof, 1 review.`);
}

if (require.main === module) {
  (async () => {
    try {
      await connectAndInit();
      await seed();
    } catch (err) {
      console.error('Seed failed:', err.message);
      process.exitCode = 1;
    } finally {
      await closeDb();
    }
  })();
}

module.exports = { seed };
