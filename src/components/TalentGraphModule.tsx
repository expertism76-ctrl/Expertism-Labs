import React, { useState } from 'react';
import {
  Users,
  Search,
  Lock,
  ShieldAlert,
  ShieldCheck,
  PlusCircle,
  Send,
  X,
  MapPin,
  Code2,
  Loader2,
  ExternalLink,
  Ban,
} from 'lucide-react';
import {
  UkTalentGoldenRecord,
  JobWithRelations,
  TalentFilter,
  UK_REGIONAL_CLUSTERS,
  UkRtwConfidence,
  OutreachTier,
  GdprSuppressionEntry,
} from '../types/database';
import { CreateCandidateInput } from '../hooks/useExpertismData';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

interface TalentGraphModuleProps {
  candidates: UkTalentGoldenRecord[];
  jobs: JobWithRelations[];
  gdprSuppressionList: GdprSuppressionEntry[];
  loading: boolean;
  filter: TalentFilter;
  setFilter: React.Dispatch<React.SetStateAction<TalentFilter>>;
  onSuppressGdpr: (candidate: UkTalentGoldenRecord, reason?: string) => Promise<boolean>;
  onMapToJob: (jobId: string, candidate: UkTalentGoldenRecord) => Promise<boolean>;
  onCreateCandidate: (input: CreateCandidateInput) => Promise<boolean>;
}

const POPULAR_UK_LANGUAGES = ['TypeScript', 'Python', 'Go', 'Rust', 'Java', 'C#', 'Scala', 'C++'];
const DEFAULT_GDPR_REASON = 'Candidate requested removal / Right to be forgotten';

