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
  companyPhone?: string | null;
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

import type { JobDescriptionSections } from '../utils/jobDescriptionFormatter';

export type { JobDescriptionSections };

export interface EnrichedJobListing {
  companyId?: string;
  companyName?: string;
  title: string;
  department?: string;
  location: string;
  employmentType?: string;
  workType?: string;
  postedAt: string | null;
  salaryLabel: string | null;
  url: string;
  applyUrl?: string | null;
  description?: string | null;
  descriptionPlain?: string | null;
  descriptionSummary?: string | null;
  sections?: JobDescriptionSections;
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
  companyId?: string;
  companyName?: string;
  fullName: string;
  currentTitle: string;
  roleType: DecisionMakerFormRoleType;
  department: string;
  targetRoles?: string;
  location: string;
  tenureAndBackgroundSignals: string;
  inferredEmail: string;
  contactNumber?: string;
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
    inferredEmail: FieldProvenance;
    contactNumber?: FieldProvenance;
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
  companyContactNumber?: string | null;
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
    companyPhone?: string | null;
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
    targetRoles?: string;
    location: string;
    snippetSignals: string;
    inferredEmailPattern: string;
    inferredEmail: string;
    contactNumber?: string;
    outreachStatus: string;
    outreachNotes: string;
    confidenceScore: number;
    sourceLinks: string[];
  }>;
}

export interface AtsExportSettings {
  appOrEndpointUrl: string;
  endpointPath: string;
  customHeaderName?: string;
  customHeaderValue?: string;
  excludeClientDnp?: boolean;
  alsoSyncSupabase?: boolean;
}

export interface AtsSyncRecord {
  exportedAtUtc: string;
  targetUrl: string;
  companyCount: number;
  contactCount: number;
  jobCount: number;
}

export interface AtsExportCompanyRecord {
  externalId: string;
  company_id: string;
  companyName: string;
  company_name: string;
  name?: string;
  domain: string;
  industry?: string;
  website?: string;
  location?: string;
  notes?: string;
  companyNumber: string | null;
  companyStatus: string | null;
  companyPhone: string | null;
  region: string;
  companyTier: CompanyTier;
  hiringStatus: HiringStatus;
  hasActiveVacancy?: boolean;
  openRoleCount: number;
  salaryRange: string;
  currency: 'GBP' | 'ZAR';
  compType: 'ANNUAL' | 'DAY_RATE';
  coreTechStack: string[];
  estimatedEngTeamSize: string;
  sicSector: string;
  bdUrgencyScore: number;
  headhuntingAngle: string;
  recentHiringNews: string | null;
  isClientDoNotPoach: boolean;
  sourceLinks: string[];
  enrichedFields?: string[];
  missingFields?: string[];
  metadata?: Record<string, unknown>;
  leadStatus: 'LEAD';
}

export interface AtsExportContactRecord {
  externalId: string;
  companyExternalId: string;
  company_id: string;
  companyName: string;
  company_name: string;
  client_name: string;
  company: string;
  companyDomain: string;
  name: string;
  full_name: string;
  title: string;
  role: string;
  job_title?: string;
  roleType: string;
  seniority?: string;
  department: string;
  targetRoles: string;
  email: string;
  phone: string;
  linkedinUrl?: string | null;
  linkedin_url?: string | null;
  location: string;
  outreachStatus: string;
  notes: string;
  confidenceScore: number;
  sourceUrl: string | null;
  source_url?: string | null;
  isFallbackContact?: boolean;
  enrichedFields?: string[];
  missingFields?: string[];
  leadStatus: 'LEAD';
}

