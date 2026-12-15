import {
  BatchPublishProgress,
  CompanyDecisionMakerIntel,
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  RestructuredCompanyRecord,
  RestructuredLeadBundle,
  ZohoCrmModule,
  ZohoCrmSettings,
  ZohoCrmWebhookPayload,
} from '../types/marketMap';
import {
  formatSalaryRange,
  inferEmailFromPattern,
  sanitizeExternalUrl,
} from './marketMapUtils';
import { sanitizeTransferValue } from './atsExport';

export const STORAGE_ZOHO_CRM_SETTINGS_KEY = 'expertism_zoho_crm_settings_v1';
export const STORAGE_SERPER_KEY = 'expertism_serper_api_key_v1';

export const DEFAULT_MAKE_CRM_WEBHOOK_URL =
  'https://hook.eu1.make.com/vfvgnl8oazjafx3p3k179eahaurl81mr';

const PREVIOUS_DEFAULT_MAKE_CRM_WEBHOOK_URL =
  'https://hook.eu1.make.com/t4kd5lqrma3ans1c692uyd6w603zk8zz';

export function normalizeWebhookUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const makeMailStyle = trimmed.match(
    /^([a-zA-Z0-9_-]+)@(hook\.[a-z0-9-]+\.(?:make|integromat)\.com)$/i
  );
  if (makeMailStyle) {
    return `https://${makeMailStyle[2].toLowerCase()}/${makeMailStyle[1]}`;
  }
  return trimmed;
}

const DEFAULT_CRM_SETTINGS: ZohoCrmSettings = {
  webhookUrl: DEFAULT_MAKE_CRM_WEBHOOK_URL,
  targetModule: 'Leads',
  customHeaderName: '',
  customHeaderValue: '',
};

interface StoredZohoCrmSettings extends Partial<ZohoCrmSettings> {
  explicitlyCleared?: boolean;
}

export function readZohoCrmSettings(): ZohoCrmSettings {
  try {
    const raw = localStorage.getItem(STORAGE_ZOHO_CRM_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_CRM_SETTINGS };
    const parsed = JSON.parse(raw) as StoredZohoCrmSettings;
    const validModule: ZohoCrmModule =
      parsed.targetModule === 'Accounts' ||
      parsed.targetModule === 'Contacts' ||
      parsed.targetModule === 'Leads'
        ? parsed.targetModule
        : 'Leads';
    const rawUrl = typeof parsed.webhookUrl === 'string' ? normalizeWebhookUrl(parsed.webhookUrl) : '';
    const migratedUrl =
      rawUrl === PREVIOUS_DEFAULT_MAKE_CRM_WEBHOOK_URL ? DEFAULT_MAKE_CRM_WEBHOOK_URL : rawUrl;
    const webhookUrl =
      migratedUrl || (parsed.explicitlyCleared ? '' : DEFAULT_MAKE_CRM_WEBHOOK_URL);
    return {
      webhookUrl,
      targetModule: validModule,
      customHeaderName:
        typeof parsed.customHeaderName === 'string' ? parsed.customHeaderName : '',
      customHeaderValue:
        typeof parsed.customHeaderValue === 'string' ? parsed.customHeaderValue : '',
    };
  } catch {
    return { ...DEFAULT_CRM_SETTINGS };
  }
}

export function saveZohoCrmSettings(settings: ZohoCrmSettings): ZohoCrmSettings {
  const normalizedUrl = normalizeWebhookUrl(settings.webhookUrl);
  const normalized: ZohoCrmSettings = {
    webhookUrl: normalizedUrl,
    targetModule: settings.targetModule,
    customHeaderName: settings.customHeaderName?.trim() || '',
    customHeaderValue: settings.customHeaderValue?.trim() || '',
  };
  const persisted: StoredZohoCrmSettings = {
    ...normalized,
    explicitlyCleared: !normalizedUrl,
  };
  try {
    localStorage.setItem(STORAGE_ZOHO_CRM_SETTINGS_KEY, JSON.stringify(persisted));
  } catch {
    // Ignore storage quota errors
  }
  return normalized;
}

