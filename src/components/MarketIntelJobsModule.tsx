import React, { useState } from 'react';
import {
  BarChart3,
  Briefcase,
  PlusCircle,
  RefreshCw,
  AlertTriangle,
  MapPin,
  TrendingUp,
  Edit3,
  X,
  Loader2,
  Sparkles,
  CheckCircle2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  UkMarketBenchmark,
  JobWithRelations,
  UkBdLead,
  BenchmarkFilter,
  UK_REGIONAL_CLUSTERS,
  EngagementType,
  JobStatus,
} from '../types/database';
import { SaveJobInput } from '../hooks/useExpertismData';
import { formatGbp } from '../lib/supabase';
import { sanitizeExternalUrl } from '../utils/marketMapUtils';

interface MarketIntelJobsModuleProps {
  benchmarks: UkMarketBenchmark[];
  jobs: JobWithRelations[];
  bdLeads: UkBdLead[];
  loadingBenchmarks: boolean;
  loadingJobs: boolean;
  filter: BenchmarkFilter;
  setFilter: React.Dispatch<React.SetStateAction<BenchmarkFilter>>;
  onSaveJob: (input: SaveJobInput) => Promise<unknown>;
  onSyncMarketIntel: (params: {
    uk_cluster: string;
    role_family: string;
    seniority: string;
    engagement_type: EngagementType;
    market_evidence?: string;
  }) => Promise<boolean>;
}

const ENGAGEMENT_OPTIONS: Array<{ value: EngagementType; label: string }> = [
  { value: 'PERM', label: 'Permanent (GBP Annual)' },
  { value: 'CONTRACT_INSIDE_IR35', label: 'Inside IR35 (GBP Day Rate)' },
  { value: 'CONTRACT_OUTSIDE_IR35', label: 'Outside IR35 (GBP Day Rate)' },
];

