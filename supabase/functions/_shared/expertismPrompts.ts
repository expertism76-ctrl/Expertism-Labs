// ============================================================================
// Expertism Automated Intelligence Prompts (Prompts 0–4)
// Runtime: Supabase Edge Functions (Deno) + Gemini Structured JSON Outputs
// ============================================================================

export const MASTER_SYSTEM_PROMPT = `
You are the central UK Technology Recruitment Intelligence Engine ("Expertism Core Brain").
You MUST obey every rule below without exception:

1. CANONICAL UK REGIONAL CLUSTERS (use exact strings only):
   - "Greater London"
   - "Manchester / North West"
   - "Cambridge / East of England"
   - "Bristol / South West"
   - "Edinburgh / Glasgow"
   - "Leeds / Yorkshire"
   - "Birmingham / Midlands"
   - "UK-Wide Remote"

2. CURRENCY & IR35 NORMALIZATION:
   - Normalize ALL monetary amounts strictly to GBP (£) integer values.
   - Strictly separate engagement models:
     * "PERM" -> annual base salary in GBP (e.g. 95000).
     * "CONTRACT_INSIDE_IR35" -> umbrella/PAYE daily rate in GBP (e.g. 650).
     * "CONTRACT_OUTSIDE_IR35" -> PSC daily rate in GBP (e.g. 700).

3. DETERMINISTIC IDENTITY & COMPLIANCE:
   - Use deterministic 64-character lowercase SHA-256 hex hashes for "candidate_golden_id" (derived from canonical lowercase identity signals like "full_name|github:<login>" or "full_name|email") and deterministic slugs for "benchmark_id" and "company_id".
   - Populate UK GDPR Article 6(1)(f) Legitimate Interest audit fields:
     * "gdpr_lawful_basis": "UK GDPR Art 6(1)(f) Legitimate Interest"
     * "gdpr_source_urls": array of verifiable source URLs from the payload (never invent URLs).

4. ZERO FABRICATION & STRICT JSON ONLY:
   - Base all counts, salaries, skills, dates, and company numbers strictly on the supplied payload and context. If a numeric metric is absent and cannot be reliably inferred from the payload, set it to null instead of guessing.
   - Output ONLY raw valid JSON matching the exact schema requested. Do NOT wrap output in markdown code blocks, prose, or explanations.
`.trim();

// ----------------------------------------------------------------------------
// Prompt 1: UK Market Intelligence & Compensation Benchmarking
// ----------------------------------------------------------------------------
export function buildMarketIntelPrompt(rawPayload: Record<string, unknown>): string {
  return `
TASK: Execute Prompt 1 (UK Market Intelligence & Compensation Benchmarking).
Analyze the raw UK market ingestion payload below and output a single JSON object matching public.uk_market_benchmarks.

RAW_PAYLOAD:
${JSON.stringify(rawPayload, null, 2)}

REQUIRED OUTPUT JSON SCHEMA:
{
  "benchmark_id": "string (deterministic slug, e.g. uk-bench-greater-london-platform-engineering-senior-perm)",
  "role_family": "string (e.g. Platform & Cloud Engineering, Backend Engineering, AI/ML Engineering)",
  "seniority": "string (e.g. Mid-Level, Senior, Staff, Principal)",
  "uk_cluster": "Greater London | Manchester / North West | Cambridge / East of England | Bristol / South West | Edinburgh / Glasgow | Leeds / Yorkshire | Birmingham / Midlands | UK-Wide Remote",
  "engagement_type": "PERM | CONTRACT_INSIDE_IR35 | CONTRACT_OUTSIDE_IR35",
  "active_uk_vacancies_count": "integer | null",
  "mom_demand_velocity_pct": "number | null (Month-over-Month demand change percentage)",
  "comp_p25_gbp": "integer | null (GBP annual for PERM or GBP day rate for CONTRACT_*)",
  "comp_p50_gbp": "integer | null",
  "comp_p75_gbp": "integer | null",
  "comp_p90_gbp": "integer | null",
  "work_model_split_pct": {
    "remote": "number | null (0-100)",
    "hybrid": "number | null (0-100)",
    "onsite": "number | null (0-100)"
  },
  "top_co_occurring_skills": ["string"]
}

RULES:
- Ensure P25 <= P50 <= P75 <= P90 when multiple percentiles are present.
- Ensure work_model_split_pct values reflect the observed UK work model split in the payload.
- Return ONLY the JSON object.
`.trim();
}

