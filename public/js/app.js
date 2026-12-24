/* RentTrust Platform SPA Controller */
const App = {
  user: null,
  adminTab: 'docs',
  mobileOpen: false,
  demoMode: window.RENTTRUST_DEMO_MODE !== false,
  verificationToken: '',

  async init() {
    window.addEventListener('hashchange', () => this.render());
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
    } catch {
      this.user = null;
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

    const dashHref = u
      ? (u.role === 'admin' ? '#/admin' : u.role === 'owner' ? '#/owner' : '#/dashboard')
      : '#/dashboard';
    const dashLabel = u
      ? (u.role === 'admin' ? 'Admin Panel' : u.role === 'owner' ? 'Owner Portal' : 'Dashboard')
      : '';

    const rightControls = u
      ? `
        <a href="${dashHref}" class="nav-user-chip">
          <span class="nav-user-avatar">${esc(u.name.charAt(0).toUpperCase())}</span>
          <span>${esc(u.name.split(' ')[0])} · ${esc(dashLabel)}</span>
        </a>
        <button type="button" class="btn btn-ghost btn-sm" onclick="App.logout()">Log out</button>
        ${this.demoMode ? '<button type="button" class="btn btn-primary btn-sm" onclick="App.openPrototypeDrawer()">View prototype</button>' : ''}
      `
      : `
        <button type="button" class="btn btn-ghost btn-sm" onclick="App.openAuthModal('login')">Log in</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="App.openAuthModal('register')">Create account</button>
        ${this.demoMode ? '<button type="button" class="btn btn-primary btn-sm" onclick="App.openPrototypeDrawer()">View prototype</button>' : ''}
      `;

    header.innerHTML = `
      <div class="container header-inner">
        <a href="#/" class="brand">
          <span class="brand-mark">${Icons.shieldCheck(18)}</span>
          <span>RentTrust</span>
        </a>

        <nav class="nav-links" aria-label="Primary">
          <a href="#/browse" class="nav-link ${path.startsWith('/browse') ? 'active' : ''}">Find a home</a>
          <a href="#/how-it-works" class="nav-link ${path.startsWith('/how-it-works') ? 'active' : ''}">How it works</a>
          <a href="#/design-system" class="nav-link ${path.startsWith('/design-system') ? 'active' : ''}">Design system</a>
        </nav>

        <div class="header-actions">
          ${rightControls}
        </div>

        <button type="button" class="mobile-menu-btn" aria-label="Toggle menu" onclick="App.toggleMobileMenu()">
          ${Icons.menu(20)}
        </button>
      </div>
      <div class="mobile-drawer ${this.mobileOpen ? 'open' : ''}" id="mobile-drawer">
        <a href="#/browse" class="nav-link" onclick="App.toggleMobileMenu(false)">Find a home</a>
        <a href="#/how-it-works" class="nav-link" onclick="App.toggleMobileMenu(false)">How it works</a>
        <a href="#/design-system" class="nav-link" onclick="App.toggleMobileMenu(false)">Design system</a>
        <hr style="border:none;border-top:1px solid var(--line-200);width:100%;margin:4px 0;" />
        ${u
          ? `
            <a href="${dashHref}" class="btn btn-outline btn-full" onclick="App.toggleMobileMenu(false)">${esc(dashLabel)}</a>
            <button type="button" class="btn btn-ghost btn-full" onclick="App.logout();App.toggleMobileMenu(false)">Log out</button>
          `
          : `
            <button type="button" class="btn btn-outline btn-full" onclick="App.openAuthModal('login');App.toggleMobileMenu(false)">Log in</button>
            <button type="button" class="btn btn-primary btn-full" onclick="App.openAuthModal('register');App.toggleMobileMenu(false)">Create account</button>
          `}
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
              Document-verified rental marketplace for Kothrud, Karve Nagar and Warje, Pune. Built with real approval controls and protected stay reviews.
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
            <button type="button" onclick="App.openAuthModal('login')">Tenant / Owner Login</button>
            <button type="button" onclick="App.openAuthModal('register')">Create account</button>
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
    this.renderHeader();

    main.innerHTML = `<div class="container" style="padding:80px 24px;text-align:center;color:var(--ink-500);">Loading RentTrust…</div>`;

    try {
      let html = '';
      if (path === '/' || path === '') {
        html = await Pages.home();
      } else if (path === '/browse') {
        html = await Pages.browse(params);
      } else if (path.startsWith('/property/')) {
        const id = Number(path.split('/')[2]);
        html = await Pages.property(id);
      } else if (path === '/how-it-works') {
        html = await Pages.howItWorks();
      } else if (path === '/design-system') {
        html = await Pages.designSystem();
      } else if (path === '/dashboard') {
        html = await Pages.dashboard();
      } else if (path === '/owner') {
        html = await Pages.owner();
      } else if (path === '/admin') {
        html = await Pages.admin();
      } else {
        html = await Pages.home();
      }

      main.innerHTML = html;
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
          ...extra,
        };
        const sp = new URLSearchParams();
        Object.entries(next).forEach(([k, v]) => {
          if (v && v !== 'All' && v !== 'all') sp.set(k, v);
        });
        location.hash = `#/browse${sp.toString() ? `?${sp.toString()}` : ''}`;
      };

      filterForm.addEventListener('submit', (e) => {
        e.preventDefault();
        applyFilters();
      });

      ['f-sort', 'f-locality', 'f-type', 'f-furnishing'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('change', () => applyFilters());
      });

      filterForm.querySelectorAll('[data-filter-tier]').forEach((btn) => {
        btn.addEventListener('click', () => applyFilters({ tier: btn.dataset.filterTier }));
      });
      filterForm.querySelectorAll('[data-filter-cat]').forEach((btn) => {
        btn.addEventListener('click', () => applyFilters({ category: btn.dataset.filterCat }));
      });
    }

    // Property request form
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
          toast('Approval request sent to the property owner!', 'success');
          await this.render();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }

    // Star picker & review form
    const picker = document.getElementById('star-picker');
    if (picker) {
      picker.querySelectorAll('.star-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.star);
          document.getElementById('review-rating-val').value = String(val);
          picker.querySelectorAll('.star-btn').forEach((s) => {
            s.classList.toggle('active', Number(s.dataset.star) <= val);
          });
        });
      });
    }

    const revForm = document.getElementById('review-form');
    if (revForm) {
      revForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const propId = Number(revForm.dataset.propertyId);
        const fd = new FormData(revForm);
        try {
          await API.post(`/api/properties/${propId}/reviews`, {
            rating: Number(fd.get('rating')),
            title: fd.get('title'),
            comment: fd.get('comment'),
          });
          toast('Verified stay review published!', 'success');
          await this.render();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }

    // Tenant document upload
    const docForm = document.getElementById('doc-upload-form');
    if (docForm) {
      docForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(docForm);
        const btn = docForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const res = await API.post('/api/tenant/documents', fd);
          this.user = res.user;
          toast('Verification document uploaded! Queued for admin review.', 'success');
          this.renderHeader();
          await this.render();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    }

    const deleteAccountForm = document.getElementById('delete-account-form');
    if (deleteAccountForm) {
      deleteAccountForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const formData = new FormData(deleteAccountForm);
        const button = deleteAccountForm.querySelector('button[type="submit"]');
        if (!confirm('This permanently deletes your account and cannot be undone. Continue?')) return;
        button.disabled = true;
        try {
          await API.request('/api/auth/account', {
            method: 'DELETE',
            body: {
              confirmation: formData.get('confirmation'),
              password: formData.get('password'),
            },
          });
          API.setToken('');
          this.user = null;
          toast('Your account has been permanently deleted.', 'success');
          await this.refreshSession();
          location.hash = '#/';
        } catch (err) {
          toast(err.message, 'error');
          button.disabled = false;
        }
      });
    }
  },

  // =======================
  // Actions
  // =======================
  async toggleSave(propId, btn) {
    if (!this.user) {
      this.openAuthModal('login');
      return;
    }
    try {
      const res = await API.post(`/api/properties/${propId}/save`);
      toast(res.saved ? 'Saved to your homes list.' : 'Removed from saved homes.', 'success');
      if (btn.classList.contains('card-save-btn')) {
        btn.classList.toggle('saved', res.saved);
        btn.innerHTML = Icons.heart(res.saved, 15);
      } else {
        await this.render();
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  openListPropertyCTA() {
    if (!this.user) {
      this.openAuthModal('register', 'owner');
    } else if (['owner', 'admin'].includes(this.user.role)) {
      location.hash = '#/owner';
    } else {
      toast('Switch to a Property Owner account to list properties.', 'error');
      this.openPrototypeDrawer();
    }
  },

  openVerifyCTA() {
    if (!this.user) {
      this.openAuthModal('register', 'tenant');
    } else if (this.user.role === 'tenant') {
      location.hash = '#/dashboard';
    } else {
      this.openPrototypeDrawer();
    }
  },

  async cancelRequest(reqId) {
    try {
      await API.patch(`/api/requests/${reqId}/cancel`);
      toast('Pending request cancelled.', 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async decideRequest(reqId, status) {
    const owner_note = prompt(
      status === 'approved'
        ? 'Optional approval note for tenant (e.g., visit timing):'
        : 'Optional reason for rejecting:',
      status === 'approved' ? 'Approved! Please call to confirm your visit slot.' : 'Unit already committed to another applicant.'
    );
    if (owner_note === null) return;
    try {
      await API.patch(`/api/owner/requests/${reqId}/decision`, { status, owner_note });
      toast(`Request ${status}.`, 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async toggleAvailability(propId, nextAvail) {
    try {
      await API.patch(`/api/owner/properties/${propId}`, { availability: nextAvail });
      toast(`Marked listing as ${nextAvail}.`, 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async requestPropVerify(propId) {
    try {
      await API.patch(`/api/owner/properties/${propId}`, { request_verification: true });
      toast('Submitted listing for RentTrust verification!', 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async deleteProperty(propId) {
    if (!confirm('Delete this property listing permanently?')) return;
    try {
      await API.delete(`/api/owner/properties/${propId}`);
      toast('Property listing deleted.', 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  setAdminTab(tab) {
    this.adminTab = tab;
    this.render();
  },

  async reviewDoc(docId, status) {
    const admin_note = prompt(
      status === 'verified' ? 'Approval note:' : 'Reason for rejection:',
      status === 'verified' ? 'Document verified clearly.' : 'Please upload a clearer masked document.'
    );
    if (admin_note === null) return;
    try {
      await API.patch(`/api/admin/documents/${docId}/review`, { status, admin_note });
      toast(`Tenant document marked ${status}.`, 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async verifyProperty(propId, tier) {
    const verification_note = prompt('Optional admin note:', tier === 'verified' ? 'Ownership and photos verified by RentTrust.' : '');
    if (verification_note === null) return;
    try {
      await API.patch(`/api/admin/properties/${propId}/verify`, { verification_tier: tier, verification_note });
      toast(`Listing tier updated to ${tier}.`, 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async toggleUserActive(userId, nextState) {
    try {
      await API.patch(`/api/admin/users/${userId}/status`, { is_active: nextState });
      toast(`User account ${nextState ? 'activated' : 'deactivated'}.`, 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async deleteReview(reviewId) {
    if (!confirm('Remove this review?')) return;
    try {
      await API.delete(`/api/reviews/${reviewId}`);
      toast('Review removed.', 'success');
      await this.render();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  // =======================
  // Modals: Auth & New Property
  // =======================
  openAuthModal(mode = 'login', defaultRole = 'tenant') {
    let role = defaultRole;
    const renderModal = () => {
      const isLogin = mode === 'login';
      openModal(`
        <div style="margin-bottom:18px;">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;">
            <span class="brand-mark" style="width:28px;height:28px;">${Icons.shieldCheck(15)}</span>
            <strong>RentTrust</strong>
          </div>
          <h2 style="margin:0 0 4px;font-family:var(--font-display);font-size:1.45rem;">
            ${isLogin ? 'Welcome back' : 'Create your account'}
          </h2>
          <p class="form-hint" style="margin:0;">
            ${isLogin ? 'Sign in as a Tenant or Property Owner.' : 'Join as a Tenant or Property Owner. Admin sign-up is disabled.'}
          </p>
        </div>

        <form id="auth-modal-form" style="display:flex;flex-direction:column;gap:12px;">
          <div id="auth-error" class="form-error hidden"></div>
          ${!isLogin ? `
            <div class="role-toggle" id="role-toggle">
              <button type="button" class="${role === 'tenant' ? 'active' : ''}" data-role="tenant">I'm a Tenant</button>
              <button type="button" class="${role === 'owner' ? 'active' : ''}" data-role="owner">Property Owner</button>
            </div>
            <div class="field">
              <label for="auth-name">Full Name</label>
              <input id="auth-name" name="name" class="input" placeholder="e.g., Siddharth Kulkarni" required />
            </div>
            <div class="field">
              <label for="auth-phone">Phone Number</label>
              <input id="auth-phone" name="phone" type="tel" class="input" placeholder="+919876543210" pattern="\\+[1-9][0-9]{7,14}" autocomplete="tel" required />
              <small class="form-hint">Include your country code, e.g. +91 for India.</small>
            </div>
          ` : ''}
          <div class="field">
            <label for="auth-email">Email Address</label>
            <input id="auth-email" name="email" type="email" class="input" placeholder="you@example.com" required />
          </div>
          <div class="field">
            <label for="auth-password">Password</label>
            <input id="auth-password" name="password" type="password" class="input" placeholder="••••••••" minlength="6" required />
          </div>
          <button type="submit" class="btn btn-primary btn-full">${isLogin ? 'Log in' : 'Create account'}</button>
        </form>

        <div style="margin-top:16px;text-align:center;font-size:0.86rem;color:var(--ink-600);">
          ${isLogin
            ? `New to RentTrust? <button type="button" style="border:none;background:none;color:var(--crimson-600);font-weight:700;padding:0;" onclick="App.openAuthModal('register')">Create account</button>`
            : `Already have an account? <button type="button" style="border:none;background:none;color:var(--crimson-600);font-weight:700;padding:0;" onclick="App.openAuthModal('login')">Log in</button>`}
        </div>
        ${this.demoMode ? `
          <div style="margin-top:10px;text-align:center;font-size:0.8rem;">
            <button type="button" style="border:none;background:none;color:var(--ink-500);padding:0;" onclick="App.openPrototypeDrawer()">Need demo credentials? View prototype →</button>
          </div>
        ` : ''}
      `);

      const toggle = document.getElementById('role-toggle');
      if (toggle) {
        toggle.querySelectorAll('button').forEach((btn) => {
          btn.addEventListener('click', () => {
            role = btn.dataset.role;
            toggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
          });
        });
      }

      document.getElementById('auth-modal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const errBox = document.getElementById('auth-error');
        errBox.classList.add('hidden');

        try {
          const payload = isLogin
            ? { email: fd.get('email'), password: fd.get('password') }
            : {
                name: fd.get('name'),
                phone: fd.get('phone'),
                email: fd.get('email'),
                password: fd.get('password'),
                role,
              };
          const res = await API.post(isLogin ? '/api/auth/login' : '/api/auth/register', payload);
          if (!isLogin && res.verification_required) {
            closeModal();
            this.openVerificationModal(res.verification_token, res.user);
            return;
          }
          API.setToken(res.token);
          this.user = res.user;
          closeModal();
          toast(isLogin ? `Welcome back, ${res.user.name}!` : `Account created! Welcome, ${res.user.name}.`, 'success');
          await this.refreshSession();
          location.hash = res.user.role === 'owner' ? '#/owner' : '#/dashboard';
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

  openVerificationModal(token, user) {
    this.verificationToken = token;
    const channelPanel = (channel, label, destination, verified) => `
      <section class="role-switch-card" style="display:flex;flex-direction:column;gap:10px;">
        <div>
          <strong>${label}</strong>
          <div class="form-hint">${esc(destination)}</div>
          <div id="${channel}-verification-status" class="form-hint" aria-live="polite">${verified ? 'Verified.' : 'Not verified yet.'}</div>
        </div>
        ${verified ? '' : `
          <button type="button" class="btn btn-outline btn-sm" data-send-verification="${channel}">Send ${label.toLowerCase()} code</button>
          <form data-confirm-verification="${channel}" style="display:flex;gap:8px;">
            <input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="6-digit code" aria-label="${label} verification code" required />
            <button type="submit" class="btn btn-primary btn-sm">Verify</button>
          </form>
        `}
      </section>
    `;

    openModal(`
      <div style="margin-bottom:18px;">
        <h2 style="margin:0 0 4px;font-family:var(--font-display);font-size:1.45rem;">Verify your contact details</h2>
        <p class="form-hint" style="margin:0;">Enter the codes sent to your email and phone to activate your account.</p>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${channelPanel('email', 'Email', user.email, user.email_verified)}
        ${channelPanel('phone', 'Phone', user.phone, user.phone_verified)}
      </div>
    `, { wide: true });

    document.querySelectorAll('[data-send-verification]').forEach((button) => {
      button.addEventListener('click', () => this.sendVerificationCode(button.dataset.sendVerification));
    });
    document.querySelectorAll('[data-confirm-verification]').forEach((form) => {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const code = new FormData(form).get('code');
        this.confirmVerification(form.dataset.confirmVerification, code);
      });
    });

    if (!user.email_verified) this.sendVerificationCode('email');
    if (!user.phone_verified) this.sendVerificationCode('phone');
  },

  async sendVerificationCode(channel) {
    const status = document.getElementById(`${channel}-verification-status`);
    if (!status || !this.verificationToken) return;
    status.textContent = 'Sending code…';
    try {
      const result = await API.post('/api/auth/verify/send', {
        verification_token: this.verificationToken,
        channel,
      });
      status.textContent = result.development_code
        ? `Local development code: ${result.development_code}`
        : result.message;
    } catch (err) {
      status.textContent = err.message;
    }
  },

  async confirmVerification(channel, code) {
    try {
      const result = await API.post('/api/auth/verify/confirm', {
        verification_token: this.verificationToken,
        channel,
        code,
      });
      if (!result.complete) {
        const status = document.getElementById(`${channel}-verification-status`);
        if (status) status.textContent = 'Verified.';
        const resendButton = document.querySelector(`[data-send-verification="${channel}"]`);
        const form = document.querySelector(`[data-confirm-verification="${channel}"]`);
        if (resendButton) resendButton.disabled = true;
        if (form) form.querySelectorAll('input, button').forEach((element) => { element.disabled = true; });
        toast(result.message, 'default');
        return;
      }

      API.setToken(result.token);
      this.user = result.user;
      this.verificationToken = '';
      closeModal();
      toast(`Email and phone verified. Welcome, ${result.user.name}!`, 'success');
      await this.refreshSession();
      location.hash = result.user.role === 'owner' ? '#/owner' : '#/dashboard';
    } catch (err) {
      const status = document.getElementById(`${channel}-verification-status`);
      if (status) status.textContent = err.message;
    }
  },

  openAdminLoginModal() {
    openModal(`
      <div style="margin-bottom:18px;">
        <div class="badge badge-crimson" style="margin-bottom:10px;">${Icons.lock(12)} Restricted Admin Portal</div>
        <h2 style="margin:0 0 4px;font-family:var(--font-display);font-size:1.4rem;">RentTrust Admin Login</h2>
        <p class="form-hint" style="margin:0;">Separate access for authorised administrators. No public sign-up.</p>
      </div>
      <form id="admin-login-form" style="display:flex;flex-direction:column;gap:12px;">
        <div id="admin-auth-error" class="form-error hidden"></div>
        <div class="field">
          <label for="adm-email">Administrator Email</label>
          <input id="adm-email" name="email" type="email" class="input" placeholder="admin@renttrust.in" required />
        </div>
        <div class="field">
          <label for="adm-pass">Password</label>
          <input id="adm-pass" name="password" type="password" class="input" placeholder="••••••••" required />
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
        const res = await API.post('/api/auth/admin-login', {
          email: fd.get('email'),
          password: fd.get('password'),
        });
        API.setToken(res.token);
        this.user = res.user;
        closeModal();
        toast('Signed in to RentTrust Administration.', 'success');
        await this.refreshSession();
        location.hash = '#/admin';
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  },

  openNewPropertyModal() {
    openModal(`
      <h2 style="margin:0 0 6px;font-family:var(--font-display);font-size:1.4rem;">List a Pune Property</h2>
      <p class="form-hint" style="margin:0 0 18px;">Upload a photo and optionally submit for RentTrust verification.</p>
      <form id="new-prop-form" style="display:flex;flex-direction:column;gap:12px;">
        <div id="new-prop-error" class="form-error hidden"></div>
        <div class="field">
          <label for="np-title">Property Title</label>
          <input id="np-title" name="title" class="input" placeholder="e.g., Paud Road Bright 2BHK" required />
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label for="np-loc">Locality</label>
            <select id="np-loc" name="locality" class="select">
              <option value="Kothrud">Kothrud</option>
              <option value="Karve Nagar">Karve Nagar</option>
              <option value="Warje">Warje</option>
            </select>
          </div>
          <div class="field">
            <label for="np-cat">Category</label>
            <select id="np-cat" name="category" class="select">
              <option value="Homes">Homes</option>
              <option value="Rentals">Rentals</option>
              <option value="Rooms">Rooms</option>
            </select>
          </div>
          <div class="field">
            <label for="np-type">Type</label>
            <select id="np-type" name="property_type" class="select">
              <option value="1RK">1RK</option>
              <option value="Room">Room</option>
              <option value="Shared Room">Shared Room</option>
              <option value="PG">PG</option>
              <option value="Studio">Studio</option>
              <option value="1BHK" selected>1BHK</option>
              <option value="2BHK">2BHK</option>
              <option value="3BHK">3BHK</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="np-addr">Street / Landmark Address</label>
          <input id="np-addr" name="address" class="input" placeholder="e.g., Near Vanaz Metro, Kothrud, Pune" required />
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label for="np-rent">Monthly Rent (₹)</label>
            <input id="np-rent" name="rent_monthly" type="number" min="1000" class="input" placeholder="14000" required />
          </div>
          <div class="field">
            <label for="np-dep">Deposit (₹)</label>
            <input id="np-dep" name="deposit" type="number" min="0" class="input" placeholder="30000" />
          </div>
          <div class="field">
            <label for="np-furn">Furnishing</label>
            <select id="np-furn" name="furnishing" class="select">
              <option value="Unfurnished">Unfurnished</option>
              <option value="Semi-furnished" selected>Semi-furnished</option>
              <option value="Furnished">Furnished</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="np-area">Carpet Area (sq.ft)</label>
            <input id="np-area" name="area_sqft" type="number" min="80" class="input" value="580" />
          </div>
          <div class="field">
            <label for="np-pref">Preferred Tenant</label>
            <input id="np-pref" name="preferred_tenant" class="input" value="Family / Working Professionals" />
          </div>
        </div>
        <div class="field">
          <label for="np-amen">Amenities (comma separated)</label>
          <input id="np-amen" name="amenities" class="input" placeholder="Lift, Balcony, Covered Parking, 24x7 Water" />
        </div>
        <div class="field">
          <label for="np-desc">Description</label>
          <textarea id="np-desc" name="description" class="textarea" placeholder="Highlight daylight, transit access, society rules..." required></textarea>
        </div>
        <div class="field">
          <label for="np-img">Listing Photo (optional — JPG/PNG/WebP)</label>
          <input id="np-img" name="image" type="file" accept=".jpg,.jpeg,.png,.webp" class="input" />
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.86rem;cursor:pointer;">
          <input type="checkbox" name="request_verification" value="true" checked />
          Submit this listing for <strong>RentTrust Admin Verification</strong>
        </label>
        <button type="submit" class="btn btn-primary btn-full">Publish Listing</button>
      </form>
    `, { wide: true });

    document.getElementById('new-prop-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      if (!fd.get('request_verification')) fd.set('request_verification', 'false');
      const errBox = document.getElementById('new-prop-error');
      errBox.classList.add('hidden');
      try {
        await API.post('/api/owner/properties', fd);
        closeModal();
        toast('New property listing published!', 'success');
        await this.render();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  },

  // =======================
  // Prototype Drawer (Quick Role Preview & Demo Sign-in)
  // =======================
  openPrototypeDrawer() {
    if (!this.demoMode) return;
    const root = document.getElementById('drawer-root');
    root.innerHTML = `
      <div class="drawer-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="display:flex;align-items:center;gap:8px;font-weight:800;font-family:var(--font-display);">
            ${Icons.layers(18)} RentTrust Prototype Roles
          </div>
          <button type="button" class="modal-close" style="position:static;" onclick="App.closePrototypeDrawer()">${Icons.close(16)}</button>
        </div>
        <p class="form-hint" style="margin:0;">
          Explore every working workflow backed by the live Node.js + SQLite backend. Switch roles instantly using the seeded demo accounts below.
        </p>

        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>Verified Tenant</strong>
            <span class="badge badge-verified">Verified</span>
          </div>
          <div class="form-hint"><code>tenant@renttrust.in</code> / <code>Tenant@123</code><br/>Unlocks verified contacts, requests, and protected stay reviews.</div>
          <button type="button" class="btn btn-primary btn-sm" onclick="App.quickDemoLogin('tenant@renttrust.in', 'Tenant@123', false, '#/dashboard')">Sign in as Verified Tenant</button>
        </div>

        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>Pending Tenant</strong>
            <span class="badge badge-pending">Pending</span>
          </div>
          <div class="form-hint"><code>priya.tenant@renttrust.in</code> / <code>Tenant@123</code><br/>ID uploaded & queued — test gated access to verified homes.</div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.quickDemoLogin('priya.tenant@renttrust.in', 'Tenant@123', false, '#/dashboard')">Sign in as Pending Tenant</button>
        </div>

        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>Property Owner</strong>
            <span class="badge badge-available">Owner</span>
          </div>
          <div class="form-hint"><code>owner@renttrust.in</code> / <code>Owner@123</code><br/>Create listings, toggle availability, approve/reject requests.</div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.quickDemoLogin('owner@renttrust.in', 'Owner@123', false, '#/owner')">Sign in as Property Owner</button>
        </div>

        <div class="role-switch-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>Administrator</strong>
            <span class="badge badge-crimson">${Icons.lock(11)} Restricted</span>
          </div>
          <div class="form-hint"><code>admin@renttrust.in</code> / <code>Admin@123</code><br/>Review tenant documents, verify listings, view audit logs.</div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.quickDemoLogin('admin@renttrust.in', 'Admin@123', true, '#/admin')">Sign in to Admin Portal</button>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;margin-top:auto;">
          <button type="button" class="btn btn-ghost btn-sm" onclick="App.closePrototypeDrawer();location.hash='#/design-system'">Open Design System</button>
          ${this.user ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.logout();App.closePrototypeDrawer()">Log out (browse as Guest)</button>` : ''}
        </div>
      </div>
    `;
    root.classList.remove('hidden');
    root.onclick = (e) => {
      if (e.target === root) this.closePrototypeDrawer();
    };
  },

  closePrototypeDrawer() {
    const root = document.getElementById('drawer-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  },

  async quickDemoLogin(email, password, isAdmin, targetHash) {
    if (!this.demoMode) return;
    try {
      const res = await API.post(isAdmin ? '/api/auth/admin-login' : '/api/auth/login', { email, password });
      API.setToken(res.token);
      this.user = res.user;
      this.closePrototypeDrawer();
      toast(`Signed in as ${res.user.name} (${res.user.role}).`, 'success');
      await this.refreshSession();
      location.hash = targetHash;
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async logout() {
    try {
      await API.post('/api/auth/logout');
    } catch {}
    API.setToken('');
    this.user = null;
    toast('Logged out.', 'default');
    await this.refreshSession();
    location.hash = '#/';
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());
