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
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileJson,
  Linkedin,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Phone,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  AtsExportSettings,
  AtsLeadExportPayload,
  AtsSyncRecord,
  BatchPublishProgress,
  CompanyDecisionMakerIntel,
  EnrichmentPassProgress,
  ExpertismTransferEnvelopeV1,
  MarketMapCompany,
  MarketMapSearchParams,
  OutreachPack,
  RestructuredLeadBundle,
  SavedMarketMap,
  ZohoCrmSettings,
} from '../../types/marketMap';
import {
  buildTestAtsPayload,
  copyTransferJsonToClipboard,
  DEFAULT_ATS_ENDPOINT_PATH,
  deriveAtsOrigin,
  dispatchAtsExport,
  downloadTransferJsonFile,
  EXPERTISM_ATS_URL,
  formatTransferByteSize,
  formatTransferCountsSummary,
  getTransferEntityCounts,
  getTransferJsonSizeBytes,
  normalizeAtsPath,
  PostMessageHandoffResult,
  resolveAtsTargetUrl,
  resolveAtsWindowUrl,
  restructureCompaniesForAts,
  runPrePublishEnrichmentPass,
  validateTransferEnvelopeLinks,
} from '../../utils/atsExport';
import { sanitizeExternalUrl } from '../../utils/marketMapUtils';

interface ExportToAtsModalProps {
  isOpen: boolean;
  onClose: () => void;
  mapName: string;
  activeMap: SavedMarketMap | null;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  allCompanies: MarketMapCompany[];
  scopedCompanies: MarketMapCompany[] | null;
  scopedLabel: string | null;
  initialBundle?: RestructuredLeadBundle | null;
  initialNotice?: string | null;
  decisionMakerIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  outreachByCompany: Record<string, OutreachPack>;
  atsSettings: AtsExportSettings;
  crmSettings: ZohoCrmSettings;
  lastAtsExport: AtsSyncRecord | null;
  isExporting: boolean;
  onSaveIntel: (companyKey: string, intel: CompanyDecisionMakerIntel) => void;
  onUpdateCompany: (companyKey: string, patch: Partial<MarketMapCompany>) => void;
  onBatchEnrichComplete?: (
    intelUpdates: Record<string, CompanyDecisionMakerIntel>,
    companyPatches: Record<string, Partial<MarketMapCompany>>
  ) => void;
  onSaveSettings: (next: AtsExportSettings) => AtsExportSettings;
  onClearSettings: () => void;
  onBuildEnvelope: (
    companies: MarketMapCompany[],
    excludeClientDnp: boolean,
    restructuredBundle?: RestructuredLeadBundle | null
  ) => ExpertismTransferEnvelopeV1;
  onBuildPayload: (
    companies: MarketMapCompany[],
    excludeClientDnp: boolean,
    restructuredBundle?: RestructuredLeadBundle | null
  ) => AtsLeadExportPayload;
  onSendToAtsWindow: (
    companies: MarketMapCompany[],
    options?: {
      overrideSettings?: AtsExportSettings;
      excludeClientDnp?: boolean;
      restructuredBundle?: RestructuredLeadBundle | null;
    }
  ) => Promise<PostMessageHandoffResult>;
  onPublish: (
    companies: MarketMapCompany[],
    options: {
      overrideSettings: AtsExportSettings;
      excludeClientDnp: boolean;
      restructuredBundle?: RestructuredLeadBundle | null;
    }
  ) => Promise<{
    ok: boolean;
    error?: string;
    summary?: AtsLeadExportPayload['summary'];
    targetUrl?: string;
  }>;
  onPublishBatchedToAts: (
    bundle: RestructuredLeadBundle,
    options?: {
      overrideSettings?: AtsExportSettings;
      batchSize?: number;
      onProgress?: (progress: BatchPublishProgress) => void;
    }
  ) => Promise<{
    ok: boolean;
    exportedAt: string;
    targetUrl?: string;
    totalBatches: number;
    succeededCompanies: number;
    failedCompanies: number;
    totalContacts: number;
    totalJobs: number;
    batchErrors: string[];
  }>;
  onPublishBatchedToCrm: (
    bundle: RestructuredLeadBundle,
    options?: {
      overrideSettings?: ZohoCrmSettings;
      batchSize?: number;
      onProgress?: (progress: BatchPublishProgress) => void;
    }
  ) => Promise<{
    ok: boolean;
    sentAt: string;
    totalBatches: number;
    succeededCompanies: number;
    failedCompanies: number;
    totalContacts: number;
    totalJobs: number;
    batchErrors: string[];
  }>;
  isSyncingSupabase?: boolean;
  onSyncSupabase?: (
    bundleOverride?: RestructuredLeadBundle | null
  ) => Promise<SupabaseSyncFeedback>;
}

export interface SupabaseSyncFeedback {
  ok: boolean;
  companiesCount: number;
  contactsCount: number;
  jobsCount: number;
  contactsTableMissing?: boolean;
  jobsMigrationMissing?: boolean;
  errors?: string[];
  skippedReason?: string;
}

const RECEIVER_PROMPT_TEMPLATE = `Add an incoming transfer receiver to Expertism_ATS supporting the "expertism.transfer.v1" envelope:
1. Direct Window Handoff (postMessage):
   - On mount (and when receiving { type: "EXPERTISM_HUB_HANDSHAKE" }), post { type: "EXPERTISM_ATS_READY" } back to window.opener / event.source targeting the verified Expertism Talent Hub origin.
   - Listen for message events with type === "EXPERTISM_EXPORT_PAYLOAD" (validating event.origin) and import payload.data: { clients, contacts, jobs, candidates, submissions, resumes, emailTemplates }.
2. JSON File / Clipboard Import & Optional REST POST /api/leads/import:
   - Parse JSON matching { schema: "expertism.transfer.v1", sourceApp: "Expertism Talent Hub", targetApp: "Expertism_ATS", exportedAt, data: { clients, contacts, jobs, candidates, submissions, resumes, emailTemplates } }.
   - Upsert data.clients into Companies/Clients, data.contacts (linked via company_id and company_name) into Contacts, data.jobs (with job_description, salary, location, linked via company_id, company_name, and contact_id) into Job Leads (status: "LEAD"), and data.emailTemplates into Outreach Templates.`;

