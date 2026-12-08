import {
  CompanyDecisionMakerIntel,
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  ZohoCrmModule,
  ZohoCrmSettings,
  ZohoCrmWebhookPayload,
} from '../types/marketMap';
import {
  formatSalaryRange,
  inferEmailFromPattern,
  sanitizeExternalUrl,
} from './marketMapUtils';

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

export async function dispatchZohoWebhook(args: {
  settings: ZohoCrmSettings;
  payload: ZohoCrmWebhookPayload;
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

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: number;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      return {
        ok: false,
        status: data.status || res.status,
        sentAt: args.payload.sentAt,
        error: data.error || `Webhook returned HTTP ${data.status || res.status}`,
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
