// Append to existing db object
async appendLedgerEntry(entry) {
  const { rows } = await this.pool.query(
    `INSERT INTO ledger_entries (user_id, entry_type, amount_minor, currency, ref, provider_ref, metadata, actor)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (provider_ref, entry_type) DO NOTHING
     RETURNING *`,
    [entry.user_id, entry.entry_type, entry.amount_minor, entry.currency,
     entry.ref, entry.provider_ref, JSON.stringify(entry.metadata || {}), entry.actor]
  );
  return rows[0] || null;
},

async listLedgerEntries({ userId = null, type = null, currency = null, from = null, to = null, limit = 200 } = {}) {
  const clauses = [];
  const params = [];
  if (userId) { params.push(userId); clauses.push(`user_id = $${params.length}`); }
  if (type) { params.push(type); clauses.push(`entry_type = $${params.length}`); }
  if (currency) { params.push(currency); clauses.push(`currency = $${params.length}`); }
  if (from) { params.push(from); clauses.push(`created_at >= $${params.length}`); }
  if (to) { params.push(to); clauses.push(`created_at <= $${params.length}`); }
  params.push(Math.min(Number(limit) || 200, 1000));
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const { rows } = await this.pool.query(
    `SELECT * FROM ledger_entries ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
    params
  );
  return rows;
},

async sumLedgerDeposits({ from, to, currency, provider }) {
  const { rows } = await this.pool.query(
    `SELECT COALESCE(SUM(amount_minor), 0)::bigint AS total
     FROM ledger_entries
     WHERE entry_type = 'deposit' AND currency = $1
       AND created_at >= $2 AND created_at <= $3
       AND metadata->>'provider' = $4`,
    [currency, from, to, provider]
  );
  return Number(rows[0].total);
},

async createApprovalRequest(req) {
  const { rows } = await this.pool.query(
    `INSERT INTO approval_requests
       (request_type, entity_ref, requested_by_user_id, requested_by_email, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [req.request_type, req.entity_ref, req.requested_by_user_id,
     req.requested_by_email, JSON.stringify(req.payload || {}), req.status]
  );
  return rows[0];
},

async findApprovalById(id) {
  const { rows } = await this.pool.query(`SELECT * FROM approval_requests WHERE id = $1`, [id]);
  return rows[0] || null;
},

async listApprovals({ status = null, limit = 200 } = {}) {
  const params = []; const clauses = [];
  if (status) { params.push(status); clauses.push(`status = $${params.length}`); }
  params.push(limit);
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const { rows } = await this.pool.query(
    `SELECT * FROM approval_requests ${where} ORDER BY created_at DESC LIMIT $${params.length}`, params
  );
  return rows;
},

async decideApproval({ id, approved_by_user_id, approved_by_email, status, decision_notes, totp_verified }) {
  const { rows } = await this.pool.query(
    `UPDATE approval_requests
     SET status = $1, approved_by_user_id = $2, approved_by_email = $3,
         decided_at = NOW(), decision_notes = $4, totp_verified = $5
     WHERE id = $6 AND status = 'pending'
     RETURNING *`,
    [status, approved_by_user_id, approved_by_email, decision_notes, totp_verified, id]
  );
  return rows[0] || null;
},