export function clearZohoCrmSettings(): ZohoCrmSettings {
  const cleared: ZohoCrmSettings = {
    webhookUrl: '',
    targetModule: 'Leads',
    customHeaderName: '',
    customHeaderValue: '',
  };
  try {
    localStorage.setItem(
      STORAGE_ZOHO_CRM_SETTINGS_KEY,
      JSON.stringify({ ...cleared, explicitlyCleared: true } satisfies StoredZohoCrmSettings)
    );
  } catch {
    // Ignore
  }
  return cleared;
}

export function buildZohoCrmPayload(args: {
  company: MarketMapCompany;
  intel?: CompanyDecisionMakerIntel | null;
  searchParams: MarketMapSearchParams;
  settings: ZohoCrmSettings;
}): ZohoCrmWebhookPayload {
  const { company, intel, searchParams, settings } = args;
  const country: MarketCountry = searchParams.country || 'UK';
  const defaultCurrency = MARKET_META[country].currencyCode;

  const companyLinkCandidates = [
    company.registryUrl,
    ...(company.sampleJobUrls || []),
    ...(company.liveJobListings || []).map((j) => j.url),
    ...(intel?.sourceLinks || []).map((s) => s.uri),
    ...(intel?.groundingSources || []).map((g) => g.uri),
  ];
  const companySourceLinks = Array.from(
    new Set(
      companyLinkCandidates
        .map((u) => sanitizeExternalUrl(u))
        .filter((u): u is string => Boolean(u))
    )
  ).slice(0, 15);

  const decisionMakers =
    intel && intel.decisionMakers.length > 0
      ? intel.decisionMakers.map((dm) => {
          const dmLinks = Array.from(
            new Set(
              [dm.sourceUrl, dm.xraySearchUrl]
                .map((u) => sanitizeExternalUrl(u))
                .filter((u): u is string => Boolean(u))
            )
          );
          return {
            name: dm.fullName,
            title: dm.currentTitle,
            roleType: dm.roleType,
            department: dm.department,
            targetRoles: dm.targetRoles || '',
            location: dm.location,
            snippetSignals: dm.rawSnippet || dm.tenureAndBackgroundSignals,
            inferredEmailPattern: company.emailPattern,
            inferredEmail: dm.inferredEmail,
            contactNumber: dm.contactNumber || intel?.companyContactNumber || company.companyPhone || '',
            outreachStatus: dm.outreachStatus,
            outreachNotes: dm.notes,
            confidenceScore: dm.confidenceScore,
            sourceLinks: dmLinks,
          };
        })
      : company.decisionMakers.map((dm) => {
          const personName = dm.personName?.trim() || `Target ${dm.roleTitle}`;
          const email = dm.personName?.trim()
            ? inferEmailFromPattern(dm.personName, company.emailPattern, company.domain)
            : '';
          return {
            name: personName,
            title: dm.roleTitle,
            roleType: dm.decisionMakerType,
            department: dm.department,
            targetRoles: searchParams.primaryTitles.slice(0, 3).join(', '),
            location: company.region,
            snippetSignals: `Target ${dm.decisionMakerType} seat overseeing ${
              company.coreTechStack.slice(0, 3).join(', ') || 'engineering & hiring'
            }.`,
            inferredEmailPattern: company.emailPattern,
            inferredEmail: email,
            contactNumber: company.companyPhone || '',
            outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
            outreachNotes: '',
            confidenceScore: dm.personName?.trim() ? 70 : 48,
            sourceLinks: [],
          };
        });

  return {
    sourceApp: 'Expertism 360 Niche Recruitment Market Mapper',
    targetModule: settings.targetModule,
    sentAt: new Date().toISOString(),
    mapParameters: {
      region:
        searchParams.regions.join(', ') ||
        company.region ||
        MARKET_META[country].allRegion,
      jobTitles: searchParams.primaryTitles,
      skills: searchParams.skills,
      seniority: searchParams.seniority,
    },
    company: {
      name: company.companyName,
      domain: company.domain,
      companyNumber: company.companyNumber,
      companyStatus: company.companyStatus || null,
      companyPhone: intel?.companyContactNumber || company.companyPhone || null,
      hqRegion: company.region,
      hiringStatus: company.hiringStatus,
      companyTier: company.companyTier,
      openRoleCount: company.openRoleCount,
      roleTitles: company.exactJobTitlesFound,
      salaryOrRateRange: formatSalaryRange(
        company.salaryMinGbp,
        company.salaryMaxGbp,
        company.compType,
        company.currency || defaultCurrency
      ),
      techStack: company.coreTechStack,
      recentHiringNews: company.recentHiringNews || null,
      headhuntingAngle: company.headhuntingAngle,
      isClientDoNotPoach: Boolean(company.isClientDnp),
      sourceLinks: companySourceLinks,
    },
    decisionMakers,
  };
}

