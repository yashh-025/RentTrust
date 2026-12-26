/* RentTrust Page Views */
function renderProfileSecurityPanel(user) {
  return `
    <div class="detail-layout" style="grid-template-columns:1fr 1fr;gap:24px;">
      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.12rem;">Profile Details</h2>
        <p class="form-hint" style="margin:0 0 14px;">Update your display name or occupation/institute.</p>
        <form id="profile-update-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label for="prof-name">Full Name</label>
            <input id="prof-name" name="name" class="input" value="${esc(user.name)}" minlength="2" required />
          </div>
          <div class="field">
            <label for="prof-occ">Occupation / Institute</label>
            <input id="prof-occ" name="occupation" class="input" value="${esc(user.occupation || '')}" placeholder="e.g., Software Engineer / Student" />
          </div>
          <div class="field">
            <label>Verified Contact</label>
            <div class="form-hint">${esc(user.email)} · ${esc(user.phone || 'No phone')}</div>
          </div>
          <button type="submit" class="btn btn-outline btn-sm" style="align-self:flex-start;">Save profile</button>
        </form>
      </div>

      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.12rem;">Change Password</h2>
        <p class="form-hint" style="margin:0 0 14px;">Choose a strong password of at least 6 characters.</p>
        <form id="change-password-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label for="cp-current">Current Password</label>
            <input id="cp-current" name="current_password" type="password" class="input" autocomplete="current-password" required />
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="cp-new">New Password</label>
              <input id="cp-new" name="new_password" type="password" class="input" minlength="6" autocomplete="new-password" required />
            </div>
            <div class="field">
              <label for="cp-confirm">Confirm New Password</label>
              <input id="cp-confirm" name="confirm_password" type="password" class="input" minlength="6" autocomplete="new-password" required />
            </div>
          </div>
          <div id="cp-match-status" class="pw-match-status"></div>
          <button type="submit" class="btn btn-outline btn-sm" style="align-self:flex-start;">Update password</button>
        </form>
      </div>
    </div>`;
}

function renderAccountDeletionPanel(user) {
  const consequences = user.role === 'owner'
    ? 'Your account, all property listings, rental requests, reviews, and saved-property records will be permanently deleted.'
    : 'Your account, verification documents, rental requests, reviews, and saved properties will be permanently deleted.';

  return `
    <div class="panel-card" style="border:1px solid var(--red-200);">
      <h2 style="margin:0 0 8px;font-size:1.12rem;color:var(--red-700);">Delete account permanently</h2>
      <p class="form-hint" style="margin:0 0 14px;">${consequences} This cannot be undone.</p>
      <form id="delete-account-form" style="display:flex;flex-direction:column;gap:12px;max-width:520px;">
        <div class="field">
          <label for="delete-account-email">Type your account email to confirm: ${esc(user.email)}</label>
          <input id="delete-account-email" name="confirmation" type="email" class="input" autocomplete="email" required />
        </div>
        <div class="field">
          <label for="delete-account-password">Current password</label>
          <input id="delete-account-password" name="password" type="password" class="input" autocomplete="current-password" required />
        </div>
        <button type="submit" class="btn btn-danger btn-sm" style="align-self:flex-start;">${Icons.trash(14)} Permanently delete my account</button>
      </form>
    </div>`;
}