export interface AtsExportJobRecord {
  externalId: string;
  companyExternalId: string;
  company_id: string;
  contactExternalId?: string;
  contact_id?: string;
  contactName?: string;
  companyName: string;
  company_name: string;
  client_name: string;
  company: string;
  companyDomain: string;
  title: string;
  department?: string;
  location: string;
  employmentType?: string;
  employment_type?: string;
  workType?: string;
  work_type?: string;
  seniority: string;
  salaryRange: string;
  salary_range?: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: 'GBP' | 'ZAR';
  compType: 'ANNUAL' | 'DAY_RATE';
  daysOpen: number | null;
  techStack: string[];
  postedAt: string | null;
  sourceUrl: string | null;
  applyUrl?: string | null;
  apply_url?: string | null;
  job_description?: string;
  description?: string;
  descriptionPlain?: string;
  description_plain?: string;
  descriptionSummary?: string;
  description_summary?: string;
  sections?: JobDescriptionSections;
  leadStatus: 'LEAD';
  hiringStatus: HiringStatus;
  status?: 'LEAD';
}

export interface AtsExportLeadBundle {
  leadType: 'COMPANY_JOB_LEAD' | 'EXISTING_HIRER_PROSPECT';
  leadStatus: 'LEAD';
  companyExternalId?: string;
  company_id?: string;
  companyName: string;
  company_name?: string;
  companyDomain: string;
  companyPhone: string | null;
  companyNumber: string | null;
  region: string;
  companyTier: CompanyTier;
  hiringStatus: HiringStatus;
  hasActiveVacancy?: boolean;
  bdUrgencyScore: number;
  salaryRange: string;
  techStack: string[];
  headhuntingAngle: string;
  contacts: Array<{
    id?: string;
    company_id: string;
    company_name: string;
    client_name?: string;
    company: string;
    name: string;
    full_name?: string;
    title: string;
    role?: string;
    roleType: string;
    seniority?: string;
    department: string;
    email: string;
    phone: string;
    linkedinUrl?: string | null;
    linkedin_url?: string | null;
    targetRoles: string;
    sourceUrl: string | null;
    source_url?: string | null;
    isFallbackContact?: boolean;
  }>;
  jobs: Array<{
    id?: string;
    company_id: string;
    company_name: string;
    client_name?: string;
    contactId?: string;
    contact_id?: string;
    contactName?: string;
    title: string;
    department?: string;
    company?: string;
    location: string;
    employmentType?: string;
    workType?: string;
    seniority: string;
    salaryRange: string;
    techStack: string[];
    daysOpen: number | null;
    sourceUrl: string | null;
    applyUrl?: string | null;
    apply_url?: string | null;
    description?: string;
    descriptionPlain?: string;
    description_plain?: string;
    descriptionSummary?: string;
    description_summary?: string;
    sections?: JobDescriptionSections;
  }>;
  sourceLinks: string[];
}

export interface AtsLeadExportPayload {
  schema?: 'expertism.transfer.v1';
  sourceApp: 'Expertism 360 Niche Recruitment Market Mapper';
  targetApp: 'Expertism_ATS';
  action: 'PUBLISH_MARKET_MAP_LEADS';
  isTestPayload?: boolean;
  exportedAt: string;
  map: {
    id: string;
    name: string;
    country: MarketCountry;
    regions: string[];
    primaryTitles: string[];
    expandedTitles: string[];
    skills: string[];
    seniority: string;
  };
  summary: {
    companyCount: number;
    contactCount: number;
    jobCount: number;
    activeVacancyCompanyCount?: number;
    existingHirerCount?: number;
    missingParentContactCount?: number;
    missingParentJobCount?: number;
  };
  clients?: ExpertismTransferClient[];
  companies: AtsExportCompanyRecord[];
  contacts: AtsExportContactRecord[];
  jobs: AtsExportJobRecord[];
  leads?: AtsExportLeadBundle[];
  data?: ExpertismTransferEnvelopeV1['data'];
}