export function buildTestZohoPayload(settings: ZohoCrmSettings): ZohoCrmWebhookPayload {
  return {
    sourceApp: 'Expertism 360 Niche Recruitment Market Mapper',
    isTestPayload: true,
    targetModule: settings.targetModule,
    sentAt: new Date().toISOString(),
    mapParameters: {
      region: 'London, All UK',
      jobTitles: ['Backend Software Engineer'],
      skills: ['Go', 'Kubernetes', 'PostgreSQL'],
      seniority: 'Senior',
    },
    company: {
      name: 'Test Company Ltd — Expertism Zoho Webhook Check',
      domain: 'example.co.uk',
      companyNumber: '00000000',
      companyStatus: 'active',
      companyPhone: '+44 20 7946 0192',
      hqRegion: 'London',
      hiringStatus: 'ACTIVE',
      companyTier: 'Scale-up',
      openRoleCount: 3,
      roleTitles: ['Senior Backend Engineer', 'Staff Platform Engineer'],
      salaryOrRateRange: '£85,000 – £115,000',
      techStack: ['Go', 'Kubernetes', 'PostgreSQL', 'AWS'],
      recentHiringNews: 'Sample test payload from Expertism 360 Market Mapper.',
      headhuntingAngle:
        'Test BD hook: scaling distributed payments engineering in London.',
      isClientDoNotPoach: false,
      sourceLinks: [
        'https://find-and-update.company-information.service.gov.uk',
      ],
    },
    decisionMakers: [
      {
        name: 'Alex Morgan (Sample)',
        title: 'VP of Engineering',
        roleType: 'Economic Buyer',
        department: 'Engineering',
        targetRoles: 'Backend Software Engineer',
        location: 'London',
        snippetSignals: 'Sample decision-maker record for Zoho CRM field mapping.',
        inferredEmailPattern: '{first}.{last}@example.co.uk',
        inferredEmail: 'alex.morgan@example.co.uk',
        contactNumber: '+44 20 7946 0192',
        outreachStatus: 'Not Contacted',
        outreachNotes: 'Test payload entry',
        confidenceScore: 90,
        sourceLinks: ['https://www.linkedin.com'],
      },
    ],
  };
}

