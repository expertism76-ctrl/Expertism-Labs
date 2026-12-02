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
  companyStatus?: string | null;
  dateOfCreation?: string | null;
  sicCodes?: string[];
  registeredOfficeAddress?: string | null;
  recentHiringNews?: string | null;
  registryUrl?: string | null;
  liveJobListings?: EnrichedJobListing[];
  lastEnrichedAtUtc?: string | null;
}

export type EnrichmentChannelId =
  | 'gemini_grounding'
  | 'serper_xray'
  | 'company_registry'
  | 'adzuna_jobs';

export type EnrichmentChannelState =
  | 'live'
  | 'fallback_grounding'
  | 'unconfigured'
  | 'no_results';

export interface EnrichmentChannelStatus {
  channel: EnrichmentChannelId;
  label: string;
  status: EnrichmentChannelState;
  detail: string;
  itemCount?: number;
}

export interface EnrichedSourceLink {
  uri: string;
  title: string;
  channel: EnrichmentChannelId;
}

export interface EnrichedJobListing {
  title: string;
  location: string;
  postedAt: string | null;
  salaryLabel: string | null;
  url: string;
}

export interface EnrichedRegistrySummary {
  companyNumber: string | null;
  companyName: string | null;
  companyStatus: string | null;
  dateOfCreation: string | null;
  sicCodes: string[];
  registeredOfficeAddress: string | null;
  registryUrl: string | null;
  provider: 'companies_house_api' | 'google_search_grounding';
  officers: Array<{
    name: string;
    role: string;
    appointedOn: string | null;
  }>;
}

export interface RoleNonNegotiableCriterion {
  roleTitle: string;
  nonNegotiableSkills: string[];
}

export interface MarketMapSearchParams {
  country: MarketCountry;
  regions: MarketRegion[];
  primaryTitles: string[];
  skills: string[];
  skillsBoolean?: string;
  skillsInputMode?: 'tags' | 'boolean';
  seniority: SeniorityLevel;
  roleSkillMatrix?: RoleNonNegotiableCriterion[];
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

export type DecisionMakerFormRoleType =
  | 'Economic Buyer'
  | 'Hiring Manager'
  | 'Technical Lead'
  | 'Talent Gatekeeper';

export type OutreachStatus =
  | 'Not Contacted'
  | 'Sequence Queued'
  | 'Contacted'
  | 'Replied'
  | 'Meeting Booked'
  | 'Do Not Contact';

export type FieldProvenance = 'snippet' | 'inferred';

export type XRayProvider =
  | 'multi_channel_live'
  | 'gemini_search_grounding'
  | 'gemini_synthesis';

export interface GroundingCitation {
  uri: string;
  title: string;
}

export interface ExtractedDecisionMakerRecord {
  id: string;
  fullName: string;
  currentTitle: string;
  roleType: DecisionMakerFormRoleType;
  department: string;
  location: string;
  tenureAndBackgroundSignals: string;
  inferredEmail: string;
  contactAngle: string;
  outreachStatus: OutreachStatus;
  notes: string;
  confidenceScore: number;
  sourceUrl: string | null;
  sourceTitle: string | null;
  sourceChannel?: EnrichmentChannelId | null;
  rawSnippet: string | null;
  xrayQueryUsed: string;
  xraySearchUrl: string;
  isClientDnp?: boolean;
  provenance: {
    fullNameAndTitle: FieldProvenance;
    locationAndSignals: FieldProvenance;
    inferredEmail: 'inferred';
    contactAngle: 'inferred';
  };
}

export interface CompanyDecisionMakerIntel {
  companyKey: string;
  companyName: string;
  provider: XRayProvider;
  providerLabel: string;
  executedAtUtc: string;
  lastEnrichedAtUtc?: string | null;
  primaryXrayQuery: string;
  primaryXrayUrl: string;
  secondaryXrayQuery: string;
  secondaryXrayUrl: string;
  groundingSources?: GroundingCitation[];
  channelStatuses?: EnrichmentChannelStatus[];
  sourceLinks?: EnrichedSourceLink[];
  registrySummary?: EnrichedRegistrySummary | null;
  liveJobListings?: EnrichedJobListing[];
  recentHiringNews?: string | null;
  companyOutreachNotes: string;
  preferredChannel: 'Email' | 'LinkedIn InMail' | 'Phone + Email';
  decisionMakers: ExtractedDecisionMakerRecord[];
}

export const PRESET_VERTICALS = [
  'Digital Transformation',
  'Software & Application Engineering and Development',
  'Data Development & Analysis',
  'Machine Learning & Automation',
  'Cybersecurity & DevSecOps',
  'AI Development & Engineering',
] as const;

export type PresetVertical = (typeof PRESET_VERTICALS)[number];

export interface MarketMapPreset {
  id: string;
  name: string;
  vertical?: PresetVertical | string;
  isBuiltIn?: boolean;
  params: MarketMapSearchParams;
  activeExpandedTitles?: string[];
  createdAtUtc: string;
  updatedAtUtc: string;
}

export type ZohoCrmModule = 'Leads' | 'Accounts' | 'Contacts';

export interface ZohoCrmSettings {
  webhookUrl: string;
  targetModule: ZohoCrmModule;
  customHeaderName?: string;
  customHeaderValue?: string;
}

export interface CrmSyncRecord {
  sentAtUtc: string;
  targetModule: ZohoCrmModule;
}

export interface ZohoCrmWebhookPayload {
  sourceApp: 'Expertism 360 Niche Recruitment Market Mapper';
  isTestPayload?: boolean;
  targetModule: ZohoCrmModule;
  sentAt: string;
  mapParameters: {
    region: string;
    jobTitles: string[];
    skills: string[];
    seniority: string;
  };
  company: {
    name: string;
    domain: string;
    companyNumber: string | null;
    companyStatus: string | null;
    hqRegion: string;
    hiringStatus: HiringStatus;
    companyTier: CompanyTier;
    openRoleCount: number;
    roleTitles: string[];
    salaryOrRateRange: string;
    techStack: string[];
    recentHiringNews: string | null;
    headhuntingAngle: string;
    isClientDoNotPoach: boolean;
    sourceLinks: string[];
  };
  decisionMakers: Array<{
    name: string;
    title: string;
    roleType: string;
    department: string;
    location: string;
    snippetSignals: string;
    inferredEmailPattern: string;
    inferredEmail: string;
    outreachStatus: string;
    outreachNotes: string;
    confidenceScore: number;
    sourceLinks: string[];
  }>;
}