const MATCH_REASON_LABELS: Record<string, string> = {
  role_title_match: 'Role owner',
  hiring_manager_match: 'Hiring manager',
  primary_company_contact: 'Primary contact',
  fallback_contact: 'Fallback contact',
};

export const ExportToAtsModal: React.FC<ExportToAtsModalProps> = ({
  isOpen,
  onClose,
  mapName,
  activeMap,
  searchParams,
  expandedTitles,
  allCompanies,
  scopedCompanies,
  scopedLabel,
  initialBundle = null,
  initialNotice = null,
  decisionMakerIntelByCompany,
  atsSettings,
  crmSettings,
  lastAtsExport,
  isExporting,
  onSaveIntel,
  onUpdateCompany,
  onBatchEnrichComplete,
  onSaveSettings,
  onClearSettings,
  onBuildEnvelope,
  onSendToAtsWindow,
  onPublishBatchedToAts,
  onPublishBatchedToCrm,
  isSyncingSupabase = false,
  onSyncSupabase,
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
  const [batchSize, setBatchSize] = useState<number>(5);

  const [enrichmentProgress, setEnrichmentProgress] = useState<EnrichmentPassProgress | null>(null);
  const [enrichedBundle, setEnrichedBundle] = useState<RestructuredLeadBundle | null>(null);
  const [enrichmentSummaryMsg, setEnrichmentSummaryMsg] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<BatchPublishProgress | null>(null);
  const [expandedCompanyIds, setExpandedCompanyIds] = useState<Record<string, boolean>>({});
  const [expandedJobSpecIds, setExpandedJobSpecIds] = useState<Record<string, boolean>>({});
  const [showCompanyPreview, setShowCompanyPreview] = useState(true);

  const [isHandingOff, setIsHandingOff] = useState(false);
  const [testingRest, setTestingRest] = useState(false);
  const [transferFeedback, setTransferFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    title: string;
    detail?: string;
    showFallbackHint?: boolean;
  } | null>(null);
  const [showBatchPublishOptions, setShowBatchPublishOptions] = useState(true);
  const [showReceiverHelper, setShowReceiverHelper] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [sbUserEmail, setSbUserEmail] = useState<string | null>(null);
  const [sbEmailInput, setSbEmailInput] = useState('');
  const [sbPasswordInput, setSbPasswordInput] = useState('');
  const [sbAuthLoading, setSbAuthLoading] = useState(false);
  const [sbAuthError, setSbAuthError] = useState<string | null>(null);
  const [supabaseSyncFeedback, setSupabaseSyncFeedback] = useState<SupabaseSyncFeedback | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setAppUrl(atsSettings.appOrEndpointUrl || EXPERTISM_ATS_URL);
    setEndpointPath(atsSettings.endpointPath || DEFAULT_ATS_ENDPOINT_PATH);
    setCustomHeaderName(atsSettings.customHeaderName || '');
    setCustomHeaderValue(atsSettings.customHeaderValue || '');
    setExcludeDnp(atsSettings.excludeClientDnp ?? true);
    setUseScopedOnly(Boolean(scopedCompanies && scopedCompanies.length > 0));
    setIsHandingOff(false);
    setEnrichmentProgress(null);
    setEnrichedBundle(initialBundle || null);

    const isWarningNotice =
      Boolean(initialNotice) &&
      /failed|skipped|html page|html web app|non-json|did not confirm|no supabase session|choose a target/i.test(
        initialNotice || ''
      );
    if (isWarningNotice && initialNotice) {
      setEnrichmentSummaryMsg(null);
      setTransferFeedback({
        tone: 'warning',
        title: 'Export requires destination confirmation',
        detail: initialNotice,
        showFallbackHint: true,
      });
    } else {
      setTransferFeedback(null);
      setEnrichmentSummaryMsg(initialNotice || null);
    }

    setBatchProgress(null);
    setExpandedCompanyIds({});
    setExpandedJobSpecIds({});
    setSbAuthError(null);
    setSupabaseSyncFeedback(null);

    if (!isSupabaseConfigured) {
      setSbUserEmail(null);
      return;
    }

    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) {
        setSbUserEmail(data.session?.user?.email || null);
      }
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSbUserEmail(nextSession?.user?.email || null);
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [isOpen, atsSettings, scopedCompanies, initialBundle, initialNotice]);

  const targetCompanies = useMemo(() => {
    const base =
      useScopedOnly && scopedCompanies && scopedCompanies.length > 0
        ? scopedCompanies
        : allCompanies;
    return excludeDnp ? base.filter((c) => !c.isClientDnp) : base;
  }, [useScopedOnly, scopedCompanies, allCompanies, excludeDnp]);

  const baselineBundle = useMemo(
    () =>
      restructureCompaniesForAts({
        activeMap,
        companies: targetCompanies,
        decisionMakerIntelByCompany,
        searchParams: activeMap?.params || searchParams,
      }),
    [activeMap, targetCompanies, decisionMakerIntelByCompany, searchParams]
  );

  const activeBundle = enrichedBundle || baselineBundle;

  const envelopePreview = useMemo(
    () => onBuildEnvelope(targetCompanies, false, activeBundle),
    [onBuildEnvelope, targetCompanies, activeBundle]
  );

  const counts = useMemo(() => getTransferEntityCounts(envelopePreview), [envelopePreview]);
  const compactPayloadSizeLabel = useMemo(
    () => formatTransferByteSize(getTransferJsonSizeBytes(envelopePreview)),
    [envelopePreview]
  );
  const linkValidation = useMemo(
    () => validateTransferEnvelopeLinks(envelopePreview),
    [envelopePreview]
  );
  const missingParentLinksCount =
    linkValidation.missingParentContactsCount + linkValidation.missingParentJobsCount;
  const hasMissingParentLinks =
    missingParentLinksCount > 0 ||
    activeBundle.summary.missingParentContactCount > 0 ||
    activeBundle.summary.missingParentJobCount > 0;

  const windowTargetUrl = useMemo(() => resolveAtsWindowUrl(appUrl), [appUrl]);
  const derivedOrigin = useMemo(() => deriveAtsOrigin(appUrl), [appUrl]);
  const resolvedRestUrl = useMemo(
    () => resolveAtsTargetUrl(appUrl, endpointPath),
    [appUrl, endpointPath]
  );

  const crmWebhookHost = useMemo(() => {
    const raw = (crmSettings.webhookUrl || '').trim();
    if (!raw) return '';
    try {
      return new URL(raw).host;
    } catch {
      return raw.slice(0, 40);
    }
  }, [crmSettings.webhookUrl]);

  if (!isOpen) return null;

  const currentCandidateSettings: AtsExportSettings = {
    appOrEndpointUrl: appUrl.trim(),
    endpointPath: normalizeAtsPath(endpointPath),
    customHeaderName: customHeaderName.trim(),
    customHeaderValue: customHeaderValue.trim(),
    excludeClientDnp: excludeDnp,
    alsoSyncSupabase: atsSettings.alsoSyncSupabase ?? false,
  };

  const handleRunEnrichmentPass = async (forceRefreshAll = false) => {
    if (targetCompanies.length === 0) {
      toast.info('No eligible companies selected to enrich.');
      return;
    }

    setTransferFeedback(null);
    setEnrichmentSummaryMsg(null);

    try {
      const result = await runPrePublishEnrichmentPass({
        activeMap,
        companies: targetCompanies,
        decisionMakerIntelByCompany,
        searchParams: activeMap?.params || searchParams,
        expandedTitles,
        forceRefreshAll,
        onSaveIntel,
        onUpdateCompany,
        onBatchComplete: onBatchEnrichComplete,
        onProgress: (p) => setEnrichmentProgress(p),
      });

      setEnrichedBundle(result.bundle);
      const summary = `Restructured ${result.bundle.summary.companyCount} companies (${result.bundle.summary.activeVacancyCompanyCount} active, ${result.bundle.summary.existingHirerCount} existing hirers), ${result.bundle.summary.contactCount} contacts (${result.bundle.summary.namedContactCount} named, ${result.bundle.summary.contactsWithEmail} emails, ${result.bundle.summary.contactsWithPhone} phones, ${result.bundle.summary.contactsWithLinkedIn} LinkedIn), and ${result.bundle.summary.jobSpecCount} linked job specs. (${result.enrichedCount} live-enriched, ${result.skippedCount} already complete${result.failedCount > 0 ? `, ${result.failedCount} fallback` : ''}).`;
      setEnrichmentSummaryMsg(summary);
      toast.success('Pre-publish enrichment & restructuring complete', {
        description: `${result.bundle.summary.companyCount} companies · ${result.bundle.summary.contactCount} contacts · ${result.bundle.summary.jobSpecCount} linked job specs`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Enrichment pass interrupted.';
      setTransferFeedback({
        tone: 'error',
        title: 'Pre-publish enrichment failed',
        detail: msg,
      });
      toast.error('Pre-publish enrichment error', { description: msg });
    } finally {
      setEnrichmentProgress(null);
    }
  };

  const handleDownloadTransferFile = () => {
    try {
      const { filename, counts: fileCounts, byteLength } = downloadTransferJsonFile(envelopePreview);
      const summaryText = formatTransferCountsSummary(fileCounts);
      const sizeText = formatTransferByteSize(byteLength);
      setTransferFeedback({
        tone: 'success',
        title: `Downloaded ${filename} (${sizeText})`,
        detail: `Exported ${summaryText} (compact schema: expertism.transfer.v1).`,
      });
      toast.success(`Downloaded ${filename}`, { description: `${summaryText} · ${sizeText}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Browser blocked file download.';
      setTransferFeedback({
        tone: 'error',
        title: 'JSON file download failed',
        detail: `${msg} Try Copy JSON instead.`,
      });
      toast.error('JSON download failed', { description: msg });
    }
  };

  const handleCopyTransferJson = async () => {
    try {
      const { counts: copyCounts, byteLength } = await copyTransferJsonToClipboard(envelopePreview);
      const summaryText = formatTransferCountsSummary(copyCounts);
      const sizeText = formatTransferByteSize(byteLength);
      setCopiedKey('envelope');
      setTimeout(() => setCopiedKey((prev) => (prev === 'envelope' ? null : prev)), 2000);
      setTransferFeedback({
        tone: 'success',
        title: `Copied compact expertism.transfer.v1 JSON (${sizeText})`,
        detail: `Ready to paste into Expertism_ATS: ${summaryText}.`,
      });
      toast.success('Copied Expertism_ATS JSON payload', { description: `${summaryText} · ${sizeText}` });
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

    void onSendToAtsWindow(targetCompanies, {
      overrideSettings: currentCandidateSettings,
      excludeClientDnp: false,
      restructuredBundle: activeBundle,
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

  const handlePublishAtsBatched = async () => {
    if (!resolvedRestUrl) {
      setTransferFeedback({
        tone: 'error',
        title: 'Enter an Expertism_ATS URL before publishing batches.',
      });
      return;
    }

    setTransferFeedback(null);
    let bundleToPublish = activeBundle;
    if (!enrichedBundle && targetCompanies.length > 0) {
      try {
        const enrichRes = await runPrePublishEnrichmentPass({
          activeMap,
          companies: targetCompanies,
          decisionMakerIntelByCompany,
          searchParams: activeMap?.params || searchParams,
          expandedTitles,
          forceRefreshAll: false,
          onSaveIntel,
          onUpdateCompany,
          onBatchComplete: onBatchEnrichComplete,
          onProgress: (p) => setEnrichmentProgress(p),
        });
        bundleToPublish = enrichRes.bundle;
        setEnrichedBundle(enrichRes.bundle);
        setEnrichmentSummaryMsg(
          `Gathered ${enrichRes.bundle.summary.contactCount} contacts across ${enrichRes.bundle.summary.companyCount} companies before publishing.`
        );
      } finally {
        setEnrichmentProgress(null);
      }
    }

    const res = await onPublishBatchedToAts(bundleToPublish, {
      overrideSettings: currentCandidateSettings,
      batchSize,
      onProgress: (p) => setBatchProgress(p),
    });
    setBatchProgress(null);

    if (res.ok) {
      setTransferFeedback({
        tone: 'success',
        title: `Published ${res.succeededCompanies} companies & ${res.totalContacts} contacts to Expertism_ATS (${res.totalBatches} batches)`,
        detail: `Delivered ${res.succeededCompanies} deduplicated companies, ${res.totalContacts} contacts, and ${res.totalJobs} linked job specs to ${res.targetUrl || resolvedRestUrl}.`,
      });
    } else if (res.succeededCompanies > 0) {
      setTransferFeedback({
        tone: 'warning',
        title: `Partial ATS batch publish: ${res.succeededCompanies} succeeded, ${res.failedCompanies} failed`,
        detail: res.batchErrors.join(' · '),
        showFallbackHint: true,
      });
    } else {
      setTransferFeedback({
        tone: 'error',
        title: 'Batched Expertism_ATS publish failed',
        detail: res.batchErrors[0] || 'Check Expertism_ATS REST endpoint configuration.',
        showFallbackHint: true,
      });
    }
  };

  const handlePublishCrmBatched = async () => {
    if (!crmSettings.webhookUrl.trim()) {
      setTransferFeedback({
        tone: 'error',
        title: 'CRM Webhook URL is not configured',
        detail: 'Open API Settings in the top bar to configure your Make.com / Zoho CRM webhook URL.',
      });
      return;
    }

    setTransferFeedback(null);
    let bundleToPublish = activeBundle;
    if (!enrichedBundle && targetCompanies.length > 0) {
      try {
        const enrichRes = await runPrePublishEnrichmentPass({
          activeMap,
          companies: targetCompanies,
          decisionMakerIntelByCompany,
          searchParams: activeMap?.params || searchParams,
          expandedTitles,
          forceRefreshAll: false,
          onSaveIntel,
          onUpdateCompany,
          onBatchComplete: onBatchEnrichComplete,
          onProgress: (p) => setEnrichmentProgress(p),
        });
        bundleToPublish = enrichRes.bundle;
        setEnrichedBundle(enrichRes.bundle);
        setEnrichmentSummaryMsg(
          `Gathered ${enrichRes.bundle.summary.contactCount} contacts across ${enrichRes.bundle.summary.companyCount} companies before CRM dispatch.`
        );
      } finally {
        setEnrichmentProgress(null);
      }
    }

    const res = await onPublishBatchedToCrm(bundleToPublish, {
      overrideSettings: crmSettings,
      batchSize,
      onProgress: (p) => setBatchProgress(p),
    });
    setBatchProgress(null);

    if (res.ok) {
      setTransferFeedback({
        tone: 'success',
        title: `Dispatched ${res.succeededCompanies} companies & ${res.totalContacts} contacts to CRM webhook (${res.totalBatches} batches)`,
        detail: `Sent ${res.succeededCompanies} relational Company -> Contacts -> Job Specs records (${res.totalContacts} contacts, ${res.totalJobs} job specs) via ${crmWebhookHost}.`,
      });
    } else if (res.succeededCompanies > 0) {
      setTransferFeedback({
        tone: 'warning',
        title: `Partial CRM batch dispatch: ${res.succeededCompanies} sent, ${res.failedCompanies} failed`,
        detail: res.batchErrors.join(' · '),
      });
    } else {
      setTransferFeedback({
        tone: 'error',
        title: 'CRM webhook batch publish failed',
        detail: res.batchErrors[0] || 'Failed to reach CRM webhook endpoint.',
      });
    }
  };

  const handleSupabaseSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sbEmailInput.trim() || !sbPasswordInput) return;
    setSbAuthLoading(true);
    setSbAuthError(null);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: sbEmailInput.trim(),
        password: sbPasswordInput,
      });
      if (error) {
        setSbAuthError(error.message);
        return;
      }
      setSbUserEmail(data.user?.email || sbEmailInput.trim());
      setSbPasswordInput('');
      toast.success('Signed in to Supabase', {
        description: 'Ready to sync companies, contacts & formatted jobs.',
      });
    } catch (err) {
      setSbAuthError(err instanceof Error ? err.message : 'Supabase sign-in failed.');
    } finally {
      setSbAuthLoading(false);
    }
  };

  const handleSupabaseSignOut = async () => {
    await supabase.auth.signOut();
    setSbUserEmail(null);
    setSupabaseSyncFeedback(null);
  };

  const handleSyncToSupabaseDirect = async () => {
    if (!onSyncSupabase) return;
    setSupabaseSyncFeedback(null);
    let bundleToSync = activeBundle;
    if (!enrichedBundle && targetCompanies.length > 0) {
      try {
        const enrichRes = await runPrePublishEnrichmentPass({
          activeMap,
          companies: targetCompanies,
          decisionMakerIntelByCompany,
          searchParams: activeMap?.params || searchParams,
          expandedTitles,
          forceRefreshAll: false,
          onSaveIntel,
          onUpdateCompany,
          onBatchComplete: onBatchEnrichComplete,
          onProgress: (p) => setEnrichmentProgress(p),
        });
        bundleToSync = enrichRes.bundle;
        setEnrichedBundle(enrichRes.bundle);
        setEnrichmentSummaryMsg(
          `Gathered ${enrichRes.bundle.summary.contactCount} contacts & ${enrichRes.bundle.summary.jobSpecCount} formatted job specs across ${enrichRes.bundle.summary.companyCount} companies.`
        );
      } finally {
        setEnrichmentProgress(null);
      }
    }

    const res = await onSyncSupabase(bundleToSync);
    setSupabaseSyncFeedback(res);

    if (res.ok && !res.contactsTableMissing && !res.jobsMigrationMissing) {
      setTransferFeedback({
        tone: 'success',
        title: `Synced ${res.companiesCount} companies, ${res.contactsCount} contacts & ${res.jobsCount} formatted jobs to Supabase`,
        detail:
          'Tables updated: public.uk_bd_leads (Companies), public.contacts (Contacts), and public.jobs (Formatted Job Specs).',
      });
      toast.success('Supabase relational database updated', {
        description: `${res.companiesCount} companies · ${res.contactsCount} contacts · ${res.jobsCount} jobs`,
      });
    } else if (res.ok) {
      setTransferFeedback({
        tone: 'warning',
        title: `Synced ${res.companiesCount} companies to uk_bd_leads, with schema warnings`,
        detail: res.errors?.join(' '),
      });
      toast.warning('Supabase sync completed with migration warnings', {
        description: res.errors?.[0],
      });
    } else {
      setTransferFeedback({
        tone: 'error',
        title: 'Supabase relational sync did not complete',
        detail:
          res.errors?.join(' · ') ||
          'Check your Supabase sign-in session and database schema migrations.',
        showFallbackHint: true,
      });
      toast.error('Supabase sync failed', { description: res.errors?.[0] });
    }
  };

  const isBusy =
    isExporting ||
    testingRest ||
    isHandingOff ||
    isSyncingSupabase ||
    sbAuthLoading ||
    Boolean(enrichmentProgress?.active) ||
    Boolean(batchProgress?.active);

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
        className="w-full max-w-3xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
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

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Step 1: Pre-Publish Enrichment & Relational Summary */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  1. Pre-Publish Enrichment &amp; Relational Package
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Deduplicates companies, preserves existing hirers (0 live specs), links every job
                  spec to a contact, and fills missing contact/company details before export.
                </p>
              </div>
              {scopedCompanies && scopedCompanies.length > 0 && (
                <div className="inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setUseScopedOnly(true);
                      setEnrichedBundle(null);
                      setEnrichmentSummaryMsg(null);
                    }}
                    disabled={isBusy}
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
                    onClick={() => {
                      setUseScopedOnly(false);
                      setEnrichedBundle(null);
                      setEnrichmentSummaryMsg(null);
                    }}
                    disabled={isBusy}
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
                  <span>Companies / Clients</span>
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                  {linkValidation.clientsCount}
                </div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {activeBundle.summary.activeVacancyCompanyCount} active ·{' '}
                  {activeBundle.summary.existingHirerCount} existing hirers
                </div>
              </div>
              <div
                className={`bg-white rounded-lg border px-3 py-2 ${
                  linkValidation.missingParentContactsCount > 0
                    ? 'border-red-300 bg-red-50/40'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Users className="w-3.5 h-3.5 text-teal-700" />
                  <span>Linked Contacts</span>
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                  {linkValidation.linkedContactsCount}
                  {linkValidation.contactsCount !== linkValidation.linkedContactsCount && (
                    <span className="text-xs text-red-700 ml-1">
                      / {linkValidation.contactsCount}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {activeBundle.summary.contactsWithEmail} email ·{' '}
                  {activeBundle.summary.contactsWithPhone} phone ·{' '}
                  {activeBundle.summary.contactsWithLinkedIn} LI
                </div>
              </div>
              <div
                className={`bg-white rounded-lg border px-3 py-2 ${
                  linkValidation.missingParentJobsCount > 0
                    ? 'border-red-300 bg-red-50/40'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Briefcase className="w-3.5 h-3.5 text-teal-700" />
                  <span>Linked Jobs</span>
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                  {linkValidation.linkedJobsCount}
                  {linkValidation.jobsCount !== linkValidation.linkedJobsCount && (
                    <span className="text-xs text-red-700 ml-1">/ {linkValidation.jobsCount}</span>
                  )}
                </div>
                <div
                  className={`text-[10px] font-mono ${
                    linkValidation.missingParentJobsCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'
                  }`}
                >
                  {linkValidation.missingParentJobsCount > 0
                    ? `${linkValidation.missingParentJobsCount} missing parent company`
                    : 'Linked via company_id + company_name'}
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
                <div className="text-[10px] text-slate-500 font-mono">
                  {activeBundle.summary.namedContactCount} named contacts
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={excludeDnp}
                  onChange={(e) => {
                    setExcludeDnp(e.target.checked);
                    setEnrichedBundle(null);
                    setEnrichmentSummaryMsg(null);
                  }}
                  disabled={isBusy}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 cursor-pointer"
                />
                <span>Exclude Client (Do Not Poach) companies</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunEnrichmentPass(false)}
                  disabled={isBusy || targetCompanies.length === 0}
                  className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                >
                  {enrichmentProgress?.active ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {enrichmentProgress?.active
                      ? `Enriching ${enrichmentProgress.completed}/${enrichmentProgress.total}...`
                      : enrichedBundle
                      ? 'Re-run Enrichment Pass'
                      : 'Enrich Missing Contacts & Restructure'}
                  </span>
                </button>
              </div>
            </div>

            {enrichmentProgress?.active && (
              <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900 space-y-1">
                <div className="flex items-center justify-between font-medium">
                  <span>
                    Enriching:{' '}
                    <span className="font-bold">
                      {enrichmentProgress.currentCompanyName || 'Processing...'}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">
                    {enrichmentProgress.completed}/{enrichmentProgress.total}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-teal-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-700 transition-all duration-200"
                    style={{
                      width: `${Math.round(
                        (enrichmentProgress.completed / Math.max(1, enrichmentProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {enrichmentSummaryMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 mt-0.5 shrink-0" />
                <span>{enrichmentSummaryMsg}</span>
              </div>
            )}

            {hasMissingParentLinks && (
              <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[11px] text-red-900 space-y-0.5">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                  <span>Missing Parent Company Link Warning</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {linkValidation.warnings.map((w, i) => (
                    <li key={`link-warn-${i}`}>{w}</li>
                  ))}
                  {linkValidation.warnings.length === 0 && (
                    <li>
                      Some contacts or jobs are missing a verified parent company_id or
                      company_name reference.
                    </li>
                  )}
                </ul>
              </div>
            )}

            {activeBundle.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900 space-y-0.5">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>Pre-Publish Validation Notes</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {activeBundle.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Step 2: Restructured Preview by Company */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setShowCompanyPreview((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left bg-slate-50/60 hover:bg-slate-50 border-b border-slate-200 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  2. Relational Preview by Company ({activeBundle.companies.length})
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  Company → Contacts → Linked Job Specs
                </span>
              </div>
              {showCompanyPreview ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {showCompanyPreview && (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-200">
                {activeBundle.companies.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">
                    No eligible companies selected for export.
                  </div>
                ) : (
                  activeBundle.companies.map((comp) => {
                    const isExpanded = expandedCompanyIds[comp.id] ?? true;
                    return (
                      <div key={comp.id} className="p-3.5 space-y-2.5 bg-white">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCompanyIds((prev) => ({
                                ...prev,
                                [comp.id]: !(prev[comp.id] ?? true),
                              }))
                            }
                            className="flex items-center gap-2 text-left cursor-pointer group"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 shrink-0" />
                            )}
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold text-slate-900">
                                  {comp.companyName}
                                </span>
                                {comp.domain && (
                                  <span className="text-[11px] font-mono text-slate-500">
                                    {comp.domain}
                                  </span>
                                )}
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-600">
                                  {comp.companyTier}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                                <span>{comp.region}</span>
                                {comp.companyPhone && (
                                  <span className="font-mono">· {comp.companyPhone}</span>
                                )}
                                {comp.audit.missingFields.length > 0 && (
                                  <span className="text-amber-700">
                                    · Missing: {comp.audit.missingFields.join(', ')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {comp.has_active_vacancy ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800">
                                Active ({comp.job_specs.length}{' '}
                                {comp.job_specs.length === 1 ? 'spec' : 'specs'})
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700">
                                Existing hirer (0 live specs)
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-[10px] font-semibold text-teal-800 font-mono">
                              {comp.contacts.length}{' '}
                              {comp.contacts.length === 1 ? 'contact' : 'contacts'}
                            </span>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="pl-5 space-y-2.5">
                            {/* Contacts List */}
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Contacts
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {comp.contacts.map((ct) => {
                                  const safeLi = sanitizeExternalUrl(ct.linkedinUrl);
                                  return (
                                    <div
                                      key={ct.id}
                                      className="rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-2 text-[11px] space-y-1"
                                    >
                                      <div className="flex items-start justify-between gap-1.5">
                                        <div className="min-w-0">
                                          <div className="font-semibold text-slate-900 truncate">
                                            {ct.name}
                                          </div>
                                          <div className="text-slate-600 truncate">
                                            {ct.jobTitle} · {ct.seniority}
                                          </div>
                                        </div>
                                        {ct.isFallbackContact && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-semibold shrink-0">
                                            Fallback
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono">
                                        <span
                                          className={`inline-flex items-center gap-1 ${
                                            ct.email ? 'text-slate-700' : 'text-amber-700'
                                          }`}
                                        >
                                          <Mail className="w-3 h-3 shrink-0" />
                                          {ct.email || 'Missing email'}
                                        </span>
                                        <span
                                          className={`inline-flex items-center gap-1 ${
                                            ct.phone ? 'text-slate-700' : 'text-amber-700'
                                          }`}
                                        >
                                          <Phone className="w-3 h-3 shrink-0" />
                                          {ct.phone || 'Missing phone'}
                                        </span>
                                        {safeLi ? (
                                          <a
                                            href={safeLi}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-teal-700 hover:text-teal-900 underline"
                                          >
                                            <Linkedin className="w-3 h-3 shrink-0" />
                                            LinkedIn
                                          </a>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 text-slate-400">
                                            <Linkedin className="w-3 h-3 shrink-0" />
                                            No LinkedIn
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Job Specs List */}
                            <div className="space-y-1">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Linked Job Specs
                              </div>
                              {comp.job_specs.length === 0 ? (
                                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/40 px-2.5 py-1.5 text-[11px] text-slate-600 italic">
                                  No live job spec — existing hirer
                                </div>
                              ) : (
                                <div className="space-y-1.5">
                                  {comp.job_specs.map((jb) => {
                                    const isJobExpanded = Boolean(expandedJobSpecIds[jb.id]);
                                    const safeJobUrl = sanitizeExternalUrl(jb.applyUrl);
                                    const hasJdDetails = Boolean(
                                      jb.descriptionSummary ||
                                        jb.descriptionPlain ||
                                        jb.sections?.overview ||
                                        jb.sections?.requirements?.length ||
                                        jb.sections?.responsibilities?.length ||
                                        jb.sections?.benefits?.length
                                    );
                                    return (
                                      <div
                                        key={jb.id}
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] space-y-1.5"
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="min-w-0">
                                            <span className="font-semibold text-slate-900">
                                              {jb.title}
                                            </span>
                                            <span className="text-slate-500 ml-2">
                                              {jb.location} · {jb.salaryRange}
                                            </span>
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            {hasJdDetails && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setExpandedJobSpecIds((prev) => ({
                                                    ...prev,
                                                    [jb.id]: !prev[jb.id],
                                                  }))
                                                }
                                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-semibold text-slate-700 cursor-pointer"
                                              >
                                                {isJobExpanded ? 'Hide Spec' : 'Formatted Spec'}
                                              </button>
                                            )}
                                            {safeJobUrl && (
                                              <a
                                                href={safeJobUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-teal-700 hover:text-teal-900 underline"
                                              >
                                                <span>Apply URL</span>
                                                <ExternalLink className="w-2.5 h-2.5" />
                                              </a>
                                            )}
                                            <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-[10px] font-medium text-teal-800">
                                              Contact: {jb.contactName} (
                                              {MATCH_REASON_LABELS[jb.contactMatchReason] ||
                                                jb.contactMatchReason}
                                              )
                                            </span>
                                          </div>
                                        </div>

                                        {jb.descriptionSummary && (
                                          <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">
                                            {jb.descriptionSummary}
                                          </p>
                                        )}

                                        {isJobExpanded && (
                                          <div className="pt-1.5 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-700">
                                            {jb.sections?.overview ? (
                                              <p className="leading-relaxed whitespace-pre-line">
                                                {jb.sections.overview}
                                              </p>
                                            ) : jb.descriptionPlain ? (
                                              <p className="leading-relaxed whitespace-pre-line">
                                                {jb.descriptionPlain}
                                              </p>
                                            ) : null}

                                            {jb.sections?.responsibilities &&
                                              jb.sections.responsibilities.length > 0 && (
                                                <div>
                                                  <div className="font-semibold text-slate-800">
                                                    Responsibilities
                                                  </div>
                                                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                                                    {jb.sections.responsibilities.map((item, idx) => (
                                                      <li key={idx}>{item}</li>
                                                    ))}
                                                  </ul>
                                                </div>
                                              )}

                                            {jb.sections?.requirements &&
                                              jb.sections.requirements.length > 0 && (
                                                <div>
                                                  <div className="font-semibold text-slate-800">
                                                    Requirements
                                                  </div>
                                                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                                                    {jb.sections.requirements.map((item, idx) => (
                                                      <li key={idx}>{item}</li>
                                                    ))}
                                                  </ul>
                                                </div>
                                              )}

                                            {jb.sections?.benefits &&
                                              jb.sections.benefits.length > 0 && (
                                                <div>
                                                  <div className="font-semibold text-slate-800">
                                                    Benefits
                                                  </div>
                                                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                                                    {jb.sections.benefits.map((item, idx) => (
                                                      <li key={idx}>{item}</li>
                                                    ))}
                                                  </ul>
                                                </div>
                                              )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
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
                  disabled={isBusy || counts.clients === 0}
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
                Exports a compact, deduplicated{' '}
                <code className="font-mono text-slate-700">expertism.transfer.v1</code> JSON bundle
                containing {linkValidation.clientsCount} <code className="font-mono text-slate-700">clients</code>,{' '}
                {linkValidation.linkedContactsCount} linked{' '}
                <code className="font-mono text-slate-700">contacts</code>, and{' '}
                {linkValidation.linkedJobsCount} linked{' '}
                <code className="font-mono text-slate-700">jobs</code> (clean{' '}
                <code className="font-mono text-slate-700">job_description</code>, stripped of raw
                HTML and nested duplicates).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadTransferFile}
                disabled={isBusy || counts.clients === 0}
                className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .json</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyTransferJson()}
                disabled={isBusy || counts.clients === 0}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
              >
                {copiedKey === 'envelope' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'envelope' ? 'Copied JSON ✓' : 'Copy JSON'}</span>
              </button>

              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1.5 font-mono">
                <FileJson className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  expertism-talent-hub-export-{envelopePreview.exportedAt.slice(0, 10)}.json
                </span>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700">
                  {compactPayloadSizeLabel}
                </span>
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
                  Fallback: Sync directly to Supabase in Option 4 below, or use{' '}
                  <span className="font-bold">Download .json</span> /{' '}
                  <span className="font-bold">Copy JSON</span> in Option 2 above.
                </div>
              )}
            </div>
          )}

          {/* Transfer Option 4: Direct Supabase Relational DB Sync */}
          {isSupabaseConfigured && onSyncSupabase && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-teal-700" />
                    <span>Direct Relational Database Sync (Supabase)</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Upserts deduplicated companies into{' '}
                    <code className="font-mono text-slate-700">uk_bd_leads</code>, individual
                    contacts into <code className="font-mono text-slate-700">contacts</code>, and
                    formatted job specs into <code className="font-mono text-slate-700">jobs</code>.
                  </p>
                </div>

                {sbUserEmail ? (
                  <div className="inline-flex items-center gap-2 text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                    <span className="truncate max-w-[180px]">{sbUserEmail}</span>
                    <button
                      type="button"
                      onClick={() => void handleSupabaseSignOut()}
                      title="Sign out"
                      className="text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      <LogOut className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                    Sign in required for RLS write
                  </span>
                )}
              </div>

              {!sbUserEmail ? (
                <form
                  onSubmit={(e) => void handleSupabaseSignIn(e)}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1"
                >
                  <input
                    type="email"
                    required
                    value={sbEmailInput}
                    onChange={(e) => setSbEmailInput(e.target.value)}
                    placeholder="Supabase account email"
                    className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                  />
                  <input
                    type="password"
                    required
                    value={sbPasswordInput}
                    onChange={(e) => setSbPasswordInput(e.target.value)}
                    placeholder="Password"
                    className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                  />
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {sbAuthLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogIn className="w-3.5 h-3.5" />
                    )}
                    <span>Sign In &amp; Enable Sync</span>
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSyncToSupabaseDirect()}
                    disabled={isBusy || activeBundle.companies.length === 0}
                    className="h-9 px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isSyncingSupabase ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Database className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isSyncingSupabase
                        ? 'Syncing Companies, Contacts & Jobs...'
                        : `Sync ${activeBundle.summary.companyCount} Companies, ${activeBundle.summary.contactCount} Contacts & ${activeBundle.summary.jobSpecCount} Jobs to Supabase`}
                    </span>
                  </button>
                </div>
              )}

              {sbAuthError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800">
                  {sbAuthError}
                </div>
              )}

              {supabaseSyncFeedback && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] space-y-1 ${
                    supabaseSyncFeedback.ok &&
                    !supabaseSyncFeedback.contactsTableMissing &&
                    !supabaseSyncFeedback.jobsMigrationMissing
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : supabaseSyncFeedback.ok
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  <div className="font-semibold">
                    Supabase Sync Summary: {supabaseSyncFeedback.companiesCount} companies ·{' '}
                    {supabaseSyncFeedback.contactsCount} contacts · {supabaseSyncFeedback.jobsCount}{' '}
                    jobs
                  </div>
                  {supabaseSyncFeedback.errors &&
                    supabaseSyncFeedback.errors.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5">
                        {supabaseSyncFeedback.errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    )}
                </div>
              )}
            </div>
          )}

          {/* Batched Endpoint Publishing (ATS REST API + CRM Webhook) & Receiver Prompt */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowBatchPublishOptions((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
              >
                {showBatchPublishOptions ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>
                  Option 3 — Batched Publish to Expertism_ATS REST &amp; CRM Webhook
                </span>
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

            {showBatchPublishOptions && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label
                      htmlFor="ats-endpoint-path"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      ATS Endpoint Path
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
                  <div>
                    <label
                      htmlFor="ats-batch-size"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Batch Size
                    </label>
                    <select
                      id="ats-batch-size"
                      value={batchSize}
                      onChange={(e) => setBatchSize(Number(e.target.value))}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:border-teal-700"
                    >
                      <option value={5}>5 companies / batch</option>
                      <option value={10}>10 companies / batch</option>
                      <option value={20}>20 companies / batch</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-slate-500 font-mono">
                  {resolvedRestUrl ? (
                    <span className="truncate">
                      ATS POST: <span className="text-slate-800">{resolvedRestUrl}</span>
                    </span>
                  ) : (
                    <span>Enter EXPERTISM_ATS_URL above to enable ATS REST batching</span>
                  )}
                  {crmWebhookHost ? (
                    <span className="truncate">
                      CRM Webhook ({crmSettings.targetModule}):{' '}
                      <span className="text-slate-800">{crmWebhookHost}</span>
                    </span>
                  ) : (
                    <span>CRM Webhook not configured</span>
                  )}
                </div>

                {batchProgress?.active && (
                  <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900 space-y-1">
                    <div className="flex items-center justify-between font-medium">
                      <span>{batchProgress.currentBatchLabel || 'Dispatching batch...'}</span>
                      <span className="font-mono tabular-nums">
                        {batchProgress.completedBatches}/{batchProgress.totalBatches} batches
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-teal-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-700 transition-all duration-200"
                        style={{
                          width: `${Math.round(
                            (batchProgress.completedBatches /
                              Math.max(1, batchProgress.totalBatches)) *
                              100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handlePublishAtsBatched()}
                      disabled={isBusy || !resolvedRestUrl || activeBundle.companies.length === 0}
                      className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {batchProgress?.active && batchProgress.target === 'ats' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UploadCloud className="w-3.5 h-3.5" />
                      )}
                      <span>
                        Publish Batches to ATS (
                        {Math.ceil(Math.max(1, activeBundle.companies.length) / batchSize)})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handlePublishCrmBatched()}
                      disabled={
                        isBusy ||
                        !crmSettings.webhookUrl.trim() ||
                        activeBundle.companies.length === 0
                      }
                      className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {batchProgress?.active && batchProgress.target === 'crm' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Webhook className="w-3.5 h-3.5" />
                      )}
                      <span>
                        Publish Batches to CRM Webhook (
                        {Math.ceil(Math.max(1, activeBundle.companies.length) / batchSize)})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleTestRestConnection()}
                      disabled={isBusy || !resolvedRestUrl}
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
