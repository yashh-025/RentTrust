/* RentTrust Role Dashboards (Tenant 11-Section Sidebar, Owner 12-Section Sidebar, Admin Portal) */
function renderSidebarAvatar(user) {
  if (user.profile_photo_url) {
    return `<span class="dash-sidebar-avatar"><img src="${esc(user.profile_photo_url)}" alt="${esc(user.name)}" /></span>`;
  }
  return `<span class="dash-sidebar-avatar">${esc((user.name || 'U').charAt(0).toUpperCase())}</span>`;
}

function renderPasswordRulesHtml(prefix) {
  return `
    <div class="pw-rules" id="${prefix}-rules">
      <span class="pw-rule" data-rule="len">○ 8+ characters</span>
      <span class="pw-rule" data-rule="upper">○ Uppercase (A–Z)</span>
      <span class="pw-rule" data-rule="lower">○ Lowercase (a–z)</span>
      <span class="pw-rule" data-rule="num">○ Number (0–9)</span>
      <span class="pw-rule" data-rule="spec">○ Special char (!@#$)</span>
    </div>`;
}

function renderNotificationsPanel(notifications, unreadCount) {
  return `
    <div class="panel-card" style="padding:0;overflow:hidden;">
      <div style="padding:18px 22px;border-bottom:1px solid var(--line-200);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <h2 style="margin:0;font-size:1.15rem;">Notifications (${unreadCount} unread)</h2>
          <p class="form-hint" style="margin:2px 0 0;">Verification, booking, review, payment, and system alerts.</p>
        </div>
        ${unreadCount > 0 ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.markAllNotificationsRead()">Mark all read</button>` : ''}
      </div>
      ${notifications.length > 0
        ? notifications.map((n) => `
          <div class="notif-item ${n.is_read ? '' : 'unread'}">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:3px;">
                <span class="badge badge-neutral" style="font-size:0.68rem;">${capFirst(n.type)}</span>
                <strong>${esc(n.title)}</strong>
                ${n.is_read ? '' : '<span class="badge badge-crimson" style="font-size:0.65rem;">New</span>'}
              </div>
              <div style="font-size:0.86rem;color:var(--ink-600);">${esc(n.message)}</div>
              <div class="form-hint" style="margin-top:4px;">${new Date(n.created_at).toLocaleString('en-IN')}</div>
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0;">
              ${n.link ? `<a href="${esc(n.link)}" class="btn btn-outline btn-sm">Open</a>` : ''}
              ${n.is_read ? '' : `<button type="button" class="btn btn-ghost btn-sm" onclick="App.markNotificationRead(${n.id})">Mark read</button>`}
            </div>
          </div>`).join('')
        : `<div class="empty-state" style="border:none;border-radius:0;">You're all caught up — no notifications yet.</div>`}
    </div>`;
}

function renderPlansPanel(plans, currentPlan, role, payments = []) {
  const premiumPayments = (payments || []).filter((p) => p.is_premium || (p.plan_name === 'premium' && p.record_type === 'subscription'));
  const pendingPrem = premiumPayments.find((p) => p.payment_status === 'pending');
  const latestPrem = premiumPayments[0] || null;
  const isPremActive = currentPlan === 'premium';
  const premPlan = (plans || []).find((p) => p.id === 'premium');
  const statusBanner = isPremActive
    ? `<div class="callout callout-mint" style="margin-bottom:16px;">${Icons.shieldCheck(18)}<div><strong>Premium Side Unlocked!</strong> — Your payment was accepted by Admin and your <strong>${role === 'owner' ? 'Premium Owner' : 'Premium Tenant'}</strong> benefits are active${latestPrem && latestPrem.valid_until ? ` until <strong>${formatDate(latestPrem.valid_until)}</strong>` : ''}.</div></div>`
    : pendingPrem
      ? `<div class="callout callout-amber" style="margin-bottom:16px;">${Icons.lock(18)}<div><strong>Premium Payment Pending Admin Approval</strong> — Your online payment of <strong>${formatINR(pendingPrem.amount_inr)}</strong> via <strong>${esc(pendingPrem.payment_method)}</strong> (Receipt: <code>${esc(pendingPrem.receipt_number)}</code>) is awaiting Admin confirmation. Premium access stays locked until Admin accepts it.</div></div>`
      : latestPrem && latestPrem.display_status === 'rejected'
        ? `<div class="callout callout-crimson" style="margin-bottom:16px;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;"><div style="display:flex;gap:10px;align-items:flex-start;">${Icons.lock(18)}<div><strong>Premium Payment Rejected</strong> — ${esc(latestPrem.decision_note || 'Admin rejected your previous payment.')} Please remake your online payment to unlock Premium access.</div></div>${premPlan ? `<button type="button" class="btn btn-primary btn-sm" onclick="App.upgradePlan('premium', '${esc(premPlan.name)}', ${premPlan.price_inr})">Remake Online Payment</button>` : ''}</div>`
        : `<div class="callout callout-crimson" style="margin-bottom:16px;">${Icons.lock(18)}<div><strong>Premium Access Locked</strong> — To unlock the Premium side, first complete a demo <strong>online payment to Admin</strong> (UPI, Card, or Net Banking). Cash is not accepted for Premium plans.</div></div>`;

  return `
    <div class="panel-card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
        <div>
          <h2 style="margin:0;font-size:1.2rem;">${role === 'owner' ? 'Standard & Premium Plans' : 'RentTrust Premium'}</h2>
          <p class="form-hint" style="margin:2px 0 0;">Current active plan: <strong style="color:var(--crimson-600);text-transform:uppercase;">${esc(currentPlan)}</strong>. Online payments go to Admin first and unlock Premium after Admin acceptance.</p>
        </div>
        <span class="badge ${isPremActive ? 'badge-available' : pendingPrem ? 'badge-pending' : 'badge-neutral'}">${isPremActive ? `${Icons.crown(12)} Premium Unlocked` : pendingPrem ? 'Pending Admin' : 'Standard Active'}</span>
      </div>
      ${statusBanner}
      <div class="plans-grid">
        ${plans.map((plan) => {
          const isCurrent = currentPlan === plan.id;
          const isPendingThis = plan.id === 'premium' && Boolean(pendingPrem);
          const isRejectedThis = plan.id === 'premium' && !isPremActive && !pendingPrem && latestPrem && latestPrem.display_status === 'rejected';
          return `
            <div class="plan-card ${plan.id === 'premium' ? 'featured' : ''}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <h3 style="margin:0;font-family:var(--font-display);">${esc(plan.name)}</h3>
                ${plan.id === 'premium'
                  ? `<span class="badge ${isPremActive ? 'badge-available' : 'badge-crimson'}">${isPremActive ? `${Icons.check(11)} Unlocked` : `${Icons.lock(11)} Locked`}</span>`
                  : ''}
              </div>
              <div class="plan-price">${plan.price_inr === 0 ? 'Free' : formatINR(plan.price_inr)} <span style="font-size:0.85rem;font-weight:500;color:var(--ink-500);">/ ${esc(plan.billing_cycle)}</span></div>
              <ul class="plan-features">
                ${plan.features.map((f) => `<li>${esc(f)}</li>`).join('')}
              </ul>
              ${plan.id === 'premium' && !isCurrent
                ? `<div class="form-hint" style="margin-bottom:8px;">Online payment only (UPI / Card / Net Banking) · Approved by Admin</div>`
                : ''}
              <button type="button" class="btn ${isCurrent || isPendingThis ? 'btn-outline' : 'btn-primary'} btn-full" style="margin-top:auto;" ${isCurrent || isPendingThis ? 'disabled' : ''} onclick="App.upgradePlan('${plan.id}', '${esc(plan.name)}', ${plan.price_inr})">
                ${isCurrent
                  ? 'Current Plan'
                  : isPendingThis
                    ? 'Awaiting Admin Approval'
                    : isRejectedThis
                      ? 'Remake Online Payment'
                      : (plan.id === 'premium' ? `Pay ${formatINR(plan.price_inr)} Online to Admin` : 'Switch to Standard')}
              </button>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

function renderPaymentsPanel(records, role = 'tenant', approvedBookings = []) {
  const payList = records || [];
  const pendingList = payList.filter((p) => p.payment_status === 'pending');
  const rejectedList = payList.filter((p) => (p.display_status || p.payment_status) === 'rejected');
  const pendingCash = pendingList.find((p) => String(p.payment_method || '').toLowerCase() === 'cash');

  return `
    ${pendingList.length > 0 ? `
      <div class="callout callout-amber">
        ${Icons.lock(18)}
        <div>
          <strong>Payment Pending Confirmation (${pendingList.length})</strong> —
          ${pendingCash
            ? 'Your Cash payment shows Pending until the Owner confirms receiving your cash. '
            : ''}Online &amp; Cash payments stay <strong>Pending</strong> until confirmed by the Owner${role === 'tenant' ? ' (or Admin for Premium / verified properties)' : ' / Admin'}.
        </div>
      </div>` : ''}
    ${rejectedList.length > 0 ? `
      <div class="callout callout-crimson">
        ${Icons.lock(18)}
        <div>
          <strong>Payment Rejected (${rejectedList.length})</strong> — One or more payments were rejected. Check the reason below and click <strong>Remake Payment</strong> to submit again.
        </div>
      </div>` : ''}
    ${role === 'tenant' && approvedBookings.length > 0 ? `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
          <div>
            <h2 style="margin:0;font-size:1.15rem;">Pay Property Owner (Cash or Online)</h2>
            <p class="form-hint" style="margin:2px 0 0;">Both Cash and demo Online payments stay <strong>Pending</strong> until confirmed by the Owner (and Admin for verified properties).</p>
          </div>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>Property</th><th>Owner</th><th>Rent / Deposit</th><th>Latest Payment</th><th>Action</th></tr></thead>
          <tbody>${approvedBookings.map((b) => {
            const lp = b.latest_payment;
            const lpStatus = lp ? (lp.display_status || lp.payment_status) : '';
            return `
              <tr>
                <td><a href="#/property/${b.property_id}" style="font-weight:700;">${esc(b.property_title)}</a>${b.verification_tier === 'verified' ? ` <span class="badge badge-available" style="font-size:0.64rem;padding:2px 6px;">${Icons.shieldCheck(10)} Verified</span>` : ''}<div class="form-hint">${esc(b.locality)}</div></td>
                <td>${esc(b.owner_name || 'Owner')}</td>
                <td><strong>${formatINR(b.rent_monthly)}/mo</strong><div class="form-hint">Deposit ${formatINR(b.deposit || 0)}</div></td>
                <td>${lp
                  ? `<span class="badge ${badgeClassForStatus(lpStatus)}">${lpStatus === 'paid' ? 'Payment Done' : formatStatusLabel(lpStatus)}</span><div class="form-hint">${formatINR(lp.amount_inr)} · ${esc(lp.payment_method)}</div>${lp.decision_note && lpStatus === 'rejected' ? `<div class="form-hint" style="color:var(--red-700);">Reason: ${esc(lp.decision_note)}</div>` : ''}`
                  : `<span class="form-hint">No payment yet</span>`}</td>
                <td>${lp && lp.payment_status === 'pending'
                  ? `<span class="badge badge-pending">Waiting Confirmation</span>`
                  : lp && lpStatus === 'rejected'
                    ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.openPayForBooking(${b.id}, true)">Remake Payment</button>`
                    : `<button type="button" class="btn btn-primary btn-sm" onclick="App.openPayForBooking(${b.id}, false)">Pay Owner</button>`}</td>
              </tr>`;
          }).join('')}</tbody>
        </table></div>
      </div>` : ''}
    <div class="panel-card">
      <h2 style="margin:0 0 6px;font-size:1.15rem;">${role === 'owner' ? 'My Listing Fee Payments (₹1,000 to Admin)' : 'Payment History &amp; Receipts'} (${payList.length})</h2>
      <p class="form-hint" style="margin:0 0 14px;">Track pending, accepted (Payment Done), and rejected transactions.</p>
      ${payList.length > 0 ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Receipt &amp; Type</th><th>Description</th><th>Amount</th><th>Method</th><th>Status</th><th>Date</th><th>Action</th></tr></thead>
            <tbody>
              ${payList.map((p) => {
                const st = p.display_status || p.payment_status;
                const typeBadge = p.is_listing_fee
                  ? '<span class="badge badge-crimson" style="font-size:0.64rem;padding:2px 6px;">Listing Fee → Admin</span>'
                  : p.is_premium
                    ? '<span class="badge badge-crimson" style="font-size:0.64rem;padding:2px 6px;">Premium → Admin</span>'
                    : p.is_verified_property
                      ? '<span class="badge badge-available" style="font-size:0.64rem;padding:2px 6px;">Verified Property</span>'
                      : p.is_booking_payment
                        ? '<span class="badge badge-neutral" style="font-size:0.64rem;padding:2px 6px;">Tenant → Owner</span>'
                        : '<span class="badge badge-neutral" style="font-size:0.64rem;padding:2px 6px;">Plan</span>';
                return `
                  <tr>
                    <td>${typeBadge}<div><strong>${esc(p.receipt_number || '—')}</strong></div><div class="form-hint">${esc(p.transaction_ref || '')}</div></td>
                    <td>${esc(p.description_clean || p.description || p.plan_name)}${p.decision_note ? `<div class="form-hint" style="${st === 'rejected' ? 'color:var(--red-700);' : ''}">Note: ${esc(p.decision_note)}</div>` : ''}</td>
                    <td><strong>${formatINR(p.amount_inr)}</strong></td>
                    <td>${esc(p.payment_method || '—')}</td>
                    <td><span class="badge ${badgeClassForStatus(st)}">${st === 'paid' ? 'Payment Done' : st === 'pending' ? 'Pending' : formatStatusLabel(st)}</span>${st === 'pending' ? `<div class="form-hint">${p.is_premium || p.is_listing_fee ? 'Awaiting Admin' : 'Awaiting Owner'}</div>` : ''}</td>
                    <td class="form-hint" style="white-space:nowrap;">${formatDate(p.created_at)}</td>
                    <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-outline btn-sm" onclick="App.openReceiptModalById(${p.id})">Receipt</button>
                      ${st === 'rejected' && p.is_listing_fee && p.property_id && role === 'owner'
                        ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.openRemakeListingPaymentModal(${p.property_id})">Remake ₹1,000</button>`
                        : st === 'rejected' && p.is_booking_payment && role === 'tenant'
                          ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.openPayForBooking(${p.booking_id}, true)">Remake</button>`
                          : st === 'rejected' && p.is_premium && role === 'tenant'
                            ? `<a href="#/dashboard/premium" class="btn btn-primary btn-sm">Remake</a>`
                            : ''}
                    </div></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : `<p class="section-sub">No payment records yet.</p>`}
    </div>`;
}

function renderSettingsFullPanel(user) {
  const isWhatsApp = window.RENTTRUST_PHONE_CHANNEL === 'whatsapp';
  const prefs = user.notification_prefs || { verification: true, booking: true, review: true, payment: true, system: true };
  return `
    <div style="display:flex;flex-direction:column;gap:22px;">
      <div class="detail-layout" style="grid-template-columns:1fr 1fr;gap:22px;">
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
            <h2 style="margin:0;font-size:1.12rem;">Update Profile</h2>
            <span class="badge ${badgeClassForStatus(user.verification_status)}">${user.verification_status === 'verified' ? `${Icons.shieldCheck(12)} ` : ''}${formatStatusLabel(user.verification_status)}</span>
          </div>
          <p class="form-hint" style="margin:0 0 14px;">Your account role (<strong>${capFirst(user.role)}</strong>) cannot be changed here.</p>
          <form id="profile-update-form" style="display:flex;flex-direction:column;gap:11px;">
            <div class="field">
              <label for="prof-name">Full Name</label>
              <input id="prof-name" name="name" class="input" value="${esc(user.name)}" minlength="2" required />
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label for="prof-occ">Occupation</label>
                <input id="prof-occ" name="occupation" class="input" value="${esc(user.occupation || '')}" placeholder="Student / Engineer / Owner" />
              </div>
              <div class="field">
                <label for="prof-org">${user.role === 'owner' ? 'Company / Estate' : 'College / Company'}</label>
                <input id="prof-org" name="organization" class="input" value="${esc(user.organization || '')}" placeholder="e.g., MIT-WPU / Infosys" />
              </div>
            </div>
            <div class="field">
              <label for="prof-addr">Current Residential Address</label>
              <input id="prof-addr" name="current_address" class="input" value="${esc(user.current_address || '')}" placeholder="Area, Pune, Maharashtra" />
            </div>
            <button type="submit" class="btn btn-primary btn-sm" style="align-self:flex-start;">Save profile</button>
          </form>

          <hr style="border:none;border-top:1px solid var(--line-100);margin:18px 0;" />
          <form id="profile-photo-form" style="display:flex;flex-direction:column;gap:10px;">
            <label for="prof-photo-input" style="font-size:0.82rem;font-weight:600;color:var(--ink-700);">Profile Photograph</label>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
              ${renderSidebarAvatar(user)}
              <input id="prof-photo-input" name="photo" type="file" accept=".jpg,.jpeg,.png,.webp" class="input" style="flex:1;min-width:180px;" required />
              <button type="submit" class="btn btn-outline btn-sm">Upload</button>
            </div>
          </form>
        </div>

        <div class="panel-card">
          <h2 style="margin:0 0 6px;font-size:1.12rem;">Change Password</h2>
          <p class="form-hint" style="margin:0 0 14px;">8+ chars with uppercase, lowercase, number, and special character.</p>
          <form id="change-password-form" style="display:flex;flex-direction:column;gap:11px;">
            <div class="field">
              <label for="cp-current">Current Password</label>
              <div class="password-wrap">
                <input id="cp-current" name="current_password" type="password" class="input" autocomplete="current-password" required />
                <button type="button" class="password-toggle" aria-label="Show password" onclick="App.togglePasswordVisibility('cp-current', this)">${Icons.eye(15)}</button>
              </div>
            </div>
            <div class="field">
              <label for="cp-new">New Password</label>
              <div class="password-wrap">
                <input id="cp-new" name="new_password" type="password" class="input" minlength="8" autocomplete="new-password" required />
                <button type="button" class="password-toggle" aria-label="Show password" onclick="App.togglePasswordVisibility('cp-new', this)">${Icons.eye(15)}</button>
              </div>
              ${renderPasswordRulesHtml('cp')}
            </div>
            <div class="field">
              <label for="cp-confirm">Confirm New Password</label>
              <div class="password-wrap">
                <input id="cp-confirm" name="confirm_password" type="password" class="input" minlength="8" autocomplete="new-password" required />
                <button type="button" class="password-toggle" aria-label="Show password" onclick="App.togglePasswordVisibility('cp-confirm', this)">${Icons.eye(15)}</button>
              </div>
              <div id="cp-match-status" class="pw-match-status"></div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm" style="align-self:flex-start;">Update password</button>
          </form>
        </div>
      </div>

      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.12rem;">Change Verified Email or Mobile Number</h2>
        <p class="form-hint" style="margin:0 0 14px;">Changes remain inactive until verified by a 6-digit OTP sent to the new contact.</p>
        <div class="form-grid-2">
          <form class="contact-change-form" data-channel="email" style="display:flex;flex-direction:column;gap:10px;padding:14px;background:var(--surface-50);border:1px solid var(--line-200);border-radius:var(--radius-md);">
            <div style="font-size:0.84rem;"><strong>Current Email:</strong> ${esc(user.email)}</div>
            <div class="field">
              <label>New Email Address</label>
              <input name="value" type="email" class="input" placeholder="new.email@example.com" required />
            </div>
            <button type="submit" class="btn btn-outline btn-sm" style="align-self:flex-start;">Send email OTP</button>
            <div class="form-hint cc-status" data-cc-status="email"></div>
            <div class="cc-confirm-wrap hidden" data-cc-confirm="email" style="display:flex;gap:8px;">
              <input class="input" maxlength="6" placeholder="6-digit OTP" data-cc-code="email" />
              <button type="button" class="btn btn-primary btn-sm" onclick="App.confirmContactChange('email')">Confirm</button>
            </div>
          </form>

          <form class="contact-change-form" data-channel="phone" style="display:flex;flex-direction:column;gap:10px;padding:14px;background:var(--surface-50);border:1px solid var(--line-200);border-radius:var(--radius-md);">
            <div style="font-size:0.84rem;"><strong>Current Mobile:</strong> ${esc(user.phone)}</div>
            <div class="field">
              <label>New Mobile Number (India)</label>
              <input name="value" type="tel" class="input" placeholder="+919876543210" required />
            </div>
            <button type="submit" class="btn btn-outline btn-sm" style="align-self:flex-start;">Send ${isWhatsApp ? 'WhatsApp' : 'SMS'} OTP</button>
            <div class="form-hint cc-status" data-cc-status="phone"></div>
            <div class="cc-confirm-wrap hidden" data-cc-confirm="phone" style="display:flex;gap:8px;">
              <input class="input" maxlength="6" placeholder="6-digit OTP" data-cc-code="phone" />
              <button type="button" class="btn btn-primary btn-sm" onclick="App.confirmContactChange('phone')">Confirm</button>
            </div>
          </form>
        </div>
      </div>

      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.12rem;">Notification Preferences</h2>
        <p class="form-hint" style="margin:0 0 14px;">Choose which RentTrust alerts you want to receive.</p>
        <form id="notif-prefs-form" style="display:flex;flex-direction:column;gap:10px;max-width:440px;">
          ${[
            ['verification', 'Verification & KYC updates'],
            ['booking', 'Booking request & confirmation alerts'],
            ['review', 'Review & moderation updates'],
            ['payment', 'Subscription & payment receipts'],
            ['system', 'Security & system announcements'],
          ].map(([key, label]) => `
            <label style="display:flex;align-items:center;gap:10px;font-size:0.9rem;cursor:pointer;">
              <input type="checkbox" name="${key}" ${prefs[key] !== false ? 'checked' : ''} /> ${label}
            </label>`).join('')}
          <button type="submit" class="btn btn-outline btn-sm" style="align-self:flex-start;margin-top:4px;">Save preferences</button>
        </form>
      </div>

      <div class="panel-card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <div>
          <h2 style="margin:0 0 4px;font-size:1.05rem;">Account Security</h2>
          <p class="form-hint" style="margin:0;">End your authenticated session safely on this device.</p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" onclick="App.logout()">${Icons.logOut(14)} Log out</button>
      </div>

      ${renderAccountDeletionPanel(user)}
    </div>`;
}

function renderKycLinks(v) {
  const links = [];
  links.push(`<a href="/api/verifications/${v.id}/file/primary" target="_blank" class="btn btn-outline btn-sm">ID / Primary</a>`);
  if (v.has_profile_photo) links.push(`<a href="/api/verifications/${v.id}/file/profile_photo" target="_blank" class="btn btn-outline btn-sm">Photo</a>`);
  if (v.has_selfie) links.push(`<a href="/api/verifications/${v.id}/file/selfie" target="_blank" class="btn btn-outline btn-sm">Selfie</a>`);
  if (v.has_address_proof) links.push(`<a href="/api/verifications/${v.id}/file/address_proof" target="_blank" class="btn btn-outline btn-sm">Address</a>`);
  if (v.has_ownership_doc) links.push(`<a href="/api/verifications/${v.id}/file/ownership" target="_blank" class="btn btn-outline btn-sm">Ownership</a>`);
  if (v.has_authorization_doc) links.push(`<a href="/api/verifications/${v.id}/file/authorization" target="_blank" class="btn btn-outline btn-sm">Authorization</a>`);
  return `<div class="kyc-doc-links">${links.join('')}</div>`;
}

function renderVerificationStatusCallout(user) {
  const s = user.verification_status;
  if (s === 'verified') {
    return `<div class="callout callout-mint">${Icons.shieldCheck(18)}<div><strong>Identity Verified</strong> ${user.verified_at ? `(${formatDate(user.verified_at)})` : ''} — ${esc(user.verification_note || 'Approved by RentTrust Administration.')}</div></div>`;
  }
  if (s === 'pending_review') {
    return `<div class="callout callout-amber">${Icons.lock(18)}<div><strong>Pending Review</strong> — Your submitted documents are in the Admin verification queue. ${esc(user.verification_note || '')}</div></div>`;
  }
  if (s === 'rejected') {
    return `<div class="callout callout-crimson">${Icons.lock(18)}<div><strong>Verification Rejected</strong> — Reason: <strong>${esc(user.rejection_reason || user.verification_note || 'Please upload corrected documents.')}</strong> You can resubmit below.</div></div>`;
  }
  if (s === 'action_required') {
    return `<div class="callout callout-amber">${Icons.upload(18)}<div><strong>Action Required</strong> — ${esc(user.verification_note || 'Admin requested additional supporting documents.')} Please resubmit below.</div></div>`;
  }
  return `<div class="callout callout-crimson">${Icons.upload(18)}<div><strong>Not Verified</strong> — Complete your identity verification below to unlock verified trust features.</div></div>`;
}

// ============================================================
// TENANT DASHBOARD (11-Section Sidebar)
// ============================================================
Pages.dashboard = async function (section = 'verification') {
  if (!App.user) {
    return `
      <section class="section"><div class="container"><div class="empty-state">
        <h2 style="margin:0 0 8px;color:var(--ink-950);">Tenant Login Required</h2>
        <p style="margin:0 0 18px;">Sign in through Tenant Login to access bookings, verification, tenancy proof, reviews, and favourites.</p>
        <button type="button" class="btn btn-primary" onclick="App.openAuthModal('login', 'tenant')">Tenant Login</button>
      </div></div></section>`;
  }
  if (App.user.role !== 'tenant') {
    return `
      <section class="section"><div class="container"><div class="empty-state">
        <h2 style="margin:0 0 8px;color:var(--ink-950);">Tenant-Only Dashboard</h2>
        <p style="margin:0 0 18px;">You are signed in as <strong>${capFirst(App.user.role)}</strong>. Please open your own portal instead.</p>
        <a href="${App.user.role === 'owner' ? '#/owner' : '#/admin'}" class="btn btn-primary">Go to ${App.user.role === 'owner' ? 'Owner Portal' : 'Admin Portal'}</a>
      </div></div></section>`;
  }

  const data = await API.get('/api/tenant/dashboard');
  App.user = data.user;
  App.tenantBookings = data.bookings || [];
  App.paymentLookup = {};
  (data.payments || []).forEach((p) => { App.paymentLookup[p.id] = p; });
  const u = data.user;
  const active = section || 'bookings';
  const unread = data.unread_notifications || 0;
  const tenantPendingOrRejected = (data.payments || []).filter((p) => p.payment_status === 'pending' || (p.display_status || p.payment_status) === 'rejected').length;
  App.unreadNotifications = unread;

  const navItems = [
    ['find-home', 'Find Home', Icons.home(15), '#/browse', 0],
    ['bookings', 'My Bookings', Icons.calendar(15), '#/dashboard/bookings', 0],
    ['notifications', 'Notifications', Icons.bell(15), '#/dashboard/notifications', unread],
    ['tenancy-proof', 'Tenancy Proof', Icons.fileCheck(15), '#/dashboard/tenancy-proof', 0],
    ['reviews', 'Reviews & Ratings', Icons.star(14), '#/dashboard/reviews', 0],
    ['favourites', 'Favourites', Icons.heart(false, 15), '#/dashboard/favourites', 0],
    ['premium', 'Premium', Icons.crown(15), '#/dashboard/premium', 0],
    ['payments', 'Payments', Icons.creditCard(15), '#/dashboard/payments', tenantPendingOrRejected],
    ['verification', 'My Profile & Verification', Icons.shieldCheck(15), '#/dashboard/verification', 0],
    ['settings', 'Settings', Icons.settings(15), '#/dashboard/settings', 0],
  ];

  let bodyHtml = '';
  if (active === 'bookings') {
    const reqs = data.bookings || [];
    bodyHtml = `
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-label">Total Bookings</div><div class="stat-value">${reqs.length}</div></div>
        <div class="stat-card"><div class="stat-label">Confirmed</div><div class="stat-value">${reqs.filter((r) => r.status === 'approved').length}</div></div>
        <div class="stat-card"><div class="stat-label">Pending</div><div class="stat-value">${reqs.filter((r) => r.status === 'pending').length}</div></div>
        <div class="stat-card"><div class="stat-label">Saved Homes</div><div class="stat-value">${data.saved_properties.length}</div></div>
      </div>
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
          <h2 style="margin:0;font-size:1.15rem;">My Bookings &amp; History (${reqs.length})</h2>
          <a href="#/browse" class="btn btn-primary btn-sm">Find Home</a>
        </div>
        ${reqs.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Property</th><th>Type &amp; Date</th><th>Booking &amp; Visit Status</th><th>Payment</th><th>Owner Contact</th><th>Action</th></tr></thead>
            <tbody>${reqs.map((r) => {
              const lp = r.latest_payment;
              const lpSt = lp ? (lp.display_status || lp.payment_status) : '';
              const canReviewThis = u.verification_status === 'verified' && r.visit_status === 'visited' && !r.review_id;
              return `
              <tr>
                <td><a href="#/property/${r.property_id}" style="font-weight:700;">${esc(r.property_title)}</a>${r.verification_tier === 'verified' ? ` <span class="badge badge-available" style="font-size:0.62rem;padding:1px 5px;">${Icons.shieldCheck(9)} Verified</span>` : ''}<div class="form-hint">${esc(r.locality)} · ${esc(r.property_type)} · ${formatINR(r.rent_monthly)}/mo</div></td>
                <td>${capFirst(r.request_type)}<div class="form-hint">${esc(r.move_in_date || 'Flexible')} · ${r.duration_months} mo</div></td>
                <td>
                  <span class="badge ${badgeClassForStatus(r.status)}">${formatStatusLabel(r.status)}</span>
                  ${r.status === 'approved' && r.visit_status && r.visit_status !== 'none'
                    ? `<div style="margin-top:4px;"><span class="badge ${badgeClassForStatus(r.visit_status)}">${formatStatusLabel(r.visit_status)}</span></div>
                       ${r.visit_status === 'awaiting' ? `<div class="form-hint">Confirm by 10 AM IST (${esc(r.move_in_date)})</div>` : r.visit_status === 'missed' ? `<div class="form-hint" style="color:var(--red-700);">No review — cutoff passed</div>` : r.visit_status === 'not_visited' ? `<div class="form-hint" style="color:var(--red-700);">Reviews locked</div>` : ''}`
                    : ''}
                  ${(r.owner_note_clean || r.owner_note) ? `<div class="form-hint">${esc(r.owner_note_clean || r.owner_note)}</div>` : ''}
                </td>
                <td>${r.status !== 'approved'
                  ? `<span class="form-hint">—</span>`
                  : lp
                    ? `<span class="badge ${badgeClassForStatus(lpSt)}">${lpSt === 'paid' ? 'Payment Done' : formatStatusLabel(lpSt)}</span><div class="form-hint">${formatINR(lp.amount_inr)} · ${esc(lp.payment_method)}</div>${lpSt === 'pending' ? `<div class="form-hint">Waiting owner confirm</div>` : lpSt === 'rejected' && lp.decision_note ? `<div class="form-hint" style="color:var(--red-700);">${esc(lp.decision_note)}</div>` : ''}`
                    : `<span class="form-hint">Not paid yet</span>`}</td>
                <td>${r.owner_contact.unlocked ? `<strong>${esc(r.owner_name)}</strong><div class="form-hint">${esc(r.owner_contact.phone)}</div>` : `<span class="form-hint">${Icons.lock(12)} On approval</span>`}</td>
                <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${r.status === 'pending'
                    ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.cancelRequest(${r.id})">Cancel</button>`
                    : r.status === 'approved'
                      ? `${lp && lp.payment_status === 'pending'
                          ? `<a href="#/dashboard/payments" class="btn btn-outline btn-sm">Payment Pending</a>`
                          : lp && lpSt === 'rejected'
                            ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.openPayForBooking(${r.id}, true)">Remake Payment</button>`
                            : `<button type="button" class="btn btn-primary btn-sm" onclick="App.openPayForBooking(${r.id}, false)">Pay Owner</button>`}
                         ${canReviewThis ? `<a href="#/dashboard/reviews" class="btn btn-mint btn-sm">Review</a>` : ''}`
                      : `<a href="#/property/${r.property_id}" class="btn btn-outline btn-sm">Open</a>`}
                </div></td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>` : `<div class="empty-state">No bookings yet. <a href="#/browse" style="color:var(--crimson-600);font-weight:700;">Browse homes in Pune</a>.</div>`}
      </div>`;
  } else if (active === 'notifications') {
    bodyHtml = renderNotificationsPanel(data.notifications || [], unread);
  } else if (active === 'tenancy-proof') {
    const proofs = data.tenancy_proofs || [];
    const propChoices = data.bookings.filter((b) => b.status === 'approved');
    const flaggedProof = proofs.find((tp) => tp.status === 'action_required' || tp.status === 'rejected');
    bodyHtml = `
      ${flaggedProof ? `<div class="callout ${flaggedProof.status === 'rejected' ? 'callout-crimson' : 'callout-amber'}">${flaggedProof.status === 'rejected' ? Icons.lock(18) : Icons.upload(18)}<div><strong>${flaggedProof.status === 'rejected' ? 'Tenancy Proof Rejected' : 'Action Required on Tenancy Proof'}</strong> (${esc(flaggedProof.property_title)}) — ${esc(flaggedProof.rejection_reason || flaggedProof.admin_remarks || 'Please upload an updated tenancy proof.')} Please resubmit below.</div></div>` : ''}
      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.15rem;">Submit Tenancy Proof</h2>
        <p class="form-hint" style="margin:0 0 14px;">Upload your rental agreement, rent receipt, or move-in letter. Once verified by Admin, review access is enabled.</p>
        <form id="tenancy-proof-form" style="display:flex;flex-direction:column;gap:12px;max-width:600px;">
          <div class="form-grid-2">
            <div class="field">
              <label for="tp-prop">Property</label>
              <select id="tp-prop" name="property_id" class="select" required>
                ${propChoices.length > 0
                  ? propChoices.map((b) => `<option value="${b.property_id}" data-booking-id="${b.id}">${esc(b.property_title)} (${esc(b.locality)})</option>`).join('')
                  : `<option value="">No approved bookings yet</option>`}
              </select>
            </div>
            <div class="field">
              <label for="tp-type">Proof Type</label>
              <select id="tp-type" name="proof_type" class="select">
                <option value="rental_agreement">Rental / Leave &amp; License Agreement</option>
                <option value="rent_receipt">Rent Receipt</option>
                <option value="utility_bill">Utility Bill</option>
                <option value="move_in_letter">Move-in Confirmation Letter</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label for="tp-file">Document File (JPG, PNG, WebP, PDF, TXT · max 5 MB)</label>
            <input id="tp-file" name="proof_doc" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" required />
          </div>
          <div class="field">
            <label for="tp-notes">Notes (optional)</label>
            <input id="tp-notes" name="notes" class="input" placeholder="e.g., Agreement registered on 1 Jan 2027" />
          </div>
          <button type="submit" class="btn btn-primary btn-sm" style="align-self:flex-start;" ${propChoices.length === 0 ? 'disabled' : ''}>${Icons.upload(15)} Submit Tenancy Proof</button>
        </form>
      </div>
      <div class="panel-card">
        <h2 style="margin:0 0 12px;font-size:1.12rem;">Submitted Proofs (${proofs.length})</h2>
        ${proofs.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Property</th><th>Type &amp; File</th><th>Status</th><th>Remarks</th><th>Action</th></tr></thead>
            <tbody>${proofs.map((tp) => `
              <tr>
                <td><strong>${esc(tp.property_title)}</strong><div class="form-hint">${esc(tp.locality)}</div></td>
                <td>${esc(formatStatusLabel(tp.proof_type))}<div class="form-hint">${esc(tp.original_filename)}</div></td>
                <td><span class="badge ${badgeClassForStatus(tp.status)}">${formatStatusLabel(tp.status)}</span></td>
                <td>${esc(tp.rejection_reason || tp.admin_remarks || '—')}</td>
                <td><a href="/api/tenancy-proofs/${tp.id}/file" target="_blank" class="btn btn-outline btn-sm">View</a></td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No tenancy proofs uploaded yet.</p>`}
      </div>`;
  } else if (active === 'reviews') {
    const eligible = data.eligible_review_properties || [];
    const reviews = data.reviews || [];
    const profileVerified = u.verification_status === 'verified';
    const hasConfirmedVisit = (data.bookings || []).some((b) => b.visit_status === 'visited');
    bodyHtml = `
      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.15rem;">Submit a Review</h2>
        <p class="form-hint" style="margin:0 0 12px;">Both requirements below are <strong>mandatory</strong> to review a property or owner. New reviews undergo Admin moderation before publishing.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px;">
          <span class="badge ${profileVerified ? 'badge-available' : 'badge-unavailable'}">${profileVerified ? '✓' : '○'} 1. Verified Tenant Profile</span>
          <span class="badge ${hasConfirmedVisit ? 'badge-available' : 'badge-pending'}">${hasConfirmedVisit ? '✓' : '○'} 2. Owner-Confirmed Visit (by 10:00 AM IST on visit date)</span>
        </div>
        ${eligible.length > 0 ? `
          <form id="dash-review-form" style="display:flex;flex-direction:column;gap:11px;max-width:600px;">
            <div class="form-grid-2">
              <div class="field">
                <label>Property</label>
                <select name="property_id" class="select" required>
                  ${eligible.map((p) => `<option value="${p.id}">${esc(p.title)} (${esc(p.locality)})</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label>Review Target</label>
                <select name="target_type" class="select">
                  <option value="property">Property Review</option>
                  <option value="owner">Owner Review</option>
                </select>
              </div>
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label>Property / Primary Rating</label>
                <select name="rating" class="select">
                  <option value="5">5 ★ — Excellent</option>
                  <option value="4">4 ★ — Good</option>
                  <option value="3">3 ★ — Average</option>
                  <option value="2">2 ★ — Poor</option>
                  <option value="1">1 ★ — Very Poor</option>
                </select>
              </div>
              <div class="field">
                <label>Owner Rating <span class="form-hint">(optional)</span></label>
                <select name="owner_rating" class="select">
                  <option value="">Skip separate owner rating</option>
                  <option value="5">5 ★ — Excellent</option>
                  <option value="4">4 ★ — Good</option>
                  <option value="3">3 ★ — Average</option>
                  <option value="2">2 ★ — Poor</option>
                  <option value="1">1 ★ — Very Poor</option>
                </select>
              </div>
            </div>
            <div class="field"><label>Headline</label><input name="title" class="input" placeholder="e.g., Honest owner and accurate photos" required /></div>
            <div class="field"><label>Property / Stay Comment</label><textarea name="comment" class="textarea" placeholder="Share your experience..." required></textarea></div>
            <div class="field"><label>Owner Review <span class="form-hint">(optional)</span></label><input name="owner_review" class="input" placeholder="e.g., Quick handover and transparent rules" /></div>
            <button type="submit" class="btn btn-primary btn-sm" style="align-self:flex-start;">Submit for Moderation</button>
          </form>` : `<div class="callout callout-amber">${Icons.lock(16)}<span>${!profileVerified && !hasConfirmedVisit ? 'Complete both mandatory steps to unlock reviews: (1) verify your tenant profile in My Profile &amp; Verification, and (2) get the Owner to confirm you Visited by 10:00 AM IST on your selected visit date.' : !profileVerified ? 'Your visit is confirmed! Complete Identity Verification in <a href="#/dashboard/verification" style="font-weight:700;color:var(--crimson-600);">My Profile &amp; Verification</a> to unlock reviews.' : 'Your profile is verified, but no visit has been confirmed by the Owner yet. Reviews unlock only after the Owner confirms Visited by 10:00 AM IST on your selected visit date.'}</span></div>`}
      </div>
      <div class="panel-card">
        <h2 style="margin:0 0 12px;font-size:1.12rem;">My Reviews &amp; Ratings (${reviews.length})</h2>
        ${reviews.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Property</th><th>Target</th><th>Rating</th><th>Review</th><th>Moderation</th><th>Action</th></tr></thead>
            <tbody>${reviews.map((rv) => `
              <tr>
                <td><a href="#/property/${rv.property_id}" style="font-weight:700;">${esc(rv.property_title)}</a></td>
                <td>${capFirst(rv.target_type || 'property')}</td>
                <td style="color:#eab308;white-space:nowrap;">${'★'.repeat(rv.rating)}${'☆'.repeat(5 - rv.rating)}${rv.owner_rating ? `<div class="form-hint">Owner: ${rv.owner_rating}★</div>` : ''}</td>
                <td><strong>${esc(rv.title)}</strong><div class="form-hint">${esc(rv.comment)}</div>${rv.owner_review ? `<div class="form-hint"><strong>Owner:</strong> ${esc(rv.owner_review)}</div>` : ''}</td>
                <td><span class="badge ${badgeClassForStatus(rv.moderation_status)}">${formatStatusLabel(rv.moderation_status)}</span>${rv.admin_note ? `<div class="form-hint">${esc(rv.admin_note)}</div>` : ''}</td>
                <td><button type="button" class="btn btn-danger btn-sm" onclick="App.deleteReview(${rv.id})">Delete</button></td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No reviews submitted yet.</p>`}
      </div>`;
  } else if (active === 'favourites') {
    const saved = data.saved_properties || [];
    bodyHtml = `
      <div class="panel-card">
        <h2 style="margin:0 0 14px;font-size:1.15rem;">Favourites (${saved.length})</h2>
        ${saved.length > 0
          ? `<div class="listings-grid">${saved.map(renderPropertyCard).join('')}</div>`
          : `<div class="empty-state">Click the heart icon on any property to save it here. <a href="#/browse" style="color:var(--crimson-600);font-weight:700;">Browse homes</a></div>`}
      </div>`;
  } else if (active === 'premium') {
    bodyHtml = renderPlansPanel(data.plans || [], u.subscription_plan || 'standard', 'tenant', data.payments || []);
  } else if (active === 'payments') {
    bodyHtml = renderPaymentsPanel(data.payments || [], 'tenant', (data.bookings || []).filter((b) => b.status === 'approved'));
  } else if (active === 'settings') {
    bodyHtml = renderSettingsFullPanel(u);
  } else {
    // Default: My Profile & Verification
    const docs = data.verifications || [];
    bodyHtml = `
      ${renderVerificationStatusCallout(u)}
      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.15rem;">Tenant Identity &amp; Address Verification</h2>
        <p class="form-hint" style="margin:0 0 14px;">All files are stored privately and visible ONLY to you and authorised administrators. Full Aadhaar numbers are never stored or displayed publicly — enter a masked number or only the last 4 digits.</p>
        <form id="doc-upload-form" style="display:flex;flex-direction:column;gap:12px;">
          <input type="hidden" name="verification_kind" value="identity" />
          <div class="form-grid-3">
            <div class="field"><label>Full Legal Name</label><input name="legal_name" class="input" value="${esc(u.name)}" required /></div>
            <div class="field"><label>Registered Email</label><input class="input" value="${esc(u.email)}" disabled /></div>
            <div class="field"><label>Verified Mobile</label><input class="input" value="${esc(u.phone)}" disabled /></div>
          </div>
          <div class="form-grid-3">
            <div class="field"><label>Occupation</label><input name="occupation" class="input" value="${esc(u.occupation || '')}" placeholder="Student / Software Engineer" required /></div>
            <div class="field"><label>College / Company Name</label><input name="organization" class="input" value="${esc(u.organization || '')}" placeholder="e.g., MIT-WPU / TCS" required /></div>
            <div class="field"><label>Current Residential Address</label><input name="current_address" class="input" value="${esc(u.current_address || '')}" placeholder="Locality, Pune" required /></div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Government ID Type</label>
              <select name="doc_type" class="select">
                <option value="aadhaar">Aadhaar Card (Masked)</option>
                <option value="passport">Passport</option>
                <option value="driving_licence">Driving Licence</option>
                <option value="voter_id">Voter ID</option>
              </select>
            </div>
            <div class="field">
              <label>ID Number (masked &amp; encrypted)</label>
              <input name="doc_number" class="input" placeholder="Last 4 digits or masked, e.g., XXXX-4821" required />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field"><label>Government ID Document *</label><input name="gov_id_doc" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" required /></div>
            <div class="field"><label>Address Proof (where required)</label><input name="address_proof_doc" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" /></div>
          </div>
          <div class="form-grid-2">
            <div class="field"><label>Profile Photograph</label><input name="profile_photo" type="file" accept=".jpg,.jpeg,.png,.webp" class="input" /></div>
            <div class="field"><label>Selfie / Face Photograph</label><input name="selfie_photo" type="file" accept=".jpg,.jpeg,.png,.webp" class="input" /></div>
          </div>
          <button type="submit" class="btn btn-primary" style="align-self:flex-start;">${Icons.upload(15)} ${['action_required', 'rejected'].includes(u.verification_status) ? 'Resubmit Verification Request' : 'Submit Verification Request'}</button>
        </form>
      </div>
      <div class="panel-card">
        <h2 style="margin:0 0 12px;font-size:1.12rem;">Verification Submissions (${docs.length})</h2>
        ${docs.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Submitted</th><th>ID Type</th><th>Status</th><th>Admin Remarks / Reason</th><th>Files</th></tr></thead>
            <tbody>${docs.map((d) => `
              <tr>
                <td class="form-hint">${formatDate(d.submitted_at)}${d.reviewed_at ? `<br/>Reviewed: ${formatDate(d.reviewed_at)}` : ''}</td>
                <td><strong>${esc(formatStatusLabel(d.doc_type))}</strong><div class="form-hint">${esc(d.doc_number_masked)}</div></td>
                <td><span class="badge ${badgeClassForStatus(d.status)}">${formatStatusLabel(d.status)}</span></td>
                <td>${esc(d.rejection_reason || d.admin_remarks || '—')}</td>
                <td>${renderKycLinks(d)}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No verification submissions yet.</p>`}
      </div>`;
  }

  return `
    <div class="container">
      <div class="dash-shell">
        <aside class="dash-sidebar" aria-label="Tenant navigation">
          <div class="dash-sidebar-head">
            ${renderSidebarAvatar(u)}
            <div style="min-width:0;">
              <div style="font-weight:700;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(u.name)}</div>
              <span class="badge ${badgeClassForStatus(u.verification_status)}" style="font-size:0.66rem;padding:2px 7px;">${formatStatusLabel(u.verification_status)}</span>
            </div>
          </div>
          ${navItems.map(([key, label, icon, href, badge]) => `
            <a href="${href}" class="dash-nav-item ${active === key ? 'active' : ''}">
              ${icon}<span>${label}</span>${badge ? `<span class="dash-nav-badge">${badge}</span>` : ''}
            </a>`).join('')}
          <button type="button" class="dash-nav-item danger" onclick="App.logout()">${Icons.logOut(15)}<span>Logout</span></button>
        </aside>
        <div class="dash-content">${bodyHtml}</div>
      </div>
    </div>`;
};

// ============================================================
// OWNER DASHBOARD (12-Section Sidebar — NO Find Home!)
// ============================================================
Pages.owner = async function (section = 'dashboard') {
  if (!App.user) {
    return `
      <section class="section"><div class="container"><div class="empty-state">
        <h2 style="margin:0 0 8px;color:var(--ink-950);">Owner Login Required</h2>
        <p style="margin:0 0 18px;">Sign in through Owner Login to manage properties, bookings, tenants, and ownership verification.</p>
        <button type="button" class="btn btn-primary" onclick="App.openAuthModal('login', 'owner')">Owner Login</button>
      </div></div></section>`;
  }
  if (App.user.role !== 'owner') {
    return `
      <section class="section"><div class="container"><div class="empty-state">
        <h2 style="margin:0 0 8px;color:var(--ink-950);">Owner-Only Workspace</h2>
        <p style="margin:0 0 18px;">You are signed in as <strong>${capFirst(App.user.role)}</strong>. Only Property Owners can access this dashboard.</p>
        <a href="${App.user.role === 'tenant' ? '#/dashboard' : '#/admin'}" class="btn btn-primary">Go to ${App.user.role === 'tenant' ? 'Tenant Dashboard' : 'Admin Portal'}</a>
      </div></div></section>`;
  }

  const data = await API.get('/api/owner/dashboard');
  App.user = data.user;
  App.ownerProperties = data.properties || [];
  App.paymentLookup = {};
  (data.payments || []).forEach((p) => { App.paymentLookup[p.id] = p; });
  (data.incoming_payments || []).forEach((p) => { App.paymentLookup[p.id] = p; });
  const u = data.user;
  const active = section || 'dashboard';
  const unread = data.unread_notifications || 0;
  const pendingIncomingPay = (data.incoming_payments || []).filter((p) => p.payment_status === 'pending').length;
  App.unreadNotifications = unread;

  const navItems = [
    ['dashboard', 'Dashboard', Icons.layers(15), '#/owner/dashboard', 0],
    ['properties', 'My Properties', Icons.home(15), '#/owner/properties', 0],
    ['add-property', 'Add Property', Icons.plusCircle(15), '#/owner/add-property', 0],
    ['bookings', 'Booking Requests', Icons.calendar(15), '#/owner/bookings', data.stats.pending_requests],
    ['tenants', 'Tenant Management', Icons.usersCheck(15), '#/owner/tenants', 0],
    ['notifications', 'Notifications', Icons.bell(15), '#/owner/notifications', unread],
    ['reviews', 'Reviews & Ratings', Icons.star(14), '#/owner/reviews', 0],
    ['premium', 'Listing Fee (₹1,000)', Icons.crown(15), '#/owner/premium', 0],
    ['payments', 'Payments', Icons.creditCard(15), '#/owner/payments', pendingIncomingPay],
    ['verification', 'My Profile & Verification', Icons.shieldCheck(15), '#/owner/verification', 0],
    ['settings', 'Settings', Icons.settings(15), '#/owner/settings', 0],
  ];

  let bodyHtml = '';
  if (active === 'properties') {
    const props = data.properties || [];
    bodyHtml = `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
          <h2 style="margin:0;font-size:1.15rem;">My Properties (${props.length})</h2>
          <a href="#/owner/add-property" class="btn btn-primary btn-sm">+ Add Property (₹1,000 Fee)</a>
        </div>
        ${props.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Listing</th><th>Rent</th><th>Availability</th><th>Listing Tier</th><th>Listing Fee (₹1,000)</th><th>Actions</th></tr></thead>
            <tbody>${props.map((p) => {
              const lp = p.latest_listing_payment;
              const lpSt = lp ? (lp.display_status || lp.payment_status) : '';
              const locked = ['pending', 'rejected'].includes(p.verification_tier);
              return `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:12px;">
                    <img src="${esc(p.image_url)}" alt="${esc(p.title)}" style="width:62px;height:44px;object-fit:cover;border-radius:8px;" />
                    <div><a href="#/property/${p.id}" style="font-weight:700;">${esc(p.title)}</a><div class="form-hint">${esc(p.locality)} · ${esc(p.property_type)} · ${esc(p.furnishing)}</div></div>
                  </div>
                </td>
                <td><strong>${formatINR(p.rent_monthly)}</strong><div class="form-hint">Deposit ${formatINR(p.deposit)}</div></td>
                <td>${locked
                  ? `<span class="badge badge-unavailable" title="Goes live after Admin accepts">${esc(p.availability)}</span>`
                  : `<button type="button" class="badge ${badgeClassForStatus(p.availability)}" style="border:none;cursor:pointer;" onclick="App.toggleAvailability(${p.id}, '${p.availability === 'Available' ? 'Unavailable' : 'Available'}')">${esc(p.availability)} ↻</button>`}</td>
                <td>
                  <span class="badge ${badgeClassForStatus(p.verification_tier)}">${p.verification_tier === 'verified' ? `${Icons.shieldCheck(10)} Verified (Physical)` : formatStatusLabel(p.verification_tier)}</span>
                  ${p.verification_tier === 'sample' ? `<div><button type="button" class="btn btn-ghost btn-sm" style="padding:2px 6px;font-size:0.74rem;color:var(--crimson-600);" onclick="App.requestPropVerify(${p.id})">Request physical verify</button></div>` : ''}
                  ${p.verification_tier === 'rejected' && p.verification_note ? `<div class="form-hint" style="color:var(--red-700);">${esc(p.verification_note)}</div>` : ''}
                </td>
                <td>${lp
                  ? `<span class="badge ${badgeClassForStatus(lpSt)}">${lpSt === 'paid' ? 'Paid' : formatStatusLabel(lpSt)}</span><div class="form-hint">${esc(lp.receipt_number)}</div>`
                  : `<span class="form-hint">${['verified', 'sample'].includes(p.verification_tier) ? 'Approved' : '—'}</span>`}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${p.verification_tier === 'rejected' ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.openRemakeListingPaymentModal(${p.id})">Remake ₹1,000</button>` : ''}
                    <a href="#/property/${p.id}" class="btn btn-outline btn-sm">View</a>
                    <button type="button" class="btn btn-outline btn-sm" onclick="App.openEditPropertyModal(${p.id})">${Icons.edit(13)} Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" onclick="App.deleteProperty(${p.id})">Delete</button>
                  </div>
                </td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>` : `<div class="empty-state">No properties yet. <a href="#/owner/add-property" style="color:var(--crimson-600);font-weight:700;">Add your first listing</a>.</div>`}
      </div>`;
  } else if (active === 'add-property') {
    bodyHtml = `
      <div class="panel-card">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
          <span class="badge badge-crimson">Step 1 · Property Details</span>
          <span class="badge badge-neutral">Step 2 · Pay ₹1,000 Online Listing Fee to Admin</span>
        </div>
        <h2 style="margin:0 0 6px;font-size:1.2rem;">Add a New Pune Property</h2>
        <p class="form-hint" style="margin:0 0 14px;">There is no Standard/Premium subscription fee for Owners — pay a flat <strong>₹1,000 per property listing</strong> to Admin after filling details. Admin physically verifies your property and publishes it as <strong>Verified (Direct Booking)</strong> or <strong>Standard</strong>.</p>
        <form id="inline-new-prop-form" style="display:flex;flex-direction:column;gap:12px;">
          <div id="inline-prop-error" class="form-error hidden"></div>
          <div class="field"><label>Property Title</label><input name="title" class="input" placeholder="e.g., Paud Road Bright 2BHK" required /></div>
          <div class="form-grid-3">
            <div class="field"><label>Locality</label><select name="locality" class="select"><option>Kothrud</option><option>Karve Nagar</option><option>Warje</option></select></div>
            <div class="field"><label>Category</label><select name="category" class="select"><option>Homes</option><option>Rentals</option><option>Rooms</option></select></div>
            <div class="field"><label>Type</label><select name="property_type" class="select"><option>1RK</option><option>Room</option><option>Shared Room</option><option>PG</option><option>Studio</option><option selected>1BHK</option><option>2BHK</option><option>3BHK</option></select></div>
          </div>
          <div class="field"><label>Address / Landmark</label><input name="address" class="input" placeholder="Near Vanaz Metro, Kothrud, Pune" required /></div>
          <div class="form-grid-3">
            <div class="field"><label>Monthly Rent (₹)</label><input name="rent_monthly" type="number" min="1000" class="input" required /></div>
            <div class="field"><label>Deposit (₹)</label><input name="deposit" type="number" min="0" class="input" /></div>
            <div class="field"><label>Furnishing</label><select name="furnishing" class="select"><option>Unfurnished</option><option selected>Semi-furnished</option><option>Furnished</option></select></div>
          </div>
          <div class="form-grid-2">
            <div class="field"><label>Carpet Area (sq.ft)</label><input name="area_sqft" type="number" min="80" class="input" value="580" /></div>
            <div class="field"><label>Preferred Tenant</label><input name="preferred_tenant" class="input" value="Family / Working Professionals" /></div>
          </div>
          <div class="field"><label>Amenities (comma separated)</label><input name="amenities" class="input" placeholder="Lift, Balcony, Covered Parking, 24x7 Water" /></div>
          <div class="field"><label>Description</label><textarea name="description" class="textarea" required></textarea></div>
          <div class="field"><label>Property Photograph (JPG/PNG/WebP)</label><input name="image" type="file" accept=".jpg,.jpeg,.png,.webp" class="input" /></div>
          <div class="callout callout-mint" style="font-size:0.84rem;">
            ${Icons.shieldCheck(16)}<span>Next step: Pay <strong>₹1,000 online listing fee</strong> (demo UPI / Card / Net Banking) to Admin. Admin decides whether your listing goes live as <strong>Verified (Physically Inspected)</strong> or <strong>Standard</strong>.</span>
          </div>
          <button type="submit" class="btn btn-primary" style="align-self:flex-start;">Proceed to Listing Payment (₹1,000) →</button>
        </form>
      </div>`;
  } else if (active === 'bookings') {
    const reqs = data.incoming_requests || [];
    bodyHtml = `
      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.15rem;">Booking Requests &amp; Visit Confirmations (${reqs.length})</h2>
        <p class="form-hint" style="margin:0 0 14px;">Approving a <strong>tenancy</strong> booking automatically marks the property <strong>Unavailable</strong>. For approved visits, confirm <strong>Visited</strong> or <strong>Not Visited</strong> by <strong>10:00 AM IST</strong> on the selected visit date. After 10:00 AM IST, unconfirmed visits expire and the tenant cannot post reviews.</p>
        ${reqs.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Tenant</th><th>Property</th><th>Details &amp; Date</th><th>Status</th><th>Visit Confirmation (10 AM IST)</th></tr></thead>
            <tbody>${reqs.map((r) => `
              <tr>
                <td><strong>${esc(r.tenant_name)}</strong><div><span class="badge ${badgeClassForStatus(r.tenant_verification)}">${formatStatusLabel(r.tenant_verification)}</span></div><div class="form-hint">${esc(r.tenant_occupation || r.tenant_email)}</div></td>
                <td><a href="#/property/${r.property_id}" style="font-weight:600;">${esc(r.property_title)}</a><div class="form-hint">${esc(r.locality)}</div></td>
                <td style="max-width:250px;"><strong>${capFirst(r.request_type)}</strong> · ${esc(r.move_in_date || 'Flexible')} (${r.duration_months} mo)<div class="form-hint">${esc(r.message || 'No message')}</div></td>
                <td><span class="badge ${badgeClassForStatus(r.status)}">${formatStatusLabel(r.status)}</span>${(r.owner_note_clean || '') ? `<div class="form-hint">${esc(r.owner_note_clean)}</div>` : ''}</td>
                <td>${r.status === 'pending'
                  ? `<div style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="btn btn-mint btn-sm" onclick="App.decideRequest(${r.id}, 'approved')">Confirm</button><button type="button" class="btn btn-danger btn-sm" onclick="App.decideRequest(${r.id}, 'rejected')">Reject</button></div>`
                  : r.status === 'approved'
                    ? (r.visit_status === 'visited'
                      ? `<span class="badge badge-available">✓ Visited</span><div class="form-hint">Verified tenant can review</div>`
                      : r.visit_status === 'not_visited'
                        ? `<span class="badge badge-unavailable">Not Visited</span><div class="form-hint">Reviews locked</div>`
                        : r.visit_status === 'missed'
                          ? `<span class="badge badge-unavailable">Missed (10 AM Passed)</span><div class="form-hint">Deadline expired — no reviews</div>`
                          : r.visit_can_confirm
                            ? `<div style="display:flex;flex-direction:column;gap:5px;">
                                 <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                   <button type="button" class="btn btn-mint btn-sm" onclick="App.confirmVisit(${r.id}, 'visited')">Confirm Visited</button>
                                   <button type="button" class="btn btn-danger btn-sm" onclick="App.confirmVisit(${r.id}, 'not_visited')">Not Visited</button>
                                 </div>
                                 <div class="form-hint">Cutoff: ${esc(r.visit_deadline_label)}</div>
                               </div>`
                            : `<span class="badge badge-not_verified">${formatStatusLabel(r.visit_status)}</span>`)
                    : `<span class="form-hint">${esc(r.owner_note_clean || r.owner_note || 'Decided')}</span>`}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No booking requests yet.</p>`}
      </div>`;
  } else if (active === 'tenants') {
    const tenants = data.tenants || [];
    bodyHtml = `
      <div class="panel-card">
        <h2 style="margin:0 0 14px;font-size:1.15rem;">Tenant Management (${tenants.length})</h2>
        ${tenants.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Tenant</th><th>Contact</th><th>Property</th><th>Type</th><th>Identity</th><th>Tenancy Proof</th></tr></thead>
            <tbody>${tenants.map((t) => `
              <tr>
                <td><strong>${esc(t.tenant_name)}</strong><div class="form-hint">${esc(t.tenant_occupation || '')}</div></td>
                <td><div>${esc(t.tenant_phone)}</div><div class="form-hint">${esc(t.tenant_email)}</div></td>
                <td><a href="#/property/${t.property_id}" style="font-weight:600;">${esc(t.property_title)}</a></td>
                <td>${capFirst(t.request_type)}</td>
                <td><span class="badge ${badgeClassForStatus(t.tenant_verification)}">${formatStatusLabel(t.tenant_verification)}</span></td>
                <td><span class="badge ${badgeClassForStatus(t.proof_status || 'not_verified')}">${t.proof_status ? formatStatusLabel(t.proof_status) : 'Not Submitted'}</span></td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No confirmed tenants yet.</p>`}
      </div>`;
  } else if (active === 'notifications') {
    bodyHtml = renderNotificationsPanel(data.notifications || [], unread);
  } else if (active === 'reviews') {
    const reviews = data.reviews || [];
    bodyHtml = `
      <div class="panel-card">
        <h2 style="margin:0 0 14px;font-size:1.15rem;">Reviews &amp; Ratings (${reviews.length})</h2>
        ${reviews.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Property</th><th>Tenant</th><th>Target</th><th>Rating</th><th>Review</th><th>Status</th></tr></thead>
            <tbody>${reviews.map((r) => `
              <tr>
                <td><a href="#/property/${r.property_id}" style="font-weight:700;">${esc(r.property_title)}</a></td>
                <td>${esc(r.tenant_name)}</td>
                <td>${capFirst(r.target_type || 'property')}</td>
                <td style="color:#eab308;white-space:nowrap;">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}${r.owner_rating ? `<div class="form-hint">Owner: ${r.owner_rating}★</div>` : ''}</td>
                <td><strong>${esc(r.title)}</strong><div class="form-hint">${esc(r.comment)}</div>${r.owner_review ? `<div class="form-hint"><strong>Owner:</strong> ${esc(r.owner_review)}</div>` : ''}</td>
                <td><span class="badge ${badgeClassForStatus(r.moderation_status)}">${formatStatusLabel(r.moderation_status)}</span></td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No reviews on your properties yet.</p>`}
      </div>`;
  } else if (active === 'premium') {
    bodyHtml = `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
          <div>
            <h2 style="margin:0;font-size:1.2rem;">Owner Property Listing Fee — ₹1,000 / Property</h2>
            <p class="form-hint" style="margin:2px 0 0;">No monthly Standard or Premium subscription fee for Owners. Pay only <strong>₹1,000 per property</strong> when listing a home.</p>
          </div>
          <a href="#/owner/add-property" class="btn btn-primary btn-sm">+ Add Property (₹1,000)</a>
        </div>
        <div class="callout callout-mint" style="margin-bottom:16px;">
          ${Icons.shieldCheck(18)}
          <div><strong>How Admin assigns Standard vs Verified (Premium):</strong> After you submit property details and pay the ₹1,000 online listing fee to Admin, Admin reviews your listing and conducts a physical inspection. Admin then publishes your home as <strong>Verified (Physically Inspected / Direct Booking)</strong> or <strong>Standard</strong>.</div>
        </div>
        <div class="plans-grid">
          <div class="plan-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <h3 style="margin:0;font-family:var(--font-display);">Standard Listing</h3>
              <span class="badge badge-sample">Assigned by Admin</span>
            </div>
            <div class="plan-price">₹1,000 <span style="font-size:0.85rem;font-weight:500;color:var(--ink-500);">/ property listing</span></div>
            <ul class="plan-features">
              <li>Published live in RentTrust browse after Admin approval</li>
              <li>Tenants can schedule visits and send booking requests</li>
              <li>No separate monthly owner subscription needed</li>
              <li>Eligible to request physical verification upgrade anytime</li>
            </ul>
          </div>
          <div class="plan-card featured">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <h3 style="margin:0;font-family:var(--font-display);">Verified (Physical / Premium)</h3>
              <span class="badge badge-available">${Icons.shieldCheck(11)} Physically Verified</span>
            </div>
            <div class="plan-price">₹1,000 <span style="font-size:0.85rem;font-weight:500;color:var(--ink-500);">/ property listing</span></div>
            <ul class="plan-features">
              <li>No extra fee — unlocked when Admin physically inspects the home</li>
              <li>Displays <strong>Physically Verified (Premium)</strong> badge to tenants</li>
              <li>Shows extra inspection details &amp; Admin verification note</li>
              <li><strong>Direct Booking enabled</strong> for verified tenants</li>
              <li>Both Owner &amp; Admin oversee verified-property payments</li>
            </ul>
          </div>
        </div>
      </div>`;
  } else if (active === 'payments') {
    const incoming = data.incoming_payments || [];
    bodyHtml = `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
          <div>
            <h2 style="margin:0;font-size:1.15rem;">Incoming Tenant Payments (${incoming.length})</h2>
            <p class="form-hint" style="margin:2px 0 0;">Review Cash &amp; Online payments from tenants. Accepting marks <strong>Payment Done</strong>; rejecting lets the tenant remake the payment.</p>
          </div>
          ${pendingIncomingPay > 0 ? `<span class="badge badge-pending">${pendingIncomingPay} Pending</span>` : ''}
        </div>
        ${incoming.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Tenant</th><th>Property</th><th>Amount &amp; Method</th><th>Status</th><th>Decision</th></tr></thead>
            <tbody>${incoming.map((p) => {
              const st = p.display_status || p.payment_status;
              return `
                <tr>
                  <td><strong>${esc(p.tenant_name)}</strong><div class="form-hint">${esc(p.tenant_phone || p.tenant_email)}</div></td>
                  <td><strong>${esc(p.property_title)}</strong>${p.is_verified_property ? ` <span class="badge badge-available" style="font-size:0.62rem;padding:1px 5px;">${Icons.shieldCheck(9)} Verified</span>` : ''}<div class="form-hint">${esc(p.receipt_number)}</div></td>
                  <td><strong>${formatINR(p.amount_inr)}</strong><div class="form-hint">${esc(p.payment_method)}</div></td>
                  <td><span class="badge ${badgeClassForStatus(st)}">${st === 'paid' ? 'Payment Done' : formatStatusLabel(st)}</span>${p.decision_note ? `<div class="form-hint" style="${st === 'rejected' ? 'color:var(--red-700);' : ''}">${esc(p.decision_note)}</div>` : ''}</td>
                  <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${p.payment_status === 'pending'
                      ? `<button type="button" class="btn btn-mint btn-sm" onclick="App.decideOwnerPayment(${p.id}, 'accept')">Accept Payment</button>
                         <button type="button" class="btn btn-danger btn-sm" onclick="App.decideOwnerPayment(${p.id}, 'reject')">Reject Payment</button>`
                      : `<button type="button" class="btn btn-outline btn-sm" onclick="App.openReceiptModalById(${p.id})">Receipt</button>`}
                  </div></td>
                </tr>`;
            }).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No tenant payments received yet.</p>`}
      </div>
      ${renderPaymentsPanel(data.payments || [], 'owner')}`;
  } else if (active === 'settings') {
    bodyHtml = renderSettingsFullPanel(u);
  } else if (active === 'verification') {
    const verifs = data.verifications || [];
    bodyHtml = `
      ${renderVerificationStatusCallout(u)}
      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.15rem;">1. Owner Identity Verification</h2>
        <p class="form-hint" style="margin:0 0 14px;">Verify your personal identity separately from property ownership documents. Masked ID numbers only — never stored raw for Aadhaar.</p>
        <form id="doc-upload-form" style="display:flex;flex-direction:column;gap:12px;">
          <input type="hidden" name="verification_kind" value="identity" />
          <div class="form-grid-3">
            <div class="field"><label>Full Legal Name</label><input name="legal_name" class="input" value="${esc(u.name)}" required /></div>
            <div class="field"><label>Government ID Type</label><select name="doc_type" class="select"><option value="aadhaar">Aadhaar Card (Masked)</option><option value="passport">Passport</option><option value="driving_licence">Driving Licence</option><option value="voter_id">Voter ID</option></select></div>
            <div class="field"><label>ID Number (masked &amp; encrypted)</label><input name="doc_number" class="input" placeholder="Last 4 digits / masked" required /></div>
          </div>
          <div class="field"><label>Current Residential Address</label><input name="current_address" class="input" value="${esc(u.current_address || '')}" required /></div>
          <div class="form-grid-2">
            <div class="field"><label>Government ID Document *</label><input name="gov_id_doc" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" required /></div>
            <div class="field"><label>Address Proof</label><input name="address_proof_doc" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" /></div>
          </div>
          <div class="form-grid-2">
            <div class="field"><label>Profile Photograph</label><input name="profile_photo" type="file" accept=".jpg,.jpeg,.png,.webp" class="input" /></div>
            <div class="field"><label>Selfie / Face Photograph</label><input name="selfie_photo" type="file" accept=".jpg,.jpeg,.png,.webp" class="input" /></div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" style="align-self:flex-start;">${['action_required', 'rejected'].includes(u.verification_status) ? 'Resubmit Identity Verification' : 'Submit Identity Verification'}</button>
        </form>
      </div>
      <div class="panel-card">
        <h2 style="margin:0 0 6px;font-size:1.15rem;">2. Property Ownership Proof (Separate)</h2>
        <p class="form-hint" style="margin:0 0 14px;">Submit ownership proof (Index II / Sale Deed / Tax Receipt) and optional authorization letter if acting on behalf of another person.</p>
        <form id="ownership-upload-form" style="display:flex;flex-direction:column;gap:12px;">
          <input type="hidden" name="verification_kind" value="ownership" />
          <input type="hidden" name="doc_type" value="ownership_proof" />
          <div class="form-grid-2">
            <div class="field">
              <label>Property</label>
              <select name="property_id" class="select">
                <option value="">General / Select listing</option>
                ${(data.properties || []).map((p) => `<option value="${p.id}">${esc(p.title)} (${esc(p.locality)})</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Property Address *</label><input name="property_address" class="input" placeholder="Full Pune property address" required /></div>
          </div>
          <div class="form-grid-2">
            <div class="field"><label>Ownership Supporting Document *</label><input name="ownership_doc" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" required /></div>
            <div class="field"><label>Authorization Document (if acting on behalf of another)</label><input name="authorization_doc" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt" class="input" /></div>
          </div>
          <button type="submit" class="btn btn-outline btn-sm" style="align-self:flex-start;">Submit Ownership Proof</button>
        </form>
      </div>
      <div class="panel-card">
        <h2 style="margin:0 0 12px;font-size:1.12rem;">Verification History (${verifs.length})</h2>
        ${verifs.length > 0 ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Kind</th><th>Document</th><th>Status</th><th>Remarks / Reason</th><th>Files</th></tr></thead>
            <tbody>${verifs.map((v) => `
              <tr>
                <td><span class="badge badge-neutral">${capFirst(v.verification_kind)}</span></td>
                <td>${esc(formatStatusLabel(v.doc_type))}<div class="form-hint">${esc(v.property_title || v.property_address || v.doc_number_masked)}</div></td>
                <td><span class="badge ${badgeClassForStatus(v.status)}">${formatStatusLabel(v.status)}</span></td>
                <td>${esc(v.rejection_reason || v.admin_remarks || '—')}</td>
                <td>${renderKycLinks(v)}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<p class="section-sub">No verification submissions yet.</p>`}
      </div>`;
  } else {
    // Default Owner Dashboard overview
    bodyHtml = `
      ${renderVerificationStatusCallout(u)}
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-label">Total Listings</div><div class="stat-value">${data.stats.total_listings}</div></div>
        <div class="stat-card"><div class="stat-label">Verified Listings</div><div class="stat-value">${data.stats.verified_listings}</div></div>
        <div class="stat-card"><div class="stat-label">Pending Bookings</div><div class="stat-value">${data.stats.pending_requests}</div></div>
        <div class="stat-card"><div class="stat-label">Confirmed Tenants</div><div class="stat-value">${data.stats.approved_requests}</div></div>
      </div>
      <div class="panel-card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <div>
          <h2 style="margin:0 0 4px;font-size:1.15rem;">Owner Quick Actions</h2>
          <p class="form-hint" style="margin:0;">Manage listings, approve tenants, and keep identity &amp; ownership proofs verified.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="#/owner/add-property" class="btn btn-primary btn-sm">+ Add Property</a>
          <a href="#/owner/bookings" class="btn btn-outline btn-sm">Review Bookings (${data.stats.pending_requests})</a>
          <a href="#/owner/verification" class="btn btn-outline btn-sm">Verification</a>
        </div>
      </div>`;
  }

  return `
    <div class="container">
      <div class="dash-shell">
        <aside class="dash-sidebar" aria-label="Owner navigation">
          <div class="dash-sidebar-head">
            ${renderSidebarAvatar(u)}
            <div style="min-width:0;">
              <div style="font-weight:700;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(u.name)}</div>
              <span class="badge ${badgeClassForStatus(u.verification_status)}" style="font-size:0.66rem;padding:2px 7px;">Owner · ${formatStatusLabel(u.verification_status)}</span>
            </div>
          </div>
          ${navItems.map(([key, label, icon, href, badge]) => `
            <a href="${href}" class="dash-nav-item ${active === key ? 'active' : ''}">
              ${icon}<span>${label}</span>${badge ? `<span class="dash-nav-badge">${badge}</span>` : ''}
            </a>`).join('')}
          <button type="button" class="dash-nav-item danger" onclick="App.logout()">${Icons.logOut(15)}<span>Logout</span></button>
        </aside>
        <div class="dash-content">${bodyHtml}</div>
      </div>
    </div>`;
};

// ============================================================
// ADMIN PORTAL (Complete Verification Request Management)
// ============================================================
Pages.admin = async function () {
  if (!App.user || App.user.role !== 'admin') {
    return `
      <section class="section"><div class="container"><div class="empty-state">
        <div style="margin-bottom:12px;color:var(--crimson-600);">${Icons.lock(28)}</div>
        <h2 style="margin:0 0 8px;color:var(--ink-950);">Authorised Administrators Only</h2>
        <p style="margin:0 0 18px;">Separate protected login for RentTrust administrators. No public sign-up.</p>
        <button type="button" class="btn btn-primary" onclick="App.openAdminLoginModal()">${Icons.lock(14)} Admin Login</button>
      </div></div></section>`;
  }

  const data = await API.get('/api/admin/overview');
  const { stats, tenant_verifications: tVerifs, owner_verifications: oVerifs, tenancy_proofs: proofs, properties, bookings, users, reviews, payments, audit_logs: logs } = data;
  const activeTab = App.adminTab || 'tenant-verifs';
  const docFilter = App.adminDocFilter || 'all';
  const propFilter = App.adminPropFilter || 'all';
  const payFilter = App.adminPayFilter || 'all';
  App.paymentLookup = {};
  (payments || []).forEach((p) => { App.paymentLookup[p.id] = p; });

  const filterList = (list) => (docFilter === 'all' ? list : list.filter((d) => d.status === docFilter));
  const filteredProps = propFilter === 'all' ? properties : properties.filter((p) => p.verification_tier === propFilter);
  const filteredPayments = (payments || []).filter((p) => {
    if (payFilter === 'pending') return p.payment_status === 'pending';
    if (payFilter === 'listing_fee') return p.is_listing_fee;
    if (payFilter === 'premium') return p.is_premium;
    if (payFilter === 'booking') return p.is_booking_payment;
    if (payFilter === 'verified_property') return p.is_verified_property;
    return true;
  });

  const renderVerifTable = (rows) => `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
      ${['all', 'pending_review', 'verified', 'rejected', 'action_required'].map((s) => `
        <button type="button" class="filter-pill ${docFilter === s ? 'active' : ''}" onclick="App.setAdminFilter('docs', '${s}')">${s === 'all' ? 'All' : formatStatusLabel(s)}</button>
      `).join('')}
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Applicant &amp; Profile</th><th>Kind &amp; Document</th><th>Status</th><th>Preview Files</th><th>Admin Decision</th></tr></thead>
      <tbody>${filterList(rows).length > 0 ? filterList(rows).map((d) => `
        <tr>
          <td>
            <strong>${esc(d.legal_name || d.user_name)}</strong>
            <div class="form-hint">${esc(d.user_email)} · ${esc(d.user_phone)}</div>
            <div class="form-hint">${esc(d.occupation || '')}${d.organization ? ` @ ${esc(d.organization)}` : ''}</div>
            ${d.current_address ? `<div class="form-hint">${esc(d.current_address)}</div>` : ''}
          </td>
          <td>
            <span class="badge badge-neutral" style="margin-bottom:4px;">${capFirst(d.verification_kind)}</span>
            <div><strong>${esc(formatStatusLabel(d.doc_type))}</strong></div>
            <div class="form-hint">${esc(d.doc_number_masked || '')}</div>
            ${d.property_address ? `<div class="form-hint">Prop: ${esc(d.property_address)}</div>` : ''}
          </td>
          <td>
            <span class="badge ${badgeClassForStatus(d.status)}">${formatStatusLabel(d.status)}</span>
            ${d.rejection_reason ? `<div class="form-hint" style="color:var(--red-700);">Reason: ${esc(d.rejection_reason)}</div>` : ''}
            ${d.admin_remarks ? `<div class="form-hint">${esc(d.admin_remarks)}</div>` : ''}
            ${d.reviewer_name ? `<div class="form-hint">By ${esc(d.reviewer_name)} (${formatDate(d.reviewed_at)})</div>` : ''}
          </td>
          <td>${renderKycLinks(d)}</td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-mint btn-sm" onclick="App.reviewDoc(${d.id}, 'verified')">Approve Verification</button>
              <button type="button" class="btn btn-danger btn-sm" onclick="App.reviewDoc(${d.id}, 'rejected')">Reject Verification</button>
              <button type="button" class="btn btn-outline btn-sm" onclick="App.reviewDoc(${d.id}, 'action_required')">Request Docs</button>
            </div>
          </td>
        </tr>`).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--ink-500);padding:26px;">No verification requests match this filter.</td></tr>`}
      </tbody>
    </table></div>`;

  return `
    <section class="page-header">
      <div class="container" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
        <div>
          <p class="eyebrow">Restricted Portal</p>
          <h1 class="section-heading">RentTrust Administration</h1>
          <p class="section-sub">Manage Tenant/Owner verifications, ownership proofs, tenancy proofs, property listings, reviews, bookings, and audit logs.</p>
        </div>
        <span class="badge badge-crimson" style="padding:7px 14px;">${Icons.lock(13)} Admin: ${esc(App.user.name)}</span>
      </div>
    </section>

    <section class="section" style="padding-top:26px;">
      <div class="container">
        <div class="stats-grid" style="margin-bottom:24px;">
          <div class="stat-card"><div class="stat-label">Pending Tenant KYC</div><div class="stat-value" style="color:${stats.pending_tenant_verifications ? 'var(--amber-700)' : 'var(--ink-950)'};">${stats.pending_tenant_verifications}</div></div>
          <div class="stat-card"><div class="stat-label">Pending Owner Docs</div><div class="stat-value" style="color:${stats.pending_owner_verifications ? 'var(--amber-700)' : 'var(--ink-950)'};">${stats.pending_owner_verifications}</div></div>
          <div class="stat-card"><div class="stat-label">Pending Properties</div><div class="stat-value">${stats.pending_properties}</div></div>
          <div class="stat-card"><div class="stat-label">Pending Payments</div><div class="stat-value" style="color:${stats.pending_payments ? 'var(--amber-700)' : 'var(--ink-950)'};">${stats.pending_payments || 0}</div></div>
        </div>

        <div class="tabs">
          <button type="button" class="tab-btn ${activeTab === 'tenant-verifs' ? 'active' : ''}" onclick="App.setAdminTab('tenant-verifs')">Tenant Verifications (${stats.pending_tenant_verifications})</button>
          <button type="button" class="tab-btn ${activeTab === 'owner-verifs' ? 'active' : ''}" onclick="App.setAdminTab('owner-verifs')">Owner Verifications (${stats.pending_owner_verifications})</button>
          <button type="button" class="tab-btn ${activeTab === 'proofs' ? 'active' : ''}" onclick="App.setAdminTab('proofs')">Tenancy Proofs (${stats.pending_proofs})</button>
          <button type="button" class="tab-btn ${activeTab === 'props' ? 'active' : ''}" onclick="App.setAdminTab('props')">Properties (${properties.length})</button>
          <button type="button" class="tab-btn ${activeTab === 'reviews' ? 'active' : ''}" onclick="App.setAdminTab('reviews')">Reviews (${reviews.length})</button>
          <button type="button" class="tab-btn ${activeTab === 'bookings' ? 'active' : ''}" onclick="App.setAdminTab('bookings')">Bookings (${bookings.length})</button>
          <button type="button" class="tab-btn ${activeTab === 'payments' ? 'active' : ''}" onclick="App.setAdminTab('payments')">Payments (${stats.pending_payments ? `${stats.pending_payments} pending / ` : ''}${payments.length})</button>
          <button type="button" class="tab-btn ${activeTab === 'users' ? 'active' : ''}" onclick="App.setAdminTab('users')">Users (${users.length})</button>
          <button type="button" class="tab-btn ${activeTab === 'audit' ? 'active' : ''}" onclick="App.setAdminTab('audit')">Audit Log (${logs.length})</button>
        </div>

        ${activeTab === 'tenant-verifs' ? renderVerifTable(tVerifs) : ''}
        ${activeTab === 'owner-verifs' ? renderVerifTable(oVerifs) : ''}

        ${activeTab === 'proofs' ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Tenant</th><th>Property</th><th>Proof</th><th>Status</th><th>Decision</th></tr></thead>
            <tbody>${proofs.map((tp) => `
              <tr>
                <td><strong>${esc(tp.tenant_name)}</strong><div class="form-hint">${esc(tp.tenant_email)}</div></td>
                <td><strong>${esc(tp.property_title)}</strong><div class="form-hint">${esc(tp.locality)}</div></td>
                <td>${esc(formatStatusLabel(tp.proof_type))}<div class="form-hint">${esc(tp.original_filename)}</div><a href="/api/tenancy-proofs/${tp.id}/file" target="_blank" class="btn btn-outline btn-sm" style="margin-top:4px;">Preview</a></td>
                <td><span class="badge ${badgeClassForStatus(tp.status)}">${formatStatusLabel(tp.status)}</span><div class="form-hint">${esc(tp.rejection_reason || tp.admin_remarks || '')}</div></td>
                <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-mint btn-sm" onclick="App.reviewTenancyProof(${tp.id}, 'verified')">Verify</button>
                  <button type="button" class="btn btn-danger btn-sm" onclick="App.reviewTenancyProof(${tp.id}, 'rejected')">Reject</button>
                  <button type="button" class="btn btn-outline btn-sm" onclick="App.reviewTenancyProof(${tp.id}, 'action_required')">Request Docs</button>
                </div></td>
              </tr>`).join('')}</tbody>
          </table></div>` : ''}

        ${activeTab === 'props' ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
            ${[
              ['all', 'All'],
              ['pending', 'Pending'],
              ['verified', 'Verified (Physical)'],
              ['sample', 'Standard'],
              ['rejected', 'Rejected'],
            ].map(([s, lbl]) => `<button type="button" class="filter-pill ${propFilter === s ? 'active' : ''}" onclick="App.setAdminFilter('props', '${s}')">${lbl}</button>`).join('')}
          </div>
          <div class="table-wrap"><table>
            <thead><tr><th>Property</th><th>Owner</th><th>Rent</th><th>Listing Fee (₹1,000)</th><th>Tier &amp; Status</th><th>Admin Action</th></tr></thead>
            <tbody>${filteredProps.map((p) => {
              const lp = p.latest_listing_payment;
              const lpSt = lp ? (lp.display_status || lp.payment_status) : '';
              return `
              <tr>
                <td><a href="#/property/${p.id}" style="font-weight:700;">${esc(p.title)}</a><div class="form-hint">${esc(p.locality)} · ${esc(p.property_type)}</div></td>
                <td>${esc(p.owner_name)}<div class="form-hint">${esc(p.owner_email)}</div></td>
                <td>${formatINR(p.rent_monthly)}</td>
                <td>${lp
                  ? `<span class="badge ${badgeClassForStatus(lpSt)}">${lpSt === 'paid' ? 'Paid' : formatStatusLabel(lpSt)}</span><div class="form-hint">${esc(lp.payment_method)} · ${esc(lp.receipt_number)}</div>`
                  : `<span class="form-hint">${['verified', 'sample'].includes(p.verification_tier) ? 'Seeded / Approved' : '—'}</span>`}</td>
                <td>
                  <span class="badge ${badgeClassForStatus(p.verification_tier)}">${p.verification_tier === 'verified' ? `${Icons.shieldCheck(10)} Verified (Physical)` : formatStatusLabel(p.verification_tier)}</span>
                  <div class="form-hint">${esc(p.availability)}</div>
                </td>
                <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${p.verification_tier !== 'verified' ? `<button type="button" class="btn btn-mint btn-sm" onclick="App.verifyProperty(${p.id}, 'verified')">Accept as Verified</button>` : ''}
                  ${p.verification_tier !== 'sample' ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.verifyProperty(${p.id}, 'sample')">Accept as Standard</button>` : ''}
                  ${p.verification_tier !== 'rejected' ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.verifyProperty(${p.id}, 'rejected')">Reject</button>` : ''}
                </div></td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>` : ''}

        ${activeTab === 'reviews' ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Property</th><th>Tenant</th><th>Rating</th><th>Review</th><th>Status</th><th>Moderation</th></tr></thead>
            <tbody>${reviews.map((r) => `
              <tr>
                <td><strong>${esc(r.property_title)}</strong></td>
                <td>${esc(r.tenant_name)}<div class="form-hint">${capFirst(r.target_type || 'property')}</div></td>
                <td style="color:#eab308;white-space:nowrap;">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}${r.owner_rating ? `<div class="form-hint">Owner: ${r.owner_rating}★</div>` : ''}</td>
                <td><strong>${esc(r.title)}</strong><div class="form-hint">${esc(r.comment)}</div>${r.owner_review ? `<div class="form-hint"><strong>Owner:</strong> ${esc(r.owner_review)}</div>` : ''}</td>
                <td><span class="badge ${badgeClassForStatus(r.moderation_status)}">${formatStatusLabel(r.moderation_status)}</span></td>
                <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${r.moderation_status !== 'published' ? `<button type="button" class="btn btn-mint btn-sm" onclick="App.moderateReview(${r.id}, 'published')">Publish</button>` : ''}
                  ${r.moderation_status !== 'rejected' ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.moderateReview(${r.id}, 'rejected')">Reject</button>` : ''}
                  <button type="button" class="btn btn-danger btn-sm" onclick="App.deleteReview(${r.id})">Remove</button>
                </div></td>
              </tr>`).join('')}</tbody>
          </table></div>` : ''}

        ${activeTab === 'bookings' ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Property</th><th>Tenant</th><th>Owner</th><th>Type</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>${bookings.map((b) => `
              <tr>
                <td><strong>${esc(b.property_title)}</strong><div class="form-hint">${esc(b.locality)}</div></td>
                <td>${esc(b.tenant_name)}</td><td>${esc(b.owner_name)}</td>
                <td>${capFirst(b.request_type)}</td>
                <td><span class="badge ${badgeClassForStatus(b.status)}">${formatStatusLabel(b.status)}</span></td>
                <td class="form-hint">${formatDate(b.created_at)}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : ''}

        ${activeTab === 'payments' ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
            ${[
              ['all', 'All'],
              ['pending', 'Pending'],
              ['listing_fee', 'Listing Fee (₹1,000)'],
              ['booking', 'Tenant → Owner'],
              ['verified_property', 'Verified Property'],
              ['premium', 'Tenant Premium'],
            ].map(([val, lbl]) => `<button type="button" class="filter-pill ${payFilter === val ? 'active' : ''}" onclick="App.setAdminFilter('payments', '${val}')">${lbl}</button>`).join('')}
          </div>
          <div class="table-wrap"><table>
            <thead><tr><th>Payer &amp; Recipient</th><th>Type &amp; Receipt</th><th>Amount &amp; Method</th><th>Status</th><th>Date</th><th>Admin Decision</th></tr></thead>
            <tbody>${filteredPayments.length > 0 ? filteredPayments.map((p) => {
              const st = p.display_status || p.payment_status;
              const typeBadge = p.is_listing_fee
                ? '<span class="badge badge-crimson" style="font-size:0.64rem;padding:2px 6px;">Listing Fee → Admin</span>'
                : p.is_premium
                  ? '<span class="badge badge-crimson" style="font-size:0.64rem;padding:2px 6px;">Tenant Premium</span>'
                  : p.is_verified_property
                    ? '<span class="badge badge-available" style="font-size:0.64rem;padding:2px 6px;">Verified Property</span>'
                    : p.is_booking_payment
                      ? '<span class="badge badge-neutral" style="font-size:0.64rem;padding:2px 6px;">Tenant → Owner</span>'
                      : '<span class="badge badge-neutral" style="font-size:0.64rem;padding:2px 6px;">Plan</span>';
              return `
                <tr>
                  <td>
                    <strong>${esc(p.user_name)}</strong> <span class="form-hint">(${capFirst(p.user_role)})</span>
                    <div class="form-hint">${esc(p.user_email)}</div>
                    <div class="form-hint">To: <strong>${p.is_premium || p.is_listing_fee ? 'Admin (RentTrust)' : esc(p.owner_name || 'Owner')}</strong>${p.property_title ? ` · ${esc(p.property_title)}` : ''}</div>
                  </td>
                  <td>${typeBadge}<div><strong>${esc(p.receipt_number)}</strong></div><div class="form-hint">${esc(p.transaction_ref)}</div></td>
                  <td><strong>${formatINR(p.amount_inr)}</strong><div class="form-hint">${esc(p.payment_method || '—')}</div></td>
                  <td><span class="badge ${badgeClassForStatus(st)}">${st === 'paid' ? 'Payment Done' : formatStatusLabel(st)}</span>${p.decision_note ? `<div class="form-hint" style="${st === 'rejected' ? 'color:var(--red-700);' : ''}">${esc(p.decision_note)}</div>` : ''}</td>
                  <td class="form-hint" style="white-space:nowrap;">${formatDate(p.created_at)}</td>
                  <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${p.payment_status === 'pending'
                      ? (p.is_listing_fee
                        ? `<button type="button" class="btn btn-mint btn-sm" onclick="App.decideAdminPayment(${p.id}, 'accept', 'verified')">Accept · Verified</button>
                           <button type="button" class="btn btn-outline btn-sm" onclick="App.decideAdminPayment(${p.id}, 'accept', 'sample')">Accept · Standard</button>
                           <button type="button" class="btn btn-danger btn-sm" onclick="App.decideAdminPayment(${p.id}, 'reject')">Reject</button>`
                        : `<button type="button" class="btn btn-mint btn-sm" onclick="App.decideAdminPayment(${p.id}, 'accept')">Accept Payment</button>
                           <button type="button" class="btn btn-danger btn-sm" onclick="App.decideAdminPayment(${p.id}, 'reject')">Reject Payment</button>`)
                      : `<button type="button" class="btn btn-outline btn-sm" onclick="App.openReceiptModalById(${p.id})">Receipt</button>`}
                  </div></td>
                </tr>`;
            }).join('') : `<tr><td colspan="6" style="text-align:center;color:var(--ink-500);padding:26px;">No payments match this filter.</td></tr>`}</tbody>
          </table></div>` : ''}

        ${activeTab === 'users' ? `
          <div class="table-wrap"><table>
            <thead><tr><th>User</th><th>Role</th><th>Contact Verified</th><th>Identity KYC</th><th>Plan</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>${users.map((u) => `
              <tr>
                <td><strong>${esc(u.name)}</strong><div class="form-hint">${esc(u.email)} · ${esc(u.phone)}</div></td>
                <td><span class="badge badge-neutral">${capFirst(u.role)}</span></td>
                <td><span class="form-hint">Email: ${u.email_verified ? '✓' : '✗'} · Mobile: ${u.phone_verified ? '✓' : '✗'}</span></td>
                <td><span class="badge ${badgeClassForStatus(u.verification_status)}">${formatStatusLabel(u.verification_status)}</span></td>
                <td>${capFirst(u.subscription_plan || 'standard')}</td>
                <td><span class="badge ${u.is_active ? 'badge-available' : 'badge-unavailable'}">${u.is_active ? 'Active' : 'Disabled'}</span></td>
                <td>${u.id !== App.user.id ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.toggleUserActive(${u.id}, ${u.is_active ? 'false' : 'true'})">${u.is_active ? 'Deactivate' : 'Activate'}</button>` : '<span class="form-hint">Current admin</span>'}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : ''}

        ${activeTab === 'audit' ? `
          <div class="table-wrap"><table>
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>${logs.map((l) => `
              <tr>
                <td class="form-hint" style="white-space:nowrap;">${new Date(l.created_at).toLocaleString('en-IN')}</td>
                <td>${esc(l.actor_name || 'System')} ${l.actor_role ? `<span class="badge badge-neutral">${esc(l.actor_role)}</span>` : ''}</td>
                <td><code style="font-size:0.78rem;background:var(--surface-50);padding:2px 6px;border-radius:4px;">${esc(l.action)}</code></td>
                <td>${esc(l.details)}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : ''}
      </div>
    </section>`;
};
