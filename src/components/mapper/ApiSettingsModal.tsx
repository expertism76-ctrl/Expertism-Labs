import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Send,
  Settings,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { ZohoCrmModule, ZohoCrmSettings } from '../../types/marketMap';
import {
  buildTestZohoPayload,
  DEFAULT_MAKE_CRM_WEBHOOK_URL,
  dispatchZohoWebhook,
  normalizeWebhookUrl,
  STORAGE_SERPER_KEY,
} from '../../utils/crmWebhook';

interface ApiSettingsModalProps {
  isOpen: boolean;
  crmSettings: ZohoCrmSettings;
  onSaveCrmSettings: (next: ZohoCrmSettings) => void;
  onClearCrmSettings: () => void;
  onClose: () => void;
}

const ZOHO_MODULES: ZohoCrmModule[] = ['Leads', 'Accounts', 'Contacts'];

export const ApiSettingsModal: React.FC<ApiSettingsModalProps> = ({
  isOpen,
  crmSettings,
  onSaveCrmSettings,
  onClearCrmSettings,
  onClose,
}) => {
  const [webhookUrl, setWebhookUrl] = useState(crmSettings.webhookUrl);
  const [targetModule, setTargetModule] = useState<ZohoCrmModule>(crmSettings.targetModule);
  const [customHeaderName, setCustomHeaderName] = useState(crmSettings.customHeaderName || '');
  const [customHeaderValue, setCustomHeaderValue] = useState(crmSettings.customHeaderValue || '');
  const [showHeaderValue, setShowHeaderValue] = useState(false);

  const [testingWebhook, setTestingWebhook] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [serperKey, setSerperKey] = useState('');
  const [showSerperKey, setShowSerperKey] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setWebhookUrl(crmSettings.webhookUrl);
    setTargetModule(crmSettings.targetModule);
    setCustomHeaderName(crmSettings.customHeaderName || '');
    setCustomHeaderValue(crmSettings.customHeaderValue || '');
    setTestResult(null);
    try {
      setSerperKey(localStorage.getItem(STORAGE_SERPER_KEY) || '');
    } catch {
      setSerperKey('');
    }
  }, [isOpen, crmSettings]);

  if (!isOpen) return null;

  const isWebhookConfigured = Boolean(crmSettings.webhookUrl.trim());

  const handleSaveZoho = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = normalizeWebhookUrl(webhookUrl);
    if (trimmedUrl) {
      try {
        const parsed = new URL(trimmedUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          toast.error('Webhook URL must start with https:// or http://');
          return;
        }
      } catch {
        toast.error('Enter a valid Zoho CRM / Flow / Make / n8n Webhook URL.');
        return;
      }
    }

    setWebhookUrl(trimmedUrl);
    onSaveCrmSettings({
      webhookUrl: trimmedUrl,
      targetModule,
      customHeaderName: customHeaderName.trim(),
      customHeaderValue: customHeaderValue.trim(),
    });
    setTestResult(null);
    toast.success(
      trimmedUrl
        ? `Saved Zoho CRM Webhook (${targetModule})`
        : 'Cleared Zoho CRM Webhook settings'
    );
  };

  const handleSendTestPayload = async () => {
    const trimmedUrl = normalizeWebhookUrl(webhookUrl);
    if (!trimmedUrl) {
      setTestResult({
        ok: false,
        message: 'Enter a Webhook URL before sending a test payload.',
      });
      return;
    }

    setWebhookUrl(trimmedUrl);
    const candidateSettings: ZohoCrmSettings = {
      webhookUrl: trimmedUrl,
      targetModule,
      customHeaderName: customHeaderName.trim(),
      customHeaderValue: customHeaderValue.trim(),
    };

    setTestingWebhook(true);
    setTestResult(null);
    try {
      const payload = buildTestZohoPayload(candidateSettings);
      const res = await dispatchZohoWebhook({ settings: candidateSettings, payload });
      if (res.ok) {
        onSaveCrmSettings(candidateSettings);
        setTestResult({
          ok: true,
          message: `Test payload delivered cleanly (HTTP ${res.status || 200}) to ${targetModule} webhook and saved settings.`,
        });
        toast.success('Zoho CRM webhook test succeeded');
      } else {
        setTestResult({
          ok: false,
          message: res.error || 'Webhook test failed.',
        });
        toast.error('Webhook test failed', { description: res.error });
      }
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleSaveSerper = () => {
    try {
      const clean = serperKey.trim();
      if (clean) {
        localStorage.setItem(STORAGE_SERPER_KEY, clean);
        toast.success('Saved Serper X-Ray API key locally');
      } else {
        localStorage.removeItem(STORAGE_SERPER_KEY);
        toast.info('Removed local Serper X-Ray API key');
      }
    } catch {
      toast.error('Unable to save Serper key to browser storage.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="API Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-teal-700" />
            <h2 className="text-base font-bold text-slate-900">
              API &amp; CRM Integration Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API Settings"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-6 overflow-y-auto">
          {/* Zoho CRM Webhook Section */}
          <form onSubmit={handleSaveZoho} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Webhook className="w-4 h-4 text-teal-700" />
                <h3 className="text-sm font-bold text-slate-900">Zoho CRM Webhook</h3>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border ${
                  isWebhookConfigured
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {isWebhookConfigured && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>
                  {isWebhookConfigured
                    ? `Configured · ${crmSettings.targetModule}`
                    : 'Not Configured'}
                </span>
              </span>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Connect a Zoho Flow, Make.com, n8n, or Zapier webhook URL to push mapped companies,
              role intelligence, and extracted decision-makers directly into Zoho CRM. Settings are saved in your browser.
            </p>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="zoho-webhook-url"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Webhook URL
                  </label>
                  {webhookUrl.trim() !== DEFAULT_MAKE_CRM_WEBHOOK_URL && (
                    <button
                      type="button"
                      onClick={() => setWebhookUrl(DEFAULT_MAKE_CRM_WEBHOOK_URL)}
                      className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 underline cursor-pointer"
                    >
                      Use default Make.com EU1 hook
                    </button>
                  )}
                </div>
                <input
                  id="zoho-webhook-url"
                  type="text"
                  inputMode="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hook.eu1.make.com/..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="zoho-target-module"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Target Zoho Module
                  </label>
                  <select
                    id="zoho-target-module"
                    value={targetModule}
                    onChange={(e) => setTargetModule(e.target.value as ZohoCrmModule)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-teal-700"
                  >
                    {ZOHO_MODULES.map((mod) => (
                      <option key={mod} value={mod}>
                        {mod}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="zoho-header-name"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Auth Header Name (Optional)
                  </label>
                  <input
                    id="zoho-header-name"
                    type="text"
                    value={customHeaderName}
                    onChange={(e) => setCustomHeaderName(e.target.value)}
                    placeholder="e.g. X-Webhook-Secret"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="zoho-header-value"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Auth Header Value (Optional)
                  </label>
                  <div className="relative">
                    <input
                      id="zoho-header-value"
                      type={showHeaderValue ? 'text' : 'password'}
                      value={customHeaderValue}
                      onChange={(e) => setCustomHeaderValue(e.target.value)}
                      placeholder="Optional secret token"
                      className="w-full h-9 pl-2.5 pr-8 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowHeaderValue((v) => !v)}
                      aria-label={showHeaderValue ? 'Hide header value' : 'Show header value'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showHeaderValue ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {testResult && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  testResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Save Zoho Settings
                </button>
                <button
                  type="button"
                  onClick={() => void handleSendTestPayload()}
                  disabled={testingWebhook || !webhookUrl.trim()}
                  className="h-9 px-3.5 rounded-lg border border-teal-700 bg-teal-50 hover:bg-teal-100 disabled:opacity-50 text-xs font-semibold text-teal-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                >
                  {testingWebhook ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{testingWebhook ? 'Testing...' : 'Send Test Payload'}</span>
                </button>
              </div>

              {isWebhookConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    onClearCrmSettings();
                    setWebhookUrl('');
                    setCustomHeaderName('');
                    setCustomHeaderValue('');
                    setTestResult(null);
                    toast.info('Cleared Zoho CRM webhook settings');
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-300 hover:text-red-700 text-xs font-medium text-slate-600 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </form>

          {/* Serper X-Ray API Key Section */}
          <div className="pt-5 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Serper Google X-Ray Key (Optional)
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                {serperKey.trim() ? 'Stored in browser' : 'Using server / fallback'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type={showSerperKey ? 'text' : 'password'}
                  value={serperKey}
                  onChange={(e) => setSerperKey(e.target.value)}
                  placeholder="Optional SERPER_API_KEY for live LinkedIn X-Ray..."
                  className="w-full h-9 pl-3 pr-8 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowSerperKey((v) => !v)}
                  aria-label={showSerperKey ? 'Hide Serper key' : 'Show Serper key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showSerperKey ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={handleSaveSerper}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
              >
                Save Key
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