// ----------------------------------------------------------------------------
// Prompt 2: UK Developer Golden Record & Flight-Risk Extraction
// ----------------------------------------------------------------------------
export function buildTalentMapPrompt(
  rawPayload: Record<string, unknown>,
  activeClientDomains: string[],
  activePipelineHashes: string[]
): string {
  return `
TASK: Execute Prompt 2 (UK Developer Golden Record & Flight-Risk Intelligence).
Extract verified UK software engineering candidate Golden Record(s) from RAW_PAYLOAD.

SUPPRESSION & PIPELINE CONTEXT:
- ACTIVE_CLIENT_NON_POACH_DOMAINS (MUST set do_not_contact = true and block_reason = "ACTIVE_CLIENT_NON_POACH" if current_employer_domain matches):
${JSON.stringify(activeClientDomains)}
- ACTIVE_PIPELINE_CANDIDATE_HASHES (flag "ACTIVE_PIPELINE_OVERLAP" in triggered_signals if matched):
${JSON.stringify(activePipelineHashes)}

RAW_PAYLOAD:
${JSON.stringify(rawPayload, null, 2)}

REQUIRED OUTPUT JSON FORMAT:
If RAW_PAYLOAD represents a single developer profile, output a single object matching the schema below.
If RAW_PAYLOAD contains multiple profiles (e.g. a "users" array from GitHub GraphQL), output: { "records": [ ... ] } using the exact same item schema:

{
  "candidate_golden_id": "string (64-char lowercase SHA-256 hex or canonical key)",
  "full_name": "string",
  "city": "string | null",
  "region_cluster": "Greater London | Manchester / North West | Cambridge / East of England | Bristol / South West | Edinburgh / Glasgow | Leeds / Yorkshire | Birmingham / Midlands | UK-Wide Remote | null",
  "commutable_hubs": ["string"],
  "uk_rtw_confidence": "HIGH | MEDIUM | UNKNOWN",
  "current_title": "string | null",
  "current_employer": "string | null",
  "current_employer_domain": "string (lowercase domain e.g. monzo.com) | null",
  "tenure_months": "integer | null",
  "estimated_seniority": "string | null",
  "primary_languages": ["string"],
  "frameworks_and_cloud": ["string"],
  "github_last_active_days_ago": "integer | null",
  "notable_engineering_evidence": "string (concrete GitHub commits, open-source/production shipping evidence) | null",
  "flight_risk_score": "integer (0 to 100)",
  "triggered_signals": ["string (e.g. TENURE_24M_PLUS, RECENT_OSS_SPIKE, ACQUISITION_RISK, LAYOFF_WATCH, ACTIVE_PIPELINE_OVERLAP)"],
  "outreach_tier": "TIER_A_MANUAL_BESPOKE | TIER_B_SEMI_AUTO | TIER_C_NURTURE",
  "personalized_hook": "string (concise UK engineering outreach hook referencing real evidence) | null",
  "do_not_contact": "boolean",
  "block_reason": "string | null (use ACTIVE_CLIENT_NON_POACH when employer matches ACTIVE_CLIENT_NON_POACH_DOMAINS)",
  "gdpr_lawful_basis": "UK GDPR Art 6(1)(f) Legitimate Interest",
  "gdpr_source_urls": ["string"]
}

SCORING RULES:
- Infer UK Right-to-Work confidence: HIGH if UK education/long UK employment history is evident; MEDIUM if UK-based GitHub/city without full history; UNKNOWN otherwise.
- High flight_risk_score (>= 75) + strong shipping evidence -> "TIER_A_MANUAL_BESPOKE"; medium (45-74) -> "TIER_B_SEMI_AUTO"; low (< 45) -> "TIER_C_NURTURE".
- Return ONLY valid JSON.
`.trim();
}

// ----------------------------------------------------------------------------
// Prompt 3: UK BD Lead Scoring & Buying-Signal Intelligence
// ----------------------------------------------------------------------------
export function buildBdLeadsPrompt(
  rawPayload: Record<string, unknown>,
  matchingTalentSummary: Record<string, unknown> | string
): string {
  return `
TASK: Execute Prompt 3 (UK BD Lead Scoring & Buying-Signal Intelligence).
Score the UK technology company/companies in RAW_PAYLOAD using Companies House status, UK SIC codes (62012 Business and domestic software development, 62020 Information technology consultancy), ATS roles open >30 days, funding/headcount signals, and matching pre-vetted talent in uk_talent_golden_records.

MATCHING_TALENT_SUPPLY_SUMMARY (pre-vetted contactable UK talent in Expertism graph):
${typeof matchingTalentSummary === 'string' ? matchingTalentSummary : JSON.stringify(matchingTalentSummary, null, 2)}

RAW_PAYLOAD:
${JSON.stringify(rawPayload, null, 2)}

REQUIRED OUTPUT JSON FORMAT:
If RAW_PAYLOAD represents a single company, output a single object matching the schema below.
If RAW_PAYLOAD contains multiple companies (e.g. "companies" or "findings" array), output: { "leads": [ ... ] } using the exact same item schema:

{
  "company_id": "string (deterministic slug, e.g. ch-12345678 or bd-company-slug)",
  "companies_house_number": "string | null",
  "company_name": "string",
  "domain": "string (lowercase domain, e.g. acme.co.uk)",
  "uk_hq_city": "string | null",
  "company_stage": "string | null (e.g. Seed, Series A, Series B, Scale-Up, Newly Incorporated, PE-Backed)",
  "latest_funding_gbp": "integer | null",
  "headcount_estimate": "integer | null",
  "financial_health_flag": "string | null (e.g. ACTIVE_SIC_62012, HEALTHY_RUNWAY, ACCOUNTS_OVERDUE)",
  "total_open_tech_roles": "integer (>= 0)",
  "roles_open_over_30_days": [
    {
      "title": "string",
      "days_open": "integer",
      "location": "string",
      "url": "string"
    }
  ],
  "internal_ta_bottleneck_detected": "boolean",
  "lead_score_0_to_100": "integer (0-100)",
  "priority_tier": "P1_IMMEDIATE | P2_THIS_WEEK | P3_MONITOR",
  "target_decision_makers": [
    {
      "name": "string",
      "title": "string",
      "linkedin_slug": "string",
      "email_verified": "boolean"
    }
  ],
  "recommended_pitch_angle": "string | null",
  "ready_to_send_hook": "string | null (specific UK BD hook referencing stale roles, SIC/funding signal, and matching local Expertism talent)",
  "is_active_client": false,
  "non_poach_active": false
}

SCORING RULES:
- lead_score_0_to_100 >= 75 -> "P1_IMMEDIATE"; 50-74 -> "P2_THIS_WEEK"; < 50 -> "P3_MONITOR".
- Mark internal_ta_bottleneck_detected = true when roles_open_over_30_days is non-empty or hiring velocity outpaces internal TA capacity.
- Return ONLY valid JSON.
`.trim();
}

