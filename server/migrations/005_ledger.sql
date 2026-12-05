-- Append-only double-entry ledger. Every balance change is a row.
-- Balances are always derived by summing ledger_entries, never stored.
CREATE TABLE IF NOT EXISTS ledger_entries (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  currency TEXT NOT NULL,
  ref TEXT,
  provider_ref TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_user_created ON ledger_entries(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_type ON ledger_entries(entry_type);
CREATE INDEX IF NOT EXISTS idx_ledger_ref ON ledger_entries(ref);
CREATE INDEX IF NOT EXISTS idx_ledger_provider ON ledger_entries(provider_ref) WHERE provider_ref IS NOT NULL;

-- Idempotency guard: one deposit per (provider_ref, entry_type). Webhook replay can't double-credit.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_ledger_provider_deposit
  ON ledger_entries(provider_ref, entry_type)
  WHERE provider_ref IS NOT NULL AND entry_type IN ('deposit', 'refund', 'chargeback');

-- Append-only enforcement.
CREATE OR REPLACE FUNCTION ledger_entries_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_no_update ON ledger_entries;
CREATE TRIGGER trg_ledger_no_update BEFORE UPDATE OR DELETE ON ledger_entries
FOR EACH ROW EXECUTE FUNCTION ledger_entries_append_only();
