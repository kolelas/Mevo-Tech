import React, { useState } from 'react';
import { ArrowLeft, KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { api } from '../../services/api';
import { StaffMember } from '../../types';
import { SponsoredAdCard } from '../SponsoredAdCard';

interface AdminAuthGateProps {
  setupRequired: boolean;
  configuredViaEnv: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (admin: StaffMember) => void;
  onExitToStorefront: () => void;
}

export function AdminAuthGate({
  setupRequired,
  configuredViaEnv,
  dark,
  onToggleTheme,
  onAuthenticated,
  onExitToStorefront,
}: AdminAuthGateProps) {
  const [name, setName] = useState('Mevo Executive Administrator');
  const [email, setEmail] = useState('admin@mevotech.co.za');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (setupRequired) {
      if (!email.trim() || !email.includes('@')) {
        setError('Please enter a valid administrator email address.');
        return;
      }
      if (password.trim().length < 8) {
        setError('Please choose an administrator password of at least 8 characters.');
        return;
      }
      if (password.trim() !== confirmPassword.trim()) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password.trim()) {
      setError('Please enter your administrator password or passcode.');
      return;
    }

    setLoading(true);
    try {
      const result = setupRequired
        ? await api.bootstrapAdminAccess({
            email: email.trim(),
            name: name.trim(),
            password: password.trim(),
          })
        : await api.loginAdmin({
            email: email.trim() || undefined,
            password: password.trim(),
          });
      onAuthenticated(result.admin);
    } catch (err: any) {
      setError(err?.message || 'Unable to verify administrator credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={dark ? 'mevo-admin dark-mode' : 'mevo-admin light-mode'}>
      <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 mevo-panel rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="text-4xl font-black italic bg-gradient-to-br from-fuchsia-600 via-violet-600 to-blue-500 bg-clip-text text-transparent">
                M
              </div>
              <div>
                <div className="text-lg font-black tracking-tight">MEVO TECH</div>
                <div className="text-[11px] mevo-muted">Admin Control Centre</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="mevo-button rounded-full px-3 py-1.5 text-xs font-semibold"
            >
              {dark ? '☼ White' : '☾ Dark'}
            </button>
          </div>

          <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 flex items-start gap-3">
            {setupRequired ? (
              <UserPlus className="text-violet-400 shrink-0 mt-0.5" size={20} />
            ) : (
              <ShieldCheck className="text-emerald-400 shrink-0 mt-0.5" size={20} />
            )}
            <div className="text-xs space-y-1">
              <div className="font-bold text-sm">
                {setupRequired ? 'First-Run Owner Setup' : 'Protected Staff Access'}
              </div>
              <p className="mevo-muted leading-relaxed">
                {setupRequired
                  ? 'No administrator password is active yet. Claim the primary Owner credential below to lock down the Admin Control Centre.'
                  : configuredViaEnv
                    ? 'Sign in with your administrator email and configured environment passcode, or an active staff account.'
                    : 'Sign in with your verified administrator email and password. Sessions remain in memory only.'}
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-3 text-xs font-medium text-rose-400"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {setupRequired && (
              <div>
                <label className="block text-xs font-semibold mb-1.5" htmlFor="admin-setup-name">
                  Owner Display Name
                </label>
                <input
                  id="admin-setup-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-violet-500"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1.5" htmlFor="admin-auth-email">
                Administrator Email
              </label>
              <input
                id="admin-auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@mevotech.co.za"
                required={setupRequired}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-violet-500"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1.5" htmlFor="admin-auth-password">
                {setupRequired ? 'Create Strong Password (min. 8 characters)' : 'Password or Passcode'}
              </label>
              <div className="relative">
                <input
                  id="admin-auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={setupRequired ? 'Minimum 8 characters' : 'Enter administrator password'}
                  required
                  autoComplete={setupRequired ? 'new-password' : 'current-password'}
                  className="w-full rounded-xl border px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-violet-500"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
                <KeyRound size={15} className="absolute right-3.5 top-3 mevo-muted pointer-events-none" />
              </div>
            </div>

            {setupRequired && (
              <div>
                <label className="block text-xs font-semibold mb-1.5" htmlFor="admin-setup-confirm">
                  Confirm Password
                </label>
                <input
                  id="admin-setup-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  required
                  autoComplete="new-password"
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-violet-500"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl py-3 px-4 text-sm font-bold text-white bg-gradient-to-r from-violet-700 via-purple-600 to-blue-600 hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <Lock size={16} />
              {loading
                ? 'Verifying...'
                : setupRequired
                  ? 'Claim Owner Access & Enter'
                  : 'Sign In to Control Centre'}
            </button>
          </form>

          <div className="pt-2 border-t flex items-center justify-between text-xs" style={{ borderColor: 'var(--line)' }}>
            <button
              type="button"
              onClick={onExitToStorefront}
              className="inline-flex items-center gap-1.5 font-semibold text-violet-400 hover:text-violet-300"
            >
              <ArrowLeft size={14} />
              Back to Storefront
            </button>
            <span className="mevo-muted">ZAR · Sandton Ops</span>
          </div>
          </div>

          <aside
            aria-label="Sponsored partner ad widget"
            className="lg:col-span-5 mevo-panel rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold">Partner Spotlight</span>
              <span className="mevo-muted">Sponsored Ad</span>
            </div>
            <SponsoredAdCard placement="admin_login_page" />
          </aside>
        </div>
      </div>
    </div>
  );
}