export interface ZohoCrmRelationalBatchPayload {
  schema: 'expertism.transfer.v1';
  sourceApp: 'Expertism 360 Niche Recruitment Market Mapper';
  targetApp: 'Expertism_ATS';
  targetModule: ZohoCrmModule;
  sentAt: string;
  batch: {
    index: number;
    totalBatches: number;
    companyCount: number;
    contactCount: number;
    jobSpecCount: number;
  };
  mapParameters: {
    country: MarketCountry;
    region: string;
    jobTitles: string[];
    skills: string[];
    seniority: string;
  };
  companies: Array<{
    company_id: string;
    name: string;
    domain: string;
    company_number: string | null;
    company_status: string | null;
    phone: string | null;
    hq_region: string;
    company_tier: string;
    hiring_status: string;
    has_active_vacancy: boolean;
    open_role_count: number;
    salary_or_rate_range: string;
    tech_stack: string[];
    headhunting_angle: string;
    recent_hiring_news: string | null;
    is_client_do_not_poach: boolean;
    source_links: string[];
    enriched_fields: string[];
    missing_fields: string[];
    contacts: Array<{
      contact_id: string;
      company_id: string;
      company_name: string;
      company: string;
      name: string;
      full_name: string;
      job_title: string;
      role: string;
      role_type: string;
      seniority: string;
      department: string;
      target_roles: string;
      phone: string;
      email: string;
      linkedin_url: string | null;
      location: string;
      outreach_status: string;
      is_fallback_contact: boolean;
      confidence_score: number;
      source_url: string | null;
      enriched_fields: string[];
      missing_fields: string[];
    }>;
    job_specs: Array<{
      job_spec_id: string;
      company_id: string;
      contact_id: string;
      contact_name: string;
      contact_title: string;
      contact_match_reason: string;
      title: string;
      company: string;
      location: string;
      seniority: string;
      salary_range: string;
      tech_stack: string[];
      days_open: number | null;
      source_url: string | null;
      apply_url: string | null;
      description: string;
      description_plain: string;
      description_summary: string;
      sections: {
        overview: string | null;
        responsibilities: string[];
        requirements: string[];
        benefits: string[];
      };
      status: 'LEAD';
    }>;
  }>;
  contacts: Array<{
    contact_id: string;
    company_id: string;
    company_name: string;
    company: string;
    name: string;
    full_name: string;
    job_title: string;
    role: string;
    role_type: string;
    seniority: string;
    department: string;
    target_roles: string;
    location: string;
    phone: string;
    email: string;
    linkedin_url: string | null;
    source_url: string | null;
    is_fallback_contact: boolean;
    confidence_score: number;
  }>;
  job_specs: Array<{
    job_spec_id: string;
    company_id: string;
    contact_id: string;
    company_name: string;
    company: string;
    contact_name: string;
    title: string;
    location: string;
    seniority: string;
    salary_range: string;
    tech_stack: string[];
    source_url: string | null;
    apply_url: string | null;
    description: string;
    description_plain: string;
    description_summary: string;
    sections: {
      overview: string | null;
      responsibilities: string[];
      requirements: string[];
      benefits: string[];
    };
    status: 'LEAD';
  }>;
}

