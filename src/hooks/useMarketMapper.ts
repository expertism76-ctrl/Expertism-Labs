import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import {
  AtsExportSettings,
  AtsLeadExportPayload,
  AtsSyncRecord,
  BatchPublishProgress,
  CompanyDecisionMakerIntel,
  CrmSyncRecord,
  ExpertismTransferEnvelopeV1,
  ExtractedDecisionMakerRecord,
  MARKET_META,
  MarketCountry,
  MarketMapCompany,
  MarketMapPreset,
  MarketMapSearchParams,
  OutreachPack,
  RestructuredLeadBundle,
  SavedMarketMap,
  SweepMetadata,
  ZohoCrmSettings,
} from '../types/marketMap';
import { exportCompaniesToCsv } from '../utils/marketMapUtils';
import {
  buildZohoCrmPayload,
  clearZohoCrmSettings,
  dispatchZohoWebhook,
  dispatchZohoWebhookBatched,
  readZohoCrmSettings,
  saveZohoCrmSettings,
} from '../utils/crmWebhook';
import {
  buildAtsLeadExportPayload,
  buildUnifiedTransferEnvelope,
  clearAtsSettings,
  dispatchAtsExport,
  dispatchAtsExportBatched,
  formatTransferCountsSummary,
  PostMessageHandoffResult,
  readAtsSettings,
  restructureCompaniesForAts,
  runPrePublishEnrichmentPass,
  saveAtsSettings,
  sendPayloadViaPostMessage,
  STORAGE_ATS_HISTORY_KEY,
} from '../utils/atsExport';
import {
  isPlaceholderContactName,
  normalizeCompanyDisplayName,
  normalizeCompanyNameForDedup,
} from '../utils/atsLeadRestructurer';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

import { buildDefaultMarketPresets } from '../data/defaultPresets';

const STORAGE_MAPS_KEY = 'expertism_saved_market_maps_v1';
const STORAGE_ACTIVE_ID_KEY = 'expertism_active_market_map_id_v1';
const STORAGE_DNP_KEY = 'expertism_client_dnp_keys_v1';
const STORAGE_DM_INTEL_KEY = 'expertism_dm_xray_intel_v1';
const STORAGE_OUTREACH_KEY = 'expertism_outreach_packs_v1';
const STORAGE_CRM_SENT_KEY = 'expertism_crm_sent_companies_v1';
const STORAGE_ATS_SENT_KEY = 'expertism_ats_sent_companies_v1';
const STORAGE_PRESETS_KEY = 'expertism_market_presets_v1';
const STORAGE_PRESETS_INIT_KEY = 'expertism_market_presets_initialized_v1';
const STORAGE_PRESETS_DELETED_BUILTIN_KEY = 'expertism_deleted_builtin_presets_v1';
const STORAGE_ACTIVE_PRESET_ID_KEY = 'expertism_active_preset_id_v1';

export interface BulkCrmProgress {
  active: boolean;
  total: number;
  completed: number;
  succeeded: number;
  failed: number;
  currentCompanyName: string | null;
  summaryMessage: string | null;
}

export const MASTER_ALL_PRESETS_ID = '__master_all_presets__';
export const CATEGORY_PRESET_PREFIX = '__category_preset__::';

const DEFAULT_PARAMS: MarketMapSearchParams = {
  country: 'UK',
  regions: ['All UK'],
  primaryTitles: ['Backend Software Engineer'],
  skills: [
    'Java / Spring Boot',
    'C# / .NET Core',
    'Go',
    'Node.js / TypeScript',
    'Python',
    'PostgreSQL',
    'MySQL',
    'MongoDB',
    'Redis',
    'REST / gRPC',
    'Git',
    'Docker',
  ],
  skillsInputMode: 'tags',
  seniority: 'Senior',
};

const LEGACY_STARTER_IDS = new Set([
  'preset-starter-london-java',
  'preset-starter-manchester-platform',
  'preset-starter-uk-python-ai',
  'builtin-uk-ta-tech-recruitment-delivery-onboarding',
]);

function readDeletedBuiltinIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_PRESETS_DELETED_BUILTIN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function loadInitialPresets(): MarketMapPreset[] {
  const defaults = buildDefaultMarketPresets();
  try {
    const deletedSet = new Set(readDeletedBuiltinIds());
    const raw = localStorage.getItem(STORAGE_PRESETS_KEY);
    const existing: MarketMapPreset[] = raw ? (JSON.parse(raw) as MarketMapPreset[]) : [];
    const validExisting = Array.isArray(existing)
      ? existing.filter((p) => p && typeof p.id === 'string' && !LEGACY_STARTER_IDS.has(p.id))
      : [];

    const existingById = new Map(validExisting.map((p) => [p.id, p]));
    const mergedBuiltIns: MarketMapPreset[] = [];
    for (const def of defaults) {
      if (deletedSet.has(def.id)) continue;
      const saved = existingById.get(def.id);
      if (saved) {
        mergedBuiltIns.push({
          ...def,
          ...saved,
          vertical: saved.vertical || def.vertical,
          isBuiltIn: true,
          params: {
            ...def.params,
            ...saved.params,
            roleSkillMatrix:
              saved.params?.roleSkillMatrix || def.params.roleSkillMatrix,
          },
          activeExpandedTitles:
            saved.activeExpandedTitles || def.activeExpandedTitles,
        });
        existingById.delete(def.id);
      } else {
        mergedBuiltIns.push(def);
      }
    }

    const customPresets = validExisting.filter(
      (p) => !defaults.some((d) => d.id === p.id)
    );
    const merged = [...customPresets, ...mergedBuiltIns];

    localStorage.setItem(STORAGE_PRESETS_INIT_KEY, 'true');
    localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return defaults;
  }
}

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildFallbackExpandedTitles(primaryTitles: string[]): string[] {
  const base = primaryTitles.map((t) => t.trim()).filter(Boolean);
  const seed = (base[0] || 'Software Engineer').toLowerCase();
  const joinedLower = base.join(' ').toLowerCase();
  const extras =
    joinedLower.includes('recruiter') ||
    joinedLower.includes('talent partner') ||
    joinedLower.includes('sourcer') ||
    joinedLower.includes('onboarding') ||
    joinedLower.includes('recops') ||
    joinedLower.includes('talent delivery')
      ? [
          'Technical / IT Recruiter',
          'Talent Partner (Embedded / Strategic TA)',
          'Internal Recruiter (In-House Corporate TA)',
          'Recruitment / Talent Delivery Manager',
          'Onboarding Specialist (People / Tech Onboarding)',
          'Technical Sourcer / Talent Researcher',
          'Recruitment Operations (RecOps) Specialist',
          'Hiring Manager / Engineering Lead (Interviewing & Calibration Role)',
          'Head of Talent Acquisition',
        ]
      : seed.includes('enterprise architect') || seed.includes('digital transformation architect')
      ? [
          'Enterprise Architect',
          'Digital Transformation Architect',
          'Chief Architect',
          'Principal Enterprise Architect',
          'Cloud & Enterprise Architect',
          'Business & Technology Architect',
          'TOGAF Enterprise Architect',
        ]
      : seed.includes('programme') || seed.includes('delivery manager')
      ? [
          'Digital Transformation Programme Manager',
          'Technical Delivery Manager',
          'Engineering Delivery Manager',
          'Head of Delivery',
          'Agile Programme Manager',
          'IT Transformation Manager',
          'Senior Technical Project Manager',
        ]
      : seed.includes('erp') || seed.includes('crm') || seed.includes('sap') || seed.includes('salesforce')
      ? [
          'SAP S/4HANA Consultant',
          'Salesforce Technical Consultant',
          'Microsoft Dynamics 365 Consultant',
          'ERP Solutions Architect',
          'CRM Technical Lead',
          'Salesforce Platform Developer',
          'SAP ABAP / Fiori Developer',
        ]
      : seed.includes('business analyst') || seed.includes('systems analyst')
      ? [
          'Technical Business Analyst',
          'Digital Systems Analyst',
          'Lead Business Analyst',
          'Senior Systems Analyst',
          'Agile Business Analyst',
          'API / Integration Business Analyst',
        ]
      : seed.includes('product owner') || seed.includes('product manager')
      ? [
          'Technical Product Manager',
          'Digital Product Owner',
          'Senior Product Manager',
          'Platform Product Manager',
          'Lead Product Owner',
          'API / Data Product Manager',
        ]
      : seed.includes('frontend')
      ? [
          'Frontend Software Engineer',
          'Senior Frontend Developer',
          'React / TypeScript Engineer',
          'UI Software Engineer',
          'Web Application Engineer',
          'Lead Frontend Engineer',
          'Principal Frontend Engineer',
        ]
      : seed.includes('full-stack') || seed.includes('full stack')
      ? [
          'Full-Stack Software Engineer',
          'Senior Full Stack Developer',
          'Product Software Engineer',
          'TypeScript Full Stack Engineer',
          'Lead Full Stack Engineer',
          'Staff Full-Stack Engineer',
        ]
      : seed.includes('mobile') || seed.includes('ios') || seed.includes('android')
      ? [
          'Mobile Application Developer',
          'Senior iOS Engineer (Swift)',
          'Senior Android Engineer (Kotlin)',
          'React Native Developer',
          'Flutter Mobile Engineer',
          'Lead Mobile Engineer',
        ]
      : seed.includes('sdet') || seed.includes('qa automation')
      ? [
          'SDET',
          'QA Automation Engineer',
          'Software Engineer in Test',
          'Principal QA Engineer',
          'Test Automation Architect',
          'Quality Engineering Lead',
        ]
      : seed.includes('solutions') || seed.includes('software architect')
      ? [
          'Solutions Architect',
          'Software Architect',
          'Principal Systems Architect',
          'Cloud Solutions Architect',
          'Distributed Systems Architect',
          'Staff Architecture Lead',
        ]
      : seed.includes('analytics engineer')
      ? [
          'Analytics Engineer',
          'Senior dbt Engineer',
          'BI & Analytics Engineer',
          'Data Warehouse Engineer',
          'Lead Analytics Engineer',
        ]
      : seed.includes('data analyst') || seed.includes('bi')
      ? [
          'Data Analyst',
          'Business Intelligence Developer',
          'Senior Power BI Developer',
          'Looker / Tableau Developer',
          'Lead BI Analyst',
          'Product Data Analyst',
        ]
      : seed.includes('data architect')
      ? [
          'Data Architect',
          'Principal Data Architect',
          'Cloud Data Architect',
          'Enterprise Data Architect',
          'Lakehouse Architect',
          'Head of Data Architecture',
        ]
      : seed.includes('dba') || seed.includes('database')
      ? [
          'Database Administrator (DBA)',
          'Database Reliability Engineer (DBRE)',
          'Senior PostgreSQL DBA',
          'SQL Server DBA',
          'Principal Database Engineer',
          'Cloud Data Platform DBA',
        ]
      : seed.includes('data engineer')
      ? [
          'Data Engineer',
          'Senior Data Engineer',
          'Cloud Data Platform Engineer',
          'Databricks / Spark Engineer',
          'Snowflake Data Engineer',
          'Lead Data Engineer',
          'Staff Data Engineer',
        ]
      : seed.includes('mlops')
      ? [
          'MLOps Engineer',
          'Senior ML Platform Engineer',
          'AI Infrastructure & MLOps Engineer',
          'Machine Learning Infrastructure Engineer',
          'Lead MLOps Engineer',
        ]
      : seed.includes('computer vision') || seed.includes('nlp')
      ? [
          'Computer Vision Engineer',
          'NLP Engineer',
          'Applied Deep Learning Engineer',
          'Research Engineer (CV / NLP)',
          'Multimodal AI Engineer',
        ]
      : seed.includes('data scientist')
      ? [
          'Data Scientist',
          'Senior Data Scientist',
          'Applied Scientist',
          'Decision Scientist',
          'Principal Data Scientist',
          'Quantitative Data Scientist',
        ]
      : seed.includes('machine learning') || seed.includes('mle')
      ? [
          'Machine Learning Engineer',
          'Senior ML Engineer',
          'Applied ML Engineer',
          'Staff Machine Learning Engineer',
          'Production ML Systems Engineer',
        ]
      : seed.includes('rpa') || seed.includes('process automation')
      ? [
          'RPA Developer',
          'Intelligent Automation Engineer',
          'UiPath Lead Developer',
          'Blue Prism Engineer',
          'Power Automate Developer',
        ]
      : seed.includes('workflow') || seed.includes('low-code')
      ? [
          'Workflow Automation Engineer',
          'Low-Code Automation Developer',
          'n8n / Integration Engineer',
          'Business Systems Automation Engineer',
          'RevOps / AI Workflow Engineer',
        ]
      : seed.includes('devsecops')
      ? [
          'DevSecOps Engineer',
          'Senior Security Automation Engineer',
          'CI/CD Security Engineer',
          'Platform Security Engineer',
          'Lead DevSecOps Engineer',
        ]
      : seed.includes('cloud security')
      ? [
          'Cloud Security Engineer',
          'Cloud Security Developer',
          'AWS / Azure Security Engineer',
          'Senior Cloud Infrastructure Security Engineer',
          'Principal Cloud Security Engineer',
        ]
      : seed.includes('appsec') || seed.includes('application security')
      ? [
          'Application Security Engineer',
          'Product Security Engineer',
          'Senior AppSec Engineer',
          'Lead Software Security Engineer',
          'API Security Engineer',
        ]
      : seed.includes('penetration') || seed.includes('offensive')
      ? [
          'Penetration Tester',
          'Offensive Security Engineer',
          'Red Team Operator',
          'Senior Security Consultant (CREST)',
          'Principal Ethical Hacker',
        ]
      : seed.includes('soc') || seed.includes('detection') || seed.includes('incident response')
      ? [
          'Detection Engineer',
          'SOC Analyst (Tier 2 / Tier 3)',
          'Incident Response Engineer',
          'Threat Hunting & SIEM Engineer',
          'Security Operations Lead',
        ]
      : seed.includes('cyber security architect') || seed.includes('security architect')
      ? [
          'Cyber Security Architect',
          'Principal Security Architect',
          'Enterprise Security Architect',
          'Zero Trust Cloud Security Architect',
          'Head of Security Architecture',
        ]
      : seed.includes('llm') || seed.includes('fine-tuning') || seed.includes('foundation model')
      ? [
          'LLM Engineer',
          'Foundation Model Engineer',
          'Post-Training / Fine-Tuning Engineer',
          'Applied LLM Research Engineer',
          'Generative AI Model Engineer',
        ]
      : seed.includes('agent') || seed.includes('orchestration')
      ? [
          'AI Agent Engineer',
          'Agentic Systems Engineer',
          'LLM Orchestration Engineer',
          'Multi-Agent Systems Developer',
          'Applied AI Automation Engineer',
        ]
      : seed.includes('inference') || seed.includes('ai platform')
      ? [
          'AI Platform Engineer',
          'ML / LLM Inference Engineer',
          'GPU Infrastructure Engineer',
          'AI Systems & Serving Engineer',
          'Principal AI Infrastructure Engineer',
        ]
      : seed.includes('evaluation') || seed.includes('guardrails') || seed.includes('safety')
      ? [
          'AI Evaluation Engineer',
          'AI Safety & Guardrails Engineer',
          'LLM Quality & Red Team Engineer',
          'Responsible AI Engineer',
          'Model Evaluation Lead',
        ]
      : seed.includes('ai engineer') || seed.includes('generative ai')
      ? [
          'AI Engineer',
          'Generative AI Developer',
          'Applied AI Software Engineer',
          'Senior RAG / LLM Engineer',
          'Lead AI Product Engineer',
        ]
      : seed.includes('java') || seed.includes('jvm') || seed.includes('backend')
      ? [
          'Backend Software Engineer',
          'Senior Backend Engineer',
          'Java / Spring Boot Engineer',
          'Go / Distributed Systems Engineer',
          '.NET Core Backend Engineer',
          'Node.js / TypeScript Backend Engineer',
          'Principal Backend Engineer',
        ]
      : seed.includes('platform') || seed.includes('devops') || seed.includes('sre')
      ? [
          'Platform Engineer',
          'Site Reliability Engineer (SRE)',
          'Senior DevOps Engineer',
          'Cloud Infrastructure Engineer',
          'Kubernetes Platform Engineer',
          'Staff Infrastructure Engineer',
        ]
      : [
          'Software Engineer',
          'Senior Software Engineer',
          'Backend Software Engineer',
          'Full Stack Engineer',
          'Staff Software Engineer',
          'Principal Software Engineer',
          'Platform Engineer',
          'Engineering Lead',
        ];

  if (base.length >= 4) {
    return Array.from(new Set(base)).slice(0, 60);
  }
  return Array.from(new Set([...base, ...extras])).slice(0, Math.max(12, base.length));
}

