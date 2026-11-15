import React, { useState } from 'react';
import {
  GitPullRequest,
  AlertTriangle,
  Clock,
  Layers,
  PlusCircle,
  Loader2,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  JobSubmissionWithDetails,
  JobWithRelations,
  UkTalentGoldenRecord,
  SUBMISSION_STAGES,
  SubmissionStage,
} from '../types/database';

interface PipelineOverlapModuleProps {
  submissions: JobSubmissionWithDetails[];
  jobs: JobWithRelations[];
  candidates: UkTalentGoldenRecord[];
  activeOverlapMap: Map<string, JobSubmissionWithDetails[]>;
  slaBreachedMap: Map<string, number>;
  loading: boolean;
  onMoveStage: (
    submission: JobSubmissionWithDetails,
    nextStage: SubmissionStage,
    declineReason?: string
  ) => Promise<boolean>;
  onCreateSubmission: (jobId: string, candidate: UkTalentGoldenRecord) => Promise<boolean>;
}

export const PipelineOverlapModule: React.FC<PipelineOverlapModuleProps> = ({
  submissions,
  jobs,
  candidates,
  activeOverlapMap,
  slaBreachedMap,
  loading,
  onMoveStage,
  onCreateSubmission,
}) => {
  const [jobFilter, setJobFilter] = useState<string>('ALL');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Quick Map Submission Modal
  const [isMapModalOpen, setIsMapModalOpen] = useState(false);
  const [mapJobId, setMapJobId] = useState<string>('');
  const [mapCandidateId, setMapCandidateId] = useState<string>('');
  const [creatingSub, setCreatingSub] = useState(false);

  const openJobs = jobs.filter((j) => j.status === 'OPEN');
  const contactableCandidates = candidates.filter((c) => !c.do_not_contact);

  const filteredSubmissions = submissions.filter(
    (s) => jobFilter === 'ALL' || s.job_id === jobFilter
  );

  const handleStageChange = async (
    sub: JobSubmissionWithDetails,
    nextStage: SubmissionStage
  ) => {
    setUpdatingId(sub.id);
    await onMoveStage(sub, nextStage);
    setUpdatingId(null);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetJobId = mapJobId || openJobs[0]?.id;
    const targetCandidate =
      contactableCandidates.find((c) => c.candidate_golden_id === mapCandidateId) ||
      contactableCandidates[0];
    if (!targetJobId || !targetCandidate) return;

    setCreatingSub(true);
    const ok = await onCreateSubmission(targetJobId, targetCandidate);
    setCreatingSub(false);
    if (ok) setIsMapModalOpen(false);
  };

  const overlapEntries = Array.from(activeOverlapMap.entries());

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <section className="rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-bold">
            <GitPullRequest className="w-3.5 h-3.5" />
            <span>MODULE 4 • MULTI-CLIENT PIPELINE & 48H SLA TRACKER</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Live Submission Pipeline & Collision Prevention
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Joined <code className="text-emerald-400">job_submissions</code> across competing UK clients. Stage transitions automatically stamp <code className="text-emerald-400">t1_cv_submitted_at</code> through <code className="text-emerald-400">t4_offer_signed_at</code> and flag &gt;48h client feedback SLA breaches in red.
          </p>
        </div>

        <button
          onClick={() => setIsMapModalOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/20 flex items-center gap-2 shrink-0"
        >
          <PlusCircle className="w-4 h-4 stroke-[2.5]" />
          <span>Map Candidate to Job</span>
        </button>
      </section>

      {/* Multi-Client Overlap Side-by-Side Comparison Banner */}
      {overlapEntries.length > 0 && (
        <section className="rounded-2xl bg-amber-950/30 border border-amber-500/40 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              <span>
                Multi-Client Overlap Alert ({overlapEntries.length} candidate
                {overlapEntries.length > 1 ? 's' : ''} in competing processes)
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {overlapEntries.map(([candId, competingSubs]) => {
              const cand = competingSubs[0]?.uk_talent_golden_records;
              return (
                <div
                  key={candId}
                  className="rounded-xl bg-slate-950/90 border border-amber-500/30 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <span className="text-xs font-bold text-white">
                        {cand?.full_name || candId}
                      </span>
                      <span className="text-[11px] text-slate-400 ml-2">
                        {cand?.current_title} @ {cand?.current_employer}
                      </span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold">
                      Multi-Client Overlap ({competingSubs.length} Active Bids)
                    </span>
                  </div>

                  {/* Side-by-side competing client processes */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {competingSubs.map((cs) => (
                      <div
                        key={cs.id}
                        className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs space-y-1"
                      >
                        <div className="font-bold text-emerald-400">
                          {cs.jobs?.uk_bd_leads?.company_name || 'Client Brief'}
                        </div>
                        <div className="text-white font-semibold">{cs.jobs?.role_title}</div>
                        <div className="flex items-center justify-between text-[11px] font-mono pt-1">
                          <span className="text-amber-300 font-bold">{cs.stage}</span>
                          {slaBreachedMap.has(cs.id) && (
                            <span className="text-rose-400 font-bold">
                              SLA {slaBreachedMap.get(cs.id)}h
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Filter by Job */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 border border-slate-800 p-4 text-xs">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-400" />
          <span className="font-semibold text-slate-300">Filter by Client Job Brief:</span>
        </div>
        <select
          value={jobFilter}
          onChange={(e) => setJobFilter(e.target.value)}
          className="bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 min-w-[260px]"
        >
          <option value="ALL">All Jobs ({submissions.length} submissions)</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.role_title} — {j.uk_bd_leads?.company_name || j.uk_city_or_region}
            </option>
          ))}
        </select>
      </div>

      {/* Submissions Pipeline Table */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-24 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : filteredSubmissions.length === 0 ? (
        <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-white">No pipeline submissions yet</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Map a verified UK candidate to an OPEN job brief to track SLA timestamps and detect multi-client overlaps in real time.
          </p>
          <button
            onClick={() => setIsMapModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
          >
            Map Candidate to Job
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSubmissions.map((sub) => {
            const candidate = sub.uk_talent_golden_records;
            const job = sub.jobs;
            const overlapList = activeOverlapMap.get(sub.candidate_golden_id);
            const hasOverlap = Boolean(overlapList && overlapList.length > 1);
            const breachHours = slaBreachedMap.get(sub.id);
            const isSlaBreach = breachHours !== undefined;

            return (
              <div
                key={sub.id}
                className={`rounded-2xl border p-4 sm:p-5 transition-all space-y-3 ${
                  isSlaBreach
                    ? 'bg-rose-950/25 border-rose-500/60 shadow-lg shadow-rose-500/10'
                    : hasOverlap
                    ? 'bg-slate-900 border-amber-500/40'
                    : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">
                        {candidate?.full_name || sub.candidate_golden_id}
                      </span>

                      {hasOverlap && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          <span>Multi-Client Overlap ({overlapList?.length})</span>
                        </span>
                      )}

                      {isSlaBreach && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[10px] font-mono font-bold">
                          <Clock className="w-3 h-3 text-rose-400" />
                          <span>48H SLA BREACH ({breachHours}h since CV_SUBMITTED)</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-300">
                      Brief: <strong className="text-emerald-400">{job?.role_title || sub.job_id}</strong>{' '}
                      • Client: {job?.uk_bd_leads?.company_name || 'Confidential'} ({job?.uk_city_or_region})
                    </p>

                    {/* SLA Timestamp Badges */}
                    <div className="flex flex-wrap gap-3 text-[10px] font-mono text-slate-400 pt-1">
                      <span>T0 Mapped: {new Date(sub.t0_mapped_at).toLocaleDateString('en-GB')}</span>
                      {sub.t1_cv_submitted_at && (
                        <span className={isSlaBreach ? 'text-rose-300 font-bold' : 'text-cyan-300'}>
                          T1 CV: {new Date(sub.t1_cv_submitted_at).toLocaleString('en-GB')}
                        </span>
                      )}
                      {sub.t2_client_feedback_at && (
                        <span className="text-emerald-300">
                          T2 Feedback: {new Date(sub.t2_client_feedback_at).toLocaleDateString('en-GB')}
                        </span>
                      )}
                      {sub.t3_offer_extended_at && (
                        <span className="text-amber-300">
                          T3 Offer: {new Date(sub.t3_offer_extended_at).toLocaleDateString('en-GB')}
                        </span>
                      )}
                      {sub.t4_offer_signed_at && (
                        <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          T4 Signed: {new Date(sub.t4_offer_signed_at).toLocaleDateString('en-GB')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Stage Selector */}
                  <div className="flex items-center gap-2 shrink-0">
                    {updatingId === sub.id && (
                      <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                    )}
                    <select
                      disabled={updatingId === sub.id}
                      value={sub.stage}
                      onChange={(e) =>
                        handleStageChange(sub, e.target.value as SubmissionStage)
                      }
                      className="bg-slate-950 text-xs font-mono font-bold text-emerald-400 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      {SUBMISSION_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Competing processes summary inline when overlapping */}
                {hasOverlap && overlapList && (
                  <div className="pt-2 border-t border-amber-500/20 flex flex-wrap gap-2 text-[11px]">
                    <span className="text-amber-300 font-semibold">Competing Processes:</span>
                    {overlapList.map((comp) => (
                      <span
                        key={comp.id}
                        className={`px-2 py-0.5 rounded font-mono border ${
                          comp.id === sub.id
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300'
                        }`}
                      >
                        {comp.jobs?.uk_bd_leads?.company_name || 'Client'} — {comp.jobs?.role_title} [{comp.stage}]
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Map Candidate to Job Modal */}
      {isMapModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white">Map Candidate to Active Job</h3>
              <button
                onClick={() => setIsMapModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {openJobs.length === 0 || contactableCandidates.length === 0 ? (
              <p className="text-slate-400 leading-relaxed">
                You need at least one <strong>OPEN</strong> job in Module 1 and one contactable candidate (
                <code>do_not_contact = false</code>) in Module 2 before mapping a submission.
              </p>
            ) : (
              <form onSubmit={handleCreateSubmit} className="space-y-4">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Active Job Brief</label>
                  <select
                    value={mapJobId || openJobs[0].id}
                    onChange={(e) => setMapJobId(e.target.value)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800"
                  >
                    {openJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.role_title} ({j.uk_bd_leads?.company_name || j.uk_city_or_region})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Contactable UK Candidate
                  </label>
                  <select
                    value={mapCandidateId || contactableCandidates[0].candidate_golden_id}
                    onChange={(e) => setMapCandidateId(e.target.value)}
                    className="w-full bg-slate-950 text-slate-200 px-3 py-2.5 rounded-xl border border-slate-800"
                  >
                    {contactableCandidates.map((c) => (
                      <option key={c.candidate_golden_id} value={c.candidate_golden_id}>
                        {c.full_name} — {c.current_title} ({c.current_employer})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsMapModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingSub}
                    className="px-5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold flex items-center gap-2"
                  >
                    {creatingSub && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Create Submission</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