export function buildZohoCrmBatchPayloadFromRestructured(args: {
  companiesChunk: RestructuredCompanyRecord[];
  batchIndex: number;
  totalBatches: number;
  searchParams: MarketMapSearchParams;
  settings: ZohoCrmSettings;
}): ZohoCrmRelationalBatchPayload {
  const { companiesChunk, batchIndex, totalBatches, searchParams, settings } = args;
  const country: MarketCountry = searchParams.country || 'UK';
  const flatContacts: ZohoCrmRelationalBatchPayload['contacts'] = [];
  const flatJobs: ZohoCrmRelationalBatchPayload['job_specs'] = [];

  const mappedCompanies = companiesChunk.map((c) => {
    const mappedContacts = c.contacts.map((ct) => {
      flatContacts.push({
        contact_id: ct.id,
        company_id: c.id,
        company_name: c.companyName,
        company: c.companyName,
        name: ct.name,
        full_name: ct.name,
        job_title: ct.jobTitle,
        role: ct.jobTitle,
        role_type: ct.roleType,
        seniority: ct.seniority,
        department: ct.department,
        target_roles: ct.targetRoles,
        location: ct.location,
        phone: ct.phone,
        email: ct.email,
        linkedin_url: ct.linkedinUrl,
        source_url: ct.sourceMetadata.sourceUrl,
        is_fallback_contact: ct.isFallbackContact,
        confidence_score: ct.sourceMetadata.confidenceScore,
      });
      return {
        contact_id: ct.id,
        company_id: c.id,
        company_name: c.companyName,
        company: c.companyName,
        name: ct.name,
        full_name: ct.name,
        job_title: ct.jobTitle,
        role: ct.jobTitle,
        role_type: ct.roleType,
        seniority: ct.seniority,
        department: ct.department,
        target_roles: ct.targetRoles,
        phone: ct.phone,
        email: ct.email,
        linkedin_url: ct.linkedinUrl,
        location: ct.location,
        outreach_status: ct.outreachStatus,
        is_fallback_contact: ct.isFallbackContact,
        confidence_score: ct.sourceMetadata.confidenceScore,
        source_url: ct.sourceMetadata.sourceUrl,
        enriched_fields: ct.audit.enrichedFields,
        missing_fields: ct.audit.missingFields,
      };
    });

    const mappedJobs = c.job_specs.map((jb) => {
      const resolvedUrl = jb.applyUrl || jb.sourceUrl;
      flatJobs.push({
        job_spec_id: jb.id,
        company_id: c.id,
        contact_id: jb.contactId,
        company_name: c.companyName,
        company: c.companyName,
        contact_name: jb.contactName,
        title: jb.title,
        location: jb.location,
        seniority: jb.seniority,
        salary_range: jb.salaryRange,
        tech_stack: jb.techStack,
        source_url: jb.sourceUrl,
        apply_url: resolvedUrl,
        description: jb.descriptionPlain,
        description_plain: jb.descriptionPlain,
        description_summary: jb.descriptionSummary,
        sections: jb.sections,
        status: 'LEAD',
      });
      return {
        job_spec_id: jb.id,
        company_id: c.id,
        contact_id: jb.contactId,
        contact_name: jb.contactName,
        contact_title: jb.contactTitle,
        contact_match_reason: jb.contactMatchReason,
        title: jb.title,
        company: c.companyName,
        location: jb.location,
        seniority: jb.seniority,
        salary_range: jb.salaryRange,
        tech_stack: jb.techStack,
        days_open: jb.daysOpen,
        source_url: jb.sourceUrl,
        apply_url: resolvedUrl,
        description: jb.descriptionPlain,
        description_plain: jb.descriptionPlain,
        description_summary: jb.descriptionSummary,
        sections: jb.sections,
        status: 'LEAD' as const,
      };
    });

    return {
      company_id: c.id,
      name: c.companyName,
      domain: c.domain,
      company_number: c.companyNumber,
      company_status: c.companyStatus,
      phone: c.companyPhone,
      hq_region: c.region,
      company_tier: c.companyTier,
      hiring_status: c.hiringStatus,
      has_active_vacancy: c.has_active_vacancy,
      open_role_count: c.openRoleCount,
      salary_or_rate_range: c.salaryRange,
      tech_stack: c.coreTechStack,
      headhunting_angle: c.headhuntingAngle,
      recent_hiring_news: c.recentHiringNews,
      is_client_do_not_poach: c.isClientDoNotPoach,
      source_links: c.sourceLinks,
      enriched_fields: c.audit.enrichedFields,
      missing_fields: c.audit.missingFields,
      contacts: mappedContacts,
      job_specs: mappedJobs,
    };
  });

  return sanitizeTransferValue({
    schema: 'expertism.transfer.v1',
    sourceApp: 'Expertism 360 Niche Recruitment Market Mapper',
    targetApp: 'Expertism_ATS',
    targetModule: settings.targetModule,
    sentAt: new Date().toISOString(),
    batch: {
      index: batchIndex + 1,
      totalBatches,
      companyCount: mappedCompanies.length,
      contactCount: flatContacts.length,
      jobSpecCount: flatJobs.length,
    },
    mapParameters: {
      country,
      region: searchParams.regions.join(', ') || MARKET_META[country].allRegion,
      jobTitles: searchParams.primaryTitles,
      skills: searchParams.skills,
      seniority: searchParams.seniority,
    },
    companies: mappedCompanies,
    contacts: flatContacts,
    job_specs: flatJobs,
  });
}

