import {
  CompaniesHouseLookupResult,
  CompanyDecisionMakerIntel,
  ContactMatchReason,
  EnrichmentPassProgress,
  ExtractedDecisionMakerRecord,
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  RestructuredCompanyRecord,
  RestructuredContact,
  RestructuredJobSpec,
  RestructuredLeadBundle,
  SavedMarketMap,
} from '../types/marketMap';
import {
  formatSalaryRange,
  inferEmailFromPattern,
  sanitizeExternalUrl,
} from './marketMapUtils';
import { normalizeJobDescription } from './jobDescriptionFormatter';

const STORAGE_SERPER_KEY = 'expertism_serper_api_key_v1';

const GENERIC_NON_CORPORATE_DOMAINS = new Set([
  'companieshouse.uk',
  'example.com',
  'example.co.uk',
  'linkedin.com',
  'www.linkedin.com',
  'google.com',
  'adzuna.co.uk',
  'adzuna.co.za',
  'gmail.com',
  'outlook.com',
  'yahoo.com',
  'hotmail.com',
  'indeed.com',
  'indeed.co.uk',
  'glassdoor.co.uk',
  'glassdoor.com',
]);

const LEGAL_SUFFIX_WORDS = new Set([
  'limited',
  'ltd',
  'plc',
  'inc',
  'incorporated',
  'corp',
  'corporation',
  'llc',
  'llp',
  'lp',
  'gmbh',
  'pty',
  'sa',
  'bv',
  'nv',
  'co',
  'company',
  'holdings',
  'holding',
  'group',
  'uk',
  'za',
  'sa',
  'international',
]);

const GENERIC_TITLE_STOP_WORDS = new Set([
  'senior',
  'lead',
  'staff',
  'principal',
  'mid',
  'junior',
  'level',
  'head',
  'of',
  'director',
  'vp',
  'manager',
  'engineer',
  'developer',
  'architect',
  'specialist',
  'consultant',
  'analyst',
  'uk',
  'remote',
  'london',
  'manchester',
  'south',
  'africa',
  'johannesburg',
  'cape',
  'town',
  'and',
  'the',
  'or',
]);

