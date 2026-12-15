import {
  AtsExportCompanyRecord,
  AtsExportContactRecord,
  AtsExportJobRecord,
  AtsExportLeadBundle,
  AtsExportSettings,
  AtsLeadExportPayload,
  BatchPublishProgress,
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
  RestructuredCompanyRecord,
  RestructuredLeadBundle,
  SavedMarketMap,
} from '../types/marketMap';
import {
  restructureCompaniesForAts,
  runPrePublishEnrichmentPass,
  deduplicateCompaniesForAts,
} from './atsLeadRestructurer';
import { normalizeJobDescription } from './jobDescriptionFormatter';

export {
  restructureCompaniesForAts,
  runPrePublishEnrichmentPass,
  deduplicateCompaniesForAts,
};

export const STORAGE_ATS_SETTINGS_KEY = 'expertism_ats_export_settings_v1';
export const STORAGE_ATS_HISTORY_KEY = 'expertism_ats_export_history_v1';
export const DEFAULT_ATS_ENDPOINT_PATH = '/api/leads/import';

const viteEnv =
  typeof import.meta !== 'undefined'
    ? (import.meta as { env?: Record<string, string | undefined> }).env
    : undefined;

export const EXPERTISM_ATS_URL: string = (viteEnv?.VITE_EXPERTISM_ATS_URL || '').trim();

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
// Sanitization & Bloat Stripping: remove HTML blobs, secrets, UI/debug traces
// ---------------------------------------------------------------------------
const SENSITIVE_KEY_PATTERN =
  /^(token|access_?token|refresh_?token|id_?token|auth_?token|api_?key|secret|password|passwd|private_?key|service_?role_?key|authorization|cookie|cookies|session|session_?id|bearer|serper_?key|custom_?header_?name|custom_?header_?value)$/i;

const INTERNAL_UI_KEY_PATTERN =
  /^(__.*|isSelected|selected|isExpanded|isEditing|isLoading|isSending|isHovered|uiState|tempId|draft|dirty|cachedAt|xrayQueryUsed|xraySearchUrl|primaryXrayQuery|primaryXrayUrl|secondaryXrayQuery|secondaryXrayUrl|provenance|channelStatuses|passesExecuted|groundingMetadata|groundingChunks|groundingSupports|debug|trace|traces|telemetry|rawHtml|raw_html|rawText|raw_text|rawPayload|raw_payload|pageText|page_text|pageHtml|page_html|htmlContent|html_content|rawSnippet|raw_snippet|scrapedHtml|scraped_html|rawListing|raw_listing|fullPageText|full_page_text|rawResponse|raw_response|enrichedFields|missingFields|enrichmentProvider|contactMatchReason)$/i;

const SECRET_VALUE_PATTERN =
  /^(Bearer\s+[A-Za-z0-9\-._~+/]+=*|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

const TEMP_BLOB_OR_UNSAFE_URI_PATTERN = /^(blob:|data:|javascript:|vbscript:|file:)/i;

const MAX_EXPORT_TEXT_LENGTH = 1600;
const LONG_TEXT_FIELD_KEY_PATTERN =
  /^(job_description|description|descriptionPlain|description_plain|notes|headhuntingAngle|body|recentHiringNews)$/i;

function capCleanText(raw: string, maxLen: number): string {
  const clean = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen - 1);
  const lastBreak = Math.max(
    slice.lastIndexOf('\n'),
    slice.lastIndexOf('. '),
    slice.lastIndexOf(' ')
  );
  const cut = lastBreak > Math.floor(maxLen * 0.55) ? slice.slice(0, lastBreak) : slice;
  return `${cut.trim()}…`;
}

function stripRawHtmlFromString(raw: string, maxLen?: number): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let text = raw;
  const looksLikeHtml =
    /<\/?(?:html|head|body|div|span|p|br|ul|ol|li|h[1-6]|table|tr|td|th|section|article|script|style|strong|em|a)\b[^>]*>/i.test(
      trimmed
    );
  if (looksLikeHtml) {
    text = normalizeJobDescription(trimmed).descriptionPlain;
  }
  return maxLen ? capCleanText(text, maxLen) : text.trim();
}

export function sanitizeTransferValue<T>(value: T, keyName = ''): T {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      TEMP_BLOB_OR_UNSAFE_URI_PATTERN.test(trimmed) ||
      SECRET_VALUE_PATTERN.test(trimmed)
    ) {
      return '' as unknown as T;
    }
    const maxLen = LONG_TEXT_FIELD_KEY_PATTERN.test(keyName)
      ? MAX_EXPORT_TEXT_LENGTH
      : keyName === 'subject'
      ? 240
      : value.length > 2400
      ? 2400
      : undefined;
    return stripRawHtmlFromString(value, maxLen) as unknown as T;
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
      .map((item) => sanitizeTransferValue(item, keyName))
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
      const maxLen = LONG_TEXT_FIELD_KEY_PATTERN.test(key)
        ? MAX_EXPORT_TEXT_LENGTH
        : val.length > 2400
        ? 2400
        : undefined;
      cleaned[key] = stripRawHtmlFromString(val, maxLen);
      continue;
    }
    const nextVal = sanitizeTransferValue(val, key);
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
  const clientsList = envelope.data?.clients || envelope.clients || [];
  const nestedContactCount = clientsList.reduce(
    (sum, client) => sum + (Array.isArray(client.contacts) ? client.contacts.length : 0),
    0
  );
  const flatContacts = envelope.data?.contacts || envelope.contacts || [];
  const flatJobs = envelope.data?.jobs || envelope.jobs || [];
  return {
    clients: clientsList.length,
    contacts: Math.max(nestedContactCount, flatContacts.length),
    jobs: flatJobs.length,
    candidates: envelope.data?.candidates?.length || 0,
    submissions: envelope.data?.submissions?.length || 0,
    resumes: envelope.data?.resumes?.length || 0,
    emailTemplates: envelope.data?.emailTemplates?.length || 0,
  };
}

export function getTransferJsonSizeBytes(envelope: ExpertismTransferEnvelopeV1): number {
  const compact = JSON.stringify(sanitizeTransferValue(envelope));
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(compact).length;
  }
  return compact.length;
}

