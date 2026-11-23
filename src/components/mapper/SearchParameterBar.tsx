import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Loader2, MapPin, Plus, Search, X, Check } from 'lucide-react';
import {
  MARKET_META,
  MarketCountry,
  MarketMapSearchParams,
  MarketRegion,
  SENIORITY_LEVELS,
  SeniorityLevel,
} from '../../types/marketMap';

interface SearchParameterBarProps {
  params: MarketMapSearchParams;
  setParams: React.Dispatch<React.SetStateAction<MarketMapSearchParams>>;
  onSwitchCountry: (country: MarketCountry) => void;
  isMapping: boolean;
  onMapFullMarket: () => void;
}

const QUICK_PRESETS: Array<{
  label: string;
  primaryTitles: string[];
  skills: string[];
}> = [
  {
    label: 'Java / JVM Backend',
    primaryTitles: ['Java Developer'],
    skills: ['Spring Boot', 'AWS', 'Kafka'],
  },
  {
    label: 'Platform / SRE',
    primaryTitles: ['Platform Engineer'],
    skills: ['Kubernetes', 'Terraform', 'AWS'],
  },
  {
    label: 'Python / AI Systems',
    primaryTitles: ['Python Engineer', 'MLOps Engineer'],
    skills: ['Python', 'FastAPI', 'PyTorch', 'AWS'],
  },
  {
    label: 'TypeScript / Full Stack',
    primaryTitles: ['Senior Full Stack Engineer'],
    skills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL'],
  },
  {
    label: 'Rust / Go Systems',
    primaryTitles: ['Golang Engineer', 'Rust Developer'],
    skills: ['Go', 'Rust', 'gRPC', 'Distributed Systems'],
  },
];

