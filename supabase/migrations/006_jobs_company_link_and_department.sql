-- ============================================================================
-- Expertism 360 Market Mapper — Jobs Company Link & Role Alignment
-- Adds explicit company_id, department, and employment_type columns on public.jobs
-- so exported jobs match Expertism_ATS relational company-linked tables cleanly.
-- ============================================================================

BEGIN;

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS company_id TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS employment_type TEXT;

CREATE INDEX IF NOT EXISTS idx_jobs_company_id
  ON public.jobs (company_id);

COMMIT;