export function formatTransferByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface TransferLinkValidationResult {
  isValid: boolean;
  clientsCount: number;
  contactsCount: number;
  linkedContactsCount: number;
  missingParentContactsCount: number;
  jobsCount: number;
  linkedJobsCount: number;
  missingParentJobsCount: number;
  warnings: string[];
}

function stableHash32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function resolveDeterministicMapId(args: {
  activeMap?: SavedMarketMap | null;
  country: MarketCountry;
  regions: string[];
  primaryTitles: string[];
  clientIds: string[];
}): string {
  if (args.activeMap?.id) return args.activeMap.id;
  const seed = [
    args.country,
    [...args.regions].sort().join('|'),
    [...args.primaryTitles].sort().join('|'),
    [...args.clientIds].sort().join('|'),
  ].join('::');
  return `map-${args.country.toLowerCase()}-${stableHash32(seed)}`;
}

function resolveDeterministicExportedAt(args: {
  explicitExportedAt?: string;
  bundle?: RestructuredLeadBundle | null;
  activeMap?: SavedMarketMap | null;
}): string {
  return (
    args.explicitExportedAt ||
    args.bundle?.generatedAt ||
    args.activeMap?.updatedAtUtc ||
    '1970-01-01T00:00:00.000Z'
  );
}

