-- ============================================================================
-- Expertism 360 Market Mapper — Formatted Job Descriptions & Relational Export Fields
-- Extends public.jobs so exported market map vacancies store clean plain-text
-- descriptions, structured sections, apply links, and linked contact IDs.
-- ============================================================================

BEGIN;

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS external_job_id TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS contact_id TEXT,
  ADD COLUMN IF NOT EXISTS company_name TEXT,
  ADD COLUMN IF NOT EXISTS contact_name TEXT,
  ADD COLUMN IF NOT EXISTS salary_label TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'GBP',
  ADD COLUMN IF NOT EXISTS description_plain TEXT,
  ADD COLUMN IF NOT EXISTS description_summary TEXT,
  ADD COLUMN IF NOT EXISTS description_sections JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS apply_url TEXT;

ALTER TABLE public.jobs
  ALTER COLUMN client_budget_gbp SET DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_jobs_client_id
  ON public.jobs (client_id);

CREATE INDEX IF NOT EXISTS idx_jobs_contact_id
  ON public.jobs (contact_id);

COMMIT;
