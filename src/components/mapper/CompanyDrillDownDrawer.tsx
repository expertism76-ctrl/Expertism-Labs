import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  Newspaper,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  UploadCloud,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AtsSyncRecord,
  CompaniesHouseLookupResult,
  CompanyDecisionMakerIntel,
  CrmSyncRecord,
  DecisionMakerFormRoleType,
  EnrichmentChannelId,
  EnrichmentChannelStatus,
  ExtractedDecisionMakerRecord,
  MarketCountry,
  MarketMapCompany,
  MarketMapSearchParams,
  OutreachPack,
  OutreachStatus,
  RoleNonNegotiableCriterion,
  ZohoCrmModule,
} from '../../types/marketMap';
import {
  buildCompaniesHouseUrl,
  buildCompanyDecisionMakerXRayQuery,
  buildGoogleSearchUrl,
  buildLinkedInXRayUrl,
  formatSalaryRange,
  inferEmailFromPattern,
  sanitizeExternalUrl,
} from '../../utils/marketMapUtils';

const STORAGE_SERPER_KEY = 'expertism_serper_api_key_v1';

const CHANNEL_LABELS: Record<EnrichmentChannelId, string> = {
  gemini_grounding: 'Gemini Search Grounding',
  serper_xray: 'Serper X-Ray',
  company_registry: 'Companies House / Registry',
  adzuna_jobs: 'Adzuna Jobs',
};

interface CompanyDrillDownDrawerProps {
  company: MarketMapCompany | null;
  searchParams: MarketMapSearchParams;
  expandedTitles: string[];
  cachedIntel: CompanyDecisionMakerIntel | null;
  onSaveIntel: (companyKey: string, intel: CompanyDecisionMakerIntel) => void;
  onUpdateIntelMeta: (
    companyKey: string,
    patch: Partial<
      Pick<
        CompanyDecisionMakerIntel,
        'companyOutreachNotes' | 'preferredChannel' | 'companyContactNumber'
      >
    >
  ) => void;
  onUpdateDecisionMaker: (
    companyKey: string,
    recordId: string,
    patch: Partial<ExtractedDecisionMakerRecord>
  ) => void;
  onAddDecisionMaker: (companyKey: string, record: ExtractedDecisionMakerRecord) => void;
  onUpdateCompany: (companyKey: string, patch: Partial<MarketMapCompany>) => void;
  onClose: () => void;
  onToggleClientDnp: (company: MarketMapCompany) => void;
  isCrmConfigured: boolean;
  crmTargetModule: ZohoCrmModule;
  crmSentRecord: CrmSyncRecord | null;
  isSendingToCrm: boolean;
  onSendToCrm: (company: MarketMapCompany) => Promise<{ ok: boolean; error?: string }>;
  onOpenApiSettings: () => void;
  isAtsConfigured: boolean;
  atsSentRecord: AtsSyncRecord | null;
  isExportingToAts: boolean;
  onExportCompanyToAts: (company: MarketMapCompany) => void;
  cachedOutreach?: OutreachPack | null;
  onSaveOutreach?: (companyKey: string, pack: OutreachPack) => void;
}

const ROLE_TYPES: DecisionMakerFormRoleType[] = [
  'Economic Buyer',
  'Hiring Manager',
  'Technical Lead',
  'Talent Gatekeeper',
];

const OUTREACH_STATUSES: OutreachStatus[] = [
  'Not Contacted',
  'Sequence Queued',
  'Contacted',
  'Replied',
  'Meeting Booked',
  'Do Not Contact',
];

function mapLegacyRoleType(raw: string): DecisionMakerFormRoleType {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('talent') || lower.includes('gatekeeper')) return 'Talent Gatekeeper';
  if (lower.includes('director') || lower.includes('cto') || lower.includes('vp')) {
    return 'Economic Buyer';
  }
  if (lower.includes('platform') || lower.includes('principal') || lower.includes('tech')) {
    return 'Technical Lead';
  }
  return 'Hiring Manager';
}

function buildBaselineIntel(
  company: MarketMapCompany,
  country: MarketCountry,
  mappedRolesLabel = ''
): CompanyDecisionMakerIntel {
  const primaryXrayQuery = buildCompanyDecisionMakerXRayQuery({
    companyName: company.companyName,
    region: company.region,
    country,
  });
  const secondaryXrayQuery = buildCompanyDecisionMakerXRayQuery({
    companyName: company.companyName,
    roles: [
      'Head of Platform',
      'Head of Backend',
      'Principal Engineer',
      'Engineering Manager',
      'Tech Lead',
    ],
    region: company.region,
    country,
    skills: company.coreTechStack,
  });

  const decisionMakers: ExtractedDecisionMakerRecord[] = (
    company.decisionMakers.length > 0
      ? company.decisionMakers
      : [
          {
            roleTitle: 'CTO / VP Engineering',
            department: 'Engineering Leadership',
            decisionMakerType: 'Hiring Manager' as const,
          },
          {
            roleTitle: 'Head of Engineering',
            department: 'Software Delivery',
            decisionMakerType: 'Hiring Manager' as const,
          },
          {
            roleTitle: 'Head of Talent Acquisition',
            department: 'People & Recruitment',
            decisionMakerType: 'Talent Gatekeeper' as const,
          },
        ]
  ).map((dm, idx) => {
    const personOrRole = dm.personName?.trim() || `Target ${dm.roleTitle}`;
    const hasName = Boolean(dm.personName?.trim());
    const xrayQueryUsed = `site:linkedin.com/in "${company.companyName.replace(/"/g, '')}" "${
      hasName ? dm.personName : dm.roleTitle
    }"`;
    return {
      id: `dm-base-${company.normalizedKey}-${idx + 1}`,
      companyId: company.normalizedKey || company.id,
      companyName: company.companyName.trim(),
      fullName: personOrRole,
      currentTitle: dm.roleTitle,
      roleType: mapLegacyRoleType(`${dm.decisionMakerType} ${dm.roleTitle}`),
      department: dm.department || 'Engineering',
      targetRoles:
        mappedRolesLabel ||
        company.exactJobTitlesFound.slice(0, 3).join(', ') ||
        'Target Engineering Roles',
      location: company.region,
      tenureAndBackgroundSignals: `Mapped ${company.companyTier} engineering seat overseeing ${
        company.coreTechStack.slice(0, 3).join(', ') || 'core product engineering'
      }.`,
      inferredEmail: hasName
        ? inferEmailFromPattern(dm.personName!, company.emailPattern, company.domain)
        : '',
      contactNumber: company.companyPhone || '',
      contactAngle: company.headhuntingAngle,
      outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
      notes: '',
      confidenceScore: hasName ? 70 : 48,
      sourceUrl: null,
      sourceTitle: null,
      rawSnippet: null,
      xrayQueryUsed,
      xraySearchUrl: buildLinkedInXRayUrl(
        company.companyName,
        hasName ? dm.personName! : dm.roleTitle,
        company.region,
        country
      ),
      isClientDnp: false,
      provenance: {
        fullNameAndTitle: 'inferred',
        locationAndSignals: 'inferred',
        inferredEmail: 'inferred',
        contactNumber: company.companyPhone ? 'snippet' : 'inferred',
        contactAngle: 'inferred',
      },
    };
  });

  return {
    companyKey: company.normalizedKey,
    companyName: company.companyName.trim(),
    provider: 'gemini_synthesis',
    providerLabel: 'Baseline Role Map (Ready for X-Ray Extraction)',
    executedAtUtc: new Date().toISOString(),
    companyContactNumber: company.companyPhone || null,
    primaryXrayQuery,
    primaryXrayUrl: buildGoogleSearchUrl(primaryXrayQuery),
    secondaryXrayQuery,
    secondaryXrayUrl: buildGoogleSearchUrl(secondaryXrayQuery),
    companyOutreachNotes: '',
    preferredChannel: 'Email',
    decisionMakers,
  };
}

