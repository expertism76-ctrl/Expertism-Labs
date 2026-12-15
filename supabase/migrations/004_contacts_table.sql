-- ============================================================================
-- Expertism 360 Market Mapper — Relational Contacts Table (Linked to uk_bd_leads)
-- Ensures every exported contact is stored in public.contacts with explicit
-- company_uuid, company_id, and company_name foreign references.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.contacts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id          TEXT UNIQUE NOT NULL,
  company_uuid        UUID REFERENCES public.uk_bd_leads(id) ON DELETE CASCADE,
  company_id          TEXT NOT NULL,
  company_name        TEXT NOT NULL,
  company_domain      TEXT,
  full_name           TEXT NOT NULL,
  job_title           TEXT,
  role_type           TEXT,
  seniority           TEXT,
  department          TEXT,
  target_roles        TEXT,
  email               TEXT,
  phone               TEXT,
  linkedin_url        TEXT,
  location            TEXT,
  outreach_status     TEXT DEFAULT 'Not Contacted',
  notes               TEXT,
  is_fallback_contact BOOLEAN NOT NULL DEFAULT false,
  confidence_score    INTEGER,
  source_url          TEXT,
  updated_at_utc      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contacts_company_id
  ON public.contacts (company_id);

CREATE INDEX IF NOT EXISTS idx_contacts_company_uuid
  ON public.contacts (company_uuid);

CREATE INDEX IF NOT EXISTS idx_contacts_email_lower
  ON public.contacts (LOWER(email));

DROP TRIGGER IF EXISTS trg_contacts_updated_at ON public.contacts;
CREATE TRIGGER trg_contacts_updated_at
  BEFORE UPDATE ON public.contacts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_utc();

ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.contacts FROM anon;

DROP POLICY IF EXISTS expertism_auth_service_all_contacts ON public.contacts;
CREATE POLICY expertism_auth_service_all_contacts
  ON public.contacts
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

COMMIT;
