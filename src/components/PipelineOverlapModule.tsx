import React, { useState } from 'react';
import {
  GitPullRequest,
  AlertTriangle,
  Clock,
  Layers,
  PlusCircle,
  Loader2,
  CheckCircle2,
  ChevronDown,
  LayoutGrid,
  List,
  GripVertical,
  Lock,
} from 'lucide-react';
import {
  JobSubmissionWithDetails,
  JobWithRelations,
  UkTalentGoldenRecord,
  SUBMISSION_STAGES,
  SubmissionStage,
} from '../types/database';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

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

const STAGE_LABELS: Record<SubmissionStage, string> = {
  MAPPED: 'Mapped',
  OUTREACH_SENT: 'Outreach Sent',
  SCREENED: 'Screened',
  CV_SUBMITTED: 'CV Submitted',
  INTERVIEW_1: 'Interview 1',
  INTERVIEW_FINAL: 'Final Interview',
  OFFER_EXTENDED: 'Offer Extended',
  PLACED: 'Placed',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
};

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
  const [viewMode, setViewMode] = useState<'KANBAN' | 'LIST'>('KANBAN');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [draggedSubId, setDraggedSubId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<SubmissionStage | null>(null);
  const [openOverlapDropdownId, setOpenOverlapDropdownId] = useState<string | null>(null);

  // Quick Map Submission Modal
  const [isMapModalOpen, setIsMapModalOpen] = useState(false);
  const [mapJobId, setMapJobId] = useState<string>('');
  const [mapCandidateId, setMapCandidateId] = useState<string>('');
  const [creatingSub, setCreatingSub] = useState(false);

  // Decline / Reject Reason Modal
  const [pendingDecline, setPendingDecline] = useState<{
    sub: JobSubmissionWithDetails;
    stage: 'REJECTED' | 'WITHDRAWN';
  } | null>(null);
  const [declineReason, setDeclineReason] = useState('');

  const openJobs = jobs.filter((j) => j.status === 'OPEN');
  const contactableCandidates = candidates.filter((c) => !c.do_not_contact);

  const filteredSubmissions = submissions.filter(
    (s) => jobFilter === 'ALL' || s.job_id === jobFilter
  );

  const handleStageChange = async (
    sub: JobSubmissionWithDetails,
    nextStage: SubmissionStage
  ) => {
    if (sub.stage === nextStage) return;
    if (nextStage === 'REJECTED' || nextStage === 'WITHDRAWN') {
      setDeclineReason(sub.decline_or_reject_reason || '');
      setPendingDecline({ sub, stage: nextStage });
      return;
    }
    setUpdatingId(sub.id);
    await onMoveStage(sub, nextStage);
    setUpdatingId(null);
  };

  const handleDropOnStage = async (targetStage: SubmissionStage) => {
    setDragOverStage(null);
    if (!draggedSubId) return;
    const draggedSub = submissions.find((s) => s.id === draggedSubId);
    setDraggedSubId(null);
    if (!draggedSub || draggedSub.stage === targetStage) return;
    await handleStageChange(draggedSub, targetStage);
  };

  const handleDeclineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingDecline) return;
    setUpdatingId(pendingDecline.sub.id);
    await onMoveStage(
      pendingDecline.sub,
      pendingDecline.stage,
      declineReason.trim() || undefined
    );
    setUpdatingId(null);
    setPendingDecline(null);
    setDeclineReason('');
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

  const renderOverlapBadge = (sub: JobSubmissionWithDetails) => {
    const overlapList = activeOverlapMap.get(sub.candidate_golden_id);
    if (!overlapList || overlapList.length <= 1) return null;

    const otherRoles = overlapList.filter((item) => item.id !== sub.id);
    const otherCount = otherRoles.length;
    const isDropdownOpen = openOverlapDropdownId === sub.id;

    return (
      <div className="relative">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpenOverlapDropdownId(isDropdownOpen ? null : sub.id);
          }}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold transition-colors"
        >
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>
            Active in {otherCount} other role{otherCount > 1 ? 's' : ''}
          </span>
          <ChevronDown
            className={`w-3 h-3 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {isDropdownOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute left-0 top-full mt-1.5 z-30 w-64 rounded-xl bg-slate-950 border border-amber-500/40 shadow-2xl p-2.5 space-y-1.5"
          >
            <div className="text-[10px] font-mono uppercase text-amber-300 font-bold border-b border-slate-800 pb-1">
              Competing UK Client Processes
            </div>
            {otherRoles.map((comp) => (
              <div
                key={comp.id}
                className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] space-y-0.5"
              >
                <div className="font-bold text-emerald-400">
                  {comp.jobs?.uk_bd_leads?.company_name || 'Confidential Client'}
                </div>
                <div className="text-slate-200 truncate">{comp.jobs?.role_title || comp.job_id}</div>
                <div className="text-[10px] font-mono text-amber-300">{comp.stage}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-12" onClick={() => setOpenOverlapDropdownId(null)}>
      {/* Header */}
      <section className="rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-bold">
            <GitPullRequest className="w-3.5 h-3.5" />
            <span>MODULE 4 • MULTI-CLIENT KANBAN & 48H SLA RADAR</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Multi-Client Kanban Pipeline & SLA Watchdog
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Drag and drop candidate cards across all 10 stages (or use stage selectors) with optimistic updates, automatic rollback on error, real-time <code className="text-emerald-400">t1</code>–<code className="text-emerald-400">t4</code> SLA timestamps, and competing-client overlap protection.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsMapModalOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/20 flex items-center gap-2 shrink-0"
        >
          <PlusCircle className="w-4 h-4 stroke-[2.5]" />
          <span>Map Candidate to Job</span>
        </button>
      </section>

      {/* Multi-Client Overlap Summary Banner */}
      {overlapEntries.length > 0 && (
        <section className="rounded-2xl bg-amber-950/30 border border-amber-500/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-amber-300 font-bold text-xs sm:text-sm">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <span>
              Multi-Client Overlap Alert: {overlapEntries.length} candidate
              {overlapEntries.length > 1 ? 's are' : ' is'} active across competing client processes simultaneously.
            </span>
          </div>
          <span className="text-[11px] font-mono text-amber-200/80">
            Click &ldquo;Active in X other roles&rdquo; on any card to inspect competing clients
          </span>
        </section>
      )}

      {/* Filter & View Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 border border-slate-800 p-4 text-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-slate-300">Filter Brief:</span>
          </div>
          <select
            value={jobFilter}
            onChange={(e) => setJobFilter(e.target.value)}
            className="bg-slate-950 text-slate-200 px-3 py-2 rounded-xl border border-slate-800 min-w-[240px]"
          >
            <option value="ALL">All Jobs ({submissions.length} submissions)</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.role_title} — {j.uk_bd_leads?.company_name || j.uk_city_or_region}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-1">
          <button
            type="button"
            onClick={() => setViewMode('KANBAN')}
            className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold flex items-center gap-1.5 transition-colors ${
              viewMode === 'KANBAN'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Kanban Board</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('LIST')}
            className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold flex items-center gap-1.5 transition-colors ${
              viewMode === 'LIST'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>List View</span>
          </button>
        </div>
      </div>

      {/* Board / List Content */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-44 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : filteredSubmissions.length === 0 ? (
        <div className="rounded-2xl bg-slate-900 border border-dashed border-slate-700 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-white">No pipeline submissions yet</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Map a verified UK candidate to an OPEN job brief to track SLA timestamps and detect multi-client overlaps in real time.
          </p>
          <button
            type="button"
            onClick={() => setIsMapModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
          >
            Map Candidate to Job
          </button>
        </div>
      ) : viewMode === 'KANBAN' ? (
        /* 10-Column Horizontal Drag-and-Drop Kanban Board */
        <div className="flex gap-4 overflow-x-auto pb-4 items-start">
          {SUBMISSION_STAGES.map((stage) => {
            const stageSubs = filteredSubmissions.filter((s) => s.stage === stage);
            const isDropTarget = dragOverStage === stage;
            const isTerminalNegative = stage === 'REJECTED' || stage === 'WITHDRAWN';
            const isPlaced = stage === 'PLACED';

            return (
              <div
                key={stage}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStage !== stage) setDragOverStage(stage);
                }}
                onDragLeave={() => {
                  if (dragOverStage === stage) setDragOverStage(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnStage(stage);
                }}
                className={`w-72 shrink-0 rounded-2xl border p-3 space-y-3 min-h-[340px] transition-colors ${
                  isDropTarget
                    ? 'bg-emerald-950/25 border-emerald-400'
                    : isTerminalNegative
                    ? 'bg-slate-950/70 border-slate-800/80'
                    : isPlaced
                    ? 'bg-emerald-950/10 border-emerald-500/30'
                    : 'bg-slate-900/80 border-slate-800'
                }`}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between px-1 pb-2 border-b border-slate-800/80">
                  <div>
                    <span
                      className={`text-[11px] font-mono font-bold block ${
                        isPlaced
                          ? 'text-emerald-400'
                          : isTerminalNegative
                          ? 'text-rose-300'
                          : stage === 'CV_SUBMITTED'
                          ? 'text-cyan-300'
                          : 'text-white'
                      }`}
                    >
                      {stage}
                    </span>
                    <span className="text-[10px] text-slate-500">{STAGE_LABELS[stage]}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-slate-950 border border-slate-800 font-mono text-[11px] font-bold text-slate-300">
                    {stageSubs.length}
                  </span>
                </div>

                {/* Column Cards */}
                <div className="space-y-2.5">
                  {stageSubs.length === 0 ? (
                    <div className="py-8 text-center text-[11px] text-slate-600 font-mono border border-dashed border-slate-800/70 rounded-xl">
                      Drop card here
                    </div>
                  ) : (
                    stageSubs.map((sub) => {
                      const candidate = sub.uk_talent_golden_records;
                      const job = sub.jobs;
                      const breachHours = slaBreachedMap.get(sub.id);
                      const isSlaBreach = breachHours !== undefined;
                      const isDragging = draggedSubId === sub.id;
                      const isUpdating = updatingId === sub.id;
                      const isCandidateLocked = Boolean(candidate?.do_not_contact);

                      return (
                        <div
                          key={sub.id}
                          draggable={!isUpdating}
                          onDragStart={() => setDraggedSubId(sub.id)}
                          onDragEnd={() => {
                            setDraggedSubId(null);
                            setDragOverStage(null);
                          }}
                          className={`rounded-xl border p-3.5 space-y-2.5 cursor-grab active:cursor-grabbing transition-all ${
                            isDragging ? 'opacity-50 scale-[0.98]' : ''
                          } ${
                            isSlaBreach
                              ? 'bg-rose-950/35 border-rose-500 shadow-lg shadow-rose-500/15'
                              : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          {/* Top row: Name + Drag handle */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-white truncate">
                                  {candidate?.full_name || sub.candidate_golden_id.slice(0, 12)}
                                </span>
                                {isUpdating && (
                                  <Loader2 className="w-3 h-3 text-emerald-400 animate-spin shrink-0" />
                                )}
                              </div>
                              <p className="text-[11px] text-slate-400 truncate">
                                {candidate?.current_title || 'Candidate'}
                              </p>
                            </div>
                            <GripVertical className="w-3.5 h-3.5 text-slate-600 shrink-0 mt-0.5" />
                          </div>

                          {/* Brief & Client */}
                          <div className="text-[11px] bg-slate-900/90 border border-slate-800/80 rounded-lg p-2 space-y-0.5">
                            <div className="font-semibold text-emerald-400 truncate">
                              {job?.role_title || sub.job_id}
                            </div>
                            <div className="text-slate-400 truncate">
                              {job?.uk_bd_leads?.company_name || 'Client Brief'} •{' '}
                              {job?.uk_city_or_region || 'UK'}
                            </div>
                          </div>

                          {/* Alerts: 48h Client SLA Breach + Overlap + GDPR/Non-Poach Lock */}
                          {(isSlaBreach ||
                            (activeOverlapMap.get(sub.candidate_golden_id)?.length ?? 0) > 1 ||
                            isCandidateLocked) && (
                            <div className="flex flex-wrap gap-1.5">
                              {isSlaBreach && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-500 text-rose-200 text-[10px] font-mono font-bold">
                                  <Clock className="w-3 h-3 text-rose-400" />
                                  <span>48h Client SLA Breach ({breachHours}h)</span>
                                </span>
                              )}

                              {renderOverlapBadge(sub)}

                              {isCandidateLocked && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-950 border border-rose-500/50 text-rose-300 text-[10px] font-mono font-bold">
                                  <Lock className="w-3 h-3" />
                                  <span>{candidate?.block_reason || 'DO_NOT_CONTACT'}</span>
                                </span>
                              )}
                            </div>
                          )}

                          {/* SLA Timestamp line */}
                          <div className="text-[10px] font-mono text-slate-500 space-y-0.5">
                            {sub.t1_cv_submitted_at && (
                              <div className={isSlaBreach ? 'text-rose-300 font-bold' : 'text-cyan-300'}>
                                T1 CV: {new Date(sub.t1_cv_submitted_at).toLocaleDateString('en-GB')}
                              </div>
                            )}
                            {sub.t2_client_feedback_at && (
                              <div className="text-emerald-300">
                                T2 Feedback: {new Date(sub.t2_client_feedback_at).toLocaleDateString('en-GB')}
                              </div>
                            )}
                            {sub.t3_offer_extended_at && (
                              <div className="text-amber-300">
                                T3 Offer: {new Date(sub.t3_offer_extended_at).toLocaleDateString('en-GB')}
                              </div>
                            )}
                            {sub.t4_offer_signed_at && (
                              <div className="text-emerald-400 font-bold flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>
                                  T4 Placed: {new Date(sub.t4_offer_signed_at).toLocaleDateString('en-GB')}
                                </span>
                              </div>
                            )}
                            {sub.decline_or_reject_reason && (
                              <div className="text-rose-300 truncate" title={sub.decline_or_reject_reason}>
                                Reason: {sub.decline_or_reject_reason}
                              </div>
                            )}
                          </div>

                          {/* Stage Move Dropdown */}
                          <select
                            disabled={isUpdating}
                            value={sub.stage}
                            onChange={(e) =>
                              handleStageChange(sub, e.target.value as SubmissionStage)
                            }
                            className="w-full bg-slate-900 text-[11px] font-mono font-bold text-emerald-400 px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 cursor-pointer"
                          >
                            {SUBMISSION_STAGES.map((st) => (
                              <option key={st} value={st}>
                                Move to: {st}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List View */
        <div className="space-y-3">
          {filteredSubmissions.map((sub) => {
            const candidate = sub.uk_talent_golden_records;
            const job = sub.jobs;
            const breachHours = slaBreachedMap.get(sub.id);
            const isSlaBreach = breachHours !== undefined;
            const hasOverlap = (activeOverlapMap.get(sub.candidate_golden_id)?.length ?? 0) > 1;
            const isCandidateLocked = Boolean(candidate?.do_not_contact);

            return (
              <div
                key={sub.id}
                className={`rounded-2xl border p-4 sm:p-5 transition-all space-y-3 ${
                  isSlaBreach
                    ? 'bg-rose-950/30 border-rose-500 shadow-lg shadow-rose-500/10'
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

                      {renderOverlapBadge(sub)}

                      {isSlaBreach && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-500 text-rose-200 text-[10px] font-mono font-bold">
                          <Clock className="w-3 h-3 text-rose-400" />
                          <span>48h Client SLA Breach ({breachHours}h)</span>
                        </span>
                      )}

                      {isCandidateLocked && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-950 border border-rose-500/50 text-rose-300 text-[10px] font-mono font-bold">
                          <Lock className="w-3 h-3" />
                          <span>{candidate?.block_reason || 'DO_NOT_CONTACT'}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-300">
                      Brief:{' '}
                      <strong className="text-emerald-400">{job?.role_title || sub.job_id}</strong>{' '}
                      • Client: {job?.uk_bd_leads?.company_name || 'Confidential'} (
                      {job?.uk_city_or_region})
                    </p>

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
              </div>
            );
          })}
        </div>
      )}

      {/* Map Candidate to Job Dialog */}
      <Dialog open={isMapModalOpen} onOpenChange={setIsMapModalOpen}>
        <DialogContent className="text-xs" onClose={() => setIsMapModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>Map Candidate to Active Job</DialogTitle>
            <DialogDescription>
              Create a tracked submission in <code className="text-emerald-400">job_submissions</code> with automatic multi-client overlap detection.
            </DialogDescription>
          </DialogHeader>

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

              <DialogFooter>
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
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Decline / Reject Reason Dialog */}
      <Dialog
        open={Boolean(pendingDecline)}
        onOpenChange={(open) => {
          if (!open) setPendingDecline(null);
        }}
      >
        <DialogContent className="text-xs" onClose={() => setPendingDecline(null)}>
          <DialogHeader>
            <DialogTitle>Record {pendingDecline?.stage} Reason</DialogTitle>
            <DialogDescription>
              Capturing why{' '}
              <strong className="text-white">
                {pendingDecline?.sub.uk_talent_golden_records?.full_name || 'this candidate'}
              </strong>{' '}
              moved to <code className="text-rose-300">{pendingDecline?.stage}</code> feeds Prompt 4 bottleneck telemetry.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleDeclineSubmit} className="space-y-4">
            <div>
              <label className="block font-semibold text-slate-300 mb-1">
                Decline / Reject Reason
              </label>
              <textarea
                rows={3}
                required
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                placeholder="e.g. Budget below £110k expectations, RTO 4 days/wk friction, counter-offer accepted..."
                className="w-full bg-slate-950 text-white p-3 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <DialogFooter>
              <button
                type="button"
                onClick={() => setPendingDecline(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pendingDecline ? updatingId === pendingDecline.sub.id : false}
                className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-bold flex items-center gap-2"
              >
                {pendingDecline && updatingId === pendingDecline.sub.id && (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                <span>Confirm {pendingDecline?.stage}</span>
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
