import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Layers, Loader2, MapPin, Plus, Search, X, Check } from 'lucide-react';
import { toast } from 'sonner';
import {
  MARKET_META,
  MarketCountry,
  MarketMapPreset,
  MarketMapSearchParams,
  MarketRegion,
  PRESET_VERTICALS,
  SENIORITY_LEVELS,
  SeniorityLevel,
} from '../../types/marketMap';
import {
  containsBooleanSyntax,
  parseSkillsBoolean,
  skillsArrayToBoolean,
} from '../../utils/marketMapUtils';

interface SearchParameterBarProps {
  params: MarketMapSearchParams;
  setParams: React.Dispatch<React.SetStateAction<MarketMapSearchParams>>;
  onSwitchCountry: (country: MarketCountry) => void;
  isMapping: boolean;
  onMapFullMarket: () => void;
  presets?: MarketMapPreset[];
  onApplyAllPresets?: (autoRun: boolean) => void;
  onApplyCategoryPreset?: (vertical: string, autoRun: boolean) => void;
}

export const SearchParameterBar: React.FC<SearchParameterBarProps> = ({
  params,
  setParams,
  onSwitchCountry,
  isMapping,
  onMapFullMarket,
  presets = [],
  onApplyAllPresets,
  onApplyCategoryPreset,
}) => {
  const [titleInput, setTitleInput] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [regionOpen, setRegionOpen] = useState(false);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [showAllTitles, setShowAllTitles] = useState(false);
  const [showAllSkills, setShowAllSkills] = useState(false);
  const regionRef = useRef<HTMLDivElement | null>(null);
  const categoryRef = useRef<HTMLDivElement | null>(null);
  const booleanTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const country: MarketCountry = params.country || 'UK';
  const meta = MARKET_META[country];
  const skillsMode: 'tags' | 'boolean' =
    params.skillsInputMode === 'boolean' ||
    (params.skillsInputMode === undefined && Boolean(params.skillsBoolean?.trim()))
      ? 'boolean'
      : 'tags';

  const parsedBoolean = useMemo(
    () => parseSkillsBoolean(params.skillsBoolean || ''),
    [params.skillsBoolean]
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (regionRef.current && !regionRef.current.contains(e.target as Node)) {
        setRegionOpen(false);
      }
      if (categoryRef.current && !categoryRef.current.contains(e.target as Node)) {
        setCategoryMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of presets) {
      const v = p.vertical || 'Custom';
      counts.set(v, (counts.get(v) || 0) + 1);
    }
    const list: Array<{ vertical: string; presetCount: number }> = [];
    for (const v of PRESET_VERTICALS) {
      const c = counts.get(v);
      if (c) list.push({ vertical: v, presetCount: c });
    }
    for (const [v, c] of counts.entries()) {
      if (!PRESET_VERTICALS.includes(v as (typeof PRESET_VERTICALS)[number])) {
        list.push({ vertical: v, presetCount: c });
      }
    }
    return list;
  }, [presets]);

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
    const rawText = (raw ?? skillInput).trim();
    if (!rawText) return;

    if (containsBooleanSyntax(rawText)) {
      const parsed = parseSkillsBoolean(rawText);
      setParams((prev) => ({
        ...prev,
        skillsInputMode: 'boolean',
        skillsBoolean: rawText,
        skills: parsed.positiveSkills,
      }));
      if (!raw) setSkillInput('');
      toast.info('Switched stack filter to Boolean mode');
      return;
    }

    const parts = rawText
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
      return { ...prev, skills: next, skillsInputMode: 'tags' };
    });
    if (!raw) setSkillInput('');
  };

  const removeSkill = (skill: string) => {
    setParams((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s !== skill),
    }));
  };

  const handleBooleanTextChange = (nextBoolean: string) => {
    const parsed = parseSkillsBoolean(nextBoolean);
    setParams((prev) => ({
      ...prev,
      skillsInputMode: 'boolean',
      skillsBoolean: nextBoolean,
      skills: parsed.positiveSkills,
    }));
  };

  const switchSkillsMode = (nextMode: 'tags' | 'boolean') => {
    if (nextMode === skillsMode) return;
    if (nextMode === 'boolean') {
      const seedExpr =
        params.skillsBoolean?.trim() || skillsArrayToBoolean(params.skills);
      const parsed = parseSkillsBoolean(seedExpr);
      setParams((prev) => ({
        ...prev,
        skillsInputMode: 'boolean',
        skillsBoolean: seedExpr,
        skills: parsed.positiveSkills.length > 0 ? parsed.positiveSkills : prev.skills,
      }));
    } else {
      const derived =
        parsedBoolean.positiveSkills.length > 0
          ? parsedBoolean.positiveSkills
          : params.skills;
      setParams((prev) => ({
        ...prev,
        skillsInputMode: 'tags',
        skillsBoolean: undefined,
        skills: derived,
      }));
    }
  };

  const insertBooleanOperator = (snippet: string) => {
    const current = params.skillsBoolean || '';
    const el = booleanTextareaRef.current;
    if (!el) {
      const spacer = current && !/\s$/.test(current) ? ' ' : '';
      handleBooleanTextChange(`${current}${spacer}${snippet} `);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const needLeadSpace = before.length > 0 && !/[\s(]$/.test(before);
    const needTrailSpace = after.length > 0 && !/^[\s)]/.test(after);
    const insertText =
      snippet === '()'
        ? `${needLeadSpace ? ' ' : ''}()${needTrailSpace ? ' ' : ''}`
        : `${needLeadSpace ? ' ' : ''}${snippet}${needTrailSpace ? ' ' : ' '}`;
    const nextValue = `${before}${insertText}${after}`;
    handleBooleanTextChange(nextValue);

    requestAnimationFrame(() => {
      el.focus();
      const cursorPos =
        snippet === '()'
          ? before.length + (needLeadSpace ? 1 : 0) + 1
          : before.length + insertText.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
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
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Primary Job Titles
              {params.primaryTitles.length > 1 && (
                <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500 tabular-nums">
                  ({params.primaryTitles.length})
                </span>
              )}
            </label>

            {presets.length > 0 && (onApplyAllPresets || onApplyCategoryPreset) && (
              <div className="relative" ref={categoryRef}>
                <button
                  type="button"
                  onClick={() => setCategoryMenuOpen((v) => !v)}
                  className="h-6 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-teal-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Layers className="w-3 h-3" />
                  <span>Load Category / All Presets</span>
                  <ChevronDown className="w-3 h-3" />
                </button>

                {categoryMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-80 bg-white border border-slate-200 rounded-lg shadow-lg p-1.5 z-30 max-h-80 overflow-y-auto space-y-0.5">
                    {onApplyAllPresets && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyAllPresets(false);
                          setCategoryMenuOpen(false);
                        }}
                        className="w-full px-2.5 py-2 rounded-md text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span>All Market Map Presets (Master)</span>
                        <span className="text-[11px] font-mono text-teal-700 shrink-0 tabular-nums">
                          {presets.length} presets
                        </span>
                      </button>
                    )}
                    {onApplyCategoryPreset && availableCategories.length > 0 && (
                      <>
                        <div className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Entire Job Title Categories
                        </div>
                        {availableCategories.map((cat) => (
                          <button
                            key={cat.vertical}
                            type="button"
                            onClick={() => {
                              onApplyCategoryPreset(cat.vertical, false);
                              setCategoryMenuOpen(false);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <span className="truncate">{cat.vertical}</span>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                              {cat.presetCount}
                            </span>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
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
              {(showAllTitles
                ? params.primaryTitles
                : params.primaryTitles.slice(0, 6)
              ).map((t) => (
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
              {params.primaryTitles.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllTitles((v) => !v)}
                  className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 cursor-pointer tabular-nums"
                >
                  {showAllTitles
                    ? 'Show fewer'
                    : `+${params.primaryTitles.length - 6} more`}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Technical Skills / Stack Tag or Boolean Input (3 cols) */}
        <div className="xl:col-span-3">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="skills-stack-input"
              className="block text-xs font-semibold text-slate-700 truncate"
            >
              Technical Skills / Stack (Optional)
            </label>
            <div
              role="group"
              aria-label="Technical Skills Input Mode"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200 shrink-0"
            >
              <button
                type="button"
                onClick={() => switchSkillsMode('tags')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  skillsMode === 'tags'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tags
              </button>
              <button
                type="button"
                onClick={() => switchSkillsMode('boolean')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  skillsMode === 'boolean'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Boolean
              </button>
            </div>
          </div>

          {skillsMode === 'boolean' ? (
            <div className="space-y-1.5">
              <textarea
                id="skills-stack-input"
                ref={booleanTextareaRef}
                rows={2}
                value={params.skillsBoolean || ''}
                onChange={(e) => handleBooleanTextChange(e.target.value)}
                placeholder='e.g. ("Spring Boot" OR Quarkus) AND AWS NOT PHP'
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 resize-y leading-relaxed"
              />
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  {['AND', 'OR', 'NOT', '()'].map((op) => (
                    <button
                      key={op}
                      type="button"
                      onClick={() => insertBooleanOperator(op)}
                      className="h-6 px-1.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 font-mono text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      {op}
                    </button>
                  ))}
                  {Boolean(params.skillsBoolean?.trim()) && (
                    <button
                      type="button"
                      onClick={() => handleBooleanTextChange('')}
                      className="h-6 px-1.5 rounded border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-[11px] font-medium text-slate-500 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums truncate">
                  {parsedBoolean.positiveSkills.length} term
                  {parsedBoolean.positiveSkills.length === 1 ? '' : 's'}
                  {parsedBoolean.excludedSkills.length > 0
                    ? ` · Excludes: ${parsedBoolean.excludedSkills.slice(0, 3).join(', ')}${
                        parsedBoolean.excludedSkills.length > 3 ? '…' : ''
                      }`
                    : ''}
                </span>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <input
                  id="skills-stack-input"
                  type="text"
                  value={skillInput}
                  onChange={(e) => setSkillInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSkill();
                    }
                  }}
                  placeholder="Spring Boot, AWS or Boolean..."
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
                  {(showAllSkills
                    ? params.skills
                    : params.skills.slice(0, 10)
                  ).map((s) => (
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
                  {params.skills.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSkills((v) => !v)}
                      className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 cursor-pointer tabular-nums"
                    >
                      {showAllSkills
                        ? 'Show fewer'
                        : `+${params.skills.length - 10} more`}
                    </button>
                  )}
                </div>
              )}
            </>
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
