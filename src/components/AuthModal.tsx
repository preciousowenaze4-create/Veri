import { useEffect, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RotateCw,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { UserModerationLockoutState } from '../types';
import { parseJsonResponse } from '../utils/apiFetch';
import { isDeviceOffline, isOfflineNetworkError } from '../utils/network';
import { ensureSupabaseClient } from '../utils/supabase';

const LAST_AUTH_EMAIL_KEY = 'veribox_last_auth_email_v1';

interface AuthModalProps {
  open: boolean;
  actionReason?: string | null;
  onClose: () => void;
  onAuthSuccess: (user: SupabaseUser, message: string) => void;
  onModerationBlocked?: (lockout: UserModerationLockoutState) => void;
}

type AuthTabMode = 'signin' | 'signup' | 'forgot';
type ForgotStep = 'request' | 'verify' | 'reset';

export function AuthModal({
  open,
  actionReason,
  onClose,
  onAuthSuccess,
  onModerationBlocked,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthTabMode>('signin');
  const [forgotStep, setForgotStep] = useState<ForgotStep>('request');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForgotShortcut, setShowForgotShortcut] = useState(false);

  // Forgot password state
  const [forgotPin, setForgotPin] = useState('');
  const [forgotChallengeToken, setForgotChallengeToken] = useState<string | null>(null);
  const [forgotResetToken, setForgotResetToken] = useState<string | null>(null);
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState<string | null>(null);
  const [forgotCooldown, setForgotCooldown] = useState(0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setShowForgotShortcut(false);
    setSubmitting(false);
    setGoogleLoading(false);
    setMode('signin');
    setForgotStep('request');
    setForgotPin('');
    setForgotChallengeToken(null);
    setForgotResetToken(null);
    setForgotMaskedEmail(null);
    setConfirmPassword('');
  }, [open]);

  useEffect(() => {
    if (forgotCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setForgotCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [forgotCooldown]);

  if (!open) return null;

  const getRedirectUrl = () => {
    const cleanPath = window.location.pathname || '/';
    return `${window.location.origin}${cleanPath}`;
  };

  const openForgotPasswordMode = (prefillEmail?: string) => {
    if (prefillEmail) {
      setEmail(prefillEmail);
    }
    setMode('forgot');
    setForgotStep('request');
    setForgotPin('');
    setForgotChallengeToken(null);
    setForgotResetToken(null);
    setForgotMaskedEmail(null);
    setPassword('');
    setConfirmPassword('');
    setError(null);
    setNotice(null);
    setShowForgotShortcut(false);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    setShowForgotShortcut(false);
    setGoogleLoading(true);
    try {
      const typedEmail = email.trim().toLowerCase();
      if (typedEmail && typedEmail.includes('@')) {
        try {
          localStorage.setItem(LAST_AUTH_EMAIL_KEY, typedEmail);
        } catch {
          // non-blocking
        }
      }
      const client = await ensureSupabaseClient();
      if (!client) {
        throw new Error(
          'Authentication is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment variables.'
        );
      }

      const { error: oauthErr } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getRedirectUrl(),
          queryParams: {
            prompt: 'select_account',
          },
        },
      });

      if (oauthErr) {
        throw new Error(oauthErr.message);
      }
    } catch (err) {
      setError(
        isOfflineNetworkError(err) || isDeviceOffline()
          ? 'You are offline — reconnect to continue.'
          : err instanceof Error
            ? err.message
            : 'Unable to start Google sign in.'
      );
      setGoogleLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setShowForgotShortcut(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (isDeviceOffline()) {
      setError('You are offline — reconnect to sign in.');
      return;
    }
    setSubmitting(true);
    try {
      const client = await ensureSupabaseClient();
      if (!client) {
        throw new Error(
          'Authentication is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment variables.'
        );
      }

      const cleanEmailLower = trimmedEmail.toLowerCase();

      if (mode === 'signin') {
        try {
          localStorage.setItem(LAST_AUTH_EMAIL_KEY, cleanEmailLower);
        } catch {
          // non-blocking
        }

        const { data, error: signInErr } = await client.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInErr) {
          // Check moderation lockout first
          try {
            const modRes = await fetch(
              `/api/auth/moderation-status?email=${encodeURIComponent(cleanEmailLower)}`,
              { cache: 'no-store', signal: AbortSignal.timeout(6500) }
            );
            if (modRes.ok) {
              const modData = await parseJsonResponse<UserModerationLockoutState>(modRes);
              if (modData?.blocked && modData.status !== 'restricted') {
                onModerationBlocked?.({
                  ...modData,
                  email: modData.email || cleanEmailLower,
                });
                onClose();
                return;
              }
            }
          } catch {
            // Fall back to regular error reporting
          }

          if (/invalid login credentials/i.test(signInErr.message)) {
            setShowForgotShortcut(true);
            throw new Error(
              'Incorrect email or password. If you created this account with Google, tap Continue with Google or use Forgot Password to set a password.'
            );
          }
          throw new Error(signInErr.message);
        }
        if (data.user) {
          onAuthSuccess(data.user, 'Signed in successfully!');
        }
      } else {
        // Prevent duplicate account registration if this email already exists (via Google or Email/Password)
        try {
          const preCheckRes = await fetch('/api/auth/check-signup-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: cleanEmailLower }),
            signal: AbortSignal.timeout(6500),
          });
          if (preCheckRes.ok) {
            const preCheck = await parseJsonResponse<{ exists?: boolean; authProvider?: string | null }>(
              preCheckRes
            );
            if (preCheck.exists) {
              setShowForgotShortcut(true);
              setError(
                preCheck.authProvider === 'google'
                  ? 'This email is already registered with Google. Tap Continue with Google above, or use Forgot Password to set a password for this account.'
                  : 'This email is already registered. Sign in with your password or use Forgot Password to reset it.'
              );
              return;
            }
          }
        } catch {
          // Proceed to Supabase check if pre-check network request couldn't complete
        }

        const cleanName = fullName.trim();
        const { data, error: signUpErr } = await client.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: getRedirectUrl(),
            data: {
              ...(cleanName ? { full_name: cleanName } : {}),
              has_app_password: true,
              password_set_at: new Date().toISOString(),
            },
          },
        });
        if (signUpErr) {
          if (/already registered|already exists/i.test(signUpErr.message)) {
            setShowForgotShortcut(true);
            throw new Error(
              'This email is already registered. Sign in with Google or use Forgot Password to set/reset your password.'
            );
          }
          throw new Error(signUpErr.message);
        }

        // Supabase returns identities: [] without an error when email is already registered
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setShowForgotShortcut(true);
          setError(
            'This email is already registered (via Google or Email). Sign in with Google above or use Forgot Password instead of creating a duplicate account.'
          );
          return;
        }

        if (data.session && data.user) {
          onAuthSuccess(data.user, 'Account created! Welcome to VeriBox.');
        } else if (data.user) {
          setNotice(
            `Confirmation link sent to ${trimmedEmail}. Please verify your email, then sign in.`
          );
          setMode('signin');
        }
      }
    } catch (err) {
      setError(
        isOfflineNetworkError(err) || isDeviceOffline()
          ? 'You are offline — reconnect to continue.'
          : err instanceof Error
            ? err.message
            : 'Authentication failed. Please check your details.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestForgotCode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter the email address for your VeriBox account.');
      return;
    }
    if (isDeviceOffline()) {
      setError('You are offline — reconnect to send a password reset code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/forgot-password/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });

      const data = await parseJsonResponse<{
        ok?: boolean;
        challengeToken?: string;
        maskedEmail?: string;
        cooldownSeconds?: number;
        fallbackToSupabase?: boolean;
        error?: string;
      }>(res);

      if (res.ok && data.ok && data.challengeToken) {
        setForgotChallengeToken(data.challengeToken);
        setForgotMaskedEmail(data.maskedEmail || cleanEmail);
        setForgotCooldown(data.cooldownSeconds || 25);
        setForgotPin('');
        setForgotStep('verify');
        setNotice(`6-digit reset code sent to ${data.maskedEmail || cleanEmail}.`);
        return;
      }

      if (data.fallbackToSupabase) {
        const client = await ensureSupabaseClient();
        if (client) {
          const { error: resetErr } = await client.auth.resetPasswordForEmail(cleanEmail, {
            redirectTo: getRedirectUrl(),
          });
          if (!resetErr) {
            setNotice(
              `Password reset link sent to ${cleanEmail}. Open that link in your email to choose your new password.`
            );
            return;
          }
          throw new Error(resetErr.message);
        }
      }

      throw new Error(data.error || 'Could not send reset code.');
    } catch (err) {
      setError(
        isOfflineNetworkError(err) || isDeviceOffline()
          ? 'You are offline — reconnect to continue.'
          : err instanceof Error
            ? err.message
            : 'Could not send password reset code.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyForgotPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = forgotPin.replace(/\D/g, '').slice(0, 6);
    if (!forgotChallengeToken || cleanPin.length !== 6) {
      setError('Enter the 6-digit verification code from your email.');
      return;
    }
    if (isDeviceOffline()) {
      setError('You are offline — reconnect to verify your code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/forgot-password/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          challengeToken: forgotChallengeToken,
          pin: cleanPin,
        }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        resetToken?: string;
        error?: string;
      }>(res);

      if (!res.ok || !data.ok || !data.resetToken) {
        throw new Error(data.error || 'Incorrect verification code.');
      }

      setForgotResetToken(data.resetToken);
      setPassword('');
      setConfirmPassword('');
      setForgotStep('reset');
      setNotice('Code verified! Set your new password below.');
    } catch (err) {
      setError(
        isOfflineNetworkError(err) || isDeviceOffline()
          ? 'You are offline — reconnect to verify your code.'
          : err instanceof Error
            ? err.message
            : 'Verification failed.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!forgotResetToken) {
      setError('Reset verification expired. Request a new code.');
      setForgotStep('request');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (isDeviceOffline()) {
      setError('You are offline — reconnect to save your new password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/forgot-password/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          resetToken: forgotResetToken,
          newPassword: password,
          confirmPassword,
        }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        error?: string;
      }>(res);

      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not update password.');
      }

      const client = await ensureSupabaseClient();
      if (client) {
        try {
          localStorage.setItem(LAST_AUTH_EMAIL_KEY, cleanEmail);
        } catch {
          // non-blocking
        }
        const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (!signInErr && signInData?.user) {
          onAuthSuccess(signInData.user, 'Password saved and signed in!');
          return;
        }
      }

      setMode('signin');
      setForgotStep('request');
      setPassword('');
      setConfirmPassword('');
      setNotice('Password saved! Sign in now with your email and new password.');
    } catch (err) {
      setError(
        isOfflineNetworkError(err) || isDeviceOffline()
          ? 'You are offline — reconnect to save your password.'
          : err instanceof Error
            ? err.message
            : 'Unable to update password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      {/* Backdrop */}
      <div
        data-custom-backdrop="true"
        className="fixed inset-0 bg-black/75 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Modal Container */}
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-[#D4AF37]/50 bg-[#FAF7F0] shadow-2xl dark:bg-[#14120D]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D4AF37]/20 p-4 sm:p-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-[#D4AF37] bg-[#14120D] shadow-md shadow-[#D4AF37]/20">
              <img
                src="/pwa-192x192.png"
                alt="VeriBox"
                className="h-full w-full object-cover scale-105"
              />
            </div>
            <div className="min-w-0">
              <h2
                id="auth-modal-title"
                className="font-display text-lg font-extrabold text-[#1A160D] truncate dark:text-[#FAF6EC]"
              >
                {mode === 'forgot'
                  ? 'Reset / Set Password'
                  : mode === 'signin'
                    ? 'Sign In to VeriBox'
                    : 'Create VeriBox Account'}
              </h2>
              <p className="text-xs text-[#6E6552] truncate dark:text-[#A89F8C]">
                {mode === 'forgot'
                  ? 'Connects both Google Sign-In & Email login on one account'
                  : actionReason || 'Access temp emails, OTP numbers, wallet & images'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#6E6552] hover:bg-[#D4AF37]/15 dark:text-[#A89F8C] dark:hover:bg-[#D4AF37]/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[82vh] overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* Prominent Continue with Google */}
          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={googleLoading || submitting}
            className="flex min-h-[50px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-[#D4AF37]/60 bg-[#FAF7F0] px-4 py-2.5 text-sm font-extrabold text-[#1A160D] shadow-sm transition-all hover:border-[#D4AF37] hover:bg-white hover:shadow-md active:scale-[0.98] disabled:opacity-60 cursor-pointer dark:bg-[#0B0A07] dark:text-[#FAF6EC] dark:hover:bg-[#19160F]"
          >
            {googleLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
                <span>Connecting to Google...</span>
              </>
            ) : (
              <>
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>

          {/* Divider */}
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-[#D4AF37]/20" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#8A7F6A] dark:text-[#A89F8C]">
              or continue with email
            </span>
            <div className="h-px flex-1 bg-[#D4AF37]/20" />
          </div>

          {mode !== 'forgot' ? (
            <>
              {/* Sign In / Sign Up Tabs */}
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-1 dark:bg-[#0B0A07]">
                <button
                  type="button"
                  data-selected={mode === 'signin' ? 'true' : undefined}
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setShowForgotShortcut(false);
                  }}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-[#D4AF37] text-[#0A0906] shadow-sm'
                      : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#A89F8C] dark:hover:text-[#FAF6EC]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  data-selected={mode === 'signup' ? 'true' : undefined}
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                    setShowForgotShortcut(false);
                  }}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-[#D4AF37] text-[#0A0906] shadow-sm'
                      : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#A89F8C] dark:hover:text-[#FAF6EC]'
                  }`}
                >
                  Sign Up
                </button>
              </div>

              {error && (
                <div className="space-y-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs font-medium text-rose-700 dark:text-rose-200">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
                    <span>{error}</span>
                  </div>
                  {showForgotShortcut && (
                    <button
                      type="button"
                      onClick={() => openForgotPasswordMode(email.trim())}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-extrabold text-rose-700 hover:bg-rose-500/25 cursor-pointer dark:text-rose-200"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Use Forgot Password to Set / Reset Password</span>
                    </button>
                  )}
                </div>
              )}

              {notice && (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
                  <span>{notice}</span>
                </div>
              )}

              {/* Email & Password Form */}
              <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3.5">
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="mb-1 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                    >
                      Full Name (optional)
                    </label>
                    <div className="relative">
                      <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                      <input
                        id="auth-fullname"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Your name"
                        className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-10 pr-3.5 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="mb-1 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-10 pr-3.5 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => openForgotPasswordMode(email.trim())}
                      className="text-xs font-extrabold text-[#9A6F09] hover:underline cursor-pointer dark:text-[#F5D77A]"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signin' ? 'Enter your password' : 'At least 6 characters'}
                      className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-10 pr-11 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || googleLoading}
                  className="mt-1 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0A0906] shadow-lg shadow-[#D4AF37]/25 transition-all hover:bg-[#E5C150] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{mode === 'signin' ? 'Signing In...' : 'Creating Account...'}</span>
                    </>
                  ) : (
                    <>
                      <span>{mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setNotice(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#8A6208] hover:underline cursor-pointer dark:text-[#F5D77A]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to Sign In</span>
                </button>
                <span className="text-[11px] font-bold text-[#8A7F6A] dark:text-[#A89F8C]">
                  {forgotStep === 'request'
                    ? 'Step 1 of 3'
                    : forgotStep === 'verify'
                      ? 'Step 2 of 3'
                      : 'Step 3 of 3'}
                </span>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs font-medium text-rose-700 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
                  <span>{notice}</span>
                </div>
              )}

              {forgotStep === 'request' && (
                <form onSubmit={(e) => void handleRequestForgotCode(e)} className="space-y-3.5">
                  <p className="text-xs leading-relaxed text-[#6E6552] dark:text-[#A89F8C]">
                    Enter your account email (even if you registered with Google). We will send a 6-digit verification code so you can set or reset your password on this same account.
                  </p>
                  <div>
                    <label
                      htmlFor="forgot-email"
                      className="mb-1 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                    >
                      Account Email Address
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                      <input
                        id="forgot-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-10 pr-3.5 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googleLoading}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0A0906] shadow-lg shadow-[#D4AF37]/25 transition-all hover:bg-[#E5C150] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Sending 6-Digit Code...</span>
                      </>
                    ) : (
                      <>
                        <KeyRound className="h-4 w-4" />
                        <span>Send Reset Code</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {forgotStep === 'verify' && (
                <form onSubmit={(e) => void handleVerifyForgotPin(e)} className="space-y-3.5">
                  <p className="text-xs leading-relaxed text-[#6E6552] dark:text-[#A89F8C]">
                    Enter the 6-digit code sent to{' '}
                    <strong className="text-[#1A160D] dark:text-[#FAF6EC]">
                      {forgotMaskedEmail || email}
                    </strong>
                    .
                  </p>
                  <div>
                    <label
                      htmlFor="forgot-code-pin"
                      className="mb-1 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                    >
                      6-Digit Verification Code
                    </label>
                    <input
                      id="forgot-code-pin"
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      value={forgotPin}
                      onChange={(e) => setForgotPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="h-12 w-full rounded-xl border border-[#D4AF37]/45 bg-[#FAF7F0] px-4 text-center font-mono text-xl font-black tracking-[0.35em] text-[#1A160D] placeholder:tracking-normal placeholder:font-sans placeholder:text-sm focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#F5D77A]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || forgotPin.length !== 6}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0A0906] shadow-lg shadow-[#D4AF37]/25 transition-all hover:bg-[#E5C150] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Verifying Code...</span>
                      </>
                    ) : (
                      <>
                        <span>Verify Code</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => setForgotStep('request')}
                      className="font-semibold text-[#6E6552] hover:underline cursor-pointer dark:text-[#A89F8C]"
                    >
                      Change email
                    </button>
                    <button
                      type="button"
                      disabled={forgotCooldown > 0 || submitting}
                      onClick={() => void handleRequestForgotCode()}
                      className="inline-flex items-center gap-1 font-bold text-[#8A6208] hover:underline disabled:opacity-50 cursor-pointer dark:text-[#F5D77A]"
                    >
                      <RotateCw className={`h-3 w-3 ${submitting ? 'animate-spin' : ''}`} />
                      <span>
                        {forgotCooldown > 0 ? `Resend in ${forgotCooldown}s` : 'Resend code'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {forgotStep === 'reset' && (
                <form onSubmit={(e) => void handleCompleteForgotReset(e)} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="forgot-new-pw"
                      className="mb-1 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                      <input
                        id="forgot-new-pw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-10 pr-11 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="forgot-confirm-pw"
                      className="mb-1 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                    >
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                      <input
                        id="forgot-confirm-pw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-10 pr-3.5 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0A0906] shadow-lg shadow-[#D4AF37]/25 transition-all hover:bg-[#E5C150] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Saving Password...</span>
                      </>
                    ) : (
                      <>
                        <span>Save Password &amp; Sign In</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="flex items-center justify-center gap-1.5 pt-1 text-[11px] font-medium text-[#8A7F6A] dark:text-[#A89F8C]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#D4AF37]" />
            <span>Secured with Supabase Authentication</span>
          </div>
        </div>
      </div>
    </div>
  );
}
