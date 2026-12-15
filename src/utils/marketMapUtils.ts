import { MarketCountry, MarketMapCompany, MarketRegion } from '../types/marketMap';

export function formatSalaryRange(
  min: number | null,
  max: number | null,
  compType: 'ANNUAL' | 'DAY_RATE',
  currency: 'GBP' | 'ZAR' = 'GBP'
): string {
  if (min === null && max === null) return 'Undisclosed';
  const suffix = compType === 'DAY_RATE' ? '/day' : '';
  const symbol = currency === 'ZAR' ? 'R' : '£';
  const fmt = (n: number) => `${symbol}${Math.round(n).toLocaleString('en-US')}`;
  if (min !== null && max !== null && min !== max) {
    return `${fmt(min)} – ${fmt(max)}${suffix}`;
  }
  const val = min ?? max ?? 0;
  return `${fmt(val)}${suffix}`;
}

export function formatGbpRange(
  min: number | null,
  max: number | null,
  compType: 'ANNUAL' | 'DAY_RATE',
  currency: 'GBP' | 'ZAR' = 'GBP'
): string {
  return formatSalaryRange(min, max, compType, currency);
}

export interface ParsedSkillsBoolean {
  positiveSkills: string[];
  excludedSkills: string[];
  normalizedBoolean: string;
  xrayBoolean: string;
}

export function containsBooleanSyntax(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (/\b(AND|OR|NOT)\b/.test(trimmed)) return true;
  if (/[()]/.test(trimmed)) return true;
  if (/(?:^|\s)-(?:"[^"]+"|[a-zA-Z0-9.#+_]+)/.test(trimmed)) return true;
  return false;
}

export function skillsArrayToBoolean(skills: string[]): string {
  const clean = skills.map((s) => s.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  return clean
    .map((s) => (/\s/.test(s) && !(s.startsWith('"') && s.endsWith('"')) ? `"${s}"` : s))
    .join(' AND ');
}

function formatBooleanTerm(rawTerm: string): string {
  const unquoted = rawTerm.replace(/^"(.*)"$/, '$1').trim();
  if (!unquoted) return '';
  return /\s/.test(unquoted) ? `"${unquoted}"` : unquoted;
}

function hasSingleOuterParentheses(expr: string): boolean {
  const s = expr.trim();
  if (!s.startsWith('(') || !s.endsWith(')')) return false;
  let depth = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '"') {
      i += 1;
      while (i < s.length && s[i] !== '"') i += 1;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0 && i < s.length - 1) {
        return false;
      }
    }
  }
  return depth === 0;
}

