export type MarketCountry = 'UK' | 'ZA';

export const UK_REGIONS = [
  'All UK',
  'London',
  'Manchester',
  'Cambridge',
  'Bristol',
  'Edinburgh',
  'Leeds',
  'Birmingham',
  'Reading/Thames Valley',
  'Remote UK',
] as const;

export const ZA_REGIONS = [
  'All South Africa',
  'Johannesburg',
  'Cape Town',
  'Sandton',
  'Pretoria / Centurion',
  'Durban / Umhlanga',
  'Stellenbosch',
  'Remote South Africa',
] as const;

export type UkRegion = (typeof UK_REGIONS)[number];
export type ZaRegion = (typeof ZA_REGIONS)[number];
export type MarketRegion = UkRegion | ZaRegion | string;

export const SENIORITY_LEVELS = [
  'All Levels',
  'Mid-Level',
  'Senior',
  'Staff / Principal',
  'Lead / Manager',
] as const;

export type SeniorityLevel = (typeof SENIORITY_LEVELS)[number];

export type CompanyTier = 'Enterprise' | 'Scale-up' | 'Startup' | 'Consultancy';

export type HiringStatus = 'ACTIVE' | 'ESTABLISHED';

export type DecisionMakerType =
  | 'Hiring Manager'
  | 'Talent Gatekeeper'
  | 'Statutory Director';

export interface DecisionMaker {
  roleTitle: string;
  department: string;
  decisionMakerType: DecisionMakerType;
  personName?: string | null;
}

export interface MarketMapCompany {
  id: string;
  companyName: string;
  normalizedKey: string;
  domain: string;
  emailPattern: string;
  companyTier: CompanyTier;
  hiringStatus: HiringStatus;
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
  decisionMakers: DecisionMaker[];
  sources: string[];
  sampleJobUrls?: string[];
  isClientDnp?: boolean;
}

export interface MarketMapSearchParams {
  country: MarketCountry;
  regions: MarketRegion[];
  primaryTitles: string[];
  skills: string[];
  seniority: SeniorityLevel;
}

export interface SweepMetadata {
  country?: MarketCountry;
  passesExecuted: string[];
  adzunaCount: number;
  companiesHouseCount: number;
  geminiCount: number;
  deepenRounds: number;
  warnings: string[];
}

export interface SavedMarketMap {
  id: string;
  name: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  params: MarketMapSearchParams;
  expandedTitles: string[];
  activeExpandedTitles: string[];
  companies: MarketMapCompany[];
  sweepMetadata: SweepMetadata;
}

export interface OutreachPack {
  bdPitchSubject: string;
  bdPitchBody: string;
  candidateHookSubject: string;
  candidateHookBody: string;
}

export interface CompaniesHouseLookupResult {
  companyNumber: string | null;
  companyName: string | null;
  companyStatus: string | null;
  dateOfCreation: string | null;
  sicCodes: string[];
  locality: string | null;
  officers: Array<{
    name: string;
    role: string;
    appointedOn: string | null;
  }>;
}

export const MARKET_META: Record<
  MarketCountry,
  {
    label: string;
    shortLabel: string;
    currencyCode: 'GBP' | 'ZAR';
    currencySymbol: string;
    allRegion: MarketRegion;
    defaultRegion: MarketRegion;
    regions: readonly string[];
    registryLabel: string;
    marketNoun: string;
  }
> = {
  UK: {
    label: 'United Kingdom',
    shortLabel: 'UK',
    currencyCode: 'GBP',
    currencySymbol: '£',
    allRegion: 'All UK',
    defaultRegion: 'London',
    regions: UK_REGIONS,
    registryLabel: 'UK Companies House',
    marketNoun: 'UK',
  },
  ZA: {
    label: 'South Africa',
    shortLabel: 'SA',
    currencyCode: 'ZAR',
    currencySymbol: 'R',
    allRegion: 'All South Africa',
    defaultRegion: 'Johannesburg',
    regions: ZA_REGIONS,
    registryLabel: 'South Africa CIPC',
    marketNoun: 'South African',
  },
};
