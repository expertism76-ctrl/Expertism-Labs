import React, { useEffect, useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  ShieldCheck,
  Sparkles,
  Lock,
  Mail,
  KeyRound,
  AlertTriangle,
  Loader2,
  Shield,
  Copy,
  Check,
  RefreshCw,
  Hash,
} from 'lucide-react';

interface AuthGateProps {
  children: (session: Session, onSignOut: () => Promise<void>) => React.ReactNode;
}

interface UrlAuthError {
  code: string;
  description: string;
}

function extractUrlAuthError(): UrlAuthError | null {
  if (typeof window === 'undefined') return null;

  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);
  const queryParams = new URLSearchParams(window.location.search);

  const error = hashParams.get('error') || queryParams.get('error');
  const errorCode = hashParams.get('error_code') || queryParams.get('error_code');
  const errorDescription =
    hashParams.get('error_description') || queryParams.get('error_description');

  if (!error && !errorCode && !errorDescription) {
    return null;
  }

  return {
    code: errorCode || error || 'auth_callback_error',
    description: errorDescription
      ? errorDescription.replace(/\+/g, ' ')
      : 'Email verification link is invalid or has expired.',
  };
}

export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);

  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'magic' | 'admin'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [pendingOtpType, setPendingOtpType] = useState<'signup' | 'email' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [callbackError, setCallbackError] = useState<UrlAuthError | null>(null);
  const [runtimeAppUrl, setRuntimeAppUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : '';

  const effectiveRedirectUrl = useMemo(() => {
    if (
      runtimeAppUrl &&
      currentOrigin.startsWith('http://localhost') &&
      !runtimeAppUrl.startsWith('http://localhost')
    ) {
      return runtimeAppUrl;
    }
    return currentOrigin || runtimeAppUrl || '';
  }, [currentOrigin, runtimeAppUrl]);

  const redirectAllowlistUrls = useMemo(() => {
    const urls = new Set<string>();
    if (currentOrigin) {
      urls.add(currentOrigin);
      urls.add(`${currentOrigin}/**`);
    }
    if (runtimeAppUrl && runtimeAppUrl !== currentOrigin) {
      urls.add(runtimeAppUrl);
      urls.add(`${runtimeAppUrl}/**`);
    }
    return Array.from(urls);
  }, [currentOrigin, runtimeAppUrl]);

  useEffect(() => {
    fetch('/api/auth/redirect-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { app_url?: string | null } | null) => {
        if (data?.app_url) {
          setRuntimeAppUrl(data.app_url);
        }
      })
      .catch(() => {
        // Non-blocking hint lookup
      });
  }, []);

  useEffect(() => {
    const urlErr = extractUrlAuthError();
    if (urlErr) {
      setCallbackError(urlErr);
      setAuthError(`${urlErr.description} (${urlErr.code})`);
      if (urlErr.code === 'otp_expired') {
        setPendingOtpType('email');
      }
      // Remove stale #error=... or ?error=... parameters from the address bar
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoadingSession(false);
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          setAuthError(error.message);
        }
        setSession(data.session ?? null);
        setLoadingSession(false);
      })
      .catch((err: Error) => {
        if (!mounted) return;
        setAuthError(err.message);
        setLoadingSession(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (nextSession) {
        setCallbackError(null);
        setPendingOtpType(null);
        setAuthError(null);
      }
      setLoadingSession(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const handleCopyRedirectUrl = async (urlToCopy: string) => {
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedUrl(urlToCopy);
      setTimeout(() => setCopiedUrl((prev) => (prev === urlToCopy ? null : prev)), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setCallbackError(null);
    setSubmitting(true);

    try {
      const normalizedEmail = email.trim();
      const redirectTarget = effectiveRedirectUrl || window.location.origin;

      if (authMode === 'magic') {
        const { error } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: {
            emailRedirectTo: redirectTarget,
            shouldCreateUser: true,
          },
        });
        if (error) throw error;
        setPendingOtpType('email');
        setAuthInfo(
          `Magic link email sent (redirect target: ${redirectTarget}). Click the link in your email — or if the link redirects to localhost or lacks a 6-digit code, paste the email/redirected URL below.`
        );
      } else if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: redirectTarget,
          },
        });
        if (error) throw error;
        if (!data.session) {
          setPendingOtpType('signup');
          setAuthInfo(
            `Account created for ${normalizedEmail}. Default Supabase emails contain a confirmation link (not a 6-digit code unless {{ .Token }} is added to your Supabase Email Template). Click the link or paste the confirmation/redirected URL below.`
          );
        }
      } else if (authMode === 'admin') {
        const firstAttempt = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (!firstAttempt.error) {
          return;
        }

        const provRes = await fetch('/api/auth/admin-provision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: normalizedEmail, password }),
        });
        const provBody = (await provRes.json().catch(() => ({}))) as { error?: string };
        if (!provRes.ok) {
          throw new Error(provBody.error || firstAttempt.error.message);
        }

        const retryAttempt = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (retryAttempt.error) throw retryAttempt.error;
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setPendingOtpType('signup');
          }
          throw error;
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.trim();
    const rawInput = otpCode.trim();
    if (!rawInput) {
      setAuthError('Paste the confirmation link, redirected localhost URL, or 6-digit OTP code.');
      return;
    }

    setAuthError(null);
    setAuthInfo(null);
    setVerifyingOtp(true);

    try {
      const looksLikeUrlOrParams =
        rawInput.startsWith('http://') ||
        rawInput.startsWith('https://') ||
        rawInput.includes('access_token=') ||
        rawInput.includes('token_hash=') ||
        rawInput.includes('token=') ||
        rawInput.includes('code=');

      if (looksLikeUrlOrParams) {
        const normalizedUrl = rawInput.startsWith('http')
          ? rawInput
          : `https://callback.local/${rawInput.startsWith('?') || rawInput.startsWith('#') ? rawInput : `?${rawInput}`}`;
        const parsed = new URL(normalizedUrl);
        const hashParams = new URLSearchParams(
          parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash
        );
        const queryParams = parsed.searchParams;

        const errDesc =
          hashParams.get('error_description') || queryParams.get('error_description');
        if (errDesc) {
          throw new Error(errDesc.replace(/\+/g, ' '));
        }

        const accessToken = hashParams.get('access_token') || queryParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token') || queryParams.get('refresh_token');
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          setAuthInfo('Session restored from callback URL. Opening workspace...');
          return;
        }

        const pkceCode = queryParams.get('code');
        if (pkceCode) {
          const { error } = await supabase.auth.exchangeCodeForSession(pkceCode);
          if (error) throw error;
          setAuthInfo('Code exchanged successfully. Opening workspace...');
          return;
        }

        const tokenHash =
          queryParams.get('token_hash') ||
          queryParams.get('token') ||
          hashParams.get('token_hash');
        const rawType = queryParams.get('type') || hashParams.get('type');
        if (tokenHash) {
          const verifyType =
            rawType === 'signup' ||
            rawType === 'magiclink' ||
            rawType === 'email' ||
            rawType === 'recovery' ||
            rawType === 'invite' ||
            rawType === 'email_change'
              ? rawType
              : pendingOtpType === 'signup'
              ? 'signup'
              : 'email';

          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: verifyType,
          });
          if (error) throw error;
          setAuthInfo('Email verified from link token. Opening workspace...');
          return;
        }
      }

      if (!normalizedEmail) {
        setAuthError('Enter your email address above when verifying a 6-digit OTP code.');
        return;
      }

      const primaryType = pendingOtpType === 'signup' ? 'signup' : 'email';
      const firstTry = await supabase.auth.verifyOtp({
        email: normalizedEmail,
        token: rawInput,
        type: primaryType,
      });

      if (firstTry.error) {
        const fallbackType = primaryType === 'signup' ? 'email' : 'signup';
        const secondTry = await supabase.auth.verifyOtp({
          email: normalizedEmail,
          token: rawInput,
          type: fallbackType,
        });
        if (secondTry.error) {
          throw firstTry.error;
        }
      }

      setAuthInfo('Email verified successfully. Opening workspace...');
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? `${err.message}. Default Supabase emails send a clickable link instead of a 6-digit code (unless {{ .Token }} is added in Authentication → Email Templates). Make sure your Supabase Redirect URLs allowlist this app URL, or use the Admin tab.`
          : 'Verification failed.'
      );
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleResendVerification = async () => {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      setAuthError('Enter your email address above before resending verification.');
      return;
    }

    setAuthError(null);
    setAuthInfo(null);
    setResendingEmail(true);

    try {
      const redirectTarget = effectiveRedirectUrl || window.location.origin;
      if (pendingOtpType === 'signup' || authMode === 'signup' || authMode === 'signin') {
        const { error } = await supabase.auth.resend({
          type: 'signup',
          email: normalizedEmail,
          options: { emailRedirectTo: redirectTarget },
        });
        if (error) throw error;
        setPendingOtpType('signup');
        setAuthInfo(`Fresh confirmation email sent to ${normalizedEmail} (redirect: ${redirectTarget}).`);
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: { emailRedirectTo: redirectTarget, shouldCreateUser: true },
        });
        if (error) throw error;
        setPendingOtpType('email');
        setAuthInfo(`Fresh magic link sent to ${normalizedEmail} (redirect: ${redirectTarget}).`);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to resend verification email.');
    } finally {
      setResendingEmail(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setSession(null);
  };

  if (loadingSession) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
          </div>
          <p className="text-xs font-mono text-slate-400">Verifying Supabase Auth session...</p>
        </div>
      </div>
    );
  }

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-3xl bg-slate-900 border border-slate-800 p-8 space-y-5 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white">Supabase Environment Required</h1>
              <p className="text-xs text-slate-400">Expertism UK Production Data Layer</p>
            </div>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            All mock datasets have been purged. To authenticate against the 9 RLS-protected PostgreSQL tables and enable full-privilege Admin testing, configure your Supabase project variables in your runtime environment:
          </p>

          <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 font-mono text-[11px] text-emerald-300 space-y-1.5">
            <div>VITE_SUPABASE_URL=&quot;https://your-project.supabase.co&quot;</div>
            <div>VITE_SUPABASE_ANON_KEY=&quot;your-anon-key&quot;</div>
            <div>SUPABASE_SERVICE_ROLE_KEY=&quot;your-service-role-key&quot;</div>
            <div>ADMIN_TEST_EMAIL=&quot;admin@example.com&quot;</div>
            <div>ADMIN_TEST_PASSWORD=&quot;your-test-password&quot;</div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            Apply <code className="text-emerald-400">supabase/migrations/001_expertism_production_schema.sql</code> and{' '}
            <code className="text-emerald-400">003_admin_privileges.sql</code> in the Supabase SQL Editor, then run{' '}
            <code className="text-emerald-400">npx tsx scripts/provision-admin.ts</code> or sign in via the Admin tab once secrets are added.
          </p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
        <div className="absolute top-0 right-1/4 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/4 w-96 h-96 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-md w-full rounded-3xl bg-slate-900 border border-slate-800 p-7 sm:p-8 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
                <Sparkles className="w-5 h-5 text-slate-950 stroke-[2.5]" />
              </div>
              <div>
                <div className="font-extrabold text-lg text-white flex items-center gap-1.5">
                  Expertism
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    UK INTEL
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">RLS-Protected Recruiter Workspace</p>
              </div>
            </div>
            <Lock className="w-5 h-5 text-emerald-400" />
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-start gap-2.5 text-[11px] text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Anonymous access is blocked by PostgreSQL Row-Level Security. Sign in to obtain an authenticated JWT session for live UK market benchmarks, talent graph, BD leads, and KPI telemetry.
            </span>
          </div>

          {callbackError && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-[11px] text-rose-200 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-rose-300">
                    Email Verification Callback Failed ({callbackError.code})
                  </p>
                  <p className="text-rose-200/90 mt-0.5 leading-relaxed">
                    {callbackError.description}. This usually happens when an inbox security scanner pre-fetches the link, the link was already used, or Supabase&apos;s{' '}
                    <span className="font-semibold text-white">Site URL / Redirect URLs</span> still point to{' '}
                    <code className="text-rose-300">http://localhost:3000</code>.
                  </p>
                </div>
              </div>

              {redirectAllowlistUrls.length > 0 && (
                <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-2.5 space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-300">
                    Add these to Supabase → Authentication → URL Configuration → Redirect URLs:
                  </div>
                  {redirectAllowlistUrls.map((url) => (
                    <div
                      key={url}
                      className="flex items-center justify-between gap-2 font-mono text-[10px] text-emerald-300 bg-slate-900 px-2 py-1 rounded-lg border border-slate-800"
                    >
                      <span className="truncate">{url}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyRedirectUrl(url)}
                        className="shrink-0 text-slate-400 hover:text-white flex items-center gap-1"
                        title="Copy Redirect URL"
                      >
                        {copiedUrl === url ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('admin');
                    setAuthError(null);
                  }}
                  className="text-[11px] font-bold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                >
                  Use Admin Sign-On (No Email Link Required)
                </button>
                <button
                  type="button"
                  onClick={() => setCallbackError(null)}
                  className="text-[10px] text-slate-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Auth Mode Tabs */}
          <div className="grid grid-cols-4 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setAuthMode('signin');
                setAuthError(null);
                setAuthInfo(null);
              }}
              className={`py-2 rounded-lg transition-colors ${
                authMode === 'signin'
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setAuthError(null);
                setAuthInfo(null);
              }}
              className={`py-2 rounded-lg transition-colors ${
                authMode === 'signup'
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('magic');
                setAuthError(null);
                setAuthInfo(null);
              }}
              className={`py-2 rounded-lg transition-colors ${
                authMode === 'magic'
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Magic
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('admin');
                setAuthError(null);
                setAuthInfo(null);
              }}
              className={`py-2 rounded-lg transition-colors flex items-center justify-center gap-1 ${
                authMode === 'admin'
                  ? 'bg-amber-400 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Shield className="w-3 h-3" />
              <span>Admin</span>
            </button>
          </div>

          {authMode === 'admin' && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] leading-relaxed">
              <span className="font-bold text-amber-300 block mb-0.5">
                Admin Full-Privilege Sign-On (Bypasses Email Confirmation)
              </span>
              Signs into Supabase Auth with elevated <code className="text-amber-300">ADMIN</code> RLS privileges across all 9 workspace tables. If the test admin user is not yet provisioned, it verifies against server <code className="text-amber-300">ADMIN_TEST_*</code> secrets and creates a pre-confirmed account automatically.
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {authMode === 'admin' ? 'Admin Email' : 'Work Email'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="partner@expertism.co.uk"
                  className="w-full bg-slate-950 text-white placeholder-slate-600 pl-10 pr-4 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500 text-xs"
                />
              </div>
            </div>

            {authMode !== 'magic' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-950 text-white placeholder-slate-600 pl-10 pr-4 py-2.5 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500 text-xs"
                  />
                </div>
              </div>
            )}

            {authError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {authError}
              </div>
            )}

            {authInfo && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
                {authInfo}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`w-full py-3 rounded-xl font-bold text-xs shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-60 text-slate-950 ${
                authMode === 'admin'
                  ? 'bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-300 hover:to-orange-300 shadow-amber-500/20'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 shadow-emerald-500/20'
              }`}
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {authMode === 'magic'
                  ? 'Send Magic Link / OTP'
                  : authMode === 'signup'
                  ? 'Create Recruiter Account'
                  : authMode === 'admin'
                  ? 'Sign In as Full-Privilege Admin'
                  : 'Sign In to Workspace'}
              </span>
            </button>
          </form>

          {(pendingOtpType !== null || authMode === 'signup' || authMode === 'magic') && (
            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-300">
                  Verify via Email Link / Redirect URL / 6-digit Code
                </span>
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={resendingEmail}
                  className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 disabled:opacity-50 shrink-0"
                >
                  {resendingEmail ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  <span>Resend Email</span>
                </button>
              </div>

              <p className="text-[10px] text-slate-400 leading-relaxed">
                Supabase&apos;s default email sends a clickable link (no 6-digit code unless{' '}
                <code className="text-emerald-400">{'{{ .Token }}'}</code> is added in{' '}
                <span className="text-slate-300">Authentication → Email Templates</span>). If the link redirected to{' '}
                <code className="text-slate-300">localhost:3000/#access_token=...</code>, paste that URL below to sign in right away.
              </p>

              <form onSubmit={handleVerifyOtp} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Hash className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="Paste email/redirect URL or 6-digit code"
                    className="w-full bg-slate-950 text-white placeholder-slate-600 pl-8 pr-3 py-2 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500 text-xs font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={verifyingOtp || !otpCode.trim()}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white font-bold text-xs border border-slate-700 transition-colors flex items-center gap-1.5 shrink-0"
                >
                  {verifyingOtp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Verify</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <>{children(session, handleSignOut)}</>;
};