export interface ExpertismTransferContact {
  id: string;
  companyId: string;
  company_id: string;
  companyName: string;
  company_name: string;
  client_name: string;
  company: string;
  companyDomain?: string;
  name: string;
  full_name: string;
  title: string;
  role: string;
  job_title?: string;
  roleType: string;
  seniority?: string;
  department: string;
  targetRoles: string;
  email: string;
  phone: string;
  linkedinUrl?: string | null;
  linkedin_url?: string | null;
  location: string;
  outreachStatus: string;
  notes: string;
  confidenceScore: number;
  sourceUrl: string | null;
  source_url?: string | null;
  isFallbackContact?: boolean;
  enrichedFields?: string[];
  missingFields?: string[];
}

export interface ExpertismTransferClient {
  id: string;
  company_id: string;
  companyName: string;
  company_name: string;
  name: string;
  domain: string;
  industry: string;
  website: string;
  location: string;
  notes: string;
  metadata?: Record<string, unknown>;
  companyNumber: string | null;
  companyStatus: string | null;
  companyPhone: string | null;
  region: string;
  companyTier: CompanyTier;
  hiringStatus: HiringStatus;
  hasActiveVacancy?: boolean;
  openRoleCount: number;
  salaryRange: string;
  currency: 'GBP' | 'ZAR';
  compType: 'ANNUAL' | 'DAY_RATE';
  coreTechStack: string[];
  estimatedEngTeamSize: string;
  sicSector: string;
  bdUrgencyScore: number;
  headhuntingAngle: string;
  recentHiringNews: string | null;
  isClientDoNotPoach: boolean;
  sourceLinks: string[];
  leadStatus: 'LEAD';
  contacts?: ExpertismTransferContact[];
  job_specs?: ExpertismTransferJob[];
  enrichedFields?: string[];
  missingFields?: string[];
  enrichmentProvider?: string;
}

export interface ExpertismTransferJob {
  id: string;
  clientId: string;
  companyId: string;
  company_id: string;
  contactId?: string;
  contact_id?: string;
  contactName?: string;
  contactTitle?: string;
  contactMatchReason?: string;
  companyName: string;
  company_name: string;
  client_name: string;
  company: string;
  companyDomain: string;
  title: string;
  department?: string;
  location: string;
  employmentType?: string;
  employment_type?: string;
  workType?: string;
  work_type?: string;
  seniority: string;
  salaryRange: string;
  salary_range?: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: 'GBP' | 'ZAR';
  compType: 'ANNUAL' | 'DAY_RATE';
  daysOpen: number | null;
  techStack: string[];
  postedAt: string | null;
  sourceUrl: string | null;
  applyUrl?: string | null;
  apply_url?: string | null;
  job_description?: string;
  description?: string;
  descriptionPlain?: string;
  description_plain?: string;
  descriptionSummary?: string;
  description_summary?: string;
  sections?: JobDescriptionSections;
  hiringStatus: HiringStatus;
  status: 'LEAD';
}

export interface ExpertismTransferEmailTemplate {
  id: string;
  clientId: string;
  company_id?: string;
  companyName: string;
  company_name?: string;
  templateType: 'BD_PITCH' | 'CANDIDATE_HOOK';
  subject: string;
  body: string;
}

export interface ExpertismTransferEnvelopeV1 {
  schema: 'expertism.transfer.v1';
  sourceApp: 'Expertism Talent Hub';
  targetApp: 'Expertism_ATS';
  exportedAt: string;
  mapContext: {
    id: string;
    name: string;
    country: MarketCountry;
    regions: string[];
    primaryTitles: string[];
    expandedTitles: string[];
    skills: string[];
    seniority: string;
  };
  clients?: ExpertismTransferClient[];
  contacts?: ExpertismTransferContact[];
  jobs?: ExpertismTransferJob[];
  data: {
    clients: ExpertismTransferClient[];
    contacts: ExpertismTransferContact[];
    jobs: ExpertismTransferJob[];
    candidates: Record<string, unknown>[];
    submissions: Record<string, unknown>[];
    resumes: Record<string, unknown>[];
    emailTemplates: ExpertismTransferEmailTemplate[];
  };
}

export type ContactMatchReason =
  | 'role_title_match'
  | 'hiring_manager_match'
  | 'primary_company_contact'
  | 'fallback_contact';

