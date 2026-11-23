import { Express } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface SweepCompanyPayload {
  id: string;
  companyName: string;
  normalizedKey: string;
  domain: string;
  emailPattern: string;
  companyTier: 'Enterprise' | 'Scale-up' | 'Startup' | 'Consultancy';
  hiringStatus: 'ACTIVE' | 'ESTABLISHED';
  region: string;
  openRoleCount: number;
  exactJobTitlesFound: string[];
  salaryMinGbp: number | null;
  salaryMaxGbp: number | null;
  currency?: 'GBP' | 'ZAR';
  compType: 'ANNUAL' | 'DAY_RATE';
  daysOpen: number | null;
  bdUrgencyScore: number;
  coreTechStack: string[];
  estimatedEngTeamSize: string;
  sicSector: string;
  companyNumber: string | null;
  headhuntingAngle: string;
  decisionMakers: Array<{
    roleTitle: string;
    department: string;
    decisionMakerType: 'Hiring Manager' | 'Talent Gatekeeper' | 'Statutory Director';
    personName?: string | null;
  }>;
  sources: string[];
  sampleJobUrls?: string[];
}

type MarketCountry = 'UK' | 'ZA';

function getGemini(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    ),
  ]);
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('high demand') ||
    msg.includes('timed out')
  );
}

async function callGeminiWithFallback(args: {
  ai: GoogleGenAI;
  contents: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  maxOutputTokens: number;
}): Promise<string | undefined> {
  const baseConfig = {
    systemInstruction: args.systemInstruction,
    responseMimeType: 'application/json',
    responseSchema: args.responseSchema,
    maxOutputTokens: args.maxOutputTokens,
  };

  try {
    const res = await withTimeout(
      args.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: args.contents,
        config: {
          ...baseConfig,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      18000,
      'gemini-4-hydrogen'
    );
    return res.text;
  } catch (err1) {
    if (!isRetryableGeminiError(err1)) throw err1;

    await new Promise((r) => setTimeout(r, 400));
    try {
      const resFallback = await withTimeout(
        args.ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: args.contents,
          config: baseConfig,
        }),
        18000,
        'gemini-3.1-flash-lite'
      );
      return resFallback.text;
    } catch (err2) {
      throw err2;
    }
  }
}

export function normalizeCompanyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(limited|ltd|plc|inc|llp|uk|group|holdings|technologies|technology|corp|corporation)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-');
}

function inferDomain(
  companyName: string,
  providedDomain?: string | null,
  country: MarketCountry = 'UK'
): string {
  if (providedDomain && providedDomain.includes('.') && !providedDomain.includes(' ')) {
    return providedDomain
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, '')
      .trim();
  }
  const slug = normalizeCompanyKey(companyName).replace(/-/g, '') || 'company';
  return country === 'ZA' ? `${slug}.co.za` : `${slug}.co.uk`;
}

function defaultDecisionMakers(): SweepCompanyPayload['decisionMakers'] {
  return [
    {
      roleTitle: 'VP of Engineering / CTO',
      department: 'Engineering Leadership',
      decisionMakerType: 'Hiring Manager',
    },
    {
      roleTitle: 'Head of Engineering / Engineering Manager',
      department: 'Software Delivery',
      decisionMakerType: 'Hiring Manager',
    },
    {
      roleTitle: 'Head of Talent Acquisition',
      department: 'People & Recruitment',
      decisionMakerType: 'Talent Gatekeeper',
    },
    {
      roleTitle: 'Statutory Director',
      department: 'Executive Board',
      decisionMakerType: 'Statutory Director',
    },
  ];
}

function sanitizeTier(tier: string | undefined): SweepCompanyPayload['companyTier'] {
  const t = (tier || '').toLowerCase();
  if (t.includes('enterprise') || t.includes('ftse') || t.includes('bank')) return 'Enterprise';
  if (t.includes('consult') || t.includes('agency') || t.includes('si')) return 'Consultancy';
  if (t.includes('start') || t.includes('seed')) return 'Startup';
  return 'Scale-up';
}

function sanitizeDecisionMakerType(
  raw: string | undefined
): 'Hiring Manager' | 'Talent Gatekeeper' | 'Statutory Director' {
  const s = (raw || '').toLowerCase();
  if (s.includes('statutory') || s.includes('director')) return 'Statutory Director';
  if (s.includes('talent') || s.includes('gatekeeper') || s.includes('recruit') || s.includes('hr')) {
    return 'Talent Gatekeeper';
  }
  return 'Hiring Manager';
}

function normalizeEmailPattern(pattern: string | undefined, domain: string): string {
  if (pattern && pattern.includes('@')) return pattern.trim().toLowerCase();
  return `{first}.{last}@${domain}`;
}

function safeParseJson<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

const COMPANY_LIST_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    companies: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          companyName: { type: Type.STRING },
          domain: { type: Type.STRING },
          emailPattern: { type: Type.STRING },
          companyTier: {
            type: Type.STRING,
            description: 'One of: Enterprise, Scale-up, Startup, Consultancy',
          },
          hiringStatus: {
            type: Type.STRING,
            description: 'One of: ACTIVE, ESTABLISHED',
          },
          region: { type: Type.STRING },
          openRoleCount: { type: Type.INTEGER },
          exactJobTitlesFound: { type: Type.ARRAY, items: { type: Type.STRING } },
          salaryMinGbp: { type: Type.INTEGER, nullable: true },
          salaryMaxGbp: { type: Type.INTEGER, nullable: true },
          compType: { type: Type.STRING, description: 'ANNUAL or DAY_RATE' },
          daysOpen: { type: Type.INTEGER, nullable: true },
          bdUrgencyScore: { type: Type.INTEGER },
          coreTechStack: { type: Type.ARRAY, items: { type: Type.STRING } },
          estimatedEngTeamSize: { type: Type.STRING },
          sicSector: { type: Type.STRING },
          headhuntingAngle: { type: Type.STRING },
          targetDecisionMakerTitles: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2-3 realistic titles e.g. VP Engineering, Head of Platform, Head of Talent Acquisition',
          },
        },
        required: [
          'companyName',
          'domain',
          'companyTier',
          'hiringStatus',
          'region',
          'coreTechStack',
          'estimatedEngTeamSize',
          'sicSector',
          'headhuntingAngle',
        ],
      },
    },
  },
  required: ['companies'],
};

