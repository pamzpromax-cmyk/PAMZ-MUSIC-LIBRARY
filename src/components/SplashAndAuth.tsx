import React, { useEffect, useMemo, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  ArrowRight,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';
import { searchCountries } from '../data/countries.ts';
import { BRAND_IMAGES } from '../data/initialStore.ts';
import type { AppSettings, UiConfiguration, UserAccount } from '../types.ts';
import { fetchWithRetry, parseJsonSafe } from '../utils/api.ts';
import { SafeImage } from './SafeImage.tsx';

interface SplashScreenProps {
  uiConfig: UiConfiguration;
  error: string | null;
  onRetry: () => void;
  onContinueOffline?: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  uiConfig,
  error,
  onRetry,
  onContinueOffline,
}) => {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#0B0B0F] text-[#F5F2EB] px-6 text-center relative overflow-hidden">
      <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#D4AF37]/10 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-[#D4AF37]/10 blur-3xl pointer-events-none" />

      <div className="relative w-28 h-28 rounded-3xl overflow-hidden border border-[#D4AF37]/40 shadow-2xl">
        <SafeImage
          src={uiConfig.iconUrl || uiConfig.logoUrl || BRAND_IMAGES.emblem}
          alt={uiConfig.appName}
          className="w-full h-full object-cover"
          fallbackLabel="PAMZ"
        />
      </div>

      <h1 className="mt-7 text-3xl sm:text-4xl font-display font-bold tracking-tight text-[#F5F2EB]">
        {uiConfig.appName}
      </h1>
      <p className="mt-2 text-xs sm:text-sm tracking-[0.18em] uppercase text-[#D4AF37] font-semibold">
        YOUR MUSIC. YOUR MOVIES. YOUR LIBRARY.
      </p>

      {/* Animated Gold Audio Waveform */}
      <div className="mt-8 flex items-end justify-center gap-1.5 h-10" aria-hidden="true">
        {[0, 120, 240, 80, 320, 160, 40, 280, 100].map((delay, idx) => (
          <span
            key={idx}
            style={{ animationDelay: `${delay}ms` }}
            className="w-1.5 h-full rounded-full bg-gradient-to-t from-[#9A761D] to-[#F6E29B] animate-pamz-wave origin-bottom"
          />
        ))}
      </div>

      {error ? (
        <div className="mt-8 max-w-sm w-full rounded-2xl bg-[#14141B] border border-red-500/30 p-5 space-y-3">
          <div className="flex items-center justify-center gap-2 text-red-400 text-sm font-semibold">
            <WifiOff className="w-4 h-4" />
            <span>Offline / Connection Unavailable</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{error}</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={onRetry}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-sm font-semibold hover:bg-[#E5C158] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
            {onContinueOffline && (
              <button
                type="button"
                onClick={onContinueOffline}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-semibold hover:bg-[#D4AF37]/10"
              >
                <span>Open Offline Vault</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-6 text-xs text-slate-400">
          Initializing PAMZ Hybrid Vault &amp; verifying connectivity…
        </p>
      )}
    </div>
  );
};

interface AuthViewProps {
  uiConfig: UiConfiguration;
  appSettings: AppSettings;
  onAuthenticated: (token: string, user: UserAccount) => void;
  onGuestContinue: () => void;
}

type AuthMode = 'login' | 'register' | 'recover' | 'reset' | '2fa';

const REMEMBER_EMAIL_KEY = 'pamz_remembered_email';

export const AuthView: React.FC<AuthViewProps> = ({
  uiConfig,
  appSettings,
  onAuthenticated,
  onGuestContinue,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState(() => {
    try {
      return window.localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBER_EMAIL_KEY));
    } catch {
      return false;
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [country, setCountry] = useState('UG');
  const [countrySearch, setCountrySearch] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const filteredCountries = useMemo(() => searchCountries(countrySearch), [countrySearch]);

  const persistRememberEmail = (cleanEmail: string) => {
    try {
      if (rememberMe && cleanEmail.trim()) {
        window.localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail.trim());
      } else {
        window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // ignore storage failure
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken();
      const resp = await fetchWithRetry(
        '/api/auth/firebase-sync',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
        },
        { retries: 2, timeoutMs: 12000 }
      );
      const parsed = await parseJsonSafe<{ error?: string; user?: UserAccount }>(resp);
      if (!resp.ok || !parsed.ok || !parsed.data?.user) {
        throw new Error(parsed.data?.error || parsed.errorMessage || `Google sign-in verification failed (${resp.status}).`);
      }
      onAuthenticated(idToken, parsed.data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed or was cancelled.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        persistRememberEmail(email);
        const resp = await fetchWithRetry('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const parsed = await parseJsonSafe<{
          error?: string;
          requires2fa?: boolean;
          challengeToken?: string;
          preview2faCode?: string;
          token?: string;
          user?: UserAccount;
        }>(resp);
        if (!resp.ok || !parsed.data) throw new Error(parsed.data?.error || `Sign in failed (${resp.status}).`);
        const data = parsed.data;
        if (data.requires2fa && data.challengeToken) {
          setChallengeToken(data.challengeToken);
          setPreviewCode(data.preview2faCode || null);
          setStatusMessage('Two-factor security is enabled on this account. Enter your 6-digit verification code.');
          setMode('2fa');
          return;
        }
        if (!data.token || !data.user) throw new Error('Invalid authentication response.');
        onAuthenticated(data.token, data.user);
      } else if (mode === '2fa') {
        const resp = await fetchWithRetry('/api/auth/verify-2fa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeToken, code: twoFactorCode }),
        });
        const parsed = await parseJsonSafe<{ error?: string; token?: string; user?: UserAccount }>(resp);
        if (!resp.ok || !parsed.data?.token || !parsed.data?.user) {
          throw new Error(parsed.data?.error || 'Two-factor verification failed.');
        }
        onAuthenticated(parsed.data.token, parsed.data.user);
      } else if (mode === 'register') {
        persistRememberEmail(email);
        const resp = await fetchWithRetry('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, displayName, country }),
        });
        const parsed = await parseJsonSafe<{ error?: string; token?: string; user?: UserAccount }>(resp);
        if (!resp.ok || !parsed.data?.token || !parsed.data?.user) {
          throw new Error(parsed.data?.error || 'Registration failed.');
        }
        onAuthenticated(parsed.data.token, parsed.data.user);
      } else if (mode === 'recover') {
        const resp = await fetchWithRetry('/api/auth/recover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const parsed = await parseJsonSafe<{ error?: string; message?: string }>(resp);
        if (!resp.ok || !parsed.data) throw new Error(parsed.data?.error || 'Could not initiate password recovery.');
        setPreviewCode(null);
        setStatusMessage(
          parsed.data.message || 'If an email-registered account exists, check your inbox for your 6-digit recovery code.'
        );
        setMode('reset');
      } else if (mode === 'reset') {
        const resp = await fetchWithRetry('/api/auth/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, code: recoveryCode, newPassword: password }),
        });
        const parsed = await parseJsonSafe<{ error?: string; message?: string }>(resp);
        if (!resp.ok || !parsed.data) throw new Error(parsed.data?.error || 'Password reset failed.');
        setStatusMessage(parsed.data.message || 'Password updated successfully.');
        setPreviewCode(null);
        setPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication error.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0B0F] text-[#F5F2EB] flex items-center justify-center p-4 sm:p-8 relative overflow-hidden">
      {/* Subtle dark & gold ambient glow */}
      <div className="absolute -top-32 left-1/4 w-96 h-96 rounded-full bg-[#D4AF37]/10 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 right-1/4 w-96 h-96 rounded-full bg-[#D4AF37]/10 blur-3xl pointer-events-none" />

      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 rounded-3xl overflow-hidden bg-[#14141B] border border-white/10 shadow-2xl">
        {/* Brand Showcase Column */}
        <div className="relative p-8 sm:p-10 flex flex-col justify-between bg-gradient-to-br from-[#16161F] via-[#0F0F15] to-[#1E170A]">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <SafeImage
                  src={uiConfig.iconUrl || uiConfig.logoUrl || BRAND_IMAGES.emblem}
                  alt={uiConfig.appName}
                  className="w-12 h-12 rounded-2xl object-cover border border-[#D4AF37]/40"
                />
                <div>
                  <h1 className="text-lg font-display font-bold tracking-tight text-[#F5F2EB]">
                    {uiConfig.appName}
                  </h1>
                  <p className="text-[11px] uppercase tracking-wider text-[#D4AF37] font-semibold">
                    Music · Lyrics · Videos · Movies
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border ${
                  isOnline
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                }`}
              >
                {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </span>
            </div>

            <div className="mt-8 flex items-end gap-1 h-7" aria-hidden="true">
              {[0, 90, 180, 60, 240, 140, 40, 200].map((delay, i) => (
                <span
                  key={i}
                  style={{ animationDelay: `${delay}ms` }}
                  className="w-1 h-full rounded-full bg-gradient-to-t from-[#9A761D] to-[#F6E29B] animate-pamz-wave origin-bottom opacity-75"
                />
              ))}
            </div>

            <h2 className="mt-5 text-2xl sm:text-3xl font-display font-bold leading-tight text-balance">
              {mode === 'login'
                ? 'Welcome Back to PAMZ.'
                : 'Your Entertainment Vault Across Android & Windows.'}
            </h2>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Stream music, read live synced lyrics, watch videos and full cinema, or enjoy downloaded content offline with seamless cloud sync.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-white/10 space-y-2 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Protected Google Sign-In &amp; encrypted session controls</span>
            </div>
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Hybrid cloud + per-device offline vault across Android &amp; Windows</span>
            </div>
            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>App v2.4.0 (Android &amp; Windows)</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setLegalModal('privacy')}
                  className="hover:text-[#D4AF37] underline"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => setLegalModal('terms')}
                  className="hover:text-[#D4AF37] underline"
                >
                  Terms
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Form Column */}
        <div className="p-8 sm:p-10 flex flex-col justify-center">
          <div className="flex items-center gap-2 mb-6 border-b border-white/10 pb-3">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setStatusMessage(null);
                setPreviewCode(null);
              }}
              className={`min-h-[40px] px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === 'login' ? 'bg-[#D4AF37] text-[#0B0B0F]' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
                setStatusMessage(null);
                setPreviewCode(null);
              }}
              className={`min-h-[40px] px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === 'register' ? 'bg-[#D4AF37] text-[#0B0B0F]' : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('recover');
                setError(null);
                setStatusMessage(null);
                setPreviewCode(null);
              }}
              className={`min-h-[40px] px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === 'recover' || mode === 'reset'
                  ? 'bg-[#D4AF37] text-[#0B0B0F]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Forgot Password
            </button>
          </div>

          {appSettings.googleSignInEnabled && (mode === 'login' || mode === 'register') && (
            <>
              <button
                type="button"
                disabled={loading || !isOnline}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[46px] flex items-center justify-center gap-3 rounded-xl bg-white text-slate-900 text-sm font-semibold hover:bg-slate-100 transition-colors disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
                <div className="h-px flex-1 bg-white/10" />
                <span>or with email</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>
            </>
          )}

          {error && (
            <div className="mb-4 rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}

          {statusMessage && (
            <div className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-300 space-y-1">
              <p>{statusMessage}</p>
              {mode === '2fa' && previewCode && (
                <p className="font-mono-tabular text-[#D4AF37]">
                  Verification code: <strong>{previewCode}</strong>
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name"
                  className="w-full min-h-[44px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            )}

            {mode !== '2fa' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] rounded-xl bg-[#0B0B0F] border border-white/15 pl-10 pr-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>
            )}

            {mode === '2fa' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  6-Digit Two-Factor Code
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={twoFactorCode}
                  onChange={(e) => setTwoFactorCode(e.target.value)}
                  placeholder="Enter 6-digit verification code"
                  className="w-full min-h-[44px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3.5 text-sm font-mono-tabular text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            )}

            {mode === 'reset' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  6-Digit Recovery Code
                </label>
                <input
                  type="text"
                  required
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="w-full min-h-[44px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3.5 text-sm font-mono-tabular text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            )}

            {(mode === 'login' || mode === 'register' || mode === 'reset') && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {mode === 'reset' ? 'New Password (8+ chars)' : 'Password'}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] rounded-xl bg-[#0B0B0F] border border-white/15 pl-10 pr-11 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-[#D4AF37]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {(mode === 'login' || mode === 'register') && (
              <div className="flex items-center justify-between text-xs text-slate-400">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Remember my email</span>
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => setMode('recover')}
                    className="text-[#D4AF37] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
            )}

            {mode === 'register' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Country / Region (Worldwide)
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={countrySearch}
                    onChange={(e) => setCountrySearch(e.target.value)}
                    placeholder="Search country (e.g. Uganda, United States, Japan)…"
                    className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                >
                  {filteredCountries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !isOnline}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-sm font-semibold hover:bg-[#E5C158] transition-colors disabled:opacity-60"
            >
              <span>
                {loading
                  ? 'Please wait…'
                  : mode === 'login'
                    ? 'LOGIN'
                    : mode === '2fa'
                      ? 'Verify 2FA & Login'
                      : mode === 'register'
                        ? 'Create Account'
                        : mode === 'recover'
                          ? 'Send Recovery Code'
                          : 'Update Password'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {appSettings.guestBrowsingEnabled && (
            <button
              type="button"
              onClick={onGuestContinue}
              className="mt-5 w-full min-h-[44px] rounded-xl border border-white/15 text-xs font-semibold text-slate-300 hover:bg-white/5 transition-colors"
            >
              Guest Access
            </button>
          )}
        </div>
      </div>

      {/* Privacy Policy & Terms Modal */}
      {legalModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-[#14141B] border border-[#D4AF37]/30 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold inline-flex items-center gap-2 text-[#F5F2EB]">
                <FileCheck2 className="w-5 h-5 text-[#D4AF37]" />
                <span>{legalModal === 'privacy' ? 'PAMZ Privacy Policy' : 'Terms of Service'}</span>
              </h3>
              <button
                type="button"
                aria-label="Close legal dialog"
                onClick={() => setLegalModal(null)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-slate-300 leading-relaxed space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {legalModal === 'privacy' ? (
                <>
                  <p>
                    PAMZ MUSIC &amp; LIBRARY stores your profile preferences, playlists, favorites, and synchronized playback history in protected cloud storage paired with an encrypted per-device offline vault.
                  </p>
                  <p>
                    Local files selected via "My Device Music" or "My Device Videos", microphone queries, and camera profile snapshots remain under your control and are never uploaded unless explicitly confirmed by you.
                  </p>
                  <p>
                    You may clear offline caches, adjust Wi-Fi/cellular download limits, or delete your account at any time from Profile &amp; Settings.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Streaming, lyrics display, and offline downloads are subject to content rights configured by authorized administrators. Copy and download controls respect rights holder permissions.
                  </p>
                  <p>
                    Administrative CMS privileges are strictly role-based and verified on the server. Offline CMS drafts queue securely and verify server-side authorization upon reconnection.
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="w-full min-h-[40px] rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
