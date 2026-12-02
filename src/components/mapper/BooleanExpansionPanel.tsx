import React, { useMemo, useState } from 'react';
import { Check, Copy, Loader2, Plus, RefreshCw } from 'lucide-react';
import { MARKET_META, MarketCountry, MarketRegion } from '../../types/marketMap';
import { buildBooleanString } from '../../utils/marketMapUtils';

interface BooleanExpansionPanelProps {
  country: MarketCountry;
  expandedTitles: string[];
  activeExpandedTitles: string[];
  skills: string[];
  skillsBoolean?: string;
  skillsInputMode?: 'tags' | 'boolean';
  regions: MarketRegion[];
  isExpanding: boolean;
  onToggleTitle: (title: string) => void;
  onAddCustomTitle: (title: string) => void;
  onReExpand: () => void;
}

export const BooleanExpansionPanel: React.FC<BooleanExpansionPanelProps> = ({
  country,
  expandedTitles,
  activeExpandedTitles,
  skills,
  skillsBoolean,
  skillsInputMode,
  regions,
  isExpanding,
  onToggleTitle,
  onAddCustomTitle,
  onReExpand,
}) => {
  const [booleanMode, setBooleanMode] = useState<'linkedin' | 'xray'>('linkedin');
  const [customVariant, setCustomVariant] = useState('');
  const [copied, setCopied] = useState(false);

  const meta = MARKET_META[country];

  const booleanString = useMemo(
    () =>
      buildBooleanString({
        country,
        titles: activeExpandedTitles,
        skills,
        skillsBoolean,
        skillsInputMode,
        regions,
        mode: booleanMode,
      }),
    [country, activeExpandedTitles, skills, skillsBoolean, skillsInputMode, regions, booleanMode]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(booleanString);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section
      aria-label="Automatic Job Title and Boolean Expansion"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Expanded {meta.marketNoun} Market Equivalent Titles & Boolean Builder
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {activeExpandedTitles.length} of {expandedTitles.length} role equivalents active · Toggle variants to refine Boolean & market scope
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customVariant.trim()) {
                onAddCustomTitle(customVariant);
                setCustomVariant('');
              }
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={customVariant}
              onChange={(e) => setCustomVariant(e.target.value)}
              placeholder="Add variant..."
              className="h-8 w-36 px-2.5 rounded-md border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
            />
            <button
              type="submit"
              className="h-8 px-2.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>
          </form>

          <button
            type="button"
            onClick={onReExpand}
            disabled={isExpanding}
            className="h-8 px-3 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {isExpanding ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Expand Titles</span>
          </button>
        </div>
      </div>

      {/* Interactive Toggleable Variant Filter Buttons */}
      <div
        className={`flex flex-wrap gap-1.5 ${
          expandedTitles.length > 14 ? 'max-h-36 overflow-y-auto pr-1' : ''
        }`}
      >
        {expandedTitles.map((title) => {
          const active = activeExpandedTitles.includes(title);
          return (
            <button
              key={title}
              type="button"
              onClick={() => onToggleTitle(title)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                active
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              {active && <Check className="w-3 h-3 shrink-0" />}
              <span>{title}</span>
            </button>
          );
        })}
      </div>

      {/* Auto-generated Boolean String */}
      <div className="pt-3 border-t border-slate-100 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setBooleanMode('linkedin')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                booleanMode === 'linkedin'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              LinkedIn Recruiter Boolean
            </button>
            <button
              type="button"
              onClick={() => setBooleanMode('xray')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                booleanMode === 'xray'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Google X-Ray Boolean
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied Boolean' : 'Copy Boolean'}</span>
          </button>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 break-words leading-relaxed select-all">
          {booleanString}
        </div>
      </div>
    </section>
  );
};
