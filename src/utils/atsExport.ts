import {
  AtsExportCompanyRecord,
  AtsExportContactRecord,
  AtsExportJobRecord,
  AtsExportLeadBundle,
  AtsExportSettings,
  AtsLeadExportPayload,
  CompanyDecisionMakerIntel,
  ExpertismTransferClient,
  ExpertismTransferContact,
  ExpertismTransferEmailTemplate,
  ExpertismTransferEnvelopeV1,
  ExpertismTransferJob,
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  OutreachPack,
  SavedMarketMap,
} from '../types/marketMap';
import {
  formatSalaryRange,
  inferEmailFromPattern,
  sanitizeExternalUrl,
} from './marketMapUtils';

export const STORAGE_ATS_SETTINGS_KEY = 'expertism_ats_export_settings_v1';
export const STORAGE_ATS_HISTORY_KEY = 'expertism_ats_export_history_v1';
export const DEFAULT_ATS_ENDPOINT_PATH = '/api/leads/import';

export const EXPERTISM_ATS_URL: string = (
  import.meta.env.VITE_EXPERTISM_ATS_URL || ''
).trim();

export function deriveAtsOrigin(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export const EXPERTISM_ATS_ORIGIN: string = deriveAtsOrigin(EXPERTISM_ATS_URL);

const DEFAULT_ATS_SETTINGS: AtsExportSettings = {
  appOrEndpointUrl: EXPERTISM_ATS_URL,
  endpointPath: DEFAULT_ATS_ENDPOINT_PATH,
  customHeaderName: '',
  customHeaderValue: '',
  excludeClientDnp: true,
  alsoSyncSupabase: false,
};

export function normalizeAtsPath(rawPath?: string): string {
  const trimmed = (rawPath || '').trim();
  if (!trimmed) return DEFAULT_ATS_ENDPOINT_PATH;
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function resolveAtsWindowUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim() || EXPERTISM_ATS_URL;
  if (!trimmed) return '';
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function resolveAtsTargetUrl(appOrEndpointUrl: string, endpointPath?: string): string {
  const trimmed = (appOrEndpointUrl || '').trim() || EXPERTISM_ATS_URL;
  if (!trimmed) return '';
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    const cleanPath = normalizeAtsPath(endpointPath);
    if (!parsed.pathname || parsed.pathname === '/') {
      parsed.pathname = cleanPath;
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function readAtsSettings(): AtsExportSettings {
  try {
    const raw = localStorage.getItem(STORAGE_ATS_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_ATS_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AtsExportSettings>;
    return {
      appOrEndpointUrl:
        typeof parsed.appOrEndpointUrl === 'string' && parsed.appOrEndpointUrl.trim()
          ? parsed.appOrEndpointUrl.trim()
          : EXPERTISM_ATS_URL,
      endpointPath: normalizeAtsPath(parsed.endpointPath),
      customHeaderName:
        typeof parsed.customHeaderName === 'string' ? parsed.customHeaderName : '',
      customHeaderValue:
        typeof parsed.customHeaderValue === 'string' ? parsed.customHeaderValue : '',
      excludeClientDnp:
        typeof parsed.excludeClientDnp === 'boolean' ? parsed.excludeClientDnp : true,
      alsoSyncSupabase:
        typeof parsed.alsoSyncSupabase === 'boolean' ? parsed.alsoSyncSupabase : false,
    };
  } catch {
    return { ...DEFAULT_ATS_SETTINGS };
  }
}

export function saveAtsSettings(settings: AtsExportSettings): AtsExportSettings {
  const normalized: AtsExportSettings = {
    appOrEndpointUrl: settings.appOrEndpointUrl.trim(),
    endpointPath: normalizeAtsPath(settings.endpointPath),
    customHeaderName: settings.customHeaderName?.trim() || '',
    customHeaderValue: settings.customHeaderValue?.trim() || '',
    excludeClientDnp: settings.excludeClientDnp ?? true,
    alsoSyncSupabase: settings.alsoSyncSupabase ?? false,
  };
  try {
    localStorage.setItem(STORAGE_ATS_SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors cleanly
  }
  return normalized;
}

export function clearAtsSettings(): AtsExportSettings {
  const cleared: AtsExportSettings = {
    ...DEFAULT_ATS_SETTINGS,
    appOrEndpointUrl: '',
  };
  try {
    localStorage.removeItem(STORAGE_ATS_SETTINGS_KEY);
  } catch {
    // Ignore
  }
  return cleared;
}

// ---------------------------------------------------------------------------
// Sanitization: strip internal UI state, temporary blobs, and secrets/tokens
// ---------------------------------------------------------------------------
const SENSITIVE_KEY_PATTERN =
  /^(token|access_?token|refresh_?token|id_?token|auth_?token|api_?key|secret|password|passwd|private_?key|service_?role_?key|authorization|cookie|cookies|session|session_?id|bearer|serper_?key|custom_?header_?name|custom_?header_?value)$/i;

const INTERNAL_UI_KEY_PATTERN =
  /^(__.*|isSelected|selected|isExpanded|isEditing|isLoading|isSending|isHovered|uiState|tempId|draft|dirty|cachedAt|xrayQueryUsed|xraySearchUrl|provenance)$/i;

const SECRET_VALUE_PATTERN =
  /^(Bearer\s+[A-Za-z0-9\-._~+/]+=*|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

const TEMP_BLOB_OR_UNSAFE_URI_PATTERN = /^(blob:|data:|javascript:|vbscript:|file:)/i;

export function sanitizeTransferValue<T>(value: T): T {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      TEMP_BLOB_OR_UNSAFE_URI_PATTERN.test(trimmed) ||
      SECRET_VALUE_PATTERN.test(trimmed)
    ) {
      return '' as unknown as T;
    }
    return value;
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return undefined as unknown as T;
  }
  if (typeof File !== 'undefined' && value instanceof File) {
    return undefined as unknown as T;
  }

  if (Array.isArray(value)) {
    const sanitizedItems = value
      .map((item) => sanitizeTransferValue(item))
      .filter((item) => item !== undefined);
    return sanitizedItems as unknown as T;
  }

  const record = value as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(record)) {
    if (SENSITIVE_KEY_PATTERN.test(key) || INTERNAL_UI_KEY_PATTERN.test(key)) {
      continue;
    }
    if (typeof val === 'function' || val === undefined) {
      continue;
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (TEMP_BLOB_OR_UNSAFE_URI_PATTERN.test(trimmed)) {
        cleaned[key] = null;
        continue;
      }
      if (SECRET_VALUE_PATTERN.test(trimmed)) {
        continue;
      }
      cleaned[key] = val;
      continue;
    }
    const nextVal = sanitizeTransferValue(val);
    if (nextVal !== undefined) {
      cleaned[key] = nextVal;
    }
  }
  return cleaned as T;
}

// ---------------------------------------------------------------------------
// Unified Envelope Builder (schema: "expertism.transfer.v1")
// ---------------------------------------------------------------------------
export interface TransferEntityCounts {
  clients: number;
  contacts: number;
  jobs: number;
  candidates: number;
  submissions: number;
  resumes: number;
  emailTemplates: number;
}

export function getTransferEntityCounts(
  envelope: ExpertismTransferEnvelopeV1
): TransferEntityCounts {
  const contactCount = envelope.data.clients.reduce(
    (sum, client) => sum + (Array.isArray(client.contacts) ? client.contacts.length : 0),
    0
  );
  return {
    clients: envelope.data.clients.length,
    contacts: contactCount,
    jobs: envelope.data.jobs.length,
    candidates: envelope.data.candidates.length,
    submissions: envelope.data.submissions.length,
    resumes: envelope.data.resumes.length,
    emailTemplates: envelope.data.emailTemplates.length,
  };
}

export function formatTransferCountsSummary(counts: TransferEntityCounts): string {
  const parts = [
    `${counts.clients} ${counts.clients === 1 ? 'client' : 'clients'}`,
    `${counts.contacts} ${counts.contacts === 1 ? 'contact' : 'contacts'}`,
    `${counts.jobs} ${counts.jobs === 1 ? 'job' : 'jobs'}`,
  ];
  if (counts.emailTemplates > 0) {
    parts.push(
      `${counts.emailTemplates} email ${counts.emailTemplates === 1 ? 'template' : 'templates'}`
    );
  }
  if (counts.candidates > 0) {
    parts.push(`${counts.candidates} candidates`);
  }
  if (counts.submissions > 0) {
    parts.push(`${counts.submissions} submissions`);
  }
  return parts.join(', ');
}

export function buildUnifiedTransferEnvelope(args: {
  activeMap: SavedMarketMap | null;
  companies: MarketMapCompany[];
  decisionMakerIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  outreachByCompany?: Record<string, OutreachPack>;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
}): ExpertismTransferEnvelopeV1 {
  const {
    activeMap,
    companies,
    decisionMakerIntelByCompany,
    outreachByCompany = {},
    searchParams,
    expandedTitles,
  } = args;

  const effectiveParams = activeMap?.params || searchParams;
  const country: MarketCountry = effectiveParams.country || 'UK';
  const defaultCurrency = MARKET_META[country].currencyCode;
  const exportedAt = new Date().toISOString();

  const clients: ExpertismTransferClient[] = [];
  const jobs: ExpertismTransferJob[] = [];
  const emailTemplates: ExpertismTransferEmailTemplate[] = [];

  for (const company of companies) {
    const clientId = company.normalizedKey || company.id;
    const intel = decisionMakerIntelByCompany[company.normalizedKey] || null;
    const currency = company.currency || defaultCurrency;
    const salaryRange = formatSalaryRange(
      company.salaryMinGbp,
      company.salaryMaxGbp,
      company.compType,
      currency
    );

    const linkCandidates = [
      company.registryUrl,
      ...(company.sampleJobUrls || []),
      ...(company.liveJobListings || []).map((j) => j.url),
      ...(intel?.liveJobListings || []).map((j) => j.url),
      ...(intel?.sourceLinks || []).map((s) => s.uri),
      ...(intel?.groundingSources || []).map((g) => g.uri),
    ];
    const sourceLinks = Array.from(
      new Set(
        linkCandidates
          .map((u) => sanitizeExternalUrl(u))
          .filter((u): u is string => Boolean(u))
      )
    ).slice(0, 15);

    const companyPhone = intel?.companyContactNumber || company.companyPhone || null;

    const contacts: ExpertismTransferContact[] =
      intel && intel.decisionMakers.length > 0
        ? intel.decisionMakers.map((dm, idx) => ({
            id: dm.id || `${clientId}-contact-${idx + 1}`,
            name: dm.fullName,
            title: dm.currentTitle,
            roleType: dm.roleType,
            department: dm.department,
            targetRoles:
              dm.targetRoles || effectiveParams.primaryTitles.slice(0, 3).join(', '),
            email: dm.inferredEmail || '',
            phone: dm.contactNumber || companyPhone || '',
            location: dm.location || company.region,
            outreachStatus: dm.outreachStatus,
            notes: dm.notes || '',
            confidenceScore: dm.confidenceScore,
            sourceUrl: sanitizeExternalUrl(dm.sourceUrl),
          }))
        : company.decisionMakers.map((dm, idx) => {
            const name = dm.personName?.trim() || `Target ${dm.roleTitle}`;
            const email = dm.personName?.trim()
              ? inferEmailFromPattern(dm.personName, company.emailPattern, company.domain)
              : '';
            return {
              id: `${clientId}-seat-${idx + 1}`,
              name,
              title: dm.roleTitle,
              roleType: dm.decisionMakerType,
              department: dm.department,
              targetRoles:
                company.exactJobTitlesFound.slice(0, 3).join(', ') ||
                effectiveParams.primaryTitles.slice(0, 3).join(', '),
              email,
              phone: companyPhone || '',
              location: company.region,
              outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
              notes: '',
              confidenceScore: dm.personName?.trim() ? 70 : 48,
              sourceUrl: null,
            };
          });

    clients.push({
      id: clientId,
      companyName: company.companyName,
      domain: company.domain,
      companyNumber: company.companyNumber,
      companyStatus: company.companyStatus || null,
      companyPhone,
      region: company.region,
      companyTier: company.companyTier,
      hiringStatus: company.hiringStatus,
      openRoleCount: company.openRoleCount,
      salaryRange,
      currency,
      compType: company.compType,
      coreTechStack: company.coreTechStack,
      estimatedEngTeamSize: company.estimatedEngTeamSize,
      sicSector: company.sicSector,
      bdUrgencyScore: company.bdUrgencyScore,
      headhuntingAngle: company.headhuntingAngle,
      recentHiringNews: intel?.recentHiringNews || company.recentHiringNews || null,
      isClientDoNotPoach: Boolean(company.isClientDnp),
      sourceLinks,
      leadStatus: 'LEAD',
      contacts,
    });

    const seenJobTitles = new Set<string>();
    const liveListings = [
      ...(intel?.liveJobListings || []),
      ...(company.liveJobListings || []),
    ];

    liveListings.forEach((listing, idx) => {
      const title = (listing.title || '').trim();
      if (!title) return;
      const key = title.toLowerCase();
      if (seenJobTitles.has(key)) return;
      seenJobTitles.add(key);

      jobs.push({
        id: `${clientId}-live-job-${idx + 1}`,
        clientId,
        companyName: company.companyName,
        companyDomain: company.domain,
        title,
        location: listing.location || company.region,
        seniority: effectiveParams.seniority,
        salaryRange: listing.salaryLabel || salaryRange,
        salaryMin: company.salaryMinGbp,
        salaryMax: company.salaryMaxGbp,
        currency,
        compType: company.compType,
        daysOpen: company.daysOpen,
        techStack: company.coreTechStack,
        postedAt: listing.postedAt || null,
        sourceUrl: sanitizeExternalUrl(listing.url) || sourceLinks[0] || null,
        hiringStatus: company.hiringStatus,
        status: 'LEAD',
      });
    });

    const fallbackTitles =
      company.exactJobTitlesFound.length > 0
        ? company.exactJobTitlesFound
        : effectiveParams.primaryTitles.slice(0, 2);

    fallbackTitles.forEach((rawTitle, idx) => {
      const title = (rawTitle || '').trim();
      if (!title) return;
      const key = title.toLowerCase();
      if (seenJobTitles.has(key)) return;
      seenJobTitles.add(key);

      jobs.push({
        id: `${clientId}-job-${idx + 1}`,
        clientId,
        companyName: company.companyName,
        companyDomain: company.domain,
        title,
        location: company.region,
        seniority: effectiveParams.seniority,
        salaryRange,
        salaryMin: company.salaryMinGbp,
        salaryMax: company.salaryMaxGbp,
        currency,
        compType: company.compType,
        daysOpen: company.daysOpen,
        techStack: company.coreTechStack,
        postedAt: null,
        sourceUrl:
          sanitizeExternalUrl(company.sampleJobUrls?.[idx]) ||
          sanitizeExternalUrl(company.sampleJobUrls?.[0]) ||
          sourceLinks[0] ||
          null,
        hiringStatus: company.hiringStatus,
        status: 'LEAD',
      });
    });

    const pack = outreachByCompany[company.normalizedKey];
    if (pack) {
      if (pack.bdPitchSubject && pack.bdPitchBody) {
        emailTemplates.push({
          id: `${clientId}-tpl-bd`,
          clientId,
          companyName: company.companyName,
          templateType: 'BD_PITCH',
          subject: pack.bdPitchSubject,
          body: pack.bdPitchBody,
        });
      }
      if (pack.candidateHookSubject && pack.candidateHookBody) {
        emailTemplates.push({
          id: `${clientId}-tpl-cand`,
          clientId,
          companyName: company.companyName,
          templateType: 'CANDIDATE_HOOK',
          subject: pack.candidateHookSubject,
          body: pack.candidateHookBody,
        });
      }
    }
  }

  const envelope: ExpertismTransferEnvelopeV1 = {
    schema: 'expertism.transfer.v1',
    sourceApp: 'Expertism Talent Hub',
    targetApp: 'Expertism_ATS',
    exportedAt,
    mapContext: {
      id: activeMap?.id || `map-${Date.now()}`,
      name:
        activeMap?.name ||
        `${MARKET_META[country].shortLabel} · ${effectiveParams.primaryTitles.slice(0, 2).join(' & ')}`,
      country,
      regions: effectiveParams.regions,
      primaryTitles: effectiveParams.primaryTitles,
      expandedTitles: activeMap?.activeExpandedTitles || expandedTitles,
      skills: effectiveParams.skills,
      seniority: effectiveParams.seniority,
    },
    data: {
      clients,
      jobs,
      candidates: [],
      submissions: [],
      resumes: [],
      emailTemplates,
    },
  };

  return sanitizeTransferValue(envelope);
}

export function downloadTransferJsonFile(envelope: ExpertismTransferEnvelopeV1): {
  filename: string;
  counts: TransferEntityCounts;
} {
  const sanitized = sanitizeTransferValue(envelope);
  const datePart = (sanitized.exportedAt || new Date().toISOString()).slice(0, 10);
  const filename = `expertism-talent-hub-export-${datePart}.json`;
  const blob = new Blob([JSON.stringify(sanitized, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return {
    filename,
    counts: getTransferEntityCounts(sanitized),
  };
}

export async function copyTransferJsonToClipboard(
  envelope: ExpertismTransferEnvelopeV1
): Promise<{ counts: TransferEntityCounts }> {
  const sanitized = sanitizeTransferValue(envelope);
  await navigator.clipboard.writeText(JSON.stringify(sanitized, null, 2));
  return {
    counts: getTransferEntityCounts(sanitized),
  };
}

// ---------------------------------------------------------------------------
// Direct Tab / Window Handoff (postMessage)
// ---------------------------------------------------------------------------
export interface PostMessageHandoffResult {
  ok: boolean;
  reason?: 'invalid_url' | 'popup_blocked' | 'window_closed' | 'timeout';
  targetUrl?: string;
  targetOrigin?: string;
  exportedAt: string;
  counts: TransferEntityCounts;
  error?: string;
}

export function sendPayloadViaPostMessage(args: {
  targetUrl: string;
  payload: ExpertismTransferEnvelopeV1;
  timeoutMs?: number;
}): Promise<PostMessageHandoffResult> {
  const sanitizedPayload = sanitizeTransferValue(args.payload);
  const counts = getTransferEntityCounts(sanitizedPayload);
  const validatedUrl = resolveAtsWindowUrl(args.targetUrl);
  const targetOrigin = deriveAtsOrigin(validatedUrl);

  if (!validatedUrl || !targetOrigin) {
    return Promise.resolve({
      ok: false,
      reason: 'invalid_url',
      exportedAt: sanitizedPayload.exportedAt,
      counts,
      error:
        'Enter a valid Expertism_ATS URL (starting with https:// or http://) before sending.',
    });
  }

  return new Promise<PostMessageHandoffResult>((resolve) => {
    let settled = false;
    let targetWin: Window | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let closedCheckTimer: ReturnType<typeof setInterval> | null = null;
    let pingTimers: Array<ReturnType<typeof setTimeout>> = [];

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (closedCheckTimer) clearInterval(closedCheckTimer);
      pingTimers.forEach((t) => clearTimeout(t));
    };

    const finish = (result: PostMessageHandoffResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== targetOrigin) return;
      if (!targetWin || event.source !== targetWin) return;
      const msg = event.data as { type?: string } | null;
      if (msg && msg.type === 'EXPERTISM_ATS_READY') {
        targetWin.postMessage(
          {
            type: 'EXPERTISM_EXPORT_PAYLOAD',
            payload: sanitizedPayload,
          },
          targetOrigin
        );
        finish({
          ok: true,
          targetUrl: validatedUrl,
          targetOrigin,
          exportedAt: sanitizedPayload.exportedAt,
          counts,
        });
      }
    };

    // Register listener before opening window so early EXPERTISM_ATS_READY is never missed
    window.addEventListener('message', onMessage);

    try {
      // Do NOT pass noopener so window.open returns a handle for postMessage handshake
      targetWin = window.open(validatedUrl, 'expertism_ats_handoff');
    } catch {
      targetWin = null;
    }

    if (!targetWin) {
      finish({
        ok: false,
        reason: 'popup_blocked',
        targetUrl: validatedUrl,
        targetOrigin,
        exportedAt: sanitizedPayload.exportedAt,
        counts,
        error:
          'Pop-up was blocked by your browser. Allow pop-ups for this site, or use Download JSON / Copy JSON below to import into Expertism_ATS.',
      });
      return;
    }

    // Gentle handshake ping for already-open Expertism_ATS windows that may already be mounted
    pingTimers = [500, 1600, 3500].map((delay) =>
      setTimeout(() => {
        if (!settled && targetWin && !targetWin.closed) {
          try {
            targetWin.postMessage(
              {
                type: 'EXPERTISM_HUB_HANDSHAKE',
                schema: 'expertism.transfer.v1',
                sourceApp: 'Expertism Talent Hub',
              },
              targetOrigin
            );
          } catch {
            // Ignore transient cross-origin window state while loading
          }
        }
      }, delay)
    );

    closedCheckTimer = setInterval(() => {
      if (targetWin && targetWin.closed) {
        finish({
          ok: false,
          reason: 'window_closed',
          targetUrl: validatedUrl,
          targetOrigin,
          exportedAt: sanitizedPayload.exportedAt,
          counts,
          error:
            'The Expertism_ATS tab was closed before confirming EXPERTISM_ATS_READY. Use Download JSON or Copy JSON below as a fallback.',
        });
      }
    }, 400);

    const waitMs = args.timeoutMs ?? 12000;
    timeoutTimer = setTimeout(() => {
      finish({
        ok: false,
        reason: 'timeout',
        targetUrl: validatedUrl,
        targetOrigin,
        exportedAt: sanitizedPayload.exportedAt,
        counts,
        error:
          'Expertism_ATS tab did not send EXPERTISM_ATS_READY within 12 seconds. Verify the Expertism_ATS URL or use Download JSON / Copy JSON below.',
      });
    }, waitMs);
  });
}

// ---------------------------------------------------------------------------
// Legacy / Server REST Endpoint Payload Builder (POST /api/ats/export)
// ---------------------------------------------------------------------------
export function buildAtsLeadExportPayload(args: {
  activeMap: SavedMarketMap | null;
  companies: MarketMapCompany[];
  decisionMakerIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  outreachByCompany?: Record<string, OutreachPack>;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
}): AtsLeadExportPayload & {
  schema: 'expertism.transfer.v1';
  data: ExpertismTransferEnvelopeV1['data'];
} {
  const envelope = buildUnifiedTransferEnvelope(args);
  const { activeMap, companies, decisionMakerIntelByCompany, searchParams, expandedTitles } = args;
  const effectiveParams = activeMap?.params || searchParams;
  const country: MarketCountry = effectiveParams.country || 'UK';
  const defaultCurrency = MARKET_META[country].currencyCode;
  const exportedAt = envelope.exportedAt;

  const atsCompanies: AtsExportCompanyRecord[] = [];
  const atsContacts: AtsExportContactRecord[] = [];
  const atsJobs: AtsExportJobRecord[] = [];
  const atsLeads: AtsExportLeadBundle[] = [];

  for (const company of companies) {
    const companyExternalId = company.normalizedKey || company.id;
    const intel = decisionMakerIntelByCompany[company.normalizedKey] || null;
    const currency = company.currency || defaultCurrency;
    const salaryRange = formatSalaryRange(
      company.salaryMinGbp,
      company.salaryMaxGbp,
      company.compType,
      currency
    );

    const linkCandidates = [
      company.registryUrl,
      ...(company.sampleJobUrls || []),
      ...(company.liveJobListings || []).map((j) => j.url),
      ...(intel?.liveJobListings || []).map((j) => j.url),
      ...(intel?.sourceLinks || []).map((s) => s.uri),
      ...(intel?.groundingSources || []).map((g) => g.uri),
    ];
    const sourceLinks = Array.from(
      new Set(
        linkCandidates
          .map((u) => sanitizeExternalUrl(u))
          .filter((u): u is string => Boolean(u))
      )
    ).slice(0, 15);

    const companyPhone = intel?.companyContactNumber || company.companyPhone || null;

    atsCompanies.push({
      externalId: companyExternalId,
      companyName: company.companyName,
      domain: company.domain,
      companyNumber: company.companyNumber,
      companyStatus: company.companyStatus || null,
      companyPhone,
      region: company.region,
      companyTier: company.companyTier,
      hiringStatus: company.hiringStatus,
      openRoleCount: company.openRoleCount,
      salaryRange,
      currency,
      compType: company.compType,
      coreTechStack: company.coreTechStack,
      estimatedEngTeamSize: company.estimatedEngTeamSize,
      sicSector: company.sicSector,
      bdUrgencyScore: company.bdUrgencyScore,
      headhuntingAngle: company.headhuntingAngle,
      recentHiringNews: intel?.recentHiringNews || company.recentHiringNews || null,
      isClientDoNotPoach: Boolean(company.isClientDnp),
      sourceLinks,
      leadStatus: 'LEAD',
    });

    const companyContactsForLead: AtsExportLeadBundle['contacts'] = [];
    const matchedClient = envelope.data.clients.find((c) => c.id === companyExternalId);
    for (const ct of matchedClient?.contacts || []) {
      atsContacts.push({
        externalId: ct.id,
        companyExternalId,
        companyName: company.companyName,
        companyDomain: company.domain,
        name: ct.name,
        title: ct.title,
        roleType: ct.roleType,
        department: ct.department,
        targetRoles: ct.targetRoles,
        email: ct.email,
        phone: ct.phone,
        location: ct.location,
        outreachStatus: ct.outreachStatus,
        notes: ct.notes,
        confidenceScore: ct.confidenceScore,
        sourceUrl: ct.sourceUrl,
        leadStatus: 'LEAD',
      });
      companyContactsForLead.push({
        name: ct.name,
        title: ct.title,
        roleType: ct.roleType,
        department: ct.department,
        email: ct.email,
        phone: ct.phone,
        targetRoles: ct.targetRoles,
        sourceUrl: ct.sourceUrl,
      });
    }

    const companyJobsForLead: AtsExportLeadBundle['jobs'] = [];
    const matchedJobs = envelope.data.jobs.filter((j) => j.clientId === companyExternalId);
    for (const jb of matchedJobs) {
      atsJobs.push({
        externalId: jb.id,
        companyExternalId,
        companyName: jb.companyName,
        companyDomain: jb.companyDomain,
        title: jb.title,
        location: jb.location,
        seniority: jb.seniority,
        salaryRange: jb.salaryRange,
        salaryMin: jb.salaryMin,
        salaryMax: jb.salaryMax,
        currency: jb.currency,
        compType: jb.compType,
        daysOpen: jb.daysOpen,
        techStack: jb.techStack,
        postedAt: jb.postedAt,
        sourceUrl: jb.sourceUrl,
        leadStatus: 'LEAD',
        hiringStatus: jb.hiringStatus,
      });
      companyJobsForLead.push({
        title: jb.title,
        location: jb.location,
        seniority: jb.seniority,
        salaryRange: jb.salaryRange,
        techStack: jb.techStack,
        daysOpen: jb.daysOpen,
        sourceUrl: jb.sourceUrl,
      });
    }

    atsLeads.push({
      leadType: 'COMPANY_JOB_LEAD',
      leadStatus: 'LEAD',
      companyName: company.companyName,
      companyDomain: company.domain,
      companyPhone,
      companyNumber: company.companyNumber,
      region: company.region,
      companyTier: company.companyTier,
      hiringStatus: company.hiringStatus,
      bdUrgencyScore: company.bdUrgencyScore,
      salaryRange,
      techStack: company.coreTechStack,
      headhuntingAngle: company.headhuntingAngle,
      contacts: companyContactsForLead,
      jobs: companyJobsForLead,
      sourceLinks,
    });
  }

  return sanitizeTransferValue({
    schema: 'expertism.transfer.v1',
    sourceApp: 'Expertism 360 Niche Recruitment Market Mapper',
    targetApp: 'Expertism_ATS',
    action: 'PUBLISH_MARKET_MAP_LEADS',
    exportedAt,
    map: {
      id: activeMap?.id || `map-${Date.now()}`,
      name:
        activeMap?.name ||
        `${MARKET_META[country].shortLabel} · ${effectiveParams.primaryTitles.slice(0, 2).join(' & ')}`,
      country,
      regions: effectiveParams.regions,
      primaryTitles: effectiveParams.primaryTitles,
      expandedTitles: activeMap?.activeExpandedTitles || expandedTitles,
      skills: effectiveParams.skills,
      seniority: effectiveParams.seniority,
    },
    summary: {
      companyCount: atsCompanies.length,
      contactCount: atsContacts.length,
      jobCount: atsJobs.length,
    },
    data: envelope.data,
    companies: atsCompanies,
    contacts: atsContacts,
    jobs: atsJobs,
    leads: atsLeads,
  });
}

export function buildTestAtsPayload(): AtsLeadExportPayload {
  const exportedAt = new Date().toISOString();
  return {
    sourceApp: 'Expertism 360 Niche Recruitment Market Mapper',
    targetApp: 'Expertism_ATS',
    action: 'PUBLISH_MARKET_MAP_LEADS',
    isTestPayload: true,
    exportedAt,
    map: {
      id: 'test-map-connection-check',
      name: 'UK · Backend Software Engineer · London (Test Lead Bundle)',
      country: 'UK',
      regions: ['London'],
      primaryTitles: ['Backend Software Engineer'],
      expandedTitles: ['Backend Software Engineer', 'Senior Go Engineer'],
      skills: ['Go', 'Kubernetes', 'PostgreSQL'],
      seniority: 'Senior',
    },
    summary: {
      companyCount: 1,
      contactCount: 1,
      jobCount: 1,
    },
    companies: [
      {
        externalId: 'test-example-fintech-ltd',
        companyName: 'Example Fintech Ltd (Test Lead)',
        domain: 'example.co.uk',
        companyNumber: '00000000',
        companyStatus: 'active',
        companyPhone: '+44 20 7946 0192',
        region: 'London',
        companyTier: 'Scale-up',
        hiringStatus: 'ACTIVE',
        openRoleCount: 2,
        salaryRange: '£90,000 – £115,000',
        currency: 'GBP',
        compType: 'ANNUAL',
        coreTechStack: ['Go', 'Kubernetes', 'PostgreSQL'],
        estimatedEngTeamSize: '120',
        sicSector: '62012 - Business and domestic software development',
        bdUrgencyScore: 86,
        headhuntingAngle: 'Scaling London core payments platform engineering team.',
        recentHiringNews: 'Sample test job lead from Expertism Market Mapper.',
        isClientDoNotPoach: false,
        sourceLinks: ['https://example.co.uk/careers'],
        leadStatus: 'LEAD',
      },
    ],
    contacts: [
      {
        externalId: 'test-contact-alex-morgan',
        companyExternalId: 'test-example-fintech-ltd',
        companyName: 'Example Fintech Ltd (Test Lead)',
        companyDomain: 'example.co.uk',
        name: 'Alex Morgan (Test Contact)',
        title: 'VP of Engineering',
        roleType: 'Hiring Manager',
        department: 'Engineering',
        targetRoles: 'Backend Software Engineer',
        email: 'alex.morgan@example.co.uk',
        phone: '+44 20 7946 0192',
        location: 'London',
        outreachStatus: 'Not Contacted',
        notes: 'Connection test payload for Expertism_ATS',
        confidenceScore: 90,
        sourceUrl: 'https://www.linkedin.com',
        leadStatus: 'LEAD',
      },
    ],
    jobs: [
      {
        externalId: 'test-job-senior-backend',
        companyExternalId: 'test-example-fintech-ltd',
        companyName: 'Example Fintech Ltd (Test Lead)',
        companyDomain: 'example.co.uk',
        title: 'Senior Backend Software Engineer (Go)',
        location: 'London',
        seniority: 'Senior',
        salaryRange: '£90,000 – £115,000',
        salaryMin: 90000,
        salaryMax: 115000,
        currency: 'GBP',
        compType: 'ANNUAL',
        daysOpen: 21,
        techStack: ['Go', 'Kubernetes', 'PostgreSQL'],
        postedAt: exportedAt,
        sourceUrl: 'https://example.co.uk/careers',
        leadStatus: 'LEAD',
        hiringStatus: 'ACTIVE',
      },
    ],
    leads: [
      {
        leadType: 'COMPANY_JOB_LEAD',
        leadStatus: 'LEAD',
        companyName: 'Example Fintech Ltd (Test Lead)',
        companyDomain: 'example.co.uk',
        companyPhone: '+44 20 7946 0192',
        companyNumber: '00000000',
        region: 'London',
        companyTier: 'Scale-up',
        hiringStatus: 'ACTIVE',
        bdUrgencyScore: 86,
        salaryRange: '£90,000 – £115,000',
        techStack: ['Go', 'Kubernetes', 'PostgreSQL'],
        headhuntingAngle: 'Scaling London core payments platform engineering team.',
        contacts: [
          {
            name: 'Alex Morgan (Test Contact)',
            title: 'VP of Engineering',
            roleType: 'Hiring Manager',
            department: 'Engineering',
            email: 'alex.morgan@example.co.uk',
            phone: '+44 20 7946 0192',
            targetRoles: 'Backend Software Engineer',
            sourceUrl: 'https://www.linkedin.com',
          },
        ],
        jobs: [
          {
            title: 'Senior Backend Software Engineer (Go)',
            location: 'London',
            seniority: 'Senior',
            salaryRange: '£90,000 – £115,000',
            techStack: ['Go', 'Kubernetes', 'PostgreSQL'],
            daysOpen: 21,
            sourceUrl: 'https://example.co.uk/careers',
          },
        ],
        sourceLinks: ['https://example.co.uk/careers'],
      },
    ],
  };
}

export async function dispatchAtsExport(args: {
  settings: AtsExportSettings;
  payload: AtsLeadExportPayload;
}): Promise<{
  ok: boolean;
  status?: number;
  targetUrl?: string;
  exportedAt: string;
  upstreamResponse?: unknown;
  error?: string;
}> {
  const targetUrl = resolveAtsTargetUrl(
    args.settings.appOrEndpointUrl,
    args.settings.endpointPath
  );
  if (!targetUrl) {
    return {
      ok: false,
      exportedAt: args.payload.exportedAt,
      error:
        'Enter your Expertism_ATS app URL or API endpoint before exporting (e.g. https://ais-dev-...run.app/api/leads/import).',
    };
  }

  const sanitizedPayload = sanitizeTransferValue(args.payload);

  try {
    const res = await fetch('/api/ats/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUrl,
        customHeaderName: args.settings.customHeaderName?.trim() || undefined,
        customHeaderValue: args.settings.customHeaderValue?.trim() || undefined,
        payload: sanitizedPayload,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: number;
      targetUrl?: string;
      upstreamResponse?: unknown;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      return {
        ok: false,
        status: data.status || res.status,
        targetUrl,
        exportedAt: sanitizedPayload.exportedAt,
        error: data.error || `Expertism_ATS returned HTTP ${data.status || res.status}`,
      };
    }

    return {
      ok: true,
      status: data.status || 200,
      targetUrl: data.targetUrl || targetUrl,
      exportedAt: sanitizedPayload.exportedAt,
      upstreamResponse: data.upstreamResponse,
    };
  } catch (err) {
    return {
      ok: false,
      targetUrl,
      exportedAt: sanitizedPayload.exportedAt,
      error:
        err instanceof Error
          ? err.message
          : 'Network error publishing leads to Expertism_ATS.',
    };
  }
}