async function runGeminiSweepPass(args: {
  ai: GoogleGenAI;
  country: MarketCountry;
  passLabel: string;
  segmentInstruction: string;
  defaultHiringStatus: 'ACTIVE' | 'ESTABLISHED';
  regions: string[];
  titles: string[];
  skills: string[];
  seniority: string;
  excludeCompanies: string[];
}): Promise<SweepCompanyPayload[]> {
  const isZa = args.country === 'ZA';
  const regionLabel =
    args.regions.length > 0 ? args.regions.join(', ') : isZa ? 'All South Africa' : 'All UK';
  const excludeSnippet =
    args.excludeCompanies.length > 0
      ? `STRICT EXCLUSION LIST — DO NOT INCLUDE ANY OF THESE COMPANIES OR THEIR SUBSIDIARIES: ${args.excludeCompanies
          .slice(0, 140)
          .join(', ')}.`
      : '';

  const prompt = isZa
    ? `
You are an elite South African Technology Recruitment Market Intelligence Researcher.
Target South African Region(s): ${regionLabel}
Target Role Titles: ${args.titles.join(', ')}
Required / Target Technical Stack: ${args.skills.length > 0 ? args.skills.join(', ') : 'Relevant modern engineering stack'}
Seniority Band: ${args.seniority}

SEGMENT FOCUS (${args.passLabel}):
${args.segmentInstruction}

${excludeSnippet}

REQUIREMENTS:
- Return 20 to 25 DISTINCT, REAL South African operating employers matching this segment and region (Johannesburg, Sandton, Cape Town, Pretoria/Centurion, Stellenbosch, Durban/Umhlanga, or Remote South Africa). Do NOT return placeholder names or truncate to 5.
- Every company must realistically operate engineering teams in ${regionLabel} (or remote South Africa).
- Provide realistic South African ZAR Total Cost to Company (CTC) annual salaries (e.g. 650000–1750000) or South African contractor daily rates (e.g. 3800–7500) matching the seniority and tier. Put those integer ZAR numbers in salaryMinGbp / salaryMaxGbp.
- Provide 3 realistic target Decision Maker role titles per company covering Hiring Manager (e.g. VP Engineering / Head of Engineering / Engineering Manager) and Talent Gatekeeper (Head of Talent Acquisition).
- Provide a concrete, actionable Headhunting / MPC Angle tailored to South African engineering talent dynamics.
`
    : `
You are an elite UK Technology Recruitment Market Intelligence Researcher.
Target UK Region(s): ${regionLabel}
Target Role Titles: ${args.titles.join(', ')}
Required / Target Technical Stack: ${args.skills.length > 0 ? args.skills.join(', ') : 'Relevant modern engineering stack'}
Seniority Band: ${args.seniority}

SEGMENT FOCUS (${args.passLabel}):
${args.segmentInstruction}

${excludeSnippet}

REQUIREMENTS:
- Return 20 to 25 DISTINCT, REAL UK-operating employers matching this segment and region. Do NOT return placeholder names or truncate to 5.
- Every company must realistically operate engineering teams in ${regionLabel} (or remote UK if Remote UK / All UK selected).
- Provide realistic UK GBP annual base salaries (e.g. 65000–135000) or UK contractor day rates (e.g. 550–850) matching the seniority and tier.
- Provide 3–4 realistic target Decision Maker roles per company covering Hiring Manager (e.g. VP Engineering / Head of Engineering / Engineering Manager), Talent Gatekeeper (Head of Talent Acquisition), and Statutory Director.
- Provide a concrete, actionable Headhunting / MPC Angle tailored to the company's engineering culture, domain, or growth stage.
`;

  const responseText = await callGeminiWithFallback({
    ai: args.ai,
    contents: prompt,
    systemInstruction: isZa
      ? 'Output exhaustive, accurate South African employer market mapping JSON strictly following the schema. Never invent fictional companies or truncate lists to 5 items.'
      : 'Output exhaustive, accurate UK employer market mapping JSON strictly following the schema. Never invent fictional companies or truncate lists to 5 items.',
    responseSchema: COMPANY_LIST_SCHEMA,
    maxOutputTokens: 8192,
  });

  const parsed = safeParseJson<{ companies?: Array<Record<string, unknown>> }>(
    responseText,
    { companies: [] }
  );

  const items = Array.isArray(parsed.companies) ? parsed.companies : [];
  return items
    .filter((c) => typeof c.companyName === 'string' && c.companyName.trim().length > 1)
    .map((raw) => {
      const companyName = String(raw.companyName).trim();
      const normalizedKey = normalizeCompanyKey(companyName);
      const domain = inferDomain(
        companyName,
        typeof raw.domain === 'string' ? raw.domain : null,
        args.country
      );
      const status: 'ACTIVE' | 'ESTABLISHED' =
        raw.hiringStatus === 'ACTIVE' || raw.hiringStatus === 'ESTABLISHED'
          ? raw.hiringStatus
          : args.defaultHiringStatus;

      const openRoleCount =
        status === 'ACTIVE'
          ? Math.max(1, Number(raw.openRoleCount) || 1)
          : Math.max(0, Number(raw.openRoleCount) || 0);

      const daysOpen =
        status === 'ACTIVE'
          ? Math.max(1, Number(raw.daysOpen) || 18)
          : typeof raw.daysOpen === 'number'
          ? raw.daysOpen
          : null;

      const salMin = typeof raw.salaryMinGbp === 'number' && raw.salaryMinGbp > 0 ? raw.salaryMinGbp : null;
      const salMax = typeof raw.salaryMaxGbp === 'number' && raw.salaryMaxGbp > 0 ? raw.salaryMaxGbp : null;
      const dayThreshold = isZa ? 18000 : 2500;
      const compType: 'ANNUAL' | 'DAY_RATE' =
        raw.compType === 'DAY_RATE' || (salMax !== null && salMax < dayThreshold)
          ? 'DAY_RATE'
          : 'ANNUAL';

      const dmTitlesRaw = Array.isArray(raw.targetDecisionMakerTitles)
        ? raw.targetDecisionMakerTitles.map(String).filter(Boolean)
        : [];
      const decisionMakers =
        dmTitlesRaw.length > 0
          ? [
              ...dmTitlesRaw.slice(0, 3).map((title) => {
                const dmType = sanitizeDecisionMakerType(title);
                return {
                  roleTitle: title,
                  department:
                    dmType === 'Talent Gatekeeper'
                      ? 'People & Talent Acquisition'
                      : dmType === 'Statutory Director'
                      ? 'Executive Board'
                      : 'Engineering Leadership',
                  decisionMakerType: dmType,
                };
              }),
              ...(dmTitlesRaw.some((t) => /director|cto|founder|chief/i.test(t))
                ? []
                : [
                    {
                      roleTitle: 'Statutory Director',
                      department: 'Executive Board',
                      decisionMakerType: 'Statutory Director' as const,
                    },
                  ]),
            ]
          : defaultDecisionMakers();

      const urgency =
        typeof raw.bdUrgencyScore === 'number'
          ? Math.min(99, Math.max(15, Math.round(raw.bdUrgencyScore)))
          : status === 'ACTIVE'
          ? Math.min(95, 58 + openRoleCount * 6 + Math.min(20, daysOpen || 10))
          : 44;

      return {
        id: normalizedKey || companyName.toLowerCase().replace(/\W+/g, '-'),
        companyName,
        normalizedKey,
        domain,
        emailPattern: normalizeEmailPattern(
          typeof raw.emailPattern === 'string' ? raw.emailPattern : undefined,
          domain
        ),
        companyTier: sanitizeTier(typeof raw.companyTier === 'string' ? raw.companyTier : undefined),
        hiringStatus: status,
        region: String(raw.region || regionLabel.split(',')[0] || (isZa ? 'South Africa' : 'UK')),
        openRoleCount,
        exactJobTitlesFound: Array.isArray(raw.exactJobTitlesFound)
          ? raw.exactJobTitlesFound.map(String).filter(Boolean).slice(0, 6)
          : status === 'ACTIVE'
          ? args.titles.slice(0, 2)
          : [],
        salaryMinGbp: salMin,
        salaryMaxGbp: salMax,
        currency: isZa ? 'ZAR' : 'GBP',
        compType,
        daysOpen,
        bdUrgencyScore: urgency,
        coreTechStack: Array.isArray(raw.coreTechStack)
          ? raw.coreTechStack.map(String).filter(Boolean).slice(0, 8)
          : args.skills.slice(0, 5),
        estimatedEngTeamSize: String(raw.estimatedEngTeamSize || '40–150 engineers'),
        sicSector: String(
          raw.sicSector ||
            (isZa
              ? 'Software & FinTech Engineering'
              : '62012 · Business & domestic software')
        ),
        companyNumber: null,
        headhuntingAngle: String(
          raw.headhuntingAngle ||
            `Target senior engineers at ${companyName} with domain-matched ${
              isZa ? 'South African' : 'UK'
            } product experience.`
        ),
        decisionMakers,
        sources: [`GEMINI_${args.passLabel.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`],
      };
    });
}

