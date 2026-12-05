-- Maker-checker approval requests for sensitive money movements.
CREATE TABLE IF NOT EXISTS approval_requests (
  id BIGSERIAL PRIMARY KEY,
  request_type TEXT NOT NULL,
  entity_ref TEXT NOT NULL,
  requested_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  requested_by_email TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  approved_by_user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  approved_by_email TEXT,
  decided_at TIMESTAMPTZ,
  decision_notes TEXT DEFAULT '',
  totp_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT approval_maker_not_checker CHECK (
    approved_by_user_id IS NULL OR approved_by_user_id <> requested_by_user_id
  ),
  CONSTRAINT approval_status_valid CHECK (status IN ('pending', 'approved', 'rejected', 'expired'))
);

CREATE INDEX IF NOT EXISTS idx_approval_status ON approval_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_requested_by ON approval_requests(requested_by_user_id);
CREATE INDEX IF NOT EXISTS idx_approval_entity ON approval_requests(request_type, entity_ref);

-- Audit trigger on approval changes.
CREATE OR REPLACE FUNCTION approval_requests_audit() RETURNS trigger AS $$
BEGIN
  INSERT INTO activity (user_id, actor, action, details, ip)
  VALUES (
    NEW.approved_by_user_id,
    COALESCE(NEW.approved_by_email, 'system'),
    'APPROVAL_' || upper(NEW.status),
    NEW.request_type || ':' || NEW.entity_ref,
    NULL
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_approval_audit ON approval_requests;
CREATE TRIGGER trg_approval_audit AFTER UPDATE OF status ON approval_requests
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION approval_requests_audit();
