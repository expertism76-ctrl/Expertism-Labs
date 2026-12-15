import { Express } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  normalizeJobDescription,
  type JobDescriptionSections,
} from '../src/utils/jobDescriptionFormatter';

export interface SweepJobListingPayload {
  title: string;
  location: string;
  postedAt: string | null;
  salaryLabel: string | null;
  url: string;
  applyUrl?: string | null;
  descriptionPlain?: string | null;
  descriptionSummary?: string | null;
  sections?: JobDescriptionSections;
}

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
  companyStatus?: string | null;
  dateOfCreation?: string | null;
  sicCodes?: string[];
  registeredOfficeAddress?: string | null;
  companyPhone?: string | null;
  headhuntingAngle: string;
  decisionMakers: Array<{
    roleTitle: string;
    department: string;
    decisionMakerType: 'Hiring Manager' | 'Talent Gatekeeper' | 'Statutory Director';
    personName?: string | null;
  }>;
  sources: string[];
  sampleJobUrls?: string[];
  liveJobListings?: SweepJobListingPayload[];
}

export interface RoleCriterionPayload {
  roleTitle: string;
  nonNegotiableSkills: string[];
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
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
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
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<string | undefined> {
  const primaryTimeoutMs = args.timeoutMs ?? 35000;
  const fallbackTimeoutMs = Math.max(25000, primaryTimeoutMs - 5000);
  const baseConfig: Record<string, unknown> = {
    systemInstruction: args.systemInstruction,
    responseMimeType: 'application/json',
    responseSchema: args.responseSchema,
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
      primaryTimeoutMs,
      'gemini-4-hydrogen'
    );
    return res.text;
  } catch (err1) {
    if (!isRetryableGeminiError(err1)) throw err1;

    await new Promise((r) => setTimeout(r, 350));
    const resFallback = await withTimeout(
      args.ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: args.contents,
        config: {
          ...baseConfig,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      }),
      fallbackTimeoutMs,
      'gemini-3.5-flash-lite'
    );
    return resFallback.text;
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

function isCorporateOfficerName(rawName: string): boolean {
  const upper = rawName.toUpperCase();
  return /\b(LIMITED|LTD|PLC|LLP|INC|CORP|CORPORATION|NOMINEES|SECRETARIES|TRUSTEES|REGISTRARS|HOLDINGS|SERVICES|MANAGEMENT)\b/.test(
    upper
  );
}

function formatOfficerName(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return '';
  const toTitleCase = (s: string) =>
    s
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  if (!trimmed.includes(',')) {
    return trimmed === trimmed.toUpperCase() ? toTitleCase(trimmed) : trimmed;
  }
  const [lastPart, firstPart] = trimmed.split(',').map((s) => s.trim());
  if (!firstPart) return trimmed === trimmed.toUpperCase() ? toTitleCase(trimmed) : trimmed;
  return `${toTitleCase(firstPart)} ${toTitleCase(lastPart)}`.replace(/\s+/g, ' ').trim();
}

function isPublicWebsiteDomainSafe(rawDomain: string | undefined | null): string {
  const clean = (rawDomain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    .split('?')[0]
    .split(':')[0]
    .trim();
  if (!clean || !clean.includes('.') || clean.includes(' ')) return '';
  if (
    clean === 'localhost' ||
    clean === '0.0.0.0' ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.startsWith('127.') ||
    clean.startsWith('10.') ||
    clean.startsWith('192.168.') ||
    clean.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean) ||
    /^\d+\.\d+\.\d+\.\d+$/.test(clean)
  ) {
    return '';
  }
  if (
    /(?:companieshouse\.uk|company-information\.service\.gov\.uk|linkedin\.com|adzuna\.|indeed\.|glassdoor\.|example\.com)/i.test(
      clean
    )
  ) {
    return '';
  }
  return clean;
}

interface WebsiteContactsResult {
  emails: string[];
  phones: string[];
  linkedInUrls: string[];
  inferredEmailPattern: string | null;
  leadershipSnippets: string;
  visitedUrls: string[];
}

async function scrapeCompanyWebsiteContacts(
  rawDomain: string | undefined | null
): Promise<WebsiteContactsResult> {
  const empty: WebsiteContactsResult = {
    emails: [],
    phones: [],
    linkedInUrls: [],
    inferredEmailPattern: null,
    leadershipSnippets: '',
    visitedUrls: [],
  };
  const domain = isPublicWebsiteDomainSafe(rawDomain);
  if (!domain) return empty;

  const emails = new Set<string>();
  const phones = new Set<string>();
  const linkedInUrls = new Set<string>();
  const snippetChunks: string[] = [];
  const visitedUrls: string[] = [];

  const candidatePaths = ['', '/contact', '/about', '/team', '/leadership'];

  const extractFromHtml = (html: string, pageUrl: string) => {
    const cleanHtml = html.slice(0, 140000);

    // 1. Extract mailto: and visible email addresses
    const emailMatches = cleanHtml.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    for (const rawEm of emailMatches) {
      const em = rawEm.toLowerCase().trim();
      if (
        em.length > 65 ||
        /\.(png|jpg|jpeg|gif|svg|webp|css|js|woff|woff2)$/i.test(em) ||
        /(?:noreply|no-reply|donotreply|privacy|gdpr|cookies|sentry|wixpress|example\.com|schema\.org)/i.test(
          em
        )
      ) {
        continue;
      }
      if (em.endsWith(`@${domain}`) || em.endsWith(`.${domain}`) || /^(?:hello|info|contact|enquiries|careers|jobs|talent|hr|recruitment|press|sales)@/.test(em)) {
        emails.add(em);
      }
    }

    // 2. Extract LinkedIn profile links
    const liMatches =
      cleanHtml.match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[a-zA-Z0-9_%-]{3,80}/gi) ||
      [];
    for (const li of liMatches) {
      linkedInUrls.add(li.replace(/\/+$/, ''));
    }

    // 3. Extract UK & South Africa phone numbers (both tel: links and visible text)
    const strippedText = cleanHtml
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const telMatches =
      strippedText.match(
        /(?:\+44\s?(?:\(0\)\s?)?|0(?:20|1\d{2,3}|3\d{2}|800|808|7\d{3})|\+27\s?(?:\(0\)\s?)?|0(?:10|11|12|21|31|41|8\d))(?:[\s-]?\d){6,10}/g
      ) || [];
    for (const p of telMatches) {
      const digits = p.replace(/\D/g, '');
      if (digits.length >= 9 && digits.length <= 14) {
        phones.add(p.replace(/\s+/g, ' ').trim());
      }
    }

    // 4. Extract leadership / team / contact snippets
    const lines = strippedText
      .split(/(?<=[.!?])\s+|\s*\|\s*|\s{3,}/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 16 && s.length <= 280);

    const interesting = lines.filter((s) =>
      /\b(cto|chief|vp|vice president|director|head of|founder|co-founder|ceo|managing|engineering|talent|people|recruit|contact|london|manchester|johannesburg|cape town)\b/i.test(
        s
      )
    );
    if (interesting.length > 0) {
      snippetChunks.push(`[${pageUrl}] ${interesting.slice(0, 8).join(' · ')}`);
    }
  };

  // Probe root first, then up to 2 high-signal contact/leadership paths in parallel
  const probeUrl = async (pathSuffix: string) => {
    const url = `https://${domain}${pathSuffix}`;
    try {
      const resp = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; ExpertismBot/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(3200),
      });
      if (!resp.ok) return;
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('text/plain')) return;
      const html = await resp.text();
      if (html) {
        visitedUrls.push(resp.url || url);
        extractFromHtml(html, resp.url || url);
      }
    } catch {
      // Non-blocking best-effort website lookup
    }
  };

  await Promise.allSettled(candidatePaths.slice(0, 3).map((p) => probeUrl(p)));
  if (emails.size === 0 && linkedInUrls.size === 0) {
    await Promise.allSettled(candidatePaths.slice(3).map((p) => probeUrl(p)));
  }

  const emailList = Array.from(emails);
  const genericPrefixes = new Set([
    'info', 'hello', 'contact', 'enquiries', 'support', 'careers', 'jobs', 'talent',
    'hr', 'recruitment', 'press', 'media', 'sales', 'admin', 'office', 'team',
  ]);
  const personalCorpEmail = emailList.find((em) => {
    const local = em.split('@')[0] || '';
    return em.endsWith(`@${domain}`) && !genericPrefixes.has(local) && /^[a-z0-9._-]+$/.test(local);
  });

  let inferredEmailPattern: string | null = null;
  if (personalCorpEmail) {
    const local = personalCorpEmail.split('@')[0] || '';
    if (/^[a-z]+\.[a-z]+$/.test(local)) {
      inferredEmailPattern = `{first}.{last}@${domain}`;
    } else if (/^[a-z]_[a-z]+$/.test(local)) {
      inferredEmailPattern = `{first}_{last}@${domain}`;
    } else if (/^[a-z]{2,14}$/.test(local)) {
      inferredEmailPattern = `{first}@${domain}`;
    }
  }

  return {
    emails: emailList.slice(0, 10),
    phones: Array.from(phones).slice(0, 5),
    linkedInUrls: Array.from(linkedInUrls).slice(0, 12),
    inferredEmailPattern,
    leadershipSnippets: snippetChunks.join('\n').slice(0, 1800),
    visitedUrls: visitedUrls.slice(0, 5),
  };
}

function matchPublicEmailForPerson(fullName: string, discoveredEmails: string[]): string {
  if (!fullName || discoveredEmails.length === 0) return '';
  const tokens = fullName
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return '';
  const first = tokens[0];
  const last = tokens.length > 1 ? tokens[tokens.length - 1] : '';
  for (const em of discoveredEmails) {
    const local = (em.split('@')[0] || '').toLowerCase();
    if (!local) continue;
    if (last && local.includes(first) && local.includes(last)) return em;
    if (last && local === `${first.charAt(0)}${last}`) return em;
    if (last && local === `${first.charAt(0)}.${last}`) return em;
    if (tokens.length === 1 && local === first) return em;
  }
  return '';
}

function matchLinkedInUrlForPerson(fullName: string, linkedInUrls: string[]): string | null {
  if (!fullName || linkedInUrls.length === 0) return null;
  const tokens = fullName
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;
  const first = tokens[0];
  const last = tokens.length > 1 ? tokens[tokens.length - 1] : '';
  for (const url of linkedInUrls) {
    const slug = url.toLowerCase().split('/in/')[1] || '';
    if (last && slug.includes(first) && slug.includes(last)) return url;
  }
  return null;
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

function parseServerSkillsBoolean(expr?: string): {
  positiveSkills: string[];
  excludedSkills: string[];
  normalizedBoolean: string;
} {
  const trimmed = (expr || '').trim();
  if (!trimmed) {
    return { positiveSkills: [], excludedSkills: [], normalizedBoolean: '' };
  }
  const tokenMatches = trimmed.match(/-"[^"]+"|-[^\s()"]+|[()]|"[^"]+"|[^\s()"]+/g) || [];
  const positiveSkills: string[] = [];
  const excludedSkills: string[] = [];
  const posSeen = new Set<string>();
  const excSeen = new Set<string>();

  const pushUnique = (list: string[], seen: Set<string>, val: string) => {
    const clean = val.replace(/^"(.*)"$/, '$1').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(clean);
    }
  };

  const normParts: string[] = [];
  let negateNext = false;
  let parenDepth = 0;
  const notGroupDepths: number[] = [];

  for (const tok of tokenMatches) {
    const upper = tok.toUpperCase();
    if (tok === '(') {
      parenDepth += 1;
      normParts.push('(');
      if (negateNext) {
        notGroupDepths.push(parenDepth);
        negateNext = false;
      }
      continue;
    }
    if (tok === ')') {
      if (notGroupDepths.length > 0 && notGroupDepths[notGroupDepths.length - 1] === parenDepth) {
        notGroupDepths.pop();
      }
      parenDepth = Math.max(0, parenDepth - 1);
      normParts.push(')');
      negateNext = false;
      continue;
    }
    if (upper === 'NOT') {
      negateNext = true;
      normParts.push('NOT');
      continue;
    }
    if (upper === 'AND' || upper === 'OR') {
      normParts.push(upper);
      continue;
    }
    const isDashNegated = tok.startsWith('-') && tok.length > 1;
    const rawTerm = isDashNegated ? tok.slice(1) : tok;
    const clean = rawTerm.replace(/^"(.*)"$/, '$1').trim();
    if (!clean) continue;
    const formatted = /\s/.test(clean) ? `"${clean}"` : clean;
    if (isDashNegated || negateNext || notGroupDepths.length > 0) {
      pushUnique(excludedSkills, excSeen, clean);
      if (isDashNegated && !negateNext) normParts.push('NOT', formatted);
      else normParts.push(formatted);
      negateNext = false;
    } else {
      pushUnique(positiveSkills, posSeen, clean);
      normParts.push(formatted);
    }
  }

  return {
    positiveSkills,
    excludedSkills,
    normalizedBoolean: normParts
      .join(' ')
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')')
      .replace(/\s+/g, ' ')
      .trim(),
  };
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

function extractRoleMatrixKeywords(
  skills: string[],
  roleSkillMatrix?: RoleCriterionPayload[]
): string[] {
  const knownTerms = [
    'boolean',
    'x-ray',
    'xray',
    'ats',
    'crm',
    'greenhouse',
    'lever',
    'ashby',
    'workday',
    'bamboohr',
    'servicenow',
    'jira',
    'okta',
    'entra',
    'sso',
    'idp',
    'ir35',
    'gdpr',
    'dbs',
    'right-to-work',
    'github',
    'stack overflow',
    'zapier',
    'make',
    'n8n',
    'webhooks',
    'apis',
    'sql',
    'notion',
    'confluence',
    'scorecard',
    'rubric',
    'calibration',
    'onboarding',
    'recops',
    'sourcer',
    'talent partner',
    'delivery manager',
    'sla',
    'evp',
  ];
  const seen = new Set<string>();
  const collected: string[] = [];
  const pushTerm = (t: string) => {
    const clean = t.trim();
    if (!clean || clean.length < 2) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      collected.push(clean);
    }
  };

  for (const s of skills) {
    pushTerm(s);
  }

  if (roleSkillMatrix && roleSkillMatrix.length > 0) {
    const combinedText = roleSkillMatrix
      .flatMap((r) => [r.roleTitle, ...r.nonNegotiableSkills])
      .join(' ')
      .toLowerCase();
    for (const term of knownTerms) {
      if (combinedText.includes(term)) {
        pushTerm(term);
      }
    }
  }

  return collected;
}

function filterActiveRoleCriteria(
  roleSkillMatrix: RoleCriterionPayload[] | undefined,
  titles: string[]
): RoleCriterionPayload[] {
  if (!Array.isArray(roleSkillMatrix) || roleSkillMatrix.length === 0) return [];
  const cleanMatrix = roleSkillMatrix.filter(
    (r) =>
      r &&
      typeof r.roleTitle === 'string' &&
      r.roleTitle.trim().length > 0 &&
      Array.isArray(r.nonNegotiableSkills) &&
      r.nonNegotiableSkills.length > 0
  );
  if (cleanMatrix.length === 0) return [];
  if (!titles || titles.length === 0) return cleanMatrix;

  const lowerTitles = titles.map((t) => t.toLowerCase().trim()).filter(Boolean);
  const matched = cleanMatrix.filter((entry) => {
    const rt = entry.roleTitle.toLowerCase().trim();
    return lowerTitles.some(
      (t) => t === rt || rt.includes(t) || t.includes(rt.split('(')[0].trim())
    );
  });
  return matched.length > 0 ? matched : cleanMatrix;
}

