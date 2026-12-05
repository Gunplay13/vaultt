import crypto from 'node:crypto';
import { createMemoryStore } from './db-memory.js';
import { runMigrations } from './migrate.js';

const USE_MEMORY = process.env.DB_DRIVER === 'memory' || (process.env.NODE_ENV === 'test' && !process.env.DATABASE_URL);

function createPgStore() {
  let pool = null;

  async function getPool() {
    if (pool) return pool;
    const { Pool } = await import('pg');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/storefront_vault',
      ssl: process.env.PGSSL === 'true' ? true : false
    });
    return pool;
  }

  const q = async (text, params = []) => {
    const p = await getPool();
    return p.query(text, params);
  };

  const store = {
    driver: 'postgresql',
    async init() {
      if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL must be configured in production.');
      }
      if (process.env.NODE_ENV === 'production' && process.env.PGSSL !== 'true') {
        throw new Error('PGSSL=true is required in production.');
      }
      await runMigrations(await getPool());
      const defaults = [
        ['london-mayfair', 'London Mayfair Vault', 'Bureaux Veritas Assay & Audit LLP', 'verified', '2026-11-15', '2027-02-15', 'AUD-MAY-2026-Q4', '100% bar-by-bar serial reconciliation completed with zero variance.'],
        ['city-of-london', 'City of London Vault', 'Bureaux Veritas Assay & Audit LLP', 'verified', '2026-11-20', '2027-02-20', 'AUD-COL-2026-Q4', 'Segregated bullion compartments and XRF spot-checks verified.'],
        ['birmingham-midlands', 'Birmingham Midlands Facility', 'Midlands Metallurgical Inspectorate', 'verified', '2026-11-10', '2027-02-10', 'AUD-BHM-2026-Q4', 'Strategic minerals, PGM drums, and moisture controls verified.']
      ];
      for (const d of defaults) {
        await q('INSERT INTO vault_audits (slug, vault_name, auditor_name, audit_status, last_audit_date, next_audit_date, report_ref, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (slug) DO NOTHING', d);
      }
    },
    async ping() {
      await q('SELECT 1');
      return { ok: true, driver: 'postgresql' };
    },
    async close() {
      if (pool) {
        await pool.end();
        pool = null;
      }
    },
    async reset() {
      await q('TRUNCATE auth_login_attempts, auth_sessions, users, holdings, payments, releases, kyc_documents, price_alerts, portfolio_snapshots, referrals, support_tickets, support_messages, support_attachments, notifications, system_incidents, activity, inquiries, ledger_entries, approval_requests RESTART IDENTITY CASCADE');
    },
    async log(userId, actor, action, details = '', ip = '') {
      await q('INSERT INTO activity (user_id, actor, action, details, ip) VALUES ($1,$2,$3,$4,$5)', [userId ?? null, actor, action, String(details).slice(0, 500), ip]);
    },

    // ---- Users ----
    async findUserById(id) { return (await q('SELECT * FROM users WHERE id = $1', [Number(id)])).rows[0] || null; },
    async findUserByEmail(email) { return (await q('SELECT * FROM users WHERE lower(email) = lower($1)', [String(email || '').trim()])).rows[0] || null; },
    async findUserByIdentifier(identifier) {
      const id = String(identifier || '').trim();
      return (await q('SELECT * FROM users WHERE lower(email) = lower($1) OR lower(vault_id) = lower($1)', [id])).rows[0] || null;
    },
    async findUserByVaultId(vaultId) { return (await q('SELECT * FROM users WHERE upper(vault_id) = upper($1)', [String(vaultId || '').trim()])).rows[0] || null; },
    async findUserByReferralCode(code) { return (await q('SELECT * FROM users WHERE upper(referral_code) = upper($1)', [String(code || '').trim()])).rows[0] || null; },
    async findUserByEmailVerifyTokenHash(hash) { return (await q('SELECT * FROM users WHERE email_verify_token_hash = $1', [hash])).rows[0] || null; },
    async findUserByResetTokenHash(hash) { return (await q('SELECT * FROM users WHERE password_reset_token_hash = $1', [hash])).rows[0] || null; },
    async listUsers() { return (await q('SELECT * FROM users ORDER BY id DESC')).rows; },
    async createUser(d) {
      const refCode = d.referral_code || ('REF-' + crypto.randomBytes(3).toString('hex').toUpperCase());
      const res = await q(
        `INSERT INTO users (vault_id, name, email, phone, password_hash, role, status, account_type, company, email_verified, email_verify_token_hash, email_verify_expires_at, kyc_status, referral_code, referred_by_user_id, alert_email_enabled, alert_sms_enabled)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
        [d.vault_id, d.name, d.email.toLowerCase(), d.phone || null, d.password_hash, d.role || 'user', d.status || 'active', d.account_type || 'Individual Private Client', d.company || null, Boolean(d.email_verified), d.email_verify_token_hash || null, d.email_verify_expires_at || null, d.kyc_status || 'unverified', refCode, d.referred_by_user_id || null, d.alert_email_enabled !== undefined ? Boolean(d.alert_email_enabled) : true, Boolean(d.alert_sms_enabled)]
      );
      return res.rows[0];
    },
    async updateUser(id, patch) {
      const keys = Object.keys(patch);
      if (!keys.length) return store.findUserById(id);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE users SET ${sets} WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },
    async createSession({ sessionId, userId, expiresAt }) {
      return (await q('INSERT INTO auth_sessions (session_id, user_id, expires_at) VALUES ($1,$2,$3) RETURNING *', [sessionId, Number(userId), expiresAt])).rows[0];
    },
    async findSession(sessionId) {
      return (await q('SELECT * FROM auth_sessions WHERE session_id = $1', [sessionId])).rows[0] || null;
    },
    async revokeSession(sessionId) {
      return (await q('UPDATE auth_sessions SET revoked_at = NOW() WHERE session_id = $1 AND revoked_at IS NULL', [sessionId])).rowCount > 0;
    },
    async revokeUserSessions(userId) {
      return (await q('UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [Number(userId)])).rowCount;
    },
    async getLoginAttempt(attemptKey) {
      return (await q('SELECT * FROM auth_login_attempts WHERE attempt_key = $1', [attemptKey])).rows[0] || null;
    },
    async recordLoginFailure(attemptKey) {
      const pool = await getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [attemptKey]);
        const now = new Date();
        const current = (await client.query('SELECT failures, last_failed_at FROM auth_login_attempts WHERE attempt_key = $1 FOR UPDATE', [attemptKey])).rows[0];
        const withinWindow = current && now.getTime() - new Date(current.last_failed_at).getTime() < 30 * 60 * 1000;
        const failures = withinWindow ? Number(current.failures) + 1 : 1;
        const lockSeconds = failures < 5 ? 0 : Math.min(900, 30 * (2 ** (failures - 5)));
        const lockedUntil = lockSeconds ? new Date(now.getTime() + lockSeconds * 1000) : null;
        await client.query(
          `INSERT INTO auth_login_attempts (attempt_key, failures, last_failed_at, locked_until)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (attempt_key) DO UPDATE
           SET failures = EXCLUDED.failures, last_failed_at = EXCLUDED.last_failed_at, locked_until = EXCLUDED.locked_until`,
          [attemptKey, failures, now, lockedUntil]
        );
        await client.query('COMMIT');
        return { failures, locked_until: lockedUntil };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async clearLoginAttempt(attemptKey) {
      await q('DELETE FROM auth_login_attempts WHERE attempt_key = $1', [attemptKey]);
    },
    async resetPasswordAndRevokeSessions(userId, resetTokenHash, passwordHash) {
      const pool = await getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const updated = await client.query(
          `UPDATE users
           SET password_hash = $3, password_reset_token_hash = NULL, password_reset_expires_at = NULL
           WHERE id = $1 AND password_reset_token_hash = $2 AND password_reset_expires_at > NOW()
           RETURNING id`,
          [Number(userId), resetTokenHash, passwordHash]
        );
        if (!updated.rowCount) {
          await client.query('ROLLBACK');
          return false;
        }
        await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [Number(userId)]);
        await client.query('COMMIT');
        return true;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },

    // ---- Holdings ----
    async listHoldingsByUser(userId) { return (await q('SELECT * FROM holdings WHERE user_id = $1 ORDER BY id DESC', [Number(userId)])).rows; },
    async listAllHoldings() { return (await q('SELECT h.*, u.name AS user_name, u.vault_id FROM holdings h JOIN users u ON u.id = h.user_id ORDER BY h.id DESC')).rows; },
    async findHoldingById(id) { return (await q('SELECT * FROM holdings WHERE id = $1', [Number(id)])).rows[0] || null; },
    async createHolding(d) {
      const certId = d.certificate_id || `CERT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      return (await q('INSERT INTO holdings (user_id, lot, metal, location, qty, value_gbp_minor, funded_from_cash_minor, status, certificate_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
        [Number(d.user_id), d.lot, d.metal || 'gold', d.location, d.qty || '', Number(d.value_gbp_minor), Number(d.funded_from_cash_minor || 0), d.status || 'Allocated & Insured', certId])).rows[0];
    },
    async updateHolding(id, patch) {
      const keys = Object.keys(patch);
      if (!keys.length) return store.findHoldingById(id);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE holdings SET ${sets} WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },
    async deleteHolding(id) { return (await q('DELETE FROM holdings WHERE id = $1', [Number(id)])).rowCount > 0; },

    // ---- Payments ----
    async createPayment(d) {
      return (await q('INSERT INTO payments (ref, user_id, method, currency, amount_minor, gbp_minor, status, provider_ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [d.ref, Number(d.user_id), d.method, d.currency, Number(d.amount_minor), Number(d.gbp_minor), d.status || 'pending', d.provider_ref || null])).rows[0];
    },
    async findPaymentByRef(ref) { return (await q('SELECT * FROM payments WHERE ref = $1', [ref])).rows[0] || null; },
    async findPaymentByProviderRef(providerRef, method) {
      if (method) return (await q('SELECT * FROM payments WHERE provider_ref = $1 AND method = $2', [providerRef, method])).rows[0] || null;
      return (await q('SELECT * FROM payments WHERE provider_ref = $1', [providerRef])).rows[0] || null;
    },
    async updatePayment(ref, patch) {
      const keys = Object.keys(patch);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE payments SET ${sets}, updated_at = NOW() WHERE ref = $1 RETURNING *`, [ref, ...keys.map((k) => patch[k])])).rows[0] || null;
    },
    async listPaymentsByUser(userId, limit = 50) { return (await q('SELECT * FROM payments WHERE user_id = $1 ORDER BY id DESC LIMIT $2', [Number(userId), limit])).rows; },
    async listAllPayments(limit = 300) { return (await q('SELECT p.*, u.name AS user_name, u.vault_id FROM payments p JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT $1', [limit])).rows; },
    async settlePayment(ref, outcome, providerRef = null) {
      const p = await getPool();
      const client = await p.connect();
      try {
        await client.query('BEGIN');
        const cur = (await client.query('SELECT * FROM payments WHERE ref = $1 FOR UPDATE', [ref])).rows[0];
        if (!cur || cur.status !== 'pending') { await client.query('ROLLBACK'); return null; }
        const updated = (await client.query(
          'UPDATE payments SET status = $2, provider_ref = COALESCE($3, provider_ref), updated_at = NOW() WHERE ref = $1 RETURNING *',
          [ref, outcome, providerRef]
        )).rows[0];
        if (outcome === 'paid') {
          await client.query(
            `INSERT INTO ledger_entries
               (user_id, entry_type, amount_minor, currency, ref, provider_ref, metadata, actor)
             VALUES ($1, 'deposit', $2, $3, $4, $5, $6, $7)
             ON CONFLICT (provider_ref, entry_type) DO NOTHING`,
            [updated.user_id, Number(updated.amount_minor), updated.currency,
             updated.ref, providerRef || updated.provider_ref || null,
             JSON.stringify({ provider: updated.method, method: updated.method }),
             'payment_provider']
          );
        }
        await client.query('COMMIT');
        await store.log(cur.user_id, 'system', 'PAYMENT_' + outcome.toUpperCase(), `${cur.ref} via ${cur.method}`);
        return updated;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    async cashBalanceGbpMinor(userId) {
      const paid = Number((await q("SELECT COALESCE(SUM(gbp_minor),0) s FROM payments WHERE user_id = $1 AND status = 'paid'", [Number(userId)])).rows[0].s);
      const spent = Number((await q('SELECT COALESCE(SUM(funded_from_cash_minor),0) s FROM holdings WHERE user_id = $1', [Number(userId)])).rows[0].s);
      return paid - spent;
    },

    // ---- Releases ----
    async createRelease(d) {
      return (await q(
        `INSERT INTO releases (ref, holding_id, user_id, route, destination, notes, value_gbp_minor, requires_cosigner, cosigner_email, cosigner_user_id, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [d.ref, Number(d.holding_id), Number(d.user_id), d.route, d.destination || '', d.notes || '', Number(d.value_gbp_minor), Boolean(d.requires_cosigner), d.cosigner_email || null, d.cosigner_user_id || null, d.status || 'pending']
      )).rows[0];
    },
    async findReleaseById(id) { return (await q('SELECT * FROM releases WHERE id = $1', [Number(id)])).rows[0] || null; },
    async listReleasesForUser(userId) {
      return (await q(
        `SELECT r.*, h.lot, h.location, u.name AS owner_name, u.vault_id AS owner_vault_id
         FROM releases r JOIN holdings h ON h.id = r.holding_id JOIN users u ON u.id = r.user_id
         WHERE r.user_id = $1 OR r.cosigner_user_id = $1 OR lower(r.cosigner_email) = (SELECT lower(email) FROM users WHERE id = $1)
         ORDER BY r.id DESC`, [Number(userId)]
      )).rows;
    },
    async listAllReleases() {
      return (await q('SELECT r.*, h.lot, h.location, u.name AS owner_name, u.vault_id AS owner_vault_id FROM releases r JOIN holdings h ON h.id = r.holding_id JOIN users u ON u.id = r.user_id ORDER BY r.id DESC')).rows;
    },
    async updateRelease(id, patch) {
      const keys = Object.keys(patch);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE releases SET ${sets}, updated_at = NOW() WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },

    // ---- KYC ----
    async createKycDocument(d) {
      return (await q('INSERT INTO kyc_documents (user_id, doc_type, filename, mime_type, size_bytes, storage_key, sha256) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [Number(d.user_id), d.doc_type, d.filename, d.mime_type, Number(d.size_bytes), d.storage_key, d.sha256])).rows[0];
    },
    async findKycDocumentById(id) { return (await q('SELECT * FROM kyc_documents WHERE id = $1', [Number(id)])).rows[0] || null; },
    async listKycDocumentsByUser(userId) { return (await q('SELECT * FROM kyc_documents WHERE user_id = $1 ORDER BY id DESC', [Number(userId)])).rows; },
    async listAllKycDocuments() { return (await q('SELECT k.*, u.name AS user_name, u.email AS user_email, u.vault_id FROM kyc_documents k JOIN users u ON u.id = k.user_id ORDER BY k.id DESC')).rows; },
    async updateKycDocument(id, patch) {
      const keys = Object.keys(patch);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE kyc_documents SET ${sets}, updated_at = NOW() WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },

    // ---- Price Alerts ----
    async createPriceAlert(d) {
      return (await q('INSERT INTO price_alerts (user_id, metal, direction, target_gbp, channel) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [Number(d.user_id), d.metal, d.direction, Number(d.target_gbp), d.channel || 'email'])).rows[0];
    },
    async listPriceAlertsByUser(userId) { return (await q('SELECT * FROM price_alerts WHERE user_id = $1 ORDER BY id DESC', [Number(userId)])).rows; },
    async listActivePriceAlerts() { return (await q('SELECT * FROM price_alerts WHERE active = TRUE')).rows; },
    async updatePriceAlert(id, patch) {
      const keys = Object.keys(patch);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE price_alerts SET ${sets} WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },
    async deletePriceAlert(id, userId) { return (await q('DELETE FROM price_alerts WHERE id = $1 AND user_id = $2', [Number(id), Number(userId)])).rowCount > 0; },

    // ---- Snapshots ----
    async addSnapshot(userId, cashGbpMinor, holdingsGbpMinor, recordedAt = new Date().toISOString()) {
      const total = Number(cashGbpMinor) + Number(holdingsGbpMinor);
      return (await q('INSERT INTO portfolio_snapshots (user_id, cash_gbp_minor, holdings_gbp_minor, total_gbp_minor, recorded_at) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [Number(userId), Number(cashGbpMinor), Number(holdingsGbpMinor), total, recordedAt])).rows[0];
    },
    async listSnapshotsByUser(userId) { return (await q('SELECT * FROM portfolio_snapshots WHERE user_id = $1 ORDER BY recorded_at ASC', [Number(userId)])).rows; },

    // ---- Referrals ----
    async createReferral(d) {
      return (await q('INSERT INTO referrals (referrer_user_id, referred_user_id, code, status, reward_gbp_minor) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [Number(d.referrer_user_id), Number(d.referred_user_id), d.code, d.status || 'signed_up', Number(d.reward_gbp_minor || 0)])).rows[0];
    },
    async findReferralByReferredUser(referredUserId) { return (await q('SELECT * FROM referrals WHERE referred_user_id = $1', [Number(referredUserId)])).rows[0] || null; },
    async updateReferral(id, patch) {
      const keys = Object.keys(patch);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE referrals SET ${sets} WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },
    async listReferralsByReferrer(referrerUserId) {
      return (await q('SELECT r.*, u.name AS referred_name, u.vault_id AS referred_vault_id FROM referrals r JOIN users u ON u.id = r.referred_user_id WHERE r.referrer_user_id = $1 ORDER BY r.id DESC', [Number(referrerUserId)])).rows;
    },

    // ---- Support ----
    async createSupportTicket(d) {
      return (await q('INSERT INTO support_tickets (ref, user_id, subject, category) VALUES ($1,$2,$3,$4) RETURNING *', [d.ref, Number(d.user_id), d.subject, d.category || 'general'])).rows[0];
    },
    async findSupportTicketById(id) { return (await q('SELECT * FROM support_tickets WHERE id = $1', [Number(id)])).rows[0] || null; },
    async listSupportTicketsByUser(userId) { return (await q('SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY id DESC', [Number(userId)])).rows; },
    async listAllSupportTickets() { return (await q('SELECT t.*, u.name AS user_name, u.vault_id FROM support_tickets t JOIN users u ON u.id = t.user_id ORDER BY t.updated_at DESC')).rows; },
    async updateSupportTicket(id, patch) {
      const keys = Object.keys(patch);
      const sets = keys.length ? keys.map((k, i) => `${k} = $${i + 2}`).join(', ') + ', ' : '';
      return (await q(`UPDATE support_tickets SET ${sets}updated_at = NOW() WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },
    async addSupportMessage(d) {
      const pool = await getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const row = (await client.query('INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, body) VALUES ($1,$2,$3,$4) RETURNING *',
          [Number(d.ticket_id), Number(d.sender_user_id), d.sender_role, d.body])).rows[0];
        const attachments = [];
        for (const attachment of d.attachments || []) {
          const saved = (await client.query(
            'INSERT INTO support_attachments (ticket_id, message_id, storage_key, filename, mime_type, size_bytes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, filename, mime_type, size_bytes',
            [Number(d.ticket_id), row.id, attachment.storage_key, attachment.filename, attachment.mime_type, attachment.size_bytes]
          )).rows[0];
          attachments.push(saved);
        }
        await client.query('UPDATE support_tickets SET status = $2, updated_at = NOW() WHERE id = $1',
          [Number(d.ticket_id), d.ticket_status || (d.sender_role === 'admin' ? 'awaiting_client' : 'open')]);
        await client.query('COMMIT');
        return { ...row, attachments };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async listSupportMessages(ticketId) {
      return (await q(
        `SELECT m.*, u.name AS sender_name,
          COALESCE((SELECT json_agg(json_build_object('id', a.id, 'filename', a.filename, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes) ORDER BY a.id)
            FROM support_attachments a WHERE a.message_id = m.id), '[]'::json) AS attachments
         FROM support_messages m JOIN users u ON u.id = m.sender_user_id
         WHERE m.ticket_id = $1 ORDER BY m.id ASC`, [Number(ticketId)]
      )).rows;
    },
    async listSupportMessagesSince(ticketId, afterId = 0) {
      return (await q(
        `SELECT m.*, u.name AS sender_name,
          COALESCE((SELECT json_agg(json_build_object('id', a.id, 'filename', a.filename, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes) ORDER BY a.id)
            FROM support_attachments a WHERE a.message_id = m.id), '[]'::json) AS attachments
         FROM support_messages m JOIN users u ON u.id = m.sender_user_id
         WHERE m.ticket_id = $1 AND m.id > $2 ORDER BY m.id ASC`, [Number(ticketId), Number(afterId)]
      )).rows;
    },
    async findSupportAttachmentById(id) {
      return (await q(
        `SELECT a.*, t.user_id AS ticket_user_id
         FROM support_attachments a JOIN support_tickets t ON t.id = a.ticket_id
         WHERE a.id = $1`, [Number(id)]
      )).rows[0] || null;
    },

    // ---- Vault Audits ----
    async listVaultAudits() { return (await q('SELECT * FROM vault_audits ORDER BY id ASC')).rows; },
    async findVaultAuditBySlug(slug) { return (await q('SELECT * FROM vault_audits WHERE slug = $1', [slug])).rows[0] || null; },
    async upsertVaultAudit(slug, patch) {
      const keys = Object.keys(patch);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE vault_audits SET ${sets}, updated_at = NOW() WHERE slug = $1 RETURNING *`, [slug, ...keys.map((k) => patch[k])])).rows[0] || null;
    },

    // ---- Notifications ----
    async createNotification(d) {
      return (await q('INSERT INTO notifications (user_id, channel, recipient, event_type, subject, body, status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [d.user_id ?? null, d.channel, d.recipient, d.event_type, d.subject || '', d.body, d.status || 'mock_logged'])).rows[0];
    },
    async listNotificationsByUser(userId, limit = 50) { return (await q('SELECT * FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT $2', [Number(userId), limit])).rows; },
    async listAllNotifications(limit = 200) { return (await q('SELECT * FROM notifications ORDER BY id DESC LIMIT $1', [limit])).rows; },

    // ---- System Incidents ----
    async listIncidents() { return (await q('SELECT * FROM system_incidents ORDER BY id DESC')).rows; },
    async createIncident(d) {
      return (await q('INSERT INTO system_incidents (component, title, severity, status, message) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [d.component, d.title, d.severity || 'degraded', d.status || 'investigating', d.message])).rows[0];
    },
    async updateIncident(id, patch) {
      const keys = Object.keys(patch);
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
      return (await q(`UPDATE system_incidents SET ${sets}, updated_at = NOW() WHERE id = $1 RETURNING *`, [Number(id), ...keys.map((k) => patch[k])])).rows[0] || null;
    },

    // ---- Activity & Inquiries ----
    async listActivity(userId = null, limit = 300) {
      if (userId) return (await q('SELECT a.*, u.name AS user_name FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.user_id = $1 ORDER BY a.id DESC LIMIT $2', [Number(userId), limit])).rows;
      return (await q('SELECT a.*, u.name AS user_name FROM activity a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT $1', [limit])).rows;
    },
    async createInquiry(d) { return (await q('INSERT INTO inquiries (name, email, phone, message) VALUES ($1,$2,$3,$4) RETURNING *', [d.name, d.email, d.phone || '', d.message])).rows[0]; },
    async listInquiries(limit = 200) { return (await q('SELECT * FROM inquiries ORDER BY id DESC LIMIT $1', [limit])).rows; },

    // ---- Admin Summary ----
    async adminSummary() {
      const [u, s, pp, paid, hold, inq, rel, kyc, tix] = await Promise.all([
        q("SELECT COUNT(*) n FROM users WHERE role = 'user'"),
        q("SELECT COUNT(*) n FROM users WHERE role = 'user' AND status != 'active'"),
        q("SELECT COUNT(*) n FROM payments WHERE status IN ('pending','review')"),
        q("SELECT COALESCE(SUM(gbp_minor),0) n FROM payments WHERE status = 'paid'"),
        q('SELECT COALESCE(SUM(value_gbp_minor),0) n FROM holdings'),
        q('SELECT COUNT(*) n FROM inquiries'),
        q("SELECT COUNT(*) n FROM releases WHERE status IN ('pending','awaiting_cosigner','cosigned','approved')"),
        q("SELECT COUNT(*) n FROM kyc_documents WHERE status = 'pending'"),
        q("SELECT COUNT(*) n FROM support_tickets WHERE status != 'resolved'")
      ]);
      return {
        clients: Number(u.rows[0].n),
        suspended: Number(s.rows[0].n),
        pendingPayments: Number(pp.rows[0].n),
        paidGbpMinor: Number(paid.rows[0].n),
        holdingsGbpMinor: Number(hold.rows[0].n),
        inquiries: Number(inq.rows[0].n),
        pendingReleases: Number(rel.rows[0].n),
        pendingKyc: Number(kyc.rows[0].n),
        openTickets: Number(tix.rows[0].n)
      };
    },

    // ----- Ledger -----
    async appendLedgerEntry(entry) {
      const { rows } = await q(
        `INSERT INTO ledger_entries
           (user_id, entry_type, amount_minor, currency, ref, provider_ref, metadata, actor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (provider_ref, entry_type) DO NOTHING
         RETURNING *`,
        [entry.user_id, entry.entry_type, entry.amount_minor, entry.currency,
         entry.ref || null, entry.provider_ref || null,
         JSON.stringify(entry.metadata || {}), entry.actor]
      );
      return rows[0] || null;
    },

    async listLedgerEntries({ userId = null, type = null, currency = null, from = null, to = null, limit = 200 } = {}) {
      const clauses = []; const params = [];
      if (userId)   { params.push(userId);   clauses.push(`user_id = $${params.length}`); }
      if (type)     { params.push(type);     clauses.push(`entry_type = $${params.length}`); }
      if (currency) { params.push(currency); clauses.push(`currency = $${params.length}`); }
      if (from)     { params.push(from);     clauses.push(`created_at >= $${params.length}`); }
      if (to)       { params.push(to);       clauses.push(`created_at <= $${params.length}`); }
      params.push(Math.min(Number(limit) || 200, 1000));
      const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
      const { rows } = await q(
        `SELECT * FROM ledger_entries ${where}
         ORDER BY created_at DESC LIMIT $${params.length}`, params
      );
      return rows;
    },

    async sumLedgerDeposits({ from, to, currency, provider }) {
      const { rows } = await q(
        `SELECT COALESCE(SUM(amount_minor), 0)::bigint AS total
         FROM ledger_entries
         WHERE entry_type = 'deposit' AND currency = $1
           AND created_at >= $2 AND created_at <= $3
           AND metadata->>'provider' = $4`,
        [currency, from, to, provider]
      );
      return Number(rows[0].total);
    },

    async sumPaidPayments({ from, to, currency, provider }) {
      const { rows } = await q(
        `SELECT COALESCE(SUM(amount_minor), 0)::bigint AS total
         FROM payments
         WHERE status = 'paid' AND currency = $1
           AND created_at >= $2 AND created_at <= $3
           AND ($4::text IS NULL OR method = $4)`,
        [currency, from, to, provider || null]
      );
      return Number(rows[0].total);
    },

    // ----- Approvals -----
    async createApprovalRequest(req) {
      const { rows } = await q(
        `INSERT INTO approval_requests
           (request_type, entity_ref, requested_by_user_id, requested_by_email, payload, status)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [req.request_type, req.entity_ref, req.requested_by_user_id,
         req.requested_by_email, JSON.stringify(req.payload || {}), req.status]
      );
      return rows[0];
    },

    async findApprovalById(id) {
      const { rows } = await q(`SELECT * FROM approval_requests WHERE id = $1`, [id]);
      return rows[0] || null;
    },

    async listApprovals({ status = null, limit = 200 } = {}) {
      const params = []; const clauses = [];
      if (status) { params.push(status); clauses.push(`status = $${params.length}`); }
      params.push(Math.min(Number(limit) || 200, 1000));
      const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
      const { rows } = await q(
        `SELECT * FROM approval_requests ${where}
         ORDER BY created_at DESC LIMIT $${params.length}`, params
      );
      return rows;
    },

    async decideApproval({ id, approved_by_user_id, approved_by_email,
                           status, decision_notes, totp_verified }) {
      const { rows } = await q(
        `UPDATE approval_requests
         SET status = $1, approved_by_user_id = $2, approved_by_email = $3,
             decided_at = NOW(), decision_notes = $4, totp_verified = $5
         WHERE id = $6 AND status = 'pending'
         RETURNING *`,
        [status, approved_by_user_id, approved_by_email,
         decision_notes, totp_verified, id]
      );
      return rows[0] || null;
    }
  };

  return store;
}

export const db = USE_MEMORY ? createMemoryStore() : createPgStore();
export const log = (...args) => db.log(...args);
export const settle = (...args) => db.settlePayment(...args);
export const cashBalanceGbpMinor = (...args) => db.cashBalanceGbpMinor(...args);

export async function recordPortfolioSnapshot(userId) {
  const cash = await db.cashBalanceGbpMinor(userId);
  const holdings = await db.listHoldingsByUser(userId);
  const holdVal = holdings.reduce((s, h) => s + Number(h.value_gbp_minor || 0), 0);
  return db.addSnapshot(userId, cash, holdVal);
}