async function fetchAdzunaCompanies(args: {
  country: MarketCountry;
  regions: string[];
  titles: string[];
  skills: string[];
  excludeKeys: Set<string>;
  startPage: number;
  maxPages: number;
}): Promise<{ companies: SweepCompanyPayload[]; rawJobs: number; warning?: string }> {
  const adzunaId = process.env.ADZUNA_APP_ID?.trim();
  const adzunaKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!adzunaId || !adzunaKey) {
    return { companies: [], rawJobs: 0 };
  }

  const isZa = args.country === 'ZA';
  const adzunaCountryCode = isZa ? 'za' : 'gb';
  const primaryTitle = args.titles[0] || 'Software Engineer';
  const skillBoost = args.skills.slice(0, 2).join(' ');
  const whatQuery = `${primaryTitle} ${skillBoost}`.trim();

  const regionQueries = args.regions.filter(
    (r) =>
      r !== 'All UK' &&
      r !== 'Remote UK' &&
      r !== 'All South Africa' &&
      r !== 'Remote South Africa'
  );
  const whereParam =
    regionQueries.length === 1
      ? regionQueries[0].split('/')[0].trim()
      : isZa
      ? 'South Africa'
      : 'UK';

  const pages = Array.from({ length: args.maxPages }, (_, idx) => args.startPage + idx);

  const pageResults = await Promise.allSettled(
    pages.map(async (page) => {
      const url = `https://api.adzuna.com/v1/api/jobs/${adzunaCountryCode}/search/${page}?app_id=${encodeURIComponent(
        adzunaId
      )}&app_key=${encodeURIComponent(adzunaKey)}&results_per_page=50&what=${encodeURIComponent(
        whatQuery
      )}&where=${encodeURIComponent(whereParam)}`;

      const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!res.ok) {
        throw new Error(`Adzuna HTTP ${res.status}`);
      }
      return (await res.json()) as {
        results?: Array<{
          title?: string;
          created?: string;
          redirect_url?: string;
          salary_min?: number;
          salary_max?: number;
          company?: { display_name?: string };
          location?: { display_name?: string; area?: string[] };
          description?: string;
        }>;
      };
    })
  );

  const grouped = new Map<
    string,
    {
      companyName: string;
      titles: Set<string>;
      salaries: number[];
      oldestMs: number;
      locations: Set<string>;
      urls: Set<string>;
      count: number;
    }
  >();

  let rawJobs = 0;
  let warning: string | undefined;

  for (const r of pageResults) {
    if (r.status === 'rejected') {
      warning = r.reason instanceof Error ? r.reason.message : 'Adzuna page fetch failed';
      continue;
    }
    const jobs = r.value.results || [];
    rawJobs += jobs.length;
    for (const job of jobs) {
      const rawName = (job.company?.display_name || '').trim();
      if (!rawName) continue;
      if (
        /confidential|undisclosed|recruitment|staffing|hays|reed|michael page|robert half|network recruitment|communicate recruitment/i.test(
          rawName
        )
      ) {
        continue;
      }
      const key = normalizeCompanyKey(rawName);
      if (!key || args.excludeKeys.has(key)) continue;

      const entry = grouped.get(key) || {
        companyName: rawName,
        titles: new Set<string>(),
        salaries: [],
        oldestMs: Date.now(),
        locations: new Set<string>(),
        urls: new Set<string>(),
        count: 0,
      };

      entry.count += 1;
      if (job.title) entry.titles.add(job.title.trim());
      if (typeof job.salary_min === 'number' && job.salary_min > 0) entry.salaries.push(job.salary_min);
      if (typeof job.salary_max === 'number' && job.salary_max > 0) entry.salaries.push(job.salary_max);
      if (job.created) {
        const ms = new Date(job.created).getTime();
        if (!Number.isNaN(ms) && ms < entry.oldestMs) entry.oldestMs = ms;
      }
      if (job.location?.display_name) entry.locations.add(job.location.display_name);
      if (job.redirect_url && entry.urls.size < 3) entry.urls.add(job.redirect_url);

      grouped.set(key, entry);
    }
  }

  const companies: SweepCompanyPayload[] = [];
  const dayThreshold = isZa ? 18000 : 2500;
  for (const [key, g] of grouped.entries()) {
    const sortedSal = g.salaries.sort((a, b) => a - b);
    const salMin = sortedSal.length > 0 ? Math.round(sortedSal[0]) : null;
    const salMax = sortedSal.length > 0 ? Math.round(sortedSal[sortedSal.length - 1]) : null;
    const compType: 'ANNUAL' | 'DAY_RATE' =
      salMax !== null && salMax < dayThreshold ? 'DAY_RATE' : 'ANNUAL';
    const daysOpen = Math.max(1, Math.round((Date.now() - g.oldestMs) / (1000 * 60 * 60 * 24)));
    const domain = inferDomain(g.companyName, null, args.country);

    companies.push({
      id: key,
      companyName: g.companyName,
      normalizedKey: key,
      domain,
      emailPattern: `{first}.{last}@${domain}`,
      companyTier: g.count >= 4 ? 'Enterprise' : 'Scale-up',
      hiringStatus: 'ACTIVE',
      region: Array.from(g.locations)[0] || whereParam,
      openRoleCount: g.count,
      exactJobTitlesFound: Array.from(g.titles).slice(0, 6),
      salaryMinGbp: salMin,
      salaryMaxGbp: salMax,
      currency: isZa ? 'ZAR' : 'GBP',
      compType,
      daysOpen,
      bdUrgencyScore: Math.min(98, 55 + g.count * 7 + Math.min(25, daysOpen)),
      coreTechStack: args.skills.slice(0, 6),
      estimatedEngTeamSize: g.count >= 4 ? '250+ engineers' : '50–250 engineers',
      sicSector: isZa
        ? 'Live SA Tech Advertiser (Adzuna ZA)'
        : 'Live UK Tech Advertiser (Adzuna GB)',
      companyNumber: null,
      headhuntingAngle: `Live ${daysOpen}d+ open vacancy signal on Adzuna ${
        isZa ? 'South Africa' : 'UK'
      } (${g.count} active role${g.count > 1 ? 's' : ''}) — pitch urgent shortlist delivery.`,
      decisionMakers: defaultDecisionMakers(),
      sources: [isZa ? 'ADZUNA_ZA_LIVE' : 'ADZUNA_UK_LIVE'],
      sampleJobUrls: Array.from(g.urls),
    });
  }

  return { companies, rawJobs, warning };
}