export function normalizeDomainForDedup(rawDomain?: string | null): string {
  const clean = (rawDomain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .trim();

  if (!clean || !clean.includes('.')) return '';
  if (clean.endsWith('.companieshouse.uk')) return '';
  if (GENERIC_NON_CORPORATE_DOMAINS.has(clean)) return '';
  return clean;
}

export function normalizeCompanyDisplayName(rawName?: string | null): string {
  return (rawName || '').replace(/\s+/g, ' ').trim();
}

export function normalizeCompanyWebsite(rawDomain?: string | null): string {
  const norm = normalizeDomainForDedup(rawDomain);
  if (norm) return `https://${norm}`;
  const fallback = (rawDomain || '').trim();
  if (!fallback) return '';
  if (/^https?:\/\//i.test(fallback)) return sanitizeExternalUrl(fallback) || '';
  if (fallback.includes('.') && !fallback.endsWith('.companieshouse.uk')) {
    return `https://${fallback.replace(/^\/+/, '')}`;
  }
  return '';
}

export function normalizeCompanyNameForDedup(rawName?: string | null): {
  canonicalWords: string;
  slug: string;
} {
  const normalized = (rawName || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return { canonicalWords: '', slug: '' };

  const tokens = normalized.split(' ').filter(Boolean);
  while (tokens.length > 1 && LEGAL_SUFFIX_WORDS.has(tokens[tokens.length - 1])) {
    tokens.pop();
  }

  const canonicalWords = tokens.join(' ');
  const slug = tokens.join('');
  return { canonicalWords, slug };
}

export function inferJobDepartmentAndWorkType(args: {
  title: string;
  location?: string | null;
  compType?: 'ANNUAL' | 'DAY_RATE';
  techStack?: string[];
  department?: string | null;
  employmentType?: string | null;
  workType?: string | null;
}): {
  department: string;
  employmentType: string;
  workType: string;
} {
  const combined = `${args.title} ${(args.techStack || []).join(' ')}`.toLowerCase();
  let department = (args.department || '').trim();
  if (!department) {
    if (/\b(cto|vp engineering|head of engineering|engineering director|director of engineering)\b/.test(combined)) {
      department = 'Engineering Leadership';
    } else if (/\b(ai|ml|machine learning|llm|nlp|computer vision|mlops|deep learning)\b/.test(combined)) {
      department = 'AI & Machine Learning';
    } else if (/\b(data engineer|data scientist|analytics|bi\b|snowflake|dbt|spark|kafka|etl)\b/.test(combined)) {
      department = 'Data & Analytics';
    } else if (/\b(security|secops|devsecops|cyber|appsec|soc\b|iam)\b/.test(combined)) {
      department = 'Cybersecurity & DevSecOps';
    } else if (/\b(devops|sre|platform|infrastructure|cloud|kubernetes|terraform)\b/.test(combined)) {
      department = 'Cloud & Platform Engineering';
    } else if (/\b(frontend|react|vue|angular|ios|android|mobile|ui\b)\b/.test(combined)) {
      department = 'Frontend & Mobile Engineering';
    } else if (/\b(product manager|product owner|delivery|scrum|programme|business analyst)\b/.test(combined)) {
      department = 'Product & Delivery';
    } else {
      department = 'Software Engineering';
    }
  }

  const employmentType =
    (args.employmentType || '').trim() ||
    (args.compType === 'DAY_RATE' ? 'Contract' : 'Full-time');

  let workType = (args.workType || '').trim();
  if (!workType) {
    const loc = (args.location || '').toLowerCase();
    if (/\bremote\b/.test(loc)) workType = 'Remote';
    else if (/\bon-?site|in-?office\b/.test(loc)) workType = 'On-site';
    else workType = 'Hybrid';
  }

  return { department, employmentType, workType };
}

export function isPlaceholderContactName(rawName?: string | null): boolean {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return true;
  if (/^target\s+/i.test(trimmed)) return true;
  if (/^hiring team\b/i.test(trimmed)) return true;
  if (/^(unidentified|unknown|n\/a|tbd|none|placeholder)\b/i.test(trimmed)) return true;
  if (/\b(limited|ltd|plc|llp|inc\.?|corp\.?|corporation|nominees|secretaries|registrars|trustees|directors)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function normalizePersonDisplayName(rawName?: string | null): string {
  const cleaned = (rawName || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.includes(',')) {
    const [surnamePart, givenPart] = cleaned.split(',', 2);
    const surname = (surnamePart || '').trim();
    const given = (givenPart || '').trim();
    if (surname && given) {
      return `${given} ${surname}`
        .toLowerCase()
        .replace(/\b([a-z])/g, (m) => m.toUpperCase())
        .replace(/\s+/g, ' ')
        .trim();
    }
  }
  if (cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned)) {
    return cleaned
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }
  return cleaned;
}

export function inferContactSeniority(title?: string | null, roleType?: string | null): string {
  const combined = `${title || ''} ${roleType || ''}`.toLowerCase();
  if (/\b(cto|cio|ciso|cdo|ceo|coo|chief|vp|vice president|svp|evp)\b/.test(combined)) {
    return 'C-Suite / VP';
  }
  if (/\b(director|head of|head\b|managing director|partner)\b/.test(combined)) {
    return 'Director / Head';
  }
  if (/\b(principal|staff|distinguished|fellow|enterprise architect|chief architect)\b/.test(combined)) {
    return 'Staff / Principal';
  }
  if (/\b(lead|manager|engineering manager|delivery manager|chapter lead|tech lead)\b/.test(combined)) {
    return 'Lead / Manager';
  }
  if (/\b(senior|sr\.?)\b/.test(combined)) {
    return 'Senior';
  }
  return 'Specialist / Leadership';
}

export function extractLinkedInProfileUrl(candidates: Array<string | null | undefined>): string | null {
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    // Match embedded linkedin.com/in/... URLs inside text/snippets as well as direct URLs
    const embedded = raw.match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[a-zA-Z0-9_%-]+\/?/i);
    if (embedded && embedded[0]) {
      const safe = sanitizeExternalUrl(embedded[0]);
      if (safe) return safe;
    }
    const safeDirect = sanitizeExternalUrl(raw);
    if (safeDirect && /linkedin\.com\/in\//i.test(safeDirect)) {
      return safeDirect;
    }
  }
  return null;
}

function extractLinkedInSlug(url?: string | null): string {
  if (!url) return '';
  const m = url.match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? m[1].toLowerCase() : '';
}

function normalizePhoneString(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  // Reject non-phone placeholders
  if (/^(unknown|n\/a|none|tbd|-+)$/i.test(trimmed)) return '';
  return trimmed;
}

function extractDomainDisciplineTokens(text: string): string[] {
  const normalized = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !GENERIC_TITLE_STOP_WORDS.has(w));
  return Array.from(new Set(normalized));
}

function chooseBestContactForJobSpec(args: {
  jobTitle: string;
  jobTechStack: string[];
  contacts: RestructuredContact[];
}): {
  contact: RestructuredContact;
  matchReason: ContactMatchReason;
} {
  const { jobTitle, jobTechStack, contacts } = args;
  const titleOnlyTokens = extractDomainDisciplineTokens(jobTitle);
  const stackOnlyTokens = extractDomainDisciplineTokens(jobTechStack.slice(0, 5).join(' '));
  const jobTitleLower = jobTitle.toLowerCase().trim();

  let bestContact = contacts[0];
  let bestReason: ContactMatchReason = contacts[0]?.isFallbackContact
    ? 'fallback_contact'
    : 'primary_company_contact';
  let bestScore = -999;

  for (const contact of contacts) {
    if (contact.isFallbackContact) {
      if (bestScore < -100) {
        bestContact = contact;
        bestReason = 'fallback_contact';
        bestScore = -100;
      }
      continue;
    }

    let score = 0;
    let reason: ContactMatchReason = 'primary_company_contact';

    const targetRolesLower = (contact.targetRoles || '').toLowerCase();
    const titleLower = (contact.jobTitle || '').toLowerCase();
    const deptLower = (contact.department || '').toLowerCase();

    const targetTokens = extractDomainDisciplineTokens(targetRolesLower);
    const titleAndDeptTokens = extractDomainDisciplineTokens(`${titleLower} ${deptLower}`);

    const targetTitleOverlapCount = titleOnlyTokens.filter((tok) =>
      targetTokens.includes(tok)
    ).length;
    const titleDeptOverlapCount = titleOnlyTokens.filter((tok) =>
      titleAndDeptTokens.includes(tok)
    ).length;
    const stackOverlapCount = stackOnlyTokens.filter(
      (tok) => targetTokens.includes(tok) || titleAndDeptTokens.includes(tok)
    ).length;

    const targetRolePhrases = targetRolesLower
      .split(/[,;|]/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3);

    if (
      targetRolePhrases.some(
        (phrase) =>
          jobTitleLower === phrase ||
          jobTitleLower.includes(phrase) ||
          phrase.includes(jobTitleLower)
      )
    ) {
      score += 85;
      reason = 'role_title_match';
    } else if (targetTitleOverlapCount > 0) {
      score += 50 + Math.min(30, targetTitleOverlapCount * 15);
      reason = 'role_title_match';
    }

    if (titleDeptOverlapCount > 0) {
      score += 42 + Math.min(30, titleDeptOverlapCount * 14);
      reason = 'role_title_match';
    }

    if (stackOverlapCount > 0) {
      score += Math.min(12, stackOverlapCount * 4);
    }

    const rtLower = (contact.roleType || '').toLowerCase();
    if (rtLower.includes('hiring manager')) {
      score += 24;
      if (reason === 'primary_company_contact') reason = 'hiring_manager_match';
    } else if (rtLower.includes('technical lead')) {
      score += 20;
      if (reason === 'primary_company_contact') reason = 'hiring_manager_match';
    } else if (rtLower.includes('economic buyer')) {
      score += 15;
    } else if (rtLower.includes('talent gatekeeper')) {
      score += 10;
    }

    if (!isPlaceholderContactName(contact.name)) {
      score += 15;
    }
    if (contact.email) score += 6;
    if (contact.phone) score += 5;
    if (contact.linkedinUrl) score += 5;
    score += Math.round((contact.sourceMetadata.confidenceScore || 0) / 25);

    if (score > bestScore) {
      bestScore = score;
      bestContact = contact;
      bestReason = reason;
    }
  }

  return {
    contact: bestContact,
    matchReason: bestReason,
  };
}

interface CompanyMergeBucket {
  primaryCompany: MarketMapCompany;
  aliases: MarketMapCompany[];
  aliasKeys: string[];
  normalizedDomain: string;
  canonicalSlug: string;
}

export function deduplicateCompaniesForAts(companies: MarketMapCompany[]): CompanyMergeBucket[] {
  const buckets: CompanyMergeBucket[] = [];
  const byDomain = new Map<string, CompanyMergeBucket>();
  const bySlug = new Map<string, CompanyMergeBucket>();

  for (const company of companies) {
    const cleanCompanyName = normalizeCompanyDisplayName(company?.companyName);
    if (!company || !cleanCompanyName) continue;

    const normDomain = normalizeDomainForDedup(company.domain);
    const { slug } = normalizeCompanyNameForDedup(cleanCompanyName);
    const idKey = (company.id || '').trim().toLowerCase();
    const normKey = (company.normalizedKey || '').trim().toLowerCase();
    const fallbackSlug = normKey || idKey;
    const effectiveSlug = slug || fallbackSlug;

    const bucket =
      (normDomain ? byDomain.get(normDomain) : undefined) ||
      (effectiveSlug ? bySlug.get(effectiveSlug) : undefined) ||
      (normKey ? bySlug.get(normKey) : undefined) ||
      (idKey ? bySlug.get(idKey) : undefined);

    if (!bucket) {
      const nextBucket: CompanyMergeBucket = {
        primaryCompany: { ...company, companyName: cleanCompanyName },
        aliases: [company],
        aliasKeys: Array.from(new Set([company.normalizedKey, company.id].filter(Boolean))),
        normalizedDomain: normDomain,
        canonicalSlug: effectiveSlug,
      };
      buckets.push(nextBucket);
      if (normDomain) byDomain.set(normDomain, nextBucket);
      if (effectiveSlug) bySlug.set(effectiveSlug, nextBucket);
      if (normKey) bySlug.set(normKey, nextBucket);
      if (idKey) bySlug.set(idKey, nextBucket);
      continue;
    }

    bucket.aliases.push(company);
    if (company.normalizedKey && !bucket.aliasKeys.includes(company.normalizedKey)) {
      bucket.aliasKeys.push(company.normalizedKey);
      bySlug.set(company.normalizedKey.trim().toLowerCase(), bucket);
    }
    if (company.id && !bucket.aliasKeys.includes(company.id)) {
      bucket.aliasKeys.push(company.id);
      bySlug.set(company.id.trim().toLowerCase(), bucket);
    }
    if (normDomain && !bucket.normalizedDomain) {
      bucket.normalizedDomain = normDomain;
      byDomain.set(normDomain, bucket);
    }

    const base = bucket.primaryCompany;
    const incomingActive = company.hiringStatus === 'ACTIVE';
    const baseActive = base.hiringStatus === 'ACTIVE';

    bucket.primaryCompany = {
      ...base,
      companyName: (() => {
        const baseHasUpper = /[A-Z]/.test(base.companyName);
        const incomingHasUpper = /[A-Z]/.test(cleanCompanyName);
        if (baseHasUpper !== incomingHasUpper) {
          return baseHasUpper ? base.companyName : cleanCompanyName;
        }
        return base.companyName.length >= cleanCompanyName.length
          ? base.companyName
          : cleanCompanyName;
      })(),
      domain: normalizeDomainForDedup(base.domain)
        ? base.domain
        : company.domain || base.domain,
      emailPattern:
        base.emailPattern && !base.emailPattern.includes('companieshouse.uk')
          ? base.emailPattern
          : company.emailPattern || base.emailPattern,
      hiringStatus: baseActive || incomingActive ? 'ACTIVE' : 'ESTABLISHED',
      openRoleCount: Math.max(base.openRoleCount || 0, company.openRoleCount || 0),
      exactJobTitlesFound: Array.from(
        new Set([...(base.exactJobTitlesFound || []), ...(company.exactJobTitlesFound || [])])
      ),
      salaryMinGbp: base.salaryMinGbp ?? company.salaryMinGbp,
      salaryMaxGbp: base.salaryMaxGbp ?? company.salaryMaxGbp,
      daysOpen: base.daysOpen ?? company.daysOpen,
      bdUrgencyScore: Math.max(base.bdUrgencyScore || 0, company.bdUrgencyScore || 0),
      coreTechStack: Array.from(
        new Set([...(base.coreTechStack || []), ...(company.coreTechStack || [])])
      ).slice(0, 12),
      companyNumber: base.companyNumber || company.companyNumber,
      companyStatus: base.companyStatus || company.companyStatus,
      dateOfCreation: base.dateOfCreation || company.dateOfCreation,
      sicCodes: Array.from(
        new Set([...(base.sicCodes || []), ...(company.sicCodes || [])])
      ),
      registeredOfficeAddress:
        base.registeredOfficeAddress || company.registeredOfficeAddress,
      companyPhone: base.companyPhone || company.companyPhone,
      recentHiringNews: base.recentHiringNews || company.recentHiringNews,
      registryUrl: base.registryUrl || company.registryUrl,
      sampleJobUrls: Array.from(
        new Set([...(base.sampleJobUrls || []), ...(company.sampleJobUrls || [])])
      ),
      liveJobListings: [
        ...(base.liveJobListings || []),
        ...(company.liveJobListings || []),
      ],
      sources: Array.from(new Set([...(base.sources || []), ...(company.sources || [])])),
      decisionMakers: [...(base.decisionMakers || []), ...(company.decisionMakers || [])],
      isClientDnp: Boolean(base.isClientDnp || company.isClientDnp),
      lastEnrichedAtUtc: base.lastEnrichedAtUtc || company.lastEnrichedAtUtc,
    };
  }

  return buckets;
}

export function restructureCompaniesForAts(args: {
  activeMap?: SavedMarketMap | null;
  companies: MarketMapCompany[];
  decisionMakerIntelByCompany?: Record<string, CompanyDecisionMakerIntel>;
  searchParams?: MarketMapSearchParams | null;
  generatedAt?: string;
}): RestructuredLeadBundle {
  const { activeMap, companies, decisionMakerIntelByCompany = {}, searchParams } = args;
  const effectiveParams: Partial<MarketMapSearchParams> = activeMap?.params || searchParams || {};
  const country: MarketCountry = effectiveParams.country || (companies[0]?.currency === 'ZAR' ? 'ZA' : 'UK');
  const defaultCurrency = MARKET_META[country].currencyCode;
  const latestEnriched = companies
    .map((c) => c.lastEnrichedAtUtc || '')
    .filter(Boolean)
    .sort()
    .slice(-1)[0];
  const generatedAt =
    args.generatedAt || activeMap?.updatedAtUtc || latestEnriched || '1970-01-01T00:00:00.000Z';

  const buckets = deduplicateCompaniesForAts(companies);
  const warnings: string[] = [];
  const dedupCount = companies.length - buckets.length;
  if (dedupCount > 0) {
    warnings.push(
      `Deduplicated ${dedupCount} overlapping employer ${
        dedupCount === 1 ? 'record' : 'records'
      } by normalized company name/domain.`
    );
  }

  const restructuredCompanies: RestructuredCompanyRecord[] = [];
  const allContacts: RestructuredContact[] = [];
  const allJobSpecs: RestructuredJobSpec[] = [];
  const usedClientIds = new Set<string>();
  const usedGlobalContactIds = new Set<string>();
  const usedGlobalJobIds = new Set<string>();

  for (const bucket of buckets) {
    const company = bucket.primaryCompany;
    const canonicalCompanyName = normalizeCompanyDisplayName(company.companyName);
    let clientId = company.normalizedKey || company.id || bucket.canonicalSlug || 'company';
    if (usedClientIds.has(clientId)) {
      let suffix = 2;
      while (usedClientIds.has(`${clientId}-${suffix}`)) {
        suffix += 1;
      }
      clientId = `${clientId}-${suffix}`;
    }
    usedClientIds.add(clientId);
    const currency = company.currency || defaultCurrency;
    const salaryRange = formatSalaryRange(
      company.salaryMinGbp,
      company.salaryMaxGbp,
      company.compType,
      currency
    );

    // Gather all cached intel across merged company aliases
    const aliasIntels = bucket.aliasKeys
      .map((k) => decisionMakerIntelByCompany[k])
      .filter((x): x is CompanyDecisionMakerIntel => Boolean(x));
    const primaryIntel = aliasIntels[0] || null;

    const companyPhone =
      normalizePhoneString(
        aliasIntels.find((i) => normalizePhoneString(i.companyContactNumber))
          ?.companyContactNumber || company.companyPhone
      ) || null;

    const resolvedCompanyNumber =
      aliasIntels.find((i) => i.registrySummary?.companyNumber)?.registrySummary?.companyNumber ||
      company.companyNumber ||
      null;

    const resolvedCompanyStatus =
      aliasIntels.find((i) => i.registrySummary?.companyStatus)?.registrySummary?.companyStatus ||
      company.companyStatus ||
      null;

    const resolvedOfficeAddress =
      aliasIntels.find((i) => i.registrySummary?.registeredOfficeAddress)?.registrySummary
        ?.registeredOfficeAddress ||
      company.registeredOfficeAddress ||
      null;

    const resolvedRegistryUrl = sanitizeExternalUrl(
      aliasIntels.find((i) => i.registrySummary?.registryUrl)?.registrySummary?.registryUrl ||
        company.registryUrl
    );

    const linkCandidates: Array<string | null | undefined> = [
      resolvedRegistryUrl,
      ...(company.sampleJobUrls || []),
      ...(company.liveJobListings || []).map((j) => j.url),
    ];
    for (const intel of aliasIntels) {
      for (const j of intel.liveJobListings || []) linkCandidates.push(j.url);
      for (const s of intel.sourceLinks || []) linkCandidates.push(s.uri);
      for (const g of intel.groundingSources || []) linkCandidates.push(g.uri);
    }

    const sourceLinks = Array.from(
      new Set(
        linkCandidates
          .map((u) => sanitizeExternalUrl(u))
          .filter((u): u is string => Boolean(u))
      )
    ).slice(0, 15);

    const rawDomain = normalizeDomainForDedup(company.domain) || company.domain || '';
    const emailPattern =
      company.emailPattern ||
      (rawDomain ? `{first}.{last}@${rawDomain}` : '');

    // Build and deduplicate contacts grouped under this company
    const candidateContacts: RestructuredContact[] = [];

    // 1. Extracted decision-makers from cached / live drill-down intel
    for (const intel of aliasIntels) {
      const originProvenance: 'live_enriched' | 'cached_intel' =
        intel.provider === 'multi_channel_live' || intel.provider === 'gemini_search_grounding'
          ? 'live_enriched'
          : 'cached_intel';

      for (const dm of intel.decisionMakers || []) {
        const normalizedDmName = normalizePersonDisplayName(dm.fullName);
        const cleanName = normalizedDmName || `Target ${dm.currentTitle || 'Hiring Lead'}`;
        const cleanTitle = (dm.currentTitle || '').trim() || 'Engineering / Hiring Leader';
        const isNamed = !isPlaceholderContactName(cleanName);

        const resolvedEmail =
          (dm.inferredEmail || '').trim() ||
          (isNamed && rawDomain ? inferEmailFromPattern(cleanName, emailPattern, rawDomain) : '');

        const directPhone = normalizePhoneString(dm.contactNumber);
        const resolvedPhone = directPhone || companyPhone || '';
        const resolvedLinkedIn = extractLinkedInProfileUrl([
          dm.sourceUrl,
          dm.rawSnippet,
          ...sourceLinks.filter((u) => {
            if (!/linkedin\.com\/in\//i.test(u)) return false;
            if (!isNamed) return false;
            const slug = extractLinkedInSlug(u);
            const firstToken = cleanName.toLowerCase().split(/\s+/)[0] || '';
            const lastToken = cleanName.toLowerCase().split(/\s+/).slice(-1)[0] || '';
            return Boolean(
              (firstToken && slug.includes(firstToken)) ||
                (lastToken && slug.includes(lastToken))
            );
          }),
        ]);

        const enrichedFields: string[] = [];
        const missingFields: string[] = [];

        if (isNamed) enrichedFields.push('name');
        else missingFields.push('named_contact');

        if (cleanTitle) enrichedFields.push('job_title');
        else missingFields.push('job_title');

        if (resolvedEmail) enrichedFields.push('email');
        else missingFields.push('email');

        if (resolvedPhone) enrichedFields.push('phone');
        else missingFields.push('phone');

        if (resolvedLinkedIn) enrichedFields.push('linkedin_url');
        else missingFields.push('linkedin_url');

        candidateContacts.push({
          id: dm.id || `${clientId}-contact-${candidateContacts.length + 1}`,
          companyId: clientId,
          companyName: canonicalCompanyName,
          name: cleanName,
          jobTitle: cleanTitle,
          roleType: dm.roleType || 'Hiring Manager',
          seniority: inferContactSeniority(cleanTitle, dm.roleType),
          department: dm.department || 'Engineering',
          targetRoles:
            dm.targetRoles ||
            company.exactJobTitlesFound.slice(0, 3).join(', ') ||
            (effectiveParams.primaryTitles || []).slice(0, 3).join(', '),
          phone: resolvedPhone,
          email: resolvedEmail,
          linkedinUrl: resolvedLinkedIn,
          location: dm.location || company.region,
          outreachStatus: company.isClientDnp
            ? 'Do Not Contact'
            : dm.outreachStatus || 'Not Contacted',
          notes: dm.notes || '',
          isFallbackContact: false,
          sourceMetadata: {
            confidenceScore: dm.confidenceScore || (isNamed ? 75 : 48),
            sourceUrl: sanitizeExternalUrl(dm.sourceUrl),
            sourceTitle: dm.sourceTitle || null,
            sourceChannel: dm.sourceChannel || intel.provider || null,
            provenance: originProvenance,
          },
          audit: {
            enrichedFields,
            missingFields,
          },
        });
      }

      // 1b. Include statutory Companies House / CIPC officers from registrySummary if present
      for (const off of intel.registrySummary?.officers || []) {
        const cleanOfficerName = normalizePersonDisplayName(off.name);
        if (!cleanOfficerName || isPlaceholderContactName(cleanOfficerName)) continue;

        const cleanOfficerTitle = off.role
          ? `Statutory ${off.role.replace(/-/g, ' ')}`
          : 'Statutory Director / Officer';
        const resolvedEmail = rawDomain
          ? inferEmailFromPattern(cleanOfficerName, emailPattern, rawDomain)
          : '';
        const resolvedPhone = companyPhone || '';
        const enrichedFields = ['name', 'job_title'];
        const missingFields: string[] = ['linkedin_url'];
        if (resolvedEmail) enrichedFields.push('email');
        else missingFields.push('email');
        if (resolvedPhone) enrichedFields.push('phone');
        else missingFields.push('phone');

        candidateContacts.push({
          id: `${clientId}-officer-${candidateContacts.length + 1}`,
          companyId: clientId,
          companyName: canonicalCompanyName,
          name: cleanOfficerName,
          jobTitle: cleanOfficerTitle,
          roleType: 'Economic Buyer',
          seniority: inferContactSeniority(cleanOfficerTitle, 'Economic Buyer'),
          department: 'Executive Board',
          targetRoles:
            company.exactJobTitlesFound.slice(0, 3).join(', ') ||
            (effectiveParams.primaryTitles || []).slice(0, 3).join(', '),
          phone: resolvedPhone,
          email: resolvedEmail,
          linkedinUrl: null,
          location: company.region,
          outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
          notes: off.appointedOn ? `Appointed ${off.appointedOn}` : '',
          isFallbackContact: false,
          sourceMetadata: {
            confidenceScore: 90,
            sourceUrl: resolvedRegistryUrl,
            sourceTitle: 'Companies House / Corporate Registry Officer',
            sourceChannel: 'company_registry',
            provenance: originProvenance,
          },
          audit: {
            enrichedFields,
            missingFields,
          },
        });
      }
    }

    // 2. Merge baseline mapper decision-makers not yet represented by real extracted records
    for (const dm of company.decisionMakers || []) {
      const normalizedSeedName = normalizePersonDisplayName(dm.personName);
      const hasNamed = Boolean(normalizedSeedName) && !isPlaceholderContactName(normalizedSeedName);
      const cleanName = hasNamed ? normalizedSeedName : `Target ${dm.roleTitle}`;
      const cleanTitle = (dm.roleTitle || '').trim() || 'Hiring Manager';
      const resolvedEmail = hasNamed && rawDomain
        ? inferEmailFromPattern(cleanName, emailPattern, rawDomain)
        : '';
      const resolvedPhone = companyPhone || '';
      const enrichedFields: string[] = [];
      const missingFields: string[] = [];

      if (hasNamed) enrichedFields.push('name');
      else missingFields.push('named_contact');
      if (cleanTitle) enrichedFields.push('job_title');
      if (resolvedEmail) enrichedFields.push('email');
      else missingFields.push('email');
      if (resolvedPhone) enrichedFields.push('phone');
      else missingFields.push('phone');
      missingFields.push('linkedin_url');

      candidateContacts.push({
        id: `${clientId}-seat-${candidateContacts.length + 1}`,
        companyId: clientId,
        companyName: canonicalCompanyName,
        name: cleanName,
        jobTitle: cleanTitle,
        roleType: dm.decisionMakerType || 'Hiring Manager',
        seniority: inferContactSeniority(cleanTitle, dm.decisionMakerType),
        department: dm.department || 'Engineering',
        targetRoles:
          company.exactJobTitlesFound.slice(0, 3).join(', ') ||
          (effectiveParams.primaryTitles || []).slice(0, 3).join(', '),
        phone: resolvedPhone,
        email: resolvedEmail,
        linkedinUrl: null,
        location: company.region,
        outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
        notes: '',
        isFallbackContact: false,
        sourceMetadata: {
          confidenceScore: hasNamed ? 70 : 48,
          sourceUrl: null,
          sourceTitle: 'Market Map Role Seat',
          sourceChannel: 'mapper_baseline',
          provenance: 'mapper_baseline',
        },
        audit: {
          enrichedFields,
          missingFields,
        },
      });
    }

    // 3. Deduplicate contacts within the company and suppress placeholders superseded by real named seats
    const hasAnyNamedContact = candidateContacts.some(
      (c) => !isPlaceholderContactName(c.name)
    );
    const dedupedContacts: RestructuredContact[] = [];
    const seenContactIndexByKey = new Map<string, number>();
    const usedContactIds = new Set<string>();

    for (const c of candidateContacts) {
      const isNamed = !isPlaceholderContactName(c.name);
      if (hasAnyNamedContact && !isNamed) {
        // Only suppress a generic placeholder seat when a real named contact holds that same role/title
        const titleRoot = c.jobTitle.toLowerCase().replace(/^target\s+/, '').trim();
        const coveredByNamed = candidateContacts.some(
          (other) =>
            !isPlaceholderContactName(other.name) &&
            (other.jobTitle.toLowerCase().includes(titleRoot) ||
              titleRoot.includes(other.jobTitle.toLowerCase()))
        );
        if (coveredByNamed) continue;
      }

      const liSlug = extractLinkedInSlug(c.linkedinUrl);
      const emailKey = c.email ? c.email.toLowerCase() : '';
      const nameKey = isNamed ? `nm:${c.name.toLowerCase().replace(/\s+/g, ' ').trim()}` : '';
      const nameTitleKey = `nt:${c.name.toLowerCase()}::${c.jobTitle.toLowerCase()}`;
      const uniqueKeys = [
        liSlug ? `li:${liSlug}` : '',
        emailKey ? `em:${emailKey}` : '',
        nameKey,
        nameTitleKey,
      ].filter(Boolean);

      const existingIdx = uniqueKeys
        .map((k) => seenContactIndexByKey.get(k))
        .find((idx): idx is number => {
          if (idx === undefined) return false;
          const existing = dedupedContacts[idx];
          if (!existing) return false;
          const existingNormName = existing.name.toLowerCase().replace(/\s+/g, ' ').trim();
          const currentNormName = c.name.toLowerCase().replace(/\s+/g, ' ').trim();
          const existingLiSlug = extractLinkedInSlug(existing.linkedinUrl);
          const sameLinkedIn = Boolean(liSlug && existingLiSlug && existingLiSlug === liSlug);
          if (
            isNamed &&
            !isPlaceholderContactName(existing.name) &&
            existingNormName !== currentNormName &&
            !sameLinkedIn
          ) {
            return false;
          }
          return true;
        });

      if (existingIdx !== undefined) {
        // Merge any richer contact fields onto the existing deduplicated contact record
        const existing = dedupedContacts[existingIdx];
        const mergedEmail = existing.email || c.email;
        const mergedPhone =
          existing.phone && companyPhone && existing.phone === companyPhone && c.phone && c.phone !== companyPhone
            ? c.phone
            : existing.phone || c.phone;
        const mergedLinkedIn = existing.linkedinUrl || c.linkedinUrl;
        const mergedTargetRoles =
          existing.targetRoles && c.targetRoles && c.targetRoles !== existing.targetRoles
            ? Array.from(
                new Set(
                  `${existing.targetRoles}, ${c.targetRoles}`
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                )
              ).join(', ')
            : existing.targetRoles || c.targetRoles;
        const mergedEnriched = Array.from(
          new Set([
            ...existing.audit.enrichedFields,
            ...(mergedEmail ? ['email'] : []),
            ...(mergedPhone ? ['phone'] : []),
            ...(mergedLinkedIn ? ['linkedin_url'] : []),
          ])
        );
        const mergedMissing = existing.audit.missingFields.filter((f) => {
          if (f === 'email' && mergedEmail) return false;
          if (f === 'phone' && mergedPhone) return false;
          if (f === 'linkedin_url' && mergedLinkedIn) return false;
          return true;
        });

        dedupedContacts[existingIdx] = {
          ...existing,
          email: mergedEmail,
          phone: mergedPhone,
          linkedinUrl: mergedLinkedIn,
          targetRoles: mergedTargetRoles,
          notes: existing.notes || c.notes,
          sourceMetadata: {
            ...existing.sourceMetadata,
            confidenceScore: Math.max(
              existing.sourceMetadata.confidenceScore,
              c.sourceMetadata.confidenceScore
            ),
            sourceUrl: existing.sourceMetadata.sourceUrl || c.sourceMetadata.sourceUrl,
          },
          audit: {
            enrichedFields: mergedEnriched,
            missingFields: mergedMissing,
          },
        };
        uniqueKeys.forEach((k) => seenContactIndexByKey.set(k, existingIdx));
        continue;
      }

      let safeId = c.id || `${clientId}-contact-${dedupedContacts.length + 1}`;
      if (usedContactIds.has(safeId) || usedGlobalContactIds.has(safeId)) {
        safeId = `${clientId}-contact-${dedupedContacts.length + 1}`;
        let suffix = 2;
        while (usedContactIds.has(safeId) || usedGlobalContactIds.has(safeId)) {
          safeId = `${clientId}-contact-${dedupedContacts.length + 1}-${suffix}`;
          suffix += 1;
        }
      }
      usedContactIds.add(safeId);
      usedGlobalContactIds.add(safeId);
      const nextIdx = dedupedContacts.length;
      dedupedContacts.push({ ...c, id: safeId });
      uniqueKeys.forEach((k) => seenContactIndexByKey.set(k, nextIdx));
    }

    // 4. Guarantee at least one fallback contact so relational Job Spec -> Contact link is NEVER broken
    if (dedupedContacts.length === 0) {
      const missing: string[] = ['named_contact', 'email', 'linkedin_url'];
      if (!companyPhone) missing.push('phone');
      const fallbackContactId = usedGlobalContactIds.has(`${clientId}-contact-fallback`)
        ? `${clientId}-contact-fallback-${dedupedContacts.length + 1}`
        : `${clientId}-contact-fallback`;
      usedGlobalContactIds.add(fallbackContactId);
      dedupedContacts.push({
        id: fallbackContactId,
        companyId: clientId,
        companyName: canonicalCompanyName,
        name: `Hiring Team (${canonicalCompanyName})`,
        jobTitle: 'Engineering / Talent Acquisition Lead',
        roleType: 'General Hiring Contact',
        seniority: 'Director / Head',
        department: 'Engineering & Talent',
        targetRoles:
          company.exactJobTitlesFound.slice(0, 3).join(', ') ||
          (effectiveParams.primaryTitles || []).slice(0, 3).join(', '),
        phone: companyPhone || '',
        email: '',
        linkedinUrl: null,
        location: company.region,
        outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
        notes: 'Fallback company hiring contact generated to preserve relational Job Spec linkage.',
        isFallbackContact: true,
        sourceMetadata: {
          confidenceScore: 30,
          sourceUrl: null,
          sourceTitle: 'Fallback Company Contact',
          sourceChannel: 'fallback_contact',
          provenance: 'fallback_contact',
        },
        audit: {
          enrichedFields: companyPhone ? ['phone', 'job_title'] : ['job_title'],
          missingFields: missing,
        },
      });
    }

    // 5. Build Job Specs (only when live vacancies or active hiring titles exist; existing hirers keep job_specs: [])
    const combinedLiveListings = [
      ...aliasIntels.flatMap((i) => i.liveJobListings || []),
      ...(company.liveJobListings || []),
    ];

    const hasLiveVacancies = combinedLiveListings.length > 0;
    const isActiveHirer =
      hasLiveVacancies ||
      company.hiringStatus === 'ACTIVE' ||
      (company.openRoleCount > 0 && company.exactJobTitlesFound.length > 0);

    const companyJobSpecs: RestructuredJobSpec[] = [];
    const seenJobTitleNorms = new Set<string>();
    const seenJobKeys = new Set<string>();

    const nextUniqueJobId = (baseId: string): string => {
      let candidateId = baseId;
      if (usedGlobalJobIds.has(candidateId)) {
        let suffix = 2;
        while (usedGlobalJobIds.has(`${baseId}-${suffix}`)) {
          suffix += 1;
        }
        candidateId = `${baseId}-${suffix}`;
      }
      usedGlobalJobIds.add(candidateId);
      return candidateId;
    };

    if (isActiveHirer) {
      combinedLiveListings.forEach((listing, idx) => {
        const cleanTitle = (listing.title || '').replace(/\s+/g, ' ').trim();
        if (!cleanTitle) return;
        const listingLoc = (listing.location || company.region || MARKET_META[country].defaultRegion)
          .replace(/\s+/g, ' ')
          .trim();
        const titleNorm = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const jobDedupKey = `${titleNorm}::${listingLoc.toLowerCase()}`;
        if (seenJobKeys.has(jobDedupKey) || seenJobTitleNorms.has(titleNorm)) return;
        seenJobKeys.add(jobDedupKey);
        seenJobTitleNorms.add(titleNorm);

        const { contact, matchReason } = chooseBestContactForJobSpec({
          jobTitle: cleanTitle,
          jobTechStack: company.coreTechStack || [],
          contacts: dedupedContacts,
        });

        const listingSalary = listing.salaryLabel || salaryRange;
        const rawJobDesc =
          listing.descriptionPlain || listing.description || listing.descriptionSummary || null;
        const formattedDesc = normalizeJobDescription(rawJobDesc, {
          title: cleanTitle,
          companyName: canonicalCompanyName,
          location: listingLoc,
          salaryRange: listingSalary,
          techStack: company.coreTechStack || [],
          seniority: effectiveParams.seniority || 'Senior',
          headhuntingAngle: company.headhuntingAngle,
        });
        const resolvedJobUrl =
          sanitizeExternalUrl(listing.applyUrl || listing.url) || sourceLinks[0] || null;
        const roleMeta = inferJobDepartmentAndWorkType({
          title: cleanTitle,
          location: listingLoc,
          compType: company.compType,
          techStack: company.coreTechStack || [],
          department: listing.department,
          employmentType: listing.employmentType,
          workType: listing.workType,
        });

        companyJobSpecs.push({
          id: nextUniqueJobId(`${clientId}-live-job-${idx + 1}`),
          companyId: clientId,
          contactId: contact.id,
          contactName: contact.name,
          contactTitle: contact.jobTitle,
          contactMatchReason: matchReason,
          companyName: canonicalCompanyName,
          companyDomain: rawDomain,
          title: cleanTitle,
          department: roleMeta.department,
          location: listingLoc,
          employmentType: roleMeta.employmentType,
          workType: roleMeta.workType,
          seniority: effectiveParams.seniority || 'Senior',
          salaryRange: listingSalary,
          salaryMin: company.salaryMinGbp,
          salaryMax: company.salaryMaxGbp,
          currency,
          compType: company.compType,
          daysOpen: company.daysOpen,
          techStack: company.coreTechStack || [],
          postedAt: listing.postedAt || null,
          sourceUrl: resolvedJobUrl,
          applyUrl: resolvedJobUrl,
          descriptionPlain: formattedDesc.descriptionPlain,
          descriptionSummary: formattedDesc.descriptionSummary,
          sections: listing.sections || formattedDesc.sections,
          hiringStatus: company.hiringStatus,
          status: 'LEAD',
        });
      });

      const activeMappedTitles =
        company.exactJobTitlesFound && company.exactJobTitlesFound.length > 0
          ? company.exactJobTitlesFound
          : company.openRoleCount > 0
          ? (effectiveParams.primaryTitles || []).slice(0, 1)
          : [];

      activeMappedTitles.forEach((rawTitle, idx) => {
        const cleanTitle = (rawTitle || '').replace(/\s+/g, ' ').trim();
        if (!cleanTitle) return;
        const titleNorm = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const jobLoc = (company.region || MARKET_META[country].defaultRegion).replace(/\s+/g, ' ').trim();
        const jobDedupKey = `${titleNorm}::${jobLoc.toLowerCase()}`;
        if (seenJobKeys.has(jobDedupKey) || seenJobTitleNorms.has(titleNorm)) return;
        seenJobKeys.add(jobDedupKey);
        seenJobTitleNorms.add(titleNorm);

        const { contact, matchReason } = chooseBestContactForJobSpec({
          jobTitle: cleanTitle,
          jobTechStack: company.coreTechStack || [],
          contacts: dedupedContacts,
        });

        const formattedDesc = normalizeJobDescription(null, {
          title: cleanTitle,
          companyName: canonicalCompanyName,
          location: jobLoc,
          salaryRange,
          techStack: company.coreTechStack || [],
          seniority: effectiveParams.seniority || 'Senior',
          headhuntingAngle: company.headhuntingAngle,
        });
        const resolvedJobUrl =
          sanitizeExternalUrl(company.sampleJobUrls?.[idx]) ||
          sanitizeExternalUrl(company.sampleJobUrls?.[0]) ||
          sourceLinks[0] ||
          null;
        const roleMeta = inferJobDepartmentAndWorkType({
          title: cleanTitle,
          location: jobLoc,
          compType: company.compType,
          techStack: company.coreTechStack || [],
        });

        companyJobSpecs.push({
          id: nextUniqueJobId(`${clientId}-job-${idx + 1}`),
          companyId: clientId,
          contactId: contact.id,
          contactName: contact.name,
          contactTitle: contact.jobTitle,
          contactMatchReason: matchReason,
          companyName: canonicalCompanyName,
          companyDomain: rawDomain,
          title: cleanTitle,
          department: roleMeta.department,
          location: jobLoc,
          employmentType: roleMeta.employmentType,
          workType: roleMeta.workType,
          seniority: effectiveParams.seniority || 'Senior',
          salaryRange,
          salaryMin: company.salaryMinGbp,
          salaryMax: company.salaryMaxGbp,
          currency,
          compType: company.compType,
          daysOpen: company.daysOpen,
          techStack: company.coreTechStack || [],
          postedAt: null,
          sourceUrl: resolvedJobUrl,
          applyUrl: resolvedJobUrl,
          descriptionPlain: formattedDesc.descriptionPlain,
          descriptionSummary: formattedDesc.descriptionSummary,
          sections: formattedDesc.sections,
          hiringStatus: company.hiringStatus,
          status: 'LEAD',
        });
      });
    }

    const hasActiveVacancy = companyJobSpecs.length > 0;

    // 6. Company-level enrichment field audit
    const companyEnrichedFields: string[] = [];
    const companyMissingFields: string[] = [];
    if (rawDomain) companyEnrichedFields.push('domain');
    else companyMissingFields.push('domain');
    if (resolvedCompanyNumber) companyEnrichedFields.push('company_number');
    else companyMissingFields.push('company_number');
    if (companyPhone) companyEnrichedFields.push('company_phone');
    else companyMissingFields.push('company_phone');
    if (resolvedOfficeAddress) companyEnrichedFields.push('registered_office');
    if (dedupedContacts.some((c) => !isPlaceholderContactName(c.name))) {
      companyEnrichedFields.push('named_contacts');
    } else {
      companyMissingFields.push('named_contacts');
    }
    if (dedupedContacts.some((c) => Boolean(c.linkedinUrl))) {
      companyEnrichedFields.push('contact_linkedin');
    } else {
      companyMissingFields.push('contact_linkedin');
    }

    const companyNotes = [
      company.headhuntingAngle,
      aliasIntels.find((i) => i.companyOutreachNotes?.trim())?.companyOutreachNotes?.trim(),
    ]
      .filter(Boolean)
      .join('\n\n');

    const record: RestructuredCompanyRecord = {
      id: clientId,
      normalizedKey: clientId,
      companyName: canonicalCompanyName,
      domain: rawDomain,
      industry: company.sicSector || 'Technology',
      website: normalizeCompanyWebsite(rawDomain),
      location: company.region || MARKET_META[country].defaultRegion,
      notes: companyNotes,
      companyNumber: resolvedCompanyNumber,
      companyStatus: resolvedCompanyStatus,
      companyPhone,
      registeredOfficeAddress: resolvedOfficeAddress,
      region: company.region,
      companyTier: company.companyTier,
      hiringStatus: hasActiveVacancy ? company.hiringStatus : 'ESTABLISHED',
      has_active_vacancy: hasActiveVacancy,
      openRoleCount: hasActiveVacancy
        ? Math.max(company.openRoleCount || 0, companyJobSpecs.length)
        : 0,
      salaryRange,
      currency,
      compType: company.compType,
      coreTechStack: company.coreTechStack || [],
      estimatedEngTeamSize: company.estimatedEngTeamSize,
      sicSector: company.sicSector,
      bdUrgencyScore: company.bdUrgencyScore,
      headhuntingAngle: company.headhuntingAngle,
      recentHiringNews:
        aliasIntels.find((i) => i.recentHiringNews)?.recentHiringNews ||
        company.recentHiringNews ||
        null,
      registryUrl: resolvedRegistryUrl,
      isClientDoNotPoach: Boolean(company.isClientDnp),
      sourceLinks,
      enrichmentProvider: primaryIntel?.provider || 'mapper_baseline',
      lastEnrichedAtUtc:
        primaryIntel?.lastEnrichedAtUtc || company.lastEnrichedAtUtc || null,
      audit: {
        enrichedFields: companyEnrichedFields,
        missingFields: companyMissingFields,
      },
      contacts: dedupedContacts,
      job_specs: companyJobSpecs,
    };

    restructuredCompanies.push(record);
    allContacts.push(...dedupedContacts);
    allJobSpecs.push(...companyJobSpecs);
  }

  const parentIds = new Set(restructuredCompanies.map((c) => c.id));
  const parentNames = new Set(
    restructuredCompanies.map((c) => normalizeCompanyDisplayName(c.companyName).toLowerCase())
  );

  const missingParentContactCount = allContacts.filter(
    (ct) =>
      !ct.companyId ||
      !ct.companyName?.trim() ||
      !parentIds.has(ct.companyId) ||
      !parentNames.has(normalizeCompanyDisplayName(ct.companyName).toLowerCase())
  ).length;
  const linkedContactCount = allContacts.length - missingParentContactCount;

  const missingParentJobCount = allJobSpecs.filter(
    (jb) =>
      !jb.companyId ||
      !jb.companyName?.trim() ||
      !parentIds.has(jb.companyId) ||
      !parentNames.has(normalizeCompanyDisplayName(jb.companyName).toLowerCase())
  ).length;
  const linkedJobSpecCount = allJobSpecs.length - missingParentJobCount;

  const namedContactCount = allContacts.filter(
    (c) => !isPlaceholderContactName(c.name) && !c.isFallbackContact
  ).length;
  const fallbackContactCount = allContacts.filter((c) => c.isFallbackContact).length;
  const contactsWithEmail = allContacts.filter((c) => Boolean(c.email)).length;
  const contactsWithPhone = allContacts.filter((c) => Boolean(c.phone)).length;
  const contactsWithLinkedIn = allContacts.filter((c) => Boolean(c.linkedinUrl)).length;
  const activeVacancyCompanyCount = restructuredCompanies.filter(
    (c) => c.has_active_vacancy
  ).length;
  const existingHirerCount = restructuredCompanies.length - activeVacancyCompanyCount;

  if (missingParentContactCount > 0) {
    warnings.push(
      `${missingParentContactCount} contact(s) are missing a valid parent company link (company_id / company_name).`
    );
  }
  if (missingParentJobCount > 0) {
    warnings.push(
      `${missingParentJobCount} job(s) are missing a valid parent company link (company_id / company_name).`
    );
  }
  if (fallbackContactCount > 0) {
    warnings.push(
      `${fallbackContactCount} ${
        fallbackContactCount === 1 ? 'company used' : 'companies used'
      } a fallback Hiring Team contact to keep relational links intact.`
    );
  }
  const missingEmailCount = allContacts.length - contactsWithEmail;
  if (missingEmailCount > 0) {
    warnings.push(
      `${missingEmailCount} of ${allContacts.length} contacts are missing a verified/inferred email address.`
    );
  }
  const missingPhoneCount = allContacts.length - contactsWithPhone;
  if (missingPhoneCount > 0) {
    warnings.push(
      `${missingPhoneCount} of ${allContacts.length} contacts have no phone/switchboard number yet.`
    );
  }

  return {
    generatedAt,
    deduplicatedFromCount: companies.length,
    companies: restructuredCompanies,
    contacts: allContacts,
    jobSpecs: allJobSpecs,
    warnings,
    summary: {
      companyCount: restructuredCompanies.length,
      activeVacancyCompanyCount,
      existingHirerCount,
      contactCount: allContacts.length,
      linkedContactCount,
      missingParentContactCount,
      namedContactCount,
      fallbackContactCount,
      jobSpecCount: allJobSpecs.length,
      linkedJobSpecCount,
      missingParentJobCount,
      enrichedCompaniesCount: restructuredCompanies.filter(
        (c) => c.enrichmentProvider === 'multi_channel_live' || Boolean(c.lastEnrichedAtUtc)
      ).length,
      enrichedContactsCount: namedContactCount,
      contactsWithEmail,
      contactsWithPhone,
      contactsWithLinkedIn,
    },
  };
}

export function companyNeedsRemoteEnrichment(
  company: MarketMapCompany,
  cachedIntel: CompanyDecisionMakerIntel | null,
  country: MarketCountry
): boolean {
  if (!cachedIntel) return true;
  if (cachedIntel.provider === 'gemini_synthesis') return true;

  const hasRealNamedContact = (cachedIntel.decisionMakers || []).some(
    (d) =>
      !isPlaceholderContactName(d.fullName) &&
      (Boolean(d.inferredEmail) || Boolean(d.contactNumber) || Boolean(d.sourceUrl))
  );

  // If we still don't have a real named contact with actionable contact details,
  // allow re-enrichment unless this company was already enriched within the last 5 minutes.
  if (!hasRealNamedContact) {
    const attemptIso = cachedIntel.lastEnrichedAtUtc || cachedIntel.executedAtUtc;
    const attemptMs = attemptIso ? Date.parse(attemptIso) : 0;
    const withinCooldown = Number.isFinite(attemptMs) && attemptMs > 0 && Date.now() - attemptMs < 5 * 60 * 1000;
    if (cachedIntel.provider === 'multi_channel_live' && withinCooldown) {
      return false;
    }
    return true;
  }

  if (country === 'UK' && !company.companyNumber && !cachedIntel.registrySummary?.companyNumber) {
    return true;
  }
  return false;
}

function readClientSerperKey(): string {
  try {
    const stored =
      typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_SERPER_KEY) : '';
    const viteEnv =
      typeof import.meta !== 'undefined'
        ? (import.meta as { env?: Record<string, string | undefined> }).env
        : undefined;
    return (stored || viteEnv?.VITE_SERPER_API_KEY || '').trim();
  } catch {
    return '';
  }
}

function mergeRecruiterEditsIntoIntel(
  incoming: CompanyDecisionMakerIntel,
  prior: CompanyDecisionMakerIntel | null
): CompanyDecisionMakerIntel {
  if (!prior) return incoming;
  const priorByName = new Map(
    (prior.decisionMakers || []).map((d) => [
      normalizePersonDisplayName(d.fullName).toLowerCase(),
      d,
    ])
  );
  const mergedIncoming = (incoming.decisionMakers || []).map((rec) => {
    const cleanFullName = normalizePersonDisplayName(rec.fullName) || rec.fullName;
    const match = priorByName.get(cleanFullName.toLowerCase());
    if (!match) {
      return {
        ...rec,
        fullName: cleanFullName,
      };
    }
    return {
      ...rec,
      fullName: cleanFullName,
      outreachStatus: match.outreachStatus || rec.outreachStatus,
      notes: match.notes || rec.notes,
      isClientDnp: Boolean(match.isClientDnp || rec.isClientDnp),
      inferredEmail: rec.inferredEmail || match.inferredEmail,
      contactNumber: rec.contactNumber || match.contactNumber || '',
      targetRoles: rec.targetRoles || match.targetRoles,
      sourceUrl: rec.sourceUrl || match.sourceUrl,
    };
  });
  const hasNamedIncoming = mergedIncoming.some(
    (d) => !isPlaceholderContactName(d.fullName)
  );
  const cleanedIncoming = hasNamedIncoming
    ? mergedIncoming.filter((d) => !isPlaceholderContactName(d.fullName))
    : mergedIncoming;
  const incomingNames = new Set(
    cleanedIncoming.map((d) => d.fullName.toLowerCase().trim())
  );
  const preservedExtras = (prior.decisionMakers || []).filter(
    (d) =>
      !isPlaceholderContactName(d.fullName) &&
      !incomingNames.has(normalizePersonDisplayName(d.fullName).toLowerCase().trim())
  );
  return {
    ...incoming,
    companyOutreachNotes: prior.companyOutreachNotes || incoming.companyOutreachNotes || '',
    preferredChannel: prior.preferredChannel || incoming.preferredChannel || 'Email',
    companyContactNumber:
      incoming.companyContactNumber || prior.companyContactNumber || null,
    decisionMakers: [...cleanedIncoming, ...preservedExtras],
  };
}

export async function enrichCompanyViaAvailableConnectors(args: {
  company: MarketMapCompany;
  country: MarketCountry;
  targetTitles: string[];
  skills: string[];
  roleSkillMatrix?: MarketMapSearchParams['roleSkillMatrix'];
  cachedIntel: CompanyDecisionMakerIntel | null;
  fastMode?: boolean;
}): Promise<{
  companyPatch: Partial<MarketMapCompany> | null;
  intel: CompanyDecisionMakerIntel | null;
  ok: boolean;
}> {
  const {
    company,
    country,
    targetTitles,
    skills,
    roleSkillMatrix,
    cachedIntel,
    fastMode = false,
  } = args;
  const clientSerperKey = readClientSerperKey();

  // Primary: Coordinated 4-Channel Live Enrichment (Serper X-Ray, Companies House/CIPC, Adzuna, Gemini Grounding)
  try {
    const res = await fetch('/api/market-map/enrich-live', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(clientSerperKey ? { 'X-Serper-Api-Key': clientSerperKey } : {}),
      },
      body: JSON.stringify({
        country,
        company,
        targetTitles,
        skills,
        roleSkillMatrix,
        fastMode,
      }),
      signal: AbortSignal.timeout(fastMode ? 28000 : 38000),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        companyPatch?: Partial<MarketMapCompany>;
        intel?: CompanyDecisionMakerIntel;
      };
      if (json.intel) {
        return {
          ok: true,
          companyPatch: json.companyPatch || null,
          intel: mergeRecruiterEditsIntoIntel(json.intel, cachedIntel),
        };
      }
    }
  } catch {
    // Fall through to targeted X-Ray + Companies House connectors
  }

  // Fallback: Decision-Maker X-Ray (single/small exports only) + UK Companies House lookup in parallel
  try {
    const xrayPromise = fastMode
      ? Promise.resolve(null)
      : fetch('/api/market-map/decision-maker-xray', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(clientSerperKey ? { 'X-Serper-Api-Key': clientSerperKey } : {}),
          },
          body: JSON.stringify({
            country,
            company,
            targetTitles,
            skills,
            roleSkillMatrix,
          }),
          signal: AbortSignal.timeout(14000),
        }).then((r) => (r.ok ? (r.json() as Promise<CompanyDecisionMakerIntel>) : null));

    const chPromise =
      country === 'UK'
        ? fetch(
            `/api/market-map/companies-house-lookup?${new URLSearchParams({
              country,
              companyName: company.companyName,
              ...(company.companyNumber ? { companyNumber: company.companyNumber } : {}),
            }).toString()}`,
            { signal: AbortSignal.timeout(6500) }
          ).then((r) => (r.ok ? (r.json() as Promise<CompaniesHouseLookupResult>) : null))
        : Promise.resolve(null);

    const [xrayIntel, chData] = await Promise.all([xrayPromise, chPromise]);
    if (!xrayIntel && !chData) {
      return { ok: false, companyPatch: null, intel: null };
    }

    const patch: Partial<MarketMapCompany> = {};
    if (xrayIntel?.companyContactNumber) {
      patch.companyPhone = xrayIntel.companyContactNumber;
    }
    if (chData?.companyNumber) {
      patch.companyNumber = chData.companyNumber;
      patch.companyStatus = chData.companyStatus || company.companyStatus;
      patch.dateOfCreation = chData.dateOfCreation || company.dateOfCreation;
      if (chData.sicCodes?.length) patch.sicCodes = chData.sicCodes;
    }

    const mergedIntel = xrayIntel
      ? mergeRecruiterEditsIntoIntel(xrayIntel, cachedIntel)
      : cachedIntel;

    if (mergedIntel && chData) {
      mergedIntel.registrySummary = {
        companyNumber: chData.companyNumber,
        companyName: chData.companyName,
        companyStatus: chData.companyStatus,
        dateOfCreation: chData.dateOfCreation,
        sicCodes: chData.sicCodes || [],
        registeredOfficeAddress: chData.locality || null,
        registryUrl: company.registryUrl || null,
        provider: 'companies_house_api',
        officers: chData.officers || [],
      };
    }

    return {
      ok: Boolean(mergedIntel || Object.keys(patch).length > 0),
      companyPatch: Object.keys(patch).length > 0 ? patch : null,
      intel: mergedIntel,
    };
  } catch {
    return { ok: false, companyPatch: null, intel: null };
  }
}