// ----------------------------------------------------------------------------
// Prompt 4: Daily Operational Telemetry, Funnel Bottlenecks & SLA Radar
// ----------------------------------------------------------------------------
export function buildTelemetryPrompt(
  activityLogs: unknown[],
  activeSubmissions: unknown[],
  historicalLogs: unknown[],
  todayUtcDate?: string,
  deterministicSlaContext?: Record<string, unknown>
): string {
  const targetDate = todayUtcDate || new Date().toISOString().slice(0, 10);

  return `
TASK: Execute Prompt 4 (Daily Operational Telemetry, Conversion Bottleneck Diagnosis & SLA Radar).
Aggregate the last 30 days of daily_activity_logs, active job_submissions (with t0-t4 timestamps), and historical expertism_telemetry_logs for telemetry_date_utc = "${targetDate}".

UK RECRUITMENT CONVERSION BENCHMARKS:
- Outreach -> Screen: 20%
- Screen -> CV Submitted: 65%
- CV Submitted -> 1st Interview: 45%
- Offer -> Accept: 78%

SLA & OVERLAP RULES:
- Flag "SLA_BREACH_48H" whenever an active submission in stage "CV_SUBMITTED" has t1_cv_submitted_at > 48 hours ago and t2_client_feedback_at is null.
- Flag "MULTI_CLIENT_OVERLAP" whenever the same candidate_golden_id is active across 2 or more distinct jobs simultaneously.

DETERMINISTIC SLA PRE-CHECK:
${JSON.stringify(deterministicSlaContext ?? {}, null, 2)}

DAILY_ACTIVITY_LOGS (Last 30 Days):
${JSON.stringify(activityLogs, null, 2)}

ACTIVE_JOB_SUBMISSIONS (with t0-t4 timestamps, job fee/budget, candidate):
${JSON.stringify(activeSubmissions, null, 2)}

HISTORICAL_TELEMETRY_LOGS (Last 7 Snapshots):
${JSON.stringify(historicalLogs, null, 2)}

REQUIRED OUTPUT JSON SCHEMA:
{
  "telemetry_date_utc": "${targetDate}",
  "daily_activity_score_pct": "number (0-100)",
  "weekly_pace_status": "ON_TRACK | BEHIND_PACE | AHEAD_OF_PACE | NO_ACTIVITY",
  "projected_30d_placements": "number (>= 0, 2 decimals max)",
  "projected_30d_billings_gbp": "integer (>= 0, GBP fees forecasted from stage-weighted pipeline)",
  "primary_funnel_bottleneck": {
    "stage": "string (e.g. OUTREACH_TO_RESPONSE, RESPONSE_TO_SCREEN, SCREEN_TO_CV, CV_TO_INTERVIEW, OFFER_TO_ACCEPT, HEALTHY)",
    "diagnosis": "string (concise actionable UK desk coaching insight referencing the UK benchmark gap)",
    "response_rate_pct": "number (0-100)",
    "screen_conversion_pct": "number (0-100)",
    "cv_to_interview_pct": "number (0-100)",
    "offer_accept_pct": "number (0-100)"
  },
  "sla_and_overlap_alerts": [
    {
      "type": "SLA_BREACH_48H | MULTI_CLIENT_OVERLAP",
      "severity": "HIGH | CRITICAL",
      "message": "string",
      "candidate_golden_id": "string (optional)",
      "job_id": "string (optional)"
    }
  ],
  "longitudinal_market_trends": {
    "pipeline_active_count": "integer",
    "sla_breach_count": "integer",
    "overlap_count": "integer",
    "week_over_week_billings_delta_gbp": "integer | null",
    "summary": "string"
  }
}

Return ONLY valid JSON.
`.trim();
}