async function fetchCompaniesHouseTechFirms(args: {
  regions: string[];
  skills: string[];
  excludeKeys: Set<string>;
  startIndex: number;
}): Promise<{ companies: SweepCompanyPayload[]; warning?: string }> {
  const chKey = process.env.COMPANIES_HOUSE_API_KEY?.trim();
  if (!chKey) return { companies: [] };

  const authHeader = Buffer.from(`${chKey}:`).toString('base64');
  const cityList = args.regions
    .filter((r) => r !== 'All UK' && r !== 'Remote UK')
    .map((r) => r.split('/')[0].trim());
  const locationParam =
    cityList.length === 1 ? `&location=${encodeURIComponent(cityList[0])}` : '';

  const url = `https://api.company-information.service.gov.uk/advanced-search/companies?sic_codes=62012,62020,62090,63110&company_status=active&size=50&start_index=${args.startIndex}${locationParam}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Basic ${authHeader}` },
      signal: AbortSignal.timeout(9000),
    });

    if (!res.ok) {
      return { companies: [], warning: `Companies House API HTTP ${res.status}` };
    }

    const json = (await res.json()) as {
      items?: Array<{
        company_number?: string;
        company_name?: string;
        date_of_creation?: string;
        sic_codes?: string[];
        registered_office_address?: { locality?: string; region?: string };
      }>;
    };

    const items = json.items || [];
    const mapped: SweepCompanyPayload[] = [];

    for (const item of items) {
      const rawName = (item.company_name || '').trim();
      if (!rawName) continue;
      // Title-case all-caps Companies House names cleanly
      const displayName = rawName
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .replace(/\b(Ltd|Plc|Llp|Uk)\b/g, (m) => m.toUpperCase());

      const key = normalizeCompanyKey(displayName);
      if (!key || args.excludeKeys.has(key)) continue;

      const domain = inferDomain(displayName);
      const sic = (item.sic_codes || ['62012']).join(', ');
      const locality =
        item.registered_office_address?.locality ||
        item.registered_office_address?.region ||
        cityList[0] ||
        'UK';

      mapped.push({
        id: key,
        companyName: displayName,
        normalizedKey: key,
        domain,
        emailPattern: `{first}.{last}@${domain}`,
        companyTier: sic.includes('62020') ? 'Consultancy' : 'Scale-up',
        hiringStatus: 'ESTABLISHED',
        region: locality,
        openRoleCount: 0,
        exactJobTitlesFound: [],
        salaryMinGbp: null,
        salaryMaxGbp: null,
        compType: 'ANNUAL',
        daysOpen: null,
        bdUrgencyScore: 42,
        coreTechStack: args.skills.slice(0, 5),
        estimatedEngTeamSize: '20–100 engineers',
        sicSector: `SIC ${sic}`,
        companyNumber: item.company_number || null,
        headhuntingAngle: `Active UK Companies House entity (${item.company_number || 'registered'}, inc. ${item.date_of_creation || 'verified'}) — approach Statutory Directors for upcoming roadmap hiring.`,
        decisionMakers: defaultDecisionMakers(),
        sources: ['COMPANIES_HOUSE_UK'],
      });
    }

    return { companies: mapped };
  } catch (err) {
    return {
      companies: [],
      warning: err instanceof Error ? err.message : 'Companies House query failed',
    };
  }
}

