import React, { useState } from 'react';
import { ArrowRight, Building2, KeyRound, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { api } from '../lib/api';
import lobbyHeroImg from '../assets/images/chola_grand_lobby.jpg';
import type { AuthUser, UserRole } from '../types/pms';
import { Button, Input, Label } from './ui/primitives';

interface LoginScreenProps {
  onAuthenticated: (token: string, user: AuthUser) => void;
}

const DEMO_ROLES: Array<{
  role: UserRole;
  label: string;
  person: string;
  scope: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    role: 'MANAGER',
    label: 'Manager',
    person: 'Karthikeyan Subramanian',
    scope: 'Full property access, dynamic INR pricing, rooms & corporate GST folios',
    icon: ShieldCheck,
  },
  {
    role: 'FRONT_DESK',
    label: 'Front Desk',
    person: 'Meenakshi Sundaram',
    scope: 'Tape chart bookings, guest check-in/out, Aadhaar/GSTIN & folio billing',
    icon: UserCheck,
  },
  {
    role: 'HOUSEKEEPING',
    label: 'Housekeeping',
    person: 'Murugan Selvam',
    scope: 'Live floor turnover board & Dirty / Clean / Inspected room readiness',
    icon: Sparkles,
  },
];

export function LoginScreen({ onAuthenticated }: LoginScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loadingRole, setLoadingRole] = useState<UserRole | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);

  async function handleDemoLogin(role: UserRole) {
    setError(null);
    setLoadingRole(role);
    try {
      const res = await api.demoLogin(role);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setLoadingRole(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register(name, email, password);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* Left Architectural Chennai Heritage Lobby Panel */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-slate-900 text-white">
        {!imageError ? (
          <img
            src={lobbyHeroImg}
            alt="Chola Grand Residency luxury Chettinad teakwood and limestone lobby on Anna Salai, Chennai"
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex items-center justify-center">
            <Building2 className="w-20 h-20 text-slate-700" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/40 to-slate-950/45" />

        <div className="relative z-10 p-10">
          <div className="font-display text-lg font-semibold tracking-tight text-white">
            Chola Grand Residency — Chennai
          </div>
          <div className="text-xs text-slate-300 mt-0.5">
            Anna Salai, Chennai, Tamil Nadu
          </div>
        </div>

        <div className="relative z-10 p-10 max-w-xl">
          <h1 className="font-display text-4xl font-semibold tracking-tight leading-tight text-white">
            South Indian heritage hospitality, orchestrated with clarity.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-200">
            Unified Property Management System for 12 executive rooms and royal suites across three
            floors, featuring live housekeeping status, Margazhi &amp; weekend dynamic pricing in
            INR, and split GST corporate folios.
          </p>
          <div className="mt-8 pt-6 border-t border-white/15 grid grid-cols-3 gap-6">
            <div>
              <div className="font-mono-tabular text-xl font-semibold text-white">14 Days</div>
              <div className="text-xs text-slate-300 mt-1">Interactive Tape Chart</div>
            </div>
            <div>
              <div className="font-mono-tabular text-xl font-semibold text-white">₹3,500+</div>
              <div className="text-xs text-slate-300 mt-1">Dynamic INR &amp; GST Engine</div>
            </div>
            <div>
              <div className="font-mono-tabular text-xl font-semibold text-white">3 Roles</div>
              <div className="text-xs text-slate-300 mt-1">JWT Staff Access</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Surface */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-14 bg-white">
        <div className="w-full max-w-md mx-auto">
          <div className="lg:hidden mb-8">
            <div className="font-display text-lg font-semibold tracking-tight text-slate-900">
              Chola Grand Residency — Chennai
            </div>
            <div className="text-xs text-slate-500">Anna Salai, Chennai, Tamil Nadu</div>
          </div>

          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
              Staff Sign In
            </h2>
            <p className="mt-1.5 text-sm text-slate-500">
              Select a one-click staff role below or sign in with your Chola Grand credentials.
            </p>
          </div>

          {/* 3 One-Click Tamil Nadu Staff Demo Login Buttons */}
          <div className="mt-7">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-slate-700">One-Click Demo Login</span>
              <span className="text-xs text-slate-400">Instant JWT session</span>
            </div>
            <div className="space-y-2.5">
              {DEMO_ROLES.map(({ role, label, person, scope, icon: Icon }) => {
                const isLoading = loadingRole === role;
                return (
                  <button
                    key={role}
                    type="button"
                    disabled={loadingRole !== null || submitting}
                    onClick={() => handleDemoLogin(role)}
                    className="w-full text-left rounded-lg border border-slate-200 bg-white px-4 py-3 hover:border-slate-900 hover:bg-slate-50/70 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-60 cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700 group-hover:bg-slate-900 group-hover:text-white transition-colors">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <span className="whitespace-nowrap">{label}</span>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="font-normal text-slate-600 truncate">{person}</span>
                          </div>
                          <p className="text-xs text-slate-500 truncate mt-0.5">{scope}</p>
                        </div>
                      </div>
                      <span className="text-xs font-medium text-slate-700 group-hover:text-slate-900 flex items-center gap-1 whitespace-nowrap shrink-0">
                        {isLoading ? 'Signing in...' : 'Enter'}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative my-7">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-400">Or continue with credentials</span>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register Staff
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <Label htmlFor="staff-name">Full Name</Label>
                <Input
                  id="staff-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Vigneshwaran Natarajan"
                />
              </div>
            )}

            <div>
              <Label htmlFor="staff-email">Work Email</Label>
              <Input
                id="staff-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@cholagrand.in"
              />
            </div>

            <div>
              <Label htmlFor="staff-password">Password</Label>
              <Input
                id="staff-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
              />
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={submitting || loadingRole !== null}
              className="w-full"
            >
              <KeyRound className="w-4 h-4" />
              {submitting
                ? mode === 'login'
                  ? 'Authenticating...'
                  : 'Creating Account...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Front Desk Account'}
            </Button>
          </form>

          <p className="mt-6 text-xs text-slate-400">
            Chola Grand Residency · Anna Salai, Chennai, Tamil Nadu
          </p>
        </div>
      </div>
    </div>
  );
}
