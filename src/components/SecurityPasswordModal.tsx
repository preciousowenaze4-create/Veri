import { useEffect, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { parseJsonResponse } from '../utils/apiFetch';
import { isDeviceOffline, isOfflineNetworkError } from '../utils/network';
import { ensureSupabaseClient } from '../utils/supabase';

interface SecurityPasswordModalProps {
  open: boolean;
  userEmail: string;
  isRecoveryMode?: boolean;
  getAuthToken: () => Promise<string | null>;
  onSavingAuthSession?: (saving: boolean) => void;
  onDismiss: () => void;
  onSuccess: (message: string, updatedUser?: SupabaseUser | null) => void;
}

export function SecurityPasswordModal({
  open,
  userEmail,
  isRecoveryMode = false,
  getAuthToken,
  onSavingAuthSession,
  onDismiss,
  onSuccess,
}: SecurityPasswordModalProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirm(false);
    setError(null);
    setSaving(false);
  }, [open]);

  if (!open) return null;

  const passwordsMatch = password.length >= 6 && password === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password.length > 128) {
      setError('Password must be 128 characters or fewer.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Re-enter the second password carefully.');
      return;
    }
    if (isDeviceOffline()) {
      setError('You are offline — reconnect to save your security password.');
      return;
    }

    setSaving(true);
    onSavingAuthSession?.(true);
    try {
      const client = await ensureSupabaseClient();
      const token = await getAuthToken();
      let updatedUser: SupabaseUser | null = null;
      let savedViaServer = false;

      if (token) {
        const res = await fetch('/api/auth/link-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ password, confirmPassword }),
        });

        const data = await parseJsonResponse<{
          ok?: boolean;
          email?: string;
          user?: SupabaseUser | null;
          session?: { access_token: string; refresh_token: string } | null;
          error?: string;
          message?: string;
        }>(res);

        if (res.ok && data.ok) {
          savedViaServer = true;
          updatedUser = data.user || null;

          if (client) {
            if (data.session?.access_token && data.session?.refresh_token) {
              const { data: sessionRes } = await client.auth
                .setSession({
                  access_token: data.session.access_token,
                  refresh_token: data.session.refresh_token,
                })
                .catch(() => ({ data: { user: null } }));
              if (sessionRes?.user) {
                updatedUser = sessionRes.user;
              }
            } else {
              const resolvedEmail = (data.email || userEmail || '').trim().toLowerCase();
              if (resolvedEmail) {
                const { data: signInRes } = await client.auth
                  .signInWithPassword({ email: resolvedEmail, password })
                  .catch(() => ({ data: { user: null } }));
                if (signInRes?.user) {
                  updatedUser = signInRes.user;
                }
              }
            }
          }
        } else if (res.status >= 400 && res.status < 500 && data.error) {
          throw new Error(data.error);
        }
      }

      if (!savedViaServer) {
        if (!client) {
          throw new Error('Authentication client unavailable. Please try again.');
        }
        const { data: updateRes, error: updateErr } = await client.auth.updateUser({
          password,
          data: {
            has_app_password: true,
            password_set_at: new Date().toISOString(),
          },
        });
        if (updateErr) {
          throw new Error(updateErr.message || 'Could not save your password.');
        }
        if (updateRes?.user) {
          updatedUser = updateRes.user;
        }
      }

      onSuccess(
        isRecoveryMode
          ? 'New password saved! Your account is ready.'
          : 'Security password saved! You can now sign in with Google or Email + Password.',
        updatedUser
      );
    } catch (err) {
      setError(
        isOfflineNetworkError(err) || isDeviceOffline()
          ? 'You are offline — reconnect to save your password.'
          : err instanceof Error
            ? err.message
            : 'Unable to save security password right now.'
      );
    } finally {
      setSaving(false);
      onSavingAuthSession?.(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-password-title"
    >
      {/* Backdrop */}
      <div
        data-custom-backdrop="true"
        className="fixed inset-0 bg-black/80 backdrop-blur-xs transition-opacity"
        onClick={onDismiss}
      />

      {/* Red Security Modal Container */}
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border-2 border-rose-500/85 bg-[#FAF7F0] shadow-[0_24px_70px_rgba(225,29,72,0.38)] dark:bg-[#140E0F]">
        {/* Prominent Red Security Header */}
        <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-rose-700 via-rose-600 to-red-700 p-4 sm:p-5 text-white">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/30 bg-white/15 shadow-inner">
              <ShieldAlert className="h-6 w-6 text-white" />
            </div>
            <div className="min-w-0">
              <span className="inline-block rounded-md bg-black/25 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-100">
                Security Check
              </span>
              <h2
                id="security-password-title"
                className="mt-1 font-display text-base sm:text-lg font-extrabold leading-tight text-white"
              >
                {isRecoveryMode ? 'Create a New Password' : 'Set Your Login Password'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close security password prompt"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/20 text-white/90 hover:bg-black/35 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-4">
          <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs leading-relaxed text-rose-900 dark:text-rose-100">
            <p className="font-bold">
              {userEmail ? `Account: ${userEmail}` : 'Connected Google Account'}
            </p>
            <p className="mt-1 opacity-90">
              {isRecoveryMode
                ? 'Enter and confirm your new password below to finish securing your VeriBox account.'
                : 'You signed in with Google. Add a password for your email now so if you log out later, you can also sign in directly with your email and password on the same account.'}
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/45 bg-rose-500/15 p-3 text-xs font-semibold text-rose-800 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            <div>
              <label
                htmlFor="sec-new-password"
                className="mb-1 block text-xs font-bold text-[#4F4736] dark:text-[#FAF6EC]"
              >
                New Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-rose-500" />
                <input
                  id="sec-new-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password (min 6 characters)"
                  className="h-11 w-full rounded-xl border border-rose-500/40 bg-white pl-10 pr-11 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-rose-500 focus:outline-none dark:bg-[#0B0809] dark:text-[#FAF6EC]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6552] hover:bg-rose-500/10 dark:text-[#A89F8C]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="sec-confirm-password"
                className="mb-1 block text-xs font-bold text-[#4F4736] dark:text-[#FAF6EC]"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-rose-500" />
                <input
                  id="sec-confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password to confirm"
                  className="h-11 w-full rounded-xl border border-rose-500/40 bg-white pl-10 pr-11 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-rose-500 focus:outline-none dark:bg-[#0B0809] dark:text-[#FAF6EC]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6552] hover:bg-rose-500/10 dark:text-[#A89F8C]"
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {confirmPassword.length > 0 && (
                <p
                  className={`mt-1.5 flex items-center gap-1 text-[11px] font-bold ${
                    passwordsMatch
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {passwordsMatch ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Passwords match</span>
                    </>
                  ) : (
                    <span>
                      {password.length < 6
                        ? 'Password must be at least 6 characters'
                        : 'Passwords do not match yet'}
                    </span>
                  )}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="mt-1 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-rose-600/30 transition-all hover:from-rose-500 hover:to-red-500 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving Password...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Confirm &amp; Save Password</span>
                </>
              )}
            </button>
          </form>

          {!isRecoveryMode && (
            <button
              type="button"
              onClick={onDismiss}
              disabled={saving}
              className="inline-flex min-h-[42px] w-full items-center justify-center rounded-2xl border border-rose-500/40 px-4 py-2 text-xs font-extrabold text-rose-700 hover:bg-rose-500/10 cursor-pointer disabled:opacity-60 dark:text-rose-200"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