function mergeAndDeduplicate(
  batches: SweepCompanyPayload[][],
  excludeKeys: Set<string>
): SweepCompanyPayload[] {
  const byKey = new Map<string, SweepCompanyPayload>();

  for (const batch of batches) {
    for (const item of batch) {
      const key = item.normalizedKey || normalizeCompanyKey(item.companyName);
      if (!key || excludeKeys.has(key)) continue;

      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { ...item, normalizedKey: key, id: key });
        continue;
      }

      const isActive = existing.hiringStatus === 'ACTIVE' || item.hiringStatus === 'ACTIVE';
      const titles = Array.from(
        new Set([...existing.exactJobTitlesFound, ...item.exactJobTitlesFound])
      ).slice(0, 8);
      const stack = Array.from(
        new Set([...existing.coreTechStack, ...item.coreTechStack])
      ).slice(0, 8);
      const sources = Array.from(new Set([...existing.sources, ...item.sources]));
      const urls = Array.from(
        new Set([...(existing.sampleJobUrls || []), ...(item.sampleJobUrls || [])])
      ).slice(0, 4);

      const adzunaPreferred = item.sources.includes('ADZUNA_UK_LIVE');
      const openRoleCount = adzunaPreferred
        ? Math.max(item.openRoleCount, existing.openRoleCount)
        : Math.max(existing.openRoleCount, item.openRoleCount);

      const salaryMinGbp = adzunaPreferred
        ? item.salaryMinGbp ?? existing.salaryMinGbp
        : existing.salaryMinGbp ?? item.salaryMinGbp;
      const salaryMaxGbp = adzunaPreferred
        ? item.salaryMaxGbp ?? existing.salaryMaxGbp
        : existing.salaryMaxGbp ?? item.salaryMaxGbp;
      const daysOpen = adzunaPreferred
        ? item.daysOpen ?? existing.daysOpen
        : existing.daysOpen ?? item.daysOpen;

      byKey.set(key, {
        ...existing,
        hiringStatus: isActive ? 'ACTIVE' : 'ESTABLISHED',
        openRoleCount,
        exactJobTitlesFound: titles,
        salaryMinGbp,
        salaryMaxGbp,
        daysOpen,
        bdUrgencyScore: Math.max(existing.bdUrgencyScore, item.bdUrgencyScore),
        coreTechStack: stack,
        companyNumber: existing.companyNumber || item.companyNumber,
        sicSector:
          existing.sicSector.startsWith('SIC') || !item.sicSector.startsWith('SIC')
            ? existing.sicSector
            : item.sicSector,
        headhuntingAngle:
          existing.headhuntingAngle.length >= item.headhuntingAngle.length
            ? existing.headhuntingAngle
            : item.headhuntingAngle,
        decisionMakers:
          existing.decisionMakers.length >= item.decisionMakers.length
            ? existing.decisionMakers
            : item.decisionMakers,
        sources,
        sampleJobUrls: urls,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.hiringStatus !== b.hiringStatus) return a.hiringStatus === 'ACTIVE' ? -1 : 1;
    return b.bdUrgencyScore - a.bdUrgencyScore;
  });
}

