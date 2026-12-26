import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { OperatorUser } from '../types/iou';

interface AuthGateProps {
  onAuthenticated: (token: string, user: OperatorUser) => void;
}

interface AccountPreview {
  id: string;
  name: string;
  role: 'admin' | 'operator';
}

const HERO_SLIDES = [
  {
    src: '/assets/aistudio/0ee1d855-c94e-468a-8f96-783079f92d85_f4b22e91.png',
    alt: 'Knitwear garment factory production floor and sewing operator',
    position: 'object-[55%_center]',
  },
  {
    src: '/assets/aistudio/Green-feature-March-27-2025-web_804cc0b9.png',
    alt: 'Green sustainable industrial facility surrounded by trees',
    position: 'object-center',
  },
  {
    src: '/assets/aistudio/images__1__bab3b5cc.jpg',
    alt: 'Financial growth bar chart and pie chart over laptop keyboard',
    position: 'object-center',
  },
  {
    src: '/assets/aistudio/images__2__7a2fab77.jpg',
    alt: 'Accounting calculator, stacked coins, and financial ledgers',
    position: 'object-center',
  },
  {
    src: '/assets/aistudio/images_cdb75fb9.jpg',
    alt: 'Isometric accounting workflow diagram with bank, calculator, and laptop',
    position: 'object-center',
  },
  {
    src: '/assets/aistudio/shutterstock_1967092840_2489e584.jpg',
    alt: 'Garment factory sewing line with knitwear workers',
    position: 'object-center',
  },
];

interface SetupRow {
  id: string;
  name: string;
  role: 'admin' | 'operator';
  password: string;
}

const ACCOUNT_THEMES = [
  {
    avatarBg: 'bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-600 text-white shadow-sm shadow-indigo-500/30',
    idleCard:
      'bg-gradient-to-br from-indigo-50/90 via-white to-violet-50/70 border-indigo-200/90 hover:border-indigo-400 hover:shadow-sm',
    selectedCard:
      'bg-gradient-to-br from-indigo-100/95 via-white to-violet-100/85 border-indigo-600 ring-2 ring-indigo-500/30 shadow-md shadow-indigo-500/15',
    roleText: 'text-indigo-700',
    checkColor: 'text-indigo-600',
  },
  {
    avatarBg: 'bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-600 text-white shadow-sm shadow-emerald-500/30',
    idleCard:
      'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 border-emerald-200/90 hover:border-emerald-400 hover:shadow-sm',
    selectedCard:
      'bg-gradient-to-br from-emerald-100/95 via-white to-teal-100/85 border-emerald-600 ring-2 ring-emerald-500/30 shadow-md shadow-emerald-500/15',
    roleText: 'text-emerald-700',
    checkColor: 'text-emerald-600',
  },
  {
    avatarBg: 'bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 text-white shadow-sm shadow-amber-500/30',
    idleCard:
      'bg-gradient-to-br from-amber-50/90 via-white to-orange-50/70 border-amber-200/90 hover:border-amber-400 hover:shadow-sm',
    selectedCard:
      'bg-gradient-to-br from-amber-100/95 via-white to-orange-100/85 border-amber-600 ring-2 ring-amber-500/30 shadow-md shadow-amber-500/15',
    roleText: 'text-amber-700',
    checkColor: 'text-amber-600',
  },
];

function getInitials(name: string, id: string): string {
  const clean = name.trim();
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }
  return id.slice(0, 2).toUpperCase();
}

