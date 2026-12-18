-- DOOM PostgreSQL schema. Express runs equivalent idempotent statements on startup.
CREATE TABLE IF NOT EXISTS verifications (
  id BIGSERIAL PRIMARY KEY,
  submitted_text TEXT NOT NULL DEFAULT '',
  extracted_text TEXT NOT NULL DEFAULT '',
  overall_verdict TEXT NOT NULL DEFAULT 'UNVERIFIED',
  claims_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  uploaded_evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider_status_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ml_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  gemini_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  model_version TEXT,
  request_hash TEXT,
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  review_status TEXT NOT NULL DEFAULT 'none',
  human_verdict TEXT,
  review_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS uploaded_evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS gemini_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS model_version TEXT;
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS request_hash TEXT;
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS needs_review BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS human_verdict TEXT;
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS review_notes TEXT;
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_verifications_created_at ON verifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verifications_verdict ON verifications(overall_verdict);
CREATE INDEX IF NOT EXISTS idx_verifications_review_queue ON verifications(needs_review, review_status, created_at DESC);

CREATE TABLE IF NOT EXISTS verification_claims (
  id BIGSERIAL PRIMARY KEY,
  verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
  claim_text TEXT NOT NULL,
  verdict TEXT NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  evidence_strength TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_verification_claims_verification_id ON verification_claims(verification_id);

CREATE TABLE IF NOT EXISTS ml_predictions (
  verification_id BIGINT PRIMARY KEY REFERENCES verifications(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  prediction TEXT,
  probabilities_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  model_version TEXT,
  model_mode TEXT,
  warning TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fact_check_results (
  id BIGSERIAL PRIMARY KEY,
  verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL,
  claim_text TEXT NOT NULL DEFAULT '',
  publisher TEXT NOT NULL DEFAULT '',
  textual_rating TEXT NOT NULL DEFAULT '',
  normalized_verdict TEXT NOT NULL DEFAULT 'UNVERIFIED',
  review_date TEXT,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fact_check_results_verification_id ON fact_check_results(verification_id);

CREATE TABLE IF NOT EXISTS evidence_metadata (
  id BIGSERIAL PRIMARY KEY,
  verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL,
  evidence_type TEXT NOT NULL,
  publisher TEXT,
  publisher_site TEXT,
  file_name TEXT,
  mime_type TEXT,
  file_size_bytes BIGINT,
  extracted_characters INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_evidence_metadata_verification_id ON evidence_metadata(verification_id);

CREATE TABLE IF NOT EXISTS source_references (
  id BIGSERIAL PRIMARY KEY,
  fact_check_result_id BIGINT REFERENCES fact_check_results(id) ON DELETE CASCADE,
  verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  review_date TEXT,
  publisher_rating TEXT,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_source_references_verification_id ON source_references(verification_id);