export function registerMarketMapperRoutes(app: Express) {
  // --------------------------------------------------------------------------
  // POST /api/market-map/expand-titles
  // --------------------------------------------------------------------------
  app.post('/api/market-map/expand-titles', async (req, res) => {
    try {
      const {
        country = 'UK',
        jobTitles = [],
        skills = [],
        seniority = 'All Levels',
        regions = ['All UK'],
      } = (req.body || {}) as {
        country?: MarketCountry;
        jobTitles?: string[];
        skills?: string[];
        seniority?: string;
        regions?: string[];
      };

      const isZa = country === 'ZA';
      if (!Array.isArray(jobTitles) || jobTitles.length === 0) {
        return res.status(400).json({ error: 'At least one job title is required.' });
      }

      const ai = getGemini();
      if (!ai) {
        return res.status(422).json({
          error:
            'GEMINI_API_KEY is not configured in environment secrets. Add GEMINI_API_KEY in Settings > Secrets.',
        });
      }

      try {
        const responseText = await callGeminiWithFallback({
          ai,
          contents: JSON.stringify({ country, jobTitles, skills, seniority, regions }),
          systemInstruction: isZa
            ? 'You are a South African specialist tech recruitment search strategist. Expand the input job titles into 8 to 12 authentic South African market equivalents used on LinkedIn South Africa, OfferZen, Pnet, Careers24, and Greenhouse/Lever/Ashby boards (including seniority/specialty variations relevant to the requested stack and seniority). Return strict JSON: { expandedTitles: string[] }.'
            : 'You are a UK specialist tech recruitment search strategist. Expand the input job titles into 8 to 12 authentic UK market equivalents used on LinkedIn UK, Adzuna, and Greenhouse/Lever/Ashby ATS boards (including seniority/specialty variations relevant to the requested stack and seniority). Return strict JSON: { expandedTitles: string[] }.',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              expandedTitles: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['expandedTitles'],
          },
          maxOutputTokens: 2048,
        });

        const parsed = safeParseJson<{ expandedTitles?: string[] }>(responseText, {
          expandedTitles: [],
        });

        const expandedTitles = Array.from(
          new Set([
            ...jobTitles.map((t) => t.trim()).filter(Boolean),
            ...(parsed.expandedTitles || []).map((t) => String(t).trim()).filter(Boolean),
          ])
        ).slice(0, 14);

        return res.json({ expandedTitles });
      } catch (aiErr) {
        console.warn('[market-map/expand-titles] Gemini fallback used:', aiErr);
        const seed = jobTitles[0].trim();
        const stackSuffix = skills[0] ? ` (${skills[0]})` : '';
        const fallback = Array.from(
          new Set([
            ...jobTitles.map((t) => t.trim()).filter(Boolean),
            `Senior ${seed}`,
            `${seed}${stackSuffix}`,
            `Backend Software Engineer${stackSuffix}`,
            `Distributed Systems Engineer`,
            `Platform Engineer`,
            `Software Engineer`,
            `Lead ${seed}`,
            `Principal Software Engineer`,
            `Staff Software Engineer`,
          ])
        ).slice(0, 12);
        return res.json({ expandedTitles: fallback, fallback: true });
      }
    } catch (err) {
      console.error('[market-map/expand-titles] Error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to expand job titles.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/market-map/sweep — Parallel Multi-Segment UK/SA Market Coverage
  // --------------------------------------------------------------------------
  app.post('/api/market-map/sweep', async (req, res) => {
    try {
      const {
        country = 'UK',
        regions = ['London'],
        primaryTitles = [],
        expandedTitles = [],
        skills = [],
        seniority = 'All Levels',
        excludeCompanies = [],
        isDeepen = false,
        deepenRound = 0,
      } = (req.body || {}) as {
        country?: MarketCountry;
        regions?: string[];
        primaryTitles?: string[];
        expandedTitles?: string[];
        skills?: string[];
        seniority?: string;
        excludeCompanies?: string[];
        isDeepen?: boolean;
        deepenRound?: number;
      };

      const isZa = country === 'ZA';
      const titles = Array.from(
        new Set([...primaryTitles, ...expandedTitles].map((t) => t.trim()).filter(Boolean))
      );
      if (titles.length === 0) {
        return res.status(400).json({ error: 'At least one job title is required to map the market.' });
      }

      const ai = getGemini();
      const excludeKeys = new Set(excludeCompanies.map(normalizeCompanyKey).filter(Boolean));
      const warnings: string[] = [];
      const passesExecuted: string[] = [];

      const adzunaPromise = fetchAdzunaCompanies({
        country,
        regions,
        titles,
        skills,
        excludeKeys,
        startPage: isDeepen ? 4 + deepenRound * 2 : 1,
        maxPages: isDeepen ? 2 : 3,
      });

      const chPromise: Promise<{ companies: SweepCompanyPayload[]; warning?: string }> = isZa
        ? Promise.resolve({ companies: [] })
        : fetchCompaniesHouseTechFirms({
            regions,
            skills,
            excludeKeys,
            startIndex: isDeepen ? 50 + deepenRound * 50 : 0,
          });

      const geminiPasses: Array<Promise<SweepCompanyPayload[]>> = [];

      if (ai) {
        if (!isDeepen) {
          passesExecuted.push(
            'Gemini Pass 1: Actively Hiring Employers',
            isZa
              ? 'Gemini Pass 2: JSE Enterprises, Major SA Banks & Scale-ups'
              : 'Gemini Pass 2: Enterprise & FTSE/Scale-up Incumbents',
            isZa
              ? 'Gemini Pass 3: High-Growth SA Startups & Engineering Consultancies'
              : 'Gemini Pass 3: High-Growth Startups & Tech Consultancies'
          );

          geminiPasses.push(
            runGeminiSweepPass({
              ai,
              country,
              passLabel: 'Actively Hiring Companies',
              segmentInstruction: isZa
                ? 'Focus on South African companies known to actively recruit externally for these roles right now across OfferZen, LinkedIn SA, Pnet, Careers24, Greenhouse, Lever, and Ashby. Mark hiringStatus as ACTIVE with realistic openRoleCount (1-8) and daysOpen (7-65).'
                : 'Focus on UK companies known to actively recruit externally for these roles right now or frequently post openings across LinkedIn UK, Greenhouse, Lever, and Ashby. Mark hiringStatus as ACTIVE with realistic openRoleCount (1-8) and daysOpen (7-65).',
              defaultHiringStatus: 'ACTIVE',
              regions,
              titles,
              skills,
              seniority,
              excludeCompanies,
            }),
            runGeminiSweepPass({
              ai,
              country,
              passLabel: isZa
                ? 'JSE Enterprises, SA Banks & Scale-ups'
                : 'Enterprise & FTSE/Scale-up Incumbents',
              segmentInstruction: isZa
                ? 'Focus on major JSE-listed enterprises, South African banks/insurtechs, retail/telecom tech hubs, and established Series B+/unicorn scale-ups in Johannesburg/Sandton/Cape Town/Pretoria that employ this profile (mix of ACTIVE and ESTABLISHED).'
                : 'Focus on major FTSE 100/250 enterprises, UK FinTechs, retail/media tech hubs, and established Series C+/public scale-ups with large engineering teams in this region that employ this profile (mix of ACTIVE and ESTABLISHED).',
              defaultHiringStatus: 'ESTABLISHED',
              regions,
              titles,
              skills,
              seniority,
              excludeCompanies,
            }),
            runGeminiSweepPass({
              ai,
              country,
              passLabel: isZa
                ? 'SA Startups & Specialist Consultancies'
                : 'High-Growth Startups & Specialist Tech Firms',
              segmentInstruction: isZa
                ? 'Focus on Cape Town/Johannesburg/Stellenbosch Series A/B startups, B2B SaaS product companies, DeepTech/AI studios, and specialist South African software engineering consultancies operating in this region (mix of Startup, Scale-up, and Consultancy tiers).'
                : 'Focus on Series A/B startups, B2B SaaS product companies, DeepTech/AI firms, and specialist UK engineering consultancies operating in this region (mix of Startup, Scale-up, and Consultancy tiers).',
              defaultHiringStatus: 'ESTABLISHED',
              regions,
              titles,
              skills,
              seniority,
              excludeCompanies,
            })
          );
        } else {
          passesExecuted.push(
            `Gemini Deepen Round ${deepenRound + 1}A: Niche Mid-Market & Regional Employers`,
            `Gemini Deepen Round ${deepenRound + 1}B: Specialist Consultancies & Emerging Scale-ups`
          );

          geminiPasses.push(
            runGeminiSweepPass({
              ai,
              country,
              passLabel: `Deepen Niche Mid-Market R${deepenRound + 1}`,
              segmentInstruction: isZa
                ? 'Uncover the NEXT TIER of niche mid-market South African tech employers, B2B SaaS platforms, Payments/FinTech, HealthTech, AgriTech, and regional engineering hubs NOT in the exclusion list. Target at least 20-25 brand-new companies.'
                : 'Uncover the NEXT TIER of niche mid-market UK tech employers, B2B SaaS platforms, RegTech, HealthTech, and regional engineering hubs NOT in the exclusion list. Target at least 20-25 brand-new companies.',
              defaultHiringStatus: 'ACTIVE',
              regions,
              titles,
              skills,
              seniority,
              excludeCompanies,
            }),
            runGeminiSweepPass({
              ai,
              country,
              passLabel: `Deepen Consultancies & Startups R${deepenRound + 1}`,
              segmentInstruction: isZa
                ? 'Uncover additional specialist South African engineering consultancies, cloud/data boutiques, and emerging SA startups NOT in the exclusion list. Target at least 15-20 brand-new companies.'
                : 'Uncover additional specialist UK engineering consultancies, data/cloud boutiques, and Series A-B startups NOT in the exclusion list. Target at least 15-20 brand-new companies.',
              defaultHiringStatus: 'ESTABLISHED',
              regions,
              titles,
              skills,
              seniority,
              excludeCompanies,
            })
          );
        }
      } else {
        warnings.push(
          'GEMINI_API_KEY is not configured; market sweep used live external connector APIs only.'
        );
      }

      const [adzunaRes, chRes, ...geminiSettled] = await Promise.all([
        adzunaPromise,
        chPromise,
        ...geminiPasses.map((p) =>
          p.then(
            (data) => ({ ok: true as const, data }),
            (err) => ({ ok: false as const, err })
          )
        ),
      ]);

      if (adzunaRes.companies.length > 0) {
        passesExecuted.unshift(
          `Adzuna ${isZa ? 'South Africa' : 'UK'} Live API (${adzunaRes.rawJobs} postings scanned)`
        );
      }
      if (adzunaRes.warning) {
        warnings.push(`Adzuna ${isZa ? 'ZA' : 'UK'}: ${adzunaRes.warning}`);
      }

      if (chRes.companies.length > 0) {
        passesExecuted.push(`UK Companies House SIC 62012/62020 (${chRes.companies.length} entities)`);
      }
      if (chRes.warning) warnings.push(`Companies House: ${chRes.warning}`);

      const geminiBatches: SweepCompanyPayload[][] = [];
      let geminiRawCount = 0;
      for (const resItem of geminiSettled) {
        if (resItem.ok) {
          geminiBatches.push(resItem.data);
          geminiRawCount += resItem.data.length;
        } else {
          warnings.push(
            resItem.err instanceof Error ? resItem.err.message : 'Gemini sweep pass failed'
          );
        }
      }

      // Merge order: Adzuna live vacancies first, then Gemini sweeps, then Companies House enrichment
      const merged = mergeAndDeduplicate(
        [adzunaRes.companies, ...geminiBatches, chRes.companies],
        excludeKeys
      );

      if (merged.length === 0 && warnings.length > 0) {
        return res.status(502).json({ error: warnings.join(' | ') });
      }

      return res.json({
        companies: merged,
        sweepMetadata: {
          country,
          passesExecuted,
          adzunaCount: adzunaRes.companies.length,
          companiesHouseCount: chRes.companies.length,
          geminiCount: geminiRawCount,
          deepenRounds: isDeepen ? deepenRound + 1 : 0,
          warnings,
        },
      });
    } catch (err) {
      console.error('[market-map/sweep] Error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Market sweep failed.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/market-map/outreach — 360 BD Pitch + Candidate Headhunt Hook
  // --------------------------------------------------------------------------
  app.post('/api/market-map/outreach', async (req, res) => {
    try {
      const {
        country = 'UK',
        company,
        targetTitles = [],
        skills = [],
        seniority = 'All Levels',
      } = (req.body || {}) as {
        country?: MarketCountry;
        company?: SweepCompanyPayload;
        targetTitles?: string[];
        skills?: string[];
        seniority?: string;
      };

      const isZa = country === 'ZA';
      if (!company?.companyName) {
        return res.status(400).json({ error: 'Company context is required.' });
      }

      const ai = getGemini();
      if (!ai) {
        return res.status(422).json({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        });
      }

      try {
        const responseText = await callGeminiWithFallback({
          ai,
          contents: JSON.stringify({
            country,
            companyName: company.companyName,
            companyTier: company.companyTier,
            hiringStatus: company.hiringStatus,
            region: company.region,
            openRoleCount: company.openRoleCount,
            exactJobTitlesFound: company.exactJobTitlesFound,
            daysOpen: company.daysOpen,
            coreTechStack: company.coreTechStack,
            headhuntingAngle: company.headhuntingAngle,
            targetTitles,
            skills,
            seniority,
          }),
          systemInstruction: isZa
            ? 'You are a top-billing South African specialist tech recruitment consultant (360 desk). Write crisp, high-conversion South African English outreach with zero fluff (referencing ZAR CTC / local engineering hubs naturally): (1) A BD Pitch email/InMail to the VP Engineering / Head of TA referencing their exact stack, open roles, or days open and offering an MPC shortlist; (2) A Candidate Headhunt Hook targeting passive SA engineers in that niche to consider joining or benchmarking against this company. Return JSON { bdPitchSubject, bdPitchBody, candidateHookSubject, candidateHookBody }.'
            : 'You are a top-billing UK specialist tech recruitment consultant (360 desk). Write crisp, high-conversion British English outreach with zero fluff: (1) A BD Pitch email/InMail to the VP Engineering / Head of TA referencing their exact stack, open roles, or days open and offering an MPC shortlist; (2) A Candidate Headhunt Hook targeting passive engineers in that niche to consider joining or benchmarking against this company. Return JSON { bdPitchSubject, bdPitchBody, candidateHookSubject, candidateHookBody }.',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              bdPitchSubject: { type: Type.STRING },
              bdPitchBody: { type: Type.STRING },
              candidateHookSubject: { type: Type.STRING },
              candidateHookBody: { type: Type.STRING },
            },
            required: [
              'bdPitchSubject',
              'bdPitchBody',
              'candidateHookSubject',
              'candidateHookBody',
            ],
          },
          maxOutputTokens: 2048,
        });

        const parsed = safeParseJson(responseText, {
          bdPitchSubject: `${company.companyName} — ${targetTitles[0] || 'Engineering'} Shortlist`,
          bdPitchBody: '',
          candidateHookSubject: `${company.coreTechStack.slice(0, 3).join(' / ')} Engineering Opportunity`,
          candidateHookBody: '',
        });

        return res.json(parsed);
      } catch (aiErr) {
        console.warn('[market-map/outreach] Gemini fallback used:', aiErr);
        const leadRole = company.exactJobTitlesFound[0] || targetTitles[0] || 'Senior Software Engineer';
        const stackStr = (company.coreTechStack.length > 0 ? company.coreTechStack : skills).slice(0, 4).join(', ') || 'modern cloud & backend systems';
        return res.json({
          bdPitchSubject: `${company.companyName} (${company.region}) — Passive ${leadRole} Shortlist`,
          bdPitchBody: `Hi [Hiring Manager],\n\nNoticed ${company.companyName} is scaling ${leadRole} capacity across ${company.region}${company.daysOpen ? ` (live ~${company.daysOpen} days)` : ''} with a focus on ${stackStr}.\n\nI run a specialist ${isZa ? 'South African' : 'UK'} 360 desk focused exclusively on this stack and currently represent two vetted engineers in ${company.region} with production ${stackStr} delivery who aren't active on job boards.\n\nHappy to share anonymised technical profiles this week if helpful for calibration.`,
          candidateHookSubject: `${stackStr} Engineering Bench — ${company.companyTier} Team in ${company.region}`,
          candidateHookBody: `Hi [First Name],\n\nGiven your production background in ${stackStr}, wanted to flag a high-autonomy ${leadRole} brief we're mapping around ${company.region} (${company.companyName} & peer ${company.companyTier} engineering teams).\n\n${company.headhuntingAngle}\n\nOpen to a 10-minute off-the-record market & comp benchmark chat this week?`,
        });
      }
    } catch (err) {
      console.error('[market-map/outreach] Error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Outreach generation failed.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/market-map/companies-house-lookup — Live Statutory Director lookup
  // --------------------------------------------------------------------------
  app.get('/api/market-map/companies-house-lookup', async (req, res) => {
    try {
      const country = String(req.query.country || 'UK').toUpperCase();
      const chKey = process.env.COMPANIES_HOUSE_API_KEY?.trim();
      if (!chKey || country === 'ZA') {
        return res.json({
          companyNumber: null,
          companyName: null,
          companyStatus: null,
          dateOfCreation: null,
          sicCodes: [],
          locality: null,
          officers: [],
        });
      }

      const authHeader = Buffer.from(`${chKey}:`).toString('base64');
      let companyNumber = String(req.query.companyNumber || '').trim();
      const companyName = String(req.query.companyName || '').trim();

      interface ChSearchProfile {
        company_number?: string;
        title?: string;
        company_status?: string;
        date_of_creation?: string;
        sic_codes?: string[];
        address?: { locality?: string };
      }
      let matchedProfile: ChSearchProfile | null = null;

      if (!companyNumber && companyName) {
        const searchUrl = `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(
          companyName
        )}&items_per_page=8`;
        const searchRes = await fetch(searchUrl, {
          headers: { Authorization: `Basic ${authHeader}` },
          signal: AbortSignal.timeout(6000),
        });
        if (searchRes.ok) {
          const searchJson = (await searchRes.json()) as {
            items?: ChSearchProfile[];
          };
          const items = searchJson.items || [];
          const cleanNeedle = normalizeCompanyKey(companyName).replace(/-/g, ' ');
          const activeItems = items.filter((i) => i?.company_status === 'active');
          const pool = activeItems.length > 0 ? activeItems : items;
          const nameMatched =
            pool.find((i) => {
              const titleNorm = normalizeCompanyKey(i?.title || '').replace(/-/g, ' ');
              return (
                titleNorm === cleanNeedle ||
                titleNorm.startsWith(`${cleanNeedle} `) ||
                (i?.title || '').toLowerCase().includes(companyName.toLowerCase())
              );
            }) || pool[0] || null;

          if (nameMatched?.company_number) {
            matchedProfile = nameMatched;
            companyNumber = nameMatched.company_number;
          }
        }
      }

      if (!companyNumber) {
        return res.json({
          companyNumber: null,
          companyName: null,
          companyStatus: null,
          dateOfCreation: null,
          sicCodes: [],
          locality: null,
          officers: [],
        });
      }

      const [profileRes, officersRes] = await Promise.allSettled([
        fetch(
          `https://api.company-information.service.gov.uk/company/${encodeURIComponent(
            companyNumber
          )}`,
          {
            headers: { Authorization: `Basic ${authHeader}` },
            signal: AbortSignal.timeout(6000),
          }
        ),
        fetch(
          `https://api.company-information.service.gov.uk/company/${encodeURIComponent(
            companyNumber
          )}/officers?items_per_page=10`,
          {
            headers: { Authorization: `Basic ${authHeader}` },
            signal: AbortSignal.timeout(6000),
          }
        ),
      ]);

      let fullProfile: {
        company_name?: string;
        company_status?: string;
        date_of_creation?: string;
        sic_codes?: string[];
        registered_office_address?: { locality?: string };
      } = {};

      if (profileRes.status === 'fulfilled' && profileRes.value.ok) {
        fullProfile = (await profileRes.value.json()) as typeof fullProfile;
      }

      let officers: Array<{ name: string; role: string; appointedOn: string | null }> = [];
      if (officersRes.status === 'fulfilled' && officersRes.value.ok) {
        const offJson = (await officersRes.value.json()) as {
          items?: Array<{
            name?: string;
            officer_role?: string;
            appointed_on?: string;
            resigned_on?: string;
          }>;
        };
        officers = (offJson.items || [])
          .filter((o) => !o.resigned_on && o.name)
          .slice(0, 8)
          .map((o) => ({
            name: o.name || '',
            role: (o.officer_role || 'director').replace(/-/g, ' '),
            appointedOn: o.appointed_on || null,
          }));
      }

      return res.json({
        companyNumber,
        companyName: fullProfile.company_name || matchedProfile?.title || null,
        companyStatus: fullProfile.company_status || matchedProfile?.company_status || null,
        dateOfCreation: fullProfile.date_of_creation || matchedProfile?.date_of_creation || null,
        sicCodes: fullProfile.sic_codes || matchedProfile?.sic_codes || [],
        locality:
          fullProfile.registered_office_address?.locality || matchedProfile?.address?.locality || null,
        officers,
      });
    } catch (err) {
      console.error('[market-map/companies-house-lookup] Error:', err);
      return res.status(500).json({ error: 'Companies House lookup failed.' });
    }
  });
}