async function runGeminiSweepPass(args: {
  ai: GoogleGenAI;
  country: MarketCountry;
  passLabel: string;
  segmentInstruction: string;
  defaultHiringStatus: 'ACTIVE' | 'ESTABLISHED';
  regions: string[];
  titles: string[];
  skills: string[];
  skillsBoolean?: string;
  excludedSkills?: string[];
  roleSkillMatrix?: RoleCriterionPayload[];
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
  const stackRequirement = args.skillsBoolean?.trim()
    ? `Boolean Expression: ${args.skillsBoolean.trim()}${
        args.excludedSkills && args.excludedSkills.length > 0
          ? ` (STRICTLY EXCLUDE employers primarily hiring for: ${args.excludedSkills.join(', ')})`
          : ''
      }`
    : args.skills.length > 0
    ? args.skills.slice(0, 32).join(', ')
    : 'Relevant modern stack';

  const activeMatrix = filterActiveRoleCriteria(args.roleSkillMatrix, args.titles);
  const roleMatrixPrompt =
    activeMatrix.length > 0
      ? `\nNON-NEGOTIABLE ROLE-BY-ROLE CAPABILITY & STACK MATRIX (use this to filter, score bdUrgencyScore, populate coreTechStack with matching tooling/skills, and write tailored headhuntingAngle screening hooks):\n${activeMatrix
          .slice(0, 28)
          .map(
            (r) =>
              `- ${r.roleTitle}: ${r.nonNegotiableSkills
                .slice(0, activeMatrix.length > 10 ? 4 : 8)
                .join('; ')}`
          )
          .join('\n')}\n`
      : '';

  const isTalentOrPeopleSearch = args.titles.some((t) =>
    /\b(recruiter|talent|sourcer|onboarding|recops|recruitment|people)\b/i.test(t)
  );

  const prompt = isZa
    ? `
You are an elite South African ${isTalentOrPeopleSearch ? 'Technology, Talent Acquisition & People Operations' : 'Technology'} Recruitment Market Intelligence Researcher.
Target South African Region(s): ${regionLabel}
Target Role Titles: ${args.titles.join(', ')}
Required / Target Technical Stack & Capabilities: ${stackRequirement}
Seniority Band: ${args.seniority}
${roleMatrixPrompt}
SEGMENT FOCUS (${args.passLabel}):
${args.segmentInstruction}

${excludeSnippet}

REQUIREMENTS:
- Return 20 to 25 DISTINCT, REAL South African operating employers matching this segment and region (Johannesburg, Sandton, Cape Town, Pretoria/Centurion, Stellenbosch, Durban/Umhlanga, or Remote South Africa). Do NOT return placeholder names or truncate to 5.
- Every company must realistically operate teams in ${regionLabel} (or remote South Africa) that employ or hire these exact roles and honor the Required / Target Technical Stack & Non-Negotiable Matrix constraints above.
- Provide realistic South African ZAR Total Cost to Company (CTC) annual salaries (e.g. 650000–1750000) or South African contractor daily rates (e.g. 3800–7500) matching the seniority and tier. Put those integer ZAR numbers in salaryMinGbp / salaryMaxGbp.
- Provide 3 realistic target Decision Maker role titles per company covering Hiring Manager and Talent Gatekeeper (e.g. Head of Talent Acquisition, VP People, CTO / VP Engineering, Engineering Manager).
- Provide a concrete, actionable Headhunting / BD Angle tailored to the matched role matrix and South African market dynamics.
`
    : `
You are an elite UK ${isTalentOrPeopleSearch ? 'Technology, Talent Acquisition, Delivery & Onboarding' : 'Technology'} Recruitment Market Intelligence Researcher.
Target UK Region(s): ${regionLabel}
Target Role Titles: ${args.titles.join(', ')}
Required / Target Technical Stack & Capabilities: ${stackRequirement}
Seniority Band: ${args.seniority}
${roleMatrixPrompt}
SEGMENT FOCUS (${args.passLabel}):
${args.segmentInstruction}

${excludeSnippet}

REQUIREMENTS:
- Return 20 to 25 DISTINCT, REAL UK-operating employers matching this segment and region. Do NOT return placeholder names or truncate to 5.
- Every company must realistically operate teams in ${regionLabel} (or remote UK if Remote UK / All UK selected) that employ or actively hire for these target roles and honor the Required / Target Technical Stack & Non-Negotiable Matrix constraints above.
- Score bdUrgencyScore higher (78-96) for employers with strong alignment to the non-negotiable capabilities/tooling (e.g. Greenhouse/Lever/Ashby/Workday/BambooHR, Okta/Entra ID, ServiceNow/Jira Service Mgmt, Boolean/X-Ray, IR35/SLA governance, Zapier/n8n/SQL, structured technical scorecards).
- Provide realistic UK GBP annual base salaries or UK contractor day rates matching the seniority, role function, and company tier.
- Provide 3–4 realistic target Decision Maker roles per company covering Economic Buyer, Hiring Manager, Talent Gatekeeper, and Statutory Director.
- Provide a concrete, actionable Headhunting / BD Angle tailored to the company's hiring footprint and non-negotiable calibration needs.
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
  excludedSkills?: string[];
  roleSkillMatrix?: RoleCriterionPayload[];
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
  const cleanTitles = args.titles.map((t) => t.trim()).filter(Boolean);
  const primaryTitle = cleanTitles[0] || 'Software Engineer';
  const skillBoost = args.skills.slice(0, 2).join(' ');
  const whatExclude = (args.excludedSkills || [])
    .slice(0, 3)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');

  // For category-wide or master sweeps, sample up to 3 distinct role titles cleanly
  const sampledTitles: string[] = [];
  if (cleanTitles.length <= 2) {
    sampledTitles.push(primaryTitle);
  } else {
    const step = Math.max(1, Math.floor(cleanTitles.length / 3));
    for (let i = 0; i < cleanTitles.length && sampledTitles.length < 3; i += step) {
      sampledTitles.push(cleanTitles[i]);
    }
  }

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

  const queryTasks =
    sampledTitles.length > 1
      ? sampledTitles.map((t, idx) => ({
          page: args.startPage + (idx === 0 ? 0 : 0),
          what: t.split('/')[0].replace(/\([^)]*\)/g, '').trim() || primaryTitle,
        }))
      : Array.from({ length: args.maxPages }, (_, idx) => ({
          page: args.startPage + idx,
          what: `${primaryTitle} ${skillBoost}`.trim(),
        }));

  const pageResults = await Promise.allSettled(
    queryTasks.map(async (task) => {
      const excludeParam = whatExclude ? `&what_exclude=${encodeURIComponent(whatExclude)}` : '';
      const url = `https://api.adzuna.com/v1/api/jobs/${adzunaCountryCode}/search/${task.page}?app_id=${encodeURIComponent(
        adzunaId
      )}&app_key=${encodeURIComponent(adzunaKey)}&results_per_page=50&what=${encodeURIComponent(
        task.what
      )}${excludeParam}&where=${encodeURIComponent(whereParam)}`;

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
      matchedSkills: Set<string>;
      salaries: number[];
      oldestMs: number;
      locations: Set<string>;
      urls: Set<string>;
      listings: SweepJobListingPayload[];
      listingKeys: Set<string>;
      count: number;
    }
  >();

  const matchKeywords = extractRoleMatrixKeywords(args.skills, args.roleSkillMatrix);
  const matchKeywordRegexes = matchKeywords.map((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return {
      term,
      rx: new RegExp(`(?:^|[^a-zA-Z0-9])${escaped}(?:$|[^a-zA-Z0-9])`, 'i'),
    };
  });

  let rawJobs = 0;
  let warning: string | undefined;
  const currencySym = isZa ? 'R' : '£';

  for (const r of pageResults) {
    if (r.status === 'rejected') {
      warning = r.reason instanceof Error ? r.reason.message : 'Adzuna page fetch failed';
      continue;
    }
    const jobs = r.value.results || [];
    rawJobs += jobs.length;
    const excludedRegexes = (args.excludedSkills || [])
      .map((term) => term.trim())
      .filter(Boolean)
      .map((term) => {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?:^|[^a-zA-Z0-9])${escaped}(?:$|[^a-zA-Z0-9])`, 'i');
      });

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
      const jobText = `${job.title || ''} ${job.description || ''}`;
      if (excludedRegexes.length > 0 && excludedRegexes.some((rx) => rx.test(jobText))) {
        continue;
      }
      const key = normalizeCompanyKey(rawName);
      if (!key || args.excludeKeys.has(key)) continue;

      const entry = grouped.get(key) || {
        companyName: rawName,
        titles: new Set<string>(),
        matchedSkills: new Set<string>(),
        salaries: [],
        oldestMs: Date.now(),
        locations: new Set<string>(),
        urls: new Set<string>(),
        listings: [],
        listingKeys: new Set<string>(),
        count: 0,
      };

      entry.count += 1;
      const cleanJobTitle = (job.title || '').trim();
      if (cleanJobTitle) entry.titles.add(cleanJobTitle);
      const matchedForThisJob: string[] = [];
      for (const kw of matchKeywordRegexes) {
        if (kw.rx.test(jobText)) {
          entry.matchedSkills.add(kw.term);
          matchedForThisJob.push(kw.term);
        }
      }
      const sMin =
        typeof job.salary_min === 'number' && job.salary_min > 0 ? Math.round(job.salary_min) : null;
      const sMax =
        typeof job.salary_max === 'number' && job.salary_max > 0 ? Math.round(job.salary_max) : null;
      if (sMin) entry.salaries.push(sMin);
      if (sMax) entry.salaries.push(sMax);
      if (job.created) {
        const ms = new Date(job.created).getTime();
        if (!Number.isNaN(ms) && ms < entry.oldestMs) entry.oldestMs = ms;
      }
      const jobLocation = (job.location?.display_name || whereParam).trim();
      if (job.location?.display_name) entry.locations.add(job.location.display_name);
      const safeJobUrl =
        typeof job.redirect_url === 'string' && /^https?:\/\//i.test(job.redirect_url.trim())
          ? job.redirect_url.trim()
          : '';
      if (safeJobUrl && entry.urls.size < 6) entry.urls.add(safeJobUrl);

      if (cleanJobTitle && entry.listings.length < 10) {
        const lKey = `${cleanJobTitle.toLowerCase()}::${jobLocation.toLowerCase()}`;
        if (!entry.listingKeys.has(lKey)) {
          entry.listingKeys.add(lKey);
          const salaryLabel =
            sMin && sMax
              ? sMin === sMax
                ? `${currencySym}${sMin.toLocaleString()}`
                : `${currencySym}${sMin.toLocaleString()}–${currencySym}${sMax.toLocaleString()}`
              : sMin
              ? `${currencySym}${sMin.toLocaleString()}+`
              : sMax
              ? `Up to ${currencySym}${sMax.toLocaleString()}`
              : null;

          const formattedDesc = normalizeJobDescription(job.description, {
            title: cleanJobTitle,
            companyName: rawName,
            location: jobLocation,
            salaryRange: salaryLabel,
            techStack: matchedForThisJob.length > 0 ? matchedForThisJob : args.skills,
          });

          entry.listings.push({
            title: cleanJobTitle,
            location: jobLocation,
            postedAt: job.created ? job.created.slice(0, 10) : null,
            salaryLabel,
            url: safeJobUrl,
            applyUrl: safeJobUrl || null,
            descriptionPlain: formattedDesc.descriptionPlain,
            descriptionSummary: formattedDesc.descriptionSummary,
            sections: formattedDesc.sections,
          });
        }
      }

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
    const matchedList = Array.from(g.matchedSkills);
    const skillMatchBonus = Math.min(12, matchedList.length * 3);
    const mergedStack = Array.from(new Set([...matchedList, ...args.skills])).slice(0, 6);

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
      bdUrgencyScore: Math.min(99, 55 + g.count * 7 + Math.min(20, daysOpen) + skillMatchBonus),
      coreTechStack: mergedStack,
      estimatedEngTeamSize: g.count >= 4 ? '250+ staff' : '50–250 staff',
      sicSector: isZa
        ? 'Live SA Advertiser (Adzuna ZA)'
        : 'Live UK Advertiser (Adzuna GB)',
      companyNumber: null,
      headhuntingAngle: `Live ${daysOpen}d+ open vacancy signal on Adzuna ${
        isZa ? 'South Africa' : 'UK'
      } (${g.count} active role${g.count > 1 ? 's' : ''}${
        matchedList.length > 0 ? ` · matched ${matchedList.slice(0, 3).join(', ')}` : ''
      }) — pitch vetted shortlist & brief calibration.`,
      decisionMakers: defaultDecisionMakers(),
      sources: [isZa ? 'ADZUNA_ZA_LIVE' : 'ADZUNA_UK_LIVE'],
      sampleJobUrls: Array.from(g.urls),
      liveJobListings: g.listings,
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
        skillsBoolean,
        seniority = 'All Levels',
        regions = ['All UK'],
      } = (req.body || {}) as {
        country?: MarketCountry;
        jobTitles?: string[];
        skills?: string[];
        skillsBoolean?: string;
        seniority?: string;
        regions?: string[];
      };

      const isZa = country === 'ZA';
      if (!Array.isArray(jobTitles) || jobTitles.length === 0) {
        return res.status(400).json({ error: 'At least one job title is required.' });
      }

      const parsedBool = parseServerSkillsBoolean(skillsBoolean);
      const effectiveSkills =
        parsedBool.positiveSkills.length > 0 ? parsedBool.positiveSkills : skills;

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
          contents: JSON.stringify({
            country,
            jobTitles,
            skills: effectiveSkills,
            skillsBoolean: parsedBool.normalizedBoolean || undefined,
            seniority,
            regions,
          }),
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

        const cleanIncomingTitles = jobTitles.map((t) => t.trim()).filter(Boolean);
        const expandedTitles = Array.from(
          new Set([
            ...cleanIncomingTitles,
            ...(parsed.expandedTitles || []).map((t) => String(t).trim()).filter(Boolean),
          ])
        ).slice(0, Math.min(60, Math.max(14, cleanIncomingTitles.length + 4)));

        return res.json({ expandedTitles });
      } catch (aiErr) {
        console.warn('[market-map/expand-titles] Gemini fallback used:', aiErr);
        const cleanIncomingTitles = jobTitles.map((t) => t.trim()).filter(Boolean);
        const seed = cleanIncomingTitles[0] || 'Software Engineer';
        const stackSuffix = skills[0] ? ` (${skills[0]})` : '';
        const fallback = Array.from(
          new Set([
            ...cleanIncomingTitles,
            ...(cleanIncomingTitles.length >= 4
              ? []
              : [
                  `Senior ${seed}`,
                  `${seed}${stackSuffix}`,
                  `Backend Software Engineer${stackSuffix}`,
                  `Distributed Systems Engineer`,
                  `Platform Engineer`,
                  `Software Engineer`,
                  `Lead ${seed}`,
                  `Principal Software Engineer`,
                  `Staff Software Engineer`,
                ]),
          ])
        ).slice(0, Math.min(60, Math.max(12, cleanIncomingTitles.length)));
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
        skillsBoolean,
        roleSkillMatrix = [],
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
        skillsBoolean?: string;
        roleSkillMatrix?: RoleCriterionPayload[];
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

      const activeRoleCriteria = filterActiveRoleCriteria(roleSkillMatrix, titles);
      const parsedSkillsBool = parseServerSkillsBoolean(skillsBoolean);
      const effectiveSkills =
        parsedSkillsBool.positiveSkills.length > 0 ? parsedSkillsBool.positiveSkills : skills;
      const excludedSkills = parsedSkillsBool.excludedSkills;
      const normalizedBoolean = parsedSkillsBool.normalizedBoolean || undefined;

      const ai = getGemini();
      const excludeKeys = new Set(excludeCompanies.map(normalizeCompanyKey).filter(Boolean));
      const warnings: string[] = [];
      const passesExecuted: string[] = [];

      const adzunaPromise = fetchAdzunaCompanies({
        country,
        regions,
        titles,
        skills: effectiveSkills,
        excludedSkills,
        roleSkillMatrix: activeRoleCriteria,
        excludeKeys,
        startPage: isDeepen ? 4 + deepenRound * 2 : 1,
        maxPages: isDeepen ? 2 : 3,
      });

      const chPromise: Promise<{ companies: SweepCompanyPayload[]; warning?: string }> = isZa
        ? Promise.resolve({ companies: [] })
        : fetchCompaniesHouseTechFirms({
            regions,
            skills: effectiveSkills,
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
              skills: effectiveSkills,
              skillsBoolean: normalizedBoolean,
              excludedSkills,
              roleSkillMatrix: activeRoleCriteria,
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
                : 'Focus on major FTSE 100/250 enterprises, UK FinTechs, retail/media tech hubs, and established Series C+/public scale-ups with large engineering/people teams in this region that employ this profile (mix of ACTIVE and ESTABLISHED).',
              defaultHiringStatus: 'ESTABLISHED',
              regions,
              titles,
              skills: effectiveSkills,
              skillsBoolean: normalizedBoolean,
              excludedSkills,
              roleSkillMatrix: activeRoleCriteria,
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
                ? 'Focus on Cape Town/Johannesburg/Stellenbosch Series A/B startups, B2B SaaS product companies, DeepTech/AI studios, and specialist South African engineering/RPO consultancies operating in this region (mix of Startup, Scale-up, and Consultancy tiers).'
                : 'Focus on Series A/B startups, B2B SaaS product companies, DeepTech/AI firms, and specialist UK engineering or embedded TA/RPO consultancies operating in this region (mix of Startup, Scale-up, and Consultancy tiers).',
              defaultHiringStatus: 'ESTABLISHED',
              regions,
              titles,
              skills: effectiveSkills,
              skillsBoolean: normalizedBoolean,
              excludedSkills,
              roleSkillMatrix: activeRoleCriteria,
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
                : 'Uncover the NEXT TIER of niche mid-market UK tech employers, B2B SaaS platforms, RegTech, HealthTech, and regional engineering/people hubs NOT in the exclusion list. Target at least 20-25 brand-new companies.',
              defaultHiringStatus: 'ACTIVE',
              regions,
              titles,
              skills: effectiveSkills,
              skillsBoolean: normalizedBoolean,
              excludedSkills,
              roleSkillMatrix: activeRoleCriteria,
              seniority,
              excludeCompanies,
            }),
            runGeminiSweepPass({
              ai,
              country,
              passLabel: `Deepen Consultancies & Startups R${deepenRound + 1}`,
              segmentInstruction: isZa
                ? 'Uncover additional specialist South African engineering/talent consultancies, cloud/data boutiques, and emerging SA startups NOT in the exclusion list. Target at least 15-20 brand-new companies.'
                : 'Uncover additional specialist UK engineering/embedded-TA consultancies, data/cloud boutiques, and Series A-B startups NOT in the exclusion list. Target at least 15-20 brand-new companies.',
              defaultHiringStatus: 'ESTABLISHED',
              regions,
              titles,
              skills: effectiveSkills,
              skillsBoolean: normalizedBoolean,
              excludedSkills,
              roleSkillMatrix: activeRoleCriteria,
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
        roleSkillMatrix = [],
        seniority = 'All Levels',
      } = (req.body || {}) as {
        country?: MarketCountry;
        company?: SweepCompanyPayload;
        targetTitles?: string[];
        skills?: string[];
        roleSkillMatrix?: RoleCriterionPayload[];
        seniority?: string;
      };

      const isZa = country === 'ZA';
      if (!company?.companyName) {
        return res.status(400).json({ error: 'Company context is required.' });
      }

      const activeRoleCriteria = filterActiveRoleCriteria(roleSkillMatrix, targetTitles);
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
            activeRoleCriteria,
            seniority,
          }),
          systemInstruction: isZa
            ? 'You are a top-billing South African specialist tech recruitment consultant (360 desk). Write crisp, high-conversion South African English outreach with zero fluff (referencing ZAR CTC / local engineering hubs naturally): (1) A BD Pitch email/InMail to the VP Engineering / Head of TA referencing their exact stack, activeRoleCriteria non-negotiables, open roles, or days open and offering an MPC shortlist; (2) A Candidate Headhunt Hook targeting passive specialists in that niche to consider joining or benchmarking against this company. Return JSON { bdPitchSubject, bdPitchBody, candidateHookSubject, candidateHookBody }.'
            : 'You are a top-billing UK specialist tech recruitment consultant (360 desk). Write crisp, high-conversion British English outreach with zero fluff: (1) A BD Pitch email/InMail to the Hiring Manager / Head of TA referencing their exact stack, open roles, days open, and specific activeRoleCriteria non-negotiables (e.g., brief calibration vs keyword stuffing, IR35/day-rate mapping, ATS/CRM SLA analytics, Okta/Entra ID/ServiceNow onboarding, RecOps webhooks/n8n/SQL, or structured technical scorecards) and offering a vetted MPC shortlist; (2) A Candidate Headhunt Hook targeting passive specialists in that niche referencing the calibre of scope and tooling. Return JSON { bdPitchSubject, bdPitchBody, candidateHookSubject, candidateHookBody }.',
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
          bdPitchSubject: `${company.companyName} — ${targetTitles[0] || 'Specialist'} Shortlist`,
          bdPitchBody: '',
          candidateHookSubject: `${company.coreTechStack.slice(0, 3).join(' / ')} Opportunity`,
          candidateHookBody: '',
        });

        return res.json(parsed);
      } catch (aiErr) {
        console.warn('[market-map/outreach] Gemini fallback used:', aiErr);
        const leadRole = company.exactJobTitlesFound[0] || targetTitles[0] || 'Senior Specialist';
        const stackStr =
          (company.coreTechStack.length > 0 ? company.coreTechStack : skills)
            .slice(0, 4)
            .join(', ') || 'modern cloud & operational systems';
        const criteriaHighlights = activeRoleCriteria
          .slice(0, 2)
          .flatMap((c) => c.nonNegotiableSkills.slice(0, 2))
          .join('; ');
        const calibrationLine = criteriaHighlights
          ? `\n\nWe vet strictly beyond keyword matching — screening directly against ${criteriaHighlights}.`
          : '';
        return res.json({
          bdPitchSubject: `${company.companyName} (${company.region}) — Vetted ${leadRole} Shortlist`,
          bdPitchBody: `Hi [Hiring Manager],\n\nNoticed ${company.companyName} is scaling ${leadRole} capacity across ${company.region}${company.daysOpen ? ` (live ~${company.daysOpen} days)` : ''} with a focus on ${stackStr}.\n\nI run a specialist ${isZa ? 'South African' : 'UK'} 360 desk focused exclusively on this niche and currently represent two vetted specialists in ${company.region} who aren't active on job boards.${calibrationLine}\n\nHappy to share anonymised calibrated profiles this week if helpful.`,
          candidateHookSubject: `${stackStr} Bench — ${company.companyTier} Team in ${company.region}`,
          candidateHookBody: `Hi [First Name],\n\nGiven your production background across ${stackStr}, wanted to flag a high-autonomy ${leadRole} brief we're mapping around ${company.region} (${company.companyName} & peer ${company.companyTier} teams).\n\n${company.headhuntingAngle}${criteriaHighlights ? `\n\nKey scope focus: ${criteriaHighlights}.` : ''}\n\nOpen to a 10-minute off-the-record market & comp benchmark chat this week?`,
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

  // --------------------------------------------------------------------------
  // POST /api/market-map/decision-maker-xray
  // Automated Gemini Google Search Grounding + snippet extraction for Form
  // --------------------------------------------------------------------------
  app.post('/api/market-map/decision-maker-xray', async (req, res) => {
    try {
      const {
        country = 'UK',
        company,
        targetTitles = [],
        skills = [],
        roleSkillMatrix = [],
      } = (req.body || {}) as {
        country?: MarketCountry;
        company?: SweepCompanyPayload;
        targetTitles?: string[];
        skills?: string[];
        roleSkillMatrix?: RoleCriterionPayload[];
      };

      if (!company?.companyName) {
        return res.status(400).json({ error: 'Company context is required for X-Ray extraction.' });
      }

      const activeRoleCriteria = filterActiveRoleCriteria(roleSkillMatrix, targetTitles);
      const isTalentOrOnboardingMap =
        targetTitles.some((t) =>
          /\b(recruiter|talent|sourcer|onboarding|recops|delivery manager|people)\b/i.test(t)
        ) ||
        activeRoleCriteria.some((r) =>
          /\b(recruiter|talent|sourcer|onboarding|recops|delivery manager|people)\b/i.test(
            r.roleTitle
          )
        );

      const ai = getGemini();
      if (!ai) {
        return res.status(422).json({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        });
      }

      const isZa = country === 'ZA';
      const cleanCompany = company.companyName.replace(/"/g, '').trim();
      const regLower = (company.region || '').toLowerCase();
      const isAllRegion =
        !company.region ||
        regLower.includes('all uk') ||
        regLower.includes('all south africa');
      const locClause = !isAllRegion
        ? ` "${company.region.split('/')[0].trim()}"`
        : isZa
        ? ' "South Africa"'
        : ' "UK"';

      const companyTechStack = Array.isArray(company.coreTechStack) ? company.coreTechStack : [];
      const companyDms = Array.isArray(company.decisionMakers) ? company.decisionMakers : [];
      const stackTerms = (
        companyTechStack.length > 0 ? companyTechStack : skills
      )
        .map((s) => String(s || '').replace(/"/g, '').trim())
        .filter(Boolean)
        .slice(0, 2);
      const stackClause =
        stackTerms.length > 0 ? ` (${stackTerms.map((s) => `"${s}"`).join(' OR ')})` : '';

      const primaryXrayQuery = isTalentOrOnboardingMap
        ? `site:linkedin.com/in "${cleanCompany}" ("Head of Talent Acquisition" OR "VP People" OR "Director of Talent" OR "Head of People Operations" OR "Head of Recruitment Operations" OR "CTO" OR "VP Engineering")${locClause}`
        : `site:linkedin.com/in "${cleanCompany}" ("CTO" OR "VP Engineering" OR "VP of Engineering" OR "Head of Engineering" OR "Engineering Manager" OR "Head of Talent Acquisition")${locClause}`;
      const secondaryXrayQuery = isTalentOrOnboardingMap
        ? `site:linkedin.com/in "${cleanCompany}" ("Talent Delivery Manager" OR "Head of IT" OR "People Operations Lead" OR "RecOps Lead" OR "Onboarding Lead" OR "Engineering Manager")${stackClause}${locClause}`
        : `site:linkedin.com/in "${cleanCompany}" ("Head of Platform" OR "Head of Backend" OR "Principal Engineer" OR "Tech Lead" OR "Director of Engineering")${stackClause}${locClause}`;

      const primaryXrayUrl = `https://www.google.com/search?q=${encodeURIComponent(primaryXrayQuery)}`;
      const secondaryXrayUrl = `https://www.google.com/search?q=${encodeURIComponent(secondaryXrayQuery)}`;

      const sanitizeHttpUrl = (val: unknown): string | null => {
        if (typeof val !== 'string' || !val.trim()) return null;
        try {
          const parsed = new URL(val.trim());
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.toString();
          }
          return null;
        } catch {
          return null;
        }
      };

      const AGGREGATOR_HOSTS =
        /(?:linkedin\.com|indeed\.|reed\.co\.uk|totaljobs\.|cwjobs\.|adzuna\.|glassdoor\.|company-information\.service\.gov\.uk|companieshouse\.gov\.uk|cipc\.co\.za|bizportal\.gov\.za|greenhouse\.io|lever\.co|workable\.com|ashbyhq\.com|smartrecruiters\.com|myworkdayjobs\.com|bamboohr\.com|teamtailor\.com|github\.com|wikipedia\.org|bloomberg\.com|crunchbase\.com)/i;

      const fallbackDomainFromSource = (() => {
        const urls = Array.isArray(company.sampleJobUrls) ? company.sampleJobUrls : [];
        for (const rawUrl of urls) {
          try {
            const host = new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
            if (host && !AGGREGATOR_HOSTS.test(host)) return host;
          } catch {
            // ignore invalid url
          }
        }
        return '';
      })();

      const inferServerEmail = (fullName: string): string => {
        const cleanDomain = (company.domain || fallbackDomainFromSource || '')
          .replace(/^https?:\/\//i, '')
          .replace(/^www\./i, '')
          .split('/')[0]
          .trim()
          .toLowerCase();
        if (!cleanDomain) return '';
        const parts = fullName
          .replace(/\([^)]*\)/g, ' ')
          .replace(/[^a-zA-Z\s'-]/g, ' ')
          .trim()
          .split(/\s+/)
          .map((p) => p.replace(/[^a-zA-Z]/g, '').toLowerCase())
          .filter(Boolean);
        if (parts.length === 0) return '';
        const generic = new Set([
          'cto',
          'vp',
          'head',
          'director',
          'engineering',
          'manager',
          'talent',
          'unidentified',
          'unknown',
          'leader',
          'target',
          'seat',
          'of',
          'and',
          'the',
          'for',
        ]);
        if (
          parts[0] === 'target' ||
          parts[0] === 'unidentified' ||
          parts[0] === 'unknown' ||
          parts.every((p) => generic.has(p))
        ) {
          return '';
        }
        const first = parts[0];
        const last = parts.length > 1 ? parts[parts.length - 1] : '';
        const f = first.charAt(0);
        const l = last.charAt(0);
        const patternLower = (company.emailPattern || `{first}.{last}@${cleanDomain}`).toLowerCase();
        const localTemplate = patternLower.includes('@')
          ? patternLower.split('@')[0]
          : patternLower;
        const patternDomain = patternLower.includes('@')
          ? patternLower.split('@')[1].replace(/[{}]/g, '').trim() || cleanDomain
          : cleanDomain;
        let local = '';
        if (localTemplate.includes('{first}') && localTemplate.includes('{last}')) {
          local = localTemplate
            .replace(/\{first\}/g, first)
            .replace(/\{last\}/g, last || first);
        } else if (localTemplate.includes('{f}') && localTemplate.includes('{last}')) {
          local = localTemplate
            .replace(/\{f\}/g, f)
            .replace(/\{last\}/g, last || first);
        } else if (localTemplate.includes('{first}') && localTemplate.includes('{l}')) {
          local = localTemplate
            .replace(/\{first\}/g, first)
            .replace(/\{l\}/g, l);
        } else if (localTemplate.includes('{first}')) {
          local = localTemplate.replace(/\{first\}/g, first);
        } else {
          local = last ? `${first}.${last}` : first;
        }
        local = local.replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.');
        return local ? `${local}@${patternDomain}` : '';
      };

      // Step 1: Run Gemini Google Search Grounding + Optional Serper X-Ray + Optional UK Companies House Officers in parallel
      let provider: 'gemini_search_grounding' | 'gemini_synthesis' = 'gemini_synthesis';
      let providerLabel = 'Gemini Role Synthesis (No exact public profiles indexed)';
      let groundingNotes = '';
      const groundingSources: Array<{ uri: string; title: string; channel?: 'gemini_grounding' | 'serper_xray' | 'company_registry' }> = [];
      const groundingSupportSnippets: Array<{ text: string; sourceIndices: number[] }> = [];

      const headerSerper = (req.header('x-serper-api-key') || '').trim();
      const serperKey = (process.env.SERPER_API_KEY?.trim() || headerSerper || '').trim();
      const chKey = process.env.COMPANIES_HOUSE_API_KEY?.trim() || '';

      const mappedRolesLabel =
        targetTitles.slice(0, 6).join(', ') || 'Software & Technology Engineering Roles';

      const searchPrompt = isTalentOrOnboardingMap
        ? `Search public web sources, LinkedIn profile snippets, company leadership/contact pages, and official directories for "${company.companyName}" (${company.domain}) in ${company.region || (isZa ? 'South Africa' : 'UK')}.
Gather BOTH:
A) Real named decision makers & hiring managers responsible for ${mappedRolesLabel} (${stackTerms.join(', ') || 'cloud/product'}):
   - VP People / Chief People Officer / Director of Talent / Head of Talent Acquisition
   - CTO / VP of Engineering / Hiring Managers / Engineering Leads
   For each real person found, report Full Name, Exact Current Title, Location, background snippet, any publicly listed email address, and any publicly listed phone/direct contact number.
B) Official corporate contact phone / office switchboard number (e.g. +44 or +27 office number on ${company.domain} / official contact page) and public corporate contact email / domain pattern.
Only include individuals, emails, and phone numbers actually supported by search results.`
        : `Search public web sources, LinkedIn profile snippets, company leadership/contact pages, and official directories for "${company.companyName}" (${company.domain}) in ${company.region || (isZa ? 'South Africa' : 'UK')}.
Gather BOTH:
A) Real named decision makers & hiring managers for the target market map positions (${mappedRolesLabel}) using (${stackTerms.join(', ') || 'cloud/backend'}):
   - CTO / Chief Technology Officer / CIO
   - VP of Engineering / Director of Engineering
   - Head of Engineering / Head of Platform / Hiring Managers for ${targetTitles.slice(0, 3).join(', ') || 'Engineering'}
   - Engineering Manager / Tech Lead
   - Head of Talent Acquisition / Technical Recruiting Lead
   For each real person found, report Full Name, Exact Current Title, Location, background snippet, any publicly listed email address, and any publicly listed phone/direct number.
B) Official corporate contact phone / office switchboard number (e.g. +44 or +27 office telephone published on ${company.domain} or official company contact page) and verified email domain pattern.
Only include individuals, emails, and phone numbers actually supported by search results.`;

      const runSearchGrounding = async (modelName: string) =>
        withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: searchPrompt,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: {
                thinkingLevel:
                  modelName === 'gemini-3.5-flash-lite'
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
            },
          }),
          28000,
          `xray-${modelName}`
        );

      const groundingPromise = (async () => {
        try {
          let groundRes;
          try {
            groundRes = await runSearchGrounding('gemini-4-hydrogen');
          } catch (err1) {
            if (!isRetryableGeminiError(err1)) throw err1;
            await new Promise((r) => setTimeout(r, 400));
            groundRes = await runSearchGrounding('gemini-3.5-flash-lite');
          }

          groundingNotes = groundRes.text || '';
          const meta = groundRes.candidates?.[0]?.groundingMetadata;
          const chunks = meta?.groundingChunks || [];
          const seenUris = new Set<string>();

          for (const ch of chunks) {
            const webUri = sanitizeHttpUrl(ch?.web?.uri);
            if (webUri && !seenUris.has(webUri)) {
              seenUris.add(webUri);
              groundingSources.push({
                uri: webUri,
                title: (ch?.web?.title || webUri).trim(),
                channel: 'gemini_grounding',
              });
            }
          }

          const supports = meta?.groundingSupports || [];
          for (const sup of supports) {
            const segText = sup?.segment?.text?.trim();
            const indices = Array.isArray(sup?.groundingChunkIndices)
              ? sup.groundingChunkIndices.filter((n): n is number => typeof n === 'number')
              : [];
            if (segText && indices.length > 0) {
              groundingSupportSnippets.push({
                text: segText,
                sourceIndices: indices,
              });
            }
          }

          if (groundingSources.length > 0) {
            provider = 'gemini_search_grounding';
            providerLabel = `Gemini Google Search Grounding (${groundingSources.length} verified web sources)`;
          }
        } catch (groundErr) {
          console.warn('[market-map/decision-maker-xray] Google Search grounding error:', groundErr);
        }
      })();

      const serperOrganic: Array<{ title: string; link: string; snippet: string }> = [];
      const serperPromise = (async () => {
        if (!serperKey) return;
        const runSerper = async (q: string, num: number) => {
          const resp = await fetch('https://google.serper.dev/search', {
            method: 'POST',
            headers: {
              'X-API-KEY': serperKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              q,
              gl: isZa ? 'za' : 'uk',
              hl: 'en',
              num,
            }),
            signal: AbortSignal.timeout(7500),
          });
          if (!resp.ok) return [];
          const json = (await resp.json()) as {
            organic?: Array<{ title?: string; link?: string; snippet?: string }>;
          };
          return json.organic || [];
        };

        try {
          const safeDom = isPublicWebsiteDomainSafe(company.domain);
          const contactQuery = `"${cleanCompany}" (${safeDom ? `site:${safeDom} OR ` : ''}"leadership" OR "team" OR "founders" OR "contact" OR "phone" OR "tel" OR "+44" OR "+27")`;
          const [leadHits, secondaryHits, contactHits] = await Promise.allSettled([
            runSerper(primaryXrayQuery, 8),
            runSerper(secondaryXrayQuery, 6),
            runSerper(contactQuery, 6),
          ]);
          const seenLinks = new Set<string>();
          for (const settled of [leadHits, secondaryHits, contactHits]) {
            if (settled.status !== 'fulfilled') continue;
            for (const item of settled.value) {
              const link = sanitizeHttpUrl(item.link);
              if (!link || seenLinks.has(link)) continue;
              seenLinks.add(link);
              serperOrganic.push({
                title: (item.title || link).trim(),
                link,
                snippet: (item.snippet || '').trim(),
              });
            }
          }
        } catch {
          // Non-blocking Serper enhancement
        }
      })();

      const chOfficers: Array<{ name: string; role: string; appointedOn: string | null }> = [];
      let chCompanyNumber = company.companyNumber || null;
      const chPromise = (async () => {
        if (!chKey || isZa) return;
        const authHeader = Buffer.from(`${chKey}:`).toString('base64');
        try {
          if (!chCompanyNumber) {
            const sRes = await fetch(
              `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(
                cleanCompany
              )}&items_per_page=5`,
              {
                headers: { Authorization: `Basic ${authHeader}` },
                signal: AbortSignal.timeout(5500),
              }
            );
            if (sRes.ok) {
              const sJson = (await sRes.json()) as {
                items?: Array<{ company_number?: string; company_status?: string; title?: string }>;
              };
              const active = (sJson.items || []).find((i) => i.company_status === 'active') || sJson.items?.[0];
              if (active?.company_number) chCompanyNumber = active.company_number;
            }
          }
          if (!chCompanyNumber) return;
          const offRes = await fetch(
            `https://api.company-information.service.gov.uk/company/${encodeURIComponent(
              chCompanyNumber
            )}/officers?items_per_page=10`,
            {
              headers: { Authorization: `Basic ${authHeader}` },
              signal: AbortSignal.timeout(5500),
            }
          );
          if (offRes.ok) {
            const offJson = (await offRes.json()) as {
              items?: Array<{ name?: string; officer_role?: string; appointed_on?: string; resigned_on?: string }>;
            };
            for (const o of offJson.items || []) {
              if (!o.resigned_on && o.name && !isCorporateOfficerName(o.name)) {
                chOfficers.push({
                  name: formatOfficerName(o.name),
                  role: (o.officer_role || 'director').replace(/-/g, ' '),
                  appointedOn: o.appointed_on || null,
                });
              }
            }
          }
        } catch {
          // Non-blocking Companies House lookup
        }
      })();

      const websitePromise = scrapeCompanyWebsiteContacts(company.domain || fallbackDomainFromSource);

      const [, , , websiteContacts] = await Promise.all([
        groundingPromise,
        serperPromise,
        chPromise,
        websitePromise,
      ]);
      for (const siteUrl of websiteContacts.visitedUrls) {
        if (!groundingSources.some((g) => g.uri === siteUrl)) {
          groundingSources.push({
            uri: siteUrl,
            title: `${cleanCompany} Official Website`,
            channel: 'gemini_grounding',
          });
        }
      }

      // Merge Serper & Companies House sources into groundingSources cleanly
      const existingSourceUris = new Set(groundingSources.map((s) => s.uri));
      for (const s of serperOrganic) {
        if (!existingSourceUris.has(s.link)) {
          existingSourceUris.add(s.link);
          groundingSources.push({ uri: s.link, title: s.title, channel: 'serper_xray' });
        }
      }
      if (chCompanyNumber && !isZa) {
        const chUrl = `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(
          chCompanyNumber
        )}/officers`;
        if (!existingSourceUris.has(chUrl)) {
          existingSourceUris.add(chUrl);
          groundingSources.push({
            uri: chUrl,
            title: `UK Companies House Officers (#${chCompanyNumber})`,
            channel: 'company_registry',
          });
        }
      }

      const hasGeminiGrounding = groundingSources.some((s) => s.channel === 'gemini_grounding');
      if (serperOrganic.length > 0 && !hasGeminiGrounding) {
        provider = 'gemini_search_grounding';
        providerLabel = `Serper X-Ray + Web Grounding (${groundingSources.length} verified sources)`;
      } else if (serperOrganic.length > 0) {
        providerLabel = `Gemini Grounding + Serper X-Ray (${groundingSources.length} verified sources)`;
      }

      type ExtractedItem = {
        fullName?: string;
        currentTitle?: string;
        roleType?: string;
        department?: string;
        targetRoles?: string;
        location?: string;
        tenureAndBackgroundSignals?: string;
        publicEmail?: string | null;
        contactNumber?: string | null;
        contactAngle?: string;
        confidenceScore?: number;
        groundingSourceIndex?: number | null;
        sourceUrl?: string | null;
        sourceTitle?: string | null;
        rawSnippet?: string | null;
        fromPublicSnippet?: boolean;
      };

      type StructuredXrayResponse = {
        companyContactNumber?: string | null;
        decisionMakers?: ExtractedItem[];
      };

      const sanitizeRoleType = (
        raw?: string
      ): 'Economic Buyer' | 'Hiring Manager' | 'Technical Lead' | 'Talent Gatekeeper' => {
        const lower = (raw || '').toLowerCase();
        if (
          lower.includes('economic') ||
          lower.includes('cto') ||
          lower.includes('vp') ||
          lower.includes('chief') ||
          lower.includes('director')
        ) {
          return 'Economic Buyer';
        }
        if (
          lower.includes('talent') ||
          lower.includes('recruit') ||
          lower.includes('people') ||
          lower.includes('gatekeeper')
        ) {
          return 'Talent Gatekeeper';
        }
        if (
          lower.includes('tech') ||
          lower.includes('platform') ||
          lower.includes('principal') ||
          lower.includes('architect')
        ) {
          return 'Technical Lead';
        }
        return 'Hiring Manager';
      };

      // Step 2: Structure grounded findings, Serper results, and Companies House officers into form JSON
      const indexedGroundingSources = groundingSources.map((src, index) => ({
        index,
        title: src.title,
        uri: src.uri,
        channel: src.channel || 'gemini_grounding',
      }));

      let structuredText: string | undefined;
      try {
        structuredText = await callGeminiWithFallback({
          ai,
          contents: JSON.stringify({
            companyName: company.companyName,
            domain: company.domain,
            emailPattern: websiteContacts.inferredEmailPattern || company.emailPattern,
            region: company.region,
            country,
            companyTier: company.companyTier,
            coreTechStack: company.coreTechStack,
            exactJobTitlesFound: company.exactJobTitlesFound,
            headhuntingAngle: company.headhuntingAngle,
            targetSearchTitles: targetTitles,
            skills,
            activeRoleCriteria,
            existingRoleTargets: company.decisionMakers,
            serperXraySnippets: serperOrganic.slice(0, 14),
            companiesHouseActiveOfficers: chOfficers.slice(0, 8),
            websiteScrapedContacts: {
              emails: websiteContacts.emails,
              phones: websiteContacts.phones,
              linkedInUrls: websiteContacts.linkedInUrls,
              leadershipSnippets: websiteContacts.leadershipSnippets,
            },
            googleSearchGroundingText: groundingNotes.slice(0, 6000),
            googleSearchGroundingSources: indexedGroundingSources.slice(0, 20),
            groundingSupportSnippets: groundingSupportSnippets.slice(0, 15),
          }),
          systemInstruction: `You are a specialist ${isZa ? 'South African' : 'UK'} recruitment intelligence analyst structuring verified leadership, hiring manager, and contact intelligence for ${company.companyName}.
Return strict JSON { companyContactNumber, decisionMakers } with 4 to 6 decision-maker & hiring-manager records covering Economic Buyers, Hiring Managers for the positions in targetSearchTitles (${mappedRolesLabel}), Technical Leads, and Talent Gatekeepers.

STRICT PROVENANCE & CONTACT RULES:
1. companyContactNumber: Extract the official published company office/switchboard phone number (e.g. "+44 20 ...") ONLY if explicitly present in googleSearchGroundingText or serperXraySnippets; otherwise null. NEVER invent a phone number.
2. For EVERY real individual clearly identified in googleSearchGroundingText, serperXraySnippets, groundingSupportSnippets, or companiesHouseActiveOfficers for ${company.companyName}, extract their fullName, currentTitle, targetRoles (which role(s) from targetSearchTitles they hire/own), location, tenureAndBackgroundSignals, publicEmail (ONLY if explicitly published in snippets; otherwise null), contactNumber (direct or published contact number ONLY if explicitly present in snippets; otherwise null), rawSnippet quote, groundingSourceIndex into googleSearchGroundingSources (and sourceUrl), fromPublicSnippet = true, confidenceScore 78-96.
3. NEVER invent fake people, fake emails, or fake phone numbers. For any leadership/hiring manager seats not matched to a named person in search results, fill out target seats tailored to targetSearchTitles (e.g. "Target VP Engineering / Hiring Manager for Backend Software Engineer"), groundingSourceIndex = null, sourceUrl = null, publicEmail = null, contactNumber = null, rawSnippet = null, fromPublicSnippet = false, confidenceScore 42-60.
4. roleType MUST be one of: "Economic Buyer", "Hiring Manager", "Technical Lead", "Talent Gatekeeper".
5. contactAngle must be a crisp 1-2 sentence 360 BD pitch referencing ${company.companyName}'s context (${stackTerms.join(', ') || 'target niche'}).`,
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              companyContactNumber: { type: Type.STRING, nullable: true },
              decisionMakers: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fullName: { type: Type.STRING },
                    currentTitle: { type: Type.STRING },
                    roleType: { type: Type.STRING },
                    department: { type: Type.STRING },
                    targetRoles: { type: Type.STRING },
                    location: { type: Type.STRING },
                    tenureAndBackgroundSignals: { type: Type.STRING },
                    publicEmail: { type: Type.STRING, nullable: true },
                    contactNumber: { type: Type.STRING, nullable: true },
                    contactAngle: { type: Type.STRING },
                    confidenceScore: { type: Type.INTEGER },
                    groundingSourceIndex: { type: Type.INTEGER, nullable: true },
                    sourceUrl: { type: Type.STRING, nullable: true },
                    sourceTitle: { type: Type.STRING, nullable: true },
                    rawSnippet: { type: Type.STRING, nullable: true },
                    fromPublicSnippet: { type: Type.BOOLEAN },
                  },
                  required: [
                    'fullName',
                    'currentTitle',
                    'roleType',
                    'department',
                    'targetRoles',
                    'location',
                    'tenureAndBackgroundSignals',
                    'contactAngle',
                    'confidenceScore',
                    'fromPublicSnippet',
                  ],
                },
              },
            },
            required: ['decisionMakers'],
          },
          maxOutputTokens: 4096,
        });
      } catch (structErr) {
        console.warn('[market-map/decision-maker-xray] Structured extraction fallback used:', structErr);
      }

      const parsedXray = safeParseJson<StructuredXrayResponse | ExtractedItem[]>(structuredText, {
        decisionMakers: [],
      });
      const extractedItems: ExtractedItem[] = Array.isArray(parsedXray)
        ? parsedXray
        : Array.isArray(parsedXray.decisionMakers)
        ? parsedXray.decisionMakers
        : [];
      const snippetTextForPhone = [
        groundingNotes,
        ...serperOrganic.map((s) => `${s.title} ${s.snippet}`),
      ].join(' ');
      const regexPhoneMatch = snippetTextForPhone.match(
        /(?:\+44\s?(?:\(0\)\s?)?|0(?:20|1\d{2,3}|3\d{2}|800|808|845|7\d{3})|\+27\s?(?:\(0\)\s?)?)(?:[\s-]?\d){6,10}/
      );
      const companyContactNumber =
        (!Array.isArray(parsedXray) && typeof parsedXray.companyContactNumber === 'string'
          ? parsedXray.companyContactNumber.trim()
          : '') ||
        websiteContacts.phones[0] ||
        (regexPhoneMatch ? regexPhoneMatch[0].trim() : '') ||
        company.companyPhone ||
        null;

      const allowedSourceUris = new Set<string>(groundingSources.map((g) => g.uri));

      const serperFallbackItems: ExtractedItem[] = serperOrganic
        .filter((o) => /linkedin\.com\/in\//i.test(o.link))
        .slice(0, 6)
        .map((o) => {
          const cleanTitleStr = o.title.replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
          const parts = cleanTitleStr.split(/\s+[-–—]\s+/);
          const fullName = (parts[0] || cleanTitleStr).trim();
          const currentTitle = parts.slice(1).join(' — ').trim() || 'Engineering / Hiring Leader';
          const srcIdx = groundingSources.findIndex((s) => s.uri === o.link);
          return {
            fullName,
            currentTitle,
            roleType: sanitizeRoleType(currentTitle),
            department: /talent|recruit|people/i.test(currentTitle)
              ? 'Talent Acquisition'
              : 'Engineering',
            targetRoles: mappedRolesLabel,
            location: company.region,
            tenureAndBackgroundSignals:
              o.snippet || `Indexed LinkedIn profile for ${company.companyName}.`,
            contactAngle: company.headhuntingAngle,
            confidenceScore: 86,
            groundingSourceIndex: srcIdx >= 0 ? srcIdx : null,
            sourceUrl: o.link,
            sourceTitle: o.title,
            rawSnippet: o.snippet || o.title,
            fromPublicSnippet: true,
          };
        });

      const chFallbackItems: ExtractedItem[] = chOfficers.slice(0, 4).map((off) => {
        const cleanOfficerName = formatOfficerName(off.name);
        return {
          fullName: cleanOfficerName,
          currentTitle: `Statutory ${off.role}`,
          roleType: 'Economic Buyer',
          department: 'Executive Board',
          targetRoles: mappedRolesLabel,
          location: company.region,
          tenureAndBackgroundSignals: off.appointedOn
            ? `Active UK Companies House officer appointed ${off.appointedOn}.`
            : 'Active UK Companies House statutory officer.',
          contactAngle: company.headhuntingAngle,
          confidenceScore: 90,
          groundingSourceIndex: groundingSources.findIndex((s) => s.channel === 'company_registry'),
          rawSnippet: `${cleanOfficerName} — ${off.role}`,
          fromPublicSnippet: true,
        };
      });

      const defaultSeatItems: ExtractedItem[] = (
        companyDms.length > 0 ? companyDms : defaultDecisionMakers()
      ).map((dm) => ({
        fullName: dm.personName?.trim() || `Target ${dm.roleTitle}`,
        currentTitle: dm.roleTitle,
        roleType: sanitizeRoleType(`${dm.decisionMakerType} ${dm.roleTitle}`),
        department: dm.department,
        targetRoles: mappedRolesLabel,
        location: company.region,
        tenureAndBackgroundSignals: `Target senior leadership seat overseeing ${
          companyTechStack.slice(0, 3).join(', ') || 'engineering delivery'
        } in ${company.region || (isZa ? 'South Africa' : 'UK')}.`,
        contactAngle: company.headhuntingAngle || '',
        confidenceScore: 48,
        groundingSourceIndex: null,
        sourceUrl: null,
        sourceTitle: null,
        rawSnippet: null,
        fromPublicSnippet: false,
      }));

      // Fallback baseline if structured parse returned empty (combine any real officers/serper + hiring seats)
      const combinedDiscovered: ExtractedItem[] =
        extractedItems.length > 0
          ? extractedItems
          : serperFallbackItems.length > 0 || chFallbackItems.length > 0
          ? [...serperFallbackItems, ...chFallbackItems]
          : defaultSeatItems;
      const hasNamedInXray = combinedDiscovered.some(
        (d) =>
          Boolean(d.fullName) &&
          !/^(?:target|hiring team|unknown|unidentified)\b/i.test((d.fullName || '').trim())
      );
      const sourceItems: ExtractedItem[] = hasNamedInXray
        ? combinedDiscovered.filter(
            (d) =>
              !/^(?:target|hiring team|unknown|unidentified)\b/i.test((d.fullName || '').trim())
          )
        : combinedDiscovered;

      const normalizedRecords = sourceItems.slice(0, 10).map((item, idx) => {
        const fullName = (
          item.fullName || `Target ${companyDms[idx]?.roleTitle || 'Engineering Leader'}`
        ).trim();
        const currentTitle = (
          item.currentTitle ||
          companyDms[idx]?.roleTitle ||
          'Engineering Leadership'
        ).trim();

        const indexedSource =
          typeof item.groundingSourceIndex === 'number' &&
          item.groundingSourceIndex >= 0 &&
          item.groundingSourceIndex < groundingSources.length
            ? groundingSources[item.groundingSourceIndex]
            : null;

        const rawCandidateUrl = sanitizeHttpUrl(item.sourceUrl);
        const matchedSiteLinkedIn = matchLinkedInUrlForPerson(
          fullName,
          websiteContacts.linkedInUrls
        );
        const verifiedSourceUrl =
          indexedSource?.uri ||
          (rawCandidateUrl && allowedSourceUris.has(rawCandidateUrl) ? rawCandidateUrl : null) ||
          matchedSiteLinkedIn;

        const fromSnippet = Boolean(
          (item.fromPublicSnippet && (verifiedSourceUrl || item.rawSnippet)) ||
            matchedSiteLinkedIn
        );

        const cleanPublicEmail =
          (typeof item.publicEmail === 'string' &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.publicEmail.trim())
            ? item.publicEmail.trim()
            : '') || matchPublicEmailForPerson(fullName, websiteContacts.emails);
        const computedEmail = cleanPublicEmail || inferServerEmail(fullName);

        const directPhone =
          typeof item.contactNumber === 'string' && /[0-9]{6,}/.test(item.contactNumber)
            ? item.contactNumber.trim()
            : '';
        const resolvedPhone = directPhone || companyContactNumber || '';
        const phoneProvenance: 'snippet' | 'inferred' = directPhone || companyContactNumber ? 'snippet' : 'inferred';

        const individualQuery = `site:linkedin.com/in "${cleanCompany}" "${
          fromSnippet ? fullName : currentTitle
        }"${locClause}`;

        return {
          id: `dm-${company.normalizedKey}-${idx + 1}-${Date.now()}`,
          fullName,
          currentTitle,
          roleType: sanitizeRoleType(item.roleType || currentTitle),
          department: (item.department || 'Engineering').trim(),
          targetRoles: (item.targetRoles || mappedRolesLabel).trim(),
          location: (item.location || company.region || (isZa ? 'South Africa' : 'UK')).trim(),
          tenureAndBackgroundSignals: (
            item.tenureAndBackgroundSignals ||
            `Target leadership profile overseeing ${companyTechStack.slice(0, 3).join(', ') || 'software delivery'} in ${company.region || (isZa ? 'South Africa' : 'UK')}.`
          ).trim(),
          inferredEmail: computedEmail,
          contactNumber: resolvedPhone,
          contactAngle: (
            item.contactAngle ||
            company.headhuntingAngle ||
            `Open with a concise 360 market note on ${company.companyName}'s ${companyTechStack.slice(0, 3).join(' / ') || 'engineering'} footprint and present 2 passive ${targetTitles[0] || 'Senior Engineer'} profiles.`
          ).trim(),
          outreachStatus: 'Not Contacted' as const,
          notes: '',
          confidenceScore: Math.max(
            25,
            Math.min(99, Number(item.confidenceScore) || (fromSnippet ? 84 : 50))
          ),
          sourceUrl: verifiedSourceUrl,
          sourceTitle:
            indexedSource?.title ||
            item.sourceTitle ||
            (verifiedSourceUrl ? `${fullName} — Google Search Source` : null),
          sourceChannel: indexedSource?.channel || null,
          rawSnippet: item.rawSnippet || null,
          xrayQueryUsed: individualQuery,
          xraySearchUrl: `https://www.google.com/search?q=${encodeURIComponent(individualQuery)}`,
          isClientDnp: false,
          provenance: {
            fullNameAndTitle: fromSnippet ? ('snippet' as const) : ('inferred' as const),
            locationAndSignals: fromSnippet ? ('snippet' as const) : ('inferred' as const),
            inferredEmail: cleanPublicEmail ? ('snippet' as const) : ('inferred' as const),
            contactNumber: phoneProvenance,
            contactAngle: 'inferred' as const,
          },
        };
      });

      return res.json({
        companyKey: company.normalizedKey,
        companyName: company.companyName,
        provider,
        providerLabel,
        executedAtUtc: new Date().toISOString(),
        companyContactNumber,
        primaryXrayQuery,
        primaryXrayUrl,
        secondaryXrayQuery,
        secondaryXrayUrl,
        groundingSources: groundingSources.slice(0, 12),
        companyOutreachNotes: '',
        preferredChannel: 'Email',
        decisionMakers: normalizedRecords,
      });
    } catch (err) {
      console.error('[market-map/decision-maker-xray] Error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Decision-maker Search Grounding extraction failed.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/market-map/enrich-live — Coordinated 4-Channel Live Enrichment
  // Channels: A (Serper X-Ray), B (Companies House / CIPC Registry),
  //           C (Adzuna Live Jobs), D (Gemini Live Web & X-Ray Grounding)
  // --------------------------------------------------------------------------
  app.post('/api/market-map/enrich-live', async (req, res) => {
    try {
      const {
        country = 'UK',
        company,
        targetTitles = [],
        skills = [],
        roleSkillMatrix = [],
        fastMode = false,
      } = (req.body || {}) as {
        country?: MarketCountry;
        company?: SweepCompanyPayload;
        targetTitles?: string[];
        skills?: string[];
        roleSkillMatrix?: RoleCriterionPayload[];
        fastMode?: boolean;
      };

      if (!company?.companyName || typeof company.companyName !== 'string') {
        return res.status(400).json({ error: 'Company context is required for live enrichment.' });
      }

      const companyTechStack = Array.isArray(company.coreTechStack) ? company.coreTechStack : [];
      const companyJobTitles = Array.isArray(company.exactJobTitlesFound)
        ? company.exactJobTitlesFound
        : [];
      const companyDms = Array.isArray(company.decisionMakers) ? company.decisionMakers : [];
      const companyOpenRoleCount = Number(company.openRoleCount) || 0;
      const companyCompType: 'ANNUAL' | 'DAY_RATE' =
        company.compType === 'DAY_RATE' ? 'DAY_RATE' : 'ANNUAL';

      const isZa = country === 'ZA';
      const ai = getGemini();
      const headerSerper = (req.header('x-serper-api-key') || '').trim();
      const serperKey = (process.env.SERPER_API_KEY?.trim() || headerSerper || '').trim();
      const chKey = process.env.COMPANIES_HOUSE_API_KEY?.trim() || '';
      const adzunaId = process.env.ADZUNA_APP_ID?.trim() || '';
      const adzunaKey = process.env.ADZUNA_APP_KEY?.trim() || '';

      const cleanCompany = company.companyName.replace(/"/g, '').trim();
      const normalizedKey = company.normalizedKey || normalizeCompanyKey(cleanCompany);
      const regLower = (company.region || '').toLowerCase();
      const isAllRegion =
        !company.region ||
        regLower.includes('all uk') ||
        regLower.includes('all south africa');
      const locClause = !isAllRegion
        ? ` "${company.region.split('/')[0].trim()}"`
        : isZa
        ? ' "South Africa"'
        : ' "UK"';

      const activeRoleCriteria = filterActiveRoleCriteria(roleSkillMatrix, targetTitles);
      const isTalentOrOnboardingMap =
        targetTitles.some((t) =>
          /\b(recruiter|talent|sourcer|onboarding|recops|delivery manager|people)\b/i.test(t)
        ) ||
        activeRoleCriteria.some((r) =>
          /\b(recruiter|talent|sourcer|onboarding|recops|delivery manager|people)\b/i.test(
            r.roleTitle
          )
        );

      const stackTerms = (
        companyTechStack.length > 0 ? companyTechStack : skills
      )
        .map((s) => String(s || '').replace(/"/g, '').trim())
        .filter(Boolean)
        .slice(0, 3);
      const stackClause =
        stackTerms.length > 0 ? ` (${stackTerms.map((s) => `"${s}"`).join(' OR ')})` : '';

      const primaryXrayQuery = isTalentOrOnboardingMap
        ? `site:linkedin.com/in "${cleanCompany}" ("Head of Talent Acquisition" OR "VP People" OR "Director of Talent" OR "Head of People Operations" OR "Head of Recruitment Operations" OR "CTO" OR "VP Engineering")${locClause}`
        : `site:linkedin.com/in "${cleanCompany}" ("CTO" OR "VP Engineering" OR "VP of Engineering" OR "Head of Engineering" OR "Engineering Manager" OR "Head of Talent")${locClause}`;
      const secondaryXrayQuery = `site:linkedin.com/in "${cleanCompany}" (${
        isTalentOrOnboardingMap
          ? '"Talent Delivery Manager" OR "Head of IT" OR "People Operations Lead" OR "Engineering Manager"'
          : '"Head of Platform" OR "Head of Backend" OR "Principal Engineer" OR "Tech Lead"'
      })${stackClause}${locClause}`;
      const companyStackQuery = `"${cleanCompany}" (${
        stackTerms.length > 0
          ? stackTerms.map((s) => `"${s}"`).join(' OR ')
          : '"engineering" OR "tech stack" OR "careers"'
      })${locClause}`;

      const primaryXrayUrl = `https://www.google.com/search?q=${encodeURIComponent(primaryXrayQuery)}`;
      const secondaryXrayUrl = `https://www.google.com/search?q=${encodeURIComponent(secondaryXrayQuery)}`;

      const sanitizeHttpUrl = (val: unknown): string | null => {
        if (typeof val !== 'string' || !val.trim()) return null;
        try {
          const parsed = new URL(val.trim());
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.toString();
          }
          return null;
        } catch {
          return null;
        }
      };

      type ChannelId = 'gemini_grounding' | 'serper_xray' | 'company_registry' | 'adzuna_jobs';
      type ChannelState = 'live' | 'fallback_grounding' | 'unconfigured' | 'no_results';

      interface ChannelStatusPayload {
        channel: ChannelId;
        label: string;
        status: ChannelState;
        detail: string;
        itemCount?: number;
      }

      interface SourceEntry {
        uri: string;
        title: string;
        channel: ChannelId;
      }

      // ----------------------------------------------------------------------
      // Channel A: Serper Google X-Ray
      // ----------------------------------------------------------------------
      const channelAPromise = (async () => {
        if (!serperKey) {
          return {
            status: {
              channel: 'serper_xray' as const,
              label: 'Serper X-Ray',
              status: 'unconfigured' as const,
              detail: 'Optional SERPER_API_KEY not configured',
            },
            organic: [] as Array<{ title: string; link: string; snippet: string; date?: string }>,
          };
        }

        const runSerperQuery = async (q: string, num: number) => {
          const resp = await fetch('https://google.serper.dev/search', {
            method: 'POST',
            headers: {
              'X-API-KEY': serperKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              q,
              gl: isZa ? 'za' : 'uk',
              hl: 'en',
              num,
            }),
            signal: AbortSignal.timeout(8500),
          });
          if (!resp.ok) {
            throw new Error(`Serper HTTP ${resp.status}`);
          }
          return (await resp.json()) as {
            organic?: Array<{
              title?: string;
              link?: string;
              snippet?: string;
              date?: string;
            }>;
          };
        };

        try {
          const safeDom = isPublicWebsiteDomainSafe(company.domain);
          const companyContactQuery = `"${cleanCompany}" (${
            safeDom ? `site:${safeDom} OR ` : ''
          }"leadership" OR "team" OR "founders" OR "CTO" OR "Head of Engineering" OR "contact" OR "phone" OR "+44" OR "+27")`;
          const [leadRes, secondaryRes, contactRes, stackRes] = await Promise.allSettled([
            runSerperQuery(primaryXrayQuery, 10),
            runSerperQuery(secondaryXrayQuery, 6),
            runSerperQuery(companyContactQuery, 6),
            runSerperQuery(companyStackQuery, 5),
          ]);

          const seen = new Set<string>();
          const organic: Array<{ title: string; link: string; snippet: string; date?: string }> =
            [];

          for (const settled of [leadRes, secondaryRes, contactRes, stackRes]) {
            if (settled.status !== 'fulfilled') continue;
            for (const item of settled.value.organic || []) {
              const link = sanitizeHttpUrl(item.link);
              if (!link || seen.has(link)) continue;
              seen.add(link);
              organic.push({
                title: (item.title || cleanCompany).trim(),
                link,
                snippet: (item.snippet || '').trim(),
                date: item.date,
              });
            }
          }

          const anyFulfilled =
            leadRes.status === 'fulfilled' ||
            secondaryRes.status === 'fulfilled' ||
            contactRes.status === 'fulfilled' ||
            stackRes.status === 'fulfilled';
          if (!anyFulfilled) {
            return {
              status: {
                channel: 'serper_xray' as const,
                label: 'Serper X-Ray',
                status: 'no_results' as const,
                detail: 'Serper unavailable — used Gemini Grounding',
                itemCount: 0,
              },
              organic: [],
            };
          }

          return {
            status: {
              channel: 'serper_xray' as const,
              label: 'Serper X-Ray',
              status: organic.length > 0 ? ('live' as const) : ('no_results' as const),
              detail:
                organic.length > 0
                  ? `${organic.length} Google X-Ray results`
                  : '0 public X-Ray hits',
              itemCount: organic.length,
            },
            organic,
          };
        } catch {
          return {
            status: {
              channel: 'serper_xray' as const,
              label: 'Serper X-Ray',
              status: 'no_results' as const,
              detail: 'Serper skipped — used Gemini Grounding',
              itemCount: 0,
            },
            organic: [],
          };
        }
      })();

      // ----------------------------------------------------------------------
      // Channel B: Official Company Registry (Companies House API or Grounding)
      // ----------------------------------------------------------------------
      const channelBPromise = (async () => {
        interface RegistryOfficer {
          name: string;
          role: string;
          appointedOn: string | null;
        }
        interface RegistryData {
          companyNumber: string | null;
          companyName: string | null;
          companyStatus: string | null;
          dateOfCreation: string | null;
          sicCodes: string[];
          registeredOfficeAddress: string | null;
          locality: string | null;
          registryUrl: string | null;
          provider: 'companies_house_api' | 'google_search_grounding';
          officers: RegistryOfficer[];
          groundingNotes: string;
          sources: SourceEntry[];
        }

        const defaultRegistryUrl = isZa
          ? `https://www.google.com/search?q=${encodeURIComponent(
              `"${cleanCompany}" site:cipc.co.za OR site:bizportal.gov.za`
            )}`
          : `https://find-and-update.company-information.service.gov.uk/search?q=${encodeURIComponent(
              cleanCompany
            )}`;

        // Path 1: Direct UK Companies House REST API when key is present
        if (!isZa && chKey) {
          try {
            const authHeader = Buffer.from(`${chKey}:`).toString('base64');
            let companyNumber = (company.companyNumber || '').trim();
            let matchedName: string | null = null;
            let matchedStatus: string | null = null;
            let matchedCreated: string | null = null;
            let matchedSics: string[] = [];
            let matchedAddress: string | null = null;
            let matchedLocality: string | null = null;

            if (!companyNumber) {
              const sRes = await fetch(
                `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(
                  cleanCompany
                )}&items_per_page=8`,
                {
                  headers: { Authorization: `Basic ${authHeader}` },
                  signal: AbortSignal.timeout(6500),
                }
              );
              if (sRes.ok) {
                const sJson = (await sRes.json()) as {
                  items?: Array<{
                    company_number?: string;
                    title?: string;
                    company_status?: string;
                    date_of_creation?: string;
                    sic_codes?: string[];
                    address_snippet?: string;
                    address?: { locality?: string };
                  }>;
                };
                const items = sJson.items || [];
                const active = items.filter((i) => i.company_status === 'active');
                const pool = active.length > 0 ? active : items;
                const cleanNeedle = normalizeCompanyKey(cleanCompany).replace(/-/g, ' ');
                const hit =
                  pool.find((i) => {
                    const norm = normalizeCompanyKey(i.title || '').replace(/-/g, ' ');
                    return (
                      norm === cleanNeedle ||
                      norm.startsWith(`${cleanNeedle} `) ||
                      (i.title || '').toLowerCase().includes(cleanCompany.toLowerCase())
                    );
                  }) || pool[0];

                if (hit?.company_number) {
                  companyNumber = hit.company_number;
                  matchedName = hit.title || null;
                  matchedStatus = hit.company_status || null;
                  matchedCreated = hit.date_of_creation || null;
                  matchedSics = hit.sic_codes || [];
                  matchedAddress = hit.address_snippet || null;
                  matchedLocality = hit.address?.locality || null;
                }
              }
            }

            if (companyNumber) {
              const [profRes, offRes] = await Promise.allSettled([
                fetch(
                  `https://api.company-information.service.gov.uk/company/${encodeURIComponent(
                    companyNumber
                  )}`,
                  {
                    headers: { Authorization: `Basic ${authHeader}` },
                    signal: AbortSignal.timeout(6500),
                  }
                ),
                fetch(
                  `https://api.company-information.service.gov.uk/company/${encodeURIComponent(
                    companyNumber
                  )}/officers?items_per_page=12`,
                  {
                    headers: { Authorization: `Basic ${authHeader}` },
                    signal: AbortSignal.timeout(6500),
                  }
                ),
              ]);

              if (profRes.status === 'fulfilled' && profRes.value.ok) {
                const pJson = (await profRes.value.json()) as {
                  company_name?: string;
                  company_status?: string;
                  date_of_creation?: string;
                  sic_codes?: string[];
                  registered_office_address?: {
                    address_line_1?: string;
                    address_line_2?: string;
                    locality?: string;
                    region?: string;
                    postal_code?: string;
                    country?: string;
                  };
                };
                matchedName = pJson.company_name || matchedName;
                matchedStatus = pJson.company_status || matchedStatus;
                matchedCreated = pJson.date_of_creation || matchedCreated;
                if (Array.isArray(pJson.sic_codes) && pJson.sic_codes.length > 0) {
                  matchedSics = pJson.sic_codes;
                }
                const addr = pJson.registered_office_address;
                if (addr) {
                  const parts = [
                    addr.address_line_1,
                    addr.address_line_2,
                    addr.locality,
                    addr.region,
                    addr.postal_code,
                  ]
                    .map((x) => (x || '').trim())
                    .filter(Boolean);
                  if (parts.length > 0) matchedAddress = parts.join(', ');
                  matchedLocality = addr.locality || addr.region || matchedLocality;
                }
              }

              let officers: RegistryOfficer[] = [];
              if (offRes.status === 'fulfilled' && offRes.value.ok) {
                const oJson = (await offRes.value.json()) as {
                  items?: Array<{
                    name?: string;
                    officer_role?: string;
                    appointed_on?: string;
                    resigned_on?: string;
                  }>;
                };
                officers = (oJson.items || [])
                  .filter((o) => !o.resigned_on && o.name && !isCorporateOfficerName(o.name))
                  .slice(0, 10)
                  .map((o) => ({
                    name: formatOfficerName(o.name || ''),
                    role: (o.officer_role || 'director').replace(/-/g, ' '),
                    appointedOn: o.appointed_on || null,
                  }));
              }

              const registryUrl = `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(
                companyNumber
              )}`;

              return {
                status: {
                  channel: 'company_registry' as const,
                  label: 'Companies House / Registry',
                  status: 'live' as const,
                  detail: `#${companyNumber} · ${officers.length} active officers`,
                  itemCount: officers.length,
                },
                data: {
                  companyNumber,
                  companyName: matchedName,
                  companyStatus: matchedStatus,
                  dateOfCreation: matchedCreated,
                  sicCodes: matchedSics,
                  registeredOfficeAddress: matchedAddress,
                  locality: matchedLocality,
                  registryUrl,
                  provider: 'companies_house_api' as const,
                  officers,
                  groundingNotes: '',
                  sources: [
                    {
                      uri: registryUrl,
                      title: `UK Companies House #${companyNumber}${
                        matchedName ? ` — ${matchedName}` : ''
                      }`,
                      channel: 'company_registry' as const,
                    },
                  ],
                } satisfies RegistryData,
              };
            }
          } catch {
            // Fall through to Google Search Grounding public registry fallback silently
          }
        }

        // Path 2: Google Search Grounding for public Companies House / CIPC registry records (skipped in fastMode bulk export)
        if (ai && !fastMode) {
          try {
            const regPrompt = isZa
              ? `Search CIPC / BizPortal and official South African corporate registry listings for "${cleanCompany}" (${company.domain}). Provide: (1) Registration / Enterprise Number if publicly indexed, (2) Status (e.g. In Business), (3) Registration Date, (4) Registered office city in South Africa, and (5) Any publicly listed Directors / Executives.`
              : `Search site:find-and-update.company-information.service.gov.uk for "${cleanCompany}". Provide: (1) Exact UK Companies House Company Number, (2) Company Status (e.g. Active), (3) Incorporation Date, (4) SIC Codes, (5) Registered Office Address, and (6) Active Statutory Directors / Officers listed on Companies House.`;

            const regRes = await withTimeout(
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: regPrompt,
                config: {
                  tools: [{ googleSearch: {} }],
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              }),
              24000,
              'registry-grounding'
            );

            const regText = regRes.text || '';
            const regChunks = regRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            const regSources: SourceEntry[] = [];
            const seenReg = new Set<string>();
            for (const ch of regChunks) {
              const uri = sanitizeHttpUrl(ch?.web?.uri);
              if (uri && !seenReg.has(uri)) {
                seenReg.add(uri);
                regSources.push({
                  uri,
                  title: (ch?.web?.title || uri).trim(),
                  channel: 'company_registry',
                });
              }
            }

            const preferredRegUrl =
              regSources.find((s) =>
                isZa
                  ? /cipc|bizportal/i.test(s.uri)
                  : /find-and-update\.company-information\.service\.gov\.uk/i.test(s.uri)
              )?.uri ||
              regSources[0]?.uri ||
              defaultRegistryUrl;

            const numMatch =
              regText.match(/\b([A-Z]{2}\d{6}|\d{8})\b/) ||
              preferredRegUrl.match(/\/company\/([A-Z0-9]{6,10})/i);

            return {
              status: {
                channel: 'company_registry' as const,
                label: 'Companies House / Registry',
                status: 'fallback_grounding' as const,
                detail: isZa
                  ? 'CIPC / BizPortal Public Grounding'
                  : numMatch?.[1]
                  ? `Public Registry Grounding (#${numMatch[1]})`
                  : 'Companies House Public Grounding',
                itemCount: regSources.length,
              },
              data: {
                companyNumber: numMatch?.[1] || company.companyNumber || null,
                companyName: company.companyName,
                companyStatus: null,
                dateOfCreation: null,
                sicCodes: [],
                registeredOfficeAddress: null,
                locality: company.region || null,
                registryUrl: preferredRegUrl,
                provider: 'google_search_grounding' as const,
                officers: [],
                groundingNotes: regText.slice(0, 3500),
                sources:
                  regSources.length > 0
                    ? regSources
                    : [
                        {
                          uri: defaultRegistryUrl,
                          title: isZa
                            ? `${cleanCompany} — CIPC / BizPortal Search`
                            : `${cleanCompany} — UK Companies House Search`,
                          channel: 'company_registry' as const,
                        },
                      ],
              } satisfies RegistryData,
            };
          } catch {
            // Silent fallback to clickable lookup link
          }
        }

        return {
          status: {
            channel: 'company_registry' as const,
            label: 'Companies House / Registry',
            status: 'unconfigured' as const,
            detail: 'Direct registry lookup link ready',
          },
          data: {
            companyNumber: company.companyNumber || null,
            companyName: company.companyName,
            companyStatus: null,
            dateOfCreation: null,
            sicCodes: [],
            registeredOfficeAddress: null,
            locality: company.region || null,
            registryUrl: defaultRegistryUrl,
            provider: 'google_search_grounding' as const,
            officers: [],
            groundingNotes: '',
            sources: [
              {
                uri: defaultRegistryUrl,
                title: isZa
                  ? `${cleanCompany} — CIPC / BizPortal Search`
                  : `${cleanCompany} — UK Companies House Search`,
                channel: 'company_registry' as const,
              },
            ],
          } satisfies RegistryData,
        };
      })();

      // ----------------------------------------------------------------------
      // Channel C: Live Job Boards (Adzuna UK / ZA)
      // ----------------------------------------------------------------------
      const channelCPromise = (async () => {
        interface AdzunaListing {
          title: string;
          location: string;
          postedAt: string | null;
          salaryLabel: string | null;
          url: string;
          applyUrl?: string | null;
          descriptionPlain?: string | null;
          descriptionSummary?: string | null;
          sections?: JobDescriptionSections;
        }
        if (!adzunaId || !adzunaKey) {
          return {
            status: {
              channel: 'adzuna_jobs' as const,
              label: 'Adzuna Jobs',
              status: 'unconfigured' as const,
              detail: 'Optional Adzuna API keys not set',
            },
            listings: [] as AdzunaListing[],
            salaryMin: null as number | null,
            salaryMax: null as number | null,
            compType: companyCompType,
            daysOpen: company.daysOpen ?? null,
            sources: [] as SourceEntry[],
          };
        }

        try {
          const adzunaCountry = isZa ? 'za' : 'gb';
          const url = `https://api.adzuna.com/v1/api/jobs/${adzunaCountry}/search/1?app_id=${encodeURIComponent(
            adzunaId
          )}&app_key=${encodeURIComponent(adzunaKey)}&results_per_page=30&what=${encodeURIComponent(
            cleanCompany
          )}`;
          const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (!resp.ok) {
            throw new Error(`Adzuna HTTP ${resp.status}`);
          }
          const json = (await resp.json()) as {
            results?: Array<{
              title?: string;
              created?: string;
              redirect_url?: string;
              salary_min?: number;
              salary_max?: number;
              description?: string;
              company?: { display_name?: string };
              location?: { display_name?: string };
            }>;
          };

          const cleanLower = cleanCompany.toLowerCase();
          const matched = (json.results || []).filter((j) => {
            const cName = (j.company?.display_name || '').trim();
            if (!cName) return false;
            const cKey = normalizeCompanyKey(cName);
            return (
              cKey === normalizedKey ||
              cName.toLowerCase().includes(cleanLower) ||
              cleanLower.includes(cName.toLowerCase())
            );
          });

          const salaries: number[] = [];
          let oldestMs = Date.now();
          const listings: AdzunaListing[] = [];
          const sources: SourceEntry[] = [];
          const sym = isZa ? 'R' : '£';
          const dayThreshold = isZa ? 18000 : 2500;

          for (const job of matched.slice(0, 12)) {
            const jobUrl = sanitizeHttpUrl(job.redirect_url);
            if (!jobUrl) continue;
            const sMin = typeof job.salary_min === 'number' && job.salary_min > 0 ? Math.round(job.salary_min) : null;
            const sMax = typeof job.salary_max === 'number' && job.salary_max > 0 ? Math.round(job.salary_max) : null;
            if (sMin) salaries.push(sMin);
            if (sMax) salaries.push(sMax);
            if (job.created) {
              const ms = new Date(job.created).getTime();
              if (!Number.isNaN(ms) && ms < oldestMs) oldestMs = ms;
            }
            const salaryLabel =
              sMin && sMax
                ? sMin === sMax
                  ? `${sym}${sMin.toLocaleString()}`
                  : `${sym}${sMin.toLocaleString()}–${sym}${sMax.toLocaleString()}`
                : sMin
                ? `${sym}${sMin.toLocaleString()}+`
                : sMax
                ? `Up to ${sym}${sMax.toLocaleString()}`
                : null;

            const cleanJobTitle = (job.title || 'Open Role').trim();
            const cleanJobLoc = (job.location?.display_name || company.region || (isZa ? 'South Africa' : 'UK')).trim();
            const formattedDesc = normalizeJobDescription(job.description, {
              title: cleanJobTitle,
              companyName: cleanCompany,
              location: cleanJobLoc,
              salaryRange: salaryLabel,
              techStack: companyTechStack,
            });

            listings.push({
              title: cleanJobTitle,
              location: cleanJobLoc,
              postedAt: job.created ? job.created.slice(0, 10) : null,
              salaryLabel,
              url: jobUrl,
              applyUrl: jobUrl,
              descriptionPlain: formattedDesc.descriptionPlain,
              descriptionSummary: formattedDesc.descriptionSummary,
              sections: formattedDesc.sections,
            });
            sources.push({
              uri: jobUrl,
              title: `${cleanJobTitle} — Adzuna ${isZa ? 'ZA' : 'UK'}`,
              channel: 'adzuna_jobs',
            });
          }

          salaries.sort((a, b) => a - b);
          const salaryMin = salaries.length > 0 ? salaries[0] : null;
          const salaryMax = salaries.length > 0 ? salaries[salaries.length - 1] : null;
          const compType: 'ANNUAL' | 'DAY_RATE' =
            salaryMax !== null && salaryMax < dayThreshold ? 'DAY_RATE' : 'ANNUAL';
          const daysOpen =
            listings.length > 0
              ? Math.max(1, Math.round((Date.now() - oldestMs) / (1000 * 60 * 60 * 24)))
              : company.daysOpen;

          return {
            status: {
              channel: 'adzuna_jobs' as const,
              label: 'Adzuna Jobs',
              status: listings.length > 0 ? ('live' as const) : ('no_results' as const),
              detail:
                listings.length > 0
                  ? `${listings.length} live ${isZa ? 'SA' : 'UK'} postings`
                  : '0 matching postings found',
              itemCount: listings.length,
            },
            listings,
            salaryMin,
            salaryMax,
            compType,
            daysOpen,
            sources,
          };
        } catch {
          return {
            status: {
              channel: 'adzuna_jobs' as const,
              label: 'Adzuna Jobs',
              status: 'no_results' as const,
              detail: 'Adzuna unreachable — skipped',
              itemCount: 0,
            },
            listings: [],
            salaryMin: null,
            salaryMax: null,
            compType: companyCompType,
            daysOpen: company.daysOpen ?? null,
            sources: [],
          };
        }
      })();

      // ----------------------------------------------------------------------
      // Channel D: Gemini Live Web & X-Ray Grounding (deferred/capped in fastMode)
      // ----------------------------------------------------------------------
      const runChannelD = async (timeoutMs: number, preferredModel: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite') => {
        if (!ai) {
          return {
            status: {
              channel: 'gemini_grounding' as const,
              label: 'Gemini Search Grounding',
              status: 'unconfigured' as const,
              detail: 'GEMINI_API_KEY not configured',
            },
            groundingNotes: '',
            sources: [] as SourceEntry[],
            supportSnippets: [] as Array<{ text: string; sourceIndices: number[] }>,
          };
        }

        const groundingPrompt = `Search public web sources, LinkedIn profile snippets, company leadership/about/contact pages, engineering blogs, and recent news for "${company.companyName}" (${company.domain || ''}) in ${company.region || (isZa ? 'South Africa' : 'UK')}.
Gather verifiable intelligence on:
1) Recent hiring news, expansion, funding rounds, or product launches.
2) Senior leadership & hiring decision-makers relevant to ${targetTitles.slice(0, 6).join(', ') || 'Engineering & Talent'} (${isTalentOrOnboardingMap ? 'VP People / Chief People Officer, Head of Talent Acquisition, Head of People Ops / RecOps, CTO / VP Engineering' : 'CTO, VP Engineering, Head of Engineering, Engineering Manager, Head of Talent Acquisition'}) — include Full Name, Exact Current Title, City/Location, any public email or phone number, and snippet background.
3) Core tech stack & operational tooling signals.
4) Official website domain, published corporate contact phone / office switchboard number, and standard corporate email format (e.g. first.last@${company.domain || 'company.co.uk'}).
Only report individuals, emails, and phone numbers supported by search results.`;

        const runGround = async (model: string) =>
          withTimeout(
            ai.models.generateContent({
              model,
              contents: groundingPrompt,
              config: {
                tools: [{ googleSearch: {} }],
                thinkingConfig: {
                  thinkingLevel:
                    model === 'gemini-3.5-flash-lite'
                      ? ThinkingLevel.MINIMAL
                      : ThinkingLevel.LOW,
                },
              },
            }),
            timeoutMs,
            `enrich-${model}`
          );

        try {
          let gRes;
          try {
            gRes = await runGround(preferredModel);
          } catch (err1) {
            if (!isRetryableGeminiError(err1)) throw err1;
            await new Promise((r) => setTimeout(r, 350));
            gRes = await runGround('gemini-3.5-flash-lite');
          }

          const groundingNotes = gRes.text || '';
          const meta = gRes.candidates?.[0]?.groundingMetadata;
          const chunks = meta?.groundingChunks || [];
          const sources: SourceEntry[] = [];
          const seenUris = new Set<string>();

          for (const ch of chunks) {
            const uri = sanitizeHttpUrl(ch?.web?.uri);
            if (uri && !seenUris.has(uri)) {
              seenUris.add(uri);
              sources.push({
                uri,
                title: (ch?.web?.title || uri).trim(),
                channel: 'gemini_grounding',
              });
            }
          }

          const supportSnippets: Array<{ text: string; sourceIndices: number[] }> = [];
          for (const sup of meta?.groundingSupports || []) {
            const segText = sup?.segment?.text?.trim();
            const indices = Array.isArray(sup?.groundingChunkIndices)
              ? sup.groundingChunkIndices.filter((n): n is number => typeof n === 'number')
              : [];
            if (segText && indices.length > 0) {
              supportSnippets.push({ text: segText, sourceIndices: indices });
            }
          }

          return {
            status: {
              channel: 'gemini_grounding' as const,
              label: 'Gemini Search Grounding',
              status: sources.length > 0 ? ('live' as const) : ('fallback_grounding' as const),
              detail:
                sources.length > 0
                  ? `${sources.length} verified web sources`
                  : 'Grounded web synthesis',
              itemCount: sources.length,
            },
            groundingNotes,
            sources,
            supportSnippets,
          };
        } catch {
          return {
            status: {
              channel: 'gemini_grounding' as const,
              label: 'Gemini Search Grounding',
              status: 'fallback_grounding' as const,
              detail: 'Role synthesis fallback',
              itemCount: 0,
            },
            groundingNotes: '',
            sources: [] as SourceEntry[],
            supportSnippets: [] as Array<{ text: string; sourceIndices: number[] }>,
          };
        }
      };

      const [resA, resB, resC, resE, resDInitial] = await Promise.all([
        channelAPromise,
        channelBPromise,
        channelCPromise,
        scrapeCompanyWebsiteContacts(company.domain),
        fastMode
          ? Promise.resolve({
              status: {
                channel: 'gemini_grounding' as const,
                label: 'Gemini Search Grounding',
                status: 'fallback_grounding' as const,
                detail: 'Fast mode',
                itemCount: 0,
              },
              groundingNotes: '',
              sources: [] as SourceEntry[],
              supportSnippets: [] as Array<{ text: string; sourceIndices: number[] }>,
            })
          : runChannelD(28000, 'gemini-4-hydrogen'),
      ]);

      const directNamedCount =
        resA.organic.filter((o) => /linkedin\.com\/in\//i.test(o.link)).length +
        resB.data.officers.length +
        resE.linkedInUrls.length;
      const resD =
        fastMode && ai && directNamedCount < 2
          ? await runChannelD(16000, 'gemini-4-hydrogen')
          : resDInitial;

      const channelStatuses: ChannelStatusPayload[] = [
        resD.status,
        resA.status,
        resB.status,
        resC.status,
      ];

      // Build deduplicated master source table for safe index-based citation
      const combinedSources: SourceEntry[] = [];
      const seenAll = new Set<string>();
      const pushSource = (src: SourceEntry) => {
        const clean = sanitizeHttpUrl(src.uri);
        if (!clean || seenAll.has(clean)) return;
        seenAll.add(clean);
        combinedSources.push({ uri: clean, title: src.title, channel: src.channel });
      };

      resA.organic.forEach((o) =>
        pushSource({ uri: o.link, title: o.title, channel: 'serper_xray' })
      );
      resD.sources.forEach(pushSource);
      resB.data.sources.forEach(pushSource);
      resC.sources.forEach(pushSource);
      resE.visitedUrls.forEach((siteUrl) =>
        pushSource({
          uri: siteUrl,
          title: `${cleanCompany} Official Website`,
          channel: 'gemini_grounding',
        })
      );

      const indexedSources = combinedSources.map((s, index) => ({
        index,
        channel: s.channel,
        title: s.title,
        uri: s.uri,
      }));

      const inferServerEmail = (fullName: string, domainToUse: string, patternToUse: string): string => {
        const cleanDomain = (domainToUse || '')
          .replace(/^https?:\/\//i, '')
          .replace(/^www\./i, '')
          .split('/')[0]
          .trim()
          .toLowerCase();
        if (!cleanDomain) return '';
        const parts = fullName
          .replace(/\([^)]*\)/g, ' ')
          .replace(/[^a-zA-Z\s'-]/g, ' ')
          .trim()
          .split(/\s+/)
          .map((p) => p.replace(/[^a-zA-Z]/g, '').toLowerCase())
          .filter(Boolean);
        if (parts.length === 0) return '';
        const generic = new Set([
          'cto', 'vp', 'head', 'director', 'engineering', 'manager',
          'talent', 'unidentified', 'unknown', 'leader', 'target', 'seat',
        ]);
        if (parts.every((p) => generic.has(p))) return '';
        const first = parts[0];
        const last = parts.length > 1 ? parts[parts.length - 1] : '';
        const f = first.charAt(0);
        const l = last.charAt(0);
        const patternLower = (patternToUse || `{first}.{last}@${cleanDomain}`).toLowerCase();
        const localTemplate = patternLower.includes('@')
          ? patternLower.split('@')[0]
          : patternLower;
        const patternDomain = patternLower.includes('@')
          ? patternLower.split('@')[1].replace(/[{}]/g, '').trim() || cleanDomain
          : cleanDomain;
        let local = '';
        if (localTemplate.includes('{first}') && localTemplate.includes('{last}')) {
          local = localTemplate.replace(/\{first\}/g, first).replace(/\{last\}/g, last || first);
        } else if (localTemplate.includes('{f}') && localTemplate.includes('{last}')) {
          local = localTemplate.replace(/\{f\}/g, f).replace(/\{last\}/g, last || first);
        } else if (localTemplate.includes('{first}') && localTemplate.includes('{l}')) {
          local = localTemplate.replace(/\{first\}/g, first).replace(/\{l\}/g, l);
        } else if (localTemplate.includes('{first}')) {
          local = localTemplate.replace(/\{first\}/g, first);
        } else {
          local = last ? `${first}.${last}` : first;
        }
        local = local.replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.');
        return local ? `${local}@${patternDomain}` : '';
      };

      const sanitizeRoleType = (
        raw?: string
      ): 'Economic Buyer' | 'Hiring Manager' | 'Technical Lead' | 'Talent Gatekeeper' => {
        const lower = (raw || '').toLowerCase();
        if (
          lower.includes('economic') ||
          lower.includes('cto') ||
          lower.includes('vp') ||
          lower.includes('chief') ||
          lower.includes('director')
        ) {
          return 'Economic Buyer';
        }
        if (
          lower.includes('talent') ||
          lower.includes('recruit') ||
          lower.includes('people') ||
          lower.includes('gatekeeper')
        ) {
          return 'Talent Gatekeeper';
        }
        if (
          lower.includes('tech') ||
          lower.includes('platform') ||
          lower.includes('principal') ||
          lower.includes('architect')
        ) {
          return 'Technical Lead';
        }
        return 'Hiring Manager';
      };

      interface MergedEnrichResponse {
        companyOverview?: {
          companyNumber?: string | null;
          companyStatus?: string | null;
          dateOfCreation?: string | null;
          sicCodes?: string[];
          registeredOfficeAddress?: string | null;
          companyPhone?: string | null;
          hqRegion?: string;
          domain?: string;
          emailPattern?: string;
          coreTechStack?: string[];
          estimatedEngTeamSize?: string;
          recentHiringNews?: string;
          headhuntingAngle?: string;
          salaryMinGbp?: number | null;
          salaryMaxGbp?: number | null;
          compType?: string;
          openRoleCount?: number;
          exactJobTitlesFound?: string[];
        };
        decisionMakers?: Array<{
          fullName?: string;
          currentTitle?: string;
          roleType?: string;
          department?: string;
          targetRoles?: string;
          location?: string;
          tenureAndBackgroundSignals?: string;
          publicEmail?: string | null;
          contactNumber?: string | null;
          contactAngle?: string;
          confidenceScore?: number;
          sourceIndex?: number | null;
          rawSnippet?: string | null;
          fromPublicSnippet?: boolean;
        }>;
      }

      let synthesized: MergedEnrichResponse = {};

      const hasSnippetsForExtraction =
        !fastMode ||
        resA.organic.length > 0 ||
        resB.data.officers.length > 0 ||
        resD.groundingNotes.trim().length > 0 ||
        resE.leadershipSnippets.trim().length > 0 ||
        resE.emails.length > 0 ||
        resE.linkedInUrls.length > 0;

      if (ai && hasSnippetsForExtraction) {
        try {
          const synthText = await callGeminiWithFallback({
            ai,
            timeoutMs: fastMode ? 22000 : 36000,
            contents: JSON.stringify({
              country,
              existingCompany: {
                companyName: company.companyName,
                domain: company.domain,
                emailPattern: resE.inferredEmailPattern || company.emailPattern,
                region: company.region,
                companyTier: company.companyTier,
                coreTechStack: companyTechStack.slice(0, 8),
                exactJobTitlesFound: companyJobTitles.slice(0, 6),
                openRoleCount: companyOpenRoleCount,
                salaryMinGbp: company.salaryMinGbp,
                salaryMaxGbp: company.salaryMaxGbp,
                compType: companyCompType,
                headhuntingAngle: (company.headhuntingAngle || '').slice(0, 260),
                decisionMakers: companyDms.slice(0, 5),
              },
              targetSearchTitles: targetTitles.slice(0, 8),
              skills: (skills || []).slice(0, 12),
              activeRoleCriteria: (activeRoleCriteria || []).slice(0, 6),
              channelA_serperXrayResults: resA.organic.slice(0, 14).map((o) => ({
                title: o.title,
                link: o.link,
                snippet: (o.snippet || '').slice(0, 240),
              })),
              channelB_registryData: {
                provider: resB.data.provider,
                companyNumber: resB.data.companyNumber,
                companyName: resB.data.companyName,
                companyStatus: resB.data.companyStatus,
                dateOfCreation: resB.data.dateOfCreation,
                sicCodes: resB.data.sicCodes,
                registeredOfficeAddress: resB.data.registeredOfficeAddress,
                officers: resB.data.officers.slice(0, 8),
                groundingNotes: (resB.data.groundingNotes || '').slice(0, 1800),
              },
              channelC_adzunaLiveJobs: resC.listings.slice(0, 6).map((l) => ({
                title: l.title,
                location: l.location,
                salaryLabel: l.salaryLabel,
                postedAt: l.postedAt,
                url: l.url,
              })),
              channelD_geminiGroundingNotes: resD.groundingNotes.slice(0, 3200),
              channelD_groundingSupports: resD.supportSnippets.slice(0, 8).map((s) => ({
                text: s.text.slice(0, 220),
                sourceIndices: s.sourceIndices,
              })),
              channelE_websiteContacts: {
                emails: resE.emails,
                phones: resE.phones,
                linkedInUrls: resE.linkedInUrls,
                inferredEmailPattern: resE.inferredEmailPattern,
                leadershipSnippets: resE.leadershipSnippets,
              },
              indexedSources: indexedSources.slice(0, 20),
            }),
            systemInstruction: `You are an elite ${isZa ? 'South African' : 'UK'} 360 recruitment market intelligence analyst merging 4 live enrichment channels (Serper X-Ray, Company Registry, Adzuna Jobs, Gemini Google Search Grounding) for ${company.companyName}.
Keep string fields concise (1-2 sentences max per note/angle) and return 4 to 7 structured decision-maker records.
Output strict JSON matching the schema:
1. companyOverview: Merge verified registry fields (companyNumber, companyStatus, dateOfCreation, sicCodes, registeredOfficeAddress), published corporate office/switchboard phone number (companyPhone — ONLY if found in snippets, else null), HQ region, confirmed domain & corporate emailPattern (e.g. "{first}.{last}@domain.co.uk"), enriched coreTechStack (up to 10 concrete tools/technologies), estimatedEngTeamSize, recentHiringNews, refined headhuntingAngle, salaryMinGbp/salaryMaxGbp/compType, openRoleCount, and exactJobTitlesFound.
2. decisionMakers: Return 4 to 7 structured decision-maker & hiring-manager records covering Economic Buyers, Hiring Managers for targetSearchTitles (${targetTitles.slice(0, 6).join(', ') || 'Engineering Roles'}), Technical Leads, and Talent Gatekeepers.
STRICT PROVENANCE RULES:
- Extract EVERY real named executive, engineering leader, talent leader, or statutory director supported by Channel A (Serper), Channel B (Registry officers), or Channel D (Gemini Grounding). Set targetRoles to the role(s) they hire from targetSearchTitles, publicEmail/contactNumber ONLY if explicitly found in snippets (else null), fromPublicSnippet = true, confidenceScore 78-97, sourceIndex into indexedSources, and concise rawSnippet quote.
- NEVER fabricate fake names, fake emails, fake phone numbers, or fake URLs. Fill remaining uncovered leadership seats using role targets ("Target CTO / VP of Engineering", etc.) with fromPublicSnippet = false, sourceIndex = null, rawSnippet = null, publicEmail = null, contactNumber = null, confidenceScore 40-60.
- roleType MUST be one of: "Economic Buyer", "Hiring Manager", "Technical Lead", "Talent Gatekeeper".
- contactAngle must be a crisp 1-2 sentence 360 BD/MPC or calibration hook tailored to ${company.companyName}.`,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                companyOverview: {
                  type: Type.OBJECT,
                  properties: {
                    companyNumber: { type: Type.STRING, nullable: true },
                    companyStatus: { type: Type.STRING, nullable: true },
                    dateOfCreation: { type: Type.STRING, nullable: true },
                    sicCodes: { type: Type.ARRAY, items: { type: Type.STRING } },
                    registeredOfficeAddress: { type: Type.STRING, nullable: true },
                    companyPhone: { type: Type.STRING, nullable: true },
                    hqRegion: { type: Type.STRING },
                    domain: { type: Type.STRING },
                    emailPattern: { type: Type.STRING },
                    coreTechStack: { type: Type.ARRAY, items: { type: Type.STRING } },
                    estimatedEngTeamSize: { type: Type.STRING },
                    recentHiringNews: { type: Type.STRING },
                    headhuntingAngle: { type: Type.STRING },
                    salaryMinGbp: { type: Type.INTEGER, nullable: true },
                    salaryMaxGbp: { type: Type.INTEGER, nullable: true },
                    compType: { type: Type.STRING },
                    openRoleCount: { type: Type.INTEGER },
                    exactJobTitlesFound: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
                decisionMakers: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      fullName: { type: Type.STRING },
                      currentTitle: { type: Type.STRING },
                      roleType: { type: Type.STRING },
                      department: { type: Type.STRING },
                      targetRoles: { type: Type.STRING },
                      location: { type: Type.STRING },
                      tenureAndBackgroundSignals: { type: Type.STRING },
                      publicEmail: { type: Type.STRING, nullable: true },
                      contactNumber: { type: Type.STRING, nullable: true },
                      contactAngle: { type: Type.STRING },
                      confidenceScore: { type: Type.INTEGER },
                      sourceIndex: { type: Type.INTEGER, nullable: true },
                      rawSnippet: { type: Type.STRING, nullable: true },
                      fromPublicSnippet: { type: Type.BOOLEAN },
                    },
                    required: [
                      'fullName',
                      'currentTitle',
                      'roleType',
                      'department',
                      'targetRoles',
                      'location',
                      'tenureAndBackgroundSignals',
                      'contactAngle',
                      'confidenceScore',
                      'fromPublicSnippet',
                    ],
                  },
                },
              },
              required: ['companyOverview', 'decisionMakers'],
            },
          });
          synthesized = safeParseJson<MergedEnrichResponse>(synthText, {});
        } catch (synthErr) {
          const reason = synthErr instanceof Error ? synthErr.message : String(synthErr);
          console.info(`[market-map/enrich-live] Deterministic multi-channel merge used (${reason})`);
        }
      }

      const ov = synthesized.companyOverview || {};
      const resolvedDomain = inferDomain(
        company.companyName,
        ov.domain || company.domain,
        country
      );
      const resolvedPattern = normalizeEmailPattern(
        resE.inferredEmailPattern || ov.emailPattern || company.emailPattern,
        resolvedDomain
      );

      // Authoritative overrides from official APIs (Companies House & Adzuna)
      const isDirectChApi = resB.data.provider === 'companies_house_api';
      const resolvedCompanyNumber =
        (isDirectChApi ? resB.data.companyNumber : null) ||
        ov.companyNumber ||
        resB.data.companyNumber ||
        company.companyNumber ||
        null;
      const resolvedCompanyStatus =
        (isDirectChApi ? resB.data.companyStatus : null) ||
        ov.companyStatus ||
        resB.data.companyStatus ||
        company.companyStatus ||
        null;
      const resolvedDateOfCreation =
        (isDirectChApi ? resB.data.dateOfCreation : null) ||
        ov.dateOfCreation ||
        resB.data.dateOfCreation ||
        company.dateOfCreation ||
        null;
      const resolvedSicCodes =
        isDirectChApi && resB.data.sicCodes.length > 0
          ? resB.data.sicCodes
          : Array.isArray(ov.sicCodes) && ov.sicCodes.length > 0
          ? ov.sicCodes.map(String).filter(Boolean)
          : resB.data.sicCodes.length > 0
          ? resB.data.sicCodes
          : company.sicCodes || [];
      const resolvedAddress =
        (isDirectChApi ? resB.data.registeredOfficeAddress : null) ||
        ov.registeredOfficeAddress ||
        resB.data.registeredOfficeAddress ||
        company.registeredOfficeAddress ||
        null;
      const resolvedRegion =
        ov.hqRegion?.trim() || resB.data.locality || company.region;

      const adzunaTitles = resC.listings.map((l) => l.title);
      const mergedTitles = Array.from(
        new Set([
          ...adzunaTitles,
          ...(Array.isArray(ov.exactJobTitlesFound)
            ? ov.exactJobTitlesFound.map(String).filter(Boolean)
            : []),
          ...companyJobTitles,
        ])
      ).slice(0, 10);

      const resolvedOpenRoleCount =
        resC.listings.length > 0
          ? Math.max(resC.listings.length, Number(ov.openRoleCount) || 0)
          : Math.max(companyOpenRoleCount, Number(ov.openRoleCount) || 0);

      const resolvedHiringStatus: 'ACTIVE' | 'ESTABLISHED' =
        resC.listings.length > 0 || resolvedOpenRoleCount > 0
          ? 'ACTIVE'
          : company.hiringStatus || 'ESTABLISHED';

      const resolvedSalMin =
        resC.salaryMin ??
        (typeof ov.salaryMinGbp === 'number' && ov.salaryMinGbp > 0
          ? ov.salaryMinGbp
          : company.salaryMinGbp ?? null);
      const resolvedSalMax =
        resC.salaryMax ??
        (typeof ov.salaryMaxGbp === 'number' && ov.salaryMaxGbp > 0
          ? ov.salaryMaxGbp
          : company.salaryMaxGbp ?? null);
      const dayThreshold = isZa ? 18000 : 2500;
      const resolvedCompType: 'ANNUAL' | 'DAY_RATE' =
        resC.listings.length > 0
          ? resC.compType
          : ov.compType === 'DAY_RATE' || (resolvedSalMax !== null && resolvedSalMax < dayThreshold)
          ? 'DAY_RATE'
          : companyCompType;

      const mergedTechStack = Array.from(
        new Set([
          ...(Array.isArray(ov.coreTechStack)
            ? ov.coreTechStack.map(String).filter(Boolean)
            : []),
          ...companyTechStack,
        ])
      ).slice(0, 10);

      const snippetTextForPhone = [
        resD.groundingNotes,
        resB.data.groundingNotes,
        ...resA.organic.map((s) => `${s.title} ${s.snippet}`),
      ]
        .filter(Boolean)
        .join(' ');
      const regexPhoneMatch = snippetTextForPhone.match(
        /(?:\+44\s?(?:\(0\)\s?)?|0(?:20|1\d{2,3}|3\d{2}|800|808|845|7\d{3})|\+27\s?(?:\(0\)\s?)?)(?:[\s-]?\d){6,10}/
      );

      const resolvedCompanyPhone =
        (typeof ov.companyPhone === 'string' && /[0-9]{6,}/.test(ov.companyPhone)
          ? ov.companyPhone.trim()
          : '') ||
        resE.phones[0] ||
        (regexPhoneMatch ? regexPhoneMatch[0].trim() : '') ||
        company.companyPhone ||
        null;

      const resolvedRegionFinal =
        resolvedRegion || (isZa ? 'South Africa' : 'UK');
      const resolvedHeadhuntingAngle =
        (ov.headhuntingAngle?.trim() ||
          company.headhuntingAngle ||
          `Targeted 360 recruitment outreach for ${company.companyName} in ${resolvedRegionFinal}.`).trim();

      const nowIso = new Date().toISOString();
      const companyPatch = {
        domain: resolvedDomain,
        emailPattern: resolvedPattern,
        region: resolvedRegionFinal,
        hiringStatus: resolvedHiringStatus,
        openRoleCount: resolvedOpenRoleCount,
        exactJobTitlesFound: mergedTitles,
        salaryMinGbp: resolvedSalMin,
        salaryMaxGbp: resolvedSalMax,
        compType: resolvedCompType,
        daysOpen: resC.daysOpen ?? company.daysOpen ?? null,
        coreTechStack: mergedTechStack.length > 0 ? mergedTechStack : companyTechStack,
        estimatedEngTeamSize:
          ov.estimatedEngTeamSize?.trim() || company.estimatedEngTeamSize || '',
        companyNumber: resolvedCompanyNumber,
        companyStatus: resolvedCompanyStatus,
        dateOfCreation: resolvedDateOfCreation,
        sicCodes: resolvedSicCodes,
        registeredOfficeAddress: resolvedAddress,
        companyPhone: resolvedCompanyPhone,
        registryUrl: resB.data.registryUrl,
        recentHiringNews: ov.recentHiringNews?.trim() || null,
        headhuntingAngle: resolvedHeadhuntingAngle,
        liveJobListings: resC.listings,
        sampleJobUrls:
          resC.listings.length > 0
            ? resC.listings.slice(0, 4).map((l) => l.url)
            : Array.isArray(company.sampleJobUrls)
            ? company.sampleJobUrls
            : [],
        lastEnrichedAtUtc: nowIso,
      };

      const mappedRolesLabel =
        targetTitles.slice(0, 6).join(', ') || 'Software & Technology Engineering Roles';

      const serperFallbackDms = resA.organic
        .filter((o) => /linkedin\.com\/in\//i.test(o.link))
        .slice(0, 12)
        .map((o) => {
          const cleanTitleStr = o.title.replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
          const parts = cleanTitleStr.split(/\s+[-–—]\s+/);
          const fullName = (parts[0] || cleanTitleStr).trim();
          const currentTitle =
            parts.slice(1).join(' — ').trim() || 'Senior Engineering / Talent Leader';
          const srcIdx = combinedSources.findIndex((s) => s.uri === sanitizeHttpUrl(o.link));
          return {
            fullName,
            currentTitle,
            roleType: sanitizeRoleType(currentTitle),
            department: /talent|recruit|people|hr/i.test(currentTitle)
              ? 'Talent Acquisition'
              : /cto|chief|vp|founder|director/i.test(currentTitle)
              ? 'Executive Leadership'
              : 'Engineering',
            targetRoles: mappedRolesLabel,
            location: resolvedRegion,
            tenureAndBackgroundSignals:
              o.snippet?.trim() ||
              `Indexed LinkedIn profile for ${company.companyName} in ${resolvedRegionFinal}.`,
            publicEmail: null as string | null,
            contactNumber: null as string | null,
            contactAngle: resolvedHeadhuntingAngle,
            confidenceScore: 86,
            sourceIndex: srcIdx >= 0 ? srcIdx : null,
            rawSnippet: o.snippet?.trim() || o.title,
            fromPublicSnippet: true,
          };
        });

      const registryOfficerDms = resB.data.officers
        .filter((off) => !isCorporateOfficerName(off.name))
        .map((off) => {
          const cleanOfficerName = formatOfficerName(off.name);
          return {
            fullName: cleanOfficerName,
            currentTitle: `Statutory ${off.role}`,
            roleType: 'Economic Buyer',
            department: 'Executive Board',
            targetRoles: mappedRolesLabel,
            location: resolvedRegionFinal,
            tenureAndBackgroundSignals: off.appointedOn
              ? `Official UK Companies House officer appointed ${off.appointedOn}.`
              : 'Listed active UK Companies House officer.',
            publicEmail: null as string | null,
            contactNumber: null as string | null,
            contactAngle: resolvedHeadhuntingAngle,
            confidenceScore: 92,
            sourceIndex: combinedSources.findIndex((s) => s.channel === 'company_registry'),
            rawSnippet: `${cleanOfficerName} — ${off.role}`,
            fromPublicSnippet: true,
          };
        });

      // Normalize Decision Makers list: combine AI-synthesized contacts with any unrepresented Serper LinkedIn & Registry officers
      const baseDms =
        Array.isArray(synthesized.decisionMakers) && synthesized.decisionMakers.length > 0
          ? [...synthesized.decisionMakers]
          : [
              ...serperFallbackDms,
              ...registryOfficerDms,
              ...(companyDms.length > 0
                ? companyDms
                : defaultDecisionMakers()
              ).map((dm) => ({
                fullName: dm.personName?.trim() || `Target ${dm.roleTitle}`,
                currentTitle: dm.roleTitle,
                roleType: sanitizeRoleType(`${dm.decisionMakerType} ${dm.roleTitle}`),
                department: dm.department,
                targetRoles: mappedRolesLabel,
                location: resolvedRegionFinal,
                tenureAndBackgroundSignals: `Target seat overseeing ${mergedTechStack.slice(0, 3).join(', ') || 'delivery'} in ${resolvedRegionFinal}.`,
                publicEmail: null as string | null,
                contactNumber: null as string | null,
                contactAngle: resolvedHeadhuntingAngle,
                confidenceScore: 52,
                sourceIndex: null,
                rawSnippet: null,
                fromPublicSnippet: false,
              })),
            ];

      const seenDmNames = new Set(
        baseDms.map((d) => (d.fullName || '').toLowerCase().trim()).filter(Boolean)
      );
      for (const extra of [...serperFallbackDms, ...registryOfficerDms]) {
        const nameKey = (extra.fullName || '').toLowerCase().trim();
        if (!nameKey || seenDmNames.has(nameKey)) continue;
        seenDmNames.add(nameKey);
        baseDms.push(extra);
      }

      const hasAnyNamedDm = baseDms.some(
        (d) =>
          Boolean(d.fullName) &&
          !/^(?:target|hiring team|unknown|unidentified)\b/i.test((d.fullName || '').trim())
      );
      const filteredDms = hasAnyNamedDm
        ? baseDms.filter(
            (d) =>
              !/^(?:target|hiring team|unknown|unidentified)\b/i.test((d.fullName || '').trim())
          )
        : baseDms;

      const normalizedRecords = filteredDms.slice(0, 25).map((item, idx) => {
        const fullName = (item.fullName || `Target Leadership Seat ${idx + 1}`).trim();
        const currentTitle = (item.currentTitle || 'Leadership').trim();
        const srcObj =
          typeof item.sourceIndex === 'number' &&
          item.sourceIndex >= 0 &&
          item.sourceIndex < combinedSources.length
            ? combinedSources[item.sourceIndex]
            : null;
        const matchedSiteLinkedIn = matchLinkedInUrlForPerson(fullName, resE.linkedInUrls);
        const resolvedSourceUri = srcObj?.uri || matchedSiteLinkedIn || null;
        const fromSnippet = Boolean(
          (item.fromPublicSnippet && (resolvedSourceUri || item.rawSnippet)) ||
            matchedSiteLinkedIn
        );
        const cleanPublicEmail =
          (typeof item.publicEmail === 'string' &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.publicEmail.trim())
            ? item.publicEmail.trim()
            : '') || matchPublicEmailForPerson(fullName, resE.emails);
        const computedEmail =
          cleanPublicEmail || inferServerEmail(fullName, resolvedDomain, resolvedPattern);
        const directPhone =
          typeof item.contactNumber === 'string' && /[0-9]{6,}/.test(item.contactNumber)
            ? item.contactNumber.trim()
            : '';
        const resolvedPhone = directPhone || resolvedCompanyPhone || '';
        const individualQuery = `site:linkedin.com/in "${cleanCompany}" "${
          fromSnippet ? fullName : currentTitle
        }"${locClause}`;

        return {
          id: `dm-${normalizedKey}-${idx + 1}-${Date.now()}`,
          fullName,
          currentTitle,
          roleType: sanitizeRoleType(item.roleType || currentTitle),
          department: (item.department || 'Leadership').trim(),
          targetRoles: (item.targetRoles || mappedRolesLabel).trim(),
          location: (item.location || resolvedRegionFinal || (isZa ? 'South Africa' : 'UK')).trim(),
          tenureAndBackgroundSignals: (
            item.tenureAndBackgroundSignals ||
            `Oversight of ${mergedTechStack.slice(0, 3).join(', ') || 'product & talent delivery'} in ${resolvedRegionFinal}.`
          ).trim(),
          inferredEmail: computedEmail,
          contactNumber: resolvedPhone,
          contactAngle: (item.contactAngle || resolvedHeadhuntingAngle).trim(),
          outreachStatus: 'Not Contacted' as const,
          notes: '',
          confidenceScore: Math.max(
            25,
            Math.min(99, Number(item.confidenceScore) || (fromSnippet ? 86 : 50))
          ),
          sourceUrl: resolvedSourceUri,
          sourceTitle: srcObj?.title || (matchedSiteLinkedIn ? `${fullName} — LinkedIn` : null),
          sourceChannel: srcObj?.channel || (matchedSiteLinkedIn ? 'serper_xray' : null),
          rawSnippet: item.rawSnippet || null,
          xrayQueryUsed: individualQuery,
          xraySearchUrl: `https://www.google.com/search?q=${encodeURIComponent(individualQuery)}`,
          isClientDnp: false,
          provenance: {
            fullNameAndTitle: fromSnippet ? ('snippet' as const) : ('inferred' as const),
            locationAndSignals: fromSnippet ? ('snippet' as const) : ('inferred' as const),
            inferredEmail: cleanPublicEmail ? ('snippet' as const) : ('inferred' as const),
            contactNumber:
              directPhone || resolvedCompanyPhone
                ? ('snippet' as const)
                : ('inferred' as const),
            contactAngle: 'inferred' as const,
          },
        };
      });

      const liveChannelsCount = channelStatuses.filter(
        (c) => c.status === 'live' || c.status === 'fallback_grounding'
      ).length;

      return res.json({
        companyPatch,
        intel: {
          companyKey: normalizedKey,
          companyName: company.companyName,
          provider: 'multi_channel_live' as const,
          providerLabel: `Live Multi-Channel Enrichment (${liveChannelsCount}/4 channels returned data)`,
          executedAtUtc: nowIso,
          lastEnrichedAtUtc: nowIso,
          companyContactNumber: resolvedCompanyPhone,
          primaryXrayQuery,
          primaryXrayUrl,
          secondaryXrayQuery,
          secondaryXrayUrl,
          groundingSources: resD.sources.map((s) => ({ uri: s.uri, title: s.title })).slice(0, 12),
          channelStatuses,
          sourceLinks: combinedSources.slice(0, 24),
          registrySummary: {
            companyNumber: resolvedCompanyNumber,
            companyName: resB.data.companyName || company.companyName,
            companyStatus: resolvedCompanyStatus,
            dateOfCreation: resolvedDateOfCreation,
            sicCodes: resolvedSicCodes,
            registeredOfficeAddress: resolvedAddress,
            registryUrl: resB.data.registryUrl,
            provider: resB.data.provider,
            officers: resB.data.officers,
          },
          liveJobListings: resC.listings,
          recentHiringNews: companyPatch.recentHiringNews,
          companyOutreachNotes: '',
          preferredChannel: 'Email' as const,
          decisionMakers: normalizedRecords,
        },
      });
    } catch (err) {
      console.error('[market-map/enrich-live] Error:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Multi-channel live enrichment failed.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/crm/send-webhook — CORS-safe SSRF-guarded Zoho CRM Webhook Proxy
  // --------------------------------------------------------------------------
  app.post('/api/crm/send-webhook', async (req, res) => {
    try {
      const { webhookUrl, customHeaderName, customHeaderValue, payload } = (req.body || {}) as {
        webhookUrl?: string;
        customHeaderName?: string;
        customHeaderValue?: string;
        payload?: unknown;
      };

      if (!webhookUrl || typeof webhookUrl !== 'string' || !webhookUrl.trim()) {
        return res.status(400).json({ ok: false, error: 'Webhook URL is required.' });
      }
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ ok: false, error: 'Webhook JSON payload is required.' });
      }

      const trimmedWebhook = webhookUrl.trim();
      const makeMailMatch = trimmedWebhook.match(
        /^([a-zA-Z0-9_-]+)@(hook\.[a-z0-9-]+\.(?:make|integromat)\.com)$/i
      );
      const normalizedWebhookUrl = makeMailMatch
        ? `https://${makeMailMatch[2].toLowerCase()}/${makeMailMatch[1]}`
        : trimmedWebhook;

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(normalizedWebhookUrl);
      } catch {
        return res.status(400).json({ ok: false, error: 'Invalid Webhook URL format.' });
      }

      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        return res.status(400).json({
          ok: false,
          error: 'Webhook URL must use https:// or http:// protocol.',
        });
      }

      const host = parsedUrl.hostname.toLowerCase();
      const isBlockedHost =
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host === '[::1]' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host.startsWith('127.') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

      if (isBlockedHost) {
        return res.status(400).json({
          ok: false,
          error: 'Private or loopback webhook hosts are not permitted.',
        });
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
      };

      if (customHeaderName && typeof customHeaderName === 'string' && customHeaderName.trim()) {
        const cleanHeader = customHeaderName.trim();
        const forbiddenHeaders = new Set([
          'host',
          'content-length',
          'connection',
          'transfer-encoding',
          'content-type',
        ]);
        if (!/^[A-Za-z0-9-]+$/.test(cleanHeader) || forbiddenHeaders.has(cleanHeader.toLowerCase())) {
          return res.status(400).json({
            ok: false,
            error: 'Custom header name must use valid HTTP token characters (letters, numbers, hyphens).',
          });
        }
        if (typeof customHeaderValue === 'string' && customHeaderValue.trim()) {
          headers[cleanHeader] = customHeaderValue.trim();
        }
      }

      const upstream = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000),
      });

      const responsePreview = await upstream.text().catch(() => '');
      if (!upstream.ok) {
        return res.status(502).json({
          ok: false,
          status: upstream.status,
          error: `Webhook endpoint returned HTTP ${upstream.status}${
            responsePreview ? `: ${responsePreview.slice(0, 180)}` : ''
          }`,
        });
      }

      return res.json({
        ok: true,
        status: upstream.status,
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error:
          err instanceof Error ? err.message : 'Unable to reach Zoho CRM webhook endpoint.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/ats/export — CORS-safe SSRF-guarded Expertism_ATS Lead Publisher
  // --------------------------------------------------------------------------
  app.post('/api/ats/export', async (req, res) => {
    try {
      const { targetUrl, customHeaderName, customHeaderValue, payload } = (req.body || {}) as {
        targetUrl?: string;
        customHeaderName?: string;
        customHeaderValue?: string;
        payload?: {
          companies?: unknown[];
          contacts?: unknown[];
          jobs?: unknown[];
          leads?: unknown[];
        };
      };

      if (!targetUrl || typeof targetUrl !== 'string' || !targetUrl.trim()) {
        return res.status(400).json({ ok: false, error: 'Expertism_ATS endpoint URL is required.' });
      }
      if (
        !payload ||
        typeof payload !== 'object' ||
        (!Array.isArray(payload.companies) && !Array.isArray(payload.leads))
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Valid ATS export payload with companies and job leads is required.',
        });
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(targetUrl.trim());
      } catch {
        return res.status(400).json({ ok: false, error: 'Invalid Expertism_ATS URL format.' });
      }

      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        return res.status(400).json({
          ok: false,
          error: 'Expertism_ATS URL must use https:// or http:// protocol.',
        });
      }

      const rawHost = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      const normalizedHost = rawHost.startsWith('::ffff:') ? rawHost.slice(7) : rawHost;
      const isBlockedHost =
        normalizedHost === 'localhost' ||
        normalizedHost === '0.0.0.0' ||
        normalizedHost === '::1' ||
        normalizedHost.endsWith('.local') ||
        normalizedHost.endsWith('.internal') ||
        normalizedHost.startsWith('127.') ||
        normalizedHost.startsWith('10.') ||
        normalizedHost.startsWith('192.168.') ||
        normalizedHost.startsWith('169.254.') ||
        normalizedHost.startsWith('fe80:') ||
        normalizedHost.startsWith('fc') ||
        normalizedHost.startsWith('fd') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(normalizedHost);

      if (isBlockedHost) {
        return res.status(400).json({
          ok: false,
          error: 'Private or loopback ATS hosts are not permitted.',
        });
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
      };

      if (customHeaderName && typeof customHeaderName === 'string' && customHeaderName.trim()) {
        const cleanHeader = customHeaderName.trim();
        const forbiddenHeaders = new Set([
          'host',
          'content-length',
          'connection',
          'transfer-encoding',
          'content-type',
        ]);
        if (!/^[A-Za-z0-9-]+$/.test(cleanHeader) || forbiddenHeaders.has(cleanHeader.toLowerCase())) {
          return res.status(400).json({
            ok: false,
            error: 'Custom header name must use valid HTTP token characters (letters, numbers, hyphens).',
          });
        }
        if (typeof customHeaderValue === 'string' && customHeaderValue.trim()) {
          headers[cleanHeader] = customHeaderValue.trim();
        }
      }

      const upstream = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000),
      });

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const rawText = await upstream.text().catch(() => '');
      const trimmedText = rawText.trim();

      const looksLikeHtml =
        contentType.includes('text/html') ||
        contentType.includes('application/xhtml') ||
        /^<(?:!doctype|html|head|body|meta|title|script|div)\b/i.test(trimmedText) ||
        (/<html[\s>]/i.test(trimmedText) && /<\/html>/i.test(trimmedText));

      if (looksLikeHtml) {
        const redirectedToLogin =
          upstream.redirected && /accounts\.google|login|signin|auth/i.test(upstream.url || '');
        return res.status(502).json({
          ok: false,
          status: upstream.status,
          targetUrl: parsedUrl.toString(),
          error: redirectedToLogin
            ? 'Target Expertism_ATS URL redirected to a sign-in page instead of a JSON API. Use Direct Tab Handoff ("Send to Expertism_ATS"), Supabase Sync, or Download .json.'
            : 'Target Expertism_ATS URL returned an HTML page instead of a JSON API response. Verify your endpoint path (e.g. /api/leads/import), or use Direct Tab Handoff / Supabase Sync / Download .json in Export to ATS.',
        });
      }

      if (!upstream.ok) {
        return res.status(502).json({
          ok: false,
          status: upstream.status,
          targetUrl: parsedUrl.toString(),
          error: `Expertism_ATS returned HTTP ${upstream.status}${
            trimmedText ? `: ${trimmedText.slice(0, 220)}` : ''
          }`,
        });
      }

      let upstreamResponse: unknown = trimmedText || null;
      if (trimmedText) {
        try {
          upstreamResponse = JSON.parse(trimmedText);
        } catch {
          upstreamResponse = trimmedText.slice(0, 400);
        }
      }

      // Inspect structured JSON response for partial or logical errors even on HTTP 200
      if (upstreamResponse && typeof upstreamResponse === 'object' && !Array.isArray(upstreamResponse)) {
        const upObj = upstreamResponse as Record<string, unknown>;
        const statusStr = typeof upObj.status === 'string' ? upObj.status.toLowerCase() : '';
        const hasErrorsArray = Array.isArray(upObj.errors) && upObj.errors.length > 0;
        const hasErrorString = typeof upObj.error === 'string' && upObj.error.trim().length > 0;
        if (
          upObj.ok === false ||
          upObj.success === false ||
          statusStr === 'error' ||
          statusStr === 'failed' ||
          hasErrorString ||
          hasErrorsArray
        ) {
          const reason = hasErrorString
            ? String(upObj.error).trim()
            : typeof upObj.message === 'string' && upObj.message.trim()
            ? upObj.message.trim()
            : hasErrorsArray
            ? String((upObj.errors as unknown[])[0])
            : 'Upstream Expertism_ATS endpoint rejected payload.';
          return res.status(502).json({
            ok: false,
            status: upstream.status,
            targetUrl: parsedUrl.toString(),
            error: reason,
            upstreamResponse,
          });
        }
      }

      return res.json({
        ok: true,
        status: upstream.status,
        targetUrl: parsedUrl.toString(),
        upstreamResponse,
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error:
          err instanceof Error ? err.message : 'Unable to reach Expertism_ATS endpoint.',
      });
    }
  });
}
