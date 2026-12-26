/* RentTrust Platform SPA Controller */
const App = {
  user: null,
  unreadNotifications: 0,
  adminTab: 'tenant-verifs',
  adminDocFilter: 'all',
  adminPropFilter: 'all',
  adminPayFilter: 'all',
  ownerProperties: [],
  tenantBookings: [],
  paymentLookup: {},
  mobileOpen: false,
  demoMode: window.RENTTRUST_DEMO_MODE !== false,
  verificationToken: '',

  async init() {
    window.addEventListener('hashchange', () => {
      if (this.mobileOpen) this.toggleMobileMenu(false);
      this.render();
    });
    document.addEventListener('click', (e) => {
      const saveBtn = e.target.closest('[data-save-id]');
      if (saveBtn) {
        e.preventDefault();
        this.toggleSave(Number(saveBtn.dataset.saveId), saveBtn);
      }
    });

    await this.refreshSession();
    await this.render();
  },

  async refreshSession() {
    try {
      const res = await API.get('/api/auth/me');
      this.user = res.user || null;
      this.unreadNotifications = Number(res.unread_notifications || 0);
    } catch {
      this.user = null;
      this.unreadNotifications = 0;
    }
    this.renderHeader();
    this.renderFooter();
  },

  parseRoute() {
    const raw = (location.hash || '#/').slice(1);
    const [pathPart, queryPart] = raw.split('?');
    const path = pathPart || '/';
    const params = {};
    if (queryPart) {
      const sp = new URLSearchParams(queryPart);
      for (const [k, v] of sp.entries()) params[k] = v;
    }
    return { path, params };
  },

  renderHeader() {
    const { path } = this.parseRoute();
    const header = document.getElementById('site-header');
    const u = this.user;
    const isOwner = u && u.role === 'owner';
    const isAdmin = u && u.role === 'admin';
    const isTenant = u && u.role === 'tenant';

    const dashHref = isAdmin ? '#/admin' : isOwner ? '#/owner' : '#/dashboard';
    const dashLabel = isAdmin ? 'Admin Portal' : isOwner ? 'Owner Portal' : 'Tenant Dashboard';

    // Owner does NOT see Tenant-only "Find a home" link!
    const navLinksHtml = isOwner
      ? `
        <a href="#/owner/dashboard" class="nav-link ${path.startsWith('/owner') ? 'active' : ''}">Dashboard</a>
        <a href="#/owner/properties" class="nav-link">My Properties</a>
        <a href="#/how-it-works" class="nav-link ${path.startsWith('/how-it-works') ? 'active' : ''}">How it works</a>
        <a href="#/design-system" class="nav-link ${path.startsWith('/design-system') ? 'active' : ''}">Design system</a>
      `
      : isAdmin
        ? `
          <a href="#/admin" class="nav-link ${path.startsWith('/admin') ? 'active' : ''}">Admin Portal</a>
          <a href="#/how-it-works" class="nav-link ${path.startsWith('/how-it-works') ? 'active' : ''}">How it works</a>
          <a href="#/design-system" class="nav-link ${path.startsWith('/design-system') ? 'active' : ''}">Design system</a>
        `
        : `
          <a href="#/browse" class="nav-link ${path.startsWith('/browse') ? 'active' : ''}">Find a home</a>
          <a href="#/how-it-works" class="nav-link ${path.startsWith('/how-it-works') ? 'active' : ''}">How it works</a>
          <a href="#/design-system" class="nav-link ${path.startsWith('/design-system') ? 'active' : ''}">Design system</a>
        `;

    const rightControls = u
      ? `
        <a href="${dashHref}" class="nav-user-chip">
          <span class="nav-user-avatar" style="overflow:hidden;">${u.profile_photo_url ? `<img src="${esc(u.profile_photo_url)}" alt="" style="width:100%;height:100%;object-fit:cover;" />` : esc(u.name.charAt(0).toUpperCase())}</span>
          <span>${esc(u.name.split(' ')[0])} · ${esc(dashLabel)}</span>
          ${!isAdmin && u.verification_status === 'verified' ? `<span class="badge badge-available" style="font-size:0.64rem;padding:2px 6px;display:inline-flex;align-items:center;gap:3px;">${Icons.shieldCheck(10)} Verified</span>` : ''}
          ${this.unreadNotifications > 0 && !isAdmin ? `<span class="dash-nav-badge" style="min-width:18px;height:18px;font-size:0.65rem;">${this.unreadNotifications}</span>` : ''}
        </a>
        <button type="button" class="btn btn-ghost btn-sm" onclick="App.logout()">Log out</button>
        ${this.demoMode ? '<button type="button" class="btn btn-primary btn-sm" onclick="App.openPrototypeDrawer()">View prototype</button>' : ''}
      `
      : `
        <button type="button" class="btn btn-ghost btn-sm" onclick="App.openAuthModal('login', 'tenant')">Tenant Login</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="App.openAuthModal('login', 'owner')">Owner Login</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="App.openAuthModal('register', 'tenant')">Create account</button>
        ${this.demoMode ? '<button type="button" class="btn btn-primary btn-sm" onclick="App.openPrototypeDrawer()">View prototype</button>' : ''}
      `;

    header.innerHTML = `
      <div class="container header-inner">
        <a href="#/" class="brand">
          <span class="brand-mark">${Icons.shieldCheck(18)}</span>
          <span>RentTrust</span>
        </a>
        <nav class="nav-links" aria-label="Primary">${navLinksHtml}</nav>
        <div class="header-actions">${rightControls}</div>
        <button type="button" class="mobile-menu-btn" aria-label="Toggle menu" onclick="App.toggleMobileMenu()">
          ${Icons.menu(20)}
        </button>
      </div>
      <div class="mobile-drawer ${this.mobileOpen ? 'open' : ''}" id="mobile-drawer">
        ${isOwner
          ? `<a href="#/owner/dashboard" class="nav-link" onclick="App.toggleMobileMenu(false)">Owner Dashboard</a>
             <a href="#/owner/properties" class="nav-link" onclick="App.toggleMobileMenu(false)">My Properties</a>`
          : isAdmin
            ? `<a href="#/admin" class="nav-link" onclick="App.toggleMobileMenu(false)">Admin Portal</a>`
            : `<a href="#/browse" class="nav-link" onclick="App.toggleMobileMenu(false)">Find a home</a>`}
        <a href="#/how-it-works" class="nav-link" onclick="App.toggleMobileMenu(false)">How it works</a>
        <a href="#/design-system" class="nav-link" onclick="App.toggleMobileMenu(false)">Design system</a>
        <hr style="border:none;border-top:1px solid var(--line-200);width:100%;margin:4px 0;" />
        ${u
          ? `<a href="${dashHref}" class="btn btn-outline btn-full" onclick="App.toggleMobileMenu(false)">${esc(dashLabel)}</a>
             <button type="button" class="btn btn-ghost btn-full" onclick="App.logout();App.toggleMobileMenu(false)">Log out</button>`
          : `<button type="button" class="btn btn-outline btn-full" onclick="App.openAuthModal('login', 'tenant');App.toggleMobileMenu(false)">Tenant Login</button>
             <button type="button" class="btn btn-outline btn-full" onclick="App.openAuthModal('login', 'owner');App.toggleMobileMenu(false)">Owner Login</button>
             <button type="button" class="btn btn-primary btn-full" onclick="App.openAuthModal('register', 'tenant');App.toggleMobileMenu(false)">Create account</button>`}
        ${this.demoMode ? '<button type="button" class="btn btn-primary btn-full" onclick="App.openPrototypeDrawer();App.toggleMobileMenu(false)">View prototype</button>' : ''}
      </div>
    `;
  },

  toggleMobileMenu(force) {
    this.mobileOpen = typeof force === 'boolean' ? force : !this.mobileOpen;
    const el = document.getElementById('mobile-drawer');
    if (el) el.classList.toggle('open', this.mobileOpen);
  },

  renderFooter() {
    const footer = document.getElementById('site-footer');
    footer.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <a href="#/" class="brand" style="margin-bottom:10px;">
              <span class="brand-mark">${Icons.shieldCheck(17)}</span>
              <span>RentTrust</span>
            </a>
            <p class="form-hint" style="max-width:300px;line-height:1.6;">
              Document-verified rental marketplace for Kothrud, Karve Nagar and Warje, Pune. Built with strict role controls, KYC verification, and protected stay reviews.
            </p>
          </div>
          <div class="footer-col">
            <h4>Localities</h4>
            <a href="#/browse?locality=Kothrud">Kothrud</a>
            <a href="#/browse?locality=Karve%20Nagar">Karve Nagar</a>
            <a href="#/browse?locality=Warje">Warje</a>
          </div>
          <div class="footer-col">
            <h4>Platform</h4>
            <a href="#/browse">Find a home</a>
            <a href="#/browse?tier=verified">Verified homes</a>
            <a href="#/how-it-works">How it works</a>
            <a href="#/design-system">Design system</a>
          </div>
          <div class="footer-col">
            <h4>Access</h4>
            <button type="button" onclick="App.openAuthModal('login', 'tenant')">Tenant Login</button>
            <button type="button" onclick="App.openAuthModal('login', 'owner')">Owner Login</button>
            <button type="button" onclick="App.openAuthModal('register', 'tenant')">Create account</button>
            <button type="button" onclick="App.openAdminLoginModal()">Admin Login</button>
            ${this.demoMode ? '<button type="button" onclick="App.openPrototypeDrawer()">View prototype roles</button>' : ''}
          </div>
        </div>
        <div class="footer-bottom">
          <span>© 2026 RentTrust Platform · Pune, Maharashtra</span>
          <span>Document verified · Approval controlled · Review protected</span>
        </div>
      </div>
    `;
  },

  async render() {
    const main = document.getElementById('app-main');
    const { path, params } = this.parseRoute();

    // Support direct login/register hash links
    if (path === '/login/tenant') { location.hash = '#/'; this.openAuthModal('login', 'tenant'); return; }
    if (path === '/login/owner') { location.hash = '#/'; this.openAuthModal('login', 'owner'); return; }
    if (path === '/register/tenant') { location.hash = '#/'; this.openAuthModal('register', 'tenant'); return; }
    if (path === '/register/owner') { location.hash = '#/'; this.openAuthModal('register', 'owner'); return; }
    if (path === '/admin-login') { location.hash = '#/'; this.openAdminLoginModal(); return; }

    this.renderHeader();
    main.innerHTML = `<div class="container" style="padding:80px 24px;text-align:center;color:var(--ink-500);">Loading RentTrust…</div>`;

    try {
      let html = '';
      if (path === '/' || path === '') {
        html = await Pages.home();
      } else if (path === '/browse') {
        html = await Pages.browse(params);
      } else if (path.startsWith('/property/')) {
        html = await Pages.property(Number(path.split('/')[2]));
      } else if (path === '/how-it-works') {
        html = await Pages.howItWorks();
      } else if (path === '/design-system') {
        html = await Pages.designSystem();
      } else if (path.startsWith('/dashboard')) {
        const sub = path.split('/')[2] || 'bookings';
        html = await Pages.dashboard(sub);
      } else if (path.startsWith('/owner')) {
        const sub = path.split('/')[2] || 'dashboard';
        html = await Pages.owner(sub);
      } else if (path === '/admin') {
        html = await Pages.admin();
      } else {
        html = await Pages.home();
      }

      main.innerHTML = html;
      this.renderHeader();
      this.bindPageEvents();
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (err) {
      main.innerHTML = `
        <div class="container" style="padding:72px 24px;">
          <div class="empty-state">
            <h2 style="margin:0 0 8px;color:var(--ink-950);">Could not load this view</h2>
            <p style="margin:0 0 18px;">${esc(err.message)}</p>
            <a href="#/" class="btn btn-primary btn-sm">Go home</a>
          </div>
        </div>`;
    }
  },

  bindPasswordStrength(pwInput, rulesPrefix, confirmInput, matchEl) {
    if (!pwInput) return;
    const update = () => {
      const val = pwInput.value || '';
      const checks = {
        len: val.length >= 8,
        upper: /[A-Z]/.test(val),
        lower: /[a-z]/.test(val),
        num: /[0-9]/.test(val),
        spec: /[^A-Za-z0-9]/.test(val),
      };
      const container = document.getElementById(`${rulesPrefix}-rules`);
      if (container) {
        Object.entries(checks).forEach(([key, ok]) => {
          const el = container.querySelector(`[data-rule="${key}"]`);
          if (el) {
            el.classList.toggle('ok', ok);
            el.textContent = (ok ? '✓ ' : '○ ') + el.textContent.replace(/^[✓○]\s*/, '');
          }
        });
      }
      if (confirmInput && matchEl) {
        if (!confirmInput.value) {
          matchEl.textContent = '';
          matchEl.className = 'pw-match-status';
        } else if (pwInput.value === confirmInput.value) {
          matchEl.textContent = '✓ Passwords match';
          matchEl.className = 'pw-match-status ok';
        } else {
          matchEl.textContent = 'Passwords do not match';
          matchEl.className = 'pw-match-status mismatch';
        }
      }
    };
    pwInput.addEventListener('input', update);
    if (confirmInput) confirmInput.addEventListener('input', update);
  },

  checkStrengthClient(pw) {
    if (!pw || pw.length < 8) return 'Password must be at least 8 characters long.';
    if (!/[A-Z]/.test(pw)) return 'Password must include at least one uppercase letter.';
    if (!/[a-z]/.test(pw)) return 'Password must include at least one lowercase letter.';
    if (!/[0-9]/.test(pw)) return 'Password must include at least one number.';
    if (!/[^A-Za-z0-9]/.test(pw)) return 'Password must include at least one special character.';
    return '';
  },

  bindPageEvents() {
    // Browse filter form
    const filterForm = document.getElementById('browse-filter-form');
    if (filterForm) {
      const applyFilters = (extra = {}) => {
        const fd = new FormData(filterForm);
        const current = this.parseRoute().params;
        const next = {
          q: fd.get('q') || '',
          locality: fd.get('locality') || 'All',
          property_type: fd.get('property_type') || 'All',
          furnishing: fd.get('furnishing') || 'All',
          max_rent: fd.get('max_rent') || '',
          sort: fd.get('sort') || 'newest',
          tier: current.tier || 'all',
          category: current.category || 'All',
          availability: current.availability || 'All',
          ...extra,
        };
        const sp = new URLSearchParams();
        Object.entries(next).forEach(([k, v]) => {
          if (v && v !== 'All' && v !== 'all') sp.set(k, v);
        });
        location.hash = `#/browse${sp.toString() ? `?${sp.toString()}` : ''}`;
      };
      filterForm.addEventListener('submit', (e) => { e.preventDefault(); applyFilters(); });
      ['f-sort', 'f-locality', 'f-type', 'f-furnishing'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('change', () => applyFilters());
      });
      filterForm.querySelectorAll('[data-filter-tier]').forEach((btn) => btn.addEventListener('click', () => applyFilters({ tier: btn.dataset.filterTier })));
      filterForm.querySelectorAll('[data-filter-cat]').forEach((btn) => btn.addEventListener('click', () => applyFilters({ category: btn.dataset.filterCat })));
      filterForm.querySelectorAll('[data-filter-avail]').forEach((btn) => btn.addEventListener('click', () => applyFilters({ availability: btn.dataset.filterAvail })));
    }

    // Property booking request form
    const reqForm = document.getElementById('property-request-form');
    if (reqForm) {
      reqForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const propId = Number(reqForm.dataset.propertyId);
        const fd = new FormData(reqForm);
        const btn = reqForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          await API.post(`/api/properties/${propId}/requests`, {
            request_type: fd.get('request_type'),
            move_in_date: fd.get('move_in_date'),
            duration_months: Number(fd.get('duration_months')),
            message: fd.get('message'),
          });
          toast('Booking request sent to the property owner!', 'success');
          await this.refreshSession();
          await this.render();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }

    // Star picker & property detail review form
    const picker = document.getElementById('star-picker');
    if (picker) {
      picker.querySelectorAll('.star-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.star);
          document.getElementById('review-rating-val').value = String(val);
          picker.querySelectorAll('.star-btn').forEach((s) => s.classList.toggle('active', Number(s.dataset.star) <= val));
        });
      });
    }
    const revForm = document.getElementById('review-form');
    if (revForm) {
      revForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(revForm);
        const ownerRating = fd.get('owner_rating');
        try {
          await API.post(`/api/properties/${Number(revForm.dataset.propertyId)}/reviews`, {
            target_type: fd.get('target_type') || 'property',
            rating: Number(fd.get('rating')),
            title: fd.get('title'),
            comment: fd.get('comment'),
            ...(ownerRating ? { owner_rating: Number(ownerRating) } : {}),
            ...(fd.get('owner_review') ? { owner_review: String(fd.get('owner_review')) } : {}),
          });
          toast('Review submitted for admin moderation!', 'success');
          await this.render();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    // Dashboard review submission
    const dashRevForm = document.getElementById('dash-review-form');
    if (dashRevForm) {
      dashRevForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(dashRevForm);
        const ownerRating = fd.get('owner_rating');
        try {
          await API.post(`/api/properties/${Number(fd.get('property_id'))}/reviews`, {
            target_type: fd.get('target_type'),
            rating: Number(fd.get('rating')),
            title: fd.get('title'),
            comment: fd.get('comment'),
            ...(ownerRating ? { owner_rating: Number(ownerRating) } : {}),
            ...(fd.get('owner_review') ? { owner_review: String(fd.get('owner_review')) } : {}),
          });
          toast('Review submitted for admin moderation!', 'success');
          await this.render();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    // Identity verification multi-doc upload (Tenant & Owner)
    const docForm = document.getElementById('doc-upload-form');
    if (docForm) {
      docForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(docForm);
        const btn = docForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const res = await API.post('/api/verifications', fd);
          this.user = res.user;
          toast('Verification documents submitted for Admin review!', 'success');
          await this.refreshSession();
          await this.render();
        } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
      });
    }

    // Owner ownership proof upload (separate!)
    const ownForm = document.getElementById('ownership-upload-form');
    if (ownForm) {
      ownForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(ownForm);
        const btn = ownForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          await API.post('/api/verifications', fd);
          toast('Property ownership proof submitted for Admin review!', 'success');
          await this.refreshSession();
          await this.render();
        } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
      });
    }

    // Tenancy proof upload
    const proofForm = document.getElementById('tenancy-proof-form');
    if (proofForm) {
      proofForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(proofForm);
        const sel = document.getElementById('tp-prop');
        const opt = sel && sel.options[sel.selectedIndex];
        if (opt && opt.dataset.bookingId) fd.set('booking_id', opt.dataset.bookingId);
        const btn = proofForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          await API.post('/api/tenant/tenancy-proofs', fd);
          toast('Tenancy proof submitted for Admin review!', 'success');
          await this.refreshSession();
          await this.render();
        } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
      });
    }

    // Inline Owner Add Property form -> Step 2: ₹1,000 Online Listing Fee to Admin
    const inlinePropForm = document.getElementById('inline-new-prop-form');
    if (inlinePropForm) {
      inlinePropForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = document.getElementById('inline-prop-error');
        errBox.classList.add('hidden');
        const fd = new FormData(inlinePropForm);
        const title = String(fd.get('title') || '').trim();
        const rent = Number(fd.get('rent_monthly'));
        if (title.length < 3) {
          errBox.textContent = 'Property title must be at least 3 characters.';
          errBox.classList.remove('hidden');
          return;
        }
        if (Number.isNaN(rent) || rent < 1000) {
          errBox.textContent = 'Monthly rent must be at least ₹1,000.';
          errBox.classList.remove('hidden');
          return;
        }
        this.openListingPaymentModal(fd);
      });
    }

    // Profile update & photo upload
    const profileForm = document.getElementById('profile-update-form');
    if (profileForm) {
      profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(profileForm);
        try {
          const res = await API.patch('/api/auth/profile', {
            name: fd.get('name'),
            occupation: fd.get('occupation'),
            organization: fd.get('organization'),
            current_address: fd.get('current_address'),
          });
          this.user = res.user;
          toast('Profile updated!', 'success');
          this.renderHeader();
          await this.render();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    const photoForm = document.getElementById('profile-photo-form');
    if (photoForm) {
      photoForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(photoForm);
        try {
          const res = await API.post('/api/auth/profile/photo', fd);
          this.user = res.user;
          toast('Profile photo updated!', 'success');
          this.renderHeader();
          await this.render();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    // Email / Mobile change OTP request
    document.querySelectorAll('.contact-change-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const channel = form.dataset.channel;
        const val = new FormData(form).get('value');
        const statusEl = form.querySelector(`[data-cc-status="${channel}"]`);
        const confirmWrap = form.querySelector(`[data-cc-confirm="${channel}"]`);
        statusEl.textContent = 'Sending code…';
        try {
          const res = await API.post('/api/auth/contact-change/send', { channel, value: val });
          statusEl.textContent = res.development_code ? `Local dev OTP: ${res.development_code}` : res.message;
          confirmWrap.classList.remove('hidden');
        } catch (err) {
          statusEl.textContent = err.message;
        }
      });
    });

    // Notification preferences
    const notifPrefsForm = document.getElementById('notif-prefs-form');
    if (notifPrefsForm) {
      notifPrefsForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {};
        ['verification', 'booking', 'review', 'payment', 'system'].forEach((k) => {
          payload[k] = Boolean(notifPrefsForm.elements[k].checked);
        });
        try {
          await API.patch('/api/auth/notifications-prefs', payload);
          toast('Notification preferences saved.', 'success');
          await this.refreshSession();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    // Change password with strength & confirm checks
    const cpForm = document.getElementById('change-password-form');
    if (cpForm) {
      this.bindPasswordStrength(
        document.getElementById('cp-new'),
        'cp',
        document.getElementById('cp-confirm'),
        document.getElementById('cp-match-status')
      );
      cpForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(cpForm);
        const strengthErr = this.checkStrengthClient(fd.get('new_password'));
        if (strengthErr) { toast(strengthErr, 'error'); return; }
        if (fd.get('new_password') !== fd.get('confirm_password')) {
          toast('New password and confirmation do not match.', 'error'); return;
        }
        try {
          await API.post('/api/auth/change-password', {
            current_password: fd.get('current_password'),
            new_password: fd.get('new_password'),
            confirm_password: fd.get('confirm_password'),
          });
          toast('Password updated successfully!', 'success');
          cpForm.reset();
        } catch (err) { toast(err.message, 'error'); }
      });
    }

    // Account deletion
    const delForm = document.getElementById('delete-account-form');
    if (delForm) {
      delForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(delForm);
        if (!confirm('This permanently deletes your account and cannot be undone. Continue?')) return;
        const btn = delForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          await API.request('/api/auth/account', {
            method: 'DELETE',
            body: { confirmation: fd.get('confirmation'), password: fd.get('password') },
          });
          API.setToken('');
          this.user = null;
          toast('Your account has been permanently deleted.', 'success');
          await this.refreshSession();
          location.hash = '#/';
        } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
      });
    }
  },

  // =======================
  // Actions
  // =======================
  async confirmContactChange(channel) {
    const codeInput = document.querySelector(`[data-cc-code="${channel}"]`);
    const statusEl = document.querySelector(`[data-cc-status="${channel}"]`);
    if (!codeInput) return;
    try {
      const res = await API.post('/api/auth/contact-change/confirm', { channel, code: codeInput.value.trim() });
      this.user = res.user;
      toast(res.message, 'success');
      await this.refreshSession();
      await this.render();
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
    }
  },

  async markNotificationRead(id) {
    try { await API.patch(`/api/notifications/${id}/read`); await this.refreshSession(); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  async markAllNotificationsRead() {
    try { await API.post('/api/notifications/read-all'); await this.refreshSession(); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  async upgradePlan(planId, planName, price) {
    if (planId === 'standard') {
      if (!confirm(`Switch back to ${planName} (Free plan)?`)) return;
      try {
        const res = await API.post('/api/subscriptions/upgrade', { plan_name: 'standard' });
        this.user = res.user;
        toast(res.message || `Switched to ${planName}.`, 'success');
        await this.refreshSession();
        await this.render();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    this.openPremiumPaymentModal(planName, price);
  },

  openPremiumPaymentModal(planName, price) {
    let method = 'Online - UPI';
    const renderCheckout = () => {
      openModal(`
        <div class="decision-modal-head">
          <span class="badge badge-crimson">Online Payment Only · To Admin</span>
          <h2>Pay for ${esc(planName)}</h2>
          <p>Complete a demo online payment of <strong>${formatINR(price)}</strong> to Admin. Premium access unlocks only after Admin accepts this payment.</p>
        </div>
        <div class="callout callout-amber" style="margin-bottom:12px;font-size:0.82rem;">
          ${Icons.lock(15)}<span><strong>Sandbox / Fake Payment Mode:</strong> No real money is charged. Cash is not accepted for Premium plans.</span>
        </div>
        <form id="premium-pay-form" style="display:flex;flex-direction:column;gap:12px;">
          <div id="prem-pay-error" class="form-error hidden"></div>
          <div>
            <div class="decision-presets-label">Select Online Method</div>
            <div class="pay-method-grid cols-3" id="prem-method-grid">
              <button type="button" class="pay-method-card ${method === 'Online - UPI' ? 'active' : ''}" data-method="Online - UPI"><strong>UPI</strong><span>GPay / PhonePe / Paytm</span></button>
              <button type="button" class="pay-method-card ${method === 'Online - Card' ? 'active' : ''}" data-method="Online - Card"><strong>Card</strong><span>Debit / Credit Card</span></button>
              <button type="button" class="pay-method-card ${method === 'Online - Net Banking' ? 'active' : ''}" data-method="Online - Net Banking"><strong>Net Banking</strong><span>All major banks</span></button>
            </div>
          </div>
          ${method === 'Online - UPI' ? `
            <div class="field"><label for="prem-detail">Demo UPI ID *</label><input id="prem-detail" name="payment_detail" class="input" value="demo@upi" placeholder="yourname@upi" required /></div>` : method === 'Online - Card' ? `
            <div class="field"><label for="prem-detail">Demo Card Number (test digits only) *</label><input id="prem-detail" name="payment_detail" class="input" inputmode="numeric" value="4242 4242 4242 4242" maxlength="19" placeholder="4242 4242 4242 4242" required /></div>
            <div class="form-grid-2">
              <div class="field"><label>Expiry (MM/YY)</label><input class="input" value="12/30" maxlength="5" /></div>
              <div class="field"><label>CVV (demo)</label><input class="input" value="123" maxlength="4" /></div>
            </div>
            <div class="form-hint">We never store your full card number or CVV — only the last 4 digits are recorded.</div>` : `
            <div class="field"><label for="prem-detail">Select Bank (Demo) *</label>
              <select id="prem-detail" name="payment_detail" class="select">
                <option>State Bank of India (SBI)</option>
                <option>HDFC Bank</option>
                <option>ICICI Bank</option>
                <option>Axis Bank</option>
                <option>Kotak Mahindra Bank</option>
              </select>
            </div>`}
          <div class="decision-actions">
            <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
            <button type="submit" id="prem-pay-btn" class="btn btn-primary">Pay ${formatINR(price)} Online to Admin</button>
          </div>
        </form>
      `);
      document.getElementById('prem-method-grid').querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => { method = btn.dataset.method; renderCheckout(); });
      });
      document.getElementById('premium-pay-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const errBox = document.getElementById('prem-pay-error');
        const btn = document.getElementById('prem-pay-btn');
        errBox.classList.add('hidden');
        btn.disabled = true;
        btn.textContent = 'Submitting...';
        try {
          const res = await API.post('/api/subscriptions/upgrade', {
            plan_name: 'premium',
            payment_method: method,
            payment_detail: fd.get('payment_detail'),
          });
          closeModal();
          toast(res.message, 'success');
          await this.refreshSession();
          await this.render();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = `Pay ${formatINR(price)} Online to Admin`;
        }
      });
    };
    renderCheckout();
  },

  openPayForBooking(bookingId, isRemake = false) {
    const b = (this.tenantBookings || []).find((row) => row.id === Number(bookingId));
    if (!b) { toast('Booking details not found. Please refresh.', 'error'); return; }
    let method = 'Cash';
    let purpose = 'Rent';
    let amount = Number(b.rent_monthly || 10000);
    const isVerifiedProp = b.verification_tier === 'verified';

    const renderPay = () => {
      const isCash = method === 'Cash';
      openModal(`
        <div class="decision-modal-head">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="badge ${isRemake ? 'badge-unavailable' : 'badge-neutral'}">${isRemake ? 'Remake Payment' : 'Pay Owner'}</span>
            ${isVerifiedProp ? `<span class="badge badge-available">${Icons.shieldCheck(11)} Verified Property</span>` : ''}
          </div>
          <h2>${esc(b.property_title)}</h2>
          <p>Pay <strong>${esc(b.owner_name || 'Property Owner')}</strong> using Cash or Online (demo). Status stays <strong>Pending</strong> until confirmed.</p>
        </div>
        <form id="booking-pay-form" style="display:flex;flex-direction:column;gap:12px;">
          <div id="bk-pay-error" class="form-error hidden"></div>
          <div class="form-grid-2">
            <div class="field">
              <label for="bk-purpose">Payment For</label>
              <select id="bk-purpose" name="purpose" class="select">
                <option value="Rent" ${purpose === 'Rent' ? 'selected' : ''}>Monthly Rent (${formatINR(b.rent_monthly)})</option>
                <option value="Security Deposit" ${purpose === 'Security Deposit' ? 'selected' : ''}>Security Deposit (${formatINR(b.deposit || b.rent_monthly)})</option>
                <option value="Rent + Deposit" ${purpose === 'Rent + Deposit' ? 'selected' : ''}>Rent + Deposit (${formatINR(Number(b.rent_monthly || 0) + Number(b.deposit || 0))})</option>
                <option value="Booking Advance" ${purpose === 'Booking Advance' ? 'selected' : ''}>Booking Advance</option>
              </select>
            </div>
            <div class="field">
              <label for="bk-amount">Amount (₹) *</label>
              <input id="bk-amount" name="amount_inr" type="number" min="100" max="1000000" class="input" value="${esc(amount)}" required />
            </div>
          </div>
          <div>
            <div class="decision-presets-label">Payment Method (Cash or Online)</div>
            <div class="pay-method-grid" id="bk-method-grid">
              <button type="button" class="pay-method-card ${method === 'Cash' ? 'active' : ''}" data-method="Cash"><strong>Cash</strong><span>Pay owner in person</span></button>
              <button type="button" class="pay-method-card ${method === 'Online - UPI' ? 'active' : ''}" data-method="Online - UPI"><strong>Online · UPI</strong><span>Demo UPI checkout</span></button>
              <button type="button" class="pay-method-card ${method === 'Online - Card' ? 'active' : ''}" data-method="Online - Card"><strong>Online · Card</strong><span>Demo debit/credit card</span></button>
              <button type="button" class="pay-method-card ${method === 'Online - Net Banking' ? 'active' : ''}" data-method="Online - Net Banking"><strong>Online · Net Banking</strong><span>Demo bank transfer</span></button>
            </div>
          </div>
          ${isCash ? `
            <div class="callout callout-amber" style="font-size:0.82rem;">
              ${Icons.clock ? Icons.clock(15) : Icons.lock(15)}<span><strong>Cash Payment Pending Notice:</strong> After submitting, your payment stays <strong>Pending</strong> until the Owner${isVerifiedProp ? ' (or Admin for this verified property)' : ''} confirms receiving your cash.</span>
            </div>
            <div class="field"><label for="bk-detail">Cash handover note <span class="form-hint">(optional)</span></label><input id="bk-detail" name="payment_detail" class="input" placeholder="e.g., Handed over at property on Saturday evening" maxlength="60" /></div>` : `
            <div class="callout callout-mint" style="font-size:0.82rem;">
              ${Icons.shieldCheck(15)}<span><strong>Demo Online Payment:</strong> No real money is charged. Payment stays <strong>Pending</strong> until the Owner${isVerifiedProp ? ' (or Admin for this verified property)' : ''} accepts it.</span>
            </div>
            ${method === 'Online - UPI' ? `
              <div class="field"><label for="bk-detail">Demo UPI ID *</label><input id="bk-detail" name="payment_detail" class="input" value="tenant@upi" placeholder="yourname@upi" required /></div>` : method === 'Online - Card' ? `
              <div class="field"><label for="bk-detail">Demo Card Number (test digits only) *</label><input id="bk-detail" name="payment_detail" class="input" inputmode="numeric" value="4242 4242 4242 4242" maxlength="19" required /></div>
              <div class="form-hint">Only the last 4 digits are saved.</div>` : `
              <div class="field"><label for="bk-detail">Select Bank (Demo) *</label>
                <select id="bk-detail" name="payment_detail" class="select">
                  <option>State Bank of India (SBI)</option>
                  <option>HDFC Bank</option>
                  <option>ICICI Bank</option>
                  <option>Axis Bank</option>
                  <option>Kotak Mahindra Bank</option>
                </select>
              </div>`}`}
          <div class="decision-actions">
            <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
            <button type="submit" id="bk-pay-btn" class="btn btn-primary">${isRemake ? 'Remake Payment' : isCash ? 'Submit Cash Payment' : 'Pay Online (Demo)'}</button>
          </div>
        </form>
      `);
      document.getElementById('bk-purpose').addEventListener('change', (e) => {
        purpose = e.target.value;
        if (purpose === 'Rent') amount = Number(b.rent_monthly || 10000);
        else if (purpose === 'Security Deposit') amount = Number(b.deposit || b.rent_monthly || 10000);
        else if (purpose === 'Rent + Deposit') amount = Number(b.rent_monthly || 0) + Number(b.deposit || 0);
        document.getElementById('bk-amount').value = amount;
      });
      document.getElementById('bk-amount').addEventListener('input', (e) => { amount = e.target.value; });
      document.getElementById('bk-method-grid').querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => { method = btn.dataset.method; renderPay(); });
      });
      document.getElementById('booking-pay-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const errBox = document.getElementById('bk-pay-error');
        const btn = document.getElementById('bk-pay-btn');
        errBox.classList.add('hidden');
        btn.disabled = true;
        btn.textContent = 'Submitting...';
        try {
          const res = await API.post(`/api/tenant/bookings/${b.id}/pay`, {
            purpose: fd.get('purpose'),
            amount_inr: Number(fd.get('amount_inr')),
            payment_method: method,
            payment_detail: fd.get('payment_detail') || '',
          });
          closeModal();
          toast(res.message, 'success');
          await this.refreshSession();
          await this.render();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = isRemake ? 'Remake Payment' : isCash ? 'Submit Cash Payment' : 'Pay Online (Demo)';
        }
      });
    };
    renderPay();
  },

  decideOwnerPayment(paymentId, decision) {
    const isAccept = decision === 'accept';
    this.openDecisionModal({
      title: isAccept ? 'Accept Tenant Payment' : 'Reject Tenant Payment',
      subtitle: isAccept
        ? 'Confirm you received this Cash or Online payment. The tenant will see "Payment Done" and receive a notification.'
        : 'Tell the tenant why this payment was rejected. They will be notified and can remake the payment.',
      badgeText: isAccept ? 'Accept Payment' : 'Reject Payment',
      badgeClass: isAccept ? 'badge-available' : 'badge-unavailable',
      label: isAccept ? 'Confirmation note' : 'Rejection reason',
      placeholder: isAccept ? 'Payment received and confirmed.' : 'Explain why payment could not be confirmed...',
      defaultValue: isAccept ? 'Payment received and confirmed.' : '',
      required: !isAccept,
      requiredError: 'Please provide a reason for rejecting this payment.',
      submitLabel: isAccept ? 'Accept Payment' : 'Reject Payment',
      submitClass: isAccept ? 'btn-mint' : 'btn-danger',
      presets: isAccept
        ? ['Payment received and confirmed.', 'Cash received in full.']
        : ['Cash not received yet.', 'Transaction reference did not match.', 'Incorrect payment amount sent.'],
      onSubmit: async (note) => {
        await API.patch(`/api/owner/payments/${paymentId}/decision`, { decision, note });
        toast(isAccept ? 'Payment accepted — marked Paid!' : 'Payment rejected — tenant can remake it.', 'success');
        await this.refreshSession();
        await this.render();
      },
    });
  },

  openListingPaymentModal(formData, remakePropId = null, remakeTitle = '') {
    const LISTING_FEE = 1000;
    let method = 'Online - UPI';
    const propTitle = remakeTitle || String(formData?.get('title') || 'New Property');
    const renderCheckout = () => {
      openModal(`
        <div class="decision-modal-head">
          <span class="badge badge-crimson">Step 2 of 2 · ₹1,000 Listing Fee to Admin</span>
          <h2>${remakePropId ? 'Remake Listing Fee Payment' : 'Pay Property Listing Fee'}</h2>
          <p>Listing <strong>${esc(propTitle)}</strong> costs <strong>₹${LISTING_FEE.toLocaleString('en-IN')}</strong> per property (online only). After payment, Admin inspects your listing and decides whether to publish it as <strong>Verified (Physical)</strong> or <strong>Standard</strong>.</p>
        </div>
        <div class="callout callout-amber" style="margin-bottom:12px;font-size:0.82rem;">
          ${Icons.lock(15)}<span><strong>Sandbox / Demo Online Payment:</strong> No real money is charged. Your listing goes live only after Admin accepts it.</span>
        </div>
        <form id="listing-pay-form" style="display:flex;flex-direction:column;gap:12px;">
          <div id="lst-pay-error" class="form-error hidden"></div>
          <div>
            <div class="decision-presets-label">Select Online Method (To Admin)</div>
            <div class="pay-method-grid cols-3" id="lst-method-grid">
              <button type="button" class="pay-method-card ${method === 'Online - UPI' ? 'active' : ''}" data-method="Online - UPI"><strong>UPI</strong><span>GPay / PhonePe / Paytm</span></button>
              <button type="button" class="pay-method-card ${method === 'Online - Card' ? 'active' : ''}" data-method="Online - Card"><strong>Card</strong><span>Debit / Credit Card</span></button>
              <button type="button" class="pay-method-card ${method === 'Online - Net Banking' ? 'active' : ''}" data-method="Online - Net Banking"><strong>Net Banking</strong><span>All major banks</span></button>
            </div>
          </div>
          ${method === 'Online - UPI' ? `
            <div class="field"><label for="lst-detail">Demo UPI ID *</label><input id="lst-detail" name="payment_detail" class="input" value="owner@upi" placeholder="yourname@upi" required /></div>` : method === 'Online - Card' ? `
            <div class="field"><label for="lst-detail">Demo Card Number (test digits only) *</label><input id="lst-detail" name="payment_detail" class="input" inputmode="numeric" value="4242 4242 4242 4242" maxlength="19" required /></div>
            <div class="form-grid-2">
              <div class="field"><label>Expiry (MM/YY)</label><input class="input" value="12/30" maxlength="5" /></div>
              <div class="field"><label>CVV (demo)</label><input class="input" value="123" maxlength="4" /></div>
            </div>
            <div class="form-hint">We never store your full card number or CVV — only the last 4 digits are saved.</div>` : `
            <div class="field"><label for="lst-detail">Select Bank (Demo) *</label>
              <select id="lst-detail" name="payment_detail" class="select">
                <option>State Bank of India (SBI)</option>
                <option>HDFC Bank</option>
                <option>ICICI Bank</option>
                <option>Axis Bank</option>
                <option>Kotak Mahindra Bank</option>
              </select>
            </div>`}
          <div class="decision-actions">
            <button type="button" class="btn btn-outline" onclick="closeModal()">Back</button>
            <button type="submit" id="lst-pay-btn" class="btn btn-primary">Pay ₹${LISTING_FEE.toLocaleString('en-IN')} Online &amp; Submit to Admin</button>
          </div>
        </form>
      `);
      document.getElementById('lst-method-grid').querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => { method = btn.dataset.method; renderCheckout(); });
      });
      document.getElementById('listing-pay-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const payFd = new FormData(e.target);
        const detail = String(payFd.get('payment_detail') || '').trim();
        const errBox = document.getElementById('lst-pay-error');
        const btn = document.getElementById('lst-pay-btn');
        errBox.classList.add('hidden');
        btn.disabled = true;
        btn.textContent = 'Submitting...';
        try {
          let res;
          if (remakePropId) {
            res = await API.post(`/api/owner/properties/${remakePropId}/pay-listing`, {
              payment_method: method,
              payment_detail: detail,
            });
          } else {
            formData.set('payment_method', method);
            formData.set('payment_detail', detail);
            res = await API.post('/api/owner/properties', formData);
          }
          closeModal();
          toast(res.message || 'Listing submitted with ₹1,000 fee for Admin review!', 'success');
          await this.refreshSession();
          if (location.hash === '#/owner/properties') await this.render();
          else location.hash = '#/owner/properties';
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = `Pay ₹${LISTING_FEE.toLocaleString('en-IN')} Online & Submit to Admin`;
        }
      });
    };
    renderCheckout();
  },

  openRemakeListingPaymentModal(propId) {
    const p = (this.ownerProperties || []).find((row) => row.id === Number(propId));
    this.openListingPaymentModal(null, Number(propId), p ? p.title : `Property #${propId}`);
  },

  decideAdminPayment(paymentId, decision, listingTier = '') {
    const isAccept = decision === 'accept';
    const isListing = Boolean(listingTier);
    const tierLabel = listingTier === 'verified' ? 'Verified (Physically Inspected)' : 'Standard';
    this.openDecisionModal({
      title: isAccept
        ? (isListing ? `Accept & Publish as ${tierLabel}` : 'Accept Payment')
        : 'Reject Payment',
      subtitle: isAccept
        ? (isListing
          ? (listingTier === 'verified'
            ? 'Accepts the ₹1,000 listing fee and publishes this property LIVE as Physically Verified (Direct Booking enabled).'
            : 'Accepts the ₹1,000 listing fee and publishes this property LIVE as a Standard listing.')
          : 'For Premium plans, accepting unlocks Premium access. For booking payments, it marks Payment Done for Tenant & Owner.')
        : 'Rejecting notifies the payer with your reason so they can remake the payment.',
      badgeText: isAccept ? (isListing ? tierLabel : 'Accept Payment') : 'Reject Payment',
      badgeClass: isAccept ? (listingTier === 'sample' ? 'badge-sample' : 'badge-available') : 'badge-unavailable',
      label: isAccept ? 'Admin inspection / confirmation note' : 'Rejection reason',
      placeholder: isAccept
        ? (isListing
          ? (listingTier === 'verified' ? 'Physically inspected by Admin — direct verified booking enabled.' : 'Approved as Standard listing.')
          : 'Payment verified and accepted by Admin.')
        : 'Explain why this payment / listing is rejected...',
      defaultValue: isAccept
        ? (isListing
          ? (listingTier === 'verified' ? 'Physically verified by RentTrust Admin — direct verified booking enabled.' : 'Approved as Standard listing (not physically inspected yet).')
          : 'Payment verified and accepted by Admin.')
        : '',
      required: !isAccept,
      requiredError: 'Please provide a reason for rejecting this payment.',
      submitLabel: isAccept ? (isListing ? `Accept as ${listingTier === 'verified' ? 'Verified' : 'Standard'}` : 'Accept Payment') : 'Reject Payment',
      submitClass: isAccept ? (listingTier === 'sample' ? 'btn-primary' : 'btn-mint') : 'btn-danger',
      presets: isAccept
        ? (isListing
          ? (listingTier === 'verified'
            ? ['Physically verified by RentTrust Admin — direct verified booking enabled.', 'Site visit passed: photos, address & ownership verified.']
            : ['Approved as Standard listing (not physically inspected yet).', 'Basic details checked; physical visit pending.'])
          : ['Payment verified and accepted by Admin.', 'Online sandbox payment approved.'])
        : ['Invalid transaction details.', 'Incomplete property photos or address.', 'Incorrect payment amount.'],
      onSubmit: async (note) => {
        const body = { decision, note };
        if (isListing) body.listing_tier = listingTier;
        await API.patch(`/api/admin/payments/${paymentId}/decision`, body);
        toast(isAccept ? (isListing ? `Property live as ${tierLabel}!` : 'Payment accepted!') : 'Payment rejected — user notified to remake payment.', 'success');
        await this.refreshSession();
        await this.render();
      },
    });
  },

  openReceiptModalById(paymentId) {
    const p = this.paymentLookup && this.paymentLookup[paymentId];
    if (!p) { toast('Receipt not found.', 'error'); return; }
    this.openReceiptModal(p);
  },

  openReceiptModal(p) {
    const st = p.display_status || p.payment_status;
    openModal(`
      <div style="text-align:center;margin-bottom:14px;">
        <span class="brand-mark" style="margin:0 auto 8px;">${Icons.shieldCheck(18)}</span>
        <h2 style="margin:0;font-family:var(--font-display);">RentTrust Receipt</h2>
        <div class="form-hint">${esc(p.receipt_number)}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;font-size:0.9rem;border-top:1px solid var(--line-200);border-bottom:1px solid var(--line-200);padding:14px 0;margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;gap:12px;"><span>Description</span><strong style="text-align:right;">${esc(p.description_clean || p.description)}</strong></div>
        ${p.decision_note ? `<div style="display:flex;justify-content:space-between;gap:12px;"><span>Confirmation Note</span><span style="text-align:right;">${esc(p.decision_note)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;"><span>Transaction Ref</span><code>${esc(p.transaction_ref)}</code></div>
        <div style="display:flex;justify-content:space-between;"><span>Payment Method</span><span>${esc(p.payment_method)}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Status</span><span class="badge ${badgeClassForStatus(st)}">${st === 'paid' ? 'Payment Done' : formatStatusLabel(st)}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Date</span><span>${formatDate(p.created_at)}</span></div>
        <div style="display:flex;justify-content:space-between;font-size:1.1rem;padding-top:6px;"><strong>Total Amount</strong><strong>${formatINR(p.amount_inr)}</strong></div>
      </div>
      <button type="button" class="btn btn-primary btn-full" onclick="window.print()">Print Receipt</button>
    `);
  },

  async toggleSave(propId, btn) {
    if (!this.user) { this.openAuthModal('login', 'tenant'); return; }
    if (this.user.role !== 'tenant') { toast('Favourites are available for Tenant accounts.', 'error'); return; }
    try {
      const res = await API.post(`/api/properties/${propId}/save`);
      toast(res.saved ? 'Saved to Favourites.' : 'Removed from Favourites.', 'success');
      if (btn.classList.contains('card-save-btn')) {
        btn.classList.toggle('saved', res.saved);
        btn.innerHTML = Icons.heart(res.saved, 15);
      } else { await this.render(); }
    } catch (err) { toast(err.message, 'error'); }
  },

  openListPropertyCTA() {
    if (!this.user) this.openAuthModal('login', 'owner');
    else if (this.user.role === 'owner') location.hash = '#/owner/add-property';
    else toast('Please log in with a Property Owner account to list properties.', 'error');
  },

  openVerifyCTA() {
    if (!this.user) this.openAuthModal('register', 'tenant');
    else if (this.user.role === 'tenant') location.hash = '#/dashboard/verification';
    else if (this.user.role === 'owner') location.hash = '#/owner/verification';
  },

  async cancelRequest(reqId) {
    try { await API.patch(`/api/requests/${reqId}/cancel`); toast('Booking cancelled.', 'success'); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  openDecisionModal({
    title,
    subtitle = '',
    badgeText = '',
    badgeClass = 'badge-neutral',
    label = 'Message / Remarks',
    placeholder = 'Type your message here...',
    defaultValue = '',
    required = false,
    requiredError = 'Please enter a message before submitting.',
    submitLabel = 'Submit',
    submitClass = 'btn-primary',
    presets = [],
    onSubmit,
  }) {
    openModal(`
      <div class="decision-modal-head">
        ${badgeText ? `<span class="badge ${esc(badgeClass)}">${esc(badgeText)}</span>` : ''}
        <h2>${esc(title)}</h2>
        ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
      </div>
      <form id="decision-modal-form" style="display:flex;flex-direction:column;gap:10px;">
        <div id="decision-error" class="form-error hidden"></div>
        ${presets.length ? `
          <div>
            <div class="decision-presets-label">Quick suggestions</div>
            <div class="decision-presets">
              ${presets.map((p) => `<button type="button" class="preset-chip" data-preset="${esc(p)}">${esc(p)}</button>`).join('')}
            </div>
          </div>` : ''}
        <div class="field">
          <label for="decision-note">${esc(label)}${required ? ' *' : ' <span class="form-hint">(optional)</span>'}</label>
          <textarea id="decision-note" name="note" class="textarea" rows="4" maxlength="600" placeholder="${esc(placeholder)}" ${required ? 'required' : ''}>${esc(defaultValue)}</textarea>
          <div class="decision-shortcut-hint">Tip: Press Ctrl+Enter to submit, or Esc to cancel.</div>
        </div>
        <div class="decision-actions">
          <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
          <button type="submit" id="decision-submit-btn" class="btn ${esc(submitClass)}">${esc(submitLabel)}</button>
        </div>
      </form>
    `);

    const form = document.getElementById('decision-modal-form');
    const textarea = document.getElementById('decision-note');
    const errBox = document.getElementById('decision-error');
    const submitBtn = document.getElementById('decision-submit-btn');
    const chips = form.querySelectorAll('.preset-chip');

    const syncChipState = () => {
      const current = textarea.value.trim();
      chips.forEach((chip) => chip.classList.toggle('selected', chip.dataset.preset === current));
    };

    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        textarea.value = chip.dataset.preset;
        errBox.classList.add('hidden');
        syncChipState();
        textarea.focus();
      });
    });
    textarea.addEventListener('input', () => {
      errBox.classList.add('hidden');
      syncChipState();
    });
    textarea.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        form.requestSubmit();
      }
    });
    syncChipState();
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const note = textarea.value.trim();
      if (required && !note) {
        errBox.textContent = requiredError;
        errBox.classList.remove('hidden');
        textarea.focus();
        return;
      }
      errBox.classList.add('hidden');
      submitBtn.disabled = true;
      const origLabel = submitBtn.textContent;
      submitBtn.textContent = 'Saving...';
      try {
        await onSubmit(note);
        closeModal();
      } catch (err) {
        errBox.textContent = err.message || 'Could not save decision.';
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = origLabel;
      }
    });
  },

  async decideRequest(reqId, status) {
    const isApprove = status === 'approved';
    this.openDecisionModal({
      title: isApprove ? 'Confirm Booking Request' : 'Reject Booking Request',
      subtitle: isApprove
        ? 'Add a confirmation note for the tenant. Confirming a tenancy booking marks this property Unavailable.'
        : 'Let the tenant know why this booking request could not be accepted.',
      badgeText: isApprove ? 'Confirm Booking' : 'Reject Booking',
      badgeClass: isApprove ? 'badge-available' : 'badge-unavailable',
      label: isApprove ? 'Confirmation note for tenant' : 'Reason for rejecting',
      placeholder: isApprove ? 'Confirmed! Welcome to RentTrust.' : 'Unit already booked.',
      defaultValue: isApprove ? 'Confirmed! Welcome to RentTrust.' : '',
      required: !isApprove,
      requiredError: 'Please provide a reason for rejecting this booking.',
      submitLabel: isApprove ? 'Confirm Booking' : 'Reject Booking',
      submitClass: isApprove ? 'btn-mint' : 'btn-danger',
      presets: isApprove
        ? ['Confirmed! Welcome to RentTrust.', 'Booking confirmed. Please bring ID proof during move-in.']
        : ['Unit already booked.', 'Dates do not match availability.', 'Incomplete tenant profile details.'],
      onSubmit: async (note) => {
        await API.patch(`/api/owner/bookings/${reqId}/decision`, { status, owner_note: note });
        toast(`Booking ${status}.`, 'success');
        await this.refreshSession();
        await this.render();
      },
    });
  },

  confirmVisit(bookingId, outcome) {
    const isVisited = outcome === 'visited';
    this.openDecisionModal({
      title: isVisited ? 'Confirm Visit Successful' : 'Mark Tenant Not Visited',
      subtitle: isVisited
        ? 'Confirm the tenant visited on their selected date (before 10:00 AM IST). Verified tenants can then review this property & owner.'
        : 'Mark this visit as Not Visited (no-show). The tenant will NOT be able to post any reviews on this property or owner.',
      badgeText: isVisited ? 'Visited' : 'Not Visited',
      badgeClass: isVisited ? 'badge-available' : 'badge-unavailable',
      label: isVisited ? 'Visit note' : 'Reason / note',
      placeholder: isVisited ? 'Tenant visited the property on time.' : 'Tenant did not arrive by 10:00 AM IST.',
      defaultValue: isVisited ? 'Tenant visited the property on time.' : '',
      required: !isVisited,
      requiredError: 'Please add a short note when marking Not Visited.',
      submitLabel: isVisited ? 'Confirm Visited' : 'Mark Not Visited',
      submitClass: isVisited ? 'btn-mint' : 'btn-danger',
      presets: isVisited
        ? ['Tenant visited the property on time.', 'Completed site visit and showed the flat.']
        : ['Tenant did not arrive by 10:00 AM IST.', 'Visit cancelled / tenant unreachable.'],
      onSubmit: async (note) => {
        await API.patch(`/api/owner/bookings/${bookingId}/visit`, { outcome, note });
        toast(isVisited ? 'Visit confirmed! Verified tenant can now review.' : 'Marked Not Visited — reviews locked.', 'success');
        await this.refreshSession();
        await this.render();
      },
    });
  },

  async toggleAvailability(propId, nextAvail) {
    try { await API.patch(`/api/owner/properties/${propId}`, { availability: nextAvail }); toast(`Marked ${nextAvail}.`, 'success'); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  async requestPropVerify(propId) {
    try { await API.patch(`/api/owner/properties/${propId}`, { request_verification: true }); toast('Submitted for property verification!', 'success'); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  async deleteProperty(propId) {
    if (!confirm('Delete this property listing permanently?')) return;
    try { await API.delete(`/api/owner/properties/${propId}`); toast('Property deleted.', 'success'); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  setAdminTab(tab) { this.adminTab = tab; this.render(); },
  setAdminFilter(tab, status) { if (tab === 'docs') this.adminDocFilter = status; if (tab === 'props') this.adminPropFilter = status; if (tab === 'payments') this.adminPayFilter = status; this.render(); },

  togglePasswordVisibility(inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    btn.innerHTML = isHidden ? Icons.eyeOff(15) : Icons.eye(15);
    btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
  },

  async reviewDoc(verifId, status) {
    const configs = {
      action_required: {
        title: 'Request Additional Documents',
        subtitle: 'Tell the applicant exactly which document to re-upload. This message will appear on their dashboard and as a notification.',
        badgeText: 'Action Required',
        badgeClass: 'badge-action_required',
        label: 'Documents required / instructions for user',
        placeholder: 'Describe which document is missing, blurry, or needs to be re-uploaded...',
        defaultValue: '',
        required: true,
        requiredError: 'Please specify which additional documents are required.',
        submitLabel: 'Send Document Request',
        submitClass: 'btn-primary',
        presets: [
          'Please upload a clearer address proof.',
          'Government ID image is blurry — please re-upload.',
          'Please upload a clear selfie holding your ID.',
          'Name on ID does not match profile name.',
          'Please upload valid property ownership proof.',
        ],
      },
      rejected: {
        title: 'Reject Verification Request',
        subtitle: 'Explain why this verification was rejected. The applicant will see this reason and can resubmit corrected documents.',
        badgeText: 'Reject Verification',
        badgeClass: 'badge-unavailable',
        label: 'Rejection reason',
        placeholder: 'Explain clearly why this submission is being rejected...',
        defaultValue: '',
        required: true,
        requiredError: 'A rejection reason is required.',
        submitLabel: 'Reject Verification',
        submitClass: 'btn-danger',
        presets: [
          'Document image is blurry or unreadable.',
          'Submitted details do not match profile.',
          'Invalid or expired document provided.',
          'Incomplete document — upload all pages.',
        ],
      },
      verified: {
        title: 'Approve Verification',
        subtitle: 'Confirm that you reviewed all submitted documents. The user will receive a Verified badge immediately.',
        badgeText: 'Approve & Verify',
        badgeClass: 'badge-available',
        label: 'Approval remarks',
        placeholder: 'Identity and documents verified cleanly.',
        defaultValue: 'Identity and documents verified cleanly.',
        required: false,
        submitLabel: 'Approve Verification',
        submitClass: 'btn-mint',
        presets: [
          'Identity and documents verified cleanly.',
          'Identity and current address verified clearly.',
          'Ownership proof verified successfully.',
        ],
      },
    };
    const cfg = configs[status];
    if (!cfg) return;
    this.openDecisionModal({
      ...cfg,
      onSubmit: async (note) => {
        await API.patch(`/api/admin/verifications/${verifId}/review`, {
          status,
          admin_remarks: note,
          rejection_reason: status === 'rejected' ? note : '',
        });
        toast(`Verification marked ${formatStatusLabel(status)}.`, 'success');
        await this.render();
      },
    });
  },

  async reviewTenancyProof(proofId, status) {
    const configs = {
      action_required: {
        title: 'Request Updated Tenancy Proof',
        subtitle: 'Ask the tenant to upload the missing or clearer proof pages. This note appears in their Tenancy Proof section and notifications.',
        badgeText: 'Action Required',
        badgeClass: 'badge-action_required',
        label: 'What needs to be uploaded',
        placeholder: 'e.g., Please upload all signed pages of the rental agreement.',
        defaultValue: '',
        required: true,
        requiredError: 'Please specify what needs to be resubmitted.',
        submitLabel: 'Send Document Request',
        submitClass: 'btn-primary',
        presets: [
          'Please upload all signed pages of the rental agreement.',
          'Uploaded file is blurry — please upload a clearer copy.',
          'Property address is missing on the proof.',
        ],
      },
      rejected: {
        title: 'Reject Tenancy Proof',
        subtitle: 'Provide a clear reason so the tenant can submit a valid tenancy proof.',
        badgeText: 'Reject Proof',
        badgeClass: 'badge-unavailable',
        label: 'Rejection reason',
        placeholder: 'Agreement details are incomplete.',
        defaultValue: '',
        required: true,
        requiredError: 'Rejection reason is required.',
        submitLabel: 'Reject Proof',
        submitClass: 'btn-danger',
        presets: [
          'Agreement details are incomplete.',
          'Document does not match the booked property.',
          'Invalid or unsigned tenancy document.',
        ],
      },
      verified: {
        title: 'Verify Tenancy Proof',
        subtitle: 'Verifying this proof unlocks review access for the tenant on this property.',
        badgeText: 'Verify Proof',
        badgeClass: 'badge-available',
        label: 'Approval remarks',
        placeholder: 'Tenancy proof verified.',
        defaultValue: 'Tenancy proof verified.',
        required: false,
        submitLabel: 'Verify Proof',
        submitClass: 'btn-mint',
        presets: ['Tenancy proof verified.', 'Signed rental agreement verified.'],
      },
    };
    const cfg = configs[status];
    if (!cfg) return;
    this.openDecisionModal({
      ...cfg,
      onSubmit: async (note) => {
        await API.patch(`/api/admin/tenancy-proofs/${proofId}/review`, {
          status,
          admin_remarks: note,
          rejection_reason: status === 'rejected' ? note : '',
        });
        toast(`Tenancy proof ${formatStatusLabel(status)}.`, 'success');
        await this.render();
      },
    });
  },

  async moderateReview(reviewId, status) {
    const isPublish = status === 'published';
    this.openDecisionModal({
      title: isPublish ? 'Publish Review' : 'Reject Review',
      subtitle: isPublish
        ? 'Approved reviews become publicly visible on the property page.'
        : 'Rejected reviews stay hidden from the public property listing.',
      badgeText: isPublish ? 'Publish' : 'Reject',
      badgeClass: isPublish ? 'badge-available' : 'badge-unavailable',
      label: 'Moderation note',
      placeholder: isPublish ? 'Approved for publication.' : 'Violates review guidelines.',
      defaultValue: isPublish ? 'Approved for publication.' : '',
      required: false,
      submitLabel: isPublish ? 'Publish Review' : 'Reject Review',
      submitClass: isPublish ? 'btn-mint' : 'btn-danger',
      presets: isPublish
        ? ['Approved for publication.', 'Authentic verified-stay review.']
        : ['Violates review guidelines.', 'Contains inappropriate or unverified claims.'],
      onSubmit: async (note) => {
        await API.patch(`/api/admin/reviews/${reviewId}/moderate`, { moderation_status: status, admin_note: note });
        toast(`Review ${status}.`, 'success');
        await this.render();
      },
    });
  },

  async verifyProperty(propId, tier) {
    const cfgMap = {
      verified: {
        title: 'Accept as Verified (Physical Inspection)',
        subtitle: 'Confirms physical verification & settles any pending ₹1,000 listing fee. Publishes LIVE with Direct Booking enabled.',
        badgeText: 'Verified (Physical)',
        badgeClass: 'badge-available',
        defaultValue: 'Physically verified by RentTrust Admin — direct verified booking enabled.',
        submitLabel: 'Accept as Verified',
        submitClass: 'btn-mint',
        presets: [
          'Physically verified by RentTrust Admin — direct verified booking enabled.',
          'Site visit passed: photos, address, and ownership verified.',
        ],
      },
      sample: {
        title: 'Accept as Standard Listing',
        subtitle: 'Settles any pending ₹1,000 listing fee and publishes LIVE as a Standard listing (not physically inspected yet).',
        badgeText: 'Standard Listing',
        badgeClass: 'badge-sample',
        defaultValue: 'Approved as Standard listing (not physically inspected yet).',
        submitLabel: 'Accept as Standard',
        submitClass: 'btn-primary',
        presets: [
          'Approved as Standard listing (not physically inspected yet).',
          'Basic details approved; physical visit pending.',
        ],
      },
      rejected: {
        title: 'Reject Property Listing',
        subtitle: 'Rejects the listing (and pending ₹1,000 fee). Owner sees the reason and can remake the listing payment.',
        badgeText: 'Reject Listing',
        badgeClass: 'badge-unavailable',
        defaultValue: '',
        submitLabel: 'Reject Property',
        submitClass: 'btn-danger',
        required: true,
        requiredError: 'Please add a reason for rejecting this property.',
        presets: ['Property ownership proof is missing.', 'Listing details or photos are incomplete.', 'Duplicate or inaccurate listing details.'],
      },
    };
    const cfg = cfgMap[tier];
    if (!cfg) return;
    this.openDecisionModal({
      ...cfg,
      label: 'Admin inspection / decision note',
      placeholder: 'Add a note for the property owner and tenants...',
      onSubmit: async (verification_note) => {
        const res = await API.patch(`/api/admin/properties/${propId}/verify`, { verification_tier: tier, verification_note });
        toast(`Property updated: ${res.label || formatStatusLabel(tier)}.`, 'success');
        await this.render();
      },
    });
  },

  async toggleUserActive(userId, nextState) {
    try { await API.patch(`/api/admin/users/${userId}/status`, { is_active: nextState }); toast(`User ${nextState ? 'activated' : 'deactivated'}.`, 'success'); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  async deleteReview(reviewId) {
    if (!confirm('Remove this review?')) return;
    try { await API.delete(`/api/reviews/${reviewId}`); toast('Review removed.', 'success'); await this.render(); } catch (err) { toast(err.message, 'error'); }
  },

  // =======================
  // Auth Modals (Strict Role Separation + Email/Mobile Login + Strong Password)
  // =======================
  openAuthModal(mode = 'login', defaultRole = 'tenant', prefillId = '') {
    let role = defaultRole === 'owner' ? 'owner' : 'tenant';
    const renderModal = () => {
      const isLogin = mode === 'login';
      const roleLabel = role === 'owner' ? 'Owner' : 'Tenant';
      openModal(`
        <div style="margin-bottom:12px;">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            <span class="brand-mark" style="width:26px;height:26px;">${Icons.shieldCheck(14)}</span>
            <strong>RentTrust</strong>
          </div>
          <h2 style="margin:0 0 2px;font-family:var(--font-display);font-size:1.35rem;">
            ${isLogin ? `${roleLabel} Login` : `Create ${roleLabel} Account`}
          </h2>
          <p class="form-hint" style="margin:0;">
            ${isLogin ? `Sign in strictly with your ${roleLabel} account (email or Indian mobile).` : 'Join as a Tenant or Property Owner. Admin sign-up is disabled.'}
          </p>
        </div>

        <form id="auth-modal-form" style="display:flex;flex-direction:column;gap:9px;">
          <div id="auth-error" class="form-error hidden"></div>
          <div class="role-toggle" id="role-toggle">
            <button type="button" class="${role === 'tenant' ? 'active' : ''}" data-role="tenant">${isLogin ? 'Tenant Login' : "I'm a Tenant"}</button>
            <button type="button" class="${role === 'owner' ? 'active' : ''}" data-role="owner">${isLogin ? 'Owner Login' : 'Property Owner'}</button>
          </div>

          ${!isLogin ? `
            <div class="form-grid-2">
              <div class="field"><label for="auth-name">Full Name</label><input id="auth-name" name="name" class="input" placeholder="Siddharth Kulkarni" autocomplete="name" required /></div>
              <div class="field"><label for="auth-phone">Indian Mobile</label><input id="auth-phone" name="phone" type="tel" class="input" placeholder="+919876543210" autocomplete="tel" required /></div>
            </div>
            <div class="field"><label for="auth-email">Email Address</label><input id="auth-email" name="email" type="email" class="input" placeholder="you@example.com" value="${esc(prefillId)}" autocomplete="email" required /></div>
          ` : `
            <div class="field"><label for="auth-identifier">Email or Mobile Number</label><input id="auth-identifier" name="identifier" class="input" placeholder="you@example.com or +919876543210" value="${esc(prefillId)}" autocomplete="username" required /></div>
          `}

          <div class="field">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <label for="auth-password">Password</label>
              ${isLogin ? `<button type="button" style="border:none;background:none;color:var(--crimson-600);font-size:0.78rem;font-weight:600;padding:0;" onclick="App.openForgotPasswordModal('${role}', document.getElementById('auth-identifier')?.value || '')">Forgot password?</button>` : ''}
            </div>
            <div class="password-wrap">
              <input id="auth-password" name="password" type="password" class="input" placeholder="${isLogin ? 'Enter your password' : 'Strong password (8+ chars)'}" minlength="${isLogin ? 1 : 8}" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required />
              <button type="button" class="password-toggle" aria-label="Show password" onclick="App.togglePasswordVisibility('auth-password', this)">${Icons.eye(15)}</button>
            </div>
            ${!isLogin ? renderPasswordRulesHtml('auth') : ''}
          </div>

          ${!isLogin ? `
            <div class="field">
              <label for="auth-confirm-password">Confirm Password</label>
              <div class="password-wrap">
                <input id="auth-confirm-password" name="confirm_password" type="password" class="input" placeholder="Re-enter your password" minlength="8" autocomplete="new-password" required />
                <button type="button" class="password-toggle" aria-label="Show password" onclick="App.togglePasswordVisibility('auth-confirm-password', this)">${Icons.eye(15)}</button>
              </div>
              <div id="auth-pw-match" class="pw-match-status" aria-live="polite"></div>
            </div>
          ` : ''}

          <button type="submit" class="btn btn-primary btn-full" style="margin-top:4px;">${isLogin ? `Sign in as ${roleLabel}` : `Create ${roleLabel} account`}</button>
        </form>

        <div style="margin-top:12px;text-align:center;font-size:0.85rem;color:var(--ink-600);">
          ${isLogin
            ? `New to RentTrust? <button type="button" style="border:none;background:none;color:var(--crimson-600);font-weight:700;padding:0;" onclick="App.openAuthModal('register', '${role}')">Create ${roleLabel} account</button>`
            : `Already have an account? <button type="button" style="border:none;background:none;color:var(--crimson-600);font-weight:700;padding:0;" onclick="App.openAuthModal('login', '${role}')">${roleLabel} Login</button>`}
        </div>
        ${this.demoMode ? `<div style="margin-top:6px;text-align:center;font-size:0.78rem;"><button type="button" style="border:none;background:none;color:var(--ink-500);padding:0;" onclick="App.openPrototypeDrawer()">Need demo credentials? View prototype →</button></div>` : ''}
      `);

      document.getElementById('role-toggle').querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          role = btn.dataset.role;
          renderModal();
        });
      });

      if (!isLogin) {
        this.bindPasswordStrength(
          document.getElementById('auth-password'),
          'auth',
          document.getElementById('auth-confirm-password'),
          document.getElementById('auth-pw-match')
        );
      }

      document.getElementById('auth-modal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const errBox = document.getElementById('auth-error');
        errBox.classList.add('hidden');

        if (!isLogin) {
          const strengthErr = this.checkStrengthClient(fd.get('password'));
          if (strengthErr) { errBox.textContent = strengthErr; errBox.classList.remove('hidden'); return; }
          if (fd.get('password') !== fd.get('confirm_password')) {
            errBox.textContent = 'Passwords do not match.'; errBox.classList.remove('hidden'); return;
          }
        }

        try {
          const payload = isLogin
            ? { identifier: fd.get('identifier'), password: fd.get('password'), expected_role: role }
            : { name: fd.get('name'), phone: fd.get('phone'), email: fd.get('email'), password: fd.get('password'), confirm_password: fd.get('confirm_password'), role };
          const res = await API.post(isLogin ? '/api/auth/login' : '/api/auth/register', payload);
          if (res.verification_required) {
            closeModal();
            this.openVerificationModal(res.verification_token, res.user);
            return;
          }
          API.setToken(res.token);
          this.user = res.user;
          closeModal();
          toast(`Welcome back, ${res.user.name}!`, 'success');
          await this.refreshSession();
          // Redirect strictly by verified backend role
          location.hash = res.user.role === 'owner' ? '#/owner/dashboard' : '#/dashboard/bookings';
        } catch (err) {
          if (isLogin && err.data && err.data.verification_required) {
            closeModal();
            this.openVerificationModal(err.data.verification_token, err.data.user);
            return;
          }
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
        }
      });
    };
    renderModal();
  },

  openForgotPasswordModal(role = 'tenant', prefillId = '') {
    const isWhatsApp = window.RENTTRUST_PHONE_CHANNEL === 'whatsapp';
    const phoneLabel = isWhatsApp ? 'WhatsApp' : 'SMS / Phone';
    const roleLabel = capFirst(role);
    let channel = 'email';
    let idValue = prefillId || '';
    let step = 1;
    let statusMessage = '';

    const renderReset = () => {
      openModal(`
        <div style="margin-bottom:12px;">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            <span class="brand-mark" style="width:26px;height:26px;">${Icons.lock(14)}</span>
            <strong>RentTrust · ${roleLabel}</strong>
          </div>
          <h2 style="margin:0 0 2px;font-family:var(--font-display);font-size:1.35rem;">Reset ${roleLabel} Password</h2>
          <p class="form-hint" style="margin:0;">${step === 1 ? `Enter your registered email or mobile number to get a 6-digit code via email or ${phoneLabel}.` : 'Enter the 6-digit code and set a strong new password.'}</p>
        </div>
        ${step === 1 ? `
          <form id="fp-send-form" style="display:flex;flex-direction:column;gap:10px;">
            <div id="fp-error" class="form-error hidden"></div>
            <div class="field"><label for="fp-id">Email or Mobile Number</label><input id="fp-id" name="identifier" class="input" placeholder="you@example.com or +919876543210" value="${esc(idValue)}" required /></div>
            <div class="field"><label>Send code via</label>
              <div class="role-toggle" id="fp-channel-toggle">
                <button type="button" class="${channel === 'email' ? 'active' : ''}" data-channel="email">Email</button>
                <button type="button" class="${channel === 'phone' ? 'active' : ''}" data-channel="phone">${phoneLabel}</button>
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-full">Send reset code</button>
          </form>` : `
          <div class="callout callout-mint" style="margin-bottom:10px;font-size:0.83rem;">${esc(statusMessage)}</div>
          <form id="fp-confirm-form" style="display:flex;flex-direction:column;gap:9px;">
            <div id="fp-error" class="form-error hidden"></div>
            <div class="field"><label for="fp-code">6-Digit Reset Code</label><input id="fp-code" name="code" class="input" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456" required /></div>
            <div class="field"><label for="fp-new-pw">New Password</label>
              <div class="password-wrap"><input id="fp-new-pw" name="new_password" type="password" class="input" minlength="8" autocomplete="new-password" required /><button type="button" class="password-toggle" onclick="App.togglePasswordVisibility('fp-new-pw', this)">${Icons.eye(15)}</button></div>
              ${renderPasswordRulesHtml('fp')}
            </div>
            <div class="field"><label for="fp-confirm-pw">Confirm New Password</label>
              <div class="password-wrap"><input id="fp-confirm-pw" name="confirm_password" type="password" class="input" minlength="8" autocomplete="new-password" required /><button type="button" class="password-toggle" onclick="App.togglePasswordVisibility('fp-confirm-pw', this)">${Icons.eye(15)}</button></div>
              <div id="fp-pw-match" class="pw-match-status"></div>
            </div>
            <button type="submit" class="btn btn-primary btn-full">Reset Password</button>
            <button type="button" class="btn btn-ghost btn-sm" id="fp-back-btn">← Change email / resend code</button>
          </form>`}
        <div style="margin-top:12px;text-align:center;font-size:0.84rem;">
          <button type="button" style="border:none;background:none;color:var(--crimson-600);font-weight:700;padding:0;" onclick="${role === 'admin' ? 'App.openAdminLoginModal()' : `App.openAuthModal('login', '${role}', '${esc(idValue)}')`}">Back to ${roleLabel} Login</button>
        </div>
      `);

      if (step === 1) {
        document.getElementById('fp-channel-toggle').querySelectorAll('button').forEach((btn) => {
          btn.addEventListener('click', () => { channel = btn.dataset.channel; renderReset(); });
        });
        document.getElementById('fp-send-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          idValue = String(new FormData(e.target).get('identifier') || '').trim();
          const errBox = document.getElementById('fp-error');
          errBox.classList.add('hidden');
          try {
            const res = await API.post('/api/auth/forgot-password/send', { identifier: idValue, channel, role });
            statusMessage = res.development_code ? `Local development code: ${res.development_code}` : res.message;
            step = 2;
            renderReset();
          } catch (err) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
        });
      } else {
        this.bindPasswordStrength(document.getElementById('fp-new-pw'), 'fp', document.getElementById('fp-confirm-pw'), document.getElementById('fp-pw-match'));
        document.getElementById('fp-back-btn').addEventListener('click', () => { step = 1; renderReset(); });
        document.getElementById('fp-confirm-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const errBox = document.getElementById('fp-error');
          errBox.classList.add('hidden');
          const strengthErr = this.checkStrengthClient(fd.get('new_password'));
          if (strengthErr) { errBox.textContent = strengthErr; errBox.classList.remove('hidden'); return; }
          if (fd.get('new_password') !== fd.get('confirm_password')) { errBox.textContent = 'Passwords do not match.'; errBox.classList.remove('hidden'); return; }
          try {
            const res = await API.post('/api/auth/forgot-password/confirm', {
              identifier: idValue, channel, role, code: fd.get('code'),
              new_password: fd.get('new_password'), confirm_password: fd.get('confirm_password'),
            });
            closeModal();
            toast(res.message, 'success');
            if (role === 'admin') this.openAdminLoginModal();
            else this.openAuthModal('login', role, idValue);
          } catch (err) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
        });
      }
    };
    renderReset();
  },

  openVerificationModal(token, user) {
    this.verificationToken = token;
    const isWhatsApp = window.RENTTRUST_PHONE_CHANNEL === 'whatsapp';
    const phoneLabel = isWhatsApp ? 'WhatsApp' : 'Phone';
    const channelPanel = (channel, label, destination, verified) => `
      <section class="role-switch-card" style="display:flex;flex-direction:column;gap:10px;">
        <div><strong>${label}</strong><div class="form-hint">${esc(destination)}</div><div id="${channel}-verification-status" class="form-hint" aria-live="polite">${verified ? 'Verified.' : 'Not verified yet.'}</div></div>
        ${verified ? '' : `
          <button type="button" class="btn btn-outline btn-sm" data-send-verification="${channel}">Send ${label === 'WhatsApp' ? 'WhatsApp' : label.toLowerCase()} code</button>
          <form data-confirm-verification="${channel}" style="display:flex;gap:8px;">
            <input class="input" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="6-digit code" required />
            <button type="submit" class="btn btn-primary btn-sm">Verify</button>
          </form>`}
      </section>`;

    openModal(`
      <div style="margin-bottom:14px;"><h2 style="margin:0 0 4px;font-family:var(--font-display);font-size:1.35rem;">Verify your contact details</h2>
      <p class="form-hint" style="margin:0;">Enter the codes sent to your email and ${isWhatsApp ? 'WhatsApp' : 'mobile number'} to activate your account.</p></div>
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${channelPanel('email', 'Email', user.email, user.email_verified)}
        ${channelPanel('phone', phoneLabel, user.phone, user.phone_verified)}
      </div>
    `, { wide: true });

    document.querySelectorAll('[data-send-verification]').forEach((b) => b.addEventListener('click', () => this.sendVerificationCode(b.dataset.sendVerification)));
    document.querySelectorAll('[data-confirm-verification]').forEach((f) => f.addEventListener('submit', (e) => {
      e.preventDefault(); this.confirmVerification(f.dataset.confirmVerification, new FormData(f).get('code'));
    }));
    if (!user.email_verified) this.sendVerificationCode('email');
    if (!user.phone_verified) this.sendVerificationCode('phone');
  },

  async sendVerificationCode(channel) {
    const status = document.getElementById(`${channel}-verification-status`);
    if (!status || !this.verificationToken) return;
    status.textContent = 'Sending code…';
    try {
      const res = await API.post('/api/auth/verify/send', { verification_token: this.verificationToken, channel });
      status.textContent = res.development_code ? `Local development code: ${res.development_code}` : res.message;
    } catch (err) { status.textContent = err.message; }
  },

  async confirmVerification(channel, code) {
    try {
      const res = await API.post('/api/auth/verify/confirm', { verification_token: this.verificationToken, channel, code });
      if (!res.complete) {
        const status = document.getElementById(`${channel}-verification-status`);
        if (status) status.textContent = 'Verified.';
        toast(res.message, 'default');
        return;
      }
      API.setToken(res.token);
      this.user = res.user;
      this.verificationToken = '';
      closeModal();
      toast(`Verified! Welcome, ${res.user.name}.`, 'success');
      await this.refreshSession();
      location.hash = res.user.role === 'owner' ? '#/owner/dashboard' : '#/dashboard/bookings';
    } catch (err) {
      const status = document.getElementById(`${channel}-verification-status`);
      if (status) status.textContent = err.message;
    }
  },

  openAdminLoginModal() {
    if (this.user && this.user.role === 'admin') { location.hash = '#/admin'; return; }
    openModal(`
      <div style="margin-bottom:14px;">
        <div class="badge badge-crimson" style="margin-bottom:10px;">${Icons.lock(12)} Restricted Admin Portal</div>
        <h2 style="margin:0 0 4px;font-family:var(--font-display);font-size:1.35rem;">RentTrust Admin Login</h2>
        <p class="form-hint" style="margin:0;">Separate access for authorised administrators. No public sign-up.</p>
      </div>
      <form id="admin-login-form" style="display:flex;flex-direction:column;gap:11px;">
        <div id="admin-auth-error" class="form-error hidden"></div>
        <div class="field"><label for="adm-id">Admin Email or Mobile</label><input id="adm-id" name="identifier" class="input" placeholder="admin@renttrust.in" required /></div>
        <div class="field">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label for="adm-pass">Password</label>
            <button type="button" style="border:none;background:none;color:var(--crimson-600);font-size:0.78rem;font-weight:600;padding:0;" onclick="App.openForgotPasswordModal('admin', document.getElementById('adm-id')?.value || '')">Forgot password?</button>
          </div>
          <div class="password-wrap"><input id="adm-pass" name="password" type="password" class="input" placeholder="••••••••" required /><button type="button" class="password-toggle" onclick="App.togglePasswordVisibility('adm-pass', this)">${Icons.eye(15)}</button></div>
        </div>
        <button type="submit" class="btn btn-primary btn-full">${Icons.lock(15)} Sign in to Admin Panel</button>
      </form>
    `);
    document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const errBox = document.getElementById('admin-auth-error');
      errBox.classList.add('hidden');
      try {
        const res = await API.post('/api/auth/admin-login', { identifier: fd.get('identifier'), password: fd.get('password') });
        API.setToken(res.token);
        this.user = res.user;
        closeModal();
        toast('Signed in to RentTrust Administration.', 'success');
        await this.refreshSession();
        location.hash = '#/admin';
      } catch (err) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
    });
  },

  openNewPropertyModal() { location.hash = '#/owner/add-property'; },

  openEditPropertyModal(propId) {
    const p = (this.ownerProperties || []).find((item) => item.id === propId);
    if (!p) { toast('Property not found. Refresh page.', 'error'); return; }
    openModal(`
      <h2 style="margin:0 0 6px;font-family:var(--font-display);font-size:1.35rem;">Edit Property</h2>
      <form id="edit-prop-form" style="display:flex;flex-direction:column;gap:11px;">
        <div id="edit-prop-error" class="form-error hidden"></div>
        <div class="field"><label>Title</label><input name="title" class="input" value="${esc(p.title)}" minlength="3" required /></div>
        <div class="form-grid-3">
          <div class="field"><label>Locality</label><select name="locality" class="select">${['Kothrud', 'Karve Nagar', 'Warje'].map((l) => `<option ${p.locality === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="field"><label>Category</label><select name="category" class="select">${['Homes', 'Rentals', 'Rooms'].map((c) => `<option ${p.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
          <div class="field"><label>Type</label><select name="property_type" class="select">${['1RK', 'Room', 'Shared Room', 'PG', 'Studio', '1BHK', '2BHK', '3BHK'].map((t) => `<option ${p.property_type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label>Address</label><input name="address" class="input" value="${esc(p.address)}" required /></div>
        <div class="form-grid-3">
          <div class="field"><label>Rent (₹)</label><input name="rent_monthly" type="number" min="1000" class="input" value="${esc(p.rent_monthly)}" required /></div>
          <div class="field"><label>Deposit (₹)</label><input name="deposit" type="number" min="0" class="input" value="${esc(p.deposit)}" /></div>
          <div class="field"><label>Furnishing</label><select name="furnishing" class="select">${['Unfurnished', 'Semi-furnished', 'Furnished'].map((f) => `<option ${p.furnishing === f ? 'selected' : ''}>${f}</option>`).join('')}</select></div>
        </div>
        <div class="form-grid-3">
          <div class="field"><label>Area (sq.ft)</label><input name="area_sqft" type="number" min="80" class="input" value="${esc(p.area_sqft || 450)}" /></div>
          <div class="field"><label>Preferred Tenant</label><input name="preferred_tenant" class="input" value="${esc(p.preferred_tenant || 'Any')}" /></div>
          <div class="field"><label>Availability</label><select name="availability" class="select"><option ${p.availability === 'Available' ? 'selected' : ''}>Available</option><option ${p.availability === 'Unavailable' ? 'selected' : ''}>Unavailable</option></select></div>
        </div>
        <div class="field"><label>Amenities (comma separated)</label><input name="amenities" class="input" value="${esc((p.amenities || []).join(', '))}" /></div>
        <div class="field"><label>Description</label><textarea name="description" class="textarea" required>${esc(p.description)}</textarea></div>
        <button type="submit" class="btn btn-primary btn-full">Save Changes</button>
      </form>
    `, { wide: true });

    document.getElementById('edit-prop-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await API.patch(`/api/owner/properties/${propId}`, {
          title: fd.get('title'), locality: fd.get('locality'), category: fd.get('category'),
          property_type: fd.get('property_type'), address: fd.get('address'),
          rent_monthly: Number(fd.get('rent_monthly')), deposit: Number(fd.get('deposit')),
          furnishing: fd.get('furnishing'), area_sqft: Number(fd.get('area_sqft')),
          preferred_tenant: fd.get('preferred_tenant'), availability: fd.get('availability'),
          amenities: fd.get('amenities'), description: fd.get('description'),
        });
        closeModal();
        toast('Property updated!', 'success');
        await this.render();
      } catch (err) {
        document.getElementById('edit-prop-error').textContent = err.message;
        document.getElementById('edit-prop-error').classList.remove('hidden');
      }
    });
  },

  openPrototypeDrawer() {
    if (!this.demoMode) return;
    const root = document.getElementById('drawer-root');
    root.innerHTML = `
      <div class="drawer-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="display:flex;align-items:center;gap:8px;font-weight:800;font-family:var(--font-display);">${Icons.layers(18)} RentTrust Prototype Roles</div>
          <button type="button" class="modal-close" style="position:static;" onclick="App.closePrototypeDrawer()">${Icons.close(16)}</button>
        </div>
        <p class="form-hint" style="margin:0;">Switch roles instantly using the seeded local demo accounts (login also works with their mobile numbers).</p>
        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;"><strong>Verified Tenant</strong><span class="badge badge-verified">Verified</span></div>
          <div class="form-hint"><code>tenant@renttrust.in</code> / <code>+919765411223</code><br/>Password: <code>Tenant@123</code></div>
          <button type="button" class="btn btn-primary btn-sm" onclick="App.quickDemoLogin('tenant@renttrust.in', 'Tenant@123', 'tenant', '#/dashboard/bookings')">Sign in as Verified Tenant</button>
        </div>
        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;"><strong>Pending Tenant</strong><span class="badge badge-pending_review">Pending Review</span></div>
          <div class="form-hint"><code>priya.tenant@renttrust.in</code> / <code>+919765488990</code><br/>Password: <code>Tenant@123</code></div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.quickDemoLogin('priya.tenant@renttrust.in', 'Tenant@123', 'tenant', '#/dashboard/verification')">Sign in as Pending Tenant</button>
        </div>
        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;"><strong>Property Owner</strong><span class="badge badge-available">Owner</span></div>
          <div class="form-hint"><code>owner@renttrust.in</code> / <code>+919822144120</code><br/>Password: <code>Owner@123</code></div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.quickDemoLogin('owner@renttrust.in', 'Owner@123', 'owner', '#/owner/dashboard')">Sign in as Property Owner</button>
        </div>
        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;"><strong>Administrator</strong><span class="badge badge-crimson">${Icons.lock(11)} Restricted</span></div>
          <div class="form-hint"><code>admin@renttrust.in</code> / <code>Admin@123</code></div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.quickDemoLogin('admin@renttrust.in', 'Admin@123', 'admin', '#/admin')">Sign in to Admin Portal</button>
        </div>
        <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px;">
          ${this.user ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.logout();App.closePrototypeDrawer()">Log out (browse as Guest)</button>` : ''}
        </div>
      </div>`;
    root.classList.remove('hidden');
    root.onclick = (e) => { if (e.target === root) this.closePrototypeDrawer(); };
  },

  closePrototypeDrawer() {
    const root = document.getElementById('drawer-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  },

  async quickDemoLogin(email, password, role, targetHash) {
    if (!this.demoMode) return;
    try {
      const res = role === 'admin'
        ? await API.post('/api/auth/admin-login', { identifier: email, password })
        : await API.post('/api/auth/login', { identifier: email, password, expected_role: role });
      API.setToken(res.token);
      this.user = res.user;
      this.closePrototypeDrawer();
      toast(`Signed in as ${res.user.name} (${res.user.role}).`, 'success');
      await this.refreshSession();
      location.hash = targetHash;
    } catch (err) { toast(err.message, 'error'); }
  },

  async logout() {
    try { await API.post('/api/auth/logout'); } catch {}
    API.setToken('');
    this.user = null;
    this.unreadNotifications = 0;
    toast('Logged out.', 'default');
    await this.refreshSession();
    location.hash = '#/';
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());
