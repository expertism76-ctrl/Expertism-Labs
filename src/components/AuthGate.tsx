import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';

interface AuthGateProps {
  children: (session: Session, onSignOut: () => Promise<void>) => React.ReactNode;
}

export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);

  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'magic' | 'admin'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);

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
      setLoadingSession(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setSubmitting(true);

    try {
      const normalizedEmail = email.trim();

      if (authMode === 'magic') {
        const { error } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        setAuthInfo('Magic sign-in link sent. Check your inbox to open an authenticated RLS session.');
      } else if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email: normalizedEmail, password });
        if (error) throw error;
        if (!data.session) {
          setAuthInfo('Account created. Verify your email (if required by Supabase Auth) and sign in.');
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
        if (error) throw error;
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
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

        <div className="relative z-10 max-w-md w-full rounded-3xl bg-slate-900 border border-slate-800 p-7 sm:p-8 shadow-2xl space-y-6">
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

          {/* Auth Mode Tabs */}
          <div className="grid grid-cols-4 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => { setAuthMode('signin'); setAuthError(null); setAuthInfo(null); }}
              className={`py-2 rounded-lg transition-colors ${
                authMode === 'signin' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('signup'); setAuthError(null); setAuthInfo(null); }}
              className={`py-2 rounded-lg transition-colors ${
                authMode === 'signup' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('magic'); setAuthError(null); setAuthInfo(null); }}
              className={`py-2 rounded-lg transition-colors ${
                authMode === 'magic' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Magic
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('admin'); setAuthError(null); setAuthInfo(null); }}
              className={`py-2 rounded-lg transition-colors flex items-center justify-center gap-1 ${
                authMode === 'admin' ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Shield className="w-3 h-3" />
              <span>Admin</span>
            </button>
          </div>

          {authMode === 'admin' && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] leading-relaxed">
              <span className="font-bold text-amber-300 block mb-0.5">
                Admin Full-Privilege Sign-On
              </span>
              Signs into Supabase Auth with elevated <code className="text-amber-300">ADMIN</code> RLS privileges across all 9 workspace tables. If the test admin user is not yet provisioned, it automatically verifies against server <code className="text-amber-300">ADMIN_TEST_*</code> secrets and provisions the confirmed account.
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
                  ? 'Send Magic Link'
                  : authMode === 'signup'
                  ? 'Create Recruiter Account'
                  : authMode === 'admin'
                  ? 'Sign In as Full-Privilege Admin'
                  : 'Sign In to Workspace'}
              </span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <>{children(session, handleSignOut)}</>;
};
