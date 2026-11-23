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

export function buildBooleanString(args: {
  country?: MarketCountry;
  titles: string[];
  skills: string[];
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

  const skillClause =
    cleanSkills.length > 0
      ? ` AND (${cleanSkills.map((s) => `"${s}"`).join(' OR ')})`
      : '';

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
  URL.revokeObjectURL(url);
}
