import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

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
  app.use(express.json({ limit: '2mb' }));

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

  // Vite middleware in development; static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, HOST, () => {
    console.log(`Expertism UK Intelligence server running on http://${HOST}:${PORT}`);
  });
}

startServer();