export interface RestructuredFieldAudit {
  enrichedFields: string[];
  missingFields: string[];
}

export interface RestructuredContact {
  id: string;
  companyId: string;
  companyName: string;
  name: string;
  jobTitle: string;
  roleType: string;
  seniority: string;
  department: string;
  targetRoles: string;
  phone: string;
  email: string;
  linkedinUrl: string | null;
  location: string;
  outreachStatus: string;
  notes: string;
  isFallbackContact: boolean;
  sourceMetadata: {
    confidenceScore: number;
    sourceUrl: string | null;
    sourceTitle: string | null;
    sourceChannel: string | null;
    provenance: 'live_enriched' | 'cached_intel' | 'mapper_baseline' | 'fallback_contact';
  };
  audit: RestructuredFieldAudit;
}

export interface RestructuredJobSpec {
  id: string;
  companyId: string;
  contactId: string;
  contactName: string;
  contactTitle: string;
  contactMatchReason: ContactMatchReason;
  companyName: string;
  companyDomain: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  workType: string;
  seniority: string;
  salaryRange: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: 'GBP' | 'ZAR';
  compType: 'ANNUAL' | 'DAY_RATE';
  daysOpen: number | null;
  techStack: string[];
  postedAt: string | null;
  sourceUrl: string | null;
  applyUrl?: string | null;
  descriptionPlain: string;
  descriptionSummary: string;
  sections: JobDescriptionSections;
  hiringStatus: HiringStatus;
  status: 'LEAD';
}

export interface RestructuredCompanyRecord {
  id: string;
  normalizedKey: string;
  companyName: string;
  domain: string;
  industry: string;
  website: string;
  location: string;
  notes: string;
  companyNumber: string | null;
  companyStatus: string | null;
  companyPhone: string | null;
  registeredOfficeAddress: string | null;
  region: string;
  companyTier: CompanyTier;
  hiringStatus: HiringStatus;
  has_active_vacancy: boolean;
  openRoleCount: number;
  salaryRange: string;
  currency: 'GBP' | 'ZAR';
  compType: 'ANNUAL' | 'DAY_RATE';
  coreTechStack: string[];
  estimatedEngTeamSize: string;
  sicSector: string;
  bdUrgencyScore: number;
  headhuntingAngle: string;
  recentHiringNews: string | null;
  registryUrl: string | null;
  isClientDoNotPoach: boolean;
  sourceLinks: string[];
  enrichmentProvider: string;
  lastEnrichedAtUtc: string | null;
  audit: RestructuredFieldAudit;
  contacts: RestructuredContact[];
  job_specs: RestructuredJobSpec[];
}

export interface RestructuredLeadBundle {
  generatedAt: string;
  deduplicatedFromCount: number;
  companies: RestructuredCompanyRecord[];
  contacts: RestructuredContact[];
  jobSpecs: RestructuredJobSpec[];
  warnings: string[];
  summary: {
    companyCount: number;
    activeVacancyCompanyCount: number;
    existingHirerCount: number;
    contactCount: number;
    linkedContactCount: number;
    missingParentContactCount: number;
    namedContactCount: number;
    fallbackContactCount: number;
    jobSpecCount: number;
    linkedJobSpecCount: number;
    missingParentJobCount: number;
    enrichedCompaniesCount: number;
    enrichedContactsCount: number;
    contactsWithEmail: number;
    contactsWithPhone: number;
    contactsWithLinkedIn: number;
  };
}

export interface EnrichmentPassProgress {
  active: boolean;
  total: number;
  completed: number;
  enrichedCount: number;
  skippedCount: number;
  failedCount: number;
  currentCompanyName: string | null;
}

export interface BatchPublishProgress {
  active: boolean;
  target: 'ats' | 'crm';
  totalBatches: number;
  completedBatches: number;
  totalCompanies: number;
  processedCompanies: number;
  succeededCompanies: number;
  failedCompanies: number;
  currentBatchLabel: string | null;
}