function normalizeTextKey(val?: string | null): string {
  return (val || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function validateTransferEnvelopeLinks(
  envelope: Pick<ExpertismTransferEnvelopeV1, 'data' | 'clients' | 'contacts' | 'jobs'>
): TransferLinkValidationResult {
  const clients = envelope.data?.clients || envelope.clients || [];
  const contacts = envelope.data?.contacts || envelope.contacts || [];
  const jobs = envelope.data?.jobs || envelope.jobs || [];

  const clientNameById = new Map<string, string>();
  for (const client of clients) {
    const cid = (client.company_id || client.id || '').trim();
    const cname = normalizeTextKey(client.company_name || client.companyName || client.name);
    if (cid && cname) {
      clientNameById.set(cid, cname);
    }
  }

  let linkedContactsCount = 0;
  let missingParentContactsCount = 0;
  for (const contact of contacts) {
    const cid = (contact.company_id || '').trim();
    const cname = normalizeTextKey(contact.company_name);
    const aliasCid = (contact.companyId || '').trim();
    const aliasCname = normalizeTextKey(
      contact.companyName || contact.client_name || contact.company
    );
    const expectedParentName = cid ? clientNameById.get(cid) : undefined;
    const aliasesMatch =
      (!aliasCid || aliasCid === cid) && (!aliasCname || aliasCname === cname);
    const hasValidParent =
      Boolean(cid) &&
      Boolean(cname) &&
      aliasesMatch &&
      (clientNameById.size === 0 || expectedParentName === cname);
    if (hasValidParent) {
      linkedContactsCount += 1;
    } else {
      missingParentContactsCount += 1;
    }
  }

  let linkedJobsCount = 0;
  let missingParentJobsCount = 0;
  for (const job of jobs) {
    const cid = (job.company_id || '').trim();
    const cname = normalizeTextKey(job.company_name);
    const aliasCid = (job.companyId || job.clientId || '').trim();
    const aliasCname = normalizeTextKey(
      job.companyName || job.client_name || job.company
    );
    const expectedParentName = cid ? clientNameById.get(cid) : undefined;
    const aliasesMatch =
      (!aliasCid || aliasCid === cid) && (!aliasCname || aliasCname === cname);
    const hasValidParent =
      Boolean(cid) &&
      Boolean(cname) &&
      aliasesMatch &&
      (clientNameById.size === 0 || expectedParentName === cname);
    if (hasValidParent) {
      linkedJobsCount += 1;
    } else {
      missingParentJobsCount += 1;
    }
  }

  const warnings: string[] = [];
  if (missingParentContactsCount > 0) {
    warnings.push(
      `${missingParentContactsCount} ${
        missingParentContactsCount === 1 ? 'contact is' : 'contacts are'
      } missing a valid parent company link (company_id / company_name).`
    );
  }
  if (missingParentJobsCount > 0) {
    warnings.push(
      `${missingParentJobsCount} ${
        missingParentJobsCount === 1 ? 'job is' : 'jobs are'
      } missing a valid parent company link (company_id / company_name).`
    );
  }

  return {
    isValid: missingParentContactsCount === 0 && missingParentJobsCount === 0,
    clientsCount: clients.length,
    contactsCount: contacts.length,
    linkedContactsCount,
    missingParentContactsCount,
    jobsCount: jobs.length,
    linkedJobsCount,
    missingParentJobsCount,
    warnings,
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

function formatCleanExportJobDescription(jb: {
  title: string;
  companyName: string;
  location: string;
  salaryRange: string;
  techStack: string[];
  seniority: string;
  descriptionPlain?: string;
  descriptionSummary?: string;
  sections?: {
    overview: string | null;
    responsibilities: string[];
    requirements: string[];
    benefits: string[];
  };
}): string {
  const rawCandidate =
    jb.descriptionPlain ||
    jb.sections?.overview ||
    jb.descriptionSummary ||
    '';

  const normalized = normalizeJobDescription(rawCandidate, {
    title: jb.title,
    companyName: jb.companyName,
    location: jb.location,
    salaryRange: jb.salaryRange,
    techStack: jb.techStack,
    seniority: jb.seniority,
  });

  const sections = jb.sections || normalized.sections;
  if (normalized.descriptionPlain && normalized.descriptionPlain.length >= 24) {
    return capCleanText(normalized.descriptionPlain, MAX_EXPORT_TEXT_LENGTH);
  }

  const parts: string[] = [];
  if (sections.overview) parts.push(sections.overview);
  if (sections.responsibilities?.length) {
    parts.push(
      `Responsibilities:\n${sections.responsibilities.slice(0, 6).map((r) => `• ${r}`).join('\n')}`
    );
  }
  if (sections.requirements?.length) {
    parts.push(
      `Requirements:\n${sections.requirements.slice(0, 6).map((r) => `• ${r}`).join('\n')}`
    );
  }
  if (sections.benefits?.length) {
    parts.push(`Benefits:\n${sections.benefits.slice(0, 4).map((b) => `• ${b}`).join('\n')}`);
  }
  return capCleanText(parts.join('\n\n'), MAX_EXPORT_TEXT_LENGTH);
}

function mapRestructuredToTransfer(
  bundle: RestructuredLeadBundle,
  outreachByCompany: Record<string, OutreachPack>
): {
  clients: ExpertismTransferClient[];
  contacts: ExpertismTransferContact[];
  jobs: ExpertismTransferJob[];
  emailTemplates: ExpertismTransferEmailTemplate[];
} {
  const clients: ExpertismTransferClient[] = [];
  const contacts: ExpertismTransferContact[] = [];
  const jobs: ExpertismTransferJob[] = [];
  const emailTemplates: ExpertismTransferEmailTemplate[] = [];

  const clientById = new Map<string, ExpertismTransferClient>();
  const clientByNormName = new Map<string, ExpertismTransferClient>();
  const seenContactSignatures = new Set<string>();
  const seenJobSignatures = new Set<string>();
  const seenTemplateIds = new Set<string>();

  for (const company of bundle.companies) {
    const canonicalName = (company.companyName || '').replace(/\s+/g, ' ').trim();
    if (!canonicalName) continue;
    const normName = canonicalName.toLowerCase();

    let parentClient = clientById.get(company.id) || clientByNormName.get(normName);
    if (!parentClient) {
      const industry = company.industry || company.sicSector || 'Technology';
      const website =
        company.website || (company.domain ? `https://${company.domain}` : '');
      const location = company.location || company.region || '';
      const notes = capCleanText(
        stripRawHtmlFromString(company.notes || company.headhuntingAngle || ''),
        500
      );
      const compactMetadata: Record<string, unknown> = {};
      if (company.normalizedKey) compactMetadata.normalizedKey = company.normalizedKey;
      if (company.registeredOfficeAddress) {
        compactMetadata.registeredOfficeAddress = company.registeredOfficeAddress;
      }
      if (company.registryUrl) compactMetadata.registryUrl = company.registryUrl;
      if (company.lastEnrichedAtUtc) {
        compactMetadata.lastEnrichedAtUtc = company.lastEnrichedAtUtc;
      }

      parentClient = {
        id: company.id,
        company_id: company.id,
        companyName: canonicalName,
        company_name: canonicalName,
        name: canonicalName,
        domain: company.domain,
        industry,
        website,
        location,
        notes,
        ...(Object.keys(compactMetadata).length > 0 ? { metadata: compactMetadata } : {}),
        companyNumber: company.companyNumber,
        companyStatus: company.companyStatus,
        companyPhone: company.companyPhone,
        region: company.region,
        companyTier: company.companyTier,
        hiringStatus: company.hiringStatus,
        hasActiveVacancy: company.has_active_vacancy,
        openRoleCount: company.openRoleCount,
        salaryRange: company.salaryRange,
        currency: company.currency,
        compType: company.compType,
        coreTechStack: (company.coreTechStack || []).slice(0, 8),
        estimatedEngTeamSize: company.estimatedEngTeamSize,
        sicSector: company.sicSector,
        bdUrgencyScore: company.bdUrgencyScore,
        headhuntingAngle: capCleanText(stripRawHtmlFromString(company.headhuntingAngle || ''), 400),
        recentHiringNews: company.recentHiringNews
          ? capCleanText(stripRawHtmlFromString(company.recentHiringNews), 300)
          : null,
        isClientDoNotPoach: company.isClientDoNotPoach,
        sourceLinks: (company.sourceLinks || []).slice(0, 5),
        leadStatus: 'LEAD',
      };
      clients.push(parentClient);
      clientById.set(parentClient.id, parentClient);
      clientByNormName.set(normName, parentClient);
    }

    for (const ct of company.contacts) {
      const emailKey = (ct.email || '').trim().toLowerCase();
      const liKey = (ct.linkedinUrl || '').trim().toLowerCase();
      const nameTitleKey = `${normalizeTextKey(ct.name)}::${normalizeTextKey(ct.jobTitle)}`;
      const dedupKey = emailKey
        ? `${parentClient.id}::em::${emailKey}`
        : liKey
        ? `${parentClient.id}::li::${liKey}`
        : `${parentClient.id}::nt::${nameTitleKey}`;
      if (seenContactSignatures.has(ct.id) || seenContactSignatures.has(dedupKey)) {
        continue;
      }
      seenContactSignatures.add(ct.id);
      seenContactSignatures.add(dedupKey);

      const transferContact: ExpertismTransferContact = {
        id: ct.id,
        companyId: parentClient.id,
        company_id: parentClient.id,
        companyName: parentClient.company_name,
        company_name: parentClient.company_name,
        client_name: parentClient.company_name,
        company: parentClient.company_name,
        companyDomain: parentClient.domain,
        name: ct.name,
        full_name: ct.name,
        title: ct.jobTitle,
        role: ct.jobTitle,
        job_title: ct.jobTitle,
        roleType: ct.roleType,
        seniority: ct.seniority,
        department: ct.department,
        targetRoles: ct.targetRoles,
        email: ct.email,
        phone: ct.phone,
        linkedinUrl: ct.linkedinUrl,
        linkedin_url: ct.linkedinUrl,
        location: ct.location,
        outreachStatus: ct.outreachStatus,
        notes: capCleanText(stripRawHtmlFromString(ct.notes || ''), 300),
        confidenceScore: ct.sourceMetadata.confidenceScore,
        sourceUrl: ct.sourceMetadata.sourceUrl,
        source_url: ct.sourceMetadata.sourceUrl,
        isFallbackContact: ct.isFallbackContact,
      };

      contacts.push(transferContact);
    }

    for (const jb of company.job_specs) {
      const jobKey = `${parentClient.id}::${normalizeTextKey(jb.title)}::${normalizeTextKey(
        jb.location
      )}`;
      if (seenJobSignatures.has(jb.id) || seenJobSignatures.has(jobKey)) {
        continue;
      }
      seenJobSignatures.add(jb.id);
      seenJobSignatures.add(jobKey);

      const resolvedUrl = jb.applyUrl || jb.sourceUrl;
      const cleanDescription = formatCleanExportJobDescription(jb);

      const transferJob: ExpertismTransferJob = {
        id: jb.id,
        clientId: parentClient.id,
        companyId: parentClient.id,
        company_id: parentClient.id,
        contactId: jb.contactId,
        contact_id: jb.contactId,
        contactName: jb.contactName,
        contactTitle: jb.contactTitle,
        companyName: parentClient.company_name,
        company_name: parentClient.company_name,
        client_name: parentClient.company_name,
        company: parentClient.company_name,
        companyDomain: parentClient.domain,
        title: jb.title,
        department: jb.department,
        location: jb.location,
        employmentType: jb.employmentType,
        employment_type: jb.employmentType,
        workType: jb.workType,
        work_type: jb.workType,
        seniority: jb.seniority,
        salaryRange: jb.salaryRange,
        salary_range: jb.salaryRange,
        salaryMin: jb.salaryMin,
        salaryMax: jb.salaryMax,
        currency: jb.currency,
        compType: jb.compType,
        daysOpen: jb.daysOpen,
        techStack: (jb.techStack || []).slice(0, 8),
        postedAt: jb.postedAt,
        sourceUrl: jb.sourceUrl,
        applyUrl: resolvedUrl,
        apply_url: resolvedUrl,
        job_description: cleanDescription,
        hiringStatus: jb.hiringStatus,
        status: 'LEAD',
      };

      jobs.push(transferJob);
    }

    const pack = outreachByCompany[company.normalizedKey] || outreachByCompany[company.id];
    if (pack) {
      if (pack.bdPitchSubject && pack.bdPitchBody) {
        const tplId = `${parentClient.id}-tpl-bd`;
        if (!seenTemplateIds.has(tplId)) {
          seenTemplateIds.add(tplId);
          emailTemplates.push({
            id: tplId,
            clientId: parentClient.id,
            company_id: parentClient.id,
            companyName: parentClient.company_name,
            company_name: parentClient.company_name,
            templateType: 'BD_PITCH',
            subject: capCleanText(stripRawHtmlFromString(pack.bdPitchSubject), 200),
            body: capCleanText(stripRawHtmlFromString(pack.bdPitchBody), 1200),
          });
        }
      }
      if (pack.candidateHookSubject && pack.candidateHookBody) {
        const tplId = `${parentClient.id}-tpl-cand`;
        if (!seenTemplateIds.has(tplId)) {
          seenTemplateIds.add(tplId);
          emailTemplates.push({
            id: tplId,
            clientId: parentClient.id,
            company_id: parentClient.id,
            companyName: parentClient.company_name,
            company_name: parentClient.company_name,
            templateType: 'CANDIDATE_HOOK',
            subject: capCleanText(stripRawHtmlFromString(pack.candidateHookSubject), 200),
            body: capCleanText(stripRawHtmlFromString(pack.candidateHookBody), 1200),
          });
        }
      }
    }
  }

  return { clients, contacts, jobs, emailTemplates };
}

export function buildUnifiedTransferEnvelope(args: {
  activeMap: SavedMarketMap | null;
  companies: MarketMapCompany[];
  decisionMakerIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  outreachByCompany?: Record<string, OutreachPack>;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  restructuredBundle?: RestructuredLeadBundle | null;
  exportedAt?: string;
}): ExpertismTransferEnvelopeV1 {
  const {
    activeMap,
    companies,
    decisionMakerIntelByCompany,
    outreachByCompany = {},
    searchParams,
    expandedTitles,
    restructuredBundle,
  } = args;

  const effectiveParams = activeMap?.params || searchParams;
  const country: MarketCountry = effectiveParams.country || 'UK';

  const bundle =
    restructuredBundle ||
    restructureCompaniesForAts({
      activeMap,
      companies,
      decisionMakerIntelByCompany,
      searchParams: effectiveParams,
    });

  const exportedAt = resolveDeterministicExportedAt({
    explicitExportedAt: args.exportedAt,
    bundle,
    activeMap,
  });

  const { clients, contacts, jobs, emailTemplates } = mapRestructuredToTransfer(
    bundle,
    outreachByCompany
  );

  const mapId = resolveDeterministicMapId({
    activeMap,
    country,
    regions: effectiveParams.regions,
    primaryTitles: effectiveParams.primaryTitles,
    clientIds: clients.map((c) => c.id),
  });

  const envelope: ExpertismTransferEnvelopeV1 = {
    schema: 'expertism.transfer.v1',
    sourceApp: 'Expertism Talent Hub',
    targetApp: 'Expertism_ATS',
    exportedAt,
    mapContext: {
      id: mapId,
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
      contacts,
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
  byteLength: number;
} {
  const sanitized = sanitizeTransferValue(envelope);
  const datePart = (sanitized.exportedAt || new Date().toISOString()).slice(0, 10);
  const filename = `expertism-talent-hub-export-${datePart}.json`;
  const compactJson = JSON.stringify(sanitized);
  const byteLength =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(compactJson).length
      : compactJson.length;
  const blob = new Blob([compactJson], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return {
    filename,
    counts: getTransferEntityCounts(sanitized),
    byteLength,
  };
}

export async function copyTransferJsonToClipboard(
  envelope: ExpertismTransferEnvelopeV1
): Promise<{ counts: TransferEntityCounts; byteLength: number }> {
  const sanitized = sanitizeTransferValue(envelope);
  const text = JSON.stringify(sanitized);
  const byteLength =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(text).length
      : text.length;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    if (!ok) {
      throw new Error('Clipboard write blocked by browser');
    }
  }
  return {
    counts: getTransferEntityCounts(sanitized),
    byteLength,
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

    window.addEventListener('message', onMessage);

    try {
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

    pingTimers = [400, 1400, 3000, 5500, 9000].map((delay) =>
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

    const waitMs = args.timeoutMs ?? 15000;
    timeoutTimer = setTimeout(() => {
      finish({
        ok: false,
        reason: 'timeout',
        targetUrl: validatedUrl,
        targetOrigin,
        exportedAt: sanitizedPayload.exportedAt,
        counts,
        error: `Expertism_ATS tab did not send EXPERTISM_ATS_READY within ${Math.round(
          waitMs / 1000
        )} seconds. Verify the Expertism_ATS URL or use Download JSON / Copy JSON below.`,
      });
    }, waitMs);
  });
}

// ---------------------------------------------------------------------------
// Relational REST Endpoint Payload Builder (POST /api/ats/export)
// ---------------------------------------------------------------------------
export function buildAtsPayloadFromRestructured(args: {
  activeMap?: SavedMarketMap | null;
  bundle: RestructuredLeadBundle;
  outreachByCompany?: Record<string, OutreachPack>;
  searchParams?: MarketMapSearchParams | null;
  expandedTitles?: string[];
  exportedAt?: string;
}): AtsLeadExportPayload & {
  schema: 'expertism.transfer.v1';
  data: ExpertismTransferEnvelopeV1['data'];
} {
  const { activeMap, bundle, outreachByCompany = {}, searchParams, expandedTitles = [] } = args;
  const effectiveParams: Partial<MarketMapSearchParams> = activeMap?.params || searchParams || {};
  const country: MarketCountry =
    effectiveParams.country || (bundle.companies[0]?.currency === 'ZAR' ? 'ZA' : 'UK');
  const exportedAt = resolveDeterministicExportedAt({
    explicitExportedAt: args.exportedAt,
    bundle,
    activeMap,
  });

  const { clients, contacts: transferContacts, jobs: transferJobs, emailTemplates } =
    mapRestructuredToTransfer(bundle, outreachByCompany);

  const clientById = new Map<string, ExpertismTransferClient>();
  for (const cl of clients) {
    clientById.set(cl.id, cl);
  }

  const atsCompanies: AtsExportCompanyRecord[] = clients.map((cl) => ({
    externalId: cl.id,
    company_id: cl.company_id,
    companyName: cl.companyName,
    company_name: cl.company_name,
    name: cl.name,
    domain: cl.domain,
    industry: cl.industry,
    website: cl.website,
    location: cl.location,
    notes: cl.notes,
    companyNumber: cl.companyNumber,
    companyStatus: cl.companyStatus,
    companyPhone: cl.companyPhone,
    region: cl.region,
    companyTier: cl.companyTier,
    hiringStatus: cl.hiringStatus,
    hasActiveVacancy: cl.hasActiveVacancy,
    openRoleCount: cl.openRoleCount,
    salaryRange: cl.salaryRange,
    currency: cl.currency,
    compType: cl.compType,
    coreTechStack: cl.coreTechStack,
    estimatedEngTeamSize: cl.estimatedEngTeamSize,
    sicSector: cl.sicSector,
    bdUrgencyScore: cl.bdUrgencyScore,
    headhuntingAngle: cl.headhuntingAngle,
    recentHiringNews: cl.recentHiringNews,
    isClientDoNotPoach: cl.isClientDoNotPoach,
    sourceLinks: cl.sourceLinks,
    ...(cl.metadata ? { metadata: cl.metadata } : {}),
    leadStatus: 'LEAD',
  }));

  const atsContacts: AtsExportContactRecord[] = transferContacts.map((ct) => ({
    externalId: ct.id,
    companyExternalId: ct.companyId,
    company_id: ct.company_id,
    companyName: ct.companyName,
    company_name: ct.company_name,
    client_name: ct.client_name,
    company: ct.company,
    companyDomain: ct.companyDomain || '',
    name: ct.name,
    full_name: ct.full_name,
    title: ct.title,
    role: ct.role,
    job_title: ct.job_title || ct.title,
    roleType: ct.roleType,
    seniority: ct.seniority,
    department: ct.department,
    targetRoles: ct.targetRoles,
    email: ct.email,
    phone: ct.phone,
    linkedinUrl: ct.linkedinUrl ?? null,
    linkedin_url: ct.linkedin_url ?? ct.linkedinUrl ?? null,
    location: ct.location,
    outreachStatus: ct.outreachStatus,
    notes: ct.notes,
    confidenceScore: ct.confidenceScore,
    sourceUrl: ct.sourceUrl,
    source_url: ct.source_url ?? ct.sourceUrl,
    isFallbackContact: ct.isFallbackContact,
    leadStatus: 'LEAD',
  }));

  const atsJobs: AtsExportJobRecord[] = transferJobs.map((jb) => {
    const resolvedUrl = jb.applyUrl || jb.sourceUrl;
    return {
      externalId: jb.id,
      companyExternalId: jb.companyId,
      company_id: jb.company_id,
      contactExternalId: jb.contactId,
      contact_id: jb.contact_id,
      contactName: jb.contactName,
      companyName: jb.companyName,
      company_name: jb.company_name,
      client_name: jb.client_name,
      company: jb.company,
      companyDomain: jb.companyDomain,
      title: jb.title,
      department: jb.department,
      location: jb.location,
      employmentType: jb.employmentType,
      employment_type: jb.employment_type,
      workType: jb.workType,
      work_type: jb.work_type,
      seniority: jb.seniority,
      salaryRange: jb.salaryRange,
      salary_range: jb.salary_range || jb.salaryRange,
      salaryMin: jb.salaryMin,
      salaryMax: jb.salaryMax,
      currency: jb.currency,
      compType: jb.compType,
      daysOpen: jb.daysOpen,
      techStack: jb.techStack,
      postedAt: jb.postedAt,
      sourceUrl: jb.sourceUrl,
      applyUrl: resolvedUrl,
      apply_url: resolvedUrl,
      job_description: jb.job_description,
      leadStatus: 'LEAD',
      hiringStatus: jb.hiringStatus,
      status: 'LEAD',
    };
  });

  const mapId = resolveDeterministicMapId({
    activeMap,
    country,
    regions: effectiveParams.regions || [],
    primaryTitles: effectiveParams.primaryTitles || [],
    clientIds: Array.from(clientById.keys()),
  });

  const missingParentContactCount = atsContacts.filter(
    (c) => !c.company_id || !c.company_name
  ).length;
  const missingParentJobCount = atsJobs.filter(
    (j) => !j.company_id || !j.company_name
  ).length;

  return sanitizeTransferValue({
    schema: 'expertism.transfer.v1',
    sourceApp: 'Expertism 360 Niche Recruitment Market Mapper',
    targetApp: 'Expertism_ATS',
    action: 'PUBLISH_MARKET_MAP_LEADS',
    exportedAt,
    map: {
      id: mapId,
      name:
        activeMap?.name ||
        `${MARKET_META[country].shortLabel} · ${(effectiveParams.primaryTitles || []).slice(0, 2).join(' & ') || 'Market Map'}`,
      country,
      regions: effectiveParams.regions || [],
      primaryTitles: effectiveParams.primaryTitles || [],
      expandedTitles: activeMap?.activeExpandedTitles || expandedTitles,
      skills: effectiveParams.skills || [],
      seniority: effectiveParams.seniority || 'Senior',
    },
    summary: {
      companyCount: atsCompanies.length,
      contactCount: atsContacts.length,
      jobCount: atsJobs.length,
      activeVacancyCompanyCount: clients.filter((c) => Boolean(c.hasActiveVacancy)).length,
      existingHirerCount: clients.filter((c) => !c.hasActiveVacancy).length,
      missingParentContactCount,
      missingParentJobCount,
    },
    data: {
      clients,
      contacts: transferContacts,
      jobs: transferJobs,
      candidates: [],
      submissions: [],
      resumes: [],
      emailTemplates,
    },
    companies: atsCompanies,
    contacts: atsContacts,
    jobs: atsJobs,
  });
}

export function buildAtsLeadExportPayload(args: {
  activeMap: SavedMarketMap | null;
  companies: MarketMapCompany[];
  decisionMakerIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  outreachByCompany?: Record<string, OutreachPack>;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  restructuredBundle?: RestructuredLeadBundle | null;
  exportedAt?: string;
}): AtsLeadExportPayload & {
  schema: 'expertism.transfer.v1';
  data: ExpertismTransferEnvelopeV1['data'];
} {
  const effectiveParams = args.activeMap?.params || args.searchParams;
  const bundle =
    args.restructuredBundle ||
    restructureCompaniesForAts({
      activeMap: args.activeMap,
      companies: args.companies,
      decisionMakerIntelByCompany: args.decisionMakerIntelByCompany,
      searchParams: effectiveParams,
    });

  return buildAtsPayloadFromRestructured({
    activeMap: args.activeMap,
    bundle,
    outreachByCompany: args.outreachByCompany,
    searchParams: effectiveParams,
    expandedTitles: args.expandedTitles,
    exportedAt: args.exportedAt,
  });
}

export function buildTestAtsPayload(): AtsLeadExportPayload {
  const exportedAt = new Date().toISOString();
  const testCompanyId = 'test-example-fintech-ltd';
  const testCompanyName = 'Example Fintech Ltd (Test Lead)';
  const testContactId = 'test-contact-alex-morgan';
  const testJobId = 'test-job-senior-backend';

  const testContact: ExpertismTransferContact = {
    id: testContactId,
    companyId: testCompanyId,
    company_id: testCompanyId,
    companyName: testCompanyName,
    company_name: testCompanyName,
    client_name: testCompanyName,
    company: testCompanyName,
    companyDomain: 'example.co.uk',
    name: 'Alex Morgan (Test Contact)',
    full_name: 'Alex Morgan (Test Contact)',
    title: 'VP of Engineering',
    role: 'VP of Engineering',
    job_title: 'VP of Engineering',
    roleType: 'Hiring Manager',
    seniority: 'C-Suite / VP',
    department: 'Engineering',
    targetRoles: 'Backend Software Engineer',
    email: 'alex.morgan@example.co.uk',
    phone: '+44 20 7946 0192',
    linkedinUrl: 'https://www.linkedin.com/in/alex-morgan-test',
    linkedin_url: 'https://www.linkedin.com/in/alex-morgan-test',
    location: 'London',
    outreachStatus: 'Not Contacted',
    notes: 'Connection test payload for Expertism_ATS',
    confidenceScore: 90,
    sourceUrl: 'https://www.linkedin.com/in/alex-morgan-test',
    source_url: 'https://www.linkedin.com/in/alex-morgan-test',
    isFallbackContact: false,
  };

  const testJob: ExpertismTransferJob = {
    id: testJobId,
    clientId: testCompanyId,
    companyId: testCompanyId,
    company_id: testCompanyId,
    contactId: testContactId,
    contact_id: testContactId,
    contactName: 'Alex Morgan (Test Contact)',
    contactTitle: 'VP of Engineering',
    companyName: testCompanyName,
    company_name: testCompanyName,
    client_name: testCompanyName,
    company: testCompanyName,
    companyDomain: 'example.co.uk',
    title: 'Senior Backend Software Engineer (Go)',
    department: 'Software Engineering',
    location: 'London',
    employmentType: 'Full-time',
    employment_type: 'Full-time',
    workType: 'Hybrid',
    work_type: 'Hybrid',
    seniority: 'Senior',
    salaryRange: '£90,000 – £115,000',
    salary_range: '£90,000 – £115,000',
    salaryMin: 90000,
    salaryMax: 115000,
    currency: 'GBP',
    compType: 'ANNUAL',
    daysOpen: 21,
    techStack: ['Go', 'Kubernetes', 'PostgreSQL'],
    postedAt: exportedAt,
    sourceUrl: 'https://example.co.uk/careers',
    applyUrl: 'https://example.co.uk/careers',
    apply_url: 'https://example.co.uk/careers',
    job_description:
      'Build high-throughput payments services in Go and Kubernetes.\n\nResponsibilities:\n• Architect distributed Go settlement APIs\n\nRequirements:\n• Go\n• Kubernetes\n• PostgreSQL',
    hiringStatus: 'ACTIVE',
    status: 'LEAD',
  };

  const testClient: ExpertismTransferClient = {
    id: testCompanyId,
    company_id: testCompanyId,
    companyName: testCompanyName,
    company_name: testCompanyName,
    name: testCompanyName,
    domain: 'example.co.uk',
    industry: '62012 - Business and domestic software development',
    website: 'https://example.co.uk',
    location: 'London',
    notes: 'Scaling London core payments platform engineering team.',
    metadata: { isTestPayload: true },
    companyNumber: '00000000',
    companyStatus: 'active',
    companyPhone: '+44 20 7946 0192',
    region: 'London',
    companyTier: 'Scale-up',
    hiringStatus: 'ACTIVE',
    hasActiveVacancy: true,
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
  };

  return {
    schema: 'expertism.transfer.v1',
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
      activeVacancyCompanyCount: 1,
      existingHirerCount: 0,
      missingParentContactCount: 0,
      missingParentJobCount: 0,
    },
    companies: [
      {
        externalId: testCompanyId,
        company_id: testCompanyId,
        companyName: testCompanyName,
        company_name: testCompanyName,
        name: testCompanyName,
        domain: 'example.co.uk',
        industry: '62012 - Business and domestic software development',
        website: 'https://example.co.uk',
        location: 'London',
        notes: 'Scaling London core payments platform engineering team.',
        companyNumber: '00000000',
        companyStatus: 'active',
        companyPhone: '+44 20 7946 0192',
        region: 'London',
        companyTier: 'Scale-up',
        hiringStatus: 'ACTIVE',
        hasActiveVacancy: true,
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
        externalId: testContactId,
        companyExternalId: testCompanyId,
        company_id: testCompanyId,
        companyName: testCompanyName,
        company_name: testCompanyName,
        client_name: testCompanyName,
        company: testCompanyName,
        companyDomain: 'example.co.uk',
        name: 'Alex Morgan (Test Contact)',
        full_name: 'Alex Morgan (Test Contact)',
        title: 'VP of Engineering',
        role: 'VP of Engineering',
        job_title: 'VP of Engineering',
        roleType: 'Hiring Manager',
        seniority: 'C-Suite / VP',
        department: 'Engineering',
        targetRoles: 'Backend Software Engineer',
        email: 'alex.morgan@example.co.uk',
        phone: '+44 20 7946 0192',
        linkedinUrl: 'https://www.linkedin.com/in/alex-morgan-test',
        linkedin_url: 'https://www.linkedin.com/in/alex-morgan-test',
        location: 'London',
        outreachStatus: 'Not Contacted',
        notes: 'Connection test payload for Expertism_ATS',
        confidenceScore: 90,
        sourceUrl: 'https://www.linkedin.com/in/alex-morgan-test',
        source_url: 'https://www.linkedin.com/in/alex-morgan-test',
        isFallbackContact: false,
        leadStatus: 'LEAD',
      },
    ],
    jobs: [
      {
        externalId: testJobId,
        companyExternalId: testCompanyId,
        company_id: testCompanyId,
        contactExternalId: testContactId,
        contact_id: testContactId,
        contactName: 'Alex Morgan (Test Contact)',
        companyName: testCompanyName,
        company_name: testCompanyName,
        client_name: testCompanyName,
        company: testCompanyName,
        companyDomain: 'example.co.uk',
        title: 'Senior Backend Software Engineer (Go)',
        department: 'Software Engineering',
        location: 'London',
        employmentType: 'Full-time',
        employment_type: 'Full-time',
        workType: 'Hybrid',
        work_type: 'Hybrid',
        seniority: 'Senior',
        salaryRange: '£90,000 – £115,000',
        salary_range: '£90,000 – £115,000',
        salaryMin: 90000,
        salaryMax: 115000,
        currency: 'GBP',
        compType: 'ANNUAL',
        daysOpen: 21,
        techStack: ['Go', 'Kubernetes', 'PostgreSQL'],
        postedAt: exportedAt,
        sourceUrl: 'https://example.co.uk/careers',
        applyUrl: 'https://example.co.uk/careers',
        apply_url: 'https://example.co.uk/careers',
        job_description:
          'Build high-throughput payments services in Go and Kubernetes.\n\nResponsibilities:\n• Architect distributed Go settlement APIs\n\nRequirements:\n• Go\n• Kubernetes\n• PostgreSQL',
        leadStatus: 'LEAD',
        hiringStatus: 'ACTIVE',
        status: 'LEAD',
      },
    ],
    data: {
      clients: [testClient],
      contacts: [testContact],
      jobs: [testJob],
      candidates: [],
      submissions: [],
      resumes: [],
      emailTemplates: [],
    },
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

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text().catch(() => '');
    const trimmedText = rawText.trim();

    const looksLikeHtml =
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml') ||
      /^<(?:!doctype|html|head|body|meta|title|script|div)\b/i.test(trimmedText);

    if (looksLikeHtml) {
      return {
        ok: false,
        status: res.status,
        targetUrl,
        exportedAt: sanitizedPayload.exportedAt,
        error:
          'Target Expertism_ATS URL returned an HTML page instead of a JSON API response. Use Direct Tab Handoff, Supabase Sync, or Download .json in Export to ATS.',
      };
    }

    let data: {
      ok?: boolean;
      status?: number;
      targetUrl?: string;
      upstreamResponse?: unknown;
      error?: string;
      message?: string;
    } = {};

    if (trimmedText) {
      try {
        data = JSON.parse(trimmedText) as typeof data;
      } catch {
        return {
          ok: false,
          status: res.status,
          targetUrl,
          exportedAt: sanitizedPayload.exportedAt,
          error: `Export proxy returned non-JSON HTTP ${res.status}: ${trimmedText.slice(0, 180)}`,
        };
      }
    }

    if (!res.ok || data.ok !== true) {
      const fallbackError =
        data.error ||
        data.message ||
        (data.status && data.status !== 200
          ? `Expertism_ATS returned HTTP ${data.status}`
          : `Expertism_ATS did not confirm JSON import (HTTP ${res.status}). Use Direct Tab Handoff, Supabase Sync, or Download .json.`);
      return {
        ok: false,
        status: data.status || res.status,
        targetUrl,
        exportedAt: sanitizedPayload.exportedAt,
        upstreamResponse: data.upstreamResponse,
        error: fallbackError,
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

export function sliceRestructuredBundle(
  bundle: RestructuredLeadBundle,
  companySlice: RestructuredCompanyRecord[]
): RestructuredLeadBundle {
  const companyIds = new Set(companySlice.map((c) => c.id));
  const companyNames = new Set(
    companySlice.map((c) => normalizeTextKey(c.companyName)).filter(Boolean)
  );
  const contacts = companySlice.flatMap((c) => c.contacts);
  const jobSpecs = companySlice.flatMap((c) => c.job_specs);
  const activeCount = companySlice.filter((c) => c.has_active_vacancy).length;
  const linkedContactCount = contacts.filter(
    (ct) =>
      Boolean(ct.companyId) &&
      Boolean(ct.companyName) &&
      companyIds.has(ct.companyId) &&
      companyNames.has(normalizeTextKey(ct.companyName))
  ).length;
  const linkedJobSpecCount = jobSpecs.filter(
    (jb) =>
      Boolean(jb.companyId) &&
      Boolean(jb.companyName) &&
      companyIds.has(jb.companyId) &&
      companyNames.has(normalizeTextKey(jb.companyName))
  ).length;

  return {
    ...bundle,
    companies: companySlice,
    contacts,
    jobSpecs,
    summary: {
      ...bundle.summary,
      companyCount: companySlice.length,
      activeVacancyCompanyCount: activeCount,
      existingHirerCount: companySlice.length - activeCount,
      contactCount: contacts.length,
      linkedContactCount,
      missingParentContactCount: contacts.length - linkedContactCount,
      jobSpecCount: jobSpecs.length,
      linkedJobSpecCount,
      missingParentJobCount: jobSpecs.length - linkedJobSpecCount,
    },
  };
}

export async function dispatchAtsExportBatched(args: {
  settings: AtsExportSettings;
  activeMap: SavedMarketMap | null;
  bundle: RestructuredLeadBundle;
  outreachByCompany?: Record<string, OutreachPack>;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  batchSize?: number;
  onProgress?: (progress: BatchPublishProgress) => void;
}): Promise<{
  ok: boolean;
  exportedAt: string;
  targetUrl?: string;
  totalBatches: number;
  succeededCompanies: number;
  failedCompanies: number;
  totalContacts: number;
  totalJobs: number;
  batchErrors: string[];
}> {
  const {
    settings,
    activeMap,
    bundle,
    outreachByCompany = {},
    searchParams,
    expandedTitles,
    batchSize = 5,
    onProgress,
  } = args;

  const targetUrl = resolveAtsTargetUrl(settings.appOrEndpointUrl, settings.endpointPath);
  const exportedAt = new Date().toISOString();
  if (!targetUrl) {
    return {
      ok: false,
      exportedAt,
      totalBatches: 0,
      succeededCompanies: 0,
      failedCompanies: bundle.companies.length,
      totalContacts: 0,
      totalJobs: 0,
      batchErrors: [
        'Enter your Expertism_ATS app URL or API endpoint before pushing batches.',
      ],
    };
  }

  const chunkSize = Math.max(1, batchSize);
  const chunks: RestructuredCompanyRecord[][] = [];
  for (let i = 0; i < bundle.companies.length; i += chunkSize) {
    chunks.push(bundle.companies.slice(i, i + chunkSize));
  }

  let succeededCompanies = 0;
  let failedCompanies = 0;
  let totalContacts = 0;
  let totalJobs = 0;
  const batchErrors: string[] = [];

  for (let b = 0; b < chunks.length; b += 1) {
    const chunk = chunks[b];
    const label = `Batch ${b + 1}/${chunks.length}: ${chunk
      .map((c) => c.companyName)
      .slice(0, 2)
      .join(', ')}${chunk.length > 2 ? ` +${chunk.length - 2}` : ''}`;

    onProgress?.({
      active: true,
      target: 'ats',
      totalBatches: chunks.length,
      completedBatches: b,
      totalCompanies: bundle.companies.length,
      processedCompanies: succeededCompanies + failedCompanies,
      succeededCompanies,
      failedCompanies,
      currentBatchLabel: label,
    });

    const subBundle = sliceRestructuredBundle(bundle, chunk);
    const payload = buildAtsPayloadFromRestructured({
      activeMap,
      bundle: subBundle,
      outreachByCompany,
      searchParams,
      expandedTitles,
    });

    const res = await dispatchAtsExport({ settings, payload });
    if (res.ok) {
      succeededCompanies += chunk.length;
      totalContacts += payload.summary.contactCount;
      totalJobs += payload.summary.jobCount;
    } else {
      failedCompanies += chunk.length;
      batchErrors.push(`Batch ${b + 1}: ${res.error || 'Request failed'}`);
      const isNonTransientConfigFailure =
        b === 0 &&
        (res.status === 400 ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 404 ||
          /returned an HTML page|not permitted|Invalid Expertism_ATS URL/i.test(
            res.error || ''
          ));
      if (isNonTransientConfigFailure && chunks.length > 1) {
        const remainingCount = chunks
          .slice(b + 1)
          .reduce((acc, c) => acc + c.length, 0);
        failedCompanies += remainingCount;
        break;
      }
    }
  }

  onProgress?.({
    active: false,
    target: 'ats',
    totalBatches: chunks.length,
    completedBatches: chunks.length,
    totalCompanies: bundle.companies.length,
    processedCompanies: succeededCompanies + failedCompanies,
    succeededCompanies,
    failedCompanies,
    currentBatchLabel: null,
  });

  return {
    ok: failedCompanies === 0 && succeededCompanies > 0,
    exportedAt,
    targetUrl,
    totalBatches: chunks.length,
    succeededCompanies,
    failedCompanies,
    totalContacts,
    totalJobs,
    batchErrors,
  };
}