export const CompanyDrillDownDrawer: React.FC<CompanyDrillDownDrawerProps> = ({
  company,
  searchParams,
  expandedTitles,
  cachedIntel,
  onSaveIntel,
  onUpdateIntelMeta,
  onUpdateDecisionMaker,
  onAddDecisionMaker,
  onUpdateCompany,
  onClose,
  onToggleClientDnp,
  isCrmConfigured,
  crmTargetModule,
  crmSentRecord,
  isSendingToCrm,
  onSendToCrm,
  onOpenApiSettings,
  isAtsConfigured,
  atsSentRecord,
  isExportingToAts,
  onExportCompanyToAts,
  cachedOutreach = null,
  onSaveOutreach,
}) => {
  const [drawerTab, setDrawerTab] = useState<'intel' | 'outreach'>('intel');
  const [chLookup, setChLookup] = useState<CompaniesHouseLookupResult | null>(null);
  const [loadingCh, setLoadingCh] = useState(false);

  const [loadingXray, setLoadingXray] = useState(false);
  const [enrichingLive, setEnrichingLive] = useState(false);
  const [xrayError, setXrayError] = useState<string | null>(null);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [crmSendError, setCrmSendError] = useState<string | null>(null);
  const [selectedLeaderId, setSelectedLeaderId] = useState<string | null>(null);
  const [showAllLeaders, setShowAllLeaders] = useState(false);
  const [expandedLiveJobIdx, setExpandedLiveJobIdx] = useState<number | null>(null);

  const [showSerperSettings, setShowSerperSettings] = useState(false);
  const [serperKeyInput, setSerperKeyInput] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_SERPER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [hasCustomSerperKey, setHasCustomSerperKey] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(STORAGE_SERPER_KEY)?.trim());
    } catch {
      return false;
    }
  });

  const [outreach, setOutreach] = useState<OutreachPack | null>(null);
  const [generatingOutreach, setGeneratingOutreach] = useState(false);
  const [outreachError, setOutreachError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const inFlightCompanyKeyRef = useRef<string | null>(null);
  const profileFormSectionRef = useRef<HTMLDivElement | null>(null);

  const country: MarketCountry =
    searchParams.country || (company?.currency === 'ZAR' ? 'ZA' : 'UK');
  const isZa = country === 'ZA';
  const currency = company?.currency || (isZa ? 'ZAR' : 'GBP');
  const mappedRolesLabel = useMemo(
    () =>
      (searchParams.primaryTitles.length > 0
        ? searchParams.primaryTitles
        : expandedTitles
      )
        .slice(0, 5)
        .join(', ') || 'Target Market Map Roles',
    [searchParams.primaryTitles, expandedTitles]
  );

  const activeRoleCriteria = useMemo<RoleNonNegotiableCriterion[]>(() => {
    const matrix = searchParams.roleSkillMatrix || [];
    if (matrix.length === 0) return [];
    const activeTitles = (
      expandedTitles.length > 0 ? expandedTitles : searchParams.primaryTitles
    )
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean);
    if (activeTitles.length === 0) return matrix;
    const matched = matrix.filter((entry) => {
      const rt = entry.roleTitle.toLowerCase().trim();
      const base = rt.split('(')[0].trim();
      return activeTitles.some((t) => t === rt || rt.includes(t) || t.includes(base));
    });
    return matched.length > 0 ? matched : matrix;
  }, [searchParams.roleSkillMatrix, expandedTitles, searchParams.primaryTitles]);

  const screeningBriefText = useMemo(() => {
    if (activeRoleCriteria.length === 0 || !company) return '';
    return [
      `${company.companyName} — Non-Negotiable Screening & BD Calibration Brief`,
      '',
      ...activeRoleCriteria.map(
        (role) =>
          `${role.roleTitle}\n${role.nonNegotiableSkills.map((s) => `  - ${s}`).join('\n')}`
      ),
    ].join('\n\n');
  }, [activeRoleCriteria, company]);

  const runXRayExtraction = useCallback(
    async (targetCompany: MarketMapCompany, forceRefresh = false) => {
      if (!forceRefresh && inFlightCompanyKeyRef.current === targetCompany.normalizedKey) {
        return;
      }
      inFlightCompanyKeyRef.current = targetCompany.normalizedKey;
      setLoadingXray(true);
      setXrayError(null);

      let clientSerperKey = '';
      try {
        clientSerperKey = (
          localStorage.getItem(STORAGE_SERPER_KEY) ||
          (import.meta.env.VITE_SERPER_API_KEY as string | undefined) ||
          ''
        ).trim();
      } catch {
        clientSerperKey = '';
      }

      try {
        const res = await fetch('/api/market-map/decision-maker-xray', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(clientSerperKey ? { 'X-Serper-Api-Key': clientSerperKey } : {}),
          },
          body: JSON.stringify({
            country,
            company: targetCompany,
            targetTitles:
              expandedTitles.length > 0 ? expandedTitles : searchParams.primaryTitles,
            skills: searchParams.skills,
            roleSkillMatrix: searchParams.roleSkillMatrix,
          }),
        });
        const json = (await res.json()) as CompanyDecisionMakerIntel & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || 'Decision-maker X-Ray extraction failed.');
        }

        if (json.companyContactNumber) {
          onUpdateCompany(targetCompany.normalizedKey, {
            companyPhone: json.companyContactNumber,
          });
        }

        // Preserve any recruiter-saved outreach statuses/notes/numbers on matching names or titles if re-running
        if (cachedIntel && cachedIntel.companyKey === targetCompany.normalizedKey) {
          const priorByName = new Map(
            cachedIntel.decisionMakers.map((d) => [d.fullName.toLowerCase(), d])
          );
          json.companyOutreachNotes = cachedIntel.companyOutreachNotes || '';
          json.preferredChannel = cachedIntel.preferredChannel || 'Email';
          json.companyContactNumber =
            json.companyContactNumber || cachedIntel.companyContactNumber || null;
          json.decisionMakers = json.decisionMakers.map((rec) => {
            const match = priorByName.get(rec.fullName.toLowerCase());
            if (!match) return rec;
            return {
              ...rec,
              outreachStatus: match.outreachStatus,
              notes: match.notes,
              isClientDnp: Boolean(match.isClientDnp),
              inferredEmail: match.inferredEmail || rec.inferredEmail,
              contactNumber: match.contactNumber || rec.contactNumber || '',
              targetRoles: rec.targetRoles || match.targetRoles,
            };
          });
        }

        const parentId = targetCompany.normalizedKey || targetCompany.id;
        const parentName = targetCompany.companyName.trim();
        json.companyKey = parentId;
        json.companyName = parentName;
        json.decisionMakers = (json.decisionMakers || []).map((rec) => ({
          ...rec,
          companyId: parentId,
          companyName: parentName,
        }));

        onSaveIntel(targetCompany.normalizedKey, json);
        setSelectedLeaderId(json.decisionMakers[0]?.id || null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'X-Ray extraction failed.';
        setXrayError(msg);
        if (!cachedIntel) {
          const fallbackIntel = buildBaselineIntel(targetCompany, country, mappedRolesLabel);
          onSaveIntel(targetCompany.normalizedKey, fallbackIntel);
          setSelectedLeaderId(fallbackIntel.decisionMakers[0]?.id || null);
        }
      } finally {
        setLoadingXray(false);
        if (inFlightCompanyKeyRef.current === targetCompany.normalizedKey) {
          inFlightCompanyKeyRef.current = null;
        }
      }
    },
    [
      country,
      expandedTitles,
      searchParams.primaryTitles,
      searchParams.skills,
      searchParams.roleSkillMatrix,
      cachedIntel,
      mappedRolesLabel,
      onSaveIntel,
      onUpdateCompany,
    ]
  );

  const handleSaveSerperKey = () => {
    const clean = serperKeyInput.trim();
    try {
      if (clean) {
        localStorage.setItem(STORAGE_SERPER_KEY, clean);
        setHasCustomSerperKey(true);
        toast.success('Serper API key saved locally for live X-Ray enrichment.');
      } else {
        localStorage.removeItem(STORAGE_SERPER_KEY);
        setHasCustomSerperKey(false);
        toast.info('Removed local Serper API key.');
      }
      setShowSerperSettings(false);
    } catch {
      toast.error('Unable to save Serper key to browser storage.');
    }
  };

  const handleEnrichLiveIntel = useCallback(async () => {
    if (!company || enrichingLive) return;
    setEnrichingLive(true);
    setEnrichError(null);

    let clientSerperKey = '';
    try {
      clientSerperKey = (
        localStorage.getItem(STORAGE_SERPER_KEY) ||
        (import.meta.env.VITE_SERPER_API_KEY as string | undefined) ||
        ''
      ).trim();
    } catch {
      clientSerperKey = '';
    }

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
          targetTitles:
            expandedTitles.length > 0 ? expandedTitles : searchParams.primaryTitles,
          skills: searchParams.skills,
          roleSkillMatrix: searchParams.roleSkillMatrix,
        }),
      });

      const json = (await res.json()) as {
        companyPatch?: Partial<MarketMapCompany>;
        intel?: CompanyDecisionMakerIntel;
        error?: string;
      };

      if (!res.ok || !json.intel) {
        throw new Error(json.error || 'Multi-channel live enrichment failed.');
      }

      if (json.companyPatch) {
        onUpdateCompany(company.normalizedKey, json.companyPatch);
      }

      const nextIntel = json.intel;
      if (cachedIntel && cachedIntel.companyKey === company.normalizedKey) {
        const priorByName = new Map(
          cachedIntel.decisionMakers.map((d) => [d.fullName.toLowerCase(), d])
        );
        nextIntel.companyOutreachNotes = cachedIntel.companyOutreachNotes || '';
        nextIntel.preferredChannel = cachedIntel.preferredChannel || 'Email';
        nextIntel.companyContactNumber =
          nextIntel.companyContactNumber || cachedIntel.companyContactNumber || null;
        const mergedIncoming = nextIntel.decisionMakers.map((rec) => {
          const match = priorByName.get(rec.fullName.toLowerCase());
          if (!match) return rec;
          return {
            ...rec,
            outreachStatus: match.outreachStatus,
            notes: match.notes,
            isClientDnp: Boolean(match.isClientDnp),
            inferredEmail: match.inferredEmail || rec.inferredEmail,
            contactNumber: match.contactNumber || rec.contactNumber || '',
            targetRoles: rec.targetRoles || match.targetRoles,
            sourceUrl: rec.sourceUrl || match.sourceUrl,
          };
        });
        const incomingNames = new Set(
          mergedIncoming.map((d) => d.fullName.toLowerCase().trim())
        );
        const preservedExtras = cachedIntel.decisionMakers.filter(
          (d) =>
            !/^(target|hiring team|unidentified|unknown)\b/i.test(d.fullName.trim()) &&
            !incomingNames.has(d.fullName.toLowerCase().trim())
        );
        nextIntel.decisionMakers = [...mergedIncoming, ...preservedExtras];
      }

      const parentId = company.normalizedKey || company.id;
      const parentName = company.companyName.trim();
      nextIntel.companyKey = parentId;
      nextIntel.companyName = parentName;
      nextIntel.decisionMakers = (nextIntel.decisionMakers || []).map((rec) => ({
        ...rec,
        companyId: parentId,
        companyName: parentName,
      }));
      if (nextIntel.liveJobListings) {
        nextIntel.liveJobListings = nextIntel.liveJobListings.map((jb) => ({
          ...jb,
          companyId: parentId,
          companyName: parentName,
        }));
      }

      onSaveIntel(company.normalizedKey, nextIntel);
      setSelectedLeaderId(nextIntel.decisionMakers[0]?.id || null);

      if (nextIntel.registrySummary) {
        setChLookup({
          companyNumber: nextIntel.registrySummary.companyNumber,
          companyName: nextIntel.registrySummary.companyName,
          companyStatus: nextIntel.registrySummary.companyStatus,
          dateOfCreation: nextIntel.registrySummary.dateOfCreation,
          sicCodes: nextIntel.registrySummary.sicCodes,
          locality: company.region,
          officers: nextIntel.registrySummary.officers,
        });
      }

      const activeCount = (nextIntel.channelStatuses || []).filter(
        (c) => c.status === 'live' || c.status === 'fallback_grounding'
      ).length;
      toast.success(`Enriched ${company.companyName} (${activeCount}/4 live channels)`, {
        description: `${nextIntel.decisionMakers.length} decision-makers & company overview updated in localStorage.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Live enrichment failed.';
      setEnrichError(msg);
      toast.error('Live Enrichment Error', { description: msg });
    } finally {
      setEnrichingLive(false);
    }
  }, [
    company,
    enrichingLive,
    country,
    expandedTitles,
    searchParams.primaryTitles,
    searchParams.skills,
    searchParams.roleSkillMatrix,
    cachedIntel,
    onUpdateCompany,
    onSaveIntel,
  ]);

  // Trigger automated X-Ray extraction + UK Companies House lookup when company drawer opens
  useEffect(() => {
    if (!company) return;
    setDrawerTab('intel');
    setOutreach(cachedOutreach || null);
    setOutreachError(null);
    setChLookup(null);
    setXrayError(null);
    setEnrichError(null);
    setShowAllLeaders(false);
    setShowSerperSettings(false);

    if (cachedIntel) {
      setSelectedLeaderId(cachedIntel.decisionMakers[0]?.id || null);
    } else {
      setSelectedLeaderId(null);
      void runXRayExtraction(company, false);
    }

    if (country === 'ZA') {
      setLoadingCh(false);
      return;
    }

    let cancelled = false;
    setLoadingCh(true);
    const qs = new URLSearchParams({
      country,
      companyName: company.companyName,
      ...(company.companyNumber ? { companyNumber: company.companyNumber } : {}),
    });

    fetch(`/api/market-map/companies-house-lookup?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CompaniesHouseLookupResult | null) => {
        if (!cancelled && data) setChLookup(data);
      })
      .catch(() => {
        // Non-blocking Companies House enrichment
      })
      .finally(() => {
        if (!cancelled) setLoadingCh(false);
      });

    return () => {
      cancelled = true;
    };
  }, [company?.normalizedKey, country]);

  if (!company) return null;

  const activeIntel = cachedIntel || buildBaselineIntel(company, country, mappedRolesLabel);
  const companyMainPhone = activeIntel.companyContactNumber || company.companyPhone || '';
  const leaders = activeIntel.decisionMakers;
  const effectiveSelectedId =
    selectedLeaderId && leaders.some((l) => l.id === selectedLeaderId)
      ? selectedLeaderId
      : leaders[0]?.id || null;
  const visibleLeaders = showAllLeaders
    ? leaders
    : leaders.filter((l) => l.id === effectiveSelectedId);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore
    }
  };

  const handleGenerateOutreach = async () => {
    setGeneratingOutreach(true);
    setOutreachError(null);
    try {
      const res = await fetch('/api/market-map/outreach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country,
          company,
          targetTitles:
            expandedTitles.length > 0 ? expandedTitles : searchParams.primaryTitles,
          skills: searchParams.skills,
          roleSkillMatrix: searchParams.roleSkillMatrix,
          seniority: searchParams.seniority,
        }),
      });
      const json = (await res.json()) as OutreachPack & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Failed to generate 360 outreach.');
      }
      setOutreach(json);
      onSaveOutreach?.(company.normalizedKey, json);
    } catch (err) {
      setOutreachError(err instanceof Error ? err.message : 'Outreach generation failed.');
    } finally {
      setGeneratingOutreach(false);
    }
  };

  const handleAddBlankLeader = () => {
    const newId = `dm-custom-${company.normalizedKey}-${Date.now()}`;
    const parentId = company.normalizedKey || company.id;
    const parentName = company.companyName.trim();
    const xrayQuery = `site:linkedin.com/in "${parentName.replace(/"/g, '')}" "Engineering"`;
    const newRecord: ExtractedDecisionMakerRecord = {
      id: newId,
      companyId: parentId,
      companyName: parentName,
      fullName: '',
      currentTitle: '',
      roleType: 'Hiring Manager',
      department: 'Engineering',
      targetRoles: mappedRolesLabel,
      location: company.region,
      tenureAndBackgroundSignals: '',
      inferredEmail: '',
      contactNumber: companyMainPhone,
      contactAngle: company.headhuntingAngle,
      outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
      notes: '',
      confidenceScore: 100,
      sourceUrl: null,
      sourceTitle: null,
      rawSnippet: null,
      xrayQueryUsed: xrayQuery,
      xraySearchUrl: buildGoogleSearchUrl(xrayQuery),
      isClientDnp: false,
      provenance: {
        fullNameAndTitle: 'inferred',
        locationAndSignals: 'inferred',
        inferredEmail: 'inferred',
        contactNumber: companyMainPhone ? 'snippet' : 'inferred',
        contactAngle: 'inferred',
      },
    };
    onAddDecisionMaker(company.normalizedKey, newRecord);
    setSelectedLeaderId(newId);
    setShowAllLeaders(false);
  };

  const handleAddStatutoryOfficerToForm = (officer: {
    name: string;
    role: string;
    appointedOn: string | null;
  }) => {
    const existing = leaders.find(
      (l) => l.fullName.toLowerCase() === officer.name.toLowerCase()
    );
    if (existing) {
      setSelectedLeaderId(existing.id);
      setShowAllLeaders(false);
      return;
    }
    const newId = `dm-ch-${company.normalizedKey}-${Date.now()}`;
    const parentId = company.normalizedKey || company.id;
    const parentName = company.companyName.trim();
    const cleanName = officer.name.trim();
    const xrayQuery = `site:linkedin.com/in "${parentName.replace(/"/g, '')}" "${cleanName.replace(/"/g, '')}"`;
    const chUrl = buildCompaniesHouseUrl(
      parentName,
      chLookup?.companyNumber || company.companyNumber,
      country
    );

    onAddDecisionMaker(company.normalizedKey, {
      id: newId,
      companyId: parentId,
      companyName: parentName,
      fullName: cleanName,
      currentTitle: `Statutory ${officer.role}`,
      roleType: 'Economic Buyer',
      department: 'Executive Board',
      targetRoles: mappedRolesLabel,
      location: chLookup?.locality || company.region,
      tenureAndBackgroundSignals: officer.appointedOn
        ? `UK Companies House statutory officer appointed ${officer.appointedOn}.`
        : 'Listed as active UK Companies House statutory officer.',
      inferredEmail: inferEmailFromPattern(cleanName, company.emailPattern, company.domain),
      contactNumber: companyMainPhone,
      contactAngle: `Executive-level 360 BD approach leveraging ${parentName}'s active ${company.coreTechStack
        .slice(0, 3)
        .join(', ')} hiring footprint.`,
      outreachStatus: company.isClientDnp ? 'Do Not Contact' : 'Not Contacted',
      notes: '',
      confidenceScore: 95,
      sourceUrl: sanitizeExternalUrl(chUrl),
      sourceTitle: 'UK Companies House Officers Register',
      rawSnippet: `${cleanName} — ${officer.role}${
        officer.appointedOn ? ` (Appointed ${officer.appointedOn})` : ''
      }`,
      xrayQueryUsed: xrayQuery,
      xraySearchUrl: buildGoogleSearchUrl(xrayQuery),
      isClientDnp: false,
      provenance: {
        fullNameAndTitle: 'snippet',
        locationAndSignals: 'snippet',
        inferredEmail: 'inferred',
        contactNumber: companyMainPhone ? 'snippet' : 'inferred',
        contactAngle: 'inferred',
      },
    });
    setSelectedLeaderId(newId);
    setShowAllLeaders(false);
  };

  const resolvedCompanyNumber =
    activeIntel.registrySummary?.companyNumber ||
    chLookup?.companyNumber ||
    company.companyNumber;
  const resolvedCompanyStatus =
    activeIntel.registrySummary?.companyStatus ||
    chLookup?.companyStatus ||
    company.companyStatus;
  const resolvedDateOfCreation =
    activeIntel.registrySummary?.dateOfCreation ||
    chLookup?.dateOfCreation ||
    company.dateOfCreation;
  const resolvedSicCodes =
    activeIntel.registrySummary?.sicCodes && activeIntel.registrySummary.sicCodes.length > 0
      ? activeIntel.registrySummary.sicCodes
      : chLookup?.sicCodes && chLookup.sicCodes.length > 0
      ? chLookup.sicCodes
      : company.sicCodes || [];
  const resolvedOfficeAddress =
    activeIntel.registrySummary?.registeredOfficeAddress ||
    company.registeredOfficeAddress ||
    chLookup?.locality ||
    company.region;
  const resolvedLiveJobs =
    activeIntel.liveJobListings && activeIntel.liveJobListings.length > 0
      ? activeIntel.liveJobListings
      : company.liveJobListings || [];
  const resolvedNews = activeIntel.recentHiringNews || company.recentHiringNews || null;
  const lastEnrichedAt = activeIntel.lastEnrichedAtUtc || company.lastEnrichedAtUtc || null;

  const chRegisterUrl = sanitizeExternalUrl(
    activeIntel.registrySummary?.registryUrl ||
      company.registryUrl ||
      buildCompaniesHouseUrl(company.companyName, resolvedCompanyNumber, country)
  );
  const safePrimaryXrayUrl = sanitizeExternalUrl(activeIntel.primaryXrayUrl);
  const safeSecondaryXrayUrl = sanitizeExternalUrl(activeIntel.secondaryXrayUrl);

  const displayChannelStatuses: EnrichmentChannelStatus[] =
    activeIntel.channelStatuses && activeIntel.channelStatuses.length > 0
      ? activeIntel.channelStatuses
      : [
          {
            channel: 'gemini_grounding',
            label: 'Gemini Search Grounding',
            status:
              activeIntel.provider === 'gemini_search_grounding'
                ? 'live'
                : 'fallback_grounding',
            detail:
              activeIntel.groundingSources && activeIntel.groundingSources.length > 0
                ? `${activeIntel.groundingSources.length} web sources`
                : 'Ready',
          },
          {
            channel: 'serper_xray',
            label: 'Serper X-Ray',
            status: 'unconfigured',
            detail: 'Click Enrich Live',
          },
          {
            channel: 'company_registry',
            label: 'Companies House / Registry',
            status: resolvedCompanyNumber ? 'live' : 'unconfigured',
            detail: resolvedCompanyNumber ? `#${resolvedCompanyNumber}` : 'Ready',
          },
          {
            channel: 'adzuna_jobs',
            label: 'Adzuna Jobs',
            status: resolvedLiveJobs.length > 0 ? 'live' : 'unconfigured',
            detail:
              resolvedLiveJobs.length > 0
                ? `${resolvedLiveJobs.length} live roles`
                : 'Ready',
          },
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        aria-label={`${company.companyName} Drill-Down`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 space-y-3 shrink-0 bg-white">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-slate-900 truncate">
                {company.companyName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {company.companyTier} · {company.region} ·{' '}
                {company.hiringStatus === 'ACTIVE'
                  ? `Actively Hiring (${company.openRoleCount} open roles)`
                  : 'Established Talent Footprint'}
                {resolvedCompanyNumber ? ` · #${resolvedCompanyNumber}` : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Primary Multi-Channel Live Enrichment Action Bar */}
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleEnrichLiveIntel()}
                  disabled={enrichingLive}
                  className="h-9 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/70 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {enrichingLive ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {enrichingLive
                      ? 'Enriching 4 Live Channels...'
                      : 'Enrich Live Company & Decision-Maker Intel'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSerperSettings((prev) => !prev)}
                  className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    hasCustomSerperKey
                      ? 'border-teal-300 bg-teal-50/70 text-teal-800'
                      : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                  title="Optional Serper Google X-Ray API Key (stored locally)"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{hasCustomSerperKey ? 'Serper Key Saved' : 'Serper Key'}</span>
                </button>

                <button
                  type="button"
                  disabled={isSendingToCrm}
                  onClick={async () => {
                    if (!isCrmConfigured) {
                      onOpenApiSettings();
                      return;
                    }
                    setCrmSendError(null);
                    const res = await onSendToCrm(company);
                    if (!res.ok && res.error) {
                      setCrmSendError(res.error);
                    }
                  }}
                  title={
                    isCrmConfigured
                      ? `Send ${company.companyName} & decision-makers to Zoho CRM (${crmTargetModule})`
                      : 'Configure Zoho CRM Webhook URL in API Settings'
                  }
                  className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60 ${
                    crmSentRecord
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-900 text-white'
                  }`}
                >
                  {isSendingToCrm ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : crmSentRecord ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Sent ✓</span>
                      <span className="font-mono text-[10px] opacity-80 tabular-nums">
                        {new Date(crmSentRecord.sentAtUtc).toLocaleTimeString('en-GB', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send to CRM</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isExportingToAts}
                  onClick={() => onExportCompanyToAts(company)}
                  title={
                    isAtsConfigured
                      ? `Export ${company.companyName}, contacts, and job leads to Expertism_ATS`
                      : 'Configure Expertism_ATS URL and export this company lead'
                  }
                  className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60 ${
                    atsSentRecord
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                      : 'bg-white border-teal-700 text-teal-900 hover:bg-teal-50'
                  }`}
                >
                  {isExportingToAts ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                      <span>Exporting...</span>
                    </>
                  ) : atsSentRecord ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>ATS ✓</span>
                      <span className="font-mono text-[10px] opacity-80 tabular-nums">
                        {new Date(atsSentRecord.exportedAtUtc).toLocaleTimeString('en-GB', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-3.5 h-3.5 text-teal-700" />
                      <span>Export to ATS</span>
                    </>
                  )}
                </button>
              </div>

              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                {lastEnrichedAt
                  ? `Last Enriched: ${new Date(lastEnrichedAt).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'Not live-enriched yet'}
              </div>
            </div>

            {showSerperSettings && (
              <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={serperKeyInput}
                  onChange={(e) => setSerperKeyInput(e.target.value)}
                  placeholder="Optional SERPER_API_KEY (google.serper.dev) saved to localStorage"
                  className="flex-1 min-w-[220px] h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={handleSaveSerperKey}
                  className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Save Key
                </button>
                <button
                  type="button"
                  onClick={() => setShowSerperSettings(false)}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Live Channel Attribution Status Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {displayChannelStatuses.map((ch) => {
                const isLive = ch.status === 'live' || ch.status === 'fallback_grounding';
                return (
                  <span
                    key={ch.channel}
                    title={ch.detail}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                      enrichingLive
                        ? 'border-slate-300 bg-white text-slate-700'
                        : isLive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    {enrichingLive ? (
                      <Loader2 className="w-3 h-3 animate-spin text-teal-700 shrink-0" />
                    ) : isLive ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                    ) : (
                      <span className="text-slate-400 font-mono" aria-hidden="true">
                        —
                      </span>
                    )}
                    <span>
                      {isLive ? `✓ ${ch.label}` : ch.label}
                    </span>
                    {!enrichingLive && ch.itemCount !== undefined && ch.itemCount > 0 && (
                      <span className="font-mono tabular-nums text-[10px] opacity-80">
                        ({ch.itemCount})
                      </span>
                    )}
                  </span>
                );
              })}
            </div>

            {enrichError && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                {enrichError}
              </div>
            )}

            {crmSendError && (
              <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                <span>Zoho CRM Export Error: {crmSendError}</span>
                <button
                  type="button"
                  onClick={onOpenApiSettings}
                  className="font-semibold underline underline-offset-2 shrink-0 cursor-pointer"
                >
                  Check Settings
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Sub-Tabs */}
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setDrawerTab('intel')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drawerTab === 'intel'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Decision-Maker Intelligence Form
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab('outreach');
                  if (!outreach && !generatingOutreach) {
                    void handleGenerateOutreach();
                  }
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drawerTab === 'outreach'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                360 Outreach Generator
              </button>
            </div>

            {/* Prominent Mark as Client (Do Not Poach) Toggle */}
            <button
              type="button"
              onClick={() => onToggleClientDnp(company)}
              className={`px-3.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                company.isClientDnp
                  ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                {company.isClientDnp
                  ? 'Client (Do Not Poach) — Active'
                  : 'Mark as Client (Do Not Poach)'}
              </span>
            </button>
          </div>

          {company.isClientDnp && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-3">
              <span className="font-medium">
                Client Do-Not-Poach protection is active for {company.companyName}. All extracted decision-maker records are flagged against poaching outreach.
              </span>
            </div>
          )}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50/40">
          {drawerTab === 'intel' ? (
            <>
              {/* Decision-Makers & Hiring Managers Contacts Directory (Immediately Visible on Click) */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <UserCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span>
                        Decision-Makers &amp; Hiring Managers Contacts ({leaders.length})
                      </span>
                      {(loadingXray || enrichingLive) && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Extracting contacts...</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      Mapped Positions: <span className="font-medium text-slate-700">{mappedRolesLabel}</span>
                    </p>
                  </div>

                  {/* Company Switchboard / Main Phone Quick Control */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                      Switchboard:
                    </span>
                    <div className="flex items-center gap-1">
                      <input
                        type="tel"
                        aria-label="Company switchboard phone number"
                        value={companyMainPhone}
                        onChange={(e) => {
                          const nextPhone = e.target.value;
                          onUpdateCompany(company.normalizedKey, { companyPhone: nextPhone });
                          onUpdateIntelMeta(company.normalizedKey, {
                            companyContactNumber: nextPhone,
                          });
                        }}
                        placeholder="Add switchboard tel..."
                        className="w-36 h-7 px-2 rounded-md border border-slate-300 bg-white font-mono text-[11px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                      />
                      {companyMainPhone && (
                        <button
                          type="button"
                          onClick={() => copyText('company-phone', companyMainPhone)}
                          title="Copy switchboard number"
                          className="h-7 px-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          {copiedField === 'company-phone' ? (
                            <Check className="w-3 h-3 text-teal-700" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {loadingXray && !cachedIntel ? (
                  <div className="p-4 space-y-2">
                    <div className="h-8 rounded bg-slate-100 animate-pulse" />
                    <div className="h-8 rounded bg-slate-100 animate-pulse" />
                    <div className="h-8 rounded bg-slate-100 animate-pulse" />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/40 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="py-2 pl-4 pr-2">Contact Name</th>
                          <th className="py-2 px-2">Title &amp; Map Position</th>
                          <th className="py-2 px-2">Email Address</th>
                          <th className="py-2 px-2">Contact Number</th>
                          <th className="py-2 pl-2 pr-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {leaders.map((dm) => {
                          const isSelected = dm.id === effectiveSelectedId;
                          const isSnippet = dm.provenance.fullNameAndTitle === 'snippet';
                          const effectivePhone = dm.contactNumber || companyMainPhone || '';
                          const safeSrc = sanitizeExternalUrl(dm.sourceUrl);
                          return (
                            <tr
                              key={`dir-${dm.id}`}
                              onClick={() => setSelectedLeaderId(dm.id)}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/80'
                              }`}
                            >
                              <td className="py-2.5 pl-4 pr-2 align-top">
                                <div className="font-semibold text-slate-900">
                                  {dm.fullName || 'Unnamed Contact'}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 text-[10px]">
                                  <span
                                    className={
                                      isSnippet
                                        ? 'font-semibold text-teal-700'
                                        : 'text-slate-400'
                                    }
                                  >
                                    {isSnippet ? 'Verified Profile' : 'Target Seat'}
                                  </span>
                                  <span className="text-slate-300">·</span>
                                  <span className="text-slate-500">{dm.roleType}</span>
                                </div>
                              </td>

                              <td className="py-2.5 px-2 align-top">
                                <div className="font-medium text-slate-800">{dm.currentTitle}</div>
                                <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">
                                  {dm.targetRoles || mappedRolesLabel}
                                </div>
                              </td>

                              <td
                                className="py-2.5 px-2 align-top"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {dm.inferredEmail ? (
                                  <div className="flex items-center gap-1">
                                    <a
                                      href={`mailto:${dm.inferredEmail}`}
                                      className="font-mono text-[11px] text-teal-800 hover:underline truncate max-w-[175px]"
                                      title={dm.inferredEmail}
                                    >
                                      {dm.inferredEmail}
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => copyText(`dir-email-${dm.id}`, dm.inferredEmail)}
                                      className="p-1 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer shrink-0"
                                      title="Copy email"
                                    >
                                      {copiedField === `dir-email-${dm.id}` ? (
                                        <Check className="w-3 h-3 text-teal-700" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400 italic">
                                    Needs name ({company.emailPattern})
                                  </span>
                                )}
                              </td>

                              <td
                                className="py-2.5 px-2 align-top"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-center gap-1">
                                  <input
                                    type="tel"
                                    aria-label={`Contact number for ${dm.fullName || dm.currentTitle}`}
                                    value={effectivePhone}
                                    onChange={(e) =>
                                      onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                        contactNumber: e.target.value,
                                      })
                                    }
                                    placeholder="Add tel..."
                                    className="w-28 h-7 px-2 rounded border border-slate-200 bg-white font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 tabular-nums"
                                  />
                                  {effectivePhone && (
                                    <>
                                      <a
                                        href={`tel:${effectivePhone.replace(/\s+/g, '')}`}
                                        title={`Call ${effectivePhone}`}
                                        className="p-1 rounded text-teal-700 hover:bg-teal-50 shrink-0"
                                      >
                                        <Phone className="w-3 h-3" />
                                      </a>
                                      <button
                                        type="button"
                                        onClick={() => copyText(`dir-tel-${dm.id}`, effectivePhone)}
                                        title="Copy contact number"
                                        className="p-1 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer shrink-0"
                                      >
                                        {copiedField === `dir-tel-${dm.id}` ? (
                                          <Check className="w-3 h-3 text-teal-700" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>

                              <td
                                className="py-2.5 pl-2 pr-4 align-top text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  {safeSrc && (
                                    <a
                                      href={safeSrc}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open verified public profile source"
                                      className="p-1 rounded text-teal-700 hover:bg-teal-50"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedLeaderId(dm.id);
                                      setShowAllLeaders(false);
                                      profileFormSectionRef.current?.scrollIntoView({
                                        behavior: 'smooth',
                                        block: 'start',
                                      });
                                    }}
                                    className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                                  >
                                    Edit
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Company Overview & Registry Intel Form */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Building2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>Company Overview &amp; Live Market Signals</span>
                  </div>
                  {chRegisterUrl && (
                    <a
                      href={chRegisterUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-900 underline underline-offset-2 whitespace-nowrap shrink-0"
                    >
                      <span>
                        {isZa
                          ? 'Open SA CIPC / BizPortal Record'
                          : resolvedCompanyNumber
                          ? `Companies House #${resolvedCompanyNumber}`
                          : 'Lookup on UK Companies House'}
                      </span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                <div className="p-4 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500">Registered Number &amp; Status</div>
                      <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {resolvedCompanyNumber || 'Pending Registry Lookup'}
                        {resolvedCompanyStatus ? ` · ${resolvedCompanyStatus}` : ''}
                      </div>
                      {(resolvedDateOfCreation || resolvedSicCodes.length > 0) && (
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {resolvedDateOfCreation ? `Inc. ${resolvedDateOfCreation}` : ''}
                          {resolvedDateOfCreation && resolvedSicCodes.length > 0 ? ' · ' : ''}
                          {resolvedSicCodes.length > 0
                            ? `SIC ${resolvedSicCodes.slice(0, 3).join(', ')}`
                            : ''}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">HQ / Registered Office</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {resolvedOfficeAddress}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {company.estimatedEngTeamSize}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">
                        Salary / Day-Rate Signals ({currency})
                      </div>
                      <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {formatSalaryRange(
                          company.salaryMinGbp,
                          company.salaryMaxGbp,
                          company.compType,
                          currency
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {company.openRoleCount} open roles
                        {company.daysOpen ? ` · oldest ~${company.daysOpen}d` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500">Core Tech Stack &amp; Tooling</div>
                      <div className="font-medium text-slate-900 mt-0.5 leading-relaxed">
                        {company.coreTechStack.join(' · ') || 'Modern Cloud / Backend Stack'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Live Open Roles Mapped</div>
                      <div className="font-medium text-slate-900 mt-0.5 leading-relaxed">
                        {company.exactJobTitlesFound.length > 0
                          ? company.exactJobTitlesFound.join(' · ')
                          : 'Established footprint (approach for confidential pipeline)'}
                      </div>
                    </div>
                  </div>

                  {resolvedNews && (
                    <div className="pt-2 border-t border-slate-100 flex items-start gap-2">
                      <Newspaper className="w-3.5 h-3.5 text-teal-700 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-[11px] font-semibold text-slate-700">
                          Recent Hiring News &amp; Market Signal
                        </div>
                        <p className="text-slate-700 mt-0.5 leading-relaxed">{resolvedNews}</p>
                      </div>
                    </div>
                  )}

                  {resolvedLiveJobs.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                        <Briefcase className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span>
                          Live Adzuna Vacancies ({resolvedLiveJobs.length})
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                        {resolvedLiveJobs.slice(0, 6).map((job, jIdx) => {
                          const cleanJobUrl = sanitizeExternalUrl(job.applyUrl || job.url);
                          const isJobExpanded = expandedLiveJobIdx === jIdx;
                          const hasJdDetail = Boolean(
                            job.descriptionSummary ||
                              job.descriptionPlain ||
                              job.sections?.overview ||
                              job.sections?.requirements?.length ||
                              job.sections?.responsibilities?.length
                          );
                          return (
                            <div
                              key={`${job.title}-${jIdx}`}
                              className="px-3 py-2.5 bg-slate-50/40 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-semibold text-slate-900">{job.title}</span>
                                  <span className="text-slate-400 mx-1.5">·</span>
                                  <span className="text-slate-600">{job.location}</span>
                                  {job.salaryLabel && (
                                    <>
                                      <span className="text-slate-400 mx-1.5">·</span>
                                      <span className="font-mono text-slate-700 tabular-nums">
                                        {job.salaryLabel}
                                      </span>
                                    </>
                                  )}
                                  {job.postedAt && (
                                    <>
                                      <span className="text-slate-400 mx-1.5">·</span>
                                      <span className="font-mono text-slate-500 tabular-nums">
                                        {job.postedAt}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  {hasJdDetail && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedLiveJobIdx((prev) => (prev === jIdx ? null : jIdx))
                                      }
                                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                                    >
                                      {isJobExpanded ? 'Hide Spec' : 'View Spec'}
                                    </button>
                                  )}
                                  {cleanJobUrl && (
                                    <a
                                      href={cleanJobUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-teal-800 hover:text-teal-900 font-semibold underline underline-offset-2 whitespace-nowrap shrink-0"
                                    >
                                      <span>View Posting</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              </div>

                              {job.descriptionSummary && (
                                <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">
                                  {job.descriptionSummary}
                                </p>
                              )}

                              {isJobExpanded && (
                                <div className="pt-1.5 border-t border-slate-200/70 space-y-2 text-[11px] text-slate-700">
                                  {job.sections?.overview ? (
                                    <p className="leading-relaxed whitespace-pre-line">
                                      {job.sections.overview}
                                    </p>
                                  ) : job.descriptionPlain ? (
                                    <p className="leading-relaxed whitespace-pre-line">
                                      {job.descriptionPlain}
                                    </p>
                                  ) : null}

                                  {job.sections?.responsibilities &&
                                    job.sections.responsibilities.length > 0 && (
                                      <div>
                                        <div className="font-semibold text-slate-800">
                                          Responsibilities
                                        </div>
                                        <ul className="list-disc pl-4 space-y-0.5 mt-0.5 text-slate-600">
                                          {job.sections.responsibilities.map((item, idx) => (
                                            <li key={idx}>{item}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}

                                  {job.sections?.requirements &&
                                    job.sections.requirements.length > 0 && (
                                      <div>
                                        <div className="font-semibold text-slate-800">
                                          Requirements
                                        </div>
                                        <ul className="list-disc pl-4 space-y-0.5 mt-0.5 text-slate-600">
                                          {job.sections.requirements.map((item, idx) => (
                                            <li key={idx}>{item}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}

                                  {job.sections?.benefits && job.sections.benefits.length > 0 && (
                                    <div>
                                      <div className="font-semibold text-slate-800">Benefits</div>
                                      <ul className="list-disc pl-4 space-y-0.5 mt-0.5 text-slate-600">
                                        {job.sections.benefits.map((item, idx) => (
                                          <li key={idx}>{item}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Automated Multi-Channel Citations & X-Ray Verification Bar */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <Search className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span>Decision-Maker Discovery &amp; X-Ray Verification</span>
                    </div>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {loadingXray || enrichingLive
                        ? `Searching live web sources and X-Ray snippets for ${company.companyName}...`
                        : `${activeIntel.providerLabel} · ${leaders.length} decision-maker profiles structured`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void runXRayExtraction(company, true)}
                    disabled={loadingXray || enrichingLive}
                    className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {loadingXray ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
                    )}
                    <span>{loadingXray ? 'Searching Grounding...' : 'Refresh Search Grounding'}</span>
                  </button>
                </div>

                {/* Executed X-Ray Query Preview */}
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <code className="text-[11px] font-mono text-slate-700 truncate">
                    {activeIntel.primaryXrayQuery}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText('xray-query', activeIntel.primaryXrayQuery)}
                    className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer shrink-0"
                    title="Copy X-Ray query"
                  >
                    {copiedField === 'xray-query' ? (
                      <Check className="w-3.5 h-3.5 text-teal-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* Attributed Live Source Citations across All Channels */}
                {((activeIntel.sourceLinks && activeIntel.sourceLinks.length > 0) ||
                  (activeIntel.groundingSources && activeIntel.groundingSources.length > 0)) && (
                  <div className="pt-1 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-600 tabular-nums">
                      Verified Source Links (
                      {activeIntel.sourceLinks?.length || activeIntel.groundingSources?.length || 0}
                      )
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                      {(activeIntel.sourceLinks && activeIntel.sourceLinks.length > 0
                        ? activeIntel.sourceLinks
                        : (activeIntel.groundingSources || []).map((g) => ({
                            uri: g.uri,
                            title: g.title,
                            channel: 'gemini_grounding' as EnrichmentChannelId,
                          }))
                      ).map((src, sIdx) => {
                        const cleanUri = sanitizeExternalUrl(src.uri);
                        if (!cleanUri) return null;
                        return (
                          <a
                            key={`${cleanUri}-${sIdx}`}
                            href={cleanUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-teal-800 hover:text-teal-900 underline underline-offset-2 max-w-[300px]"
                            title={`${CHANNEL_LABELS[src.channel]} — ${src.title}`}
                          >
                            <span className="text-[10px] font-mono text-slate-500 no-underline shrink-0">
                              [{CHANNEL_LABELS[src.channel].split(' ')[0]}]
                            </span>
                            <span className="truncate">{src.title || cleanUri}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Verification Links Strip */}
                <div className="flex flex-wrap items-center gap-4 text-xs pt-0.5">
                  {safePrimaryXrayUrl && (
                    <a
                      href={safePrimaryXrayUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:text-teal-900 underline underline-offset-2"
                    >
                      <span>Verify Leadership X-Ray on Google</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {safeSecondaryXrayUrl && (
                    <a
                      href={safeSecondaryXrayUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                    >
                      <span>Verify Stack/Tech Leads X-Ray</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {chRegisterUrl && (
                    <a
                      href={chRegisterUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>
                        {isZa
                          ? 'SA CIPC / BizPortal Lookup'
                          : resolvedCompanyNumber
                          ? `UK Companies House #${resolvedCompanyNumber}`
                          : 'UK Companies House Lookup'}
                      </span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {xrayError && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    {xrayError} Showing editable target decision-maker seats and ready-to-run Google X-Ray verification queries below.
                  </div>
                )}
              </div>

              {/* Overall Company Decision-Maker Form Summary */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <h3 className="text-xs font-bold text-slate-900">
                  Company Contact Pattern &amp; Account Strategy
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-slate-500 text-[11px]">Domain</div>
                      <div className="font-mono font-semibold text-slate-900 truncate mt-0.5">
                        {company.domain}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('domain', company.domain)}
                      className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer shrink-0"
                      title="Copy domain"
                    >
                      {copiedField === 'domain' ? (
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-slate-500 text-[11px]">Email Pattern (Inferred)</div>
                      <div className="font-mono font-semibold text-slate-900 truncate mt-0.5 flex items-center gap-1">
                        <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{company.emailPattern}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('pattern', company.emailPattern)}
                      className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer shrink-0"
                      title="Copy email pattern"
                    >
                      {copiedField === 'pattern' ? (
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="company-preferred-channel"
                      className="block text-[11px] text-slate-500 mb-1"
                    >
                      Preferred Outreach Channel
                    </label>
                    <select
                      id="company-preferred-channel"
                      value={activeIntel.preferredChannel}
                      onChange={(e) =>
                        onUpdateIntelMeta(company.normalizedKey, {
                          preferredChannel: e.target.value as CompanyDecisionMakerIntel['preferredChannel'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-teal-700"
                    >
                      <option value="Email">Email</option>
                      <option value="LinkedIn InMail">LinkedIn InMail</option>
                      <option value="Phone + Email">Phone + Email</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="company-bd-notes"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Account Decision-Maker Notes (Saved Locally)
                  </label>
                  <textarea
                    id="company-bd-notes"
                    rows={2}
                    value={activeIntel.companyOutreachNotes}
                    onChange={(e) =>
                      onUpdateIntelMeta(company.normalizedKey, {
                        companyOutreachNotes: e.target.value,
                      })
                    }
                    placeholder={`Log hiring committee structure, PSL/agency terms, or ${company.companyName} org notes...`}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                  />
                </div>
              </div>

              {/* Structured Decision-Maker Intelligence Form */}
              <div ref={profileFormSectionRef} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Extracted Decision-Maker Profiles ({leaders.length})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Inspect snippet-derived intelligence, refine inferred contact emails, and track outreach status inline.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAllLeaders((prev) => !prev)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      {showAllLeaders ? 'Focus Selected Leader' : `Show All (${leaders.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={handleAddBlankLeader}
                      className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Leader</span>
                    </button>
                  </div>
                </div>

                {/* Leader Switcher Tabs when in focus mode */}
                {!showAllLeaders && leaders.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200">
                    {leaders.map((dm, idx) => {
                      const isActive = dm.id === effectiveSelectedId;
                      const isSnippet = dm.provenance.fullNameAndTitle === 'snippet';
                      return (
                        <button
                          key={dm.id}
                          type="button"
                          onClick={() => setSelectedLeaderId(dm.id)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors text-left truncate max-w-[220px] cursor-pointer ${
                            isActive
                              ? 'bg-white text-slate-900 shadow-xs font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span className="font-mono text-[11px] text-slate-400 mr-1">
                            {idx + 1}.
                          </span>
                          <span>{dm.fullName || dm.currentTitle || 'New Leader'}</span>
                          {isSnippet && (
                            <span className="ml-1 text-[10px] text-teal-700">· Verified</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {loadingXray && leaders.length === 0 ? (
                  <div className="space-y-3">
                    <div className="h-56 rounded-xl bg-slate-200/70 animate-pulse" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {visibleLeaders.map((dm) => {
                      const isDnpActive = Boolean(company.isClientDnp || dm.isClientDnp);
                      const safeSourceUrl = sanitizeExternalUrl(dm.sourceUrl);
                      const safeLeaderXrayUrl =
                        sanitizeExternalUrl(dm.xraySearchUrl) ||
                        buildLinkedInXRayUrl(
                          company.companyName,
                          dm.fullName || dm.currentTitle,
                          company.region,
                          country
                        );
                      const isSnippetDerived = dm.provenance.fullNameAndTitle === 'snippet';

                      return (
                        <form
                          key={dm.id}
                          onSubmit={(e) => e.preventDefault()}
                          className={`p-5 rounded-xl border bg-white space-y-4 ${
                            isDnpActive ? 'border-red-300' : 'border-slate-200'
                          }`}
                        >
                          {/* Form Card Header */}
                          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span className="font-semibold text-slate-900 text-sm">
                                  {dm.fullName || 'Unnamed Leader'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-slate-700">
                                  {dm.confidenceScore}% confidence
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    isSnippetDerived
                                      ? 'font-medium text-teal-700'
                                      : 'text-slate-500'
                                  }
                                >
                                  {isSnippetDerived ? 'Public X-Ray Snippet' : 'Role Synthesis'}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500">
                                {dm.currentTitle} · {dm.department}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={Boolean(company.isClientDnp)}
                              onClick={() =>
                                onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                  isClientDnp: !dm.isClientDnp,
                                  outreachStatus: !dm.isClientDnp
                                    ? 'Do Not Contact'
                                    : 'Not Contacted',
                                })
                              }
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed ${
                                isDnpActive
                                  ? 'bg-red-600 border-red-600 text-white'
                                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>
                                {company.isClientDnp
                                  ? 'Client DNP (Company Flag)'
                                  : dm.isClientDnp
                                  ? 'Client / Do Not Poach'
                                  : 'Flag Do Not Poach'}
                              </span>
                            </button>
                          </div>

                          {/* Raw Indexed Public Snippet Quote (if returned by search) */}
                          {dm.rawSnippet && (
                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                              <div className="text-[11px] font-semibold text-slate-600">
                                Indexed Public Search Snippet
                              </div>
                              <p className="text-xs text-slate-700 leading-relaxed">
                                “{dm.rawSnippet}”
                              </p>
                            </div>
                          )}

                          {/* Row 1: Full Name & Current Title */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label
                                  htmlFor={`dm-name-${dm.id}`}
                                  className="text-xs font-medium text-slate-700"
                                >
                                  Full Name
                                </label>
                                <span
                                  className={`text-[11px] ${
                                    isSnippetDerived ? 'text-teal-700 font-medium' : 'text-slate-400'
                                  }`}
                                >
                                  {isSnippetDerived ? 'From Snippet' : 'Inferred Seat'}
                                </span>
                              </div>
                              <input
                                id={`dm-name-${dm.id}`}
                                type="text"
                                value={dm.fullName}
                                onChange={(e) => {
                                  const nextName = e.target.value;
                                  const autoEmail = inferEmailFromPattern(
                                    nextName,
                                    company.emailPattern,
                                    company.domain
                                  );
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    fullName: nextName,
                                    ...(autoEmail ? { inferredEmail: autoEmail } : {}),
                                  });
                                }}
                                placeholder="Enter or confirm full name"
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-700"
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label
                                  htmlFor={`dm-title-${dm.id}`}
                                  className="text-xs font-medium text-slate-700"
                                >
                                  Current Title
                                </label>
                                <span
                                  className={`text-[11px] ${
                                    isSnippetDerived ? 'text-teal-700 font-medium' : 'text-slate-400'
                                  }`}
                                >
                                  {isSnippetDerived ? 'From Snippet' : 'Inferred Role'}
                                </span>
                              </div>
                              <input
                                id={`dm-title-${dm.id}`}
                                type="text"
                                value={dm.currentTitle}
                                onChange={(e) =>
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    currentTitle: e.target.value,
                                  })
                                }
                                placeholder="e.g. VP of Engineering"
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-700"
                              />
                            </div>
                          </div>

                          {/* Row 2: Role Type, Target Position Scope & Location */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label
                                htmlFor={`dm-roletype-${dm.id}`}
                                className="block text-xs font-medium text-slate-700 mb-1"
                              >
                                Decision-Maker Role Type
                              </label>
                              <select
                                id={`dm-roletype-${dm.id}`}
                                value={dm.roleType}
                                onChange={(e) =>
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    roleType: e.target.value as DecisionMakerFormRoleType,
                                  })
                                }
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-700"
                              >
                                {ROLE_TYPES.map((rt) => (
                                  <option key={rt} value={rt}>
                                    {rt}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label
                                htmlFor={`dm-target-roles-${dm.id}`}
                                className="block text-xs font-medium text-slate-700 mb-1"
                              >
                                Mapped Position(s) Owned
                              </label>
                              <input
                                id={`dm-target-roles-${dm.id}`}
                                type="text"
                                value={dm.targetRoles || mappedRolesLabel}
                                onChange={(e) =>
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    targetRoles: e.target.value,
                                  })
                                }
                                placeholder="Positions hired from Market Map"
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-teal-700"
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label
                                  htmlFor={`dm-loc-${dm.id}`}
                                  className="text-xs font-medium text-slate-700"
                                >
                                  Location
                                </label>
                                <span className="text-[11px] text-slate-400">
                                  {dm.provenance.locationAndSignals === 'snippet'
                                    ? 'From Snippet'
                                    : 'Company Hub'}
                                </span>
                              </div>
                              <input
                                id={`dm-loc-${dm.id}`}
                                type="text"
                                value={dm.location}
                                onChange={(e) =>
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    location: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-teal-700"
                              />
                            </div>
                          </div>

                          {/* Row 3: Tenure / Background Signals */}
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <label
                                htmlFor={`dm-signals-${dm.id}`}
                                className="text-xs font-medium text-slate-700"
                              >
                                Tenure & Background Signals
                              </label>
                              <span
                                className={`text-[11px] ${
                                  dm.provenance.locationAndSignals === 'snippet'
                                    ? 'text-teal-700 font-medium'
                                    : 'text-slate-400'
                                }`}
                              >
                                {dm.provenance.locationAndSignals === 'snippet'
                                  ? 'Snippet-Derived Signals'
                                  : 'Synthesized Context'}
                              </span>
                            </div>
                            <textarea
                              id={`dm-signals-${dm.id}`}
                              rows={2}
                              value={dm.tenureAndBackgroundSignals}
                              onChange={(e) =>
                                onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                  tenureAndBackgroundSignals: e.target.value,
                                })
                              }
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 leading-relaxed focus:outline-none focus:border-teal-700"
                            />
                          </div>

                          {/* Row 4: Email Address, Contact Number & Outreach Status */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label
                                  htmlFor={`dm-email-${dm.id}`}
                                  className="text-xs font-medium text-slate-700"
                                >
                                  Corporate Email
                                </label>
                                <span
                                  className={`text-[11px] font-medium ${
                                    dm.provenance.inferredEmail === 'snippet'
                                      ? 'text-teal-700'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {dm.provenance.inferredEmail === 'snippet'
                                    ? 'Public Snippet'
                                    : `Pattern (${company.emailPattern})`}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  id={`dm-email-${dm.id}`}
                                  type="email"
                                  value={dm.inferredEmail}
                                  onChange={(e) =>
                                    onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                      inferredEmail: e.target.value,
                                    })
                                  }
                                  placeholder={`name@${company.domain}`}
                                  className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:border-teal-700"
                                />
                                <button
                                  type="button"
                                  disabled={!dm.inferredEmail}
                                  onClick={() =>
                                    copyText(`email-${dm.id}`, dm.inferredEmail)
                                  }
                                  className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 cursor-pointer shrink-0"
                                  title="Copy email"
                                >
                                  {copiedField === `email-${dm.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-teal-700" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label
                                  htmlFor={`dm-phone-${dm.id}`}
                                  className="text-xs font-medium text-slate-700"
                                >
                                  Contact Number
                                </label>
                                <span
                                  className={`text-[11px] font-medium ${
                                    dm.provenance.contactNumber === 'snippet' &&
                                    (dm.contactNumber || companyMainPhone)
                                      ? 'text-teal-700'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {dm.contactNumber
                                    ? dm.provenance.contactNumber === 'snippet'
                                      ? 'Verified / Switchboard'
                                      : 'Saved'
                                    : companyMainPhone
                                    ? 'Switchboard'
                                    : 'Add Direct / DDI'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  id={`dm-phone-${dm.id}`}
                                  type="tel"
                                  value={dm.contactNumber ?? companyMainPhone}
                                  onChange={(e) =>
                                    onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                      contactNumber: e.target.value,
                                    })
                                  }
                                  placeholder={isZa ? '+27 11 ...' : '+44 20 ...'}
                                  className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:border-teal-700 tabular-nums"
                                />
                                <button
                                  type="button"
                                  disabled={!(dm.contactNumber || companyMainPhone)}
                                  onClick={() =>
                                    copyText(
                                      `phone-${dm.id}`,
                                      dm.contactNumber || companyMainPhone
                                    )
                                  }
                                  className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 cursor-pointer shrink-0"
                                  title="Copy contact number"
                                >
                                  {copiedField === `phone-${dm.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-teal-700" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor={`dm-status-${dm.id}`}
                                className="block text-xs font-medium text-slate-700 mb-1"
                              >
                                Outreach Status
                              </label>
                              <select
                                id={`dm-status-${dm.id}`}
                                value={isDnpActive ? 'Do Not Contact' : dm.outreachStatus}
                                disabled={Boolean(company.isClientDnp)}
                                onChange={(e) =>
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    outreachStatus: e.target.value as OutreachStatus,
                                  })
                                }
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 disabled:bg-red-50 disabled:text-red-700 focus:outline-none focus:border-teal-700"
                              >
                                {OUTREACH_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {/* Row 5: Contact Angle + Recruiter Notes */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label
                                  htmlFor={`dm-angle-${dm.id}`}
                                  className="text-xs font-medium text-slate-700"
                                >
                                  Contact Angle (360 BD / MPC Hook)
                                </label>
                                <span className="text-[11px] text-amber-700 font-medium">
                                  Inferred Hook
                                </span>
                              </div>
                              <textarea
                                id={`dm-angle-${dm.id}`}
                                rows={2}
                                value={dm.contactAngle}
                                onChange={(e) =>
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    contactAngle: e.target.value,
                                  })
                                }
                                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 leading-relaxed focus:outline-none focus:border-teal-700"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor={`dm-notes-${dm.id}`}
                                className="block text-xs font-medium text-slate-700 mb-1"
                              >
                                Recruiter Notes (Saved Locally)
                              </label>
                              <textarea
                                id={`dm-notes-${dm.id}`}
                                rows={2}
                                value={dm.notes}
                                onChange={(e) =>
                                  onUpdateDecisionMaker(company.normalizedKey, dm.id, {
                                    notes: e.target.value,
                                  })
                                }
                                placeholder="Call notes, warm intros, hiring timeline..."
                                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                              />
                            </div>
                          </div>

                          {/* Clickable Source Citations & Verification Links */}
                          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div className="flex flex-wrap items-center gap-4">
                              {safeSourceUrl ? (
                                <a
                                  href={safeSourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:text-teal-900 underline underline-offset-2"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>
                                    {dm.sourceChannel ? `[${CHANNEL_LABELS[dm.sourceChannel]}] ` : ''}
                                    {dm.sourceTitle
                                      ? `Source: ${dm.sourceTitle.slice(0, 44)}`
                                      : 'Open Indexed Source URL'}
                                  </span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span className="text-[11px] text-slate-500">
                                  No direct indexed profile URL returned — verify via X-Ray link
                                </span>
                              )}

                              <a
                                href={safeLeaderXrayUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                              >
                                <span>Google X-Ray Verification</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>

                              {chRegisterUrl && (
                                <a
                                  href={chRegisterUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                                >
                                  <span>{isZa ? 'CIPC Registry' : 'Companies House'}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        </form>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Live UK Companies House Statutory Officers (with 1-click import into Form) */}
              {!isZa && (
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-900">
                      UK Companies House Statutory Officers
                    </h3>
                    {loadingCh && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Querying Companies House...</span>
                      </span>
                    )}
                  </div>

                  {!loadingCh && chLookup?.officers && chLookup.officers.length > 0 ? (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                      {chLookup.officers.map((off, idx) => (
                        <div
                          key={`${off.name}-${idx}`}
                          className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50/70"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900">{off.name}</span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="capitalize text-slate-600">{off.role}</span>
                            {off.appointedOn && (
                              <>
                                <span className="text-slate-400 mx-1.5">·</span>
                                <span className="font-mono text-slate-500 tabular-nums">
                                  Appointed {off.appointedOn}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {chRegisterUrl && (
                              <a
                                href={chRegisterUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 underline underline-offset-2"
                              >
                                <span>Registry</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleAddStatutoryOfficerToForm(off)}
                              className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-800 whitespace-nowrap cursor-pointer"
                            >
                              Add to Intelligence Form
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    !loadingCh && (
                      <p className="text-xs text-slate-500">
                        {chLookup?.companyNumber
                          ? `Matched Companies House #${chLookup.companyNumber} (${chLookup.companyStatus || 'active'}). Inspect full statutory filings via the registry link above.`
                          : 'Use the UK Companies House lookup link above to inspect statutory directors and PSC filings.'}
                      </p>
                    )
                  )}
                </div>
              )}

              {/* Engineering Footprint & Compensation Summary */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3 text-xs">
                <h3 className="text-xs font-bold text-slate-900">
                  Role, Stack & Headhunting Intelligence
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-slate-500">Salary / Rate Range ({currency})</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {formatSalaryRange(
                        company.salaryMinGbp,
                        company.salaryMaxGbp,
                        company.compType,
                        currency
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Estimated Eng Team Size</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {company.estimatedEngTeamSize}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-500">Core Tech Stack</div>
                    <div className="text-slate-900 font-medium mt-0.5">
                      {company.coreTechStack.join(' · ') || 'Modern Cloud / Backend Stack'}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-500">Headhunting / MPC Angle</div>
                    <div className="text-slate-800 mt-0.5 leading-relaxed">
                      {company.headhuntingAngle}
                    </div>
                  </div>
                </div>
              </div>

              {/* Non-Negotiable Screening & BD Calibration Criteria */}
              {activeRoleCriteria.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">
                        Non-Negotiable Screening &amp; BD Calibration Criteria (
                        <span className="font-mono tabular-nums">{activeRoleCriteria.length}</span>{' '}
                        {activeRoleCriteria.length === 1 ? 'role' : 'roles'})
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Filtered to active role pills — use these non-negotiables during intake calibration and candidate vetting.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => copyText('screening-brief', screeningBriefText)}
                      className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedField === 'screening-brief' ? (
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>
                        {copiedField === 'screening-brief'
                          ? 'Brief Copied'
                          : 'Copy Screening Brief'}
                      </span>
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {activeRoleCriteria.map((role) => (
                      <div key={role.roleTitle} className="px-4 py-3 space-y-1.5">
                        <div className="text-xs font-semibold text-slate-900">
                          {role.roleTitle}
                        </div>
                        <ul className="space-y-1 text-xs text-slate-700">
                          {role.nonNegotiableSkills.map((skill, idx) => (
                            <li key={`${role.roleTitle}-${idx}`} className="flex items-start gap-2 leading-relaxed">
                              <span className="text-teal-700 font-mono text-[11px] mt-0.5 shrink-0">
                                {idx + 1}.
                              </span>
                              <span>{skill}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* 360 Outreach Generator Tab */
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    360 Outreach Generator
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dual-sided BD client pitch and passive headhunt hook tailored to {company.companyName}
                    {activeRoleCriteria.length > 0
                      ? ` (${activeRoleCriteria.length} calibrated role criteria active)`
                      : ''}
                    .
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {activeRoleCriteria.length > 0 && (
                    <button
                      type="button"
                      onClick={() => copyText('screening-brief-outreach', screeningBriefText)}
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedField === 'screening-brief-outreach' ? (
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>
                        {copiedField === 'screening-brief-outreach'
                          ? 'Brief Copied'
                          : 'Copy Screening Brief'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleGenerateOutreach()}
                    disabled={generatingOutreach}
                    className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {generatingOutreach ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{outreach ? 'Regenerate Outreach' : 'Generate 360 Outreach'}</span>
                  </button>
                </div>
              </div>

              {outreachError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {outreachError}
                </div>
              )}

              {generatingOutreach && !outreach && (
                <div className="space-y-4">
                  <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
                  <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
                </div>
              )}

              {outreach && (
                <div className="space-y-5">
                  {/* BD Pitch */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <Send className="w-3.5 h-3.5 text-teal-700" />
                        <span>Client BD Pitch (Hiring Manager / Head of TA)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'bd',
                            `Subject: ${outreach.bdPitchSubject}\n\n${outreach.bdPitchBody}`
                          )
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'bd' ? (
                          <Check className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'bd' ? 'Copied' : 'Copy Pitch'}</span>
                      </button>
                    </div>
                    <div className="text-xs font-semibold text-slate-800 border-b border-slate-100 pb-2">
                      Subject: {outreach.bdPitchSubject}
                    </div>
                    <div className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {outreach.bdPitchBody}
                    </div>
                  </div>

                  {/* Candidate Headhunt Hook */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <Mail className="w-3.5 h-3.5 text-teal-700" />
                        <span>Candidate Headhunt Hook (Passive Engineer Approach)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'cand',
                            `Subject: ${outreach.candidateHookSubject}\n\n${outreach.candidateHookBody}`
                          )
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === 'cand' ? (
                          <Check className="w-3.5 h-3.5 text-teal-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'cand' ? 'Copied' : 'Copy Hook'}</span>
                      </button>
                    </div>
                    <div className="text-xs font-semibold text-slate-800 border-b border-slate-100 pb-2">
                      Subject: {outreach.candidateHookSubject}
                    </div>
                    <div className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {outreach.candidateHookBody}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
