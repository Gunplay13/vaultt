ALTER TABLE kyc_documents
  ADD COLUMN IF NOT EXISTS provider_status TEXT NOT NULL DEFAULT 'manual_pending',
  ADD COLUMN IF NOT EXISTS provider_ref TEXT,
  ADD COLUMN IF NOT EXISTS provider_result TEXT;