const Pages = {
  // =======================
  // 1. HOME (Matches Figma Make Design)
  // =======================
  async home() {
    const [allRes, sampleRes, verifiedRes] = await Promise.all([
      API.get('/api/properties'),
      API.get('/api/properties?tier=sample&sort=id'),
      API.get('/api/properties?tier=verified&sort=newest'),
    ]);
    const totalCount = allRes.total || 0;
    const sampleListings = sampleRes.properties || [];
    const verifiedListings = verifiedRes.properties || [];

    const html = `
      <section class="hero-section">
        <div class="container hero-grid">
          <div>
            <div class="hero-location-pill">
              ${Icons.mapPin(13)} Verified rentals · Pune, Maharashtra
            </div>
            <h1 class="hero-title">
              A rental home you can <span class="accent">actually trust.</span>
            </h1>
            <p class="hero-subtitle">
              Browse rentals in Kothrud, Karve Nagar and Warje for free. Verified listings require a verified tenant profile.
            </p>
            <div class="hero-ctas">
              <a href="#/browse?tier=verified" class="btn btn-primary btn-lg">
                ${Icons.shieldCheck(17)} Explore verified homes
              </a>
              <button type="button" class="btn btn-outline btn-lg" onclick="App.openListPropertyCTA()">
                List your property
              </button>
            </div>
            <div class="hero-localities">
              <a href="#/browse?locality=Kothrud" class="locality-chip">Kothrud</a>
              <a href="#/browse?locality=Karve%20Nagar" class="locality-chip">Karve Nagar</a>
              <a href="#/browse?locality=Warje" class="locality-chip">Warje</a>
            </div>
            <div class="hero-trust-row">
              <span class="trust-item"><span class="trust-check-dot">${Icons.check(12)}</span> Document verified</span>
              <span class="trust-item"><span class="trust-check-dot">${Icons.check(12)}</span> Approval controlled</span>
              <span class="trust-item"><span class="trust-check-dot">${Icons.check(12)}</span> Review protected</span>
            </div>
          </div>

          <div class="hero-media">
            <div class="hero-photo-frame">
              <img src="/assets/hero_living_room.jpg" alt="Sunlit verified living room apartment in Pune" />
            </div>
            <div class="hero-floating-card">
              <div class="floating-icon-box">${Icons.shieldCheck(20)}</div>
              <div>
                <div class="floating-label">Rental coverage</div>
                <div class="floating-value">3 Pune localities</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="admin-strip">
        <div class="container admin-strip-inner">
          <div>
            <p class="admin-strip-title">RentTrust Administration</p>
            <p class="admin-strip-sub">Separate access for authorised administrators. No public sign-up.</p>
          </div>
          <button type="button" class="btn btn-outline" onclick="App.openAdminLoginModal()">
            ${Icons.lock(15)} Admin Login
          </button>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="section-head-row">
            <div>
              <p class="eyebrow">Free to browse</p>
              <h2 class="section-heading">Rentals in Pune</h2>
              <p class="section-sub">Unverified sample listings. No account or payment is needed to view them.</p>
            </div>
            <a href="#/browse" class="btn btn-outline btn-sm">Filter &amp; search all (${totalCount})</a>
          </div>
          <div class="listings-grid">
            ${sampleListings.map(renderPropertyCard).join('')}
          </div>
        </div>
      </section>

      <section class="section section-alt">
        <div class="container">
          <div class="section-head-row">
            <div>
              <p class="eyebrow">Verified tenant access</p>
              <h2 class="section-heading">Verified Homes in Pune</h2>
              <p class="section-sub">Owner KYC and property documents verified by RentTrust admins. Direct contacts unlock for verified tenants.</p>
            </div>
            <a href="#/browse?tier=verified" class="btn btn-primary btn-sm">Explore verified (${verifiedListings.length})</a>
          </div>
          <div class="listings-grid">
            ${verifiedListings.slice(0, 3).map(renderPropertyCard).join('')}
          </div>

          <div class="verified-banner">
            <div>
              <h3>Get verified once. Unlock trusted homes across Pune.</h3>
              <p>Upload your masked government or college ID once. Our administrators review submissions quickly so you can contact verified owners directly and leave protected stay reviews.</p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-lg" onclick="App.openVerifyCTA()">
                ${Icons.shieldCheck(17)} Verify tenant profile
              </button>
              <a href="#/how-it-works" class="btn btn-outline btn-lg" style="background:rgba(255,255,255,0.08);color:#fff;border-color:rgba(255,255,255,0.22);">
                How it works
              </a>
            </div>
          </div>
        </div>
      </section>
    `;

    return html;
  },

  // =======================
  // 2. FIND A HOME (Full Filter & Search)
  // =======================
  async browse(params = {}) {
    const state = {
      q: params.q || '',
      locality: params.locality || 'All',
      category: params.category || 'All',
      property_type: params.property_type || 'All',
      furnishing: params.furnishing || 'All',
      availability: params.availability || 'All',
      tier: params.tier || 'all',
      max_rent: params.max_rent || '',
      sort: params.sort || 'newest',
    };

    const queryStr = new URLSearchParams(
      Object.entries(state).filter(([_, v]) => v !== '' && v !== undefined)
    ).toString();
    const res = await API.get(`/api/properties?${queryStr}`);
    const list = res.properties || [];

    const user = App.user;
    const verifiedBanner = (state.tier === 'verified' && (!user || user.verification_status !== 'verified'))
      ? `
        <div class="callout callout-crimson" style="margin-bottom:20px;align-items:center;justify-content:space-between;flex-wrap:wrap;">
          <div style="display:flex;gap:10px;align-items:flex-start;">
            ${Icons.lock(17)}
            <div>
              <strong>Verified listings require a verified tenant profile.</strong>
              <div>You can preview photos and rent now, but owner phone numbers and booking requests unlock once your ID is verified.</div>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" onclick="App.openVerifyCTA()">
            ${user ? 'Upload Verification ID' : 'Log in / Create Account'}
          </button>
        </div>`
      : '';

    return `
      <section class="page-header">
        <div class="container">
          <p class="eyebrow">Find a home · Pune</p>
          <h1 class="section-heading" style="font-size:2.1rem;">Browse rentals in Kothrud, Karve Nagar &amp; Warje</h1>
          <p class="section-sub">Filter by locality, verification status, room type, furnishing, and monthly budget.</p>
        </div>
      </section>

      <section class="section" style="padding-top:28px;">
        <div class="container">
          ${verifiedBanner}

          <form class="filter-panel" id="browse-filter-form">
            <div class="filter-row">
              <div class="field">
                <label for="f-q">Search</label>
                <input id="f-q" name="q" class="input" placeholder="Paud Road, 2BHK, co-living..." value="${esc(state.q)}" />
              </div>
              <div class="field">
                <label for="f-locality">Locality</label>
                <select id="f-locality" name="locality" class="select">
                  ${['All', 'Kothrud', 'Karve Nagar', 'Warje'].map((l) => `<option value="${l}" ${state.locality === l ? 'selected' : ''}>${l}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="f-type">Property Type</label>
                <select id="f-type" name="property_type" class="select">
                  ${['All', '1RK', 'Room', 'Shared Room', 'PG', 'Studio', '1BHK', '2BHK', '3BHK'].map((t) => `<option value="${t}" ${state.property_type === t ? 'selected' : ''}>${t}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="f-furnishing">Furnishing</label>
                <select id="f-furnishing" name="furnishing" class="select">
                  ${['All', 'Unfurnished', 'Semi-furnished', 'Furnished'].map((f) => `<option value="${f}" ${state.furnishing === f ? 'selected' : ''}>${f}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="f-max">Max Rent (₹)</label>
                <input id="f-max" name="max_rent" type="number" min="0" step="500" class="input" placeholder="Any" value="${esc(state.max_rent)}" />
              </div>
              <button type="submit" class="btn btn-primary" style="height:40px;">Apply</button>
            </div>

            <div class="filter-pills-row">
              <span style="font-size:0.78rem;font-weight:700;color:var(--ink-500);margin-right:4px;">Tier:</span>
              ${[
                ['all', 'All Listings'],
                ['verified', 'Verified (Physical)'],
                ['sample', 'Standard'],
              ].map(([val, label]) => `
                <button type="button" class="filter-pill ${state.tier === val ? 'active' : ''}" data-filter-tier="${val}">${label}</button>
              `).join('')}

              <span style="font-size:0.78rem;font-weight:700;color:var(--ink-500);margin:0 4px 0 12px;">Category:</span>
              ${['All', 'Rentals', 'Rooms', 'Homes'].map((c) => `
                <button type="button" class="filter-pill ${state.category === c ? 'active' : ''}" data-filter-cat="${c}">${c}</button>
              `).join('')}

              <button type="button" class="filter-pill ${state.availability === 'Available' ? 'active' : ''}" data-filter-avail="${state.availability === 'Available' ? 'All' : 'Available'}" style="margin-left:8px;">
                Available only
              </button>

              <div style="margin-left:auto;display:flex;align-items:center;gap:8px;">
                <label for="f-sort" style="font-size:0.78rem;font-weight:600;color:var(--ink-500);">Sort:</label>
                <select id="f-sort" name="sort" class="select" style="width:auto;padding:6px 10px;font-size:0.82rem;">
                  <option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>Newest</option>
                  <option value="price_asc" ${state.sort === 'price_asc' ? 'selected' : ''}>Rent: Low to High</option>
                  <option value="price_desc" ${state.sort === 'price_desc' ? 'selected' : ''}>Rent: High to Low</option>
                  <option value="title" ${state.sort === 'title' ? 'selected' : ''}>Title A–Z</option>
                </select>
                <button type="button" class="btn btn-ghost btn-sm" onclick="location.hash='#/browse'">Reset</button>
              </div>
            </div>
          </form>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;">
            <p class="section-sub" style="margin:0;">Showing <strong>${list.length}</strong> rental${list.length === 1 ? '' : 's'}</p>
          </div>

          ${list.length > 0
            ? `<div class="listings-grid">${list.map(renderPropertyCard).join('')}</div>`
            : `<div class="empty-state">
                <h3 style="margin:0 0 6px;color:var(--ink-900);">No matching rentals found</h3>
                <p style="margin:0 0 16px;">Try broadening your locality, budget, or furnishing filters.</p>
                <a href="#/browse" class="btn btn-outline btn-sm">Clear all filters</a>
              </div>`
          }
        </div>
      </section>
    `;
  },

  // =======================
  // 3. PROPERTY DETAIL
  // =======================
  async property(id) {
    const data = await API.get(`/api/properties/${id}`);
    const p = data.property;
    const reviews = data.reviews || [];
    const similar = data.similar || [];
    const myReq = data.my_request;

    const tierBadge = p.verification_tier === 'verified'
      ? `<span class="badge badge-verified">${Icons.shieldCheck(12)} Physically Verified (Premium)</span>`
      : p.verification_tier === 'pending'
        ? `<span class="badge badge-pending">Pending Admin Review</span>`
        : p.verification_tier === 'rejected'
          ? `<span class="badge badge-unavailable">Listing Rejected</span>`
          : `<span class="badge badge-sample">Standard Listing</span>`;

    const contactBox = p.contact && p.contact.unlocked
      ? `
        <div class="callout callout-mint">
          ${Icons.shieldCheck(18)}
          <div>
            <strong>Owner Contact Unlocked</strong>
            <div style="margin-top:4px;display:flex;flex-direction:column;gap:3px;">
              <span>${Icons.phone(13)} ${esc(p.contact.phone)}</span>
              <span>${Icons.mail(13)} ${esc(p.contact.email)}</span>
            </div>
          </div>
        </div>`
      : `
        <div class="callout callout-crimson">
          ${Icons.lock(18)}
          <div>
            <strong>Owner contact is protected</strong>
            <div style="margin-top:3px;">${esc(p.contact.phone)} · Verify your tenant ID to unlock direct phone, email, and booking approval requests.</div>
            <button type="button" class="btn btn-primary btn-sm" style="margin-top:10px;" onclick="App.openVerifyCTA()">
              ${App.user ? 'Complete ID Verification' : 'Log in / Sign up'}
            </button>
          </div>
        </div>`;

    let requestSection = '';
    if (myReq && ['pending', 'approved'].includes(myReq.status)) {
      requestSection = `
        <div class="callout ${myReq.status === 'approved' ? 'callout-mint' : 'callout-amber'}">
          ${myReq.status === 'approved' ? Icons.shieldCheck(18) : Icons.lock(18)}
          <div style="width:100%;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong>Request ${capFirst(myReq.status)}</strong>
              <span class="badge ${badgeClassForStatus(myReq.status)}">${esc(formatStatusLabel(myReq.status))}</span>
            </div>
            <div style="margin-top:4px;font-size:0.83rem;">Type: ${esc(capFirst(myReq.request_type))} · Date: ${esc(myReq.move_in_date || 'Flexible')}</div>
            ${myReq.status === 'approved' && myReq.visit_status && myReq.visit_status !== 'none'
              ? `<div style="margin-top:6px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                   <span class="badge ${badgeClassForStatus(myReq.visit_status)}">${formatStatusLabel(myReq.visit_status)}</span>
                   ${myReq.visit_status === 'awaiting' ? `<span class="form-hint">Confirm by ${esc(myReq.visit_deadline_label)}</span>` : ''}
                 </div>`
              : ''}
            ${(myReq.owner_note_clean || myReq.owner_note) ? `<div style="margin-top:6px;padding:8px 10px;background:rgba(255,255,255,0.65);border-radius:6px;font-size:0.82rem;"><strong>Owner note:</strong> ${esc(myReq.owner_note_clean || myReq.owner_note)}</div>` : ''}
            ${myReq.status === 'pending'
              ? `<button type="button" class="btn btn-danger btn-sm" style="margin-top:10px;" onclick="App.cancelRequest(${myReq.id}, ${p.id})">Cancel request</button>`
              : ''}
          </div>
        </div>`;
    } else if (data.can_request) {
      requestSection = `
        <form id="property-request-form" data-property-id="${p.id}" style="display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <h3 style="margin:0;font-size:1rem;">${p.verification_tier === 'verified' ? 'Book Directly (Verified Home)' : 'Request Visit / Booking'}</h3>
            ${p.verification_tier === 'verified' ? `<span class="badge badge-available" style="font-size:0.66rem;">${Icons.shieldCheck(10)} Direct Booking</span>` : ''}
          </div>
          ${p.verification_tier === 'verified' ? `<div class="form-hint" style="margin:-4px 0 0;">This property passed RentTrust physical verification. You can apply for direct tenancy booking right away!</div>` : ''}
          <div class="form-grid-2">
            <div class="field">
              <label for="req-type">Request Type</label>
              <select id="req-type" name="request_type" class="select">
                <option value="visit">Schedule Visit</option>
                <option value="tenancy" ${p.verification_tier === 'verified' ? 'selected' : ''}>${p.verification_tier === 'verified' ? 'Direct Tenancy Booking' : 'Apply for Tenancy'}</option>
              </select>
            </div>
            <div class="field">
              <label for="req-date">Visit / Move-in Date</label>
              <input id="req-date" name="move_in_date" type="date" min="${new Date().toISOString().slice(0, 10)}" class="input" required />
            </div>
          </div>
          <div class="form-hint" style="margin:-6px 0 0;">Reviews unlock only when <strong>both</strong> are done: (1) Verified tenant profile, and (2) Owner confirms you <strong>Visited</strong> by <strong>10:00 AM IST</strong> on the selected date.</div>
          <div class="field">
            <label for="req-duration">Stay Duration (months)</label>
            <input id="req-duration" name="duration_months" type="number" min="1" max="36" value="11" class="input" />
          </div>
          <div class="field">
            <label for="req-msg">Message to ${esc(p.owner_name)}</label>
            <textarea id="req-msg" name="message" class="textarea" placeholder="Introduce yourself, occupation, and preferred visit timing..." required></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-full">${p.verification_tier === 'verified' ? 'Book Verified Property Directly' : 'Send Approval Request'}</button>
        </form>`;
    } else {
      requestSection = `
        <div class="callout callout-amber">
          ${Icons.lock(17)}
          <div>${esc(data.request_block_reason)}</div>
        </div>
        ${!App.user ? `<button type="button" class="btn btn-primary btn-full" onclick="App.openAuthModal('login', 'tenant')">Tenant Login to continue</button>` : ''}`;
    }

    const reviewFormHtml = data.can_review
      ? `
        <form id="review-form" data-property-id="${p.id}" class="panel-card" style="margin-bottom:20px;display:flex;flex-direction:column;gap:12px;background:var(--surface-50);">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h4 style="margin:0;">Write your verified review</h4>
            <span class="badge badge-verified">Verified Profile + Visit Confirmed</span>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Rating</label>
              <div class="star-picker" id="star-picker">
                ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star-btn active" data-star="${n}" aria-label="${n} star">★</button>`).join('')}
              </div>
              <input type="hidden" name="rating" id="review-rating-val" value="5" />
            </div>
            <div class="field">
              <label for="rev-target">Review About</label>
              <select id="rev-target" name="target_type" class="select">
                <option value="property">Property</option>
                <option value="owner">Owner</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label for="rev-title">Headline</label>
            <input id="rev-title" name="title" class="input" placeholder="e.g., Bright flat, cooperative owner" required />
          </div>
          <div class="field">
            <label for="rev-comment">Your experience</label>
            <textarea id="rev-comment" name="comment" class="textarea" placeholder="Share honest details about the flat, water supply, locality, and owner responsiveness." required></textarea>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="rev-owner-rating">Owner Rating <span class="form-hint">(optional)</span></label>
              <select id="rev-owner-rating" name="owner_rating" class="select">
                <option value="">Skip separate owner rating</option>
                <option value="5">5 ★ — Excellent</option>
                <option value="4">4 ★ — Good</option>
                <option value="3">3 ★ — Average</option>
                <option value="2">2 ★ — Poor</option>
                <option value="1">1 ★ — Very Poor</option>
              </select>
            </div>
            <div class="field">
              <label for="rev-owner-comment">Owner Review <span class="form-hint">(optional)</span></label>
              <input id="rev-owner-comment" name="owner_review" class="input" placeholder="e.g., Responsive, clear terms" />
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <button type="submit" class="btn btn-primary btn-sm">Submit Review for Moderation</button>
            <span class="form-hint">Published after Admin review.</span>
          </div>
        </form>`
      : `<div class="callout ${data.my_review ? 'callout-mint' : 'callout-amber'}" style="margin-bottom:18px;">
          ${data.my_review ? Icons.shieldCheck(17) : Icons.lock(17)}
          <div><strong>Review protected:</strong> ${data.my_review
            ? `You submitted a review (Status: <strong>${esc(formatStatusLabel(data.my_review.moderation_status || 'published'))}</strong>).`
            : esc(data.review_block_reason || 'Both a verified tenant profile and an Owner-confirmed visit (by 10:00 AM IST on your visit date) are required to post a review.')}</div>
        </div>`;

    return `
      <section class="section" style="padding-top:28px;">
        <div class="container">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:12px;">
            <a href="#/browse" class="btn btn-ghost btn-sm">${Icons.arrowLeft(15)} Back to listings</a>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="btn btn-outline btn-sm" data-save-id="${p.id}">
                ${Icons.heart(p.is_saved, 14)} ${p.is_saved ? 'Saved' : 'Save home'}
              </button>
            </div>
          </div>

          <div class="detail-layout">
            <div>
              <div class="detail-photo">
                <img src="${esc(p.image_url)}" alt="${esc(p.title)}" />
                <span class="card-tag">${esc(p.category)}</span>
                ${p.verification_tier === 'verified' ? `<span class="card-verified-ribbon">${Icons.shieldCheck(12)} Verified</span>` : ''}
              </div>

              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">
                ${tierBadge}
                <span class="badge ${badgeClassForStatus(p.availability)}">${esc(p.availability)}</span>
                ${p.avg_rating ? `<span class="badge badge-neutral">${Icons.star(12)} ${p.avg_rating} (${p.review_count} review${p.review_count === 1 ? '' : 's'})</span>` : ''}
              </div>

              <h1 class="section-heading" style="margin-bottom:6px;">${esc(p.title)}</h1>
              <p class="section-sub" style="display:flex;align-items:center;gap:6px;">
                ${Icons.mapPin(15)} ${esc(p.address)}
              </p>

              <div class="specs-grid">
                <div class="spec-box">
                  <div class="spec-box-label">Property Type</div>
                  <div class="spec-box-val">${esc(p.property_type)}</div>
                </div>
                <div class="spec-box">
                  <div class="spec-box-label">Furnishing</div>
                  <div class="spec-box-val">${esc(p.furnishing)}</div>
                </div>
                <div class="spec-box">
                  <div class="spec-box-label">Carpet Area</div>
                  <div class="spec-box-val">${esc(p.area_sqft || '—')} sq.ft</div>
                </div>
                <div class="spec-box">
                  <div class="spec-box-label">Floor</div>
                  <div class="spec-box-val">${esc(p.floor_info || '—')}</div>
                </div>
              </div>

              <div class="panel-card" style="margin-bottom:24px;">
                <h2 style="margin:0 0 10px;font-size:1.15rem;">About this home</h2>
                <p style="margin:0 0 14px;color:var(--ink-700);line-height:1.65;">${esc(p.description)}</p>
                <div style="font-size:0.86rem;color:var(--ink-600);">
                  <strong>Preferred tenant:</strong> ${esc(p.preferred_tenant || 'Any')} · <strong>Bathrooms:</strong> ${esc(p.bathrooms)}
                </div>
                ${p.verification_tier === 'verified' ? `
                  <div class="callout callout-mint" style="margin-top:16px;flex-direction:column;align-items:flex-start;gap:8px;">
                    <div style="display:flex;align-items:center;gap:8px;font-weight:700;">${Icons.shieldCheck(17)} Physically Verified by RentTrust Admin (Premium Property)</div>
                    <ul style="margin:0;padding-left:18px;font-size:0.85rem;display:flex;flex-direction:column;gap:4px;">
                      <li><strong>Physical Inspection Passed:</strong> Address, photos, and property condition checked directly by RentTrust Admin.</li>
                      <li><strong>Direct Booking Enabled:</strong> You can book directly as a verified tenant without extra broker steps.</li>
                      <li><strong>Protected Payments &amp; Reviews:</strong> Payments require confirmation and both Owner &amp; Admin oversee verified-property bookings.</li>
                      ${p.owner_verification_status === 'verified' ? `<li><strong>Owner KYC:</strong> Property owner identity is Admin-verified.</li>` : ''}
                    </ul>
                    ${p.verification_note ? `<div style="font-size:0.82rem;opacity:0.9;"><strong>Admin Inspection Note:</strong> ${esc(p.verification_note)}</div>` : ''}
                  </div>` : p.verification_tier === 'sample' ? `
                  <div class="callout callout-amber" style="margin-top:16px;">
                    ${Icons.lock(16)}
                    <div><strong>Standard Listing:</strong> Approved by Admin as a Standard listing (not physically inspected yet). Schedule a visit before transferring deposit or rent.${p.verification_note ? ` <span class="form-hint">${esc(p.verification_note)}</span>` : ''}</div>
                  </div>` : p.verification_note ? `<div class="callout callout-amber" style="margin-top:14px;">${Icons.lock(16)}<span>${esc(p.verification_note)}</span></div>` : ''}
                <h3 style="margin:22px 0 8px;font-size:0.98rem;">Amenities</h3>
                <div class="amenities-list">
                  ${(p.amenities || []).map((a) => `<span class="amenity-pill">${Icons.check(12)} ${esc(a)}</span>`).join('')}
                </div>
              </div>

              <div class="panel-card">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
                  <h2 style="margin:0;font-size:1.15rem;">Protected Tenant Reviews (${reviews.length})</h2>
                  <span class="badge badge-neutral">${Icons.shieldCheck(12)} Verified stays only</span>
                </div>
                ${reviewFormHtml}
                ${reviews.length > 0
                  ? reviews.map((r) => `
                    <div class="review-card">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                        <div style="display:flex;align-items:center;gap:8px;">
                          <strong>${esc(r.tenant_name)}</strong>
                          <span class="badge badge-verified">Verified Stay</span>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px;">
                          <span style="font-size:0.78rem;color:var(--ink-500);">${formatDate(r.created_at)}</span>
                          ${App.user && (App.user.role === 'admin' || App.user.id === r.tenant_id)
                            ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:3px 7px;color:var(--red-700);" title="Delete review" onclick="App.deleteReview(${r.id})">${Icons.trash(13)}</button>`
                            : ''}
                        </div>
                      </div>
                      <div style="margin-bottom:4px;color:#eab308;font-size:0.95rem;">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</div>
                      <div style="font-weight:700;margin-bottom:3px;color:var(--ink-950);">${esc(r.title)}</div>
                      <p style="margin:0;color:var(--ink-600);font-size:0.9rem;">${esc(r.comment)}</p>
                      ${(r.owner_rating || r.owner_review) ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--surface-50);border:1px solid var(--line-200);font-size:0.84rem;"><strong>Owner rating:</strong> ${r.owner_rating ? `<span style="color:#eab308;">${'★'.repeat(r.owner_rating)}${'☆'.repeat(5 - r.owner_rating)}</span>` : ''}${r.owner_review ? ` — ${esc(r.owner_review)}` : ''}</div>` : ''}
                    </div>`).join('')
                  : `<p class="section-sub" style="padding:12px 0;">No verified reviews posted yet. Reviews unlock once an owner approves a tenant request.</p>`
                }
              </div>
            </div>

            <aside class="detail-sidebar">
              <div class="panel-card">
                <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;">
                  <div class="card-price" style="font-size:1.65rem;">${formatINR(p.rent_monthly)} <span>/ month</span></div>
                </div>
                <div style="font-size:0.86rem;color:var(--ink-500);margin-bottom:18px;">
                  Security deposit: <strong style="color:var(--ink-900);">${formatINR(p.deposit)}</strong> · Zero brokerage
                </div>

                <div style="display:flex;align-items:center;gap:10px;padding:12px;border-radius:var(--radius-md);background:var(--surface-50);border:1px solid var(--line-200);margin-bottom:16px;">
                  <div class="nav-user-avatar" style="width:36px;height:36px;font-size:0.88rem;">${esc((p.owner_name || 'O').charAt(0).toUpperCase())}</div>
                  <div>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <span style="font-weight:700;font-size:0.92rem;">${esc(p.owner_name)}</span>
                      ${p.owner_verification_status === 'verified' ? `<span class="badge badge-available" style="font-size:0.66rem;padding:2px 7px;display:inline-flex;align-items:center;gap:3px;">${Icons.shieldCheck(11)} Verified Owner</span>` : ''}
                    </div>
                    <div style="font-size:0.78rem;color:var(--ink-500);">Listed Property Owner</div>
                  </div>
                </div>

                <div style="display:flex;flex-direction:column;gap:14px;">
                  ${contactBox}
                  ${requestSection}
                </div>
              </div>
            </aside>
          </div>

          ${similar.length > 0 ? `
            <div style="margin-top:48px;">
              <h2 class="section-heading" style="font-size:1.45rem;margin-bottom:18px;">More rentals in ${esc(p.locality)}</h2>
              <div class="listings-grid">${similar.map(renderPropertyCard).join('')}</div>
            </div>` : ''}
        </div>
      </section>
    `;
  },

  // =======================
  // 4. HOW IT WORKS
  // =======================
  async howItWorks() {
    const stats = await API.get('/api/stats');
    return `
      <section class="page-header">
        <div class="container">
          <p class="eyebrow">Trust architecture</p>
          <h1 class="section-heading" style="font-size:2.2rem;">How RentTrust protects every rental</h1>
          <p class="section-sub">Three enforced platform safeguards backed by real database workflows and admin moderation.</p>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="stats-grid" style="margin-bottom:36px;">
            <div class="stat-card"><div class="stat-label">Total Pune Listings</div><div class="stat-value">${stats.total_properties}</div></div>
            <div class="stat-card"><div class="stat-label">Verified Homes</div><div class="stat-value">${stats.verified_listings}</div></div>
            <div class="stat-card"><div class="stat-label">Verified Tenants</div><div class="stat-value">${stats.verified_tenants}</div></div>
            <div class="stat-card"><div class="stat-label">Protected Reviews</div><div class="stat-value">${stats.protected_reviews}</div></div>
          </div>

          <div class="pillars-grid">
            <div class="pillar-card">
              <div class="pillar-icon">${Icons.fileCheck(22)}</div>
              <h3 style="margin:0 0 8px;font-family:var(--font-display);">1. Document Verified</h3>
              <p style="margin:0;color:var(--ink-600);font-size:0.92rem;line-height:1.6;">
                Anyone can browse unverified sample listings for free. To unlock verified listings and contact owners directly, tenants and owners upload a masked government ID (Aadhaar, Passport, Driving Licence, or Voter ID). Sensitive numbers are encrypted and files are reviewed strictly by RentTrust administrators.
              </p>
            </div>
            <div class="pillar-card">
              <div class="pillar-icon crimson">${Icons.usersCheck(22)}</div>
              <h3 style="margin:0 0 8px;font-family:var(--font-display);">2. Approval Controlled</h3>
              <p style="margin:0;color:var(--ink-600);font-size:0.92rem;line-height:1.6;">
                Verified tenants submit structured visit or tenancy requests. Property owners review the tenant's verified badge and occupation before clicking Approve or Reject — preventing spam calls and broker impersonation.
              </p>
            </div>
            <div class="pillar-card">
              <div class="pillar-icon">${Icons.shieldCheck(22)}</div>
              <h3 style="margin:0 0 8px;font-family:var(--font-display);">3. Review Protected</h3>
              <p style="margin:0;color:var(--ink-600);font-size:0.92rem;line-height:1.6;">
                Fake reviews are structurally blocked at the API level. Only tenants holding an owner-approved booking or admin-verified tenancy proof can submit a review, which is published after Admin moderation.
              </p>
            </div>
          </div>

          <div class="panel-card" style="margin-top:32px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:16px;">
            <div>
              <h3 style="margin:0 0 4px;">Separate Admin Access</h3>
              <p style="margin:0;color:var(--ink-500);font-size:0.9rem;">Public registration only supports Tenant and Property Owner roles. Authorised administrators sign in through a dedicated portal with full audit logging.</p>
            </div>
            <button type="button" class="btn btn-outline" onclick="App.openAdminLoginModal()">${Icons.lock(14)} Admin Login</button>
          </div>
        </div>
      </section>
    `;
  },

  // =======================
  // 5. DESIGN SYSTEM
  // =======================
  async designSystem() {
    const swatches = [
      ['Crimson 600 (Primary)', '#9e2135', '#fff'],
      ['Crimson 700 (Hover)', '#821a2b', '#fff'],
      ['Blush Hero', '#fcecef', '#1c1c21'],
      ['Ink 950 (Brand)', '#151518', '#fff'],
      ['Mint 700 (Trust)', '#147a43', '#fff'],
      ['Mint 50 (Surface)', '#eefbf3', '#147a43'],
      ['Red 700 (Unavailable)', '#b91c1c', '#fff'],
      ['Amber 700 (Pending)', '#b45309', '#fff'],
      ['Surface 50', '#f9f9fb', '#1c1c21'],
      ['Line 200', '#e7e7ec', '#1c1c21'],
    ];

    return `
      <section class="page-header">
        <div class="container">
          <p class="eyebrow">UI Reference</p>
          <h1 class="section-heading" style="font-size:2.1rem;">RentTrust Design System</h1>
          <p class="section-sub">Color tokens, typography, trust badges, buttons, and card primitives matched to the Figma Make reference.</p>
        </div>
      </section>
      <section class="section">
        <div class="container" style="display:flex;flex-direction:column;gap:34px;">
          <div>
            <h2 style="margin:0 0 14px;font-size:1.25rem;">Color Palette</h2>
            <div class="swatch-grid">
              ${swatches.map(([name, hex, ink]) => `
                <div class="swatch">
                  <div class="swatch-color" style="background:${hex};display:flex;align-items:flex-end;padding:8px 10px;color:${ink};font-size:0.76rem;font-weight:700;">${hex}</div>
                  <div class="swatch-info"><strong>${name}</strong></div>
                </div>`).join('')}
            </div>
          </div>

          <div class="form-grid-2">
            <div class="panel-card">
              <h3 style="margin:0 0 14px;">Buttons</h3>
              <div style="display:flex;flex-wrap:wrap;gap:10px;">
                <button class="btn btn-primary">${Icons.shieldCheck(15)} Primary Action</button>
                <button class="btn btn-outline">Outlined Button</button>
                <button class="btn btn-mint">Approve</button>
                <button class="btn btn-danger">Reject</button>
                <button class="btn btn-ghost">Ghost Link</button>
              </div>
            </div>
            <div class="panel-card">
              <h3 style="margin:0 0 14px;">Status &amp; Trust Badges</h3>
              <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
                <span class="badge badge-available">Available</span>
                <span class="badge badge-verified">${Icons.shieldCheck(12)} Document Verified</span>
                <span class="badge badge-pending">Pending Review</span>
                <span class="badge badge-unavailable">Unavailable</span>
                <span class="badge badge-sample">Free Sample</span>
                <span class="badge badge-crimson">Pune · Kothrud</span>
              </div>
            </div>
          </div>

          <div class="panel-card">
            <h3 style="margin:0 0 12px;">Typography</h3>
            <div style="font-family:var(--font-display);font-size:2.4rem;font-weight:800;letter-spacing:-0.03em;margin-bottom:8px;">
              A rental home you can <span style="color:var(--crimson-600);">actually trust.</span>
            </div>
            <p style="margin:0;color:var(--ink-600);max-width:650px;">
              Headings use <strong>Plus Jakarta Sans</strong> (700/800) with tight tracking. Body text, metadata, tables, and form controls use <strong>Inter</strong> (400/500/600) for clean readability.
            </p>
          </div>
        </div>
      </section>
    `;
  },

  // =======================
  // 6. TENANT DASHBOARD
  // =======================
  async dashboard() {
    if (!App.user) {
      return `
        <section class="section">
          <div class="container">
            <div class="empty-state">
              <h2 style="margin:0 0 8px;color:var(--ink-950);">Sign in to access your Tenant Dashboard</h2>
              <p style="margin:0 0 18px;">Upload verification documents, manage saved rentals, and track owner approval requests.</p>
              <button type="button" class="btn btn-primary" onclick="App.openAuthModal('login')">Log in</button>
            </div>
          </div>
        </section>`;
    }

    const data = await API.get('/api/tenant/dashboard');
    const u = data.user;
    const docs = data.documents || [];
    const requests = data.requests || [];
    const saved = data.saved_properties || [];
    const reviews = data.reviews || [];

    const verifyBanner = u.verification_status === 'verified'
      ? `<div class="callout callout-mint">${Icons.shieldCheck(18)}<div><strong>Identity Verified</strong> — You can unlock direct owner contacts and apply to all Verified Homes across Pune. ${esc(u.verification_note)}</div></div>`
      : u.verification_status === 'pending_review'
        ? `<div class="callout callout-amber">${Icons.lock(18)}<div><strong>Verification Pending Review</strong> — Our admin team is reviewing your latest uploaded document. ${esc(u.verification_note)}</div></div>`
        : `<div class="callout callout-crimson">${Icons.upload(18)}<div><strong>Verification Needed</strong> — Upload a masked ID below to unlock Verified Homes and owner approval requests. ${esc(u.verification_note)}</div></div>`;

    return `
      <section class="page-header">
        <div class="container" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:16px;">
          <div>
            <p class="eyebrow">Tenant Dashboard</p>
            <h1 class="section-heading">${esc(u.name)}</h1>
            <p class="section-sub">${esc(u.email)} ${u.occupation ? `· ${esc(u.occupation)}` : ''}</p>
          </div>
          <span class="badge ${badgeClassForStatus(u.verification_status)}" style="padding:7px 14px;font-size:0.8rem;">
            ${u.verification_status === 'verified' ? Icons.shieldCheck(14) : ''} Verification: ${formatStatusLabel(u.verification_status)}
          </span>
        </div>
      </section>

      <section class="section" style="padding-top:28px;">
        <div class="container" style="display:flex;flex-direction:column;gap:28px;">
          ${verifyBanner}

          <div class="stats-grid">
            <div class="stat-card"><div class="stat-label">Requests Sent</div><div class="stat-value">${requests.length}</div></div>
            <div class="stat-card"><div class="stat-label">Approved Requests</div><div class="stat-value">${requests.filter((r) => r.status === 'approved').length}</div></div>
            <div class="stat-card"><div class="stat-label">Saved Homes</div><div class="stat-value">${saved.length}</div></div>
            <div class="stat-card"><div class="stat-label">Verified Reviews</div><div class="stat-value">${reviews.length}</div></div>
          </div>

          <div class="detail-layout" style="grid-template-columns:0.85fr 1.15fr;gap:24px;">
            <div class="panel-card">
              <h2 style="margin:0 0 6px;font-size:1.15rem;">Upload Verification Document</h2>
              <p class="form-hint" style="margin:0 0 16px;">Stored privately. Visible only to you and authorised RentTrust administrators. Accepts JPG, PNG, WebP, PDF, or TXT (max 5 MB).</p>
              <form id="doc-upload-form" style="display:flex;flex-direction:column;gap:12px;">
                <div class="form-grid-2">
                  <div class="field">
                    <label for="doc-type">Document Type</label>
                    <select id="doc-type" name="doc_type" class="select">
                      <option value="aadhaar">Aadhaar Card (Masked)</option>
                      <option value="pan">PAN Card</option>
                      <option value="college_id">College / Student ID</option>
                      <option value="employment_letter">Employment Letter / Work ID</option>
                      <option value="passport">Passport</option>
                    </select>
                  </div>
                  <div class="field">
                    <label for="doc-num">Masked ID Number</label>
                    <input id="doc-num" name="doc_number_masked" class="input" placeholder="e.g., XXXX-XXXX-4821" />
                  </div>
                </div>
                <div class="field">
                  <label for="doc-occ">Occupation / Institute</label>
                  <input id="doc-occ" name="occupation" class="input" value="${esc(u.occupation)}" placeholder="e.g., Software Engineer, Infosys" />
                </div>
                <div class="field">
                  <label for="doc-file">Select Document File</label>
                  <input id="doc-file" name="document" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" required />
                </div>
                <button type="submit" class="btn btn-primary">${Icons.upload(15)} Submit for Verification</button>
              </form>
            </div>

            <div class="panel-card">
              <h2 style="margin:0 0 12px;font-size:1.15rem;">Submitted Documents (${docs.length})</h2>
              ${docs.length > 0 ? `
                <div class="table-wrap">
                  <table>
                    <thead><tr><th>Type</th><th>File</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody>
                      ${docs.map((d) => `
                        <tr>
                          <td><strong>${esc(d.doc_type.replace('_', ' ').toUpperCase())}</strong><div class="form-hint">${esc(d.doc_number_masked || '')}</div></td>
                          <td>${esc(d.original_filename)}</td>
                          <td>
                            <span class="badge ${badgeClassForStatus(d.status)}">${capFirst(d.status)}</span>
                            ${d.admin_note ? `<div class="form-hint">${esc(d.admin_note)}</div>` : ''}
                          </td>
                          <td><a href="/api/documents/${d.id}/file" target="_blank" class="btn btn-outline btn-sm">View</a></td>
                        </tr>`).join('')}
                    </tbody>
                  </table>
                </div>` : `<p class="section-sub">No verification documents uploaded yet.</p>`}
            </div>
          </div>

          <div class="panel-card">
            <h2 style="margin:0 0 14px;font-size:1.15rem;">My Rental &amp; Visit Requests (${requests.length})</h2>
            ${requests.length > 0 ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Property</th><th>Type &amp; Move-in</th><th>Status</th><th>Owner Contact</th><th>Action</th></tr></thead>
                  <tbody>
                    ${requests.map((r) => `
                      <tr>
                        <td>
                          <a href="#/property/${r.property_id}" style="font-weight:700;color:var(--ink-950);">${esc(r.property_title)}</a>
                          <div class="form-hint">${esc(r.locality)} · ${esc(r.property_type)} · ${formatINR(r.rent_monthly)}/mo</div>
                        </td>
                        <td>${capFirst(r.request_type)}<div class="form-hint">${esc(r.move_in_date || 'Flexible')} · ${r.duration_months} mo</div></td>
                        <td>
                          <span class="badge ${badgeClassForStatus(r.status)}">${capFirst(r.status)}</span>
                          ${r.owner_note ? `<div class="form-hint">${esc(r.owner_note)}</div>` : ''}
                        </td>
                        <td>
                          ${r.owner_contact.unlocked
                            ? `<div><strong>${esc(r.owner_name)}</strong></div><div class="form-hint">${esc(r.owner_contact.phone)}</div>`
                            : `<span class="form-hint">${Icons.lock(12)} On approval</span>`}
                        </td>
                        <td>
                          ${r.status === 'pending'
                            ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.cancelRequest(${r.id})">Cancel</button>`
                            : r.status === 'approved' && !r.review_id
                              ? `<a href="#/property/${r.property_id}" class="btn btn-mint btn-sm">Write review</a>`
                              : `<a href="#/property/${r.property_id}" class="btn btn-outline btn-sm">Open</a>`}
                        </td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>` : `<p class="section-sub">You haven't requested any visits or homes yet. <a href="#/browse" style="color:var(--crimson-600);font-weight:600;">Browse rentals</a>.</p>`}
          </div>

          <div>
            <h2 style="margin:0 0 16px;font-size:1.2rem;">Saved Homes (${saved.length})</h2>
            ${saved.length > 0
              ? `<div class="listings-grid">${saved.map(renderPropertyCard).join('')}</div>`
              : `<div class="empty-state">Click the heart icon on any listing to save it here.</div>`}
          </div>

          <div class="panel-card">
            <h2 style="margin:0 0 14px;font-size:1.15rem;">My Verified Reviews (${reviews.length})</h2>
            ${reviews.length > 0 ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Property</th><th>Rating</th><th>Review</th><th>Date</th><th>Action</th></tr></thead>
                  <tbody>
                    ${reviews.map((rv) => `
                      <tr>
                        <td><a href="#/property/${rv.property_id}" style="font-weight:700;">${esc(rv.property_title)}</a><div class="form-hint">${esc(rv.locality)}</div></td>
                        <td style="color:#eab308;white-space:nowrap;">${'★'.repeat(rv.rating)}${'☆'.repeat(5 - rv.rating)}</td>
                        <td><strong>${esc(rv.title)}</strong><div class="form-hint">${esc(rv.comment)}</div></td>
                        <td class="form-hint" style="white-space:nowrap;">${formatDate(rv.created_at)}</td>
                        <td><button type="button" class="btn btn-danger btn-sm" onclick="App.deleteReview(${rv.id})">${Icons.trash(13)} Delete</button></td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>` : `<p class="section-sub">You haven't published any verified stay reviews yet. Reviews unlock once an owner approves your request.</p>`}
          </div>

          ${renderProfileSecurityPanel(u)}
          ${u.role === 'tenant' ? renderAccountDeletionPanel(u) : ''}
        </div>
      </section>
    `;
  },

  // =======================
  // 7. OWNER DASHBOARD
  // =======================
  async owner() {
    if (!App.user || !['owner', 'admin'].includes(App.user.role)) {
      return `
        <section class="section">
          <div class="container">
            <div class="empty-state">
              <h2 style="margin:0 0 8px;color:var(--ink-950);">Property Owner Portal</h2>
              <p style="margin:0 0 18px;">Sign in with an Owner account to list Pune rentals, upload photos, and approve verified tenant requests.</p>
              <button type="button" class="btn btn-primary" onclick="App.openAuthModal('login')">Log in as Owner</button>
            </div>
          </div>
        </section>`;
    }

    const data = await API.get('/api/owner/dashboard');
    const { stats, properties, incoming_requests: reqs } = data;
    App.ownerProperties = properties;

    return `
      <section class="page-header">
        <div class="container" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
          <div>
            <p class="eyebrow">Owner Workspace</p>
            <h1 class="section-heading">Manage your listings &amp; approvals</h1>
            <p class="section-sub">Control availability, request RentTrust verification, and review verified tenant applications.</p>
          </div>
          <button type="button" class="btn btn-primary" onclick="App.openNewPropertyModal()">+ List New Property</button>
        </div>
      </section>

      <section class="section" style="padding-top:28px;">
        <div class="container" style="display:flex;flex-direction:column;gap:28px;">
          <div class="stats-grid">
            <div class="stat-card"><div class="stat-label">Total Listings</div><div class="stat-value">${stats.total_listings}</div></div>
            <div class="stat-card"><div class="stat-label">Verified Listings</div><div class="stat-value">${stats.verified_listings}</div></div>
            <div class="stat-card"><div class="stat-label">Pending Requests</div><div class="stat-value">${stats.pending_requests}</div></div>
            <div class="stat-card"><div class="stat-label">Approved Tenants</div><div class="stat-value">${stats.approved_requests}</div></div>
          </div>

          <div class="panel-card">
            <h2 style="margin:0 0 14px;font-size:1.15rem;">Incoming Tenant Approval Queue (${reqs.length})</h2>
            ${reqs.length > 0 ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Tenant</th><th>Property</th><th>Request Details</th><th>Status</th><th>Decision</th></tr></thead>
                  <tbody>
                    ${reqs.map((r) => `
                      <tr>
                        <td>
                          <strong>${esc(r.tenant_name)}</strong>
                          <div style="margin-top:3px;"><span class="badge ${badgeClassForStatus(r.tenant_verification)}">${capFirst(r.tenant_verification)}</span></div>
                          <div class="form-hint">${esc(r.tenant_occupation || r.tenant_email)}</div>
                        </td>
                        <td><a href="#/property/${r.property_id}" style="font-weight:600;">${esc(r.property_title)}</a><div class="form-hint">${esc(r.locality)}</div></td>
                        <td style="max-width:260px;">
                          <div><strong>${capFirst(r.request_type)}</strong> · ${esc(r.move_in_date || 'Flexible')} (${r.duration_months} mo)</div>
                          <div class="form-hint">${esc(r.message || 'No message')}</div>
                        </td>
                        <td><span class="badge ${badgeClassForStatus(r.status)}">${capFirst(r.status)}</span></td>
                        <td>
                          ${r.status === 'pending' ? `
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                              <button type="button" class="btn btn-mint btn-sm" onclick="App.decideRequest(${r.id}, 'approved')">Approve</button>
                              <button type="button" class="btn btn-danger btn-sm" onclick="App.decideRequest(${r.id}, 'rejected')">Reject</button>
                            </div>` : `<span class="form-hint">${esc(r.owner_note || 'Decided')}</span>`}
                        </td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>` : `<p class="section-sub">No incoming requests yet.</p>`}
          </div>

          <div class="panel-card">
            <h2 style="margin:0 0 14px;font-size:1.15rem;">My Properties (${properties.length})</h2>
            ${properties.length > 0 ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Listing</th><th>Rent</th><th>Availability</th><th>Trust Tier</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${properties.map((p) => `
                      <tr>
                        <td>
                          <div style="display:flex;align-items:center;gap:12px;">
                            <img src="${esc(p.image_url)}" alt="${esc(p.title)}" style="width:62px;height:44px;object-fit:cover;border-radius:8px;" />
                            <div>
                              <a href="#/property/${p.id}" style="font-weight:700;">${esc(p.title)}</a>
                              <div class="form-hint">${esc(p.locality)} · ${esc(p.property_type)} · ${esc(p.furnishing)}</div>
                            </div>
                          </div>
                        </td>
                        <td><strong>${formatINR(p.rent_monthly)}</strong><div class="form-hint">Deposit ${formatINR(p.deposit)}</div></td>
                        <td>
                          <button type="button" class="badge ${badgeClassForStatus(p.availability)}" style="border:none;cursor:pointer;" onclick="App.toggleAvailability(${p.id}, '${p.availability === 'Available' ? 'Unavailable' : 'Available'}')" title="Click to toggle">
                            ${esc(p.availability)} ↻
                          </button>
                        </td>
                        <td>
                          <span class="badge ${badgeClassForStatus(p.verification_tier)}">${capFirst(p.verification_tier)}</span>
                          ${p.verification_tier === 'sample' ? `<div style="margin-top:4px;"><button type="button" class="btn btn-ghost btn-sm" style="padding:3px 6px;font-size:0.74rem;color:var(--crimson-600);" onclick="App.requestPropVerify(${p.id})">Request verify</button></div>` : ''}
                        </td>
                        <td>
                          <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            <a href="#/property/${p.id}" class="btn btn-outline btn-sm">View</a>
                            <button type="button" class="btn btn-outline btn-sm" onclick="App.openEditPropertyModal(${p.id})">${Icons.edit(13)} Edit</button>
                            <button type="button" class="btn btn-danger btn-sm" onclick="App.deleteProperty(${p.id})">Delete</button>
                          </div>
                        </td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>` : `<div class="empty-state">You haven't listed any properties yet. Click "+ List New Property" above.</div>`}
          </div>

          ${renderProfileSecurityPanel(App.user)}
          ${App.user.role === 'owner' ? renderAccountDeletionPanel(App.user) : ''}
        </div>
      </section>
    `;
  },

  // =======================
  // 8. ADMIN PORTAL
  // =======================
  async admin() {
    if (!App.user || App.user.role !== 'admin') {
      return `
        <section class="section">
          <div class="container">
            <div class="empty-state">
              <div style="margin-bottom:12px;color:var(--crimson-600);">${Icons.lock(28)}</div>
              <h2 style="margin:0 0 8px;color:var(--ink-950);">Authorised Administrators Only</h2>
              <p style="margin:0 0 18px;">Separate access for RentTrust administrators. There is no public sign-up for admin accounts.</p>
              <button type="button" class="btn btn-primary" onclick="App.openAdminLoginModal()">${Icons.lock(14)} Admin Login</button>
            </div>
          </div>
        </section>`;
    }

    const data = await API.get('/api/admin/overview');
    const { stats, documents, properties, users, reviews, audit_logs: logs } = data;
    const activeTab = App.adminTab || 'docs';
    const docFilter = App.adminDocFilter || 'all';
    const propFilter = App.adminPropFilter || 'all';
    const filteredDocs = docFilter === 'all' ? documents : documents.filter((d) => d.status === docFilter);
    const filteredProps = propFilter === 'all' ? properties : properties.filter((p) => p.verification_tier === propFilter);

    return `
      <section class="page-header">
        <div class="container" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
          <div>
            <p class="eyebrow">Restricted Portal</p>
            <h1 class="section-heading">RentTrust Administration</h1>
            <p class="section-sub">Verify tenant identity documents, approve property trust badges, moderate reviews, and inspect the audit trail.</p>
          </div>
          <span class="badge badge-crimson" style="padding:7px 14px;">${Icons.lock(13)} Admin: ${esc(App.user.name)}</span>
        </div>
      </section>

      <section class="section" style="padding-top:28px;">
        <div class="container">
          <div class="stats-grid" style="margin-bottom:26px;">
            <div class="stat-card"><div class="stat-label">Pending Docs</div><div class="stat-value" style="color:${stats.pending_docs ? 'var(--amber-700)' : 'var(--ink-950)'};">${stats.pending_docs}</div></div>
            <div class="stat-card"><div class="stat-label">Pending Properties</div><div class="stat-value" style="color:${stats.pending_properties ? 'var(--amber-700)' : 'var(--ink-950)'};">${stats.pending_properties}</div></div>
            <div class="stat-card"><div class="stat-label">Verified Tenants</div><div class="stat-value">${stats.verified_tenants}</div></div>
            <div class="stat-card"><div class="stat-label">Verified Listings</div><div class="stat-value">${stats.verified_properties} / ${stats.total_properties}</div></div>
          </div>

          <div class="tabs">
            <button type="button" class="tab-btn ${activeTab === 'docs' ? 'active' : ''}" onclick="App.setAdminTab('docs')">Document Queue (${stats.pending_docs})</button>
            <button type="button" class="tab-btn ${activeTab === 'props' ? 'active' : ''}" onclick="App.setAdminTab('props')">Property Verification (${properties.length})</button>
            <button type="button" class="tab-btn ${activeTab === 'users' ? 'active' : ''}" onclick="App.setAdminTab('users')">Users (${users.length})</button>
            <button type="button" class="tab-btn ${activeTab === 'reviews' ? 'active' : ''}" onclick="App.setAdminTab('reviews')">Reviews (${reviews.length})</button>
            <button type="button" class="tab-btn ${activeTab === 'audit' ? 'active' : ''}" onclick="App.setAdminTab('audit')">Audit Log (${logs.length})</button>
          </div>

          ${activeTab === 'docs' ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
              ${['all', 'pending', 'verified', 'rejected'].map((s) => `
                <button type="button" class="filter-pill ${docFilter === s ? 'active' : ''}" onclick="App.setAdminFilter('docs', '${s}')">${capFirst(s)}</button>
              `).join('')}
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Applicant</th><th>Document</th><th>Status</th><th>Inspect</th><th>Review Decision</th></tr></thead>
                <tbody>
                  ${filteredDocs.length > 0 ? filteredDocs.map((d) => `
                    <tr>
                      <td><strong>${esc(d.user_name)}</strong><div class="form-hint">${esc(d.user_email)} · ${esc(d.user_occupation || '')}</div></td>
                      <td><strong>${esc(d.doc_type.replace('_', ' ').toUpperCase())}</strong><div class="form-hint">${esc(d.original_filename)} · ${esc(d.doc_number_masked || '')}</div></td>
                      <td><span class="badge ${badgeClassForStatus(d.status)}">${capFirst(d.status)}</span>${d.admin_note ? `<div class="form-hint">${esc(d.admin_note)}</div>` : ''}</td>
                      <td><a href="/api/documents/${d.id}/file" target="_blank" class="btn btn-outline btn-sm">Open file</a></td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button type="button" class="btn btn-mint btn-sm" onclick="App.reviewDoc(${d.id}, 'verified')">Approve</button>
                          <button type="button" class="btn btn-danger btn-sm" onclick="App.reviewDoc(${d.id}, 'rejected')">Reject</button>
                        </div>
                      </td>
                    </tr>`).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--ink-500);padding:28px;">No documents match this filter.</td></tr>`}
                </tbody>
              </table>
            </div>` : ''}

          ${activeTab === 'props' ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
              ${['all', 'pending', 'verified', 'sample', 'rejected'].map((s) => `
                <button type="button" class="filter-pill ${propFilter === s ? 'active' : ''}" onclick="App.setAdminFilter('props', '${s}')">${capFirst(s)}</button>
              `).join('')}
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Property</th><th>Owner</th><th>Rent</th><th>Current Tier</th><th>Admin Action</th></tr></thead>
                <tbody>
                  ${filteredProps.length > 0 ? filteredProps.map((p) => `
                    <tr>
                      <td><a href="#/property/${p.id}" style="font-weight:700;">${esc(p.title)}</a><div class="form-hint">${esc(p.locality)} · ${esc(p.property_type)} · ${esc(p.availability)}</div></td>
                      <td>${esc(p.owner_name)}<div class="form-hint">${esc(p.owner_email)}</div></td>
                      <td>${formatINR(p.rent_monthly)}</td>
                      <td><span class="badge ${badgeClassForStatus(p.verification_tier)}">${capFirst(p.verification_tier)}</span></td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          ${p.verification_tier !== 'verified' ? `<button type="button" class="btn btn-mint btn-sm" onclick="App.verifyProperty(${p.id}, 'verified')">Verify</button>` : ''}
                          ${p.verification_tier !== 'sample' ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.verifyProperty(${p.id}, 'sample')">Set Sample</button>` : ''}
                          ${p.verification_tier !== 'rejected' ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.verifyProperty(${p.id}, 'rejected')">Reject</button>` : ''}
                        </div>
                      </td>
                    </tr>`).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--ink-500);padding:28px;">No properties match this filter.</td></tr>`}
                </tbody>
              </table>
            </div>` : ''}

          ${activeTab === 'users' ? `
            <div class="table-wrap">
              <table>
                <thead><tr><th>User</th><th>Role</th><th>Verification</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  ${users.map((u) => `
                    <tr>
                      <td><strong>${esc(u.name)}</strong><div class="form-hint">${esc(u.email)}</div></td>
                      <td><span class="badge badge-neutral">${capFirst(u.role)}</span></td>
                      <td><span class="badge ${badgeClassForStatus(u.verification_status)}">${capFirst(u.verification_status)}</span></td>
                      <td><span class="badge ${u.is_active ? 'badge-available' : 'badge-unavailable'}">${u.is_active ? 'Active' : 'Disabled'}</span></td>
                      <td>
                        ${u.id !== App.user.id
                          ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.toggleUserActive(${u.id}, ${u.is_active ? 'false' : 'true'})">${u.is_active ? 'Deactivate' : 'Activate'}</button>`
                          : `<span class="form-hint">Current admin</span>`}
                      </td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>` : ''}

          ${activeTab === 'reviews' ? `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Property</th><th>Tenant</th><th>Rating</th><th>Review</th><th>Action</th></tr></thead>
                <tbody>
                  ${reviews.map((r) => `
                    <tr>
                      <td><strong>${esc(r.property_title)}</strong><div class="form-hint">${esc(r.locality)}</div></td>
                      <td>${esc(r.tenant_name)}<div class="form-hint">${formatDate(r.created_at)}</div></td>
                      <td style="color:#eab308;white-space:nowrap;">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</td>
                      <td><strong>${esc(r.title)}</strong><div class="form-hint">${esc(r.comment)}</div></td>
                      <td><button type="button" class="btn btn-danger btn-sm" onclick="App.deleteReview(${r.id})">Remove</button></td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>` : ''}

          ${activeTab === 'audit' ? `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead>
                <tbody>
                  ${logs.map((l) => `
                    <tr>
                      <td style="white-space:nowrap;" class="form-hint">${new Date(l.created_at).toLocaleString('en-IN')}</td>
                      <td>${esc(l.actor_name || 'System')} ${l.actor_role ? `<span class="badge badge-neutral">${esc(l.actor_role)}</span>` : ''}</td>
                      <td><code style="font-size:0.78rem;background:var(--surface-50);padding:2px 6px;border-radius:4px;">${esc(l.action)}</code></td>
                      <td>${esc(l.details)}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>` : ''}
        </div>
      </section>
    `;
  },
};