export function parseSkillsBoolean(expr: string): ParsedSkillsBoolean {
  const trimmed = (expr || '').trim();
  if (!trimmed) {
    return {
      positiveSkills: [],
      excludedSkills: [],
      normalizedBoolean: '',
      xrayBoolean: '',
    };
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
  const xrayParts: string[] = [];

  let negateNext = false;
  let parenDepth = 0;
  const notGroupDepths: number[] = [];

  for (let i = 0; i < tokenMatches.length; i += 1) {
    const tok = tokenMatches[i];
    const upper = tok.toUpperCase();

    if (tok === '(') {
      parenDepth += 1;
      normParts.push('(');
      if (negateNext) {
        notGroupDepths.push(parenDepth);
        negateNext = false;
      } else {
        xrayParts.push('(');
      }
      continue;
    }

    if (tok === ')') {
      const closingNotGroup =
        notGroupDepths.length > 0 && notGroupDepths[notGroupDepths.length - 1] === parenDepth;
      if (closingNotGroup) {
        notGroupDepths.pop();
      } else {
        xrayParts.push(')');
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
      if (notGroupDepths.length === 0) {
        xrayParts.push(upper);
      }
      continue;
    }

    const inNotGroup = notGroupDepths.length > 0;
    const isDashNegated = tok.startsWith('-') && tok.length > 1;
    const rawTerm = isDashNegated ? tok.slice(1) : tok;
    const formatted = formatBooleanTerm(rawTerm);
    if (!formatted) continue;

    if (isDashNegated || negateNext || inNotGroup) {
      pushUnique(excludedSkills, excSeen, rawTerm);
      if (isDashNegated && !negateNext) {
        normParts.push('NOT', formatted);
      } else {
        normParts.push(formatted);
      }
      xrayParts.push(`-${formatted}`);
      negateNext = false;
    } else {
      pushUnique(positiveSkills, posSeen, rawTerm);
      normParts.push(formatted);
      xrayParts.push(formatted);
    }
  }

  const joinParts = (parts: string[]) =>
    parts
      .join(' ')
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')')
      .replace(/\s+/g, ' ')
      .trim();

  return {
    positiveSkills,
    excludedSkills,
    normalizedBoolean: joinParts(normParts),
    xrayBoolean: joinParts(xrayParts),
  };
}

export function buildBooleanString(args: {
  country?: MarketCountry;
  titles: string[];
  skills: string[];
  skillsBoolean?: string;
  skillsInputMode?: 'tags' | 'boolean';
  regions: MarketRegion[];
  mode: 'linkedin' | 'xray';
}): string {
  const country = args.country || 'UK';
  const allLabel = country === 'ZA' ? 'All South Africa' : 'All UK';
  const cleanTitles = args.titles.map((t) => t.trim()).filter(Boolean);
  const cleanSkills = args.skills.map((s) => s.trim()).filter(Boolean);
  const cleanRegions = args.regions.filter((r) => r !== allLabel);

  const titleClause =
    cleanTitles.length > 0
      ? `(${cleanTitles.map((t) => `"${t}"`).join(' OR ')})`
      : '("Software Engineer")';

  let skillClause = '';
  const hasRawBoolean =
    (args.skillsInputMode === 'boolean' || Boolean(args.skillsBoolean?.trim())) &&
    Boolean(args.skillsBoolean?.trim());

  if (hasRawBoolean && args.skillsBoolean) {
    const parsed = parseSkillsBoolean(args.skillsBoolean);
    const expr = args.mode === 'xray' ? parsed.xrayBoolean : parsed.normalizedBoolean;
    if (expr) {
      if (args.mode === 'xray' && parsed.positiveSkills.length === 0) {
        skillClause = ` ${expr}`;
      } else if (hasSingleOuterParentheses(expr)) {
        skillClause = ` AND ${expr}`;
      } else {
        skillClause = ` AND (${expr})`;
      }
    }
  } else if (cleanSkills.length > 0) {
    skillClause = ` AND (${cleanSkills.map((s) => `"${s}"`).join(' OR ')})`;
  }

  const locationTerms = cleanRegions.map((r) => {
    if (r === 'Reading/Thames Valley') return '"Reading" OR "Thames Valley"';
    if (r === 'Remote UK') return '"Remote" AND ("UK" OR "United Kingdom")';
    if (r === 'Pretoria / Centurion') return '"Pretoria" OR "Centurion"';
    if (r === 'Durban / Umhlanga') return '"Durban" OR "Umhlanga"';
    if (r === 'Remote South Africa') return '"Remote" AND ("South Africa" OR "Johannesburg" OR "Cape Town")';
    return `"${r}"`;
  });

  const defaultCountryClause =
    country === 'ZA'
      ? ' AND ("South Africa" OR "Johannesburg" OR "Cape Town")'
      : ' AND ("UK" OR "United Kingdom")';

  const regionClause =
    locationTerms.length > 0
      ? ` AND (${locationTerms.join(' OR ')})`
      : args.mode === 'xray' || country === 'ZA'
      ? defaultCountryClause
      : '';

  if (args.mode === 'xray') {
    return `site:linkedin.com/in ${titleClause}${skillClause}${regionClause}`;
  }
  return `${titleClause}${skillClause}${regionClause}`;
}

export function buildLinkedInXRayUrl(
  companyName: string,
  roleOrPerson: string,
  region?: string,
  country: MarketCountry = 'UK'
): string {
  const cleanCompany = companyName.replace(/"/g, '').trim();
  const cleanTarget = roleOrPerson.replace(/"/g, '').trim();
  const regLower = (region || '').toLowerCase();
  const isAll =
    !region || regLower.includes('all uk') || regLower.includes('all south africa');
  const locPart = !isAll
    ? ` "${region.split('/')[0].trim()}"`
    : country === 'ZA'
    ? ' "South Africa"'
    : ' "UK"';
  const query = `site:linkedin.com/in "${cleanCompany}" "${cleanTarget}"${locPart}`;
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

export function buildCompaniesHouseUrl(
  companyName: string,
  companyNumber?: string | null,
  country: MarketCountry = 'UK'
): string {
  if (country === 'ZA') {
    return `https://www.google.com/search?q=${encodeURIComponent(
      `site:bizportal.gov.za OR "CIPC" "${companyName.trim()}" South Africa`
    )}`;
  }
  if (companyNumber && companyNumber.trim()) {
    return `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(
      companyNumber.trim()
    )}`;
  }
  return `https://find-and-update.company-information.service.gov.uk/search?q=${encodeURIComponent(
    companyName.trim()
  )}`;
}

export function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function buildGoogleSearchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query.trim())}`;
}

export function buildCompanyDecisionMakerXRayQuery(args: {
  companyName: string;
  roles?: string[];
  region?: string;
  country?: MarketCountry;
  skills?: string[];
}): string {
  const cleanCompany = args.companyName.replace(/"/g, '').trim();
  const roles = (
    args.roles && args.roles.length > 0
      ? args.roles
      : ['CTO', 'VP Engineering', 'Head of Engineering', 'Engineering Manager', 'Head of Talent Acquisition']
  )
    .map((r) => r.replace(/"/g, '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const roleClause = `(${roles.map((r) => `"${r}"`).join(' OR ')})`;
  const country = args.country || 'UK';
  const regLower = (args.region || '').toLowerCase();
  const isAll =
    !args.region || regLower.includes('all uk') || regLower.includes('all south africa');
  const locClause = !isAll
    ? ` "${args.region!.split('/')[0].trim()}"`
    : country === 'ZA'
    ? ' "South Africa"'
    : ' "UK"';

  const cleanSkills = (args.skills || [])
    .map((s) => s.replace(/"/g, '').trim())
    .filter(Boolean)
    .slice(0, 2);
  const skillClause =
    cleanSkills.length > 0 ? ` (${cleanSkills.map((s) => `"${s}"`).join(' OR ')})` : '';

  return `site:linkedin.com/in "${cleanCompany}" ${roleClause}${skillClause}${locClause}`;
}

export function inferEmailFromPattern(
  fullName: string,
  emailPattern: string,
  domain: string
): string {
  const cleanDomain = (domain || '')
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    .trim()
    .toLowerCase();
  if (!cleanDomain) return '';

  const strippedName = (fullName || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zA-Z\s'-]/g, ' ')
    .trim();
  const parts = strippedName
    .split(/\s+/)
    .map((p) => p.replace(/[^a-zA-Z]/g, '').toLowerCase())
    .filter(Boolean);

  if (parts.length === 0) return '';
  // Skip generic role placeholders if no person name is known
  const genericTerms = new Set([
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
  ]);
  if (parts.every((p) => genericTerms.has(p))) return '';

  const first = parts[0];
  const last = parts.length > 1 ? parts[parts.length - 1] : '';
  const f = first.charAt(0);
  const l = last.charAt(0);

  const patternLower = (emailPattern || `{first}.{last}@${cleanDomain}`).toLowerCase();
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
  } else if (localTemplate.includes('f.last') || localTemplate.includes('flast')) {
    local = localTemplate.includes('.')
      ? `${f}.${last || first}`
      : `${f}${last || first}`;
  } else {
    local = last ? `${first}.${last}` : first;
  }

  local = local.replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.');
  return local ? `${local}@${patternDomain}` : '';
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCompaniesToCsv(
  mapName: string,
  companies: MarketMapCompany[],
  country: MarketCountry = 'UK'
): void {
  const defaultCurrency = country === 'ZA' ? 'ZAR' : 'GBP';
  const headers = [
    'Company Name',
    'Company Tier',
    'Hiring Status',
    'Region',
    'Client Do Not Poach',
    'Open Role Count',
    'Exact Job Titles Found',
    `Salary / Rate Range (${defaultCurrency})`,
    'Comp Type',
    'Days Open',
    'BD Urgency Score',
    'Core Tech Stack',
    'Estimated Eng Team Size',
    'Industry / SIC Sector',
    country === 'ZA' ? 'Registration / CIPC Ref' : 'Companies House Number',
    'Domain',
    'Corporate Email Pattern',
    'Target Decision Makers',
    'Headhunting / MPC Angle',
    'Data Sources',
  ];

  const rows = companies.map((c) => [
    c.companyName,
    c.companyTier,
    c.hiringStatus === 'ACTIVE' ? 'Actively Hiring Now' : 'Established Talent Footprint',
    c.region,
    c.isClientDnp ? 'YES - DO NOT POACH' : 'No',
    c.openRoleCount,
    c.exactJobTitlesFound.join(' | '),
    formatSalaryRange(c.salaryMinGbp, c.salaryMaxGbp, c.compType, c.currency || defaultCurrency),
    c.compType,
    c.daysOpen ?? '',
    c.bdUrgencyScore,
    c.coreTechStack.join(' | '),
    c.estimatedEngTeamSize,
    c.sicSector,
    c.companyNumber ?? '',
    c.domain,
    c.emailPattern,
    c.decisionMakers
      .map((d) => `${d.roleTitle} (${d.decisionMakerType})`)
      .join(' | '),
    c.headhuntingAngle,
    c.sources.join(' | '),
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug =
    mapName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'market-map';
  a.href = url;
  a.download = `${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
