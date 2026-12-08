import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileJson,
  Loader2,
  Mail,
  Send,
  Trash2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AtsExportSettings,
  AtsLeadExportPayload,
  AtsSyncRecord,
  ExpertismTransferEnvelopeV1,
  MarketMapCompany,
} from '../../types/marketMap';
import {
  buildTestAtsPayload,
  copyTransferJsonToClipboard,
  DEFAULT_ATS_ENDPOINT_PATH,
  deriveAtsOrigin,
  dispatchAtsExport,
  downloadTransferJsonFile,
  EXPERTISM_ATS_URL,
  formatTransferCountsSummary,
  getTransferEntityCounts,
  normalizeAtsPath,
  PostMessageHandoffResult,
  resolveAtsTargetUrl,
  resolveAtsWindowUrl,
} from '../../utils/atsExport';

interface ExportToAtsModalProps {
  isOpen: boolean;
  onClose: () => void;
  mapName: string;
  allCompanies: MarketMapCompany[];
  scopedCompanies: MarketMapCompany[] | null;
  scopedLabel: string | null;
  atsSettings: AtsExportSettings;
  lastAtsExport: AtsSyncRecord | null;
  isExporting: boolean;
  onSaveSettings: (next: AtsExportSettings) => AtsExportSettings;
  onClearSettings: () => void;
  onBuildEnvelope: (
    companies: MarketMapCompany[],
    excludeClientDnp: boolean
  ) => ExpertismTransferEnvelopeV1;
  onBuildPayload: (
    companies: MarketMapCompany[],
    excludeClientDnp: boolean
  ) => AtsLeadExportPayload;
  onSendToAtsWindow: (
    companies: MarketMapCompany[],
    options?: {
      overrideSettings?: AtsExportSettings;
      excludeClientDnp?: boolean;
    }
  ) => Promise<PostMessageHandoffResult>;
  onPublish: (
    companies: MarketMapCompany[],
    options: {
      overrideSettings: AtsExportSettings;
      excludeClientDnp: boolean;
    }
  ) => Promise<{
    ok: boolean;
    error?: string;
    summary?: AtsLeadExportPayload['summary'];
    targetUrl?: string;
  }>;
}

const RECEIVER_PROMPT_TEMPLATE = `Add an incoming transfer receiver to Expertism_ATS supporting the "expertism.transfer.v1" envelope:
1. Direct Window Handoff (postMessage):
   - On mount (and when receiving { type: "EXPERTISM_HUB_HANDSHAKE" }), post { type: "EXPERTISM_ATS_READY" } back to window.opener / event.source targeting the verified Expertism Talent Hub origin.
   - Listen for message events with type === "EXPERTISM_EXPORT_PAYLOAD" (validating event.origin) and import payload.data: { clients, jobs, candidates, submissions, resumes, emailTemplates }.
2. JSON File / Clipboard Import & Optional REST POST /api/leads/import:
   - Parse JSON matching { schema: "expertism.transfer.v1", sourceApp: "Expertism Talent Hub", targetApp: "Expertism_ATS", exportedAt, data: { clients, jobs, candidates, submissions, resumes, emailTemplates } }.
   - Upsert clients into Companies/Clients, client.contacts into Contacts/Hiring Managers, jobs into Job Leads (status: "LEAD"), and emailTemplates into Outreach Templates.`;