export const TalentGraphModule: React.FC<TalentGraphModuleProps> = ({
  candidates,
  jobs,
  gdprSuppressionList,
  loading,
  filter,
  setFilter,
  onSuppressGdpr,
  onMapToJob,
  onCreateCandidate,
}) => {
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [suppressingId, setSuppressingId] = useState<string | null>(null);
  const [mappingBusy, setMappingBusy] = useState(false);
  const [isSuppressionModalOpen, setIsSuppressionModalOpen] = useState(false);

  // Two-step GDPR Confirmation Dialog state
  const [confirmSuppressCandidate, setConfirmSuppressCandidate] =
    useState<UkTalentGoldenRecord | null>(null);
  const [suppressReason, setSuppressReason] = useState(DEFAULT_GDPR_REASON);

  // Add Candidate modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('London');
  const [regionCluster, setRegionCluster] = useState<string>(UK_REGIONAL_CLUSTERS[0]);
  const [rtwConfidence, setRtwConfidence] = useState<UkRtwConfidence>('HIGH');
  const [currentTitle, setCurrentTitle] = useState('');
  const [currentEmployer, setCurrentEmployer] = useState('');
  const [employerDomain, setEmployerDomain] = useState('');
  const [seniority, setSeniority] = useState('Senior');
  const [languagesStr, setLanguagesStr] = useState('TypeScript, Python');
  const [frameworksStr, setFrameworksStr] = useState('React, AWS, PostgreSQL');
  const [flightRiskScore, setFlightRiskScore] = useState(72);
  const [outreachTier, setOutreachTier] = useState<OutreachTier>('TIER_A_MANUAL_BESPOKE');
  const [linkedinOrEmail, setLinkedinOrEmail] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [personalizedHook, setPersonalizedHook] = useState('');

  // Keep drawer synchronized with live candidate state (optimistic updates + realtime)
  const selectedCandidate = selectedCandidateId
    ? candidates.find((c) => c.candidate_golden_id === selectedCandidateId) || null
    : null;

  const suppressedHashSet = new Set(
    gdprSuppressionList.map((entry) => entry.email_or_profile_sha256.toLowerCase())
  );

  const toggleLanguageFilter = (lang: string) => {
    setFilter((prev) => ({
      ...prev,
      languages: prev.languages.includes(lang)
        ? prev.languages.filter((l) => l !== lang)
        : [...prev.languages, lang],
    }));
  };

  const openSuppressConfirm = (candidate: UkTalentGoldenRecord) => {
    setSuppressReason(DEFAULT_GDPR_REASON);
    setConfirmSuppressCandidate(candidate);
  };

  const handleConfirmSuppress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmSuppressCandidate) return;
    setSuppressingId(confirmSuppressCandidate.candidate_golden_id);
    const ok = await onSuppressGdpr(
      confirmSuppressCandidate,
      suppressReason.trim() || DEFAULT_GDPR_REASON
    );
    setSuppressingId(null);
    if (ok) {
      setConfirmSuppressCandidate(null);
    }
  };

  const handleMapToJob = async () => {
    if (
      !selectedCandidate ||
      selectedCandidate.do_not_contact ||
      suppressedHashSet.has(selectedCandidate.candidate_golden_id.toLowerCase())
    ) {
      return;
    }
    const targetJob = selectedJobId || jobs.find((j) => j.status === 'OPEN')?.id;
    if (!targetJob) return;
    setMappingBusy(true);
    await onMapToJob(targetJob, selectedCandidate);
    setMappingBusy(false);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    const ok = await onCreateCandidate({
      full_name: fullName,
      city,
      region_cluster: regionCluster,
      commutable_hubs: [city],
      uk_rtw_confidence: rtwConfidence,
      current_title: currentTitle,
      current_employer: currentEmployer,
      current_employer_domain: employerDomain,
      estimated_seniority: seniority,
      primary_languages: languagesStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      frameworks_and_cloud: frameworksStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      flight_risk_score: Number(flightRiskScore),
      triggered_signals: ['MANUAL_VERIFICATION'],
      outreach_tier: outreachTier,
      personalized_hook: personalizedHook,
      linkedin_slug_or_email: linkedinOrEmail,
      gdpr_source_urls: sourceUrl ? [sourceUrl] : ['https://github.com'],
    });
    setCreating(false);
    if (ok) {
      setIsAddOpen(false);
      setFullName('');
      setCurrentTitle('');
      setCurrentEmployer('');
      setEmployerDomain('');
      setLinkedinOrEmail('');
      setSourceUrl('');
      setPersonalizedHook('');
    }
  };

  const openJobs = jobs.filter((j) => j.status === 'OPEN');

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <section className="rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-bold">
            <Users className="w-3.5 h-3.5" />
            <span>MODULE 2 • WHOLE-MARKET UK TALENT GRAPH</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Deduplicated UK Engineering Graph (GIN-Indexed)
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Server-side Supabase filtering via GIN array containment on{' '}
            <code className="text-emerald-400">primary_languages</code>, UK cluster, flight risk, and automatic non-poach / UK GDPR Art 6(1)(f) suppression locks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setIsSuppressionModalOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 flex items-center gap-2 transition-colors"
          >
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            <span>GDPR Registry ({gdprSuppressionList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/20 flex items-center gap-2"
          >
            <PlusCircle className="w-4 h-4 stroke-[2.5]" />
            <span>Add Verified UK Engineer</span>
          </button>
        </div>
      </section>

      {/* Server-side Filter Panel */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Search Name / Title / Employer
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filter.search_query}
                onChange={(e) => setFilter((f) => ({ ...f, search_query: e.target.value }))}
                placeholder="Query Supabase..."
                className="w-full bg-slate-950 text-white placeholder-slate-600 pl-8 pr-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Region Cluster (.eq)
            </label>
            <select
              value={filter.region_cluster}
              onChange={(e) => setFilter((f) => ({ ...f, region_cluster: e.target.value }))}
              className="w-full bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
            >
              <option value="">All UK Clusters</option>
              {UK_REGIONAL_CLUSTERS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Min Flight Risk (.gte): <strong className="text-emerald-400">{filter.min_flight_risk}%</strong>
            </label>
            <input
              type="range"
              min={0}
              max={95}
              step={5}
              value={filter.min_flight_risk}
              onChange={(e) => setFilter((f) => ({ ...f, min_flight_risk: Number(e.target.value) }))}
              className="w-full accent-emerald-500 mt-2"
            />
          </div>

          <div className="flex items-end">
            <label className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
              <span className="text-slate-300 font-semibold">Contactable Only (do_not_contact=false)</span>
              <input
                type="checkbox"
                checked={filter.only_contactable}
                onChange={(e) => setFilter((f) => ({ ...f, only_contactable: e.target.checked }))}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
          </div>
        </div>

        {/* GIN .contains('primary_languages', ...) chips */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
          <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
            <Code2 className="w-3.5 h-3.5 text-emerald-400" />
            GIN Language Filter:
          </span>
          {POPULAR_UK_LANGUAGES.map((lang) => {
            const active = filter.languages.includes(lang);
            return (
              <button
                key={lang}
                type="button"
                onClick={() => toggleLanguageFilter(lang)}
                className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {lang}
              </button>
            );
          })}
          {filter.languages.length > 0 && (
            <button
              type="button"
              onClick={() => setFilter((f) => ({ ...f, languages: [] }))}
              className="text-[11px] text-emerald-400 hover:underline ml-auto"
            >
              Clear stack filters
            </button>
          )}
        </div>
      </section>

      {/* Candidate List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-44 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : candidates.length === 0 ? (
        <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-white">No UK candidates match the current server query</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Add a verified UK engineer or relax your language / flight-risk / contactable filters.
          </p>
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
          >
            Add UK Engineer
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {candidates.map((cand) => {
            const locked =
              cand.do_not_contact || suppressedHashSet.has(cand.candidate_golden_id.toLowerCase());
            return (
              <div
                key={cand.candidate_golden_id}
                onClick={() => setSelectedCandidateId(cand.candidate_golden_id)}
                className={`rounded-2xl border p-5 space-y-3.5 cursor-pointer transition-all ${
                  locked
                    ? 'bg-slate-950/90 border-rose-500/40 opacity-85 hover:border-rose-400'
                    : 'bg-slate-900 border-slate-800 hover:border-emerald-500/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-white">{cand.full_name}</h3>
                      {locked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-bold">
                          <Lock className="w-3 h-3" />
                          <span>LOCKED: {cand.block_reason || 'GDPR_SUPPRESSED'}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-mono font-bold">
                          <ShieldCheck className="w-3 h-3" />
                          <span>{cand.outreach_tier || 'READY'}</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      {cand.current_title || 'Role Unspecified'} •{' '}
                      <span className="text-teal-300 font-semibold">{cand.current_employer || 'Unknown'}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 font-mono">
                      <MapPin className="w-3 h-3" />
                      <span>{cand.region_cluster || cand.city || 'UK'}</span>
                      <span>• RTW: {cand.uk_rtw_confidence || 'UNKNOWN'}</span>
                    </p>
                  </div>

                  <div className="text-right font-mono shrink-0">
                    <span className="text-[10px] text-slate-500 block">Flight Risk</span>
                    <span
                      className={`text-base font-black ${
                        (cand.flight_risk_score ?? 0) >= 75
                          ? 'text-rose-400'
                          : (cand.flight_risk_score ?? 0) >= 50
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {cand.flight_risk_score ?? '—'}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[...(cand.primary_languages || []), ...(cand.frameworks_and_cloud || [])]
                    .slice(0, 7)
                    .map((skill, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-slate-300"
                      >
                        {skill}
                      </span>
                    ))}
                </div>

                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-slate-500 truncate max-w-[200px]">
                    SHA: {cand.candidate_golden_id.slice(0, 14)}...
                  </span>

                  <button
                    type="button"
                    disabled={locked}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedCandidateId(cand.candidate_golden_id);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-colors ${
                      locked
                        ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        : 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500 hover:text-slate-950 border border-emerald-500/30'
                    }`}
                  >
                    {locked ? <Ban className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                    <span>{locked ? 'Outreach Disabled' : 'Open Dossier / Map'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Candidate Dossier Slide-Over Drawer */}
      {selectedCandidate && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm"
          onClick={() => setSelectedCandidateId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-slate-900 border-l border-slate-800 h-full overflow-y-auto p-6 sm:p-7 space-y-6 shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400">
                    {selectedCandidate.candidate_golden_id.slice(0, 16)}...
                  </span>
                  {(selectedCandidate.do_not_contact ||
                    suppressedHashSet.has(selectedCandidate.candidate_golden_id.toLowerCase())) && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300">
                      {selectedCandidate.block_reason || 'GDPR_SUPPRESSED'}
                    </span>
                  )}
                </div>
                <h3 className="text-xl font-bold text-white mt-2">{selectedCandidate.full_name}</h3>
                <p className="text-xs text-slate-400">
                  {selectedCandidate.current_title} • {selectedCandidate.current_employer} (
                  {selectedCandidate.current_employer_domain || 'domain unknown'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCandidateId(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(selectedCandidate.do_not_contact ||
              suppressedHashSet.has(selectedCandidate.candidate_golden_id.toLowerCase())) && (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/40 flex items-start gap-3 text-xs text-rose-200">
                <Lock className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Candidate Locked — Outreach &amp; Mapping Disabled</p>
                  <p className="text-[11px] opacity-85 mt-0.5">
                    Block reason:{' '}
                    <code className="font-mono">
                      {selectedCandidate.block_reason || 'GDPR_SUPPRESSED'}
                    </code>
                    . All outreach and job submission actions are disabled across Expertism.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs font-mono">
              <div>
                <span className="text-slate-500 block text-[10px]">Region / City</span>
                <span className="text-white font-bold">
                  {selectedCandidate.region_cluster || selectedCandidate.city || 'UK'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Flight Risk Score</span>
                <span className="text-emerald-400 font-bold">
                  {selectedCandidate.flight_risk_score ?? 'N/A'}%
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Seniority / Tenure</span>
                <span className="text-white font-bold">
                  {selectedCandidate.estimated_seniority || 'N/A'} ({selectedCandidate.tenure_months ?? '?'}m)
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">UK RTW Confidence</span>
                <span className="text-teal-300 font-bold">
                  {selectedCandidate.uk_rtw_confidence || 'UNKNOWN'}
                </span>
              </div>
            </div>

            {selectedCandidate.personalized_hook && (
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs">
                <span className="text-[10px] font-mono uppercase text-emerald-400 font-bold">
                  Personalized Outreach Hook
                </span>
                <p className="text-slate-300 leading-relaxed">{selectedCandidate.personalized_hook}</p>
              </div>
            )}

            {/* UK GDPR Art 6(1)(f) Audit Trail */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-[11px]">
              <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
                <ShieldCheck className="w-4 h-4" />
                <span>UK GDPR &amp; PECR Audit Trail</span>
              </div>
              <p className="text-slate-300 font-mono">{selectedCandidate.gdpr_lawful_basis}</p>
              <p className="text-slate-500 font-mono">
                Captured: {new Date(selectedCandidate.gdpr_captured_at_utc).toLocaleString('en-GB')}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {(selectedCandidate.gdpr_source_urls || []).map((url, idx) => (
                  <a
                    key={idx}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-cyan-400 hover:underline font-mono"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Source {idx + 1}</span>
                  </a>
                ))}
              </div>
            </div>

            {/* Map Candidate to Open Job */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3 text-xs">
              <label className="block font-bold text-white">Submit / Map to Active Job Brief</label>
              <div className="flex gap-2">
                <select
                  disabled={
                    selectedCandidate.do_not_contact ||
                    suppressedHashSet.has(selectedCandidate.candidate_golden_id.toLowerCase()) ||
                    openJobs.length === 0
                  }
                  value={selectedJobId || openJobs[0]?.id || ''}
                  onChange={(e) => setSelectedJobId(e.target.value)}
                  className="flex-1 bg-slate-900 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 disabled:opacity-50"
                >
                  {openJobs.length === 0 ? (
                    <option value="">No OPEN jobs available</option>
                  ) : (
                    openJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.role_title} ({j.uk_bd_leads?.company_name || j.uk_city_or_region})
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  disabled={
                    selectedCandidate.do_not_contact ||
                    suppressedHashSet.has(selectedCandidate.candidate_golden_id.toLowerCase()) ||
                    openJobs.length === 0 ||
                    mappingBusy
                  }
                  onClick={handleMapToJob}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 font-bold flex items-center gap-1.5"
                >
                  {mappingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Map to Job</span>
                </button>
              </div>
            </div>

            {/* Prominent UK GDPR Opt-Out / Suppress Button */}
            <div className="pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={
                  selectedCandidate.do_not_contact ||
                  suppressedHashSet.has(selectedCandidate.candidate_golden_id.toLowerCase()) ||
                  suppressingId === selectedCandidate.candidate_golden_id
                }
                onClick={() => openSuppressConfirm(selectedCandidate)}
                className="w-full py-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 disabled:cursor-not-allowed text-rose-300 border border-rose-500/40 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
              >
                {suppressingId === selectedCandidate.candidate_golden_id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldAlert className="w-4 h-4" />
                )}
                <span>
                  {selectedCandidate.do_not_contact ||
                  suppressedHashSet.has(selectedCandidate.candidate_golden_id.toLowerCase())
                    ? 'Permanently Suppressed (GDPR_SUPPRESSED)'
                    : 'UK GDPR Opt-Out / Suppress'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UK GDPR Opt-Out Confirmation Dialog */}
      <Dialog
        open={Boolean(confirmSuppressCandidate)}
        onOpenChange={(open) => {
          if (!open) setConfirmSuppressCandidate(null);
        }}
      >
        <DialogContent className="text-xs" onClose={() => setConfirmSuppressCandidate(null)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-300">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              <span>Confirm UK GDPR Right to Erasure / Opt-Out</span>
            </DialogTitle>
            <DialogDescription>
              This executes a permanent two-step suppression for{' '}
              <strong className="text-white">{confirmSuppressCandidate?.full_name}</strong>: inserting their SHA-256 hash into{' '}
              <code className="text-rose-300">gdpr_suppression_list</code> and locking{' '}
              <code className="text-rose-300">uk_talent_golden_records</code> (<code className="text-rose-300">do_not_contact = true</code>, <code className="text-rose-300">block_reason = &apos;GDPR_SUPPRESSED&apos;</code>).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmSuppress} className="space-y-4">
            <div>
              <label className="block font-semibold text-slate-300 mb-1">
                Suppression Audit Reason
              </label>
              <input
                type="text"
                required
                value={suppressReason}
                onChange={(e) => setSuppressReason(e.target.value)}
                className="w-full bg-slate-950 text-white px-3 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-rose-500"
              />
            </div>

            <DialogFooter>
              <button
                type="button"
                onClick={() => setConfirmSuppressCandidate(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  confirmSuppressCandidate
                    ? suppressingId === confirmSuppressCandidate.candidate_golden_id
                    : false
                }
                className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-bold flex items-center gap-2"
              >
                {confirmSuppressCandidate &&
                  suppressingId === confirmSuppressCandidate.candidate_golden_id && (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  )}
                <span>Confirm Permanent Suppression</span>
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Candidate Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-w-xl text-xs" onClose={() => setIsAddOpen(false)}>
          <DialogHeader>
            <DialogTitle>Add Verified UK Engineer</DialogTitle>
            <DialogDescription>
              Deduplicates via deterministic SHA-256 hash and checks <code className="text-emerald-400">gdpr_suppression_list</code> before insertion.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Oliver Bennett"
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  LinkedIn Slug or Email (SHA-256 Key)
                </label>
                <input
                  type="text"
                  required
                  value={linkedinOrEmail}
                  onChange={(e) => setLinkedinOrEmail(e.target.value)}
                  placeholder="in/oliver-bennett-uk"
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Current Title</label>
                <input
                  type="text"
                  required
                  value={currentTitle}
                  onChange={(e) => setCurrentTitle(e.target.value)}
                  placeholder="Principal Rust Engineer"
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Current Employer</label>
                <input
                  type="text"
                  required
                  value={currentEmployer}
                  onChange={(e) => setCurrentEmployer(e.target.value)}
                  placeholder="Monzo Bank"
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Employer Domain</label>
                <input
                  type="text"
                  required
                  value={employerDomain}
                  onChange={(e) => setEmployerDomain(e.target.value)}
                  placeholder="monzo.com"
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">UK Region Cluster</label>
                <select
                  value={regionCluster}
                  onChange={(e) => setRegionCluster(e.target.value)}
                  className="w-full bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800"
                >
                  {UK_REGIONAL_CLUSTERS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">UK RTW Confidence</label>
                <select
                  value={rtwConfidence}
                  onChange={(e) => setRtwConfidence(e.target.value as UkRtwConfidence)}
                  className="w-full bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800"
                >
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Primary Languages (comma-separated)
                </label>
                <input
                  type="text"
                  value={languagesStr}
                  onChange={(e) => setLanguagesStr(e.target.value)}
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Frameworks &amp; Cloud</label>
                <input
                  type="text"
                  value={frameworksStr}
                  onChange={(e) => setFrameworksStr(e.target.value)}
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Seniority</label>
                <input
                  type="text"
                  value={seniority}
                  onChange={(e) => setSeniority(e.target.value)}
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Flight Risk (0-100)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={flightRiskScore}
                  onChange={(e) => setFlightRiskScore(Number(e.target.value))}
                  className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Outreach Tier</label>
                <select
                  value={outreachTier}
                  onChange={(e) => setOutreachTier(e.target.value as OutreachTier)}
                  className="w-full bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800"
                >
                  <option value="TIER_A_MANUAL_BESPOKE">TIER_A_MANUAL_BESPOKE</option>
                  <option value="TIER_B_SEMI_AUTO">TIER_B_SEMI_AUTO</option>
                  <option value="TIER_C_NURTURE">TIER_C_NURTURE</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">UK GDPR Source URL</label>
              <input
                type="url"
                required
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://github.com/..."
                className="w-full bg-slate-950 text-white px-3 py-2 rounded-xl border border-slate-800"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">Personalized Hook</label>
              <textarea
                rows={2}
                value={personalizedHook}
                onChange={(e) => setPersonalizedHook(e.target.value)}
                className="w-full bg-slate-950 text-white p-2.5 rounded-xl border border-slate-800"
              />
            </div>

            <DialogFooter>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold flex items-center gap-2 disabled:opacity-60"
              >
                {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save Golden Record</span>
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* UK GDPR Suppression Registry Dialog */}
      <Dialog open={isSuppressionModalOpen} onOpenChange={setIsSuppressionModalOpen}>
        <DialogContent className="max-w-2xl text-xs" onClose={() => setIsSuppressionModalOpen(false)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              <span>Permanent UK GDPR Suppression Registry</span>
            </DialogTitle>
            <DialogDescription className="font-mono">
              Table: gdpr_suppression_list (Never Purged — SHA-256 Opt-Out Hashes)
            </DialogDescription>
          </DialogHeader>

          {gdprSuppressionList.length === 0 ? (
            <div className="p-6 rounded-2xl bg-slate-950 border border-slate-800 text-center text-slate-400">
              No suppressed SHA-256 hashes recorded yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {gdprSuppressionList.map((entry) => (
                <div
                  key={entry.email_or_profile_sha256}
                  className="p-3 rounded-xl bg-slate-950 border border-rose-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <code className="text-[11px] text-rose-300 font-mono break-all block">
                      {entry.email_or_profile_sha256}
                    </code>
                    <span className="text-[11px] text-slate-300 font-semibold block">
                      Reason: {entry.suppression_reason}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                    {new Date(entry.suppressed_at_utc).toLocaleString('en-GB')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