export const MarketIntelJobsModule: React.FC<MarketIntelJobsModuleProps> = ({
  benchmarks,
  jobs,
  bdLeads,
  loadingBenchmarks,
  loadingJobs,
  filter,
  setFilter,
  onSaveJob,
  onSyncMarketIntel,
}) => {
  // Job Create/Edit modal state
  const [isJobModalOpen, setIsJobModalOpen] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | undefined>(undefined);
  const [savingJob, setSavingJob] = useState(false);

  const [roleTitle, setRoleTitle] = useState('');
  const [seniorityLevel, setSeniorityLevel] = useState('Senior');
  const [clientId, setClientId] = useState<string>('');
  const [benchmarkId, setBenchmarkId] = useState<string>('');
  const [techStackStr, setTechStackStr] = useState('');
  const [ukCityOrRegion, setUkCityOrRegion] = useState<string>(UK_REGIONAL_CLUSTERS[0]);
  const [workModel, setWorkModel] = useState('HYBRID');
  const [onsiteDays, setOnsiteDays] = useState(2);
  const [budgetGbp, setBudgetGbp] = useState(95000);
  const [engagementType, setEngagementType] = useState<EngagementType>('PERM');
  const [feePct, setFeePct] = useState(20);
  const [status, setStatus] = useState<JobStatus>('OPEN');
  const [descriptionPlain, setDescriptionPlain] = useState('');
  const [applyUrl, setApplyUrl] = useState('');
  const [expandedJobDescriptions, setExpandedJobDescriptions] = useState<Record<string, boolean>>({});

  // Market Intel Sync modal state
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncingIntel, setSyncingIntel] = useState(false);
  const [syncCluster, setSyncCluster] = useState<string>(UK_REGIONAL_CLUSTERS[0]);
  const [syncRoleFamily, setSyncRoleFamily] = useState('Platform & Cloud Engineering');
  const [syncSeniority, setSyncSeniority] = useState('Principal');
  const [syncEngagement, setSyncEngagement] = useState<EngagementType>('PERM');
  const [syncEvidence, setSyncEvidence] = useState('');

  const openNewJobModal = () => {
    setEditingJobId(undefined);
    setRoleTitle('');
    setSeniorityLevel('Senior');
    setClientId(bdLeads[0]?.id || '');
    setBenchmarkId('');
    setTechStackStr('');
    setUkCityOrRegion(UK_REGIONAL_CLUSTERS[0]);
    setWorkModel('HYBRID');
    setOnsiteDays(2);
    setBudgetGbp(95000);
    setEngagementType('PERM');
    setFeePct(20);
    setStatus('OPEN');
    setDescriptionPlain('');
    setApplyUrl('');
    setIsJobModalOpen(true);
  };

  const openEditJobModal = (job: JobWithRelations) => {
    setEditingJobId(job.id);
    setRoleTitle(job.role_title);
    setSeniorityLevel(job.seniority_level);
    setClientId(job.client_id || '');
    setBenchmarkId(job.benchmark_id || '');
    setTechStackStr((job.tech_stack || []).join(', '));
    setUkCityOrRegion(job.uk_city_or_region);
    setWorkModel(job.work_model);
    setOnsiteDays(job.onsite_days_per_week ?? 0);
    setBudgetGbp(job.client_budget_gbp);
    setEngagementType((job.engagement_type as EngagementType) || 'PERM');
    setFeePct(job.fee_percentage ?? 20);
    setStatus(job.status);
    setDescriptionPlain(job.description_plain || job.description_summary || '');
    setApplyUrl(job.apply_url || '');
    setIsJobModalOpen(true);
  };

  const handleJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingJob(true);
    const saved = await onSaveJob({
      id: editingJobId,
      client_id: clientId || null,
      benchmark_id: benchmarkId || null,
      role_title: roleTitle.trim(),
      seniority_level: seniorityLevel.trim(),
      tech_stack: techStackStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      uk_city_or_region: ukCityOrRegion,
      work_model: workModel,
      onsite_days_per_week: Number(onsiteDays) || 0,
      client_budget_gbp: Number(budgetGbp) || 0,
      engagement_type: engagementType,
      fee_percentage: Number(feePct) || 20,
      description_plain: descriptionPlain.trim() || null,
      apply_url: applyUrl.trim() || null,
      status,
    });
    setSavingJob(false);
    if (saved) setIsJobModalOpen(false);
  };

  const handleSyncSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncingIntel(true);
    const ok = await onSyncMarketIntel({
      uk_cluster: syncCluster,
      role_family: syncRoleFamily.trim(),
      seniority: syncSeniority.trim(),
      engagement_type: syncEngagement,
      market_evidence: syncEvidence.trim() || undefined,
    });
    setSyncingIntel(false);
    if (ok) {
      setIsSyncModalOpen(false);
      setSyncEvidence('');
    }
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header Banner */}
      <section className="rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-bold">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>MODULE 1 • UK MARKET BENCHMARKS & JOB CALIBRATION</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            UK Compensation Intelligence & Active Briefs
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Live GBP (£) benchmarks across UK tech clusters and IR35 engagement models. Creating or editing a job brief triggers Prompt 1 feasibility calibration and friction alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            onClick={() => setIsSyncModalOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold border border-slate-700 flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4 text-emerald-400" />
            <span>Run Market Intel Sync</span>
          </button>

          <button
            onClick={openNewJobModal}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/20 flex items-center gap-2 transition-all"
          >
            <PlusCircle className="w-4 h-4 stroke-[2.5]" />
            <span>New Calibrated Job Brief</span>
          </button>
        </div>
      </section>

      {/* Benchmark Server-Side Filter Bar */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">UK Cluster</label>
          <select
            value={filter.uk_cluster}
            onChange={(e) => setFilter((f) => ({ ...f, uk_cluster: e.target.value }))}
            className="w-full bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
          >
            <option value="">All UK Clusters</option>
            {UK_REGIONAL_CLUSTERS.map((cluster) => (
              <option key={cluster} value={cluster}>
                {cluster}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Role Family</label>
          <input
            type="text"
            value={filter.role_family}
            onChange={(e) => setFilter((f) => ({ ...f, role_family: e.target.value }))}
            placeholder="e.g. Backend, ML, DevOps..."
            className="w-full bg-slate-950 text-slate-200 placeholder-slate-600 px-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Engagement / IR35</label>
          <select
            value={filter.engagement_type}
            onChange={(e) => setFilter((f) => ({ ...f, engagement_type: e.target.value }))}
            className="w-full bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
          >
            <option value="">All Engagement Models</option>
            {ENGAGEMENT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-end">
          <button
            onClick={() => setFilter({ uk_cluster: '', role_family: '', engagement_type: '' })}
            className="w-full py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 font-semibold transition-colors"
          >
            Reset Filters
          </button>
        </div>
      </section>

      {/* Benchmarks Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-emerald-400" />
            <span>UK Market Benchmarks ({benchmarks.length})</span>
          </h2>
        </div>

        {loadingBenchmarks ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-52 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse p-5" />
            ))}
          </div>
        ) : benchmarks.length === 0 ? (
          <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
            <p className="text-sm font-bold text-white">
              No UK benchmarks yet — create a job brief or run Market Intel sync
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Benchmarks store real GBP compensation percentiles (P25–P90), MoM demand velocity, and co-occurring stacks for UK regional clusters.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                onClick={() => setIsSyncModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 transition-colors"
              >
                Run Market Intel Sync
              </button>
              <button
                onClick={openNewJobModal}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 hover:bg-slate-700 transition-colors"
              >
                Create Job Brief
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {benchmarks.map((b) => {
              const rateSuffix = b.engagement_type === 'PERM' ? '/yr' : '/day';
              return (
                <div
                  key={b.id}
                  className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-4 hover:border-slate-700 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">
                        {b.engagement_type}
                      </span>
                      <h3 className="text-sm font-bold text-white mt-2">
                        {b.seniority} {b.role_family}
                      </h3>
                      <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 text-slate-500" />
                        <span>{b.uk_cluster}</span>
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <span className="text-[10px] text-slate-500 block">MoM Velocity</span>
                      <span
                        className={`text-xs font-bold ${
                          (b.mom_demand_velocity_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {b.mom_demand_velocity_pct !== null
                          ? `${b.mom_demand_velocity_pct > 0 ? '+' : ''}${b.mom_demand_velocity_pct}%`
                          : 'N/A'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800 font-mono text-[11px]">
                    <div>
                      <span className="text-slate-500 block text-[10px]">P25 / P50</span>
                      <span className="text-white font-bold">
                        {formatGbp(b.comp_p25_gbp)} — {formatGbp(b.comp_p50_gbp, rateSuffix)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">P75 / P90</span>
                      <span className="text-emerald-400 font-bold">
                        {formatGbp(b.comp_p75_gbp)} — {formatGbp(b.comp_p90_gbp, rateSuffix)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {b.top_co_occurring_skills.map((skill, idx) => (
                      <span
                        key={idx}
                        className="text-[10px] px-2 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800 font-mono"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                    <span>
                      Vacancies: <strong className="text-slate-300">{b.active_uk_vacancies_count ?? 'N/A'}</strong>
                    </span>
                    <span>{new Date(b.generated_at_utc).toLocaleDateString('en-GB')}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Client Briefs (jobs) */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-emerald-400" />
            <span>Active Client Briefs ({jobs.length})</span>
          </h2>
        </div>

        {loadingJobs ? (
          <div className="space-y-3">
            {[1, 2].map((idx) => (
              <div key={idx} className="h-32 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse" />
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
            <p className="text-sm font-bold text-white">No active client briefs in Supabase `jobs`</p>
            <p className="text-xs text-slate-400">
              Create your first UK client brief to run automated Prompt 1 feasibility calibration and detect budget/RTO/stack friction.
            </p>
            <button
              onClick={openNewJobModal}
              className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 transition-colors"
            >
              Create First Job Brief
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {jobs.map((job) => {
              const alerts = job.friction_alerts || [];
              const feasibility = job.feasibility_score_0_to_100;
              const safeApplyUrl = sanitizeExternalUrl(job.apply_url);
              const isDescExpanded = Boolean(expandedJobDescriptions[job.id]);
              const sections = job.description_sections;
              const hasFormattedDesc = Boolean(
                job.description_summary ||
                  job.description_plain ||
                  sections?.overview ||
                  sections?.responsibilities?.length ||
                  sections?.requirements?.length ||
                  sections?.benefits?.length
              );
              const displayCompanyName = job.uk_bd_leads?.company_name || job.company_name;
              const budgetDisplay =
                job.client_budget_gbp > 0
                  ? formatGbp(
                      job.client_budget_gbp,
                      job.engagement_type === 'PERM' ? '/yr' : '/day'
                    )
                  : job.salary_label || 'TBC';
              return (
                <div
                  key={job.id}
                  className="rounded-2xl bg-slate-900 border border-slate-800 p-5 sm:p-6 space-y-4 hover:border-slate-700 transition-colors"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                            job.status === 'OPEN'
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                              : job.status === 'FILLED'
                              ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          {job.status}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800">
                          {job.engagement_type}
                        </span>
                        {displayCompanyName && (
                          <span className="text-xs font-semibold text-teal-300">
                            {displayCompanyName}
                          </span>
                        )}
                        {job.contact_name && (
                          <span className="text-[11px] font-mono text-slate-400">
                            · Contact: {job.contact_name}
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-bold text-white">
                        {job.seniority_level ? `${job.seniority_level} ` : ''}
                        {job.role_title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 font-mono">
                        <span>{job.uk_city_or_region}</span>
                        <span>
                          {job.work_model} ({job.onsite_days_per_week}d/wk onsite)
                        </span>
                        <span className="text-emerald-400 font-bold">Budget: {budgetDisplay}</span>
                        <span>Fee: {job.fee_percentage}%</span>
                        {safeApplyUrl && (
                          <a
                            href={safeApplyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
                          >
                            <span>Source Spec</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-center">
                        <span className="text-[10px] text-slate-500 block font-mono">Feasibility</span>
                        <span
                          className={`text-sm font-black font-mono ${
                            (feasibility ?? 0) >= 75
                              ? 'text-emerald-400'
                              : (feasibility ?? 0) >= 50
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {feasibility !== null ? `${feasibility}%` : 'Pending'}
                        </span>
                      </div>

                      <button
                        onClick={() => openEditJobModal(job)}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Edit & Recalibrate</span>
                      </button>
                    </div>
                  </div>

                  {/* Clean formatted job description */}
                  {hasFormattedDesc && (
                    <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-3.5 space-y-2 text-xs text-slate-300">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                          Formatted Job Specification
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedJobDescriptions((prev) => ({
                              ...prev,
                              [job.id]: !prev[job.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                        >
                          <span>{isDescExpanded ? 'Hide Details' : 'Read Full Spec'}</span>
                          {isDescExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {job.description_summary && (
                        <p className="leading-relaxed text-slate-200">{job.description_summary}</p>
                      )}

                      {isDescExpanded && (
                        <div className="pt-2 border-t border-slate-800 space-y-2.5 text-[11px]">
                          {sections?.overview ? (
                            <p className="leading-relaxed text-slate-300 whitespace-pre-line">
                              {sections.overview}
                            </p>
                          ) : job.description_plain ? (
                            <p className="leading-relaxed text-slate-300 whitespace-pre-line">
                              {job.description_plain}
                            </p>
                          ) : null}

                          {sections?.responsibilities && sections.responsibilities.length > 0 && (
                            <div>
                              <div className="font-semibold text-slate-200 mb-1">
                                Responsibilities
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-slate-400">
                                {sections.responsibilities.map((item, idx) => (
                                  <li key={idx}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {sections?.requirements && sections.requirements.length > 0 && (
                            <div>
                              <div className="font-semibold text-slate-200 mb-1">Requirements</div>
                              <ul className="list-disc pl-4 space-y-0.5 text-slate-400">
                                {sections.requirements.map((item, idx) => (
                                  <li key={idx}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {sections?.benefits && sections.benefits.length > 0 && (
                            <div>
                              <div className="font-semibold text-slate-200 mb-1">Benefits</div>
                              <ul className="list-disc pl-4 space-y-0.5 text-slate-400">
                                {sections.benefits.map((item, idx) => (
                                  <li key={idx}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Friction Alert Badges */}
                  <div className="flex flex-wrap items-center gap-2">
                    {alerts.length > 0 ? (
                      alerts.map((alertCode, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] font-mono font-bold"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                          <span>{alertCode}</span>
                        </span>
                      ))
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>NO_FRICTION_ALERTS</span>
                      </span>
                    )}

                    {(job.tech_stack || []).map((tech, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-slate-950 text-slate-400 border border-slate-800 text-[11px] font-mono"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Job Create / Edit Modal */}
      {isJobModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full p-6 sm:p-8 space-y-5 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-white">
                  {editingJobId ? 'Edit & Recalibrate Job Brief' : 'Create Calibrated UK Job Brief'}
                </h3>
                <p className="text-xs text-slate-400">
                  Triggers Prompt 1 calibration against UK market benchmarks
                </p>
              </div>
              <button
                onClick={() => setIsJobModalOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleJobSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Role Title</label>
                  <input
                    type="text"
                    required
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    placeholder="e.g. Staff Platform Engineer"
                    className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Seniority</label>
                  <input
                    type="text"
                    required
                    value={seniorityLevel}
                    onChange={(e) => setSeniorityLevel(e.target.value)}
                    placeholder="e.g. Principal / Staff / Senior"
                    className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Client (uk_bd_leads)</label>
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="">Unassigned / Confidential</option>
                    {bdLeads.map((lead) => (
                      <option key={lead.id} value={lead.id}>
                        {lead.company_name} ({lead.domain})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Benchmark Link</label>
                  <select
                    value={benchmarkId}
                    onChange={(e) => setBenchmarkId(e.target.value)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="">Auto-match by Cluster & IR35</option>
                    {benchmarks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.seniority} {b.role_family} ({b.uk_cluster})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">UK Cluster</label>
                  <select
                    value={ukCityOrRegion}
                    onChange={(e) => setUkCityOrRegion(e.target.value)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  >
                    {UK_REGIONAL_CLUSTERS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Work Model</label>
                  <select
                    value={workModel}
                    onChange={(e) => setWorkModel(e.target.value)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="HYBRID">HYBRID</option>
                    <option value="REMOTE">REMOTE</option>
                    <option value="ONSITE">ONSITE</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Onsite Days / Wk</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={onsiteDays}
                    onChange={(e) => setOnsiteDays(Number(e.target.value))}
                    className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Engagement Model</label>
                  <select
                    value={engagementType}
                    onChange={(e) => setEngagementType(e.target.value as EngagementType)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  >
                    {ENGAGEMENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.value}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Client Budget (£ GBP)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={budgetGbp}
                    onChange={(e) => setBudgetGbp(Number(e.target.value))}
                    className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Fee % / Status</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={100}
                      value={feePct}
                      onChange={(e) => setFeePct(Number(e.target.value))}
                      className="w-20 bg-slate-950 text-white px-2 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                    />
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as JobStatus)}
                      className="flex-1 bg-slate-950 text-slate-200 px-2 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="ON_HOLD">ON_HOLD</option>
                      <option value="FILLED">FILLED</option>
                      <option value="CANCELLED">CANCELLED</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Tech Stack (comma-separated)</label>
                <input
                  type="text"
                  required
                  value={techStackStr}
                  onChange={(e) => setTechStackStr(e.target.value)}
                  placeholder="Rust, Kubernetes, Terraform, Kafka, AWS"
                  className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Job Description (Raw HTML/Markdown is automatically cleaned)
                </label>
                <textarea
                  rows={4}
                  value={descriptionPlain}
                  onChange={(e) => setDescriptionPlain(e.target.value)}
                  placeholder="Paste role overview, responsibilities, requirements, and benefits..."
                  className="w-full bg-slate-950 text-white p-3 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Application / Source URL (Optional)
                </label>
                <input
                  type="url"
                  value={applyUrl}
                  onChange={(e) => setApplyUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsJobModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 font-semibold hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingJob}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-2 disabled:opacity-60"
                >
                  {savingJob && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Save & Calibrate Brief</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Market Intel Sync Modal */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-bold text-white">Sync Prompt 1 UK Market Intel</h3>
              </div>
              <button
                onClick={() => setIsSyncModalOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSyncSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">UK Cluster</label>
                  <select
                    value={syncCluster}
                    onChange={(e) => setSyncCluster(e.target.value)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800"
                  >
                    {UK_REGIONAL_CLUSTERS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Engagement Model</label>
                  <select
                    value={syncEngagement}
                    onChange={(e) => setSyncEngagement(e.target.value as EngagementType)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800"
                  >
                    {ENGAGEMENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.value}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Role Family</label>
                  <input
                    type="text"
                    required
                    value={syncRoleFamily}
                    onChange={(e) => setSyncRoleFamily(e.target.value)}
                    className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Seniority</label>
                  <input
                    type="text"
                    required
                    value={syncSeniority}
                    onChange={(e) => setSyncSeniority(e.target.value)}
                    className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Live Market Evidence / Job Feed Notes (Optional)
                </label>
                <textarea
                  rows={3}
                  value={syncEvidence}
                  onChange={(e) => setSyncEvidence(e.target.value)}
                  placeholder="Paste observed UK salary bands (£), active vacancy counts, or stack demand notes. Leave blank to flag unverified numeric fields as null."
                  className="w-full bg-slate-950 text-white p-3 rounded-xl border border-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsSyncModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={syncingIntel}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-2 disabled:opacity-60"
                >
                  {syncingIntel && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Extract & Save Benchmark</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