export const ExportToAtsModal: React.FC<ExportToAtsModalProps> = ({
  isOpen,
  onClose,
  mapName,
  allCompanies,
  scopedCompanies,
  scopedLabel,
  atsSettings,
  lastAtsExport,
  isExporting,
  onSaveSettings,
  onClearSettings,
  onBuildEnvelope,
  onBuildPayload,
  onSendToAtsWindow,
  onPublish,
}) => {
  const [appUrl, setAppUrl] = useState(atsSettings.appOrEndpointUrl || EXPERTISM_ATS_URL);
  const [endpointPath, setEndpointPath] = useState(
    atsSettings.endpointPath || DEFAULT_ATS_ENDPOINT_PATH
  );
  const [customHeaderName, setCustomHeaderName] = useState(atsSettings.customHeaderName || '');
  const [customHeaderValue, setCustomHeaderValue] = useState(atsSettings.customHeaderValue || '');
  const [showHeaderValue, setShowHeaderValue] = useState(false);
  const [excludeDnp, setExcludeDnp] = useState(atsSettings.excludeClientDnp ?? true);
  const [useScopedOnly, setUseScopedOnly] = useState(Boolean(scopedCompanies?.length));

  const [isHandingOff, setIsHandingOff] = useState(false);
  const [testingRest, setTestingRest] = useState(false);
  const [transferFeedback, setTransferFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    title: string;
    detail?: string;
    showFallbackHint?: boolean;
  } | null>(null);
  const [showRestOptions, setShowRestOptions] = useState(false);
  const [showReceiverHelper, setShowReceiverHelper] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setAppUrl(atsSettings.appOrEndpointUrl || EXPERTISM_ATS_URL);
    setEndpointPath(atsSettings.endpointPath || DEFAULT_ATS_ENDPOINT_PATH);
    setCustomHeaderName(atsSettings.customHeaderName || '');
    setCustomHeaderValue(atsSettings.customHeaderValue || '');
    setExcludeDnp(atsSettings.excludeClientDnp ?? true);
    setUseScopedOnly(Boolean(scopedCompanies && scopedCompanies.length > 0));
    setTransferFeedback(null);
    setIsHandingOff(false);
  }, [isOpen, atsSettings, scopedCompanies]);

  const targetCompanies = useMemo(() => {
    if (useScopedOnly && scopedCompanies && scopedCompanies.length > 0) {
      return scopedCompanies;
    }
    return allCompanies;
  }, [useScopedOnly, scopedCompanies, allCompanies]);

  const envelopePreview = useMemo(
    () => onBuildEnvelope(targetCompanies, excludeDnp),
    [onBuildEnvelope, targetCompanies, excludeDnp]
  );

  const counts = useMemo(() => getTransferEntityCounts(envelopePreview), [envelopePreview]);

  const payloadPreview = useMemo(
    () => onBuildPayload(targetCompanies, excludeDnp),
    [onBuildPayload, targetCompanies, excludeDnp]
  );

  const windowTargetUrl = useMemo(() => resolveAtsWindowUrl(appUrl), [appUrl]);
  const derivedOrigin = useMemo(() => deriveAtsOrigin(appUrl), [appUrl]);
  const resolvedRestUrl = useMemo(
    () => resolveAtsTargetUrl(appUrl, endpointPath),
    [appUrl, endpointPath]
  );

  if (!isOpen) return null;

  const currentCandidateSettings: AtsExportSettings = {
    appOrEndpointUrl: appUrl.trim(),
    endpointPath: normalizeAtsPath(endpointPath),
    customHeaderName: customHeaderName.trim(),
    customHeaderValue: customHeaderValue.trim(),
    excludeClientDnp: excludeDnp,
    alsoSyncSupabase: atsSettings.alsoSyncSupabase ?? false,
  };

  const handleDownloadTransferFile = () => {
    const { filename, counts: fileCounts } = downloadTransferJsonFile(envelopePreview);
    const summaryText = formatTransferCountsSummary(fileCounts);
    setTransferFeedback({
      tone: 'success',
      title: `Downloaded ${filename}`,
      detail: `Exported ${summaryText} (schema: expertism.transfer.v1).`,
    });
    toast.success(`Downloaded ${filename}`, { description: summaryText });
  };

  const handleCopyTransferJson = async () => {
    try {
      const { counts: copyCounts } = await copyTransferJsonToClipboard(envelopePreview);
      const summaryText = formatTransferCountsSummary(copyCounts);
      setCopiedKey('envelope');
      setTimeout(() => setCopiedKey((prev) => (prev === 'envelope' ? null : prev)), 2000);
      setTransferFeedback({
        tone: 'success',
        title: 'Copied expertism.transfer.v1 JSON to clipboard',
        detail: `Ready to paste into Expertism_ATS: ${summaryText}.`,
      });
      toast.success('Copied Expertism_ATS JSON payload', { description: summaryText });
    } catch {
      setTransferFeedback({
        tone: 'error',
        title: 'Clipboard copy failed',
        detail: 'Your browser blocked clipboard write access. Use Download .json instead.',
      });
      toast.error('Unable to copy JSON payload to clipboard');
    }
  };

  const handleSendDirectWindow = () => {
    if (!windowTargetUrl || !derivedOrigin) {
      setTransferFeedback({
        tone: 'error',
        title: 'Expertism_ATS URL is required for direct window handoff',
        detail:
          'Enter your Expertism_ATS app URL (e.g. https://ais-dev-...run.app), or use Download .json / Copy JSON below.',
      });
      return;
    }

    setTransferFeedback(null);
    setIsHandingOff(true);

    // Trigger postMessage window handoff synchronously inside user click call stack
    void onSendToAtsWindow(targetCompanies, {
      overrideSettings: currentCandidateSettings,
      excludeClientDnp: excludeDnp,
    }).then((res) => {
      setIsHandingOff(false);
      if (res.ok) {
        setTransferFeedback({
          tone: 'success',
          title: `Transferred to Expertism_ATS (${res.targetOrigin})`,
          detail: `Sent ${formatTransferCountsSummary(res.counts)} via postMessage.`,
        });
      } else {
        setTransferFeedback({
          tone: res.reason === 'popup_blocked' || res.reason === 'timeout' ? 'warning' : 'error',
          title:
            res.reason === 'popup_blocked'
              ? 'Pop-up blocked by browser'
              : res.reason === 'timeout'
              ? 'Expertism_ATS tab did not respond with EXPERTISM_ATS_READY'
              : res.reason === 'window_closed'
              ? 'Expertism_ATS window closed before handshake'
              : 'Direct window handoff failed',
          detail: res.error,
          showFallbackHint: true,
        });
      }
    });
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(RECEIVER_PROMPT_TEMPLATE);
      setCopiedKey('prompt');
      toast.success('Copied Expertism_ATS receiver prompt');
      setTimeout(() => setCopiedKey((prev) => (prev === 'prompt' ? null : prev)), 2000);
    } catch {
      toast.error('Unable to copy prompt');
    }
  };

  const handleTestRestConnection = async () => {
    if (!resolvedRestUrl) {
      setTransferFeedback({
        tone: 'error',
        title: 'Enter an Expertism_ATS URL before testing REST API delivery.',
      });
      return;
    }

    setTestingRest(true);
    setTransferFeedback(null);
    try {
      const testPayload = buildTestAtsPayload();
      const res = await dispatchAtsExport({
        settings: currentCandidateSettings,
        payload: testPayload,
      });

      if (res.ok) {
        onSaveSettings(currentCandidateSettings);
        setTransferFeedback({
          tone: 'success',
          title: `REST connection verified (HTTP ${res.status || 200})`,
          detail: `Delivered test payload to ${res.targetUrl || resolvedRestUrl}. Settings saved.`,
        });
        toast.success('Expertism_ATS REST connection verified');
      } else {
        setTransferFeedback({
          tone: 'error',
          title: 'REST connection test failed',
          detail: res.error,
          showFallbackHint: true,
        });
        toast.error('REST connection failed', { description: res.error });
      }
    } finally {
      setTestingRest(false);
    }
  };

  const handlePublishRest = async () => {
    if (!resolvedRestUrl) {
      setTransferFeedback({
        tone: 'error',
        title: 'Enter an Expertism_ATS URL before publishing via REST API.',
      });
      return;
    }

    setTransferFeedback(null);
    const res = await onPublish(targetCompanies, {
      overrideSettings: currentCandidateSettings,
      excludeClientDnp: excludeDnp,
    });

    if (res.ok && res.summary) {
      setTransferFeedback({
        tone: 'success',
        title: 'Published to Expertism_ATS REST API',
        detail: `Synced ${res.summary.companyCount} clients, ${res.summary.contactCount} contacts, and ${res.summary.jobCount} jobs.`,
      });
    } else if (res.error) {
      setTransferFeedback({
        tone: 'error',
        title: 'REST API push failed',
        detail: res.error,
        showFallbackHint: true,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export to Expertism_ATS"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-800 shrink-0">
              <UploadCloud className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-slate-900">
                  Export to Expertism_ATS
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-semibold text-slate-700">
                  expertism.transfer.v1
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate max-w-md">{mapName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Export to ATS"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Scope & Sanitized Record Counts Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                Transfer Package Preview
              </span>
              {scopedCompanies && scopedCompanies.length > 0 && (
                <div className="inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200 text-xs">
                  <button
                    type="button"
                    onClick={() => setUseScopedOnly(true)}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      useScopedOnly
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {scopedLabel || `Selected (${scopedCompanies.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseScopedOnly(false)}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      !useScopedOnly
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Full Map ({allCompanies.length})
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Building2 className="w-3.5 h-3.5 text-teal-700" />
                  <span>Clients</span>
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                  {counts.clients}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Users className="w-3.5 h-3.5 text-teal-700" />
                  <span>Contacts</span>
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                  {counts.contacts}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Briefcase className="w-3.5 h-3.5 text-teal-700" />
                  <span>Jobs</span>
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                  {counts.jobs}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Mail className="w-3.5 h-3.5 text-teal-700" />
                  <span>Email Templates</span>
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                  {counts.emailTemplates}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={excludeDnp}
                  onChange={(e) => setExcludeDnp(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                />
                <span>Exclude Client (Do Not Poach) companies</span>
              </label>

              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                candidates: {counts.candidates} · submissions: {counts.submissions} · resumes:{' '}
                {counts.resumes}
              </span>
            </div>
          </div>

          {/* Transfer Option 1: Direct Tab / Window Handoff (postMessage) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  Option 1 — Direct Tab Handoff (postMessage)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Opens <code className="font-mono text-slate-700">EXPERTISM_ATS_URL</code>, waits
                  for <code className="font-mono text-slate-700">EXPERTISM_ATS_READY</code>, and
                  sends the sanitized <code className="font-mono text-slate-700">expertism.transfer.v1</code>{' '}
                  payload.
                </p>
              </div>
              {lastAtsExport && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Last sent{' '}
                  {new Date(lastAtsExport.exportedAtUtc).toLocaleTimeString('en-GB', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ats-app-url"
                className="block text-xs font-semibold text-slate-700"
              >
                EXPERTISM_ATS_URL
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="ats-app-url"
                  type="text"
                  inputMode="url"
                  value={appUrl}
                  onChange={(e) => setAppUrl(e.target.value)}
                  placeholder="https://ais-dev-...run.app"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={handleSendDirectWindow}
                  disabled={isHandingOff || counts.clients === 0}
                  className="h-9 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:cursor-not-allowed"
                >
                  {isHandingOff ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isHandingOff ? 'Waiting for EXPERTISM_ATS_READY...' : 'Send to Expertism_ATS'}
                  </span>
                </button>
              </div>
              {derivedOrigin && (
                <div className="text-[11px] text-slate-500 font-mono truncate">
                  EXPERTISM_ATS_ORIGIN:{' '}
                  <span className="text-slate-800 font-semibold">{derivedOrigin}</span>
                </div>
              )}
            </div>
          </div>

          {/* Transfer Option 2: Formatted .json File Download & Clipboard */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                Option 2 — File &amp; Clipboard Export
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Exports a sanitized, formatted{' '}
                <code className="font-mono text-slate-700">expertism.transfer.v1</code> JSON
                envelope with internal UI state, temporary blobs, and secrets stripped.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadTransferFile}
                disabled={counts.clients === 0}
                className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .json</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyTransferJson()}
                disabled={counts.clients === 0}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
              >
                {copiedKey === 'envelope' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'envelope' ? 'Copied JSON ✓' : 'Copy JSON'}</span>
              </button>

              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 font-mono">
                <FileJson className="w-3.5 h-3.5 text-slate-400" />
                expertism-talent-hub-export-{envelopePreview.exportedAt.slice(0, 10)}.json
              </span>
            </div>
          </div>

          {/* Transfer Status / Fallback Feedback Banner */}
          {transferFeedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs leading-relaxed space-y-1.5 ${
                transferFeedback.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : transferFeedback.tone === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                {transferFeedback.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{transferFeedback.title}</span>
              </div>
              {transferFeedback.detail && <div>{transferFeedback.detail}</div>}
              {transferFeedback.showFallbackHint && (
                <div className="pt-1 font-medium">
                  Fallback: Use <span className="font-bold">Download .json</span> or{' '}
                  <span className="font-bold">Copy JSON</span> in Option 2 above to import these
                  records into Expertism_ATS immediately.
                </div>
              )}
            </div>
          )}

          {/* Collapsible Optional REST Endpoint & Receiver Guide */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowRestOptions((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
              >
                {showRestOptions ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>Optional Server REST API Push (POST {normalizeAtsPath(endpointPath)})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowReceiverHelper((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 hover:text-teal-950 cursor-pointer"
              >
                {showReceiverHelper ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>Expertism_ATS Receiver Setup Prompt</span>
              </button>
            </div>

            {showRestOptions && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="ats-endpoint-path"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Endpoint Path
                    </label>
                    <input
                      id="ats-endpoint-path"
                      type="text"
                      value={endpointPath}
                      onChange={(e) => setEndpointPath(e.target.value)}
                      placeholder="/api/leads/import"
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ats-header-name"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Auth Header Name
                    </label>
                    <input
                      id="ats-header-name"
                      type="text"
                      value={customHeaderName}
                      onChange={(e) => setCustomHeaderName(e.target.value)}
                      placeholder="Authorization or X-ATS-Key"
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ats-header-value"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Auth Token / Secret
                    </label>
                    <div className="relative">
                      <input
                        id="ats-header-value"
                        type={showHeaderValue ? 'text' : 'password'}
                        value={customHeaderValue}
                        onChange={(e) => setCustomHeaderValue(e.target.value)}
                        placeholder="Optional token"
                        className="w-full h-8 pl-2.5 pr-8 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowHeaderValue((v) => !v)}
                        aria-label={showHeaderValue ? 'Hide token' : 'Show token'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showHeaderValue ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {resolvedRestUrl && (
                  <div className="text-[11px] text-slate-500 font-mono truncate">
                    POST target: <span className="text-slate-800">{resolvedRestUrl}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handlePublishRest()}
                      disabled={
                        isExporting ||
                        testingRest ||
                        !resolvedRestUrl ||
                        payloadPreview.summary.companyCount === 0
                      }
                      className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isExporting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UploadCloud className="w-3.5 h-3.5" />
                      )}
                      <span>{isExporting ? 'Publishing...' : 'Push to REST Endpoint'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleTestRestConnection()}
                      disabled={testingRest || isExporting || !resolvedRestUrl}
                      className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {testingRest ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>{testingRest ? 'Testing...' : 'Test REST'}</span>
                    </button>
                  </div>

                  {atsSettings.appOrEndpointUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearSettings();
                        setAppUrl(EXPERTISM_ATS_URL);
                        setEndpointPath(DEFAULT_ATS_ENDPOINT_PATH);
                        setCustomHeaderName('');
                        setCustomHeaderValue('');
                        setTransferFeedback(null);
                        toast.info('Cleared saved Expertism_ATS endpoint settings');
                      }}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-300 hover:text-red-700 text-xs font-medium text-slate-600 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {showReceiverHelper && (
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-600">
                    Paste this prompt into Expertism_ATS to configure{' '}
                    <code className="font-mono text-slate-800">EXPERTISM_ATS_READY</code> +{' '}
                    <code className="font-mono text-slate-800">expertism.transfer.v1</code> import:
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt()}
                    className="h-7 px-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedKey === 'prompt' ? (
                      <Check className="w-3 h-3 text-emerald-700" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>Copy Prompt</span>
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-slate-700 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto bg-white p-2.5 rounded border border-slate-200">
                  {RECEIVER_PROMPT_TEMPLATE}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