export const SearchParameterBar: React.FC<SearchParameterBarProps> = ({
  params,
  setParams,
  onSwitchCountry,
  isMapping,
  onMapFullMarket,
}) => {
  const [titleInput, setTitleInput] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [regionOpen, setRegionOpen] = useState(false);
  const regionRef = useRef<HTMLDivElement | null>(null);

  const country: MarketCountry = params.country || 'UK';
  const meta = MARKET_META[country];

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (regionRef.current && !regionRef.current.contains(e.target as Node)) {
        setRegionOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const toggleRegion = (region: MarketRegion) => {
    setParams((prev) => {
      const currentMeta = MARKET_META[prev.country || 'UK'];
      if (region === currentMeta.allRegion) {
        return { ...prev, regions: [currentMeta.allRegion] };
      }
      const withoutAll = prev.regions.filter((r) => r !== currentMeta.allRegion);
      const exists = withoutAll.includes(region);
      const next = exists
        ? withoutAll.filter((r) => r !== region)
        : [...withoutAll, region];
      return {
        ...prev,
        regions: next.length > 0 ? next : [currentMeta.allRegion],
      };
    });
  };

  const addTitle = (raw?: string) => {
    const val = (raw ?? titleInput).trim();
    if (!val) return;
    setParams((prev) =>
      prev.primaryTitles.some((t) => t.toLowerCase() === val.toLowerCase())
        ? prev
        : { ...prev, primaryTitles: [...prev.primaryTitles, val] }
    );
    if (!raw) setTitleInput('');
  };

  const removeTitle = (title: string) => {
    setParams((prev) => ({
      ...prev,
      primaryTitles: prev.primaryTitles.filter((t) => t !== title),
    }));
  };

  const addSkill = (raw?: string) => {
    const parts = (raw ?? skillInput)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setParams((prev) => {
      const next = [...prev.skills];
      for (const p of parts) {
        if (!next.some((s) => s.toLowerCase() === p.toLowerCase())) {
          next.push(p);
        }
      }
      return { ...prev, skills: next };
    });
    if (!raw) setSkillInput('');
  };

  const removeSkill = (skill: string) => {
    setParams((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s !== skill),
    }));
  };

  const regionSummary =
    params.regions.length === 1
      ? params.regions[0]
      : `${params.regions[0]} +${params.regions.length - 1} more`;

  return (
    <section
      aria-label="Market Search Parameters"
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              360 Niche Recruitment Market Mapper
            </h1>
            <div
              role="group"
              aria-label="Market Geography Switch"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
            >
              <button
                type="button"
                onClick={() => onSwitchCountry('UK')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  country === 'UK'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                United Kingdom
              </button>
              <button
                type="button"
                onClick={() => onSwitchCountry('ZA')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  country === 'ZA'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                South Africa
              </button>
            </div>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            {country === 'ZA'
              ? 'Exhaustive South African employer sweeps across Adzuna ZA, JSE enterprises, FinTech scale-ups, and specialist SA engineering consultancies.'
              : 'Exhaustive UK employer sweeps across actively hiring advertisers, enterprise engineering hubs, scale-ups, and specialist consultancies.'}
          </p>
        </div>

        {/* Niche Quick Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500 mr-1">Presets:</span>
          {QUICK_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() =>
                setParams((prev) => ({
                  ...prev,
                  primaryTitles: preset.primaryTitles,
                  skills: preset.skills,
                }))
              }
              className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Parameter Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4 items-start">
        {/* Region Multi-Select (3 cols) */}
        <div className="xl:col-span-3 relative" ref={regionRef}>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            {meta.shortLabel} Region / Hub
          </label>
          <button
            type="button"
            onClick={() => setRegionOpen((v) => !v)}
            className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white hover:border-slate-400 text-left text-sm text-slate-900 flex items-center justify-between gap-2 cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate font-medium">{regionSummary}</span>
            </span>
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          </button>

          {regionOpen && (
            <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg p-2 z-30 max-h-72 overflow-y-auto space-y-0.5">
              {meta.regions.map((region) => {
                const selected = params.regions.includes(region);
                return (
                  <button
                    key={region}
                    type="button"
                    onClick={() => toggleRegion(region)}
                    className={`w-full px-2.5 py-2 rounded-md text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                      selected
                        ? 'bg-teal-50 text-teal-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{region}</span>
                    {selected && <Check className="w-3.5 h-3.5 text-teal-700" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Primary Job Titles Tag Input (4 cols) */}
        <div className="xl:col-span-4">
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Primary Job Titles
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTitle();
                }
              }}
              placeholder="e.g. Java Developer (Enter to add)"
              className="flex-1 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
            />
            <button
              type="button"
              onClick={() => addTitle()}
              className="h-10 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
          {params.primaryTitles.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {params.primaryTitles.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => removeTitle(t)}
                  title="Click to remove title"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
                >
                  <span>{t}</span>
                  <X className="w-3 h-3 text-slate-300" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Technical Skills / Stack Tag Input (3 cols) */}
        <div className="xl:col-span-3">
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Technical Skills / Stack (Optional)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addSkill();
                }
              }}
              placeholder="Spring Boot, AWS, Kafka"
              className="flex-1 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
            />
            <button
              type="button"
              onClick={() => addSkill()}
              className="h-10 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
          {params.skills.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {params.skills.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => removeSkill(s)}
                  title="Click to remove skill"
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-800 hover:bg-slate-200 border border-slate-200 cursor-pointer"
                >
                  <span>{s}</span>
                  <X className="w-3 h-3 text-slate-500" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Seniority + Primary CTA (2 cols) */}
        <div className="xl:col-span-2 flex flex-col gap-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Seniority
            </label>
            <select
              value={params.seniority}
              onChange={(e) =>
                setParams((prev) => ({
                  ...prev,
                  seniority: e.target.value as SeniorityLevel,
                }))
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-medium focus:outline-none focus:border-teal-700"
            >
              {SENIORITY_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onMapFullMarket}
            disabled={isMapping || params.primaryTitles.length === 0}
            className="w-full h-10 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed mt-1"
          >
            {isMapping ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>{isMapping ? 'Mapping Market...' : 'Map Full Market'}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
