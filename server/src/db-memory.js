import crypto from 'node:crypto';

const nowIso = () => new Date().toISOString();

export function createMemoryStore() {
  const tables = {
    users: [],
    holdings: [],
    payments: [],
    releases: [],
    kyc_documents: [],
    price_alerts: [],
    portfolio_snapshots: [],
    referrals: [],
    support_tickets: [],
    support_messages: [],
    support_attachments: [],
    vault_audits: [],
    notifications: [],
    system_incidents: [],
    activity: [],
    inquiries: [],
    auth_sessions: [],
    auth_login_attempts: [],
    ledger_entries: [],
    approval_requests: []
  };
  const seq = Object.fromEntries(Object.keys(tables).map((k) => [k, 1]));
  const nextId = (t) => seq[t]++;
  const clone = (row) => (row ? { ...row } : null);

  function seedDefaultAudits() {
    if (tables.vault_audits.length > 0) return;
    const defaults = [
      {
        slug: 'london-mayfair',
        vault_name: 'London Mayfair Vault',
        auditor_name: 'Bureaux Veritas Assay & Audit LLP',
        audit_status: 'verified',
        last_audit_date: '2026-11-15',
        next_audit_date: '2027-02-15',
        report_ref: 'AUD-MAY-2026-Q4',
        notes: '100% bar-by-bar serial reconciliation completed with zero variance.'
      },
      {
        slug: 'city-of-london',
        vault_name: 'City of London Vault',
        auditor_name: 'Bureaux Veritas Assay & Audit LLP',
        audit_status: 'verified',
        last_audit_date: '2026-11-20',
        next_audit_date: '2027-02-20',
        report_ref: 'AUD-COL-2026-Q4',
        notes: 'Segregated bullion compartments and XRF spot-checks verified.'
      },
      {
        slug: 'birmingham-midlands',
        vault_name: 'Birmingham Midlands Facility',
        auditor_name: 'Midlands Metallurgical Inspectorate',
        audit_status: 'verified',
        last_audit_date: '2026-11-10',
        next_audit_date: '2027-02-10',
        report_ref: 'AUD-BHM-2026-Q4',
        notes: 'Strategic minerals, PGM drums, and moisture controls verified.'
      }
    ];
    for (const d of defaults) {
      tables.vault_audits.push({ id: nextId('vault_audits'), ...d, updated_at: nowIso() });
    }
  }
  seedDefaultAudits();

  const store = {
    driver: 'memory',
    async init() { seedDefaultAudits(); },
    async ping() { return { ok: true, driver: 'memory' }; },
    async reset() {
      for (const k of Object.keys(tables)) {
        tables[k].length = 0;
        seq[k] = 1;
      }
      seedDefaultAudits();
    },

    async log(userId, actor, action, details = '', ip = '') {
      tables.activity.push({
        id: nextId('activity'),
        user_id: userId ?? null,
        actor,
        action,
        details: String(details).slice(0, 500),
        ip,
        created_at: nowIso()
      });
    },

    // ---- Users ----
    async findUserById(id) {
      return clone(tables.users.find((u) => u.id === Number(id)));
    },
    async findUserByEmail(email) {
      const e = String(email || '').trim().toLowerCase();
      return clone(tables.users.find((u) => u.email.toLowerCase() === e));
    },
    async findUserByIdentifier(identifier) {
      const id = String(identifier || '').trim().toLowerCase();
      return clone(tables.users.find((u) => u.email.toLowerCase() === id || u.vault_id.toLowerCase() === id));
    },
    async findUserByVaultId(vaultId) {
      const v = String(vaultId || '').trim().toUpperCase();
      return clone(tables.users.find((u) => u.vault_id.toUpperCase() === v));
    },
    async findUserByReferralCode(code) {
      const c = String(code || '').trim().toUpperCase();
      return clone(tables.users.find((u) => u.referral_code && u.referral_code.toUpperCase() === c));
    },
    async findUserByEmailVerifyTokenHash(hash) {
      return clone(tables.users.find((u) => u.email_verify_token_hash === hash));
    },
    async findUserByResetTokenHash(hash) {
      return clone(tables.users.find((u) => u.password_reset_token_hash === hash));
    },
    async listUsers() {
      return [...tables.users].sort((a, b) => b.id - a.id).map(clone);
    },
    async createUser(data) {
      const row = {
        id: nextId('users'),
        vault_id: data.vault_id,
        name: data.name,
        email: data.email.toLowerCase(),
        phone: data.phone || null,
        password_hash: data.password_hash,
        role: data.role || 'user',
        status: data.status || 'active',
        account_type: data.account_type || 'Individual Private Client',
        company: data.company || null,
        email_verified: Boolean(data.email_verified),
        email_verify_token_hash: data.email_verify_token_hash || null,
        email_verify_expires_at: data.email_verify_expires_at || null,
        password_reset_token_hash: null,
        password_reset_expires_at: null,
        totp_secret: null,
        totp_enabled: false,
        totp_backup_codes: '[]',
        kyc_status: data.kyc_status || 'unverified',
        referral_code: data.referral_code || ('REF-' + crypto.randomBytes(3).toString('hex').toUpperCase()),
        referred_by_user_id: data.referred_by_user_id || null,
        alert_email_enabled: data.alert_email_enabled !== undefined ? Boolean(data.alert_email_enabled) : true,
        alert_sms_enabled: Boolean(data.alert_sms_enabled),
        created_at: nowIso()
      };
      tables.users.push(row);
      return clone(row);
    },
    async updateUser(id, patch) {
      const u = tables.users.find((x) => x.id === Number(id));
      if (!u) return null;
      Object.assign(u, patch);
      return clone(u);
    },
    async createSession({ sessionId, userId, expiresAt }) {
      const row = {
        session_id: sessionId,
        user_id: Number(userId),
        created_at: nowIso(),
        expires_at: expiresAt,
        revoked_at: null
      };
      tables.auth_sessions.push(row);
      return clone(row);
    },
    async findSession(sessionId) {
      return clone(tables.auth_sessions.find((session) => session.session_id === sessionId));
    },
    async revokeSession(sessionId) {
      const session = tables.auth_sessions.find((item) => item.session_id === sessionId && !item.revoked_at);
      if (!session) return false;
      session.revoked_at = nowIso();
      return true;
    },
    async revokeUserSessions(userId) {
      let revoked = 0;
      for (const session of tables.auth_sessions) {
        if (session.user_id === Number(userId) && !session.revoked_at) {
          session.revoked_at = nowIso();
          revoked += 1;
        }
      }
      return revoked;
    },
    async getLoginAttempt(attemptKey) {
      return clone(tables.auth_login_attempts.find((attempt) => attempt.attempt_key === attemptKey));
    },
    async recordLoginFailure(attemptKey) {
      const now = Date.now();
      let attempt = tables.auth_login_attempts.find((item) => item.attempt_key === attemptKey);
      const failures = attempt && now - new Date(attempt.last_failed_at).getTime() < 30 * 60 * 1000
        ? attempt.failures + 1
        : 1;
      const lockSeconds = failures < 5 ? 0 : Math.min(900, 30 * (2 ** (failures - 5)));
      const row = {
        attempt_key: attemptKey,
        failures,
        last_failed_at: new Date(now).toISOString(),
        locked_until: lockSeconds ? new Date(now + lockSeconds * 1000).toISOString() : null
      };
      if (attempt) Object.assign(attempt, row);
      else {
        tables.auth_login_attempts.push(row);
        attempt = row;
      }
      return clone(attempt);
    },
    async clearLoginAttempt(attemptKey) {
      const index = tables.auth_login_attempts.findIndex((attempt) => attempt.attempt_key === attemptKey);
      if (index >= 0) tables.auth_login_attempts.splice(index, 1);
    },
    async resetPasswordAndRevokeSessions(userId, resetTokenHash, passwordHash) {
      const user = tables.users.find((item) =>
        item.id === Number(userId) &&
        item.password_reset_token_hash === resetTokenHash &&
        item.password_reset_expires_at &&
        new Date(item.password_reset_expires_at).getTime() > Date.now()
      );
      if (!user) return false;
      Object.assign(user, {
        password_hash: passwordHash,
        password_reset_token_hash: null,
        password_reset_expires_at: null
      });
      await store.revokeUserSessions(userId);
      return true;
    },

    // ---- Holdings ----
    async listHoldingsByUser(userId) {
      return tables.holdings.filter((h) => h.user_id === Number(userId)).sort((a, b) => b.id - a.id).map(clone);
    },
    async listAllHoldings() {
      return [...tables.holdings].sort((a, b) => b.id - a.id).map((h) => {
        const u = tables.users.find((x) => x.id === h.user_id);
        return { ...h, user_name: u?.name || 'Unknown', vault_id: u?.vault_id || '' };
      });
    },
    async findHoldingById(id) {
      return clone(tables.holdings.find((h) => h.id === Number(id)));
    },
    async createHolding(data) {
      const row = {
        id: nextId('holdings'),
        user_id: Number(data.user_id),
        lot: data.lot,
        metal: data.metal || 'gold',
        location: data.location,
        qty: data.qty || '',
        value_gbp_minor: Number(data.value_gbp_minor),
        funded_from_cash_minor: Number(data.funded_from_cash_minor || 0),
        status: data.status || 'Allocated & Insured',
        certificate_id: data.certificate_id || `CERT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        created_at: nowIso()
      };
      tables.holdings.push(row);
      return clone(row);
    },
    async updateHolding(id, patch) {
      const h = tables.holdings.find((x) => x.id === Number(id));
      if (!h) return null;
      Object.assign(h, patch);
      return clone(h);
    },
    async deleteHolding(id) {
      const idx = tables.holdings.findIndex((x) => x.id === Number(id));
      if (idx === -1) return false;
      tables.holdings.splice(idx, 1);
      return true;
    },

    // ---- Payments ----
    async createPayment(data) {
      const row = {
        id: nextId('payments'),
        ref: data.ref,
        user_id: Number(data.user_id),
        method: data.method,
        currency: data.currency,
        amount_minor: Number(data.amount_minor),
        gbp_minor: Number(data.gbp_minor),
        status: data.status || 'pending',
        provider_ref: data.provider_ref || null,
        created_at: nowIso(),
        updated_at: nowIso()
      };
      tables.payments.push(row);
      return clone(row);
    },
    async findPaymentByRef(ref) {
      return clone(tables.payments.find((p) => p.ref === ref));
    },
    async findPaymentByProviderRef(providerRef, method) {
      return clone(tables.payments.find((p) => p.provider_ref === providerRef && (!method || p.method === method)));
    },
    async updatePayment(ref, patch) {
      const p = tables.payments.find((x) => x.ref === ref);
      if (!p) return null;
      Object.assign(p, patch, { updated_at: nowIso() });
      return clone(p);
    },
    async listPaymentsByUser(userId, limit = 50) {
      return tables.payments.filter((p) => p.user_id === Number(userId)).sort((a, b) => b.id - a.id).slice(0, limit).map(clone);
    },
    async listAllPayments(limit = 300) {
      return [...tables.payments].sort((a, b) => b.id - a.id).slice(0, limit).map((p) => {
        const u = tables.users.find((x) => x.id === p.user_id);
        return { ...p, user_name: u?.name || 'Unknown', vault_id: u?.vault_id || '' };
      });
    },
    async settlePayment(ref, outcome, providerRef = null) {
      const p = tables.payments.find((x) => x.ref === ref);
      if (!p || p.status !== 'pending') return null;
      const before = clone(p);
      p.status = outcome;
      if (providerRef) p.provider_ref = providerRef;
      p.updated_at = nowIso();
      if (outcome === 'paid') {
        await store.appendLedgerEntry({
          user_id: p.user_id,
          entry_type: 'deposit',
          amount_minor: Number(p.amount_minor),
          currency: p.currency,
          ref: p.ref,
          provider_ref: providerRef || p.provider_ref || null,
          metadata: { provider: p.method, method: p.method },
          actor: 'payment_provider'
        });
      }
      await store.log(p.user_id, 'system', 'PAYMENT_' + outcome.toUpperCase(), `${p.ref} via ${p.method}`);
      return before;
    },
    async cashBalanceGbpMinor(userId) {
      const paid = tables.payments.filter((p) => p.user_id === Number(userId) && p.status === 'paid').reduce((s, p) => s + p.gbp_minor, 0);
      const spent = tables.holdings.filter((h) => h.user_id === Number(userId)).reduce((s, h) => s + h.funded_from_cash_minor, 0);
      return paid - spent;
    },

    // ---- Releases / Dispatches ----
    async createRelease(data) {
      const row = {
        id: nextId('releases'),
        ref: data.ref,
        holding_id: Number(data.holding_id),
        user_id: Number(data.user_id),
        route: data.route,
        destination: data.destination || '',
        notes: data.notes || '',
        value_gbp_minor: Number(data.value_gbp_minor),
        requires_cosigner: Boolean(data.requires_cosigner),
        cosigner_email: data.cosigner_email || null,
        cosigner_user_id: data.cosigner_user_id || null,
        cosigned_at: null,
        status: data.status || 'pending',
        tracking_ref: null,
        reviewed_by: null,
        created_at: nowIso(),
        updated_at: nowIso()
      };
      tables.releases.push(row);
      return clone(row);
    },
    async findReleaseById(id) {
      return clone(tables.releases.find((r) => r.id === Number(id)));
    },
    async listReleasesForUser(userId) {
      const uid = Number(userId);
      const u = tables.users.find((x) => x.id === uid);
      return tables.releases
        .filter((r) => r.user_id === uid || r.cosigner_user_id === uid || (u && r.cosigner_email && r.cosigner_email.toLowerCase() === u.email.toLowerCase()))
        .sort((a, b) => b.id - a.id)
        .map((r) => {
          const h = tables.holdings.find((x) => x.id === r.holding_id);
          const owner = tables.users.find((x) => x.id === r.user_id);
          return { ...r, lot: h?.lot || '', location: h?.location || '', owner_name: owner?.name || '', owner_vault_id: owner?.vault_id || '' };
        });
    },
    async listAllReleases() {
      return [...tables.releases].sort((a, b) => b.id - a.id).map((r) => {
        const h = tables.holdings.find((x) => x.id === r.holding_id);
        const owner = tables.users.find((x) => x.id === r.user_id);
        return { ...r, lot: h?.lot || '', location: h?.location || '', owner_name: owner?.name || '', owner_vault_id: owner?.vault_id || '' };
      });
    },
    async updateRelease(id, patch) {
      const r = tables.releases.find((x) => x.id === Number(id));
      if (!r) return null;
      Object.assign(r, patch, { updated_at: nowIso() });
      return clone(r);
    },

    // ---- KYC Documents ----
    async createKycDocument(data) {
      const row = {
        id: nextId('kyc_documents'),
        user_id: Number(data.user_id),
        doc_type: data.doc_type,
        filename: data.filename,
        mime_type: data.mime_type,
        size_bytes: Number(data.size_bytes),
        storage_key: data.storage_key,
        sha256: data.sha256,
        status: 'pending',
        provider_status: 'manual_pending',
        provider_ref: null,
        provider_result: null,
        review_notes: '',
        reviewed_by: null,
        created_at: nowIso(),
        updated_at: nowIso()
      };
      tables.kyc_documents.push(row);
      return clone(row);
    },
    async findKycDocumentById(id) {
      return clone(tables.kyc_documents.find((d) => d.id === Number(id)));
    },
    async listKycDocumentsByUser(userId) {
      return tables.kyc_documents.filter((d) => d.user_id === Number(userId)).sort((a, b) => b.id - a.id).map(clone);
    },
    async listAllKycDocuments() {
      return [...tables.kyc_documents].sort((a, b) => b.id - a.id).map((d) => {
        const u = tables.users.find((x) => x.id === d.user_id);
        return { ...d, user_name: u?.name || '', user_email: u?.email || '', vault_id: u?.vault_id || '' };
      });
    },
    async updateKycDocument(id, patch) {
      const d = tables.kyc_documents.find((x) => x.id === Number(id));
      if (!d) return null;
      Object.assign(d, patch, { updated_at: nowIso() });
      return clone(d);
    },

    // ---- Price Alerts ----
    async createPriceAlert(data) {
      const row = {
        id: nextId('price_alerts'),
        user_id: Number(data.user_id),
        metal: data.metal,
        direction: data.direction,
        target_gbp: Number(data.target_gbp),
        channel: data.channel || 'email',
        active: true,
        triggered_at: null,
        created_at: nowIso()
      };
      tables.price_alerts.push(row);
      return clone(row);
    },
    async listPriceAlertsByUser(userId) {
      return tables.price_alerts.filter((a) => a.user_id === Number(userId)).sort((a, b) => b.id - a.id).map(clone);
    },
    async listActivePriceAlerts() {
      return tables.price_alerts.filter((a) => a.active).map(clone);
    },
    async updatePriceAlert(id, patch) {
      const a = tables.price_alerts.find((x) => x.id === Number(id));
      if (!a) return null;
      Object.assign(a, patch);
      return clone(a);
    },
    async deletePriceAlert(id, userId) {
      const idx = tables.price_alerts.findIndex((x) => x.id === Number(id) && x.user_id === Number(userId));
      if (idx === -1) return false;
      tables.price_alerts.splice(idx, 1);
      return true;
    },

    // ---- Portfolio Snapshots ----
    async addSnapshot(userId, cashGbpMinor, holdingsGbpMinor, recordedAt = nowIso()) {
      const row = {
        id: nextId('portfolio_snapshots'),
        user_id: Number(userId),
        cash_gbp_minor: Number(cashGbpMinor),
        holdings_gbp_minor: Number(holdingsGbpMinor),
        total_gbp_minor: Number(cashGbpMinor) + Number(holdingsGbpMinor),
        recorded_at: recordedAt
      };
      tables.portfolio_snapshots.push(row);
      return clone(row);
    },
    async listSnapshotsByUser(userId) {
      return tables.portfolio_snapshots.filter((s) => s.user_id === Number(userId)).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)).map(clone);
    },

    // ---- Referrals ----
    async createReferral(data) {
      const row = {
        id: nextId('referrals'),
        referrer_user_id: Number(data.referrer_user_id),
        referred_user_id: Number(data.referred_user_id),
        code: data.code,
        status: data.status || 'signed_up',
        reward_gbp_minor: Number(data.reward_gbp_minor || 0),
        created_at: nowIso()
      };
      tables.referrals.push(row);
      return clone(row);
    },
    async findReferralByReferredUser(referredUserId) {
      return clone(tables.referrals.find((r) => r.referred_user_id === Number(referredUserId)));
    },
    async updateReferral(id, patch) {
      const r = tables.referrals.find((x) => x.id === Number(id));
      if (!r) return null;
      Object.assign(r, patch);
      return clone(r);
    },
    async listReferralsByReferrer(referrerUserId) {
      return tables.referrals.filter((r) => r.referrer_user_id === Number(referrerUserId)).sort((a, b) => b.id - a.id).map((r) => {
        const u = tables.users.find((x) => x.id === r.referred_user_id);
        return { ...r, referred_name: u?.name || 'Client', referred_vault_id: u?.vault_id || '' };
      });
    },

    // ---- Support Chat ----
    async createSupportTicket(data) {
      const row = {
        id: nextId('support_tickets'),
        ref: data.ref,
        user_id: Number(data.user_id),
        subject: data.subject,
        category: data.category || 'general',
        status: 'open',
        created_at: nowIso(),
        updated_at: nowIso()
      };
      tables.support_tickets.push(row);
      return clone(row);
    },
    async findSupportTicketById(id) {
      return clone(tables.support_tickets.find((t) => t.id === Number(id)));
    },
    async listSupportTicketsByUser(userId) {
      return tables.support_tickets.filter((t) => t.user_id === Number(userId)).sort((a, b) => b.id - a.id).map(clone);
    },
    async listAllSupportTickets() {
      return [...tables.support_tickets].sort((a, b) => b.id - a.id).map((t) => {
        const u = tables.users.find((x) => x.id === t.user_id);
        return { ...t, user_name: u?.name || '', vault_id: u?.vault_id || '' };
      });
    },
    async updateSupportTicket(id, patch) {
      const t = tables.support_tickets.find((x) => x.id === Number(id));
      if (!t) return null;
      Object.assign(t, patch, { updated_at: nowIso() });
      return clone(t);
    },
    async addSupportMessage(data) {
      const row = {
        id: nextId('support_messages'),
        ticket_id: Number(data.ticket_id),
        sender_user_id: Number(data.sender_user_id),
        sender_role: data.sender_role,
        body: data.body,
        created_at: nowIso()
      };
      tables.support_messages.push(row);
      await store.updateSupportTicket(data.ticket_id, {
        status: data.ticket_status || (data.sender_role === 'admin' ? 'awaiting_client' : 'open')
      });
      const attachments = (data.attachments || []).map((attachment) => {
        const saved = {
          id: nextId('support_attachments'),
          ticket_id: Number(data.ticket_id),
          message_id: row.id,
          storage_key: attachment.storage_key,
          filename: attachment.filename,
          mime_type: attachment.mime_type,
          size_bytes: attachment.size_bytes,
          created_at: nowIso()
        };
        tables.support_attachments.push(saved);
        return { id: saved.id, filename: saved.filename, mime_type: saved.mime_type, size_bytes: saved.size_bytes };
      });
      return { ...clone(row), attachments };
    },
    async listSupportMessages(ticketId) {
      return tables.support_messages.filter((m) => m.ticket_id === Number(ticketId)).sort((a, b) => a.id - b.id).map((m) => {
        const u = tables.users.find((x) => x.id === m.sender_user_id);
        const attachments = tables.support_attachments
          .filter((attachment) => attachment.message_id === m.id)
          .map(({ id, filename, mime_type, size_bytes }) => ({ id, filename, mime_type, size_bytes }));
        return { ...m, sender_name: u?.name || (m.sender_role === 'admin' ? 'Custody Desk' : 'Client'), attachments };
      });
    },
    async listSupportMessagesSince(ticketId, afterId = 0) {
      return (await store.listSupportMessages(ticketId)).filter((message) => message.id > Number(afterId));
    },
    async findSupportAttachmentById(id) {
      const attachment = tables.support_attachments.find((item) => item.id === Number(id));
      if (!attachment) return null;
      const ticket = tables.support_tickets.find((item) => item.id === attachment.ticket_id);
      return ticket ? { ...clone(attachment), ticket_user_id: ticket.user_id } : null;
    },

    // ---- Vault Audits ----
    async listVaultAudits() {
      return [...tables.vault_audits].map(clone);
    },
    async findVaultAuditBySlug(slug) {
      return clone(tables.vault_audits.find((v) => v.slug === slug));
    },
    async upsertVaultAudit(slug, patch) {
      const v = tables.vault_audits.find((x) => x.slug === slug);
      if (!v) return null;
      Object.assign(v, patch, { updated_at: nowIso() });
      return clone(v);
    },

    // ---- Notifications ----
    async createNotification(data) {
      const row = {
        id: nextId('notifications'),
        user_id: data.user_id ?? null,
        channel: data.channel,
        recipient: data.recipient,
        event_type: data.event_type,
        subject: data.subject || '',
        body: data.body,
        status: data.status || 'mock_logged',
        created_at: nowIso()
      };
      tables.notifications.push(row);
      return clone(row);
    },
    async listNotificationsByUser(userId, limit = 50) {
      return tables.notifications.filter((n) => n.user_id === Number(userId)).sort((a, b) => b.id - a.id).slice(0, limit).map(clone);
    },
    async listAllNotifications(limit = 200) {
      return [...tables.notifications].sort((a, b) => b.id - a.id).slice(0, limit).map(clone);
    },

    // ---- System Incidents ----
    async listIncidents() {
      return [...tables.system_incidents].sort((a, b) => b.id - a.id).map(clone);
    },
    async createIncident(data) {
      const row = {
        id: nextId('system_incidents'),
        component: data.component,
        title: data.title,
        severity: data.severity || 'degraded',
        status: data.status || 'investigating',
        message: data.message,
        created_at: nowIso(),
        updated_at: nowIso()
      };
      tables.system_incidents.push(row);
      return clone(row);
    },
    async updateIncident(id, patch) {
      const inc = tables.system_incidents.find((x) => x.id === Number(id));
      if (!inc) return null;
      Object.assign(inc, patch, { updated_at: nowIso() });
      return clone(inc);
    },

    // ---- Activity & Inquiries ----
    async listActivity(userId = null, limit = 300) {
      const rows = userId ? tables.activity.filter((a) => a.user_id === Number(userId)) : tables.activity;
      return [...rows].sort((a, b) => b.id - a.id).slice(0, limit).map((a) => {
        const u = a.user_id ? tables.users.find((x) => x.id === a.user_id) : null;
        return { ...a, user_name: u?.name || null };
      });
    },
    async createInquiry(data) {
      const row = {
        id: nextId('inquiries'),
        name: data.name,
        email: data.email,
        phone: data.phone || '',
        message: data.message,
        created_at: nowIso()
      };
      tables.inquiries.push(row);
      return clone(row);
    },
    async listInquiries(limit = 200) {
      return [...tables.inquiries].sort((a, b) => b.id - a.id).slice(0, limit).map(clone);
    },

    // ---- Admin Summary ----
    async adminSummary() {
      const clients = tables.users.filter((u) => u.role === 'user').length;
      const suspended = tables.users.filter((u) => u.role === 'user' && u.status !== 'active').length;
      const pendingPayments = tables.payments.filter((p) => ['pending', 'review'].includes(p.status)).length;
      const paidGbpMinor = tables.payments.filter((p) => p.status === 'paid').reduce((s, p) => s + p.gbp_minor, 0);
      const holdingsGbpMinor = tables.holdings.reduce((s, h) => s + h.value_gbp_minor, 0);
      const pendingReleases = tables.releases.filter((r) => ['pending', 'awaiting_cosigner', 'cosigned', 'approved'].includes(r.status)).length;
      const pendingKyc = tables.kyc_documents.filter((k) => k.status === 'pending').length;
      const openTickets = tables.support_tickets.filter((t) => t.status !== 'resolved').length;
      return {
        clients,
        suspended,
        pendingPayments,
        paidGbpMinor,
        holdingsGbpMinor,
        inquiries: tables.inquiries.length,
        pendingReleases,
        pendingKyc,
        openTickets
      };
    },

    // ----- Ledger (append-only) -----
    async appendLedgerEntry(entry) {
      if (entry.provider_ref && ['deposit', 'refund', 'chargeback'].includes(entry.entry_type)) {
        const dup = tables.ledger_entries.find(
          (e) => e.provider_ref === entry.provider_ref && e.entry_type === entry.entry_type
        );
        if (dup) return null;
      }
      const row = {
        id: nextId('ledger_entries'),
        user_id: Number(entry.user_id),
        entry_type: entry.entry_type,
        amount_minor: Number(entry.amount_minor),
        currency: entry.currency,
        ref: entry.ref || null,
        provider_ref: entry.provider_ref || null,
        metadata: entry.metadata || {},
        actor: entry.actor,
        created_at: nowIso()
      };
      tables.ledger_entries.push(row);
      return clone(row);
    },
    async listLedgerEntries({ userId = null, type = null, currency = null, from = null, to = null, limit = 200 } = {}) {
      return tables.ledger_entries
        .filter((e) =>
          (!userId || e.user_id === Number(userId)) &&
          (!type || e.entry_type === type) &&
          (!currency || e.currency === currency) &&
          (!from || new Date(e.created_at) >= new Date(from)) &&
          (!to || new Date(e.created_at) <= new Date(to))
        )
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, Math.min(Number(limit) || 200, 1000))
        .map(clone);
    },
    async sumLedgerDeposits({ from, to, currency, provider }) {
      return tables.ledger_entries
        .filter((e) =>
          e.entry_type === 'deposit' &&
          e.currency === currency &&
          new Date(e.created_at) >= new Date(from) &&
          new Date(e.created_at) <= new Date(to) &&
          (e.metadata || {}).provider === provider
        )
        .reduce((s, e) => s + Number(e.amount_minor), 0);
    },
    async sumPaidPayments({ from, to, currency, provider }) {
      return tables.payments
        .filter((p) =>
          p.status === 'paid' &&
          p.currency === currency &&
          new Date(p.created_at) >= new Date(from) &&
          new Date(p.created_at) <= new Date(to) &&
          (!provider || p.method === provider)
        )
        .reduce((s, p) => s + Number(p.amount_minor || 0), 0);
    },

    // ----- Approvals (maker-checker) -----
    async createApprovalRequest(req) {
      const row = {
        id: nextId('approval_requests'),
        request_type: req.request_type,
        entity_ref: req.entity_ref,
        requested_by_user_id: Number(req.requested_by_user_id),
        requested_by_email: req.requested_by_email,
        payload: req.payload || {},
        status: req.status || 'pending',
        approved_by_user_id: null,
        approved_by_email: null,
        decided_at: null,
        decision_notes: '',
        totp_verified: false,
        created_at: nowIso()
      };
      tables.approval_requests.push(row);
      return clone(row);
    },
    async findApprovalById(id) {
      return clone(tables.approval_requests.find((a) => a.id === Number(id)));
    },
    async listApprovals({ status = null, limit = 200 } = {}) {
      return tables.approval_requests
        .filter((a) => !status || a.status === status)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, Math.min(Number(limit) || 200, 1000))
        .map(clone);
    },
    async decideApproval({ id, approved_by_user_id, approved_by_email, status, decision_notes, totp_verified }) {
      const a = tables.approval_requests.find((x) => x.id === Number(id) && x.status === 'pending');
      if (!a) return null;
      if (a.requested_by_user_id === Number(approved_by_user_id)) {
        throw new Error('Maker and checker must be different');
      }
      Object.assign(a, {
        status,
        approved_by_user_id: Number(approved_by_user_id),
        approved_by_email,
        decided_at: nowIso(),
        decision_notes,
        totp_verified
      });
      return clone(a);
    }
  };

  return store;
}