export async function dispatchZohoWebhook(args: {
  settings: ZohoCrmSettings;
  payload: ZohoCrmWebhookPayload | ZohoCrmRelationalBatchPayload;
}): Promise<{ ok: boolean; status?: number; sentAt: string; error?: string }> {
  const webhookUrl = normalizeWebhookUrl(args.settings.webhookUrl);
  if (!webhookUrl) {
    return {
      ok: false,
      sentAt: args.payload.sentAt,
      error: 'Zoho CRM Webhook URL is not configured. Open API Settings in the top bar first.',
    };
  }

  try {
    const res = await fetch('/api/crm/send-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        webhookUrl,
        customHeaderName: args.settings.customHeaderName?.trim() || undefined,
        customHeaderValue: args.settings.customHeaderValue?.trim() || undefined,
        payload: args.payload,
      }),
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text().catch(() => '');
    const trimmedText = rawText.trim();

    if (
      contentType.includes('text/html') ||
      /^<(?:!doctype|html|head|body)\b/i.test(trimmedText)
    ) {
      return {
        ok: false,
        status: res.status,
        sentAt: args.payload.sentAt,
        error: 'Webhook proxy returned an HTML page instead of a JSON API response.',
      };
    }

    let data: {
      ok?: boolean;
      status?: number;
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
          sentAt: args.payload.sentAt,
          error: `Webhook proxy returned non-JSON HTTP ${res.status}: ${trimmedText.slice(0, 180)}`,
        };
      }
    }

    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        status: data.status || res.status,
        sentAt: args.payload.sentAt,
        error:
          data.error ||
          data.message ||
          `Webhook endpoint did not confirm delivery (HTTP ${data.status || res.status})`,
      };
    }

    return {
      ok: true,
      status: data.status || 200,
      sentAt: args.payload.sentAt,
    };
  } catch (err) {
    return {
      ok: false,
      sentAt: args.payload.sentAt,
      error: err instanceof Error ? err.message : 'Network error dispatching CRM webhook.',
    };
  }
}

export async function dispatchZohoWebhookBatched(args: {
  settings: ZohoCrmSettings;
  bundle: RestructuredLeadBundle;
  searchParams: MarketMapSearchParams;
  batchSize?: number;
  onProgress?: (progress: BatchPublishProgress) => void;
}): Promise<{
  ok: boolean;
  sentAt: string;
  totalBatches: number;
  succeededCompanies: number;
  failedCompanies: number;
  totalContacts: number;
  totalJobs: number;
  batchErrors: string[];
}> {
  const { settings, bundle, searchParams, batchSize = 5, onProgress } = args;
  const webhookUrl = normalizeWebhookUrl(settings.webhookUrl);
  const sentAt = new Date().toISOString();

  if (!webhookUrl) {
    return {
      ok: false,
      sentAt,
      totalBatches: 0,
      succeededCompanies: 0,
      failedCompanies: bundle.companies.length,
      totalContacts: 0,
      totalJobs: 0,
      batchErrors: [
        'Zoho CRM Webhook URL is not configured. Open API Settings to set a webhook endpoint.',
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
      target: 'crm',
      totalBatches: chunks.length,
      completedBatches: b,
      totalCompanies: bundle.companies.length,
      processedCompanies: succeededCompanies + failedCompanies,
      succeededCompanies,
      failedCompanies,
      currentBatchLabel: label,
    });

    const batchPayload = buildZohoCrmBatchPayloadFromRestructured({
      companiesChunk: chunk,
      batchIndex: b,
      totalBatches: chunks.length,
      searchParams,
      settings,
    });

    const res = await dispatchZohoWebhook({
      settings,
      payload: batchPayload,
    });

    if (res.ok) {
      succeededCompanies += chunk.length;
      totalContacts += batchPayload.batch.contactCount;
      totalJobs += batchPayload.batch.jobSpecCount;
    } else {
      failedCompanies += chunk.length;
      batchErrors.push(`Batch ${b + 1}: ${res.error || 'CRM webhook error'}`);
    }
  }

  onProgress?.({
    active: false,
    target: 'crm',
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
    sentAt,
    totalBatches: chunks.length,
    succeededCompanies,
    failedCompanies,
    totalContacts,
    totalJobs,
    batchErrors,
  };
}