export const AuthGate: React.FC<AuthGateProps> = ({ onAuthenticated }) => {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [accounts, setAccounts] = useState<AccountPreview[]>([]);
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [failedSlides, setFailedSlides] = useState<Record<number, boolean>>({});
  const [activeSlide, setActiveSlide] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const [setupRows, setSetupRows] = useState<SetupRow[]>([
    { id: 'nkw-admin', name: 'Accounts Manager (Admin)', role: 'admin', password: '' },
    { id: 'nkw-user1', name: 'Accounts Officer 1', role: 'operator', password: '' },
    { id: 'nkw-user2', name: 'Accounts Officer 2', role: 'operator', password: '' },
  ]);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setInitialized(Boolean(data.initialized));
        if (Array.isArray(data.accounts)) {
          setAccounts(data.accounts);
          if (data.accounts[0]?.id) {
            setUserId(data.accounts[0].id);
          }
        }
      })
      .catch(() => {
        if (active) setError('Could not connect to authentication server.');
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: userId.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Sign-in failed.');
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Network error while signing in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFirstRunSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    for (const row of setupRows) {
      if (!row.id.trim() || !row.name.trim()) {
        setError('All 3 User IDs and Names are required.');
        return;
      }
      if (row.password.length < 6) {
        setError(`Password for ${row.id} must be at least 6 characters.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ users: setupRows }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Account setup failed.');
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Network error during initial account setup.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingStatus) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6 relative overflow-hidden">
        <div
          className="absolute inset-0 pointer-events-none opacity-45"
          style={{
            background:
              'radial-gradient(circle at 20% 25%, rgba(79,70,229,0.45), transparent 45%), radial-gradient(circle at 80% 75%, rgba(16,185,129,0.35), transparent 45%)',
          }}
        />
        <div className="relative z-10 bg-white/95 backdrop-blur border border-slate-200 rounded-2xl p-8 w-full max-w-md text-center space-y-3 shadow-2xl">
          <img
            src="/assets/company-logo.png"
            alt="Nayem Knit Wear Ltd. Logo"
            referrerPolicy="no-referrer"
            className="h-11 w-auto mx-auto object-contain"
          />
          <div className="text-lg font-bold text-slate-900 tracking-tight">
            Nayem Knit Wear Ltd.
          </div>
          <p className="text-xs text-slate-500">Verifying operator session access...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 relative flex items-center justify-center p-4 sm:p-8 lg:p-10 overflow-x-clip">
      {/* Subtle architectural color atmosphere */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 80% 55% at 15% 10%, rgba(79, 70, 229, 0.14), transparent 60%), radial-gradient(ellipse 70% 50% at 88% 15%, rgba(14, 165, 233, 0.13), transparent 55%), radial-gradient(ellipse 75% 55% at 70% 95%, rgba(16, 185, 129, 0.12), transparent 60%)',
        }}
      />

      <div className="relative z-10 w-full max-w-6xl bg-white rounded-2xl border border-slate-200/90 shadow-2xl shadow-slate-900/10 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Left Column: High-Definition Visual Showcase */}
          <div className="lg:col-span-5 relative min-h-[280px] lg:min-h-[600px] flex flex-col justify-between text-white overflow-hidden bg-slate-950">
            {Object.keys(failedSlides).length < HERO_SLIDES.length ? (
              HERO_SLIDES.map((slide, idx) =>
                failedSlides[idx] ? null : (
                  <img
                    key={slide.src}
                    src={slide.src}
                    alt={slide.alt}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedSlides((prev) => ({ ...prev, [idx]: true }))
                    }
                    className={`absolute inset-0 w-full h-full object-cover ${slide.position} transition-opacity duration-700 ease-in-out ${
                      activeSlide === idx ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  />
                )
              )
            ) : (
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(135deg, #1e1b4b 0%, #0f172a 45%, #064e3b 100%)',
                }}
              />
            )}

            {/* Measured multi-stop scrim for crisp WCAG AA readability */}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/45 to-emerald-950/75"
            />

            {/* Top Brand Header inside Visual Showcase */}
            <div className="relative z-10 p-6 sm:p-8 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <img
                  src="/assets/company-logo.png"
                  alt="Nayem Knit Wear Ltd. Logo"
                  referrerPolicy="no-referrer"
                  className="h-10 w-auto object-contain shrink-0 drop-shadow-[0_0_2px_rgba(255,255,255,0.95)] drop-shadow-[0_0_10px_rgba(255,255,255,0.45)]"
                />
                <div>
                  <div className="text-lg font-display font-bold tracking-tight text-white">
                    Nayem Knit Wear Ltd.
                  </div>
                  <div className="text-[11px] text-slate-300 leading-snug mt-0.5">
                    42 &amp; 44, Boro Rangamatia, Ashulia, Savar, Dhaka-1341
                  </div>
                </div>
              </div>
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-1" />
            </div>

            {/* Middle & Bottom Editorial Content */}
            <div className="relative z-10 p-6 sm:p-8 space-y-6">
              <div className="space-y-2.5">
                <div className="text-xs font-semibold tracking-wide text-emerald-300">
                  Accounts &amp; Cash-Advance Suite
                </div>
                <h1
                  className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[#ffffff] leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  IOU Management Portal
                </h1>
                <p className="text-sm sm:text-[15px] font-bold text-[#f70909] h-[44.625px] leading-snug tracking-wide max-w-sm">
                  &ldquo;Every Taka Accounted. Every Advance on Time.&rdquo;
                </p>
              </div>

              <div className="border-t border-white/15 pt-4 flex items-center justify-between gap-3 text-xs">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-slate-300">Automated Notifications</span>
                  <span className="font-semibold text-emerald-300">Issue &amp; Status SMS</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0" aria-label="Switch background photo">
                  {HERO_SLIDES.map((slide, idx) => (
                    <button
                      key={slide.src}
                      type="button"
                      onClick={() => setActiveSlide(idx)}
                      aria-label={`Show photo ${idx + 1}`}
                      className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                        activeSlide === idx
                          ? 'w-6 bg-emerald-400'
                          : 'w-2.5 bg-white/40 hover:bg-white/70'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Vibrant Interactive Sign-In or First-Run Setup */}
          <div className="lg:col-span-7 flex flex-col relative overflow-hidden bg-gradient-to-br from-indigo-50/80 via-sky-50/60 to-emerald-50/80">
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  'radial-gradient(circle at 92% 12%, rgba(14, 165, 233, 0.14), transparent 42%), radial-gradient(circle at 12% 88%, rgba(245, 158, 11, 0.12), transparent 44%), radial-gradient(circle at 75% 78%, rgba(16, 185, 129, 0.12), transparent 45%)',
              }}
            />

            {/* Crisp Multi-Color Accent Top Edge */}
            <div
              aria-hidden="true"
              className="relative z-10 h-1.5 w-full bg-gradient-to-r from-indigo-600 via-sky-500 via-emerald-500 to-amber-500"
            />

            {!initialized ? (
              <form
                onSubmit={handleFirstRunSetup}
                className="relative z-10 flex-1 p-6 sm:p-8 lg:p-10 flex flex-col justify-between space-y-6"
              >
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-700">
                      <Users className="w-4 h-4" />
                      First-Time Portal Configuration
                    </div>
                    <h2 className="text-xl sm:text-2xl font-display font-bold bg-gradient-to-r from-indigo-950 via-blue-800 to-emerald-700 bg-clip-text text-transparent tracking-tight">
                      Configure 3 Operator Accounts
                    </h2>
                    <p className="text-xs sm:text-sm text-[#000000]">
                      Set the User IDs and passwords (minimum 6 characters) for your 3 authorized
                      accounts. Passwords are encrypted before storage.
                    </p>
                  </div>

                  {error && (
                    <div className="flex items-center gap-2 px-3.5 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    {setupRows.map((row, idx) => {
                      const theme = ACCOUNT_THEMES[idx % ACCOUNT_THEMES.length];
                      return (
                        <div
                          key={row.role + idx}
                          className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50/90 border border-slate-200 rounded-xl"
                        >
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                              <span className={theme.roleText}>
                                User {idx + 1} ({idx === 0 ? 'Admin' : 'Operator'})
                              </span>
                            </label>
                            <input
                              type="text"
                              value={row.id}
                              onChange={(e) =>
                                setSetupRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, id: e.target.value } : r))
                                )
                              }
                              className="w-full px-3 py-2 text-xs font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                              Display Name
                            </label>
                            <input
                              type="text"
                              value={row.name}
                              onChange={(e) =>
                                setSetupRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, name: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                              Password (min 6 chars)
                            </label>
                            <input
                              type="password"
                              placeholder="Set password..."
                              value={row.password}
                              onChange={(e) =>
                                setSetupRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, password: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-5 text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 via-blue-600 to-emerald-600 hover:from-indigo-700 hover:via-blue-700 hover:to-emerald-700 rounded-xl shadow-md shadow-indigo-600/20 transition-all duration-150 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4" />
                  {submitting ? 'Saving Accounts...' : 'Save 3 User Accounts & Open Dashboard'}
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleLogin}
                className="relative z-10 flex-1 p-6 sm:p-8 lg:p-10 flex flex-col justify-between space-y-6"
              >
                <div className="space-y-6">
                  {/* Heading */}
                  <div>
                    <div className="text-xs font-semibold text-indigo-700">
                      Authorized Workspace Access
                    </div>
                    <h2 className="text-2xl sm:text-[26px] font-display font-bold bg-gradient-to-r from-indigo-950 via-blue-800 to-emerald-700 bg-clip-text text-transparent tracking-tight mt-0.5">
                      Operator Sign In
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1">
                      Choose your operator profile below and enter your password to access your
                      dashboard, IOU generator, and summary.
                    </p>
                  </div>

                  {/* Colorful 3-Operator Quick Selector Grid */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        Authorized Operator Accounts
                      </span>
                      <span className="text-indigo-700 font-medium font-mono-num">
                        {accounts.length} active profile{accounts.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {accounts.map((acc, idx) => {
                        const selected = userId.toLowerCase() === acc.id.toLowerCase();
                        const theme = ACCOUNT_THEMES[idx % ACCOUNT_THEMES.length];
                        const initials = getInitials(acc.name, acc.id);

                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => {
                              setUserId(acc.id);
                              setError(null);
                            }}
                            className={`text-left p-3.5 rounded-xl border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                              selected ? theme.selectedCard : theme.idleCard
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-2.5">
                              <div
                                className={`w-9 h-9 rounded-lg font-display font-bold text-xs flex items-center justify-center shrink-0 ${theme.avatarBg}`}
                              >
                                {initials}
                              </div>
                              {selected ? (
                                <CheckCircle2
                                  className={`w-4 h-4 shrink-0 ${theme.checkColor}`}
                                />
                              ) : null}
                            </div>

                            <div className="font-mono-num text-xs font-bold text-slate-900 truncate">
                              {acc.id}
                            </div>
                            <div className="text-[11px] text-slate-600 truncate mt-0.5">
                              {acc.name}
                            </div>
                            <div
                              className={`text-[11px] font-semibold mt-1 capitalize ${theme.roleText}`}
                            >
                              {acc.role}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {error && (
                    <div className="flex items-center gap-2 px-3.5 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Credentials Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="login-userid"
                        className="block text-xs font-semibold text-indigo-950 mb-1.5"
                      >
                        User ID
                      </label>
                      <div className="relative">
                        <UserCheck className="w-4 h-4 text-indigo-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-userid"
                          type="text"
                          required
                          value={userId}
                          onChange={(e) => setUserId(e.target.value)}
                          placeholder="Enter User ID..."
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm font-mono-num bg-white/95 border border-indigo-200 rounded-xl shadow-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-colors"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-semibold text-emerald-950 mb-1.5"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter password..."
                          className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm bg-white/95 border border-emerald-200 rounded-xl shadow-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action & Quiet Footer */}
                <div className="space-y-4 pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 py-3 px-5 text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 via-blue-600 to-emerald-600 hover:from-indigo-700 hover:via-blue-700 hover:to-emerald-700 rounded-xl shadow-lg shadow-indigo-600/25 transition-all duration-150 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <KeyRound className="w-4 h-4" />
                    {submitting ? 'Signing In...' : 'Sign In to Dashboard'}
                  </button>

                  <div className="border-t border-indigo-200/60 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>Encrypted server-side session · Scoped operator dashboard</span>
                    <span className="font-medium text-indigo-700">
                      Password updates available after sign-in
                    </span>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