export function useMarketMapper() {
  const [savedMaps, setSavedMaps] = useState<SavedMarketMap[]>(() =>
    readStorageJson<SavedMarketMap[]>(STORAGE_MAPS_KEY, [])
  );
  const [activeMapId, setActiveMapId] = useState<string | null>(() => {
    const stored = localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
    if (stored) return stored;
    const maps = readStorageJson<SavedMarketMap[]>(STORAGE_MAPS_KEY, []);
    return maps[0]?.id ?? null;
  });
  const [clientDnpKeys, setClientDnpKeys] = useState<string[]>(() =>
    readStorageJson<string[]>(STORAGE_DNP_KEY, [])
  );
  const [decisionMakerIntelByCompany, setDecisionMakerIntelByCompany] = useState<
    Record<string, CompanyDecisionMakerIntel>
  >(() => readStorageJson<Record<string, CompanyDecisionMakerIntel>>(STORAGE_DM_INTEL_KEY, {}));

  const [presets, setPresets] = useState<MarketMapPreset[]>(() => loadInitialPresets());
  const [deletedBuiltinIds, setDeletedBuiltinIds] = useState<string[]>(() =>
    readDeletedBuiltinIds()
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(() => {
    try {
      const initial = loadInitialPresets();
      const stored = localStorage.getItem(STORAGE_ACTIVE_PRESET_ID_KEY);
      if (stored && initial.some((p) => p.id === stored)) return stored;
      const preferred =
        initial.find((p) => p.id === 'builtin-backend-software-engineer') || initial[0];
      return preferred?.id ?? null;
    } catch {
      return null;
    }
  });

  const activeMap = useMemo(
    () => savedMaps.find((m) => m.id === activeMapId) || null,
    [savedMaps, activeMapId]
  );

  const [params, setParams] = useState<MarketMapSearchParams>(() => {
    if (activeMap?.params) {
      return { ...activeMap.params, country: activeMap.params.country || 'UK' };
    }
    const initialPreset = presets.find((p) => p.id === activePresetId);
    return initialPreset ? { ...initialPreset.params } : DEFAULT_PARAMS;
  });
  const [expandedTitles, setExpandedTitles] = useState<string[]>(
    () =>
      activeMap?.expandedTitles ||
      buildFallbackExpandedTitles(params.primaryTitles)
  );
  const [activeExpandedTitles, setActiveExpandedTitles] = useState<string[]>(
    () =>
      activeMap?.activeExpandedTitles ||
      buildFallbackExpandedTitles(params.primaryTitles)
  );

  const [isExpanding, setIsExpanding] = useState(false);
  const [isMapping, setIsMapping] = useState(false);
  const [isDeepening, setIsDeepening] = useState(false);
  const [isSyncingSupabase, setIsSyncingSupabase] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const [crmSettings, setCrmSettings] = useState<ZohoCrmSettings>(() => readZohoCrmSettings());
  const [crmSentByCompany, setCrmSentByCompany] = useState<Record<string, CrmSyncRecord>>(() =>
    readStorageJson<Record<string, CrmSyncRecord>>(STORAGE_CRM_SENT_KEY, {})
  );
  const [sendingCrmKeys, setSendingCrmKeys] = useState<Record<string, boolean>>({});
  const [bulkCrmProgress, setBulkCrmProgress] = useState<BulkCrmProgress>({
    active: false,
    total: 0,
    completed: 0,
    succeeded: 0,
    failed: 0,
    currentCompanyName: null,
    summaryMessage: null,
  });
  const cancelBulkCrmRef = useRef(false);

  const [atsSettings, setAtsSettings] = useState<AtsExportSettings>(() => readAtsSettings());
  const [lastAtsExport, setLastAtsExport] = useState<AtsSyncRecord | null>(() =>
    readStorageJson<AtsSyncRecord | null>(STORAGE_ATS_HISTORY_KEY, null)
  );
  const [atsSentByCompany, setAtsSentByCompany] = useState<Record<string, AtsSyncRecord>>(() =>
    readStorageJson<Record<string, AtsSyncRecord>>(STORAGE_ATS_SENT_KEY, {})
  );
  const [isExportingToAts, setIsExportingToAts] = useState(false);
  const [outreachByCompany, setOutreachByCompany] = useState<Record<string, OutreachPack>>(() =>
    readStorageJson<Record<string, OutreachPack>>(STORAGE_OUTREACH_KEY, {})
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MAPS_KEY, JSON.stringify(savedMaps));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [savedMaps]);

  useEffect(() => {
    try {
      if (activeMapId) localStorage.setItem(STORAGE_ACTIVE_ID_KEY, activeMapId);
      else localStorage.removeItem(STORAGE_ACTIVE_ID_KEY);
    } catch {
      // Ignore
    }
  }, [activeMapId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DNP_KEY, JSON.stringify(clientDnpKeys));
    } catch {
      // Ignore
    }
  }, [clientDnpKeys]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DM_INTEL_KEY, JSON.stringify(decisionMakerIntelByCompany));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [decisionMakerIntelByCompany]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CRM_SENT_KEY, JSON.stringify(crmSentByCompany));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [crmSentByCompany]);

  useEffect(() => {
    try {
      if (lastAtsExport) {
        localStorage.setItem(STORAGE_ATS_HISTORY_KEY, JSON.stringify(lastAtsExport));
      } else {
        localStorage.removeItem(STORAGE_ATS_HISTORY_KEY);
      }
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [lastAtsExport]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ATS_SENT_KEY, JSON.stringify(atsSentByCompany));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [atsSentByCompany]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OUTREACH_KEY, JSON.stringify(outreachByCompany));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [outreachByCompany]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRESETS_INIT_KEY, 'true');
      localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(presets));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [presets]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_PRESETS_DELETED_BUILTIN_KEY,
        JSON.stringify(deletedBuiltinIds)
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [deletedBuiltinIds]);

  useEffect(() => {
    try {
      if (activePresetId) localStorage.setItem(STORAGE_ACTIVE_PRESET_ID_KEY, activePresetId);
      else localStorage.removeItem(STORAGE_ACTIVE_PRESET_ID_KEY);
    } catch {
      // Ignore
    }
  }, [activePresetId]);

  const dnpKeySet = useMemo(() => new Set(clientDnpKeys), [clientDnpKeys]);

  const applyDnpFlags = useCallback(
    (companies: MarketMapCompany[]): MarketMapCompany[] =>
      companies.map((c) => ({
        ...c,
        isClientDnp: dnpKeySet.has(c.normalizedKey),
      })),
    [dnpKeySet]
  );

  const activeCompanies = useMemo(
    () => applyDnpFlags(activeMap?.companies || []),
    [activeMap, applyDnpFlags]
  );

  const expandTitles = useCallback(
    async (customParams?: MarketMapSearchParams): Promise<string[]> => {
      const target = customParams || params;
      if (target.primaryTitles.length === 0) return [];
      setIsExpanding(true);
      try {
        const res = await fetch('/api/market-map/expand-titles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            country: target.country || 'UK',
            jobTitles: target.primaryTitles,
            skills: target.skills,
            skillsBoolean:
              target.skillsInputMode === 'boolean' || Boolean(target.skillsBoolean?.trim())
                ? target.skillsBoolean
                : undefined,
            seniority: target.seniority,
            regions: target.regions,
          }),
        });
        if (!res.ok) {
          const fallback = buildFallbackExpandedTitles(target.primaryTitles);
          setExpandedTitles(fallback);
          setActiveExpandedTitles(fallback);
          return fallback;
        }
        const json = (await res.json()) as { expandedTitles?: string[] };
        const expanded =
          json.expandedTitles && json.expandedTitles.length > 0
            ? json.expandedTitles
            : buildFallbackExpandedTitles(target.primaryTitles);
        setExpandedTitles(expanded);
        setActiveExpandedTitles(expanded);
        return expanded;
      } catch {
        const fallback = buildFallbackExpandedTitles(target.primaryTitles);
        setExpandedTitles(fallback);
        setActiveExpandedTitles(fallback);
        return fallback;
      } finally {
        setIsExpanding(false);
      }
    },
    [params]
  );

  const switchCountry = useCallback(
    (nextCountry: MarketCountry) => {
      const meta = MARKET_META[nextCountry];
      setParams((prev) => {
        if ((prev.country || 'UK') === nextCountry) return prev;
        const nextRegions =
          prev.regions.some((r) => r.startsWith('All '))
            ? [meta.allRegion]
            : [meta.defaultRegion];
        return {
          ...prev,
          country: nextCountry,
          regions: nextRegions,
        };
      });
      toast.info(`Switched market scope to ${meta.label} (${meta.currencyCode})`);
    },
    []
  );

  const mapFullMarket = useCallback(
    async (
      overrideParams?: MarketMapSearchParams,
      overrideActiveExpandedTitles?: string[]
    ) => {
      const rawParams = overrideParams || params;
      const country: MarketCountry = rawParams.country || 'UK';
      const searchParams: MarketMapSearchParams = { ...rawParams, country };
      const meta = MARKET_META[country];

      if (searchParams.primaryTitles.length === 0) {
        toast.error('Add at least one primary job title before mapping.');
        return;
      }
      if (searchParams.regions.length === 0) {
        toast.error(`Select at least one ${meta.shortLabel} region.`);
        return;
      }

      setIsMapping(true);
      setMapError(null);

      try {
        // Step 1: Expand job titles dynamically unless caller supplied preset expanded pills
        const expandedList =
          overrideActiveExpandedTitles && overrideActiveExpandedTitles.length > 0
            ? overrideActiveExpandedTitles
            : await expandTitles(searchParams);

        if (overrideActiveExpandedTitles && overrideActiveExpandedTitles.length > 0) {
          setExpandedTitles((prev) =>
            Array.from(new Set([...overrideActiveExpandedTitles, ...prev]))
          );
          setActiveExpandedTitles(overrideActiveExpandedTitles);
        }

        // Step 2: Execute multi-segment parallel sweep
        const res = await fetch('/api/market-map/sweep', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            country,
            regions: searchParams.regions,
            primaryTitles: searchParams.primaryTitles,
            expandedTitles: expandedList,
            skills: searchParams.skills,
            skillsBoolean:
              searchParams.skillsInputMode === 'boolean' || Boolean(searchParams.skillsBoolean?.trim())
                ? searchParams.skillsBoolean
                : undefined,
            roleSkillMatrix: searchParams.roleSkillMatrix,
            seniority: searchParams.seniority,
            excludeCompanies: [],
            isDeepen: false,
            deepenRound: 0,
          }),
        });

        const payload = (await res.json()) as {
          companies?: MarketMapCompany[];
          sweepMetadata?: SweepMetadata;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(payload.error || 'Market sweep failed.');
        }

        const companies = applyDnpFlags(payload.companies || []);
        const nowIso = new Date().toISOString();
        const regionTitle = searchParams.regions.slice(0, 2).join(', ');
        const titleLabel =
          searchParams.primaryTitles.length > 2
            ? `${searchParams.primaryTitles[0]} +${searchParams.primaryTitles.length - 1} roles`
            : searchParams.primaryTitles.join(' & ');
        const mapName = `${meta.shortLabel} · ${titleLabel} · ${regionTitle}${
          searchParams.regions.length > 2 ? ` +${searchParams.regions.length - 2}` : ''
        }`;

        const newMap: SavedMarketMap = {
          id: `map-${Date.now()}`,
          name: mapName,
          createdAtUtc: nowIso,
          updatedAtUtc: nowIso,
          params: searchParams,
          expandedTitles: expandedList,
          activeExpandedTitles: expandedList,
          companies,
          sweepMetadata: payload.sweepMetadata || {
            country,
            passesExecuted: [],
            adzunaCount: 0,
            companiesHouseCount: 0,
            geminiCount: companies.length,
            deepenRounds: 0,
            warnings: [],
          },
        };

        setSavedMaps((prev) => [newMap, ...prev]);
        setActiveMapId(newMap.id);

        if (newMap.sweepMetadata.warnings.length > 0) {
          toast.warning(`Mapped ${companies.length} companies with partial connector warnings`, {
            description: newMap.sweepMetadata.warnings[0],
          });
        } else {
          toast.success(`Mapped ${companies.length} ${meta.marketNoun} companies`, {
            description: `${newMap.sweepMetadata.passesExecuted.length} parallel sweeps completed`,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to complete market sweep.';
        setMapError(msg);
        toast.error('Market Sweep Error', { description: msg });
      } finally {
        setIsMapping(false);
      }
    },
    [params, expandTitles, applyDnpFlags]
  );

  const deepenMarketSweep = useCallback(async () => {
    if (!activeMap) return;
    setIsDeepening(true);
    setMapError(null);

    try {
      const country: MarketCountry = activeMap.params.country || 'UK';
      const meta = MARKET_META[country];
      const existingNames = activeMap.companies.map((c) => c.companyName);
      const existingKeys = new Set(activeMap.companies.map((c) => c.normalizedKey));

      const res = await fetch('/api/market-map/sweep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country,
          regions: activeMap.params.regions,
          primaryTitles: activeMap.params.primaryTitles,
          expandedTitles: activeExpandedTitles,
          skills: activeMap.params.skills,
          skillsBoolean:
            activeMap.params.skillsInputMode === 'boolean' ||
            Boolean(activeMap.params.skillsBoolean?.trim())
              ? activeMap.params.skillsBoolean
              : undefined,
          roleSkillMatrix: activeMap.params.roleSkillMatrix,
          seniority: activeMap.params.seniority,
          excludeCompanies: existingNames,
          isDeepen: true,
          deepenRound: activeMap.sweepMetadata.deepenRounds,
        }),
      });

      const payload = (await res.json()) as {
        companies?: MarketMapCompany[];
        sweepMetadata?: SweepMetadata;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Deepen market sweep failed.');
      }

      const incoming = applyDnpFlags(payload.companies || []).filter(
        (c) => !existingKeys.has(c.normalizedKey)
      );

      if (incoming.length === 0) {
        toast.info('No additional unique employers uncovered in this sweep round.');
        return;
      }

      const nowIso = new Date().toISOString();
      setSavedMaps((prev) =>
        prev.map((m) =>
          m.id === activeMap.id
            ? {
                ...m,
                updatedAtUtc: nowIso,
                companies: [...m.companies, ...incoming],
                sweepMetadata: {
                  passesExecuted: Array.from(
                    new Set([
                      ...m.sweepMetadata.passesExecuted,
                      ...(payload.sweepMetadata?.passesExecuted || []),
                    ])
                  ),
                  adzunaCount:
                    m.sweepMetadata.adzunaCount + (payload.sweepMetadata?.adzunaCount || 0),
                  companiesHouseCount:
                    m.sweepMetadata.companiesHouseCount +
                    (payload.sweepMetadata?.companiesHouseCount || 0),
                  geminiCount:
                    m.sweepMetadata.geminiCount + (payload.sweepMetadata?.geminiCount || 0),
                  deepenRounds: m.sweepMetadata.deepenRounds + 1,
                  warnings: payload.sweepMetadata?.warnings || [],
                },
              }
            : m
        )
      );

      toast.success(`Uncovered +${incoming.length} new ${meta.shortLabel} companies`, {
        description: `Total addressable map expanded to ${
          activeMap.companies.length + incoming.length
        } companies.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to deepen market sweep.';
      setMapError(msg);
      toast.error('Deepen Sweep Failed', { description: msg });
    } finally {
      setIsDeepening(false);
    }
  }, [activeMap, activeExpandedTitles, applyDnpFlags]);

  const toggleExpandedTitle = useCallback(
    (title: string) => {
      setActiveExpandedTitles((prev) => {
        const next = prev.includes(title)
          ? prev.filter((t) => t !== title)
          : [...prev, title];
        if (activeMap) {
          setSavedMaps((maps) =>
            maps.map((m) => (m.id === activeMap.id ? { ...m, activeExpandedTitles: next } : m))
          );
        }
        return next;
      });
    },
    [activeMap]
  );

  const addCustomExpandedTitle = useCallback(
    (title: string) => {
      const clean = title.trim();
      if (!clean) return;
      setExpandedTitles((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      setActiveExpandedTitles((prev) => {
        const next = prev.includes(clean) ? prev : [...prev, clean];
        if (activeMap) {
          setSavedMaps((maps) =>
            maps.map((m) =>
              m.id === activeMap.id
                ? {
                    ...m,
                    expandedTitles: m.expandedTitles.includes(clean)
                      ? m.expandedTitles
                      : [...m.expandedTitles, clean],
                    activeExpandedTitles: next,
                  }
                : m
            )
          );
        }
        return next;
      });
    },
    [activeMap]
  );

  const toggleClientDnp = useCallback((company: MarketMapCompany) => {
    const key = company.normalizedKey;
    setClientDnpKeys((prev) => {
      const exists = prev.includes(key);
      const next = exists ? prev.filter((k) => k !== key) : [...prev, key];
      toast[exists ? 'info' : 'warning'](
        exists
          ? `Removed Client Do-Not-Poach flag on ${company.companyName}`
          : `Marked ${company.companyName} as Client (Do Not Poach)`
      );
      return next;
    });
  }, []);

  const resolveParentCompanyMeta = useCallback(
    (companyKey: string, fallbackName?: string | null) => {
      const cleanKey = (companyKey || '').trim();
      for (const m of savedMaps) {
        const match = m.companies.find(
          (c) => c.normalizedKey === cleanKey || c.id === cleanKey
        );
        if (match) {
          return {
            companyId: match.normalizedKey || match.id,
            companyName: normalizeCompanyDisplayName(match.companyName) || cleanKey,
            region: match.region,
          };
        }
      }
      const fallback = normalizeCompanyDisplayName(fallbackName) || cleanKey || 'Unknown Company';
      return {
        companyId: cleanKey || normalizeCompanyNameForDedup(fallback).slug || 'company',
        companyName: fallback,
        region: MARKET_META[params.country || 'UK'].defaultRegion,
      };
    },
    [savedMaps, params.country]
  );

  const ensureParentCompanyInMaps = useCallback(
    (companyKey: string, fallbackName?: string | null) => {
      const meta = resolveParentCompanyMeta(companyKey, fallbackName);
      const nowIso = new Date().toISOString();
      setSavedMaps((prev) => {
        const existsAnywhere = prev.some((m) =>
          m.companies.some((c) => c.normalizedKey === meta.companyId || c.id === meta.companyId)
        );
        if (existsAnywhere) return prev;
        const country: MarketCountry = params.country || 'UK';
        const placeholderCompany: MarketMapCompany = {
          id: meta.companyId,
          normalizedKey: meta.companyId,
          companyName: meta.companyName,
          domain: '',
          emailPattern: '',
          companyTier: 'Scale-up',
          hiringStatus: 'ESTABLISHED',
          region: meta.region || MARKET_META[country].defaultRegion,
          openRoleCount: 0,
          exactJobTitlesFound: [],
          salaryMinGbp: null,
          salaryMaxGbp: null,
          currency: MARKET_META[country].currencyCode,
          compType: 'ANNUAL',
          daysOpen: null,
          bdUrgencyScore: 50,
          coreTechStack: [],
          estimatedEngTeamSize: 'Unknown',
          sicSector: 'Technology',
          companyNumber: null,
          headhuntingAngle: '',
          decisionMakers: [],
          sources: ['manual_collection'],
        };

        if (prev.length === 0) {
          const newMapId = `map-${Date.now()}`;
          return [
            {
              id: newMapId,
              name: `${MARKET_META[country].shortLabel} · Collected Accounts`,
              createdAtUtc: nowIso,
              updatedAtUtc: nowIso,
              params,
              expandedTitles,
              activeExpandedTitles,
              companies: [placeholderCompany],
              sweepMetadata: {
                country,
                passesExecuted: [],
                adzunaCount: 0,
                companiesHouseCount: 0,
                geminiCount: 0,
                deepenRounds: 0,
                warnings: [],
              },
            },
          ];
        }

        const targetId = activeMapId || prev[0].id;
        return prev.map((m) =>
          m.id === targetId
            ? {
                ...m,
                updatedAtUtc: nowIso,
                companies: [placeholderCompany, ...m.companies],
              }
            : m
        );
      });
      return meta;
    },
    [resolveParentCompanyMeta, params, expandedTitles, activeExpandedTitles, activeMapId]
  );

  const attachParentToIntel = useCallback(
    (
      intel: CompanyDecisionMakerIntel,
      parent: { companyId: string; companyName: string }
    ): CompanyDecisionMakerIntel => ({
      ...intel,
      companyKey: parent.companyId,
      companyName: parent.companyName,
      decisionMakers: (intel.decisionMakers || []).map((dm) => ({
        ...dm,
        companyId: parent.companyId,
        companyName: parent.companyName,
      })),
      liveJobListings: (intel.liveJobListings || []).map((jb) => ({
        ...jb,
        companyId: parent.companyId,
        companyName: parent.companyName,
      })),
    }),
    []
  );

  const buildEmptyIntelShell = useCallback(
    (parent: { companyId: string; companyName: string }): CompanyDecisionMakerIntel => ({
      companyKey: parent.companyId,
      companyName: parent.companyName,
      provider: 'gemini_synthesis',
      providerLabel: 'Recruiter Collected Contacts',
      executedAtUtc: new Date().toISOString(),
      companyContactNumber: null,
      primaryXrayQuery: '',
      primaryXrayUrl: '',
      secondaryXrayQuery: '',
      secondaryXrayUrl: '',
      companyOutreachNotes: '',
      preferredChannel: 'Email',
      decisionMakers: [],
    }),
    []
  );

  const saveCompanyDmIntel = useCallback(
    (companyKey: string, intel: CompanyDecisionMakerIntel) => {
      const parent = ensureParentCompanyInMaps(companyKey, intel.companyName);
      const linked = attachParentToIntel(intel, parent);
      setDecisionMakerIntelByCompany((prev) => ({
        ...prev,
        [parent.companyId]: linked,
      }));
    },
    [ensureParentCompanyInMaps, attachParentToIntel]
  );

  const updateCompanyDmIntelMeta = useCallback(
    (
      companyKey: string,
      patch: Partial<
        Pick<
          CompanyDecisionMakerIntel,
          'companyOutreachNotes' | 'preferredChannel' | 'companyContactNumber'
        >
      >
    ) => {
      const parent = ensureParentCompanyInMaps(companyKey);
      setDecisionMakerIntelByCompany((prev) => {
        const existing = prev[parent.companyId] || buildEmptyIntelShell(parent);
        return {
          ...prev,
          [parent.companyId]: attachParentToIntel({ ...existing, ...patch }, parent),
        };
      });
    },
    [ensureParentCompanyInMaps, buildEmptyIntelShell, attachParentToIntel]
  );

  const updateDecisionMakerField = useCallback(
    (companyKey: string, recordId: string, patch: Partial<ExtractedDecisionMakerRecord>) => {
      const parent = ensureParentCompanyInMaps(companyKey);
      setDecisionMakerIntelByCompany((prev) => {
        const existing = prev[parent.companyId] || buildEmptyIntelShell(parent);
        const hasMatch = existing.decisionMakers.some((dm) => dm.id === recordId);
        if (!hasMatch) return prev;
        return {
          ...prev,
          [parent.companyId]: attachParentToIntel(
            {
              ...existing,
              decisionMakers: existing.decisionMakers.map((dm) =>
                dm.id === recordId
                  ? {
                      ...dm,
                      ...patch,
                      companyId: parent.companyId,
                      companyName: parent.companyName,
                    }
                  : dm
              ),
            },
            parent
          ),
        };
      });
    },
    [ensureParentCompanyInMaps, buildEmptyIntelShell, attachParentToIntel]
  );

  const addDecisionMakerRecord = useCallback(
    (companyKey: string, record: ExtractedDecisionMakerRecord) => {
      const parent = ensureParentCompanyInMaps(companyKey, record.companyName);
      const linkedRecord: ExtractedDecisionMakerRecord = {
        ...record,
        companyId: parent.companyId,
        companyName: parent.companyName,
      };
      setDecisionMakerIntelByCompany((prev) => {
        const existing = prev[parent.companyId] || buildEmptyIntelShell(parent);
        return {
          ...prev,
          [parent.companyId]: attachParentToIntel(
            {
              ...existing,
              decisionMakers: [linkedRecord, ...existing.decisionMakers],
            },
            parent
          ),
        };
      });
    },
    [ensureParentCompanyInMaps, buildEmptyIntelShell, attachParentToIntel]
  );

  const updateCompanyRecord = useCallback(
    (companyKey: string, patch: Partial<MarketMapCompany>) => {
      const nowIso = new Date().toISOString();
      setSavedMaps((prev) =>
        prev.map((m) => {
          const hasMatch = m.companies.some((c) => c.normalizedKey === companyKey);
          if (!hasMatch) return m;
          return {
            ...m,
            updatedAtUtc: nowIso,
            companies: m.companies.map((c) =>
              c.normalizedKey === companyKey
                ? {
                    ...c,
                    ...patch,
                    companyName:
                      patch.companyName !== undefined
                        ? normalizeCompanyDisplayName(patch.companyName) || c.companyName
                        : c.companyName,
                    normalizedKey: c.normalizedKey,
                    id: c.id,
                  }
                : c
            ),
          };
        })
      );
    },
    []
  );

  const applyEnrichmentBatch = useCallback(
    (
      intelUpdates: Record<string, CompanyDecisionMakerIntel>,
      companyPatches: Record<string, Partial<MarketMapCompany>>
    ) => {
      if (Object.keys(companyPatches).length > 0) {
        const nowIso = new Date().toISOString();
        setSavedMaps((prev) =>
          prev.map((m) => {
            const hasMatch = m.companies.some((c) => Boolean(companyPatches[c.normalizedKey]));
            if (!hasMatch) return m;
            return {
              ...m,
              updatedAtUtc: nowIso,
              companies: m.companies.map((c) => {
                const patch = companyPatches[c.normalizedKey];
                return patch
                  ? {
                      ...c,
                      ...patch,
                      normalizedKey: c.normalizedKey,
                      id: c.id,
                    }
                  : c;
              }),
            };
          })
        );
      }
      if (Object.keys(intelUpdates).length > 0) {
        const normalizedEntries: Record<string, CompanyDecisionMakerIntel> = {};
        for (const [k, intel] of Object.entries(intelUpdates)) {
          const parent = ensureParentCompanyInMaps(k, intel.companyName);
          normalizedEntries[k] = attachParentToIntel(intel, parent);
        }
        setDecisionMakerIntelByCompany((prev) => ({
          ...prev,
          ...normalizedEntries,
        }));
      }
    },
    [ensureParentCompanyInMaps, attachParentToIntel]
  );

  const selectSavedMap = useCallback(
    (id: string) => {
      const target = savedMaps.find((m) => m.id === id);
      if (!target) return;
      setActiveMapId(id);
      setParams({ ...target.params, country: target.params.country || 'UK' });
      setExpandedTitles(target.expandedTitles);
      setActiveExpandedTitles(target.activeExpandedTitles);
      setMapError(null);
    },
    [savedMaps]
  );

  const deleteSavedMap = useCallback(
    (id: string) => {
      setSavedMaps((prev) => {
        const remaining = prev.filter((m) => m.id !== id);
        if (activeMapId === id) {
          const next = remaining[0] || null;
          setActiveMapId(next?.id ?? null);
          if (next) {
            setParams({ ...next.params, country: next.params.country || 'UK' });
            setExpandedTitles(next.expandedTitles);
            setActiveExpandedTitles(next.activeExpandedTitles);
          }
        }
        return remaining;
      });
      toast.info('Saved market map deleted.');
    },
    [activeMapId]
  );

  const renameSavedMap = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setSavedMaps((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, name: clean, updatedAtUtc: new Date().toISOString() } : m
      )
    );
  }, []);

  const exportActiveCsv = useCallback(() => {
    if (!activeMap || activeCompanies.length === 0) {
      toast.error('Run a Market Sweep first before exporting CSV.');
      return;
    }
    exportCompaniesToCsv(
      activeMap.name,
      activeCompanies,
      activeMap.params.country || 'UK'
    );
    toast.success(`Exported ${activeCompanies.length} companies to CSV.`);
  }, [activeMap, activeCompanies]);

  const syncActiveMapToSupabase = useCallback(
    async (options?: {
      bundleOverride?: RestructuredLeadBundle | null;
      companiesOverride?: MarketMapCompany[];
      intelOverride?: Record<string, CompanyDecisionMakerIntel>;
      silent?: boolean;
    }): Promise<{
      ok: boolean;
      companiesCount: number;
      contactsCount: number;
      jobsCount: number;
      contactsTableMissing?: boolean;
      jobsMigrationMissing?: boolean;
      errors?: string[];
      skippedReason?: string;
    }> => {
      const sourceCompanies = options?.companiesOverride || activeCompanies;
      if (!isSupabaseConfigured || sourceCompanies.length === 0) {
        return {
          ok: false,
          companiesCount: 0,
          contactsCount: 0,
          jobsCount: 0,
          errors: [
            !isSupabaseConfigured
              ? 'Supabase is not configured.'
              : 'No companies in current map to sync.',
          ],
          skippedReason: !isSupabaseConfigured ? 'supabase_not_configured' : 'no_companies',
        };
      }

      setIsSyncingSupabase(true);
      const syncErrors: string[] = [];
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData.session) {
          const authMsg =
            'Supabase RLS session required: sign in inside Export to ATS (or App) to sync companies, contacts & jobs to Supabase.';
          if (!options?.silent) {
            toast.info('Saved locally in browser storage', {
              description: authMsg,
            });
          }
          return {
            ok: false,
            companiesCount: 0,
            contactsCount: 0,
            jobsCount: 0,
            errors: [authMsg],
            skippedReason: 'no_auth_session',
          };
        }

        const effectiveParams = activeMap?.params || params;
        const effectiveIntel = options?.intelOverride || decisionMakerIntelByCompany;
        const bundle =
          options?.bundleOverride ||
          restructureCompaniesForAts({
            activeMap,
            companies: sourceCompanies,
            decisionMakerIntelByCompany: effectiveIntel,
            searchParams: effectiveParams,
          });

        const byId = new Map(sourceCompanies.map((c) => [c.normalizedKey, c]));
        const usedBatchDomains = new Set<string>();
        const usedBatchChNumbers = new Set<string>();

        const payloadRows = bundle.companies.map((c) => {
          const orig = byId.get(c.normalizedKey) || byId.get(c.id);
          const dbCompanyId = `uk-${c.id}`;
          let safeDomain =
            c.domain && c.domain.trim()
              ? c.domain.trim().toLowerCase()
              : `${c.id}.unverified.local`;
          if (usedBatchDomains.has(safeDomain)) {
            safeDomain = `${c.id}.branch.unverified.local`;
          }
          usedBatchDomains.add(safeDomain);

          let safeChNumber = c.companyNumber?.trim() || null;
          if (safeChNumber) {
            if (usedBatchChNumbers.has(safeChNumber)) {
              safeChNumber = null;
            } else {
              usedBatchChNumbers.add(safeChNumber);
            }
          }

          const contactsForJsonb = c.contacts.map((ct) => ({
            contact_id: ct.id,
            company_id: dbCompanyId,
            company_name: c.companyName,
            name: ct.name,
            full_name: ct.name,
            title: ct.jobTitle,
            role: ct.jobTitle,
            role_type: ct.roleType,
            email: ct.email,
            phone: ct.phone,
            linkedin_url: ct.linkedinUrl,
            target_roles: ct.targetRoles || '',
            source_url: ct.sourceMetadata.sourceUrl,
          }));

          return {
            company_id: dbCompanyId,
            company_name: c.companyName,
            domain: safeDomain,
            companies_house_number: safeChNumber,
            uk_hq_city: c.region,
            company_stage: c.companyTier,
            total_open_tech_roles: c.openRoleCount,
            roles_open_over_30_days:
              orig?.exactJobTitlesFound || c.job_specs.map((j) => j.title),
            internal_ta_bottleneck_detected: (orig?.daysOpen || 0) >= 30,
            lead_score_0_to_100: Math.max(0, Math.min(100, Math.round(c.bdUrgencyScore || 50))),
            priority_tier:
              c.bdUrgencyScore >= 80
                ? 'P1_IMMEDIATE'
                : c.bdUrgencyScore >= 55
                ? 'P2_THIS_WEEK'
                : 'P3_MONITOR',
            target_decision_makers: contactsForJsonb,
            recommended_pitch_angle: c.headhuntingAngle,
            is_active_client: Boolean(c.isClientDoNotPoach),
            non_poach_active: Boolean(c.isClientDoNotPoach),
          };
        });

        const uuidByCompanyId = new Map<string, string>();
        let syncedCompaniesCount = 0;

        for (let i = 0; i < payloadRows.length; i += 50) {
          const chunk = payloadRows.slice(i, i + 50);
          const { data: upsertedCompanies, error: companyErr } = await supabase
            .from('uk_bd_leads')
            .upsert(chunk, { onConflict: 'company_id' })
            .select('id, company_id, company_name');

          if (!companyErr) {
            for (const row of (upsertedCompanies || []) as Array<{
              id: string;
              company_id: string;
            }>) {
              if (row.company_id && row.id) {
                uuidByCompanyId.set(row.company_id, row.id);
              }
            }
            syncedCompaniesCount += (upsertedCompanies || chunk).length;
            continue;
          }

          const errCode = (companyErr as { code?: string }).code || '';
          console.error('[SupabaseSync] uk_bd_leads batch upsert error:', companyErr);

          // Unique constraint collision (domain or companies_house_number owned by existing row): recover row-by-row
          if (errCode === '23505' || /duplicate key/i.test(companyErr.message || '')) {
            for (const row of chunk) {
              const { data: singleUpserted, error: singleErr } = await supabase
                .from('uk_bd_leads')
                .upsert(row, { onConflict: 'company_id' })
                .select('id, company_id')
                .maybeSingle();

              if (!singleErr && singleUpserted?.id) {
                uuidByCompanyId.set(row.company_id, singleUpserted.id as string);
                syncedCompaniesCount += 1;
                continue;
              }

              // Locate pre-existing row by domain or CH number so contacts/jobs still link reliably
              const { data: byDomain } = await supabase
                .from('uk_bd_leads')
                .select('id, company_id')
                .eq('domain', row.domain)
                .maybeSingle();

              if (byDomain?.id) {
                uuidByCompanyId.set(row.company_id, byDomain.id as string);
                syncedCompaniesCount += 1;
              } else {
                const reason = singleErr?.message || companyErr.message;
                syncErrors.push(`Company "${row.company_name}": ${reason}`);
              }
            }
          } else {
            throw companyErr;
          }
        }

        // Deduplicate contacts by contact_id before upsert so Postgres ON CONFLICT never hits duplicate keys in same statement
        const contactRowMap = new Map<string, Record<string, unknown>>();
        const companiesWithNamedContacts = new Set<string>();
        for (const c of bundle.companies) {
          const dbCompanyId = `uk-${c.id}`;
          const companyUuid = uuidByCompanyId.get(dbCompanyId) || null;
          if (
            c.contacts.some(
              (ct) => !ct.isFallbackContact && !isPlaceholderContactName(ct.name)
            )
          ) {
            companiesWithNamedContacts.add(dbCompanyId);
          }
          for (const ct of c.contacts) {
            if (!contactRowMap.has(ct.id)) {
              contactRowMap.set(ct.id, {
                contact_id: ct.id,
                company_uuid: companyUuid,
                company_id: dbCompanyId,
                company_name: c.companyName,
                company_domain: c.domain || null,
                full_name: ct.name,
                job_title: ct.jobTitle || null,
                role_type: ct.roleType || null,
                seniority: ct.seniority || null,
                department: ct.department || null,
                target_roles: ct.targetRoles || null,
                email: ct.email || null,
                phone: ct.phone || null,
                linkedin_url: ct.linkedinUrl || null,
                location: ct.location || null,
                outreach_status: ct.outreachStatus || 'Not Contacted',
                notes: ct.notes || null,
                is_fallback_contact: Boolean(ct.isFallbackContact),
                confidence_score: ct.sourceMetadata.confidenceScore ?? null,
                source_url: ct.sourceMetadata.sourceUrl || null,
              });
            }
          }
        }
        const contactRows = Array.from(contactRowMap.values());

        let syncedContactsCount = 0;
        let contactsTableMissing = false;

        if (contactRows.length > 0) {
          for (let i = 0; i < contactRows.length; i += 100) {
            const chunk = contactRows.slice(i, i + 100);
            const { error: contactErr } = await supabase
              .from('contacts')
              .upsert(chunk, { onConflict: 'contact_id' });

            if (contactErr) {
              console.error('[SupabaseSync] contacts upsert error:', contactErr);
              const code = (contactErr as { code?: string }).code || '';
              const msg = contactErr.message || '';
              if (
                code === '42P01' ||
                code === 'PGRST205' ||
                /relation .*contacts.* does not exist/i.test(msg) ||
                /could not find the table .*contacts/i.test(msg)
              ) {
                contactsTableMissing = true;
                syncErrors.push(
                  `public.contacts table missing: run migration 004_contacts_table.sql (${contactRows.length} contacts queued).`
                );
                break;
              }
              syncErrors.push(`Contacts batch failed: ${msg}`);
              throw contactErr;
            }
            syncedContactsCount += chunk.length;
          }

          // Remove stale placeholder / fallback rows for companies that now have real named contacts
          if (!contactsTableMissing && companiesWithNamedContacts.size > 0) {
            const namedCompanyIds = Array.from(companiesWithNamedContacts);
            for (let i = 0; i < namedCompanyIds.length; i += 50) {
              const idChunk = namedCompanyIds.slice(i, i + 50);
              const { error: cleanupErr } = await supabase
                .from('contacts')
                .delete()
                .in('company_id', idChunk)
                .or(
                  'is_fallback_contact.eq.true,full_name.ilike.Target %,full_name.ilike.Hiring Team%'
                );
              if (cleanupErr) {
                console.warn('[SupabaseSync] stale placeholder cleanup skipped:', cleanupErr.message);
              }
            }
          }
        }

        // Upsert formatted Job Specs into public.jobs linked to uk_bd_leads (client_id) & contact_id
        const jobRowMap = new Map<string, Record<string, unknown>>();
        for (const c of bundle.companies) {
          const dbCompanyId = `uk-${c.id}`;
          const companyUuid = uuidByCompanyId.get(dbCompanyId) || null;
          for (const jb of c.job_specs) {
            if (!jobRowMap.has(jb.id)) {
              const budgetGbp =
                typeof jb.salaryMax === 'number' && jb.salaryMax > 0
                  ? Math.round(jb.salaryMax)
                  : typeof jb.salaryMin === 'number' && jb.salaryMin > 0
                  ? Math.round(jb.salaryMin)
                  : 0;
              jobRowMap.set(jb.id, {
                external_job_id: jb.id,
                client_id: companyUuid,
                company_id: dbCompanyId,
                contact_id: jb.contactId || null,
                company_name: c.companyName,
                contact_name: jb.contactName || null,
                role_title: jb.title,
                department: jb.department || null,
                seniority_level: jb.seniority || 'Senior',
                tech_stack: jb.techStack || [],
                uk_city_or_region: jb.location || c.region || 'UK',
                work_model: /remote/i.test(jb.location || '') ? 'REMOTE' : 'HYBRID',
                employment_type: jb.employmentType || null,
                onsite_days_per_week: /remote/i.test(jb.location || '') ? 0 : 2,
                client_budget_gbp: budgetGbp,
                salary_label: jb.salaryRange || null,
                currency: jb.currency || 'GBP',
                engagement_type:
                  jb.compType === 'DAY_RATE' ? 'CONTRACT_OUTSIDE_IR35' : 'PERM',
                fee_percentage: 20,
                description_plain: jb.descriptionPlain,
                description_summary: jb.descriptionSummary,
                description_sections: jb.sections,
                apply_url: jb.applyUrl || jb.sourceUrl || null,
                status: 'OPEN',
              });
            }
          }
        }
        const jobRows = Array.from(jobRowMap.values());

        let syncedJobsCount = 0;
        let jobsMigrationMissing = false;

        if (jobRows.length > 0) {
          for (let i = 0; i < jobRows.length; i += 100) {
            const chunk = jobRows.slice(i, i + 100);
            let { error: jobErr } = await supabase
              .from('jobs')
              .upsert(chunk, { onConflict: 'external_job_id' });

            // Graceful fallback if optional migration 006 columns (company_id, department, employment_type) are not yet applied
            if (
              jobErr &&
              /company_id|department|employment_type/i.test(jobErr.message || '') &&
              /column .* does not exist|PGRST204/i.test(jobErr.message || '')
            ) {
              const strippedChunk = chunk.map((r) => {
                const clone = { ...r };
                delete clone.company_id;
                delete clone.department;
                delete clone.employment_type;
                return clone;
              });
              ({ error: jobErr } = await supabase
                .from('jobs')
                .upsert(strippedChunk, { onConflict: 'external_job_id' }));
            }

            if (jobErr) {
              console.error('[SupabaseSync] jobs upsert error:', jobErr);
              const code = (jobErr as { code?: string }).code || '';
              const msg = jobErr.message || '';
              if (
                code === '42703' ||
                code === '42P10' ||
                code === 'PGRST204' ||
                /external_job_id|description_plain|column .* does not exist|no unique or exclusion constraint/i.test(
                  msg
                )
              ) {
                jobsMigrationMissing = true;
                syncErrors.push(
                  `public.jobs description columns missing: run migration 005_jobs_descriptions_and_export_fields.sql (${jobRows.length} jobs queued).`
                );
                break;
              }
              syncErrors.push(`Jobs batch failed: ${msg}`);
              break;
            }
            syncedJobsCount += chunk.length;
          }
        }

        if (!options?.silent) {
          if (contactsTableMissing || jobsMigrationMissing) {
            toast.warning(
              `Synced ${syncedCompaniesCount} companies to uk_bd_leads (${syncedContactsCount} contacts, ${syncedJobsCount} jobs)`,
              {
                description: [
                  contactsTableMissing ? 'Apply migration 004_contacts_table.sql for public.contacts.' : '',
                  jobsMigrationMissing
                    ? 'Apply migration 005_jobs_descriptions_and_export_fields.sql for public.jobs.'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' '),
              }
            );
          } else {
            toast.success(
              `Synced ${syncedCompaniesCount} companies, ${syncedContactsCount} contacts & ${syncedJobsCount} formatted jobs to Supabase.`
            );
          }
        }

        return {
          ok: true,
          companiesCount: syncedCompaniesCount,
          contactsCount: syncedContactsCount,
          jobsCount: syncedJobsCount,
          contactsTableMissing,
          jobsMigrationMissing,
          errors: syncErrors.length > 0 ? syncErrors : undefined,
        };
      } catch (err) {
        console.error('[SupabaseSync] Failed:', err);
        const msg = err instanceof Error ? err.message : 'Supabase cloud sync error.';
        syncErrors.push(msg);
        if (!options?.silent) {
          toast.warning('Supabase sync skipped; localStorage copy preserved', {
            description: msg,
          });
        }
        return {
          ok: false,
          companiesCount: 0,
          contactsCount: 0,
          jobsCount: 0,
          errors: syncErrors,
          skippedReason: msg,
        };
      } finally {
        setIsSyncingSupabase(false);
      }
    },
    [activeMap, activeCompanies, decisionMakerIntelByCompany, params]
  );

  const buildAggregatedPresetParams = useCallback(
    (sourcePresets: MarketMapPreset[]) => {
      const currentCountry: MarketCountry = params.country || 'UK';
      const meta = MARKET_META[currentCountry];
      const activeRegions =
        params.regions.length > 0 ? [...params.regions] : [meta.allRegion];

      const titlesSet = new Set<string>();
      const skillsSet = new Set<string>();
      const expandedSet = new Set<string>();
      const matrixByRole = new Map<string, Set<string>>();
      const seniorities = new Set<string>();

      for (const p of sourcePresets) {
        seniorities.add(p.params.seniority);
        for (const t of p.params.primaryTitles) {
          const clean = t.trim();
          if (clean) {
            titlesSet.add(clean);
            expandedSet.add(clean);
          }
        }
        for (const t of p.activeExpandedTitles || []) {
          const clean = t.trim();
          if (clean) expandedSet.add(clean);
        }
        for (const s of p.params.skills) {
          const clean = s.trim();
          if (clean) skillsSet.add(clean);
        }
        if (p.params.roleSkillMatrix && p.params.roleSkillMatrix.length > 0) {
          for (const entry of p.params.roleSkillMatrix) {
            const roleKey = entry.roleTitle.trim();
            if (!roleKey) continue;
            const set = matrixByRole.get(roleKey) || new Set<string>();
            for (const sk of entry.nonNegotiableSkills) {
              if (sk.trim()) set.add(sk.trim());
            }
            matrixByRole.set(roleKey, set);
          }
        } else {
          for (const t of p.params.primaryTitles) {
            const roleKey = t.trim();
            if (!roleKey) continue;
            const set = matrixByRole.get(roleKey) || new Set<string>();
            for (const sk of p.params.skills) {
              if (sk.trim()) set.add(sk.trim());
            }
            matrixByRole.set(roleKey, set);
          }
        }
      }

      const primaryTitles = Array.from(titlesSet);
      const skills = Array.from(skillsSet);
      const expanded = Array.from(expandedSet);
      const roleSkillMatrix = Array.from(matrixByRole.entries()).map(
        ([roleTitle, set]) => ({
          roleTitle,
          nonNegotiableSkills: Array.from(set),
        })
      );

      const resolvedSeniority =
        seniorities.size === 1
          ? (Array.from(seniorities)[0] as MarketMapSearchParams['seniority'])
          : ('All Levels' as const);

      const aggregatedParams: MarketMapSearchParams = {
        country: currentCountry,
        regions: activeRegions,
        primaryTitles,
        skills,
        skillsInputMode: 'tags',
        skillsBoolean: undefined,
        seniority: resolvedSeniority,
        roleSkillMatrix: roleSkillMatrix.length > 0 ? roleSkillMatrix : undefined,
      };

      const pills = expanded.length > 0 ? expanded : primaryTitles;
      return { aggregatedParams, pills };
    },
    [params.country, params.regions]
  );

  const applyAllPresetsAsOne = useCallback(
    (autoRun = false) => {
      if (presets.length === 0) {
        toast.error('No saved presets available to combine.');
        return;
      }
      const { aggregatedParams, pills } = buildAggregatedPresetParams(presets);
      setActivePresetId(MASTER_ALL_PRESETS_ID);
      setParams(aggregatedParams);
      setExpandedTitles(pills);
      setActiveExpandedTitles(pills);

      if (autoRun) {
        void mapFullMarket(aggregatedParams, pills);
      } else {
        toast.info(
          `Loaded all ${presets.length} presets as one master map (${aggregatedParams.primaryTitles.length} job titles)`
        );
      }
    },
    [presets, buildAggregatedPresetParams, mapFullMarket]
  );

  const applyVerticalCategory = useCallback(
    (vertical: string, autoRun = false) => {
      const matching = presets.filter((p) => (p.vertical || 'Custom') === vertical);
      if (matching.length === 0) {
        toast.error(`No presets found in "${vertical}".`);
        return;
      }
      const { aggregatedParams, pills } = buildAggregatedPresetParams(matching);
      setActivePresetId(`${CATEGORY_PRESET_PREFIX}${vertical}`);
      setParams(aggregatedParams);
      setExpandedTitles(pills);
      setActiveExpandedTitles(pills);

      if (autoRun) {
        void mapFullMarket(aggregatedParams, pills);
      } else {
        toast.info(
          `Loaded "${vertical}" category (${aggregatedParams.primaryTitles.length} job titles, ${aggregatedParams.skills.length} skills)`
        );
      }
    },
    [presets, buildAggregatedPresetParams, mapFullMarket]
  );

  const applyPreset = useCallback(
    (presetId: string, autoRun = false) => {
      if (presetId === MASTER_ALL_PRESETS_ID) {
        applyAllPresetsAsOne(autoRun);
        return;
      }
      if (presetId.startsWith(CATEGORY_PRESET_PREFIX)) {
        const verticalName = presetId.slice(CATEGORY_PRESET_PREFIX.length);
        applyVerticalCategory(verticalName, autoRun);
        return;
      }

      const target = presets.find((p) => p.id === presetId);
      if (!target) return;

      const normalizedParams: MarketMapSearchParams = {
        ...target.params,
        country: target.params.country || 'UK',
        regions: [...target.params.regions],
        primaryTitles: [...target.params.primaryTitles],
        skills: [...target.params.skills],
        skillsBoolean: target.params.skillsBoolean,
        skillsInputMode:
          target.params.skillsInputMode ||
          (target.params.skillsBoolean?.trim() ? 'boolean' : 'tags'),
        roleSkillMatrix: target.params.roleSkillMatrix
          ? target.params.roleSkillMatrix.map((r) => ({
              roleTitle: r.roleTitle,
              nonNegotiableSkills: [...r.nonNegotiableSkills],
            }))
          : undefined,
      };

      setActivePresetId(target.id);
      setParams(normalizedParams);

      const savedPills =
        target.activeExpandedTitles && target.activeExpandedTitles.length > 0
          ? [...target.activeExpandedTitles]
          : null;

      if (savedPills) {
        const merged =
          savedPills.length >= 6
            ? savedPills
            : Array.from(
                new Set([
                  ...savedPills,
                  ...buildFallbackExpandedTitles(normalizedParams.primaryTitles),
                ])
              ).slice(0, Math.max(14, savedPills.length));
        setExpandedTitles(merged);
        setActiveExpandedTitles(savedPills);
      } else {
        const fallback = buildFallbackExpandedTitles(normalizedParams.primaryTitles);
        setExpandedTitles(fallback);
        setActiveExpandedTitles(fallback);
      }

      if (autoRun) {
        void mapFullMarket(normalizedParams, savedPills || undefined);
      } else {
        toast.info(`Loaded preset "${target.name}"`);
      }
    },
    [presets, mapFullMarket, applyAllPresetsAsOne, applyVerticalCategory]
  );

  const createPreset = useCallback(
    (
      name: string,
      includeExpandedTitles = true,
      vertical = 'Custom'
    ): MarketMapPreset | null => {
      const cleanName = name.trim();
      if (!cleanName) {
        toast.error('Enter a preset name before saving.');
        return null;
      }

      const nowIso = new Date().toISOString();
      const newPreset: MarketMapPreset = {
        id: `preset-${Date.now()}`,
        name: cleanName,
        vertical: vertical.trim() || 'Custom',
        isBuiltIn: false,
        params: {
          country: params.country || 'UK',
          regions: [...params.regions],
          primaryTitles: [...params.primaryTitles],
          skills: [...params.skills],
          skillsBoolean:
            params.skillsInputMode === 'boolean' ? params.skillsBoolean : undefined,
          skillsInputMode: params.skillsInputMode || 'tags',
          seniority: params.seniority,
          ...(params.roleSkillMatrix
            ? {
                roleSkillMatrix: params.roleSkillMatrix.map((r) => ({
                  roleTitle: r.roleTitle,
                  nonNegotiableSkills: [...r.nonNegotiableSkills],
                })),
              }
            : {}),
        },
        activeExpandedTitles: includeExpandedTitles ? [...activeExpandedTitles] : undefined,
        createdAtUtc: nowIso,
        updatedAtUtc: nowIso,
      };

      setPresets((prev) => [newPreset, ...prev]);
      setActivePresetId(newPreset.id);
      toast.success(`Saved preset "${cleanName}"`);
      return newPreset;
    },
    [params, activeExpandedTitles]
  );

  const updatePreset = useCallback(
    (
      id: string,
      updates: {
        name?: string;
        vertical?: string;
        overwriteWithCurrentParams?: boolean;
        includeExpandedTitles?: boolean;
      }
    ) => {
      const nowIso = new Date().toISOString();
      setPresets((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          const nextName =
            updates.name !== undefined && updates.name.trim()
              ? updates.name.trim()
              : p.name;
          const nextVertical =
            updates.vertical !== undefined && updates.vertical.trim()
              ? updates.vertical.trim()
              : p.vertical;
          return {
            ...p,
            name: nextName,
            vertical: nextVertical,
            params: updates.overwriteWithCurrentParams
              ? {
                  country: params.country || 'UK',
                  regions: [...params.regions],
                  primaryTitles: [...params.primaryTitles],
                  skills: [...params.skills],
                  skillsBoolean:
                    params.skillsInputMode === 'boolean' ? params.skillsBoolean : undefined,
                  skillsInputMode: params.skillsInputMode || 'tags',
                  seniority: params.seniority,
                  ...(params.roleSkillMatrix
                    ? {
                        roleSkillMatrix: params.roleSkillMatrix.map((r) => ({
                          roleTitle: r.roleTitle,
                          nonNegotiableSkills: [...r.nonNegotiableSkills],
                        })),
                      }
                    : {}),
                }
              : p.params,
            activeExpandedTitles: updates.overwriteWithCurrentParams
              ? updates.includeExpandedTitles
                ? [...activeExpandedTitles]
                : undefined
              : p.activeExpandedTitles,
            updatedAtUtc: nowIso,
          };
        })
      );
      toast.success(
        updates.overwriteWithCurrentParams
          ? 'Updated preset name and search parameters.'
          : 'Preset updated.'
      );
    },
    [params, activeExpandedTitles]
  );

  const deletePreset = useCallback(
    (id: string) => {
      const target = presets.find((p) => p.id === id);
      if (target?.isBuiltIn) {
        setDeletedBuiltinIds((prev) =>
          prev.includes(id) ? prev : [...prev, id]
        );
      }
      setPresets((prev) => {
        const remaining = prev.filter((p) => p.id !== id);
        if (activePresetId === id) {
          setActivePresetId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      toast.info(target ? `Deleted preset "${target.name}"` : 'Preset deleted.');
    },
    [presets, activePresetId]
  );

  const restoreBuiltInPresets = useCallback(() => {
    const defaults = buildDefaultMarketPresets();
    setDeletedBuiltinIds([]);
    setPresets((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      const missingDefaults = defaults.filter((d) => !existingIds.has(d.id));
      return [...prev, ...missingDefaults];
    });
    toast.success('Restored all 34 built-in market presets.');
  }, []);

  const updateCrmSettings = useCallback((next: ZohoCrmSettings) => {
    const saved = saveZohoCrmSettings(next);
    setCrmSettings(saved);
  }, []);

  const resetCrmSettings = useCallback(() => {
    const cleared = clearZohoCrmSettings();
    setCrmSettings(cleared);
  }, []);

  const sendCompanyToCrm = useCallback(
    async (
      company: MarketMapCompany,
      options?: { silentToast?: boolean; onMissingConfig?: () => void }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!crmSettings.webhookUrl.trim()) {
        if (!options?.silentToast) {
          toast.error('Zoho CRM Webhook URL is missing', {
            description: 'Configure your Zoho CRM webhook in API Settings first.',
          });
        }
        options?.onMissingConfig?.();
        return { ok: false, error: 'Zoho CRM Webhook URL is not configured.' };
      }

      const key = company.normalizedKey;
      setSendingCrmKeys((prev) => ({ ...prev, [key]: true }));
      try {
        const intel = decisionMakerIntelByCompany[key] || null;
        const searchCtx = activeMap?.params || params;
        const payload = buildZohoCrmPayload({
          company,
          intel,
          searchParams: searchCtx,
          settings: crmSettings,
        });
        const res = await dispatchZohoWebhook({ settings: crmSettings, payload });
        if (!res.ok) {
          if (!options?.silentToast) {
            toast.error(`Failed to send ${company.companyName} to Zoho CRM`, {
              description: res.error,
            });
          }
          return { ok: false, error: res.error };
        }

        setCrmSentByCompany((prev) => ({
          ...prev,
          [key]: {
            sentAtUtc: res.sentAt,
            targetModule: crmSettings.targetModule,
          },
        }));

        if (!options?.silentToast) {
          toast.success(`Sent ${company.companyName} to Zoho CRM (${crmSettings.targetModule})`);
        }
        return { ok: true };
      } finally {
        setSendingCrmKeys((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [crmSettings, decisionMakerIntelByCompany, activeMap, params]
  );

  const bulkSendToCrm = useCallback(
    async (
      targetCompanies: MarketMapCompany[],
      options?: { onMissingConfig?: () => void }
    ) => {
      if (targetCompanies.length === 0) {
        toast.info('Select at least one company to send to Zoho CRM.');
        return;
      }
      if (!crmSettings.webhookUrl.trim()) {
        toast.error('Zoho CRM Webhook URL is missing', {
          description: 'Open API Settings in the top bar to configure your Zoho CRM webhook.',
        });
        options?.onMissingConfig?.();
        return;
      }

      cancelBulkCrmRef.current = false;
      const total = targetCompanies.length;
      let succeeded = 0;
      let failed = 0;

      setBulkCrmProgress({
        active: true,
        total,
        completed: 0,
        succeeded: 0,
        failed: 0,
        currentCompanyName: targetCompanies[0].companyName,
        summaryMessage: null,
      });

      for (let i = 0; i < total; i += 1) {
        if (cancelBulkCrmRef.current) break;
        const comp = targetCompanies[i];
        setBulkCrmProgress({
          active: true,
          total,
          completed: i,
          succeeded,
          failed,
          currentCompanyName: comp.companyName,
          summaryMessage: null,
        });

        const res = await sendCompanyToCrm(comp, { silentToast: true });
        if (res.ok) succeeded += 1;
        else failed += 1;

        setBulkCrmProgress({
          active: true,
          total,
          completed: i + 1,
          succeeded,
          failed,
          currentCompanyName: comp.companyName,
          summaryMessage: null,
        });
      }

      const wasCancelled = cancelBulkCrmRef.current;
      const summary = wasCancelled
        ? `Export stopped: ${succeeded} of ${total} sent to Zoho CRM (${crmSettings.targetModule})${
            failed > 0 ? `, ${failed} failed` : ''
          }.`
        : `Completed: Sent ${succeeded} of ${total} companies to Zoho CRM (${crmSettings.targetModule})${
            failed > 0 ? ` (${failed} failed)` : ''
          }.`;

      setBulkCrmProgress({
        active: false,
        total,
        completed: succeeded + failed,
        succeeded,
        failed,
        currentCompanyName: null,
        summaryMessage: summary,
      });

      if (failed === 0 && !wasCancelled) {
        toast.success(summary);
      } else {
        toast.warning(summary);
      }
    },
    [crmSettings, sendCompanyToCrm]
  );

  const cancelBulkSendToCrm = useCallback(() => {
    cancelBulkCrmRef.current = true;
  }, []);

  const updateAtsSettings = useCallback((next: AtsExportSettings) => {
    const saved = saveAtsSettings(next);
    setAtsSettings(saved);
    return saved;
  }, []);

  const resetAtsSettings = useCallback(() => {
    const cleared = clearAtsSettings();
    setAtsSettings(cleared);
  }, []);

  const saveCompanyOutreachPack = useCallback((companyKey: string, pack: OutreachPack) => {
    setOutreachByCompany((prev) => ({
      ...prev,
      [companyKey]: pack,
    }));
  }, []);

  const buildTransferEnvelopeForCompanies = useCallback(
    (
      targetCompanies: MarketMapCompany[],
      excludeClientDnp = true,
      restructuredBundle?: RestructuredLeadBundle | null
    ): ExpertismTransferEnvelopeV1 => {
      const filtered = excludeClientDnp
        ? targetCompanies.filter((c) => !c.isClientDnp)
        : targetCompanies;
      return buildUnifiedTransferEnvelope({
        activeMap,
        companies: filtered,
        decisionMakerIntelByCompany,
        outreachByCompany,
        searchParams: activeMap?.params || params,
        expandedTitles: activeExpandedTitles,
        restructuredBundle,
      });
    },
    [activeMap, decisionMakerIntelByCompany, outreachByCompany, params, activeExpandedTitles]
  );

  const buildAtsPayloadForCompanies = useCallback(
    (
      targetCompanies: MarketMapCompany[],
      excludeClientDnp = true,
      restructuredBundle?: RestructuredLeadBundle | null
    ): AtsLeadExportPayload => {
      const filtered = excludeClientDnp
        ? targetCompanies.filter((c) => !c.isClientDnp)
        : targetCompanies;
      return buildAtsLeadExportPayload({
        activeMap,
        companies: filtered,
        decisionMakerIntelByCompany,
        outreachByCompany,
        searchParams: activeMap?.params || params,
        expandedTitles: activeExpandedTitles,
        restructuredBundle,
      });
    },
    [activeMap, decisionMakerIntelByCompany, outreachByCompany, params, activeExpandedTitles]
  );

  const sendToAtsWindow = useCallback(
    (
      targetCompanies: MarketMapCompany[],
      options?: {
        overrideSettings?: AtsExportSettings;
        excludeClientDnp?: boolean;
        restructuredBundle?: RestructuredLeadBundle | null;
      }
    ): Promise<PostMessageHandoffResult> => {
      const effectiveSettings = options?.overrideSettings
        ? saveAtsSettings(options.overrideSettings)
        : atsSettings;

      if (options?.overrideSettings) {
        setAtsSettings(effectiveSettings);
      }

      const excludeDnp =
        options?.excludeClientDnp ?? effectiveSettings.excludeClientDnp ?? true;
      const filteredTargets = excludeDnp
        ? targetCompanies.filter((c) => !c.isClientDnp)
        : targetCompanies;

      const envelope = buildTransferEnvelopeForCompanies(
        filteredTargets,
        false,
        options?.restructuredBundle
      );

      if (filteredTargets.length === 0 && !options?.restructuredBundle?.companies.length) {
        toast.info('No eligible companies to send to Expertism_ATS.');
        return Promise.resolve({
          ok: false,
          reason: 'invalid_url',
          exportedAt: envelope.exportedAt,
          counts: {
            clients: 0,
            contacts: 0,
            jobs: 0,
            candidates: 0,
            submissions: 0,
            resumes: 0,
            emailTemplates: 0,
          },
          error: 'No eligible companies selected for export.',
        });
      }

      setIsExportingToAts(true);
      // Invoke window.open synchronously inside click call stack before awaiting promise
      const promise = sendPayloadViaPostMessage({
        targetUrl: effectiveSettings.appOrEndpointUrl,
        payload: envelope,
      });

      return promise.then((res) => {
        setIsExportingToAts(false);
        if (res.ok) {
          const record: AtsSyncRecord = {
            exportedAtUtc: res.exportedAt,
            targetUrl: res.targetUrl || effectiveSettings.appOrEndpointUrl,
            companyCount: res.counts.clients,
            contactCount: res.counts.contacts,
            jobCount: res.counts.jobs,
          };
          setLastAtsExport(record);
          setAtsSentByCompany((prev) => {
            const next = { ...prev };
            for (const c of filteredTargets) {
              const matchedClient = envelope.data.clients.find(
                (cl) => cl.id === (c.normalizedKey || c.id)
              );
              const targetClientId = matchedClient?.id || c.normalizedKey || c.id;
              const matchedContactsCount = envelope.data.contacts.filter(
                (ct) => ct.company_id === targetClientId
              ).length;
              const matchedJobsCount = envelope.data.jobs.filter(
                (j) => j.clientId === targetClientId || j.company_id === targetClientId
              ).length;
              next[c.normalizedKey] = {
                exportedAtUtc: res.exportedAt,
                targetUrl: record.targetUrl,
                companyCount: 1,
                contactCount:
                  matchedContactsCount ||
                  matchedClient?.contacts?.length ||
                  c.decisionMakers.length,
                jobCount: matchedJobsCount || c.exactJobTitlesFound.length,
              };
            }
            return next;
          });
          toast.success(
            `Sent to Expertism_ATS (${formatTransferCountsSummary(res.counts)})`
          );
        } else {
          toast.warning('Direct Expertism_ATS handoff did not complete', {
            description: res.error,
          });
        }
        return res;
      });
    },
    [atsSettings, buildTransferEnvelopeForCompanies]
  );

  const publishMapToAts = useCallback(
    async (
      targetCompanies: MarketMapCompany[],
      options?: {
        overrideSettings?: AtsExportSettings;
        excludeClientDnp?: boolean;
        restructuredBundle?: RestructuredLeadBundle | null;
        onMissingConfig?: () => void;
      }
    ): Promise<{
      ok: boolean;
      error?: string;
      summary?: AtsLeadExportPayload['summary'];
      targetUrl?: string;
    }> => {
      const effectiveSettings = options?.overrideSettings
        ? saveAtsSettings(options.overrideSettings)
        : atsSettings;

      if (options?.overrideSettings) {
        setAtsSettings(effectiveSettings);
      }

      if (!effectiveSettings.appOrEndpointUrl.trim()) {
        options?.onMissingConfig?.();
        return {
          ok: false,
          error: 'Enter your Expertism_ATS app URL or API endpoint first.',
        };
      }

      const excludeDnp =
        options?.excludeClientDnp ?? effectiveSettings.excludeClientDnp ?? true;
      const filteredTargets = excludeDnp
        ? targetCompanies.filter((c) => !c.isClientDnp)
        : targetCompanies;

      if (filteredTargets.length === 0 && !options?.restructuredBundle?.companies.length) {
        toast.info('No eligible companies to export to Expertism_ATS.');
        return { ok: false, error: 'No eligible companies to export.' };
      }

      const payload = buildAtsPayloadForCompanies(
        filteredTargets,
        false,
        options?.restructuredBundle
      );
      setIsExportingToAts(true);
      try {
        const res = await dispatchAtsExport({
          settings: effectiveSettings,
          payload,
        });

        if (!res.ok) {
          toast.error('Failed to publish leads to Expertism_ATS', {
            description: res.error,
          });
          return { ok: false, error: res.error };
        }

        const record: AtsSyncRecord = {
          exportedAtUtc: res.exportedAt,
          targetUrl: res.targetUrl || effectiveSettings.appOrEndpointUrl,
          companyCount: payload.summary.companyCount,
          contactCount: payload.summary.contactCount,
          jobCount: payload.summary.jobCount,
        };
        setLastAtsExport(record);
        setAtsSentByCompany((prev) => {
          const next = { ...prev };
          for (const c of filteredTargets) {
            next[c.normalizedKey] = {
              exportedAtUtc: res.exportedAt,
              targetUrl: record.targetUrl,
              companyCount: 1,
              contactCount:
                payload.contacts.filter((ct) => ct.companyExternalId === c.normalizedKey)
                  .length || c.decisionMakers.length,
              jobCount:
                payload.jobs.filter((jb) => jb.companyExternalId === c.normalizedKey).length ||
                c.exactJobTitlesFound.length,
            };
          }
          return next;
        });

        if (effectiveSettings.alsoSyncSupabase && isSupabaseConfigured) {
          const sbSync = await syncActiveMapToSupabase({
            bundleOverride: options?.restructuredBundle,
            silent: true,
          });
          if (!sbSync.ok && sbSync.errors?.length) {
            toast.warning('ATS published, but Supabase sync reported an issue', {
              description: sbSync.errors[0],
            });
          } else if (sbSync.contactsTableMissing || sbSync.jobsMigrationMissing) {
            toast.warning('ATS published; Supabase schema migration needed', {
              description: sbSync.errors?.join(' '),
            });
          }
        }

        toast.success(
          `Published ${payload.summary.companyCount} companies, ${payload.summary.contactCount} contacts & ${payload.summary.jobCount} job leads to Expertism_ATS`
        );
        return {
          ok: true,
          summary: payload.summary,
          targetUrl: record.targetUrl,
        };
      } finally {
        setIsExportingToAts(false);
      }
    },
    [atsSettings, buildAtsPayloadForCompanies, syncActiveMapToSupabase]
  );

  const publishBatchedToAts = useCallback(
    async (
      bundle: RestructuredLeadBundle,
      options?: {
        overrideSettings?: AtsExportSettings;
        batchSize?: number;
        onProgress?: (progress: BatchPublishProgress) => void;
      }
    ) => {
      const effectiveSettings = options?.overrideSettings
        ? saveAtsSettings(options.overrideSettings)
        : atsSettings;

      if (options?.overrideSettings) {
        setAtsSettings(effectiveSettings);
      }

      if (bundle.companies.length === 0) {
        return {
          ok: false,
          exportedAt: new Date().toISOString(),
          totalBatches: 0,
          succeededCompanies: 0,
          failedCompanies: 0,
          totalContacts: 0,
          totalJobs: 0,
          batchErrors: ['No eligible companies in the restructured bundle.'],
        };
      }

      setIsExportingToAts(true);
      try {
        const res = await dispatchAtsExportBatched({
          settings: effectiveSettings,
          activeMap,
          bundle,
          outreachByCompany,
          searchParams: activeMap?.params || params,
          expandedTitles: activeExpandedTitles,
          batchSize: options?.batchSize ?? 5,
          onProgress: options?.onProgress,
        });

        if (res.succeededCompanies > 0) {
          const record: AtsSyncRecord = {
            exportedAtUtc: res.exportedAt,
            targetUrl: res.targetUrl || effectiveSettings.appOrEndpointUrl,
            companyCount: res.succeededCompanies,
            contactCount: res.totalContacts,
            jobCount: res.totalJobs,
          };
          setLastAtsExport(record);
          setAtsSentByCompany((prev) => {
            const next = { ...prev };
            for (const c of bundle.companies) {
              next[c.normalizedKey] = {
                exportedAtUtc: res.exportedAt,
                targetUrl: record.targetUrl,
                companyCount: 1,
                contactCount: c.contacts.length,
                jobCount: c.job_specs.length,
              };
            }
            return next;
          });

          if (effectiveSettings.alsoSyncSupabase && isSupabaseConfigured) {
            const sbSync = await syncActiveMapToSupabase({ bundleOverride: bundle, silent: true });
            if (!sbSync.ok && sbSync.errors?.length) {
              res.batchErrors.push(`Supabase DB sync: ${sbSync.errors[0]}`);
            } else if (sbSync.contactsTableMissing || sbSync.jobsMigrationMissing) {
              if (sbSync.errors?.length) res.batchErrors.push(...sbSync.errors);
            }
          }
        }

        if (res.ok) {
          toast.success(
            `Published ${res.succeededCompanies} companies (${res.totalContacts} contacts, ${res.totalJobs} job specs) to Expertism_ATS in ${res.totalBatches} batches`
          );
        } else if (res.succeededCompanies > 0) {
          toast.warning(
            `Partially published ${res.succeededCompanies} companies (${res.failedCompanies} failed) to Expertism_ATS`
          );
        } else {
          console.warn('[ATSExport] Batched publish did not complete:', res.batchErrors);
          toast.error('Batched Expertism_ATS publish failed', {
            description: res.batchErrors[0] || 'Check Expertism_ATS URL and retry.',
          });
        }

        return res;
      } finally {
        setIsExportingToAts(false);
      }
    },
    [atsSettings, activeMap, outreachByCompany, params, activeExpandedTitles, syncActiveMapToSupabase]
  );

  const publishBatchedToCrm = useCallback(
    async (
      bundle: RestructuredLeadBundle,
      options?: {
        overrideSettings?: ZohoCrmSettings;
        batchSize?: number;
        onProgress?: (progress: BatchPublishProgress) => void;
      }
    ) => {
      const effectiveSettings = options?.overrideSettings
        ? saveZohoCrmSettings(options.overrideSettings)
        : crmSettings;

      if (options?.overrideSettings) {
        setCrmSettings(effectiveSettings);
      }

      if (bundle.companies.length === 0) {
        return {
          ok: false,
          sentAt: new Date().toISOString(),
          totalBatches: 0,
          succeededCompanies: 0,
          failedCompanies: 0,
          totalContacts: 0,
          totalJobs: 0,
          batchErrors: ['No eligible companies in the restructured bundle.'],
        };
      }

      const res = await dispatchZohoWebhookBatched({
        settings: effectiveSettings,
        bundle,
        searchParams: activeMap?.params || params,
        batchSize: options?.batchSize ?? 5,
        onProgress: options?.onProgress,
      });

      if (res.succeededCompanies > 0) {
        setCrmSentByCompany((prev) => {
          const next = { ...prev };
          for (const c of bundle.companies) {
            next[c.normalizedKey] = {
              sentAtUtc: res.sentAt,
              targetModule: effectiveSettings.targetModule,
            };
          }
          return next;
        });
      }

      if (res.ok) {
        toast.success(
          `Dispatched ${res.succeededCompanies} companies (${res.totalContacts} contacts, ${res.totalJobs} job specs) to CRM webhook in ${res.totalBatches} batches`
        );
      } else if (res.succeededCompanies > 0) {
        toast.warning(
          `CRM webhook partially succeeded: ${res.succeededCompanies} sent, ${res.failedCompanies} failed`
        );
      } else {
        toast.error('CRM webhook batch publish failed', {
          description: res.batchErrors[0] || 'Verify webhook URL and try again.',
        });
      }

      return res;
    },
    [crmSettings, activeMap, params]
  );

  const exportCompaniesToAts = useCallback(
    async (
      targetCompanies: MarketMapCompany[],
      scopedLabel?: string
    ): Promise<{
      ok: boolean;
      needsModal: boolean;
      bundle?: RestructuredLeadBundle;
      notice?: string;
    }> => {
      const excludeDnp = atsSettings.excludeClientDnp ?? true;
      const eligible = excludeDnp
        ? targetCompanies.filter((c) => !c.isClientDnp)
        : targetCompanies;

      if (eligible.length === 0) {
        toast.info('No eligible companies to export to Expertism_ATS.');
        return { ok: false, needsModal: false };
      }

      setIsExportingToAts(true);
      const toastId = toast.loading(
        `Gathering contacts for ${eligible.length} ${
          eligible.length === 1 ? 'company' : 'companies'
        }...`
      );

      try {
        // 1. Gather all contacts automatically across every company before exporting
        const enrichResult = await runPrePublishEnrichmentPass({
          activeMap,
          companies: eligible,
          decisionMakerIntelByCompany,
          searchParams: activeMap?.params || params,
          expandedTitles: activeExpandedTitles,
          forceRefreshAll: false,
          onBatchComplete: applyEnrichmentBatch,
          onProgress: (p) => {
            if (p.active && p.currentCompanyName) {
              toast.loading(
                `Gathering contacts (${p.completed}/${p.total}): ${p.currentCompanyName}...`,
                { id: toastId }
              );
            }
          },
        });

        const bundle = enrichResult.bundle;
        const summaryLabel = `${bundle.summary.companyCount} ${
          bundle.summary.companyCount === 1 ? 'company' : 'companies'
        }, ${bundle.summary.contactCount} linked contacts & ${
          bundle.summary.jobSpecCount
        } job leads`;

        let atsSuccess = false;
        let atsHtmlFallback = false;
        let atsErrorMsg: string | undefined;

        // 2. Populate Companies/Leads AND Contacts tables on configured Expertism_ATS REST endpoint
        if (atsSettings.appOrEndpointUrl.trim()) {
          toast.loading(`Exporting ${summaryLabel} to Expertism_ATS...`, {
            id: toastId,
          });

          const atsRes = await dispatchAtsExportBatched({
            settings: atsSettings,
            activeMap,
            bundle,
            outreachByCompany,
            searchParams: activeMap?.params || params,
            expandedTitles: activeExpandedTitles,
            batchSize: 5,
          });

          if (atsRes.succeededCompanies > 0) {
            atsSuccess = atsRes.ok || atsRes.succeededCompanies > 0;
            const record: AtsSyncRecord = {
              exportedAtUtc: atsRes.exportedAt,
              targetUrl: atsRes.targetUrl || atsSettings.appOrEndpointUrl,
              companyCount: atsRes.succeededCompanies,
              contactCount: atsRes.totalContacts,
              jobCount: atsRes.totalJobs,
            };
            setLastAtsExport(record);
            setAtsSentByCompany((prev) => {
              const next = { ...prev };
              for (const c of bundle.companies) {
                next[c.normalizedKey] = {
                  exportedAtUtc: atsRes.exportedAt,
                  targetUrl: record.targetUrl,
                  companyCount: 1,
                  contactCount: c.contacts.length,
                  jobCount: c.job_specs.length,
                };
              }
              return next;
            });
          } else {
            atsErrorMsg = atsRes.batchErrors[0];
            atsHtmlFallback = Boolean(
              atsErrorMsg &&
                /returned an HTML page|non-JSON|did not confirm JSON/i.test(atsErrorMsg)
            );
          }
        }

        // 3. Populate relational Supabase tables (uk_bd_leads + contacts + jobs) when configured
        let sbResult: {
          ok: boolean;
          companiesCount: number;
          contactsCount: number;
          jobsCount: number;
          contactsTableMissing?: boolean;
          jobsMigrationMissing?: boolean;
          errors?: string[];
          skippedReason?: string;
        } = { ok: false, companiesCount: 0, contactsCount: 0, jobsCount: 0 };

        if (
          isSupabaseConfigured &&
          (atsSettings.alsoSyncSupabase || !atsSettings.appOrEndpointUrl.trim() || atsSuccess)
        ) {
          sbResult = await syncActiveMapToSupabase({
            bundleOverride: bundle,
            companiesOverride: enrichResult.updatedCompanies,
            intelOverride: enrichResult.updatedIntelByCompany,
            silent: true,
          });
        }

        if (atsSuccess) {
          const sbSuffix = sbResult.ok
            ? sbResult.contactsTableMissing || sbResult.jobsMigrationMissing
              ? ` · Supabase uk_bd_leads (${sbResult.companiesCount}) synced; apply pending SQL migrations for contacts/jobs`
              : ` · Synced Supabase companies (${sbResult.companiesCount}), contacts (${sbResult.contactsCount}) & jobs (${sbResult.jobsCount})`
            : '';
          if (sbResult.contactsTableMissing || sbResult.jobsMigrationMissing || sbResult.errors?.length) {
            toast.warning(`Exported ${summaryLabel} to Expertism_ATS${sbSuffix}`, {
              id: toastId,
              description: sbResult.errors?.[0],
            });
          } else {
            toast.success(`Exported ${summaryLabel} to Expertism_ATS${sbSuffix}`, {
              id: toastId,
            });
          }
          return { ok: true, needsModal: false, bundle };
        }

        if (sbResult.ok) {
          const exportedAt = new Date().toISOString();
          const record: AtsSyncRecord = {
            exportedAtUtc: exportedAt,
            targetUrl: 'supabase://uk_bd_leads+contacts+jobs',
            companyCount: sbResult.companiesCount,
            contactCount: sbResult.contactsCount,
            jobCount: sbResult.jobsCount,
          };
          setLastAtsExport(record);
          setAtsSentByCompany((prev) => {
            const next = { ...prev };
            for (const c of bundle.companies) {
              next[c.normalizedKey] = {
                exportedAtUtc: exportedAt,
                targetUrl: record.targetUrl,
                companyCount: 1,
                contactCount: c.contacts.length,
                jobCount: c.job_specs.length,
              };
            }
            return next;
          });

          if (sbResult.contactsTableMissing || sbResult.jobsMigrationMissing) {
            toast.warning(
              `Synced ${sbResult.companiesCount} companies (${sbResult.contactsCount} contacts, ${sbResult.jobsCount} jobs) — migration needed`,
              {
                id: toastId,
                description: sbResult.errors?.join(' '),
              }
            );
          } else {
            toast.success(
              `Updated Companies (${sbResult.companiesCount}), Contacts (${sbResult.contactsCount}) & Jobs (${sbResult.jobsCount}) in relational database`,
              { id: toastId }
            );
          }
          return { ok: true, needsModal: false, bundle };
        }

        // Neither REST nor Supabase direct write completed: surface exact cause & open transfer modal
        const scopeText = scopedLabel ? ` (${scopedLabel})` : '';
        const sbErrorDetail = sbResult.errors?.[0] || sbResult.skippedReason || '';
        if (atsErrorMsg) {
          console.warn('[ATSExport] REST delivery fallback to modal:', atsErrorMsg);
        }
        if (sbErrorDetail) {
          console.warn('[ATSExport] Supabase write skipped/failed:', sbErrorDetail);
        }

        const notice = atsHtmlFallback
          ? `Gathered ${bundle.summary.contactCount} contacts & ${bundle.summary.jobSpecCount} formatted job specs across ${bundle.summary.companyCount} companies. Target URL returned an HTML web app — click "Send to Expertism_ATS" below to hand off via browser window, sign in to Supabase, or download the JSON bundle.`
          : atsErrorMsg
          ? `Gathered ${bundle.summary.contactCount} contacts & ${bundle.summary.jobSpecCount} jobs across ${bundle.summary.companyCount} companies, but REST delivery failed: ${atsErrorMsg}`
          : sbResult.skippedReason === 'no_auth_session'
          ? `Gathered ${bundle.summary.contactCount} contacts & ${bundle.summary.jobSpecCount} formatted jobs across ${bundle.summary.companyCount} companies${scopeText}. Database write skipped because no Supabase session is signed in — sign in to Supabase below, connect an Expertism_ATS endpoint URL, or export the JSON bundle.`
          : sbErrorDetail
          ? `Gathered ${bundle.summary.contactCount} contacts & ${bundle.summary.jobSpecCount} jobs, but Supabase sync reported: ${sbErrorDetail}`
          : `Gathered ${bundle.summary.contactCount} contacts & ${bundle.summary.jobSpecCount} formatted jobs across ${bundle.summary.companyCount} companies${scopeText}. Choose a target below to publish.`;

        if (atsErrorMsg && !atsHtmlFallback) {
          toast.error('ATS endpoint delivery failed — review options in modal', {
            id: toastId,
            description: atsErrorMsg,
          });
        } else if (sbResult.skippedReason === 'no_auth_session') {
          toast.warning(
            `Gathered ${bundle.summary.contactCount} contacts & ${bundle.summary.jobSpecCount} jobs (sign-in or endpoint needed to save)`,
            {
              id: toastId,
              description:
                'Sign in to Supabase inside the Export modal or configure an Expertism_ATS endpoint URL.',
            }
          );
        } else {
          toast.info(
            `Gathered ${bundle.summary.contactCount} contacts & ${bundle.summary.jobSpecCount} jobs across ${bundle.summary.companyCount} companies`,
            {
              id: toastId,
              description: 'Choose your ATS endpoint, Supabase DB sync, or JSON export.',
            }
          );
        }

        return {
          ok: false,
          needsModal: true,
          bundle,
          notice,
        };
      } catch (err) {
        console.error('[ATSExport] Export workflow error:', err);
        const msg = err instanceof Error ? err.message : 'Export to ATS failed.';
        toast.error('Export to ATS failed', { id: toastId, description: msg });
        return { ok: false, needsModal: false };
      } finally {
        setIsExportingToAts(false);
      }
    },
    [
      atsSettings,
      activeMap,
      decisionMakerIntelByCompany,
      params,
      activeExpandedTitles,
      applyEnrichmentBatch,
      outreachByCompany,
      syncActiveMapToSupabase,
    ]
  );

  const enrichTargetCompanies = useCallback(
    async (
      targetCompanies: MarketMapCompany[],
      options?: {
        forceRefreshAll?: boolean;
        fastMode?: boolean;
        onProgress?: (progress: {
          active: boolean;
          total: number;
          completed: number;
          enrichedCount: number;
          skippedCount: number;
          failedCount: number;
          currentCompanyName: string | null;
        }) => void;
      }
    ) => {
      const enrichResult = await runPrePublishEnrichmentPass({
        activeMap,
        companies: targetCompanies,
        decisionMakerIntelByCompany,
        searchParams: activeMap?.params || params,
        expandedTitles: activeExpandedTitles,
        forceRefreshAll: options?.forceRefreshAll ?? false,
        fastMode: options?.fastMode,
        onBatchComplete: applyEnrichmentBatch,
        onProgress: options?.onProgress,
      });

      // Best-effort Supabase sync when user is authenticated
      if (isSupabaseConfigured && enrichResult.enrichedCount > 0) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.user) {
          await syncActiveMapToSupabase({
            companiesOverride: enrichResult.updatedCompanies,
            intelOverride: enrichResult.updatedIntelByCompany,
            silent: true,
          });
        }
      }

      return enrichResult;
    },
    [
      activeMap,
      decisionMakerIntelByCompany,
      params,
      activeExpandedTitles,
      applyEnrichmentBatch,
      syncActiveMapToSupabase,
    ]
  );

  return {
    savedMaps,
    activeMap,
    activeCompanies,
    params,
    setParams,
    expandedTitles,
    activeExpandedTitles,
    isExpanding,
    isMapping,
    isDeepening,
    isSyncingSupabase,
    mapError,
    clientDnpCount: clientDnpKeys.length,
    switchCountry,
    expandTitles,
    mapFullMarket,
    deepenMarketSweep,
    toggleExpandedTitle,
    addCustomExpandedTitle,
    toggleClientDnp,
    selectSavedMap,
    deleteSavedMap,
    renameSavedMap,
    exportActiveCsv,
    syncActiveMapToSupabase,
    decisionMakerIntelByCompany,
    saveCompanyDmIntel,
    updateCompanyDmIntelMeta,
    updateDecisionMakerField,
    addDecisionMakerRecord,
    updateCompanyRecord,
    applyEnrichmentBatch,
    enrichTargetCompanies,
    presets,
    activePresetId,
    deletedBuiltinCount: deletedBuiltinIds.length,
    applyPreset,
    applyAllPresetsAsOne,
    applyVerticalCategory,
    createPreset,
    updatePreset,
    deletePreset,
    restoreBuiltInPresets,
    crmSettings,
    updateCrmSettings,
    resetCrmSettings,
    crmSentByCompany,
    sendingCrmKeys,
    bulkCrmProgress,
    sendCompanyToCrm,
    bulkSendToCrm,
    cancelBulkSendToCrm,
    atsSettings,
    updateAtsSettings,
    resetAtsSettings,
    lastAtsExport,
    atsSentByCompany,
    isExportingToAts,
    outreachByCompany,
    saveCompanyOutreachPack,
    buildTransferEnvelopeForCompanies,
    buildAtsPayloadForCompanies,
    sendToAtsWindow,
    publishMapToAts,
    publishBatchedToAts,
    publishBatchedToCrm,
    exportCompaniesToAts,
  };
}