export async function runPrePublishEnrichmentPass(args: {
  activeMap: SavedMarketMap | null;
  companies: MarketMapCompany[];
  decisionMakerIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  forceRefreshAll?: boolean;
  fastMode?: boolean;
  onSaveIntel?: (companyKey: string, intel: CompanyDecisionMakerIntel) => void;
  onUpdateCompany?: (companyKey: string, patch: Partial<MarketMapCompany>) => void;
  onBatchComplete?: (
    intelUpdates: Record<string, CompanyDecisionMakerIntel>,
    companyPatches: Record<string, Partial<MarketMapCompany>>
  ) => void;
  onProgress?: (progress: EnrichmentPassProgress) => void;
}): Promise<{
  bundle: RestructuredLeadBundle;
  updatedIntelByCompany: Record<string, CompanyDecisionMakerIntel>;
  updatedCompanies: MarketMapCompany[];
  enrichedCount: number;
  skippedCount: number;
  failedCount: number;
}> {
  const {
    activeMap,
    companies,
    decisionMakerIntelByCompany,
    searchParams,
    expandedTitles,
    forceRefreshAll = false,
    onSaveIntel,
    onUpdateCompany,
    onBatchComplete,
    onProgress,
  } = args;

  const effectiveParams: Partial<MarketMapSearchParams> = activeMap?.params || searchParams || {};
  const country: MarketCountry = effectiveParams.country || (companies[0]?.currency === 'ZAR' ? 'ZA' : 'UK');
  const targetTitles =
    expandedTitles.length > 0 ? expandedTitles : (effectiveParams.primaryTitles || []);

  const buckets = deduplicateCompaniesForAts(companies);
  const fastMode = args.fastMode ?? buckets.length > 2;
  const workingIntel: Record<string, CompanyDecisionMakerIntel> = {
    ...decisionMakerIntelByCompany,
  };
  const workingCompanies = companies.map((c) => ({ ...c }));
  const collectedIntelUpdates: Record<string, CompanyDecisionMakerIntel> = {};
  const collectedCompanyPatches: Record<string, Partial<MarketMapCompany>> = {};

  const total = buckets.length;
  let completed = 0;
  let enrichedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  onProgress?.({
    active: true,
    total,
    completed: 0,
    enrichedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    currentCompanyName: buckets[0]?.primaryCompany.companyName || null,
  });

  // Bounded concurrency (5 parallel requests in fastMode, 3 in deep mode)
  const queue = [...buckets];
  const workerCount = Math.min(fastMode ? 5 : 3, Math.max(1, queue.length));

  const runWorker = async () => {
    while (queue.length > 0) {
      const bucket = queue.shift();
      if (!bucket) break;

      const comp = bucket.primaryCompany;
      const existingIntel =
        bucket.aliasKeys.map((k) => workingIntel[k]).find(Boolean) || null;

      onProgress?.({
        active: true,
        total,
        completed,
        enrichedCount,
        skippedCount,
        failedCount,
        currentCompanyName: comp.companyName,
      });

      const shouldEnrich =
        forceRefreshAll || companyNeedsRemoteEnrichment(comp, existingIntel, country);

      if (!shouldEnrich) {
        skippedCount += 1;
        completed += 1;
        continue;
      }

      const result = await enrichCompanyViaAvailableConnectors({
        company: comp,
        country,
        targetTitles,
        skills: effectiveParams.skills || [],
        roleSkillMatrix: effectiveParams.roleSkillMatrix,
        cachedIntel: existingIntel,
        fastMode,
      });

      if (result.ok) {
        enrichedCount += 1;
        if (result.companyPatch) {
          for (const aliasKey of bucket.aliasKeys) {
            collectedCompanyPatches[aliasKey] = result.companyPatch;
          }
          for (let i = 0; i < workingCompanies.length; i += 1) {
            if (bucket.aliasKeys.includes(workingCompanies[i].normalizedKey)) {
              workingCompanies[i] = {
                ...workingCompanies[i],
                ...result.companyPatch,
              };
            }
          }
        }
        if (result.intel) {
          for (const aliasKey of bucket.aliasKeys) {
            workingIntel[aliasKey] = result.intel;
            collectedIntelUpdates[aliasKey] = result.intel;
          }
        }
      } else {
        failedCount += 1;
      }

      completed += 1;
      onProgress?.({
        active: true,
        total,
        completed,
        enrichedCount,
        skippedCount,
        failedCount,
        currentCompanyName: comp.companyName,
      });
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  if (
    Object.keys(collectedIntelUpdates).length > 0 ||
    Object.keys(collectedCompanyPatches).length > 0
  ) {
    if (onBatchComplete) {
      onBatchComplete(collectedIntelUpdates, collectedCompanyPatches);
    } else {
      for (const [k, patch] of Object.entries(collectedCompanyPatches)) {
        onUpdateCompany?.(k, patch);
      }
      for (const [k, intel] of Object.entries(collectedIntelUpdates)) {
        onSaveIntel?.(k, intel);
      }
    }
  }

  onProgress?.({
    active: false,
    total,
    completed,
    enrichedCount,
    skippedCount,
    failedCount,
    currentCompanyName: null,
  });

  const bundle = restructureCompaniesForAts({
    activeMap,
    companies: workingCompanies,
    decisionMakerIntelByCompany: workingIntel,
    searchParams,
  });

  return {
    bundle,
    updatedIntelByCompany: workingIntel,
    updatedCompanies: workingCompanies,
    enrichedCount,
    skippedCount,
    failedCount,
  };
}
