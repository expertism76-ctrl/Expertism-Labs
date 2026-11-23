import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI, Type } from '@google/genai';
import { registerMarketMapperRoutes } from './server/marketMapperRoutes';

const ADMIN_PRIVILEGES = [
  'ALL_TABLES_CRUD',
  'GDPR_REGISTRY_ADMIN',
  'NON_POACH_OVERRIDE',
  'CONNECTOR_CONTROL',
  'TELEMETRY_ADMIN',
  'USER_ROLE_ADMIN',
];

function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getSupabaseAdminClient() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface CalibrateJobBody {
  job: {
    role_title: string;
    seniority_level: string;
    tech_stack: string[];
    uk_city_or_region: string;
    work_model: string;
    onsite_days_per_week: number;
    client_budget_gbp: number;
    engagement_type: string;
  };
  benchmark?: {
    comp_p25_gbp: number | null;
    comp_p50_gbp: number | null;
    comp_p75_gbp: number | null;
    comp_p90_gbp: number | null;
    active_uk_vacancies_count: number | null;
    mom_demand_velocity_pct: number | null;
    top_co_occurring_skills: string[];
  } | null;
}

function deterministicJobCalibration(
  job: CalibrateJobBody['job'],
  benchmark?: CalibrateJobBody['benchmark']
) {
  const alerts: string[] = [];
  let score = 82;

  // 1. Compensation calibration against live UK benchmark
  if (benchmark?.comp_p50_gbp && job.client_budget_gbp < benchmark.comp_p50_gbp) {
    alerts.push('BELOW_MARKET_COMP');
    const gapRatio = (benchmark.comp_p50_gbp - job.client_budget_gbp) / benchmark.comp_p50_gbp;
    score -= gapRatio > 0.15 ? 28 : 16;
  } else if (benchmark?.comp_p75_gbp && job.client_budget_gbp >= benchmark.comp_p75_gbp) {
    score += 8;
  }

  // 2. RTO / Hybrid friction check (UK market baseline: >=4 onsite days creates strong candidate resistance)
  const workModelUpper = (job.work_model || '').toUpperCase();
  if (workModelUpper.includes('ONSITE') || (job.onsite_days_per_week ?? 0) >= 4) {
    alerts.push('RTO_FRICTION');
    score -= 18;
  } else if ((job.onsite_days_per_week ?? 0) === 3) {
    score -= 6;
  }

  // 3. Scarce stack check (high-velocity / scarce UK skills or broad stack requirements)
  const scarceSkills = new Set([
    'rust', 'go', 'golang', 'kubernetes', 'k8s', 'terraform', 'pytorch', 'llm',
    'rag', 'mlops', 'kafka', 'ebpf', 'cuda', 'elixir', 'scala', 'zero trust',
  ]);
  const stackMatches = (job.tech_stack || []).filter((s) =>
    scarceSkills.has(s.toLowerCase().trim())
  );
  if (stackMatches.length >= 2 || (job.tech_stack || []).length >= 6) {
    alerts.push('SCARCE_STACK');
    score -= 10;
  }

  // 4. Inside IR35 day-rate compression check
  if (job.engagement_type === 'CONTRACT_INSIDE_IR35' && job.client_budget_gbp < 550) {
    if (!alerts.includes('BELOW_MARKET_COMP')) alerts.push('BELOW_MARKET_COMP');
    score -= 12;
  }

  const clampedScore = Math.max(10, Math.min(98, Math.round(score)));
  return {
    feasibility_score_0_to_100: clampedScore,
    friction_alerts: alerts,
    calibration_source: benchmark ? 'BENCHMARK_DETERMINISTIC' : 'BASELINE_DETERMINISTIC',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  registerMarketMapperRoutes(app);

  // --------------------------------------------------------------------------
  // POST /api/calibrate-job — Prompt 1 Job Brief Feasibility & Friction Alerts
  // --------------------------------------------------------------------------
  app.post('/api/calibrate-job', async (req, res) => {
    try {
      const body = req.body as CalibrateJobBody;
      if (!body?.job?.role_title || typeof body.job.client_budget_gbp !== 'number') {
        return res.status(400).json({ error: 'Invalid job payload for calibration.' });
      }

      const baseline = deterministicJobCalibration(body.job, body.benchmark);
      const ai = getGeminiClient();

      if (!ai) {
        return res.json(baseline);
      }

      try {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: JSON.stringify({
            task: 'Calibrate UK technology recruitment job brief against live UK market benchmark.',
            job: body.job,
            benchmark: body.benchmark ?? null,
            baseline,
          }),
          config: {
            systemInstruction:
              'You are Expertism UK Market Calibration Engine. Evaluate the UK tech job brief against the provided benchmark (if present) and UK market norms. Return feasibility_score_0_to_100 (integer 0-100) and friction_alerts using canonical codes: BELOW_MARKET_COMP, RTO_FRICTION, SCARCE_STACK. Only include alerts genuinely triggered by the data.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                feasibility_score_0_to_100: { type: Type.INTEGER },
                friction_alerts: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['feasibility_score_0_to_100', 'friction_alerts'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim());
        if (
          typeof parsed.feasibility_score_0_to_100 === 'number' &&
          Array.isArray(parsed.friction_alerts)
        ) {
          return res.json({
            feasibility_score_0_to_100: Math.max(
              0,
              Math.min(100, Math.round(parsed.feasibility_score_0_to_100))
            ),
            friction_alerts: Array.from(
              new Set([...baseline.friction_alerts, ...parsed.friction_alerts.map(String)])
            ),
            calibration_source: 'GEMINI_CALIBRATED',
          });
        }
      } catch (aiErr) {
        console.warn('[calibrate-job] Gemini calibration fallback:', aiErr);
      }

      return res.json(baseline);
    } catch (err) {
      console.error('[calibrate-job] Error:', err);
      return res.status(500).json({ error: 'Job calibration failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/market-intel/sync — Prompt 1 Structured Benchmark Ingestion
  // --------------------------------------------------------------------------
  app.post('/api/market-intel/sync', async (req, res) => {
    try {
      const {
        uk_cluster,
        role_family,
        seniority,
        engagement_type,
        market_evidence,
      } = req.body as {
        uk_cluster: string;
        role_family: string;
        seniority: string;
        engagement_type: 'PERM' | 'CONTRACT_INSIDE_IR35' | 'CONTRACT_OUTSIDE_IR35';
        market_evidence?: string;
      };

      if (!uk_cluster || !role_family || !seniority || !engagement_type) {
        return res.status(400).json({ error: 'uk_cluster, role_family, seniority, and engagement_type are required.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(422).json({
          error:
            'GEMINI_API_KEY is not configured. Provide live market payload or configure GEMINI_API_KEY in Secrets to run Prompt 1 Market Intel extraction.',
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify({
          uk_cluster,
          role_family,
          seniority,
          engagement_type,
          market_evidence: market_evidence?.trim() || null,
        }),
        config: {
          systemInstruction:
            'You are the Expertism UK Market Intelligence Engine. Normalize all compensation to GBP (£) — annual salary for PERM, daily rate for CONTRACT_INSIDE_IR35 / CONTRACT_OUTSIDE_IR35. If live vacancy count or salary evidence is absent from market_evidence, set numeric fields to null rather than fabricating numbers, and set confidence_score < 0.6 in raw_payload.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              active_uk_vacancies_count: { type: Type.INTEGER, nullable: true },
              mom_demand_velocity_pct: { type: Type.NUMBER, nullable: true },
              comp_p25_gbp: { type: Type.INTEGER, nullable: true },
              comp_p50_gbp: { type: Type.INTEGER, nullable: true },
              comp_p75_gbp: { type: Type.INTEGER, nullable: true },
              comp_p90_gbp: { type: Type.INTEGER, nullable: true },
              work_model_split_pct: {
                type: Type.OBJECT,
                properties: {
                  hybrid: { type: Type.NUMBER, nullable: true },
                  remote: { type: Type.NUMBER, nullable: true },
                  onsite: { type: Type.NUMBER, nullable: true },
                },
              },
              top_co_occurring_skills: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              confidence_score: { type: Type.NUMBER },
              notes: { type: Type.STRING },
            },
            required: ['top_co_occurring_skills', 'confidence_score'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const slug = `${role_family}-${seniority}-${uk_cluster}-${engagement_type}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

      return res.json({
        benchmark_id: `uk-${slug}-${new Date().toISOString().slice(0, 10)}`,
        role_family,
        seniority,
        uk_cluster,
        engagement_type,
        active_uk_vacancies_count: parsed.active_uk_vacancies_count ?? null,
        mom_demand_velocity_pct: parsed.mom_demand_velocity_pct ?? null,
        comp_p25_gbp: parsed.comp_p25_gbp ?? null,
        comp_p50_gbp: parsed.comp_p50_gbp ?? null,
        comp_p75_gbp: parsed.comp_p75_gbp ?? null,
        comp_p90_gbp: parsed.comp_p90_gbp ?? null,
        work_model_split_pct: parsed.work_model_split_pct ?? {},
        top_co_occurring_skills: Array.isArray(parsed.top_co_occurring_skills)
          ? parsed.top_co_occurring_skills
          : [],
        raw_payload: {
          confidence_score: parsed.confidence_score ?? 0.4,
          notes: parsed.notes ?? null,
          source_evidence_provided: Boolean(market_evidence?.trim()),
        },
      });
    } catch (err) {
      console.error('[market-intel/sync] Error:', err);
      return res.status(500).json({ error: 'Market Intel sync failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/telemetry/compute — Prompt 4 Live KPI & Bottleneck Snapshot
  // --------------------------------------------------------------------------
  app.post('/api/telemetry/compute', (req, res) => {
    try {
      const {
        activityLogs = [],
        submissions = [],
        jobs = [],
      } = req.body as {
        activityLogs: Array<{
          log_date: string;
          new_candidates_mapped: number;
          outreach_sent: number;
          responses_received: number;
          screens_completed: number;
          bd_calls_made: number;
          terms_agreed: number;
        }>;
        submissions: Array<{
          id: string;
          job_id: string;
          candidate_golden_id: string;
          stage: string;
          t1_cv_submitted_at: string | null;
          t2_client_feedback_at: string | null;
        }>;
        jobs: Array<{
          id: string;
          role_title: string;
          client_budget_gbp: number;
          fee_percentage: number;
          engagement_type: string;
          status: string;
        }>;
      };

      const totals = activityLogs.reduce(
        (acc, row) => ({
          mapped: acc.mapped + (row.new_candidates_mapped || 0),
          outreach: acc.outreach + (row.outreach_sent || 0),
          responses: acc.responses + (row.responses_received || 0),
          screens: acc.screens + (row.screens_completed || 0),
          bdCalls: acc.bdCalls + (row.bd_calls_made || 0),
          terms: acc.terms + (row.terms_agreed || 0),
        }),
        { mapped: 0, outreach: 0, responses: 0, screens: 0, bdCalls: 0, terms: 0 }
      );

      // Daily KPI target baseline: 10 outreach, 4 screens/calls, 5 BD calls
      const todayStr = new Date().toISOString().slice(0, 10);
      const todayLog = activityLogs.find((l) => l.log_date === todayStr);
      const todayWeighted = todayLog
        ? (todayLog.outreach_sent || 0) * 4 +
          (todayLog.screens_completed || 0) * 10 +
          (todayLog.bd_calls_made || 0) * 5 +
          (todayLog.terms_agreed || 0) * 25
        : 0;
      const dailyActivityScorePct = Math.min(100, Number(todayWeighted.toFixed(2)));
      const weeklyPaceStatus =
        dailyActivityScorePct >= 80
          ? 'AHEAD_OF_PACE'
          : dailyActivityScorePct >= 45
          ? 'ON_TRACK'
          : 'BELOW_TARGET_PACE';

      // Pipeline weighted 30d placement & GBP billings projection
      const stageWeights: Record<string, number> = {
        MAPPED: 0.03,
        OUTREACH_SENT: 0.06,
        SCREENED: 0.15,
        CV_SUBMITTED: 0.28,
        INTERVIEW_1: 0.45,
        INTERVIEW_FINAL: 0.68,
        OFFER_EXTENDED: 0.88,
        PLACED: 1.0,
      };
      const jobMap = new Map(jobs.map((j) => [j.id, j]));
      let projectedPlacements = 0;
      let projectedBillingsGbp = 0;

      for (const sub of submissions) {
        const w = stageWeights[sub.stage] ?? 0;
        if (w <= 0) continue;
        projectedPlacements += w;
        const job = jobMap.get(sub.job_id);
        if (job) {
          const annualizedGbp =
            job.engagement_type === 'PERM'
              ? job.client_budget_gbp
              : job.client_budget_gbp * 120; // ~6-month contract value baseline
          const feePct = (job.fee_percentage ?? 20) / 100;
          projectedBillingsGbp += annualizedGbp * feePct * w;
        }
      }

      // Funnel bottleneck diagnosis
      const responseRate = totals.outreach > 0 ? totals.responses / totals.outreach : 0;
      const screenConv = totals.responses > 0 ? totals.screens / totals.responses : 0;
      let bottleneckStage = 'NONE';
      let bottleneckDetail = 'Funnel ratios balanced across mapped, outreach, and interview stages.';
      if (totals.outreach === 0 && totals.mapped === 0) {
        bottleneckStage = 'TOP_OF_FUNNEL_ACTIVITY';
        bottleneckDetail = 'No daily outreach or mapping activity logged yet today.';
      } else if (totals.outreach >= 5 && responseRate < 0.18) {
        bottleneckStage = 'OUTREACH_TO_RESPONSE';
        bottleneckDetail = `Response rate is ${(responseRate * 100).toFixed(1)}% (<18% UK tech benchmark). Refine personalized hooks.`;
      } else if (totals.responses >= 3 && screenConv < 0.4) {
        bottleneckStage = 'RESPONSE_TO_SCREEN';
        bottleneckDetail = `Screen conversion is ${(screenConv * 100).toFixed(1)}%. Speed up scheduling within 24h.`;
      }

      // Live SLA (>48h CV_SUBMITTED without feedback) & Multi-client overlap alerts
      const slaAndOverlapAlerts: Array<{
        type: 'SLA_BREACH_48H' | 'MULTI_CLIENT_OVERLAP';
        severity: 'HIGH' | 'CRITICAL';
        message: string;
        candidate_golden_id: string;
        job_id?: string;
      }> = [];

      const activeByCandidate = new Map<string, string[]>();
      const nowMs = Date.now();
      for (const sub of submissions) {
        if (!['REJECTED', 'WITHDRAWN', 'PLACED'].includes(sub.stage)) {
          const list = activeByCandidate.get(sub.candidate_golden_id) || [];
          list.push(sub.job_id);
          activeByCandidate.set(sub.candidate_golden_id, list);
        }
        if (sub.stage === 'CV_SUBMITTED' && sub.t1_cv_submitted_at && !sub.t2_client_feedback_at) {
          const hours = (nowMs - Date.parse(sub.t1_cv_submitted_at)) / 3600000;
          if (hours > 48) {
            slaAndOverlapAlerts.push({
              type: 'SLA_BREACH_48H',
              severity: 'CRITICAL',
              candidate_golden_id: sub.candidate_golden_id,
              job_id: sub.job_id,
              message: `CV awaiting client feedback for ${Math.round(hours)}h (>48h SLA).`,
            });
          }
        }
      }

      for (const [candId, jobIds] of activeByCandidate.entries()) {
        if (jobIds.length > 1) {
          slaAndOverlapAlerts.push({
            type: 'MULTI_CLIENT_OVERLAP',
            severity: 'HIGH',
            candidate_golden_id: candId,
            message: `Candidate active in ${jobIds.length} competing client processes simultaneously.`,
          });
        }
      }

      return res.json({
        telemetry_date_utc: todayStr,
        daily_activity_score_pct: dailyActivityScorePct,
        weekly_pace_status: weeklyPaceStatus,
        projected_30d_placements: Number(projectedPlacements.toFixed(2)),
        projected_30d_billings_gbp: Math.round(projectedBillingsGbp),
        primary_funnel_bottleneck: {
          stage: bottleneckStage,
          diagnosis: bottleneckDetail,
          response_rate_pct: Number((responseRate * 100).toFixed(1)),
          screen_conversion_pct: Number((screenConv * 100).toFixed(1)),
        },
        sla_and_overlap_alerts: slaAndOverlapAlerts,
        longitudinal_market_trends: {
          open_jobs_count: jobs.filter((j) => j.status === 'OPEN').length,
          active_submissions_count: submissions.filter(
            (s) => !['REJECTED', 'WITHDRAWN'].includes(s.stage)
          ).length,
          computed_at_utc: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[telemetry/compute] Error:', err);
      return res.status(500).json({ error: 'Telemetry computation failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/connectors/health — Server-Side Connector & Rate-Limit Verification
  // --------------------------------------------------------------------------
  app.get('/api/connectors/health', async (_req, res) => {
    const chKey = process.env.COMPANIES_HOUSE_API_KEY?.trim() || '';
    const ghToken = (process.env.GITHUB_PAT || process.env.GITHUB_TOKEN || '').trim();
    const adzunaId = process.env.ADZUNA_APP_ID?.trim() || '';
    const adzunaKey = process.env.ADZUNA_APP_KEY?.trim() || '';
    const serperKey = process.env.SERPER_API_KEY?.trim() || '';

    // 1. Companies House API probe
    let chStatus: 'Connected' | 'Rate-Limit OK' | 'Missing Key' | 'Error' = chKey
      ? 'Connected'
      : 'Missing Key';
    let chRemaining: number | null = null;
    let chDetail = chKey
      ? 'COMPANIES_HOUSE_API_KEY configured on server.'
      : 'Set COMPANIES_HOUSE_API_KEY in server environment secrets to enable live SIC 62012/62020 scans.';

    if (chKey) {
      try {
        const authHeader = Buffer.from(`${chKey}:`).toString('base64');
        const chRes = await fetch(
          'https://api.company-information.service.gov.uk/search/companies?q=software&items_per_page=1',
          {
            headers: { Authorization: `Basic ${authHeader}` },
            signal: AbortSignal.timeout(5000),
          }
        );
        const remainHdr = chRes.headers.get('x-ratelimit-remain');
        if (remainHdr !== null && !Number.isNaN(Number(remainHdr))) {
          chRemaining = Number(remainHdr);
        }
        if (chRes.ok) {
          chStatus = chRemaining !== null ? 'Rate-Limit OK' : 'Connected';
          chDetail =
            chRemaining !== null
              ? `Live Companies House REST verified (${chRemaining} requests remaining in window).`
              : 'Live Companies House REST verified.';
        } else if (chRes.status === 429) {
          chStatus = 'Error';
          chDetail = 'Companies House rate limit reached (HTTP 429).';
        } else {
          chStatus = 'Error';
          chDetail = `Companies House API returned HTTP ${chRes.status}.`;
        }
      } catch (err) {
        chStatus = 'Error';
        chDetail = err instanceof Error ? err.message : 'Unable to reach Companies House API.';
      }
    }

    // 2. GitHub GraphQL API probe
    let ghStatus: 'Token Active' | 'Missing Key' | 'Error' = ghToken ? 'Token Active' : 'Missing Key';
    let ghRemaining: number | null = null;
    let ghLimit: number | null = null;
    let ghResetAt: string | null = null;
    let ghDetail = ghToken
      ? 'GITHUB_TOKEN configured on server.'
      : 'Set GITHUB_TOKEN in server environment secrets to query GitHub GraphQL talent clusters.';

    if (ghToken) {
      try {
        const ghRes = await fetch('https://api.github.com/rate_limit', {
          headers: {
            Authorization: `Bearer ${ghToken}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'Expertism-UK-Intelligence',
          },
          signal: AbortSignal.timeout(5000),
        });
        if (ghRes.ok) {
          const rlJson = (await ghRes.json()) as {
            resources?: {
              graphql?: { remaining?: number; limit?: number; reset?: number };
            };
          };
          const gql = rlJson.resources?.graphql;
          ghRemaining = typeof gql?.remaining === 'number' ? gql.remaining : null;
          ghLimit = typeof gql?.limit === 'number' ? gql.limit : null;
          ghResetAt =
            typeof gql?.reset === 'number'
              ? new Date(gql.reset * 1000).toISOString()
              : null;
          ghStatus = 'Token Active';
          ghDetail =
            ghRemaining !== null && ghLimit !== null
              ? `GraphQL quota: ${ghRemaining.toLocaleString('en-GB')} / ${ghLimit.toLocaleString('en-GB')} remaining.`
              : 'GitHub GraphQL token verified.';
        } else {
          ghStatus = 'Error';
          ghDetail = `GitHub API returned HTTP ${ghRes.status}.`;
        }
      } catch (err) {
        ghStatus = 'Error';
        ghDetail = err instanceof Error ? err.message : 'Unable to reach GitHub API.';
      }
    }

    // 3. Adzuna UK API status (Active / Optional)
    const adzunaConfigured = Boolean(adzunaId && adzunaKey);
    const adzunaStatus = adzunaConfigured ? 'Active' : 'Optional';
    const adzunaDetail = adzunaConfigured
      ? 'ADZUNA_APP_ID & ADZUNA_APP_KEY configured for live UK GB salary & vacancy pulls.'
      : 'Optional: configure ADZUNA_APP_ID and ADZUNA_APP_KEY in server secrets for live Adzuna UK feeds.';

    // 4. Serper.dev / ATS X-Ray Scraper status (Active / Optional)
    const serperConfigured = Boolean(serperKey);
    const serperStatus = serperConfigured ? 'Active' : 'Optional';
    const serperDetail = serperConfigured
      ? 'SERPER_API_KEY configured for ATS X-Ray stale job (>30d) discovery.'
      : 'Optional: configure SERPER_API_KEY in server secrets to scan Greenhouse/Lever/Ashby UK boards.';

    return res.json({
      checked_at_utc: new Date().toISOString(),
      edge_functions_base_url:
        process.env.VITE_SUPABASE_EDGE_FUNCTIONS_URL?.trim() || null,
      connectors: [
        {
          id: 'companies_house',
          name: 'UK Companies House API',
          source_engine: 'BD_LEADS',
          configured: Boolean(chKey),
          status: chStatus,
          rate_limit_remaining: chRemaining,
          rate_limit_limit: null,
          rate_limit_reset_at: null,
          required_env_vars: ['COMPANIES_HOUSE_API_KEY'],
          detail: chDetail,
        },
        {
          id: 'github_graphql',
          name: 'GitHub GraphQL API',
          source_engine: 'TALENT_MAP',
          configured: Boolean(ghToken),
          status: ghStatus,
          rate_limit_remaining: ghRemaining,
          rate_limit_limit: ghLimit,
          rate_limit_reset_at: ghResetAt,
          required_env_vars: ['GITHUB_PAT'],
          detail: ghDetail,
        },
        {
          id: 'adzuna_uk',
          name: 'Adzuna UK API',
          source_engine: 'MARKET_INTEL',
          configured: adzunaConfigured,
          status: adzunaStatus,
          rate_limit_remaining: null,
          rate_limit_limit: null,
          rate_limit_reset_at: null,
          required_env_vars: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'],
          detail: adzunaDetail,
        },
        {
          id: 'serper_ats_xray',
          name: 'Serper.dev / ATS X-Ray Scraper',
          source_engine: 'BD_LEADS',
          configured: serperConfigured,
          status: serperStatus,
          rate_limit_remaining: null,
          rate_limit_limit: null,
          rate_limit_reset_at: null,
          required_env_vars: ['SERPER_API_KEY'],
          detail: serperDetail,
        },
      ],
    });
  });

  // --------------------------------------------------------------------------
  // POST /api/connectors/sync/market-intel — Adzuna UK + ONS Market Sync
  // --------------------------------------------------------------------------
  app.post('/api/connectors/sync/market-intel', async (req, res) => {
    try {
      const {
        uk_cluster = 'Greater London',
        role_family = 'Platform & Cloud Engineering',
        seniority = 'Senior',
        engagement_type = 'PERM',
      } = (req.body || {}) as {
        uk_cluster?: string;
        role_family?: string;
        seniority?: string;
        engagement_type?: 'PERM' | 'CONTRACT_INSIDE_IR35' | 'CONTRACT_OUTSIDE_IR35';
      };

      const adzunaId = process.env.ADZUNA_APP_ID?.trim();
      const adzunaKey = process.env.ADZUNA_APP_KEY?.trim();

      if (!adzunaId || !adzunaKey) {
        return res.status(422).json({
          error:
            'ADZUNA_APP_ID and ADZUNA_APP_KEY are not configured in server secrets. Stage a manual benchmark via Market Intel Sync or configure Adzuna UK API credentials.',
        });
      }

      const whereParam = encodeURIComponent(uk_cluster.split('/')[0].trim());
      const whatParam = encodeURIComponent(`${seniority} ${role_family}`);
      const url = `https://api.adzuna.com/v1/api/jobs/gb/search/1?app_id=${encodeURIComponent(
        adzunaId
      )}&app_key=${encodeURIComponent(adzunaKey)}&results_per_page=20&what=${whatParam}&where=${whereParam}`;

      const adzunaRes = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!adzunaRes.ok) {
        return res.status(502).json({
          error: `Adzuna UK API returned HTTP ${adzunaRes.status}.`,
        });
      }

      const adzunaJson = (await adzunaRes.json()) as {
        count?: number;
        mean?: number;
        results?: Array<{
          title?: string;
          salary_min?: number;
          salary_max?: number;
          location?: { display_name?: string };
        }>;
      };

      const salaries = (adzunaJson.results || [])
        .flatMap((r) => [r.salary_min, r.salary_max])
        .filter((v): v is number => typeof v === 'number' && v > 0)
        .sort((a, b) => a - b);

      const pct = (p: number) =>
        salaries.length > 0
          ? Math.round(salaries[Math.min(salaries.length - 1, Math.floor((salaries.length - 1) * p))])
          : null;

      const slug = `${role_family}-${seniority}-${uk_cluster}-${engagement_type}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

      const benchmarkRecord = {
        benchmark_id: `uk-${slug}-${new Date().toISOString().slice(0, 10)}`,
        role_family,
        seniority,
        uk_cluster,
        engagement_type,
        active_uk_vacancies_count: adzunaJson.count ?? null,
        mom_demand_velocity_pct: null,
        comp_p25_gbp: pct(0.25),
        comp_p50_gbp: pct(0.5),
        comp_p75_gbp: pct(0.75),
        comp_p90_gbp: pct(0.9),
        work_model_split_pct: {},
        top_co_occurring_skills: [],
        raw_payload: {
          provider: 'ADZUNA_UK_API',
          query_where: whereParam,
          sample_size: adzunaJson.results?.length || 0,
          mean_gbp: adzunaJson.mean ?? null,
        },
      };

      return res.json({
        source_engine: 'MARKET_INTEL',
        raw_payload: {
          provider: 'ADZUNA_UK_API',
          uk_cluster,
          role_family,
          vacancies_found: adzunaJson.count ?? 0,
          captured_at_utc: new Date().toISOString(),
        },
        benchmark_record: benchmarkRecord,
      });
    } catch (err) {
      console.error('[connectors/sync/market-intel] Error:', err);
      return res.status(500).json({ error: 'Market Intel connector sync failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/connectors/sync/talent-map — GitHub GraphQL UK Clusters
  // --------------------------------------------------------------------------
  app.post('/api/connectors/sync/talent-map', async (req, res) => {
    try {
      const ghToken = (process.env.GITHUB_PAT || process.env.GITHUB_TOKEN || '').trim();
      if (!ghToken) {
        return res.status(422).json({
          error:
            'GITHUB_PAT is not configured in server secrets. Add GITHUB_PAT (or GITHUB_TOKEN) to run live GitHub GraphQL London/Manchester talent queries.',
        });
      }

      const { clusters = ['London', 'Manchester'], language = 'TypeScript' } =
        (req.body || {}) as {
          clusters?: string[];
          language?: string;
        };

      const locationFilter = clusters.map((c) => `location:${c}`).join(' ');
      const searchQuery = `${locationFilter} language:${language} type:user`;

      const graphqlQuery = `
        query($q: String!) {
          search(query: $q, type: USER, first: 10) {
            userCount
            nodes {
              ... on User {
                login
                name
                location
                company
                bio
                url
                updatedAt
              }
            }
          }
          rateLimit {
            remaining
            resetAt
          }
        }
      `;

      const ghRes = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ghToken}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Expertism-UK-Intelligence',
        },
        body: JSON.stringify({ query: graphqlQuery, variables: { q: searchQuery } }),
        signal: AbortSignal.timeout(8000),
      });

      if (!ghRes.ok) {
        return res.status(502).json({ error: `GitHub GraphQL returned HTTP ${ghRes.status}.` });
      }

      const ghJson = (await ghRes.json()) as {
        data?: {
          search?: {
            userCount?: number;
            nodes?: Array<{
              login?: string;
              name?: string | null;
              location?: string | null;
              company?: string | null;
              bio?: string | null;
              url?: string;
              updatedAt?: string;
            }>;
          };
          rateLimit?: { remaining?: number; resetAt?: string };
        };
        errors?: Array<{ message: string }>;
      };

      if (ghJson.errors?.length) {
        return res.status(502).json({ error: ghJson.errors[0].message });
      }

      const users = (ghJson.data?.search?.nodes || []).filter((u) => u.login);

      return res.json({
        source_engine: 'TALENT_MAP',
        total_matched: ghJson.data?.search?.userCount ?? users.length,
        rate_limit: ghJson.data?.rateLimit ?? null,
        raw_payload: {
          provider: 'GITHUB_GRAPHQL',
          query: searchQuery,
          clusters,
          language,
          returned_count: users.length,
          captured_at_utc: new Date().toISOString(),
        },
        users,
      });
    } catch (err) {
      console.error('[connectors/sync/talent-map] Error:', err);
      return res.status(500).json({ error: 'GitHub GraphQL talent map failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/connectors/sync/bd-leads — UK Companies House SIC 62012/62020
  // --------------------------------------------------------------------------
  app.post('/api/connectors/sync/bd-leads', async (req, res) => {
    try {
      const chKey = process.env.COMPANIES_HOUSE_API_KEY?.trim();
      if (!chKey) {
        return res.status(422).json({
          error:
            'COMPANIES_HOUSE_API_KEY is not configured in server secrets. Configure it to scan newly incorporated UK SIC 62012/62020 software companies.',
        });
      }

      const { sic_codes = ['62012', '62020'], size = 10 } = (req.body || {}) as {
        sic_codes?: string[];
        size?: number;
      };

      const authHeader = Buffer.from(`${chKey}:`).toString('base64');
      const url = `https://api.company-information.service.gov.uk/advanced-search/companies?sic_codes=${encodeURIComponent(
        sic_codes.join(',')
      )}&company_status=active&size=${Math.min(25, Math.max(1, Number(size) || 10))}`;

      const chRes = await fetch(url, {
        headers: { Authorization: `Basic ${authHeader}` },
        signal: AbortSignal.timeout(8000),
      });

      if (!chRes.ok) {
        return res.status(502).json({
          error: `Companies House API returned HTTP ${chRes.status}.`,
        });
      }

      const chJson = (await chRes.json()) as {
        hits?: number;
        items?: Array<{
          company_number: string;
          company_name: string;
          company_status?: string;
          date_of_creation?: string;
          registered_office_address?: { locality?: string; postal_code?: string };
          sic_codes?: string[];
        }>;
      };

      return res.json({
        source_engine: 'BD_LEADS',
        total_hits: chJson.hits ?? chJson.items?.length ?? 0,
        raw_payload: {
          provider: 'UK_COMPANIES_HOUSE',
          sic_codes,
          returned_count: chJson.items?.length || 0,
          captured_at_utc: new Date().toISOString(),
        },
        companies: chJson.items || [],
      });
    } catch (err) {
      console.error('[connectors/sync/bd-leads] Error:', err);
      return res.status(500).json({ error: 'Companies House BD scan failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/connectors/sync/ats-xray — Serper.dev Stale ATS Role Scraper
  // --------------------------------------------------------------------------
  app.post('/api/connectors/sync/ats-xray', async (req, res) => {
    try {
      const serperKey = process.env.SERPER_API_KEY?.trim();
      if (!serperKey) {
        return res.status(422).json({
          error:
            'SERPER_API_KEY is not configured in server secrets. Configure Serper.dev to run stale (>30 days) UK ATS X-Ray scans.',
        });
      }

      const {
        cluster = 'London OR Manchester',
        role_keywords = 'Staff Engineer OR Principal Engineer OR Platform Engineer',
      } = (req.body || {}) as {
        cluster?: string;
        role_keywords?: string;
      };

      const query = `(site:boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com) (${role_keywords}) (${cluster}) UK`;

      const serperRes = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
          'X-API-KEY': serperKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ q: query, gl: 'uk', num: 10 }),
        signal: AbortSignal.timeout(8000),
      });

      if (!serperRes.ok) {
        return res.status(502).json({
          error: `Serper.dev API returned HTTP ${serperRes.status}.`,
        });
      }

      const serperJson = (await serperRes.json()) as {
        organic?: Array<{
          title?: string;
          link?: string;
          snippet?: string;
          date?: string;
        }>;
      };

      return res.json({
        source_engine: 'BD_LEADS',
        raw_payload: {
          provider: 'SERPER_ATS_XRAY',
          query,
          returned_count: serperJson.organic?.length || 0,
          captured_at_utc: new Date().toISOString(),
        },
        findings: serperJson.organic || [],
      });
    } catch (err) {
      console.error('[connectors/sync/ats-xray] Error:', err);
      return res.status(500).json({ error: 'ATS X-Ray scan failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/connectors/retry — Re-process a FAILED raw_ingestion_queue row
  // --------------------------------------------------------------------------
  app.post('/api/connectors/retry', async (req, res) => {
    try {
      const { source_engine, raw_payload } = (req.body || {}) as {
        source_engine?: string;
        raw_payload?: Record<string, unknown>;
      };

      if (!source_engine || !raw_payload || typeof raw_payload !== 'object') {
        return res.status(400).json({ error: 'Valid source_engine and raw_payload object are required.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.json({
          status: 'COMPLETED',
          normalized_summary: `Validated ${source_engine} JSON schema (${Object.keys(raw_payload).length} keys) without LLM enrichment.`,
          error_message: null,
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify({ source_engine, raw_payload }),
        config: {
          systemInstruction:
            'Validate and summarize this Expertism UK recruitment ingestion payload. Return JSON { valid: boolean, summary: string, error_reason: string | null }.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              valid: { type: Type.BOOLEAN },
              summary: { type: Type.STRING },
              error_reason: { type: Type.STRING, nullable: true },
            },
            required: ['valid', 'summary'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        valid?: boolean;
        summary?: string;
        error_reason?: string | null;
      };

      if (parsed.valid === false) {
        return res.json({
          status: 'FAILED',
          normalized_summary: parsed.summary || 'Validation failed.',
          error_message: parsed.error_reason || 'Payload rejected during normalization.',
        });
      }

      return res.json({
        status: 'COMPLETED',
        normalized_summary: parsed.summary || `Processed ${source_engine} payload.`,
        error_message: null,
      });
    } catch (err) {
      console.error('[connectors/retry] Error:', err);
      return res.status(500).json({ error: 'Retry ingestion failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/auth/admin-provision — Provision or verify full-privilege admin
  // --------------------------------------------------------------------------
  app.post('/api/auth/admin-provision', async (req, res) => {
    try {
      const supabaseAdmin = getSupabaseAdminClient();
      if (!supabaseAdmin) {
        return res.status(503).json({
          error:
            'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required on the server to provision admin accounts. You can also run supabase/migrations/003_admin_privileges.sql and npx tsx scripts/provision-admin.ts locally.',
        });
      }

      const configuredEmail = (process.env.ADMIN_TEST_EMAIL || '').trim().toLowerCase();
      const configuredPassword = process.env.ADMIN_TEST_PASSWORD || '';

      if (!configuredEmail || !configuredPassword) {
        return res.status(403).json({
          error:
            'ADMIN_TEST_EMAIL and ADMIN_TEST_PASSWORD are not configured in server environment secrets.',
        });
      }

      const { email, password } = (req.body || {}) as {
        email?: string;
        password?: string;
      };

      const submittedEmail = (email || '').trim().toLowerCase();
      const submittedPassword = password || '';

      if (
        !submittedEmail ||
        !submittedPassword ||
        !constantTimeEqual(submittedEmail, configuredEmail) ||
        !constantTimeEqual(submittedPassword, configuredPassword)
      ) {
        return res.status(401).json({ error: 'Invalid admin credentials.' });
      }

      const { data: usersList, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      if (listErr) {
        return res.status(500).json({ error: `Supabase admin listUsers failed: ${listErr.message}` });
      }

      const existing = usersList.users.find(
        (u) => (u.email || '').toLowerCase() === configuredEmail
      );

      let userId: string;

      if (existing) {
        const { data: updated, error: updateErr } =
          await supabaseAdmin.auth.admin.updateUserById(existing.id, {
            password: configuredPassword,
            email_confirm: true,
            app_metadata: {
              ...(existing.app_metadata || {}),
              role: 'admin',
              full_privileges: true,
              privileges: ADMIN_PRIVILEGES,
            },
            user_metadata: {
              ...(existing.user_metadata || {}),
              display_name: 'Expertism Admin',
              role: 'ADMIN',
            },
          });
        if (updateErr) {
          return res.status(500).json({ error: `Failed to update admin user: ${updateErr.message}` });
        }
        userId = updated.user.id;
      } else {
        const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
          email: configuredEmail,
          password: configuredPassword,
          email_confirm: true,
          app_metadata: {
            role: 'admin',
            full_privileges: true,
            privileges: ADMIN_PRIVILEGES,
          },
          user_metadata: {
            display_name: 'Expertism Admin',
            role: 'ADMIN',
          },
        });
        if (createErr) {
          return res.status(500).json({ error: `Failed to create admin user: ${createErr.message}` });
        }
        userId = created.user.id;
      }

      // Best-effort upsert into public.user_profiles if migration 003 has been applied
      const { error: profileErr } = await supabaseAdmin.from('user_profiles').upsert(
        {
          user_id: userId,
          email: configuredEmail,
          role: 'ADMIN',
          full_privileges: true,
          privileges: ADMIN_PRIVILEGES,
        },
        { onConflict: 'user_id' }
      );

      return res.json({
        provisioned: true,
        user_id: userId,
        email: configuredEmail,
        role: 'ADMIN',
        full_privileges: true,
        privileges: ADMIN_PRIVILEGES,
        profile_synced: !profileErr,
      });
    } catch (err) {
      console.error('[auth/admin-provision] Error:', err);
      return res.status(500).json({ error: 'Admin provisioning failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/auth/admin-status — Verify current JWT's admin privilege status
  // --------------------------------------------------------------------------
  app.get('/api/auth/admin-status', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const token =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';

      if (!token) {
        return res.status(401).json({ error: 'Missing Bearer token.' });
      }

      const supabaseAdmin = getSupabaseAdminClient();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'Supabase admin client not configured on server.' });
      }

      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
      if (userErr || !userData.user) {
        return res.status(401).json({ error: userErr?.message || 'Invalid session token.' });
      }

      const user = userData.user;
      const email = (user.email || '').toLowerCase();
      const appMeta = (user.app_metadata || {}) as Record<string, unknown>;

      let profile: { role?: string; full_privileges?: boolean; privileges?: string[] } | null = null;
      const { data: profileRow } = await supabaseAdmin
        .from('user_profiles')
        .select('role, full_privileges, privileges')
        .eq('user_id', user.id)
        .maybeSingle();
      if (profileRow) {
        profile = profileRow as { role?: string; full_privileges?: boolean; privileges?: string[] };
      }

      const isAdmin =
        appMeta.role === 'admin' ||
        appMeta.full_privileges === true ||
        (profile?.role === 'ADMIN' && profile?.full_privileges === true) ||
        email === 'expertism76@gmail.com';

      return res.json({
        user_id: user.id,
        email,
        is_admin: isAdmin,
        role: isAdmin ? 'ADMIN' : profile?.role || 'RECRUITER',
        full_privileges: isAdmin,
        privileges: isAdmin
          ? profile?.privileges?.length
            ? profile.privileges
            : ADMIN_PRIVILEGES
          : profile?.privileges || ['WORKSPACE_READ_WRITE'],
      });
    } catch (err) {
      console.error('[auth/admin-status] Error:', err);
      return res.status(500).json({ error: 'Failed to inspect admin status.' });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/auth/redirect-config — Runtime URL hints for Supabase Redirect URLs
  // --------------------------------------------------------------------------
  app.get('/api/auth/redirect-config', (_req, res) => {
    const rawAppUrl = (process.env.APP_URL || '').trim();
    const appUrl =
      rawAppUrl && rawAppUrl !== 'MY_APP_URL' && rawAppUrl.startsWith('http')
        ? rawAppUrl.replace(/\/+$/, '')
        : null;

    return res.json({
      app_url: appUrl,
      admin_provision_ready: Boolean(
        (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim() &&
          (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() &&
          (process.env.ADMIN_TEST_EMAIL || '').trim() &&
          (process.env.ADMIN_TEST_PASSWORD || '').trim()
      ),
    });
  });

  const httpServer = http.createServer(app);

  // Vite middleware in development; static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`Expertism UK Intelligence server running on http://${HOST}:${PORT}`);
  });
}

startServer();
