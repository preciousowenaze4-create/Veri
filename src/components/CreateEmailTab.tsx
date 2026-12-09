import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Dices,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RotateCw,
  Shield,
  ShieldCheck,
  Sparkles,
  User,
  Wallet,
  X,
} from 'lucide-react';
import type { AccountMode, EmailSuggestionOption, TempEmailAccount } from '../types';
import { parseJsonResponse } from '../utils/apiFetch';
import { isDeviceOffline, isOfflineNetworkError } from '../utils/network';
import {
  CUSTOM_EMAIL_DOMAIN,
  evaluateIdentityTrust,
  generateCustomDomainSuggestions,
  getRandomRealisticPair,
  normalizeCustomUsername,
} from '../utils/directEmailFallback';
import { ensureSupabaseClient, getActiveSupabaseClient } from '../utils/supabase';

interface CreateEmailTabProps {
  emailDomain?: string;
  isOwnerAdmin?: boolean;
  isAuthenticated?: boolean;
  emailPassUnlocked?: boolean;
  emailPassDaysLeft?: number;
  emailPassExpired?: boolean;
  onOpenEmailPass?: () => void;
  onRequireAuth?: (reason?: string) => void;
  walletBalance?: number;
  walletUserId?: string;
  onWalletBalanceChange?: (nextBalance: number) => void;
  onOpenDeposit?: () => void;
  savedEmails: TempEmailAccount[];
  deletedEmails?: TempEmailAccount[];
  onComplete: (account: TempEmailAccount) => void;
  onSelectExisting: (account: TempEmailAccount) => void;
  onCancel: () => void;
  onShowToast: (msg: string) => void;
}

type BrowserScreen =
  | 'signin'
  | 'signin-password'
  | 'forgot-pin'
  | 'forgot-reset'
  | 'name'
  | 'birthdate'
  | 'choose'
  | 'password'
  | 'terms';

const MONTH_OPTIONS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const GENDER_OPTIONS = ['Rather not say', 'Female', 'Male', 'Custom'];

function modeLabel(mode: AccountMode): string {
  if (mode === 'business') return 'For work or business';
  if (mode === 'privacy') return 'High-privacy stealth';
  return 'For my personal use';
}

export function CreateEmailTab({
  emailDomain = CUSTOM_EMAIL_DOMAIN,
  isOwnerAdmin = false,
  isAuthenticated = true,
  emailPassUnlocked = false,
  emailPassDaysLeft = 0,
  emailPassExpired = false,
  onOpenEmailPass,
  onRequireAuth,
  walletBalance = 0,
  walletUserId = 'default-wallet',
  onWalletBalanceChange,
  onOpenDeposit: _onOpenDeposit,
  savedEmails,
  deletedEmails = [],
  onComplete,
  onSelectExisting,
  onCancel,
  onShowToast,
}: CreateEmailTabProps) {
  const activeDomain =
    (emailDomain || CUSTOM_EMAIL_DOMAIN).trim().toLowerCase().replace(/^@+/, '') ||
    CUSTOM_EMAIL_DOMAIN;

  // Navigation State
  const [inBrowser, setInBrowser] = useState(false);
  const [screen, setScreen] = useState<BrowserScreen>('signin');
  const [isBrowserLoading, setIsBrowserLoading] = useState(false);
  const [browserProgress, setBrowserProgress] = useState(0);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);

  // Form State
  const [accountMode, setAccountMode] = useState<AccountMode>('personal');
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [usernameInput, setUsernameInput] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');

  // Existing Email Login / Recovery State
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [verifyingLogin, setVerifyingLogin] = useState(false);

  // Forgot Password (4-digit Resend PIN -> Reset Password -> Auto Sign In)
  const [forgotSendingPin, setForgotSendingPin] = useState(false);
  const [forgotChallengeId, setForgotChallengeId] = useState('');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotPin, setForgotPin] = useState('');
  const [forgotCooldown, setForgotCooldown] = useState(0);
  const [forgotVerifyingPin, setForgotVerifyingPin] = useState(false);
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');
  const [showNewResetPassword, setShowNewResetPassword] = useState(false);
  const [savingNewPassword, setSavingNewPassword] = useState(false);
  const pinBoxRefs = useRef<Array<HTMLInputElement | null>>([null, null, null, null]);

  // Birthday & Profile
  const [birthMonth, setBirthMonth] = useState('December');
  const [birthDay, setBirthDay] = useState('18');
  const [birthYear, setBirthYear] = useState('2000');
  const [gender, setGender] = useState('Rather not say');

  // Password for new account
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Email Choices & Pass Status Tracking
  const [options, setOptions] = useState<EmailSuggestionOption[]>([]);
  const [selectedOption, setSelectedOption] = useState<EmailSuggestionOption | null>(null);
  const [customUsername, setCustomUsername] = useState('');
  const [checkingCustom, setCheckingCustom] = useState(false);
  const [customStatus, setCustomStatus] = useState<{
    available: boolean;
    address: string;
    message: string;
    suggestedAlternative?: string;
  } | null>(null);
  const [checkingStepBalance, setCheckingStepBalance] = useState(false);
  const [liveServerBalance, setLiveServerBalance] = useState<number | null>(null);

  // Real-time Cloudflare / Domain DNS Trust
  const [domainDnsTrust, setDomainDnsTrust] = useState<{
    allDnsConfigured: boolean;
    verifiedCount: number;
    records?: { mx: boolean; spf: boolean; dkim: boolean; dmarc: boolean };
    trustScore: number;
  } | null>(null);

  // Terms Checkboxes & Scroll Gate (Starts false; requires scroll to bottom + all 3 ticks)
  const [agreeSpamShield, setAgreeSpamShield] = useState(false);
  const [agreeOtpExtract, setAgreeOtpExtract] = useState(false);
  const [agreeEncryption, setAgreeEncryption] = useState(false);
  const [hasScrolledTermsToBottom, setHasScrolledTermsToBottom] = useState(false);
  const termsBoxRef = useRef<HTMLDivElement | null>(null);

  // Error & Submission
  const [error, setError] = useState<string | null>(null);
  const [creatingFinal, setCreatingFinal] = useState(false);

  const effectiveBalance =
    typeof liveServerBalance === 'number' ? liveServerBalance : walletBalance;

  useEffect(() => {
    setLiveServerBalance(walletBalance);
  }, [walletBalance]);

  const fetchAuthenticatedBalance = async (): Promise<{
    balance: number | null;
    supabasePersisted: boolean;
  }> => {
    const sbClient = getActiveSupabaseClient() || (await ensureSupabaseClient());
    let sbToken: string | undefined;
    if (sbClient) {
      try {
        const { data: sessionData } = await sbClient.auth.getSession();
        sbToken = sessionData.session?.access_token;
      } catch {
        // Non-blocking
      }
    }
    const headers: Record<string, string> = {};
    if (sbToken) {
      headers.Authorization = `Bearer ${sbToken}`;
    }
    const res = await fetch(
      `/api/wallet/balance?userId=${encodeURIComponent(walletUserId)}`,
      { headers, cache: 'no-store' }
    );
    if (!res.ok) {
      return { balance: null, supabasePersisted: false };
    }
    const data = await parseJsonResponse<{
      balance?: number | null;
      supabasePersisted?: boolean;
    }>(res);
    return {
      balance: typeof data.balance === 'number' ? data.balance : null,
      supabasePersisted: Boolean(data.supabasePersisted),
    };
  };

  useEffect(() => {
    if (forgotCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setForgotCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [forgotCooldown]);

  useEffect(() => {
    if (inBrowser && screen === 'forgot-pin' && !isBrowserLoading) {
      const t = window.setTimeout(() => {
        pinBoxRefs.current[0]?.focus();
      }, 60);
      return () => window.clearTimeout(t);
    }
  }, [inBrowser, screen, isBrowserLoading]);

  const getSupabaseBearerToken = async (): Promise<string | undefined> => {
    const sbClient = getActiveSupabaseClient() || (await ensureSupabaseClient());
    if (!sbClient) return undefined;
    try {
      const { data: sessionData } = await sbClient.auth.getSession();
      return sessionData.session?.access_token;
    } catch {
      return undefined;
    }
  };

  useEffect(() => {
    if (!inBrowser || screen !== 'choose' || !isAuthenticated) return;
    let active = true;
    void fetchAuthenticatedBalance()
      .then((data) => {
        if (!active || typeof data.balance !== 'number') return;
        // Never overwrite a valid positive wallet balance with 0 unless Supabase explicitly persisted a row
        if (data.supabasePersisted || data.balance > 0) {
          setLiveServerBalance(data.balance);
          onWalletBalanceChange?.(data.balance);
        }
      })
      .catch(() => {
        // Keep current balance
      });
    return () => {
      active = false;
    };
  }, [inBrowser, screen, isAuthenticated, walletUserId, onWalletBalanceChange]);

  // Trigger smooth browser page loading
  const navigateBrowserTo = (
    nextScreen: BrowserScreen,
    delayMs = 360,
    statusText?: string
  ) => {
    setError(null);
    setCreateMenuOpen(false);
    setLoadingMessage(statusText || null);
    setIsBrowserLoading(true);
    setBrowserProgress(35);
    const pTimer = setTimeout(() => setBrowserProgress(85), 160);

    if (nextScreen === 'terms') {
      setAgreeSpamShield(false);
      setAgreeOtpExtract(false);
      setAgreeEncryption(false);
      setHasScrolledTermsToBottom(false);
    }

    setTimeout(() => {
      clearTimeout(pTimer);
      setBrowserProgress(100);
      setScreen(nextScreen);
      setError(null);
      setIsBrowserLoading(false);
      setLoadingMessage(null);
      setTimeout(() => setBrowserProgress(0), 200);
    }, delayMs);
  };

  useEffect(() => {
    if (screen !== 'choose' || isDeviceOffline()) return;
    let active = true;
    void fetch('/api/email/domain-trust', { cache: 'default' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setDomainDnsTrust(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [screen]);

  useEffect(() => {
    if (screen !== 'terms') return;
    const t = window.setTimeout(() => {
      const el = termsBoxRef.current;
      if (el && el.scrollHeight <= el.clientHeight + 4) {
        setHasScrolledTermsToBottom(true);
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [screen]);

  const handleLaunchBrowser = () => {
    if (!isAuthenticated) {
      onRequireAuth?.('Sign in to create or recover a private VeriBox email');
      return;
    }
    setInBrowser(true);
    navigateBrowserTo('signin', 280);
  };

  const handleCloseBrowser = () => {
    setInBrowser(false);
    setScreen('signin');
    setCreateMenuOpen(false);
    setLoadingMessage(null);
    setError(null);
  };

  // STEP 1A: Sign in Screen -> Next (ONLY for logging into / recovering an existing @veribox.name.ng email)
  const handleSignInNext = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const rawQuery = usernameInput.trim().toLowerCase();
    if (!rawQuery) return;

    let query = rawQuery;
    if (!query.includes('@')) {
      const norm = normalizeCustomUsername(query);
      if (!norm || norm.length < 3) {
        setError(
          `Enter your @${activeDomain} email (e.g. name@${activeDomain}) to sign in, or choose an option under Create account below.`
        );
        return;
      }
      query = `${norm}@${activeDomain}`;
    } else {
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(query)) {
        setError(
          `Enter a valid @${activeDomain} email address to sign in, or choose an option under Create account below.`
        );
        return;
      }
      if (!query.endsWith(`@${activeDomain}`)) {
        setError(
          `Only @${activeDomain} mailboxes are supported here. Enter your @${activeDomain} address or create a new one below.`
        );
        return;
      }
    }

    setIsBrowserLoading(true);
    setBrowserProgress(45);
    setLoadingMessage(`Checking ${activeDomain} directory...`);

    try {
      const localMatch =
        savedEmails.find((a) => a.address.toLowerCase() === query) ||
        deletedEmails.find((a) => a.address.toLowerCase() === query) ||
        null;

      let existsOnServer = false;
      try {
        const res = await fetch('/api/email/check-exists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: query }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const data = await parseJsonResponse<{ exists?: boolean }>(res);
          existsOnServer = Boolean(data.exists);
        }
      } catch {
        // Fall back to local cache check
      }

      if (!localMatch && !existsOnServer) {
        setError(
          `No mailbox found for ${query}. Check the spelling or choose an option under Create account below.`
        );
        return;
      }

      setRecoveryEmail(localMatch?.address || query);
      setRecoveryPassword('');
      setShowRecoveryPassword(false);
      setBrowserProgress(100);
      setScreen('signin-password');
    } finally {
      setIsBrowserLoading(false);
      setLoadingMessage(null);
      setTimeout(() => setBrowserProgress(0), 200);
    }
  };

  // STEP 1B: Selecting Personal / Business / Privacy requires an active Email Creator Pass (or Owner)
  const handleSelectAccountModeAndStart = (mode: AccountMode) => {
    setCreateMenuOpen(false);
    setError(null);
    if (!isOwnerAdmin && !emailPassUnlocked) {
      onShowToast('Unlock your Custom Email Pass ($8–$54) to create a new custom mailbox.');
      onOpenEmailPass?.();
      return;
    }
    setAccountMode(mode);
    const label =
      mode === 'business'
        ? 'Loading business email setup...'
        : mode === 'privacy'
          ? 'Loading high-privacy stealth setup...'
          : 'Loading personal email setup...';
    navigateBrowserTo('name', 420, label);
  };

  // STEP 1D: First Name & Second Name -> Next (Proceeds to Birthday & Age)
  const handleNameNext = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanFirst = firstName.trim();
    if (cleanFirst.length < 2) {
      setError('Please enter your first name (at least 2 letters).');
      return;
    }
    navigateBrowserTo('birthdate', 320);
  };

  // STEP 1C: Verify password to sign in / recover an existing or deleted email
  const handleVerifyRecoverySignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const enteredPass = recoveryPassword.trim();
    if (!enteredPass) {
      setError('Please enter the password for this email account.');
      return;
    }

    const cleanAddr = recoveryEmail.trim().toLowerCase();
    const localMatch =
      savedEmails.find((a) => a.address.toLowerCase() === cleanAddr) ||
      deletedEmails.find((a) => a.address.toLowerCase() === cleanAddr) ||
      null;

    setVerifyingLogin(true);
    setIsBrowserLoading(true);
    setBrowserProgress(55);

    try {
      // Check server login / @veribox.name.ng mailbox registry
      try {
        const res = await fetch('/api/email/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            address: cleanAddr,
            password: enteredPass,
            userId: walletUserId,
          }),
          signal: AbortSignal.timeout(7000),
        });
        const data = await parseJsonResponse<{
          token?: string;
          id?: string;
          address?: string;
          provider?: TempEmailAccount['provider'];
          domain?: string;
          createdAt?: string;
          accountMode?: AccountMode;
          displayName?: string;
          error?: string;
        }>(res);

        if (res.ok && data.token) {
          setBrowserProgress(100);
          const restored: TempEmailAccount = {
            id: data.id || localMatch?.id || data.token,
            address: data.address || localMatch?.address || cleanAddr,
            password: enteredPass,
            token: data.token,
            provider: 'veribox',
            domain: data.domain || localMatch?.domain || activeDomain,
            createdAt: data.createdAt || localMatch?.createdAt || new Date().toISOString(),
            accountMode: data.accountMode || localMatch?.accountMode,
            displayName: data.displayName || localMatch?.displayName,
          };
          onShowToast(`Signed into ${restored.address}`);
          onSelectExisting(restored);
          return;
        }

        if (res.status === 401) {
          // If local match exists with password, double-check strictly before rejecting
          if (localMatch && localMatch.password && localMatch.password === enteredPass) {
            setBrowserProgress(100);
            onShowToast(`Recovered ${localMatch.address}`);
            onSelectExisting(localMatch);
            return;
          }
          setError(data.error || 'Incorrect password for this email address.');
          return;
        }
      } catch {
        // Fallback to local vault verification below
      }

      if (localMatch) {
        if (localMatch.password && localMatch.password !== enteredPass) {
          setError('Incorrect password for this email address.');
          return;
        }
        if (!localMatch.password) {
          setError(
            'This email was instant-generated without a password. Create a custom email to protect it with a password.'
          );
          return;
        }
        setBrowserProgress(100);
        onShowToast(`Recovered ${localMatch.address}`);
        onSelectExisting(localMatch);
        return;
      }

      setError('Could not verify password for this email. Check your credentials and try again.');
    } finally {
      setVerifyingLogin(false);
      setIsBrowserLoading(false);
      setTimeout(() => setBrowserProgress(0), 200);
    }
  };

  // STEP 1C-FORGOT (1): Request 4-digit verification code via Resend
  const handleStartForgotPassword = async (isResend = false) => {
    const cleanAddr = recoveryEmail.trim().toLowerCase();
    if (!cleanAddr || forgotSendingPin) return;
    if (isDeviceOffline()) {
      const offlineMsg = 'You are offline — reconnect to send a verification code.';
      setError(offlineMsg);
      onShowToast(offlineMsg);
      return;
    }
    setError(null);
    setForgotSendingPin(true);
    setIsBrowserLoading(true);
    setBrowserProgress(45);
    setLoadingMessage(isResend ? 'Resending 4-digit code...' : 'Sending 4-digit verification code...');

    try {
      const sbToken = await getSupabaseBearerToken();
      if (!sbToken) {
        onRequireAuth?.('Sign in to your VeriBox account to receive a password reset code');
        setError('Sign in to your VeriBox account first to reset this mailbox password.');
        return;
      }

      const res = await fetch('/api/email/forgot-password/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sbToken}`,
        },
        body: JSON.stringify({ address: cleanAddr }),
        signal: AbortSignal.timeout(12000),
      });

      const data = await parseJsonResponse<{
        ok?: boolean;
        challengeId?: string;
        maskedEmail?: string;
        cooldownSeconds?: number;
        retryAfterSec?: number;
        error?: string;
      }>(res);

      if (!res.ok || !data.ok || !data.challengeId) {
        if (typeof data.retryAfterSec === 'number') {
          setForgotCooldown(data.retryAfterSec);
        }
        setError(data.error || 'Could not send 4-digit reset code.');
        return;
      }

      setForgotChallengeId(data.challengeId);
      setForgotMaskedEmail(data.maskedEmail || '');
      setForgotPin('');
      setForgotResetToken('');
      setForgotCooldown(data.cooldownSeconds || 25);
      setBrowserProgress(100);
      setScreen('forgot-pin');
      onShowToast(
        data.maskedEmail
          ? `4-digit code sent to ${data.maskedEmail}`
          : '4-digit verification code sent!'
      );
    } catch (err) {
      setError(
        isOfflineNetworkError(err)
          ? 'You are offline — reconnect to send a verification code.'
          : err instanceof Error
            ? err.message
            : 'Could not send verification email.'
      );
    } finally {
      setForgotSendingPin(false);
      setIsBrowserLoading(false);
      setLoadingMessage(null);
      setTimeout(() => setBrowserProgress(0), 200);
    }
  };

  // STEP 1C-FORGOT (2): Real-time auto-verify when all 4 digits are filled
  const handleVerifyForgotPin = async (pinToVerify: string) => {
    const cleanAddr = recoveryEmail.trim().toLowerCase();
    if (!cleanAddr || !forgotChallengeId || !/^\d{4}$/.test(pinToVerify) || forgotVerifyingPin) {
      return;
    }

    setError(null);
    setForgotVerifyingPin(true);
    setBrowserProgress(60);

    try {
      const sbToken = await getSupabaseBearerToken();
      if (!sbToken) {
        setError('Sign in to your VeriBox account first.');
        return;
      }

      const res = await fetch('/api/email/forgot-password/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sbToken}`,
        },
        body: JSON.stringify({
          address: cleanAddr,
          challengeId: forgotChallengeId,
          pin: pinToVerify,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const data = await parseJsonResponse<{
        ok?: boolean;
        resetToken?: string;
        attemptsRemaining?: number;
        error?: string;
      }>(res);

      if (!res.ok || !data.ok || !data.resetToken) {
        setForgotPin('');
        setError(data.error || 'Incorrect 4-digit code. Check your email and try again.');
        window.setTimeout(() => {
          pinBoxRefs.current[0]?.focus();
        }, 40);
        return;
      }

      setForgotResetToken(data.resetToken);
      setNewResetPassword('');
      setConfirmResetPassword('');
      setShowNewResetPassword(false);
      setBrowserProgress(100);
      onShowToast('4-digit code verified! Choose your new password.');
      setScreen('forgot-reset');
    } catch (err) {
      setForgotPin('');
      setError(
        isOfflineNetworkError(err)
          ? 'You are offline — reconnect to verify your 4-digit code.'
          : err instanceof Error
            ? err.message
            : 'Could not verify 4-digit code.'
      );
    } finally {
      setForgotVerifyingPin(false);
      setTimeout(() => setBrowserProgress(0), 200);
    }
  };

  const applyForgotPinDigits = (nextDigits: string) => {
    const clean = nextDigits.replace(/\D/g, '').slice(0, 4);
    setForgotPin(clean);
    if (error) setError(null);
    if (clean.length === 4 && !forgotVerifyingPin) {
      void handleVerifyForgotPin(clean);
    }
  };

  // STEP 1C-FORGOT (3): Save new password + automatically sign in to Home
  const handleSubmitForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingNewPassword) return;
    setError(null);

    const pass1 = newResetPassword.trim();
    const pass2 = confirmResetPassword.trim();
    if (pass1.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (pass1 !== pass2) {
      setError('Both passwords do not match. Enter the same password twice.');
      return;
    }

    const cleanAddr = recoveryEmail.trim().toLowerCase();
    setSavingNewPassword(true);
    setIsBrowserLoading(true);
    setBrowserProgress(55);
    setLoadingMessage('Updating password & signing you in...');

    try {
      const sbToken = await getSupabaseBearerToken();
      if (!sbToken) {
        setError('Sign in to your VeriBox account first.');
        return;
      }

      const res = await fetch('/api/email/forgot-password/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sbToken}`,
        },
        body: JSON.stringify({
          address: cleanAddr,
          resetToken: forgotResetToken,
          newPassword: pass1,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const data = await parseJsonResponse<{
        ok?: boolean;
        token?: string;
        id?: string;
        address?: string;
        provider?: TempEmailAccount['provider'];
        domain?: string;
        createdAt?: string;
        accountMode?: AccountMode;
        displayName?: string;
        error?: string;
      }>(res);

      if (!res.ok || !data.ok || !data.token) {
        setError(data.error || 'Could not reset password. Please try again.');
        return;
      }

      const localMatch =
        savedEmails.find((a) => a.address.toLowerCase() === cleanAddr) ||
        deletedEmails.find((a) => a.address.toLowerCase() === cleanAddr) ||
        null;

      setBrowserProgress(100);
      const restored: TempEmailAccount = {
        id: data.id || localMatch?.id || data.token,
        address: data.address || localMatch?.address || cleanAddr,
        password: pass1,
        token: data.token,
        provider: 'veribox',
        domain: data.domain || localMatch?.domain || activeDomain,
        createdAt: data.createdAt || localMatch?.createdAt || new Date().toISOString(),
        accountMode: data.accountMode || localMatch?.accountMode,
        displayName: data.displayName || localMatch?.displayName,
      };
      onShowToast(`Password updated · Signed into ${restored.address}`);
      onSelectExisting(restored);
    } catch (err) {
      setError(
        isOfflineNetworkError(err)
          ? 'You are offline — reconnect to save your new password.'
          : err instanceof Error
            ? err.message
            : 'Could not update mailbox password.'
      );
    } finally {
      setSavingNewPassword(false);
      setIsBrowserLoading(false);
      setLoadingMessage(null);
      setTimeout(() => setBrowserProgress(0), 200);
    }
  };

  // STEP 2: Birthday & Age -> Next (Fetches live email choices personalized to First + Second Name)
  const handleBirthdateNext = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const yr = Number(birthYear);
    if (!birthYear || isNaN(yr) || yr < 1920 || yr > 2026) {
      setError('Please enter a valid birth year (e.g. 2000)');
      return;
    }

    setIsBrowserLoading(true);
    setBrowserProgress(50);
    const cleanFirst = firstName.trim().replace(/[^a-zA-Z0-9]/g, '') || 'veribox';
    const cleanSecond =
      lastName.trim().replace(/[^a-zA-Z0-9]/g, '') || birthYear.slice(-2) || 'mail';

    try {
      const params = new URLSearchParams({
        firstName: cleanFirst,
        lastName: cleanSecond,
      });
      const res = await fetch(`/api/email/suggestions?${params.toString()}`, {
        signal: AbortSignal.timeout(6000),
      });
      const data = await parseJsonResponse<{
        options?: EmailSuggestionOption[];
        error?: string;
      }>(res);

      if (!res.ok || !Array.isArray(data.options) || data.options.length === 0) {
        throw new Error(data.error || 'Could not load email choices');
      }

      setOptions(data.options);
      setSelectedOption(data.options[0]);
      setCustomUsername('');
      setCustomStatus(null);
      setBrowserProgress(100);
      setScreen('choose');
    } catch {
      const fallbackOptions = generateCustomDomainSuggestions(cleanFirst, cleanSecond, activeDomain);
      setOptions(fallbackOptions);
      setSelectedOption(fallbackOptions[0]);
      setCustomUsername('');
      setCustomStatus(null);
      setBrowserProgress(100);
      setScreen('choose');
    } finally {
      setIsBrowserLoading(false);
      setTimeout(() => setBrowserProgress(0), 200);
    }
  };

  const [showAntiBanGuide, setShowAntiBanGuide] = useState(false);

  const handleShuffleRealisticNames = () => {
    const pair = getRandomRealisticPair();
    const cleanFirst = pair.first;
    const cleanLast = pair.last;
    setFirstName(cleanFirst.charAt(0).toUpperCase() + cleanFirst.slice(1));
    setLastName(cleanLast.charAt(0).toUpperCase() + cleanLast.slice(1));
    const nextOptions = generateCustomDomainSuggestions(cleanFirst, cleanLast, activeDomain);
    setOptions(nextOptions);
    setSelectedOption(nextOptions[0]);
    setCustomUsername('');
    setCustomStatus(null);
    onShowToast(`Loaded high-trust identity: ${cleanFirst}.${cleanLast}`);
  };

  const handleCheckCustomUsername = async (): Promise<EmailSuggestionOption | null> => {
    setError(null);
    const norm = normalizeCustomUsername(customUsername);
    if (norm.length < 3) {
      const msg = 'Custom username must be at least 3 characters (letters, numbers, dot, _, -).';
      setCustomStatus({ available: false, address: '', message: msg });
      setError(msg);
      return null;
    }

    setCheckingCustom(true);
    try {
      const res = await fetch('/api/email/check-availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: norm }),
        signal: AbortSignal.timeout(6000),
      });
      const data = await parseJsonResponse<{
        available?: boolean;
        alreadyCreated?: boolean;
        suggestedAlternative?: string;
        username?: string;
        address?: string;
        error?: string;
      }>(res);

      const resolvedAddr = data.address || `${norm}@${activeDomain}`;
      if (!res.ok || !data.available) {
        const msg = data.error || `${resolvedAddr} was already created and cannot be reused.`;
        setCustomStatus({
          available: false,
          address: resolvedAddr,
          message: msg,
          suggestedAlternative: data.suggestedAlternative,
        });
        setError(msg);
        return null;
      }

      const customOpt: EmailSuggestionOption = {
        id: 'custom',
        address: resolvedAddr,
        username: data.username || norm,
        domain: activeDomain,
        provider: 'veribox',
        providerLabel: `@${activeDomain}`,
      };
      setSelectedOption(customOpt);
      setCustomStatus({
        available: true,
        address: resolvedAddr,
        message: `${resolvedAddr} is available!`,
      });
      return customOpt;
    } catch {
      const fallbackAddr = `${norm}@${activeDomain}`;
      const customOpt: EmailSuggestionOption = {
        id: 'custom',
        address: fallbackAddr,
        username: norm,
        domain: activeDomain,
        provider: 'veribox',
        providerLabel: `@${activeDomain}`,
      };
      setSelectedOption(customOpt);
      setCustomStatus({
        available: true,
        address: fallbackAddr,
        message: `${fallbackAddr} ready`,
      });
      return customOpt;
    } finally {
      setCheckingCustom(false);
    }
  };

  // STEP 3: Choose Email Address -> Next (Verifies availability & wallet balance without deducting prematurely)
  const handleChooseNext = async () => {
    setError(null);
    let targetOption = selectedOption;

    if (targetOption?.id === 'custom' || (!targetOption && customUsername.trim().length > 0)) {
      const verifiedCustom = await handleCheckCustomUsername();
      if (!verifiedCustom) return;
      targetOption = verifiedCustom;
    }

    if (!targetOption) {
      setError(`Please select or enter a @${activeDomain} address`);
      return;
    }

    setCheckingStepBalance(true);
    setIsBrowserLoading(true);
    setBrowserProgress(45);

    try {
      const availRes = await fetch('/api/email/check-availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: targetOption.username }),
        signal: AbortSignal.timeout(5000),
      });
      const availData = await parseJsonResponse<{
        available?: boolean;
        suggestedAlternative?: string;
        error?: string;
      }>(availRes);
      if (availRes.ok && availData.available === false) {
        setError(
          availData.error ||
            `${targetOption.address} was already created. Pick another address${
              availData.suggestedAlternative ? ` (e.g. ${availData.suggestedAlternative})` : ''
            }.`
        );
        return;
      }

      if (!isOwnerAdmin && !emailPassUnlocked) {
        const msg = `Unlock your Custom Email Pass ($8–$54) to create a @${activeDomain} email.`;
        setError(msg);
        onShowToast(msg);
        onOpenEmailPass?.();
        return;
      }

      navigateBrowserTo('password', 260);
    } catch {
      navigateBrowserTo('password', 260);
    } finally {
      setCheckingStepBalance(false);
      setIsBrowserLoading(false);
      setTimeout(() => setBrowserProgress(0), 200);
    }
  };

  // STEP 4: Password -> Next
  const handlePasswordNext = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.trim().length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    navigateBrowserTo('terms');
  };

  // STEP 5: Privacy & Terms Scroll -> Allow & Confirm (Creates live @veribox.name.ng mailbox under Email Creator Pass)
  const handleAllowAndFinish = async () => {
    if (!selectedOption || creatingFinal) return;
    if (!isOwnerAdmin && !emailPassUnlocked) {
      const msg = 'Unlock your Custom Email Pass ($8–$54) to finish creating this email.';
      setError(msg);
      onShowToast(msg);
      onOpenEmailPass?.();
      return;
    }
    if (isDeviceOffline()) {
      const offlineMsg = 'You are offline — reconnect to create this email.';
      setError(offlineMsg);
      onShowToast(offlineMsg);
      return;
    }
    setError(null);
    setCreatingFinal(true);
    setIsBrowserLoading(true);
    setBrowserProgress(60);

    try {
      const finalPassword = password.trim();
      const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
      const sbClient = getActiveSupabaseClient() || (await ensureSupabaseClient());
      let sbToken: string | undefined;
      if (sbClient) {
        try {
          const { data: sessionData } = await sbClient.auth.getSession();
          sbToken = sessionData.session?.access_token;
        } catch {
          // Non-blocking
        }
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sbToken) {
        headers.Authorization = `Bearer ${sbToken}`;
        headers['x-supabase-token'] = sbToken;
      }

      const confirmRef = `email-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const res = await fetch('/api/email/create-selected', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider: 'veribox',
          username: selectedOption.username,
          domain: activeDomain,
          address: selectedOption.address,
          password: finalPassword,
          displayName: fullName || undefined,
          accountMode,
          userId: walletUserId,
          reference: confirmRef,
          chargeFee: false,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const parsed = await parseJsonResponse<
        TempEmailAccount & {
          error?: string;
          insufficient?: boolean;
          requiresEmailPass?: boolean;
          balance?: number | null;
          walletBalance?: number | null;
          chargedAmount?: number;
        }
      >(res);

      if (res.status === 402 || parsed.requiresEmailPass || parsed.insufficient) {
        const msg =
          parsed.error ||
          'Unlock your Custom Email Pass (starting at $8/mo) to create custom mailboxes.';
        setError(msg);
        onShowToast(msg);
        onOpenEmailPass?.();
        setCreatingFinal(false);
        setIsBrowserLoading(false);
        return;
      }

      if (!res.ok || !parsed.address) {
        throw new Error(parsed.error || `Could not activate @${activeDomain} mailbox.`);
      }

      setBrowserProgress(100);

      if (typeof parsed.walletBalance === 'number') {
        setLiveServerBalance(parsed.walletBalance);
        onWalletBalanceChange?.(parsed.walletBalance);
      }

      const newAccount: TempEmailAccount = {
        id: parsed.id,
        address: parsed.address,
        password: parsed.password || finalPassword,
        token: parsed.token,
        provider: 'veribox',
        domain: parsed.domain || activeDomain,
        createdAt: parsed.createdAt || new Date().toISOString(),
        accountMode,
        displayName: parsed.displayName || fullName || undefined,
      };

      onShowToast(`Mailbox active: ${newAccount.address}`);
      onComplete(newAccount);
    } catch (err) {
      setError(
        isOfflineNetworkError(err)
          ? 'You are offline — reconnect to finish creating this email.'
          : err instanceof Error
            ? err.message
            : `Could not finalize @${activeDomain} account`
      );
      setCreatingFinal(false);
      setIsBrowserLoading(false);
    }
  };

  const hasTypedEmail = usernameInput.trim().length > 0;

  // Browser Address Bar Label based on current screen
  const browserUrl =
    screen === 'signin'
      ? `https://mail.${activeDomain}/v3/signin/identifier`
      : screen === 'signin-password'
        ? `https://mail.${activeDomain}/v3/signin/challenge/pwd`
        : screen === 'forgot-pin'
          ? `https://mail.${activeDomain}/v3/signin/recovery/code`
          : screen === 'forgot-reset'
            ? `https://mail.${activeDomain}/v3/signin/recovery/reset`
            : screen === 'name'
              ? `https://mail.${activeDomain}/v3/signup/name`
              : screen === 'birthdate'
                ? `https://mail.${activeDomain}/v3/signup/basicinfo`
                : screen === 'choose'
                  ? `https://mail.${activeDomain}/v3/signup/webaddress`
                  : screen === 'password'
                    ? `https://mail.${activeDomain}/v3/signup/passwd`
                    : `https://mail.${activeDomain}/v3/signup/privacyterms`;

  // 1. INITIAL TRIGGER CARD
  if (!inBrowser) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col justify-center py-4 sm:py-8">
        <section className="rounded-3xl border border-[#D4AF37]/35 bg-white p-6 shadow-xl sm:p-7 dark:bg-[#12100B]">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#D4AF37]/15 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#D4AF37] bg-[#14120D] shadow-sm">
                <img
                  src="/pwa-192x192.png"
                  alt="VeriBox"
                  className="h-full w-full object-cover scale-105"
                />
              </div>
              <div>
                <h1 className="font-display text-base font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  VeriBox Mail
                </h1>
                <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                  Custom @{activeDomain} Email Hosting
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl px-2.5 py-1 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
            >
              Home
            </button>
          </div>

          <div className="mt-6 text-center">
            <h2 className="font-display text-xl sm:text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
              Create or Recover @{activeDomain}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-[#6E6552] dark:text-[#A89F8C]">
              Claim a custom @{activeDomain} address with password protection or sign back into a saved mailbox
            </p>
          </div>

          {/* Long curved button with our app logo */}
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={handleLaunchBrowser}
              className="group flex min-h-[56px] w-full items-center justify-between gap-3 rounded-full border-2 border-[#D4AF37]/50 bg-[#FAF7F0] p-1.5 pl-2 pr-5 transition-all hover:border-[#D4AF37] hover:bg-white hover:shadow-lg hover:scale-[1.01] active:scale-98 dark:bg-[#0B0A07] dark:hover:bg-[#14120D] cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#D4AF37] bg-[#14120D] shadow-inner transition-transform group-hover:scale-105">
                  <img
                    src="/pwa-192x192.png"
                    alt="VeriBox"
                    className="h-full w-full object-cover scale-110"
                  />
                </div>
                <div className="text-left min-w-0">
                  <p className="font-display text-sm sm:text-base font-extrabold tracking-tight text-[#1A160D] truncate dark:text-[#FAF6EC]">
                    Continue to @{activeDomain}
                  </p>
                  <p className="text-[11px] text-[#8A7F6A] truncate dark:text-[#A89F8C]">
                    Sign in, recover, or claim new mailbox
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#D4AF37] transition-transform group-hover:translate-x-1" />
            </button>
          </div>

          {/* Gold Unlock Custom Email Pass Prompt when locked */}
          {!isOwnerAdmin && !emailPassUnlocked && (
            <button
              type="button"
              onClick={() => onOpenEmailPass?.()}
              className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-[#D4AF37]/60 bg-gradient-to-r from-[#1D1912] via-[#13110C] to-[#0D0B08] px-4 py-3 text-left shadow-lg hover:brightness-110 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F5D77A]">
                  <Lock className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#FCE69B] truncate">
                    {emailPassExpired
                      ? 'Email Pass Expired · Renew ($8–$54)'
                      : 'Unlock Custom Email Creation ($8–$54)'}
                  </p>
                  <p className="text-[10.5px] text-[#BDB39E] truncate">
                    Monthly, 2 Months, Yearly ($35) or 3 Years ($54)
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-[#D4AF37] px-2.5 py-1 text-[10.5px] font-black text-[#0A0906]">
                Unlock
              </span>
            </button>
          )}

          <div className="mt-4 rounded-2xl border border-[#D4AF37]/20 bg-[#FAF7F0]/60 p-4 dark:bg-[#0A0906]/60">
            <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold text-[#6E6552] dark:text-[#D5CCB8]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>Free Password Recovery</span>
              </div>
              <div className="flex items-center gap-2">
                <Wallet className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>
                  {isOwnerAdmin
                    ? 'Owner · Free Unlimited'
                    : emailPassUnlocked
                      ? `Pass Active · ${emailPassDaysLeft}d left`
                      : 'Creator Pass · $8 – $54'}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // 2. SIMULATED IN-APP MOBILE BROWSER EXPERIENCE
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col justify-center py-2 sm:py-5">
      {/* Browser Window Device Shell */}
      <div className="overflow-hidden rounded-3xl border-2 border-[#D4AF37]/40 bg-white shadow-2xl dark:bg-[#12100B]">
        {/* Top Browser Header Chrome Bar */}
        <div className="border-b border-[#D4AF37]/25 bg-[#FAF7F0] px-3.5 py-2.5 dark:bg-[#0A0906]">
          <div className="flex items-center justify-between gap-2.5">
            {/* Traffic Light Window Dots */}
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
            </div>

            {/* Address Bar */}
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-[#D4AF37]/25 bg-white px-3 py-1 dark:bg-[#14120D]">
              <Lock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate font-mono text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                {browserUrl}
              </span>
            </div>

            {/* Browser Controls */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => navigateBrowserTo(screen, 300)}
                aria-label="Refresh browser page"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/15 dark:text-[#A89F8C]"
              >
                <RotateCw className={`h-3.5 w-3.5 ${isBrowserLoading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleCloseBrowser}
                aria-label="Close browser"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/15 dark:text-[#A89F8C]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Animated Page Load Progress Bar */}
          <div className="relative mt-2 h-0.5 w-full overflow-hidden bg-transparent">
            {isBrowserLoading && (
              <div
                className="h-full bg-gradient-to-r from-[#D4AF37] to-[#F5D77A] transition-all duration-300 ease-out"
                style={{ width: `${browserProgress}%` }}
              />
            )}
          </div>
        </div>

        {/* Browser Viewport Content Container */}
        <div className="p-5 sm:p-7 min-h-[460px] flex flex-col justify-between">
          <div>
            {/* Logo Emblem Header inside Web Page */}
            <div className="flex items-center justify-between border-b border-[#D4AF37]/15 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#D4AF37] bg-[#14120D]">
                  <img
                    src="/pwa-192x192.png"
                    alt="VeriBox"
                    className="h-full w-full object-cover scale-105"
                  />
                </div>
                <div>
                  <p className="font-display text-sm font-black text-[#1A160D] dark:text-[#FAF6EC]">
                    VeriBox Mail
                  </p>
                  <p className="text-[10px] text-[#8A7F6A] dark:text-[#A89F8C]">
                    mail.{activeDomain}
                  </p>
                </div>
              </div>
              <span className="rounded-full border border-[#D4AF37]/30 bg-[#FAF7F0] px-2.5 py-0.5 text-[10px] font-bold text-[#8A6208] dark:bg-[#0B0A07] dark:text-[#F5D77A]">
                Secure Connection
              </span>
            </div>

            {error && (
              <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-200">
                {error}
              </div>
            )}

            {isBrowserLoading && loadingMessage ? (
              <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/10">
                  <Loader2 className="h-6 w-6 animate-spin text-[#D4AF37]" />
                </div>
                <p className="font-display text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                  {loadingMessage}
                </p>
                <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                  Please wait a moment
                </p>
              </div>
            ) : null}

            {/* SCREEN 1: SIGN IN / RECOVER EXISTING EMAIL OR PICK CREATE ACCOUNT OPTION */}
            {!loadingMessage && screen === 'signin' && (
              <form onSubmit={handleSignInNext} className="mt-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Sign in
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    to continue to VeriBox Mail (@{activeDomain})
                  </p>
                </div>

                <div className="pt-2 space-y-1.5">
                  <input
                    type="text"
                    value={usernameInput}
                    onChange={(e) => {
                      setUsernameInput(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={`Enter username or name@${activeDomain}`}
                    className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-4 font-mono text-sm font-semibold text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                  />
                  <p className="px-1 text-[11px] text-[#8A7F6A] dark:text-[#A89F8C]">
                    Already created or deleted an @{activeDomain} email? Enter it above and tap Next to sign in with your password.
                  </p>
                </div>

                {/* Create Account Selector Menu — selecting an option immediately loads the Name screen */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setCreateMenuOpen((prev) => !prev)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                  >
                    <span>Create account: {modeLabel(accountMode)}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        createMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {createMenuOpen && (
                    <div className="mt-2 w-full overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-[#FAF7F0] p-1.5 shadow-xl dark:bg-[#19160F]">
                      <button
                        type="button"
                        onClick={() => handleSelectAccountModeAndStart('personal')}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#1A160D] hover:bg-[#D4AF37]/15 cursor-pointer dark:text-[#FAF6EC]"
                      >
                        <span className="flex items-center gap-2.5">
                          <User className="h-4 w-4 text-[#D4AF37]" />
                          <span>For my personal use</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#D4AF37]/70" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectAccountModeAndStart('business')}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#1A160D] hover:bg-[#D4AF37]/15 cursor-pointer dark:text-[#FAF6EC]"
                      >
                        <span className="flex items-center gap-2.5">
                          <Briefcase className="h-4 w-4 text-[#D4AF37]" />
                          <span>For work or business</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#D4AF37]/70" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectAccountModeAndStart('privacy')}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#1A160D] hover:bg-[#D4AF37]/15 cursor-pointer dark:text-[#FAF6EC]"
                      >
                        <span className="flex items-center gap-2.5">
                          <Shield className="h-4 w-4 text-[#D4AF37]" />
                          <span>High-privacy stealth</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#D4AF37]/70" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end pt-3">
                  <button
                    type="submit"
                    disabled={!hasTypedEmail || isBrowserLoading}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#D4AF37] px-7 py-2.5 text-xs font-extrabold text-[#0A0906] shadow-md transition-all hover:bg-[#E5C150] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* SCREEN 1B: ENTER PASSWORD TO SIGN IN / RECOVER EXISTING EMAIL */}
            {!loadingMessage && screen === 'signin-password' && (
              <form onSubmit={handleVerifyRecoverySignIn} className="mt-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Welcome back
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    Enter the password you created to sign in and recover this mailbox
                  </p>
                </div>

                {/* Email Pill */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] px-3.5 py-2.5 dark:bg-[#0A0906]">
                  <div className="flex min-w-0 items-center gap-2">
                    <Mail className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <span className="truncate font-mono text-xs font-bold text-[#1A160D] dark:text-[#F5D77A]">
                      {recoveryEmail}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('signin', 240)}
                    className="shrink-0 text-[11px] font-bold text-[#8A6208] hover:underline dark:text-[#F5D77A]"
                  >
                    Change
                  </button>
                </div>

                <div className="space-y-3 pt-1">
                  <div className="relative">
                    <input
                      type={showRecoveryPassword ? 'text' : 'password'}
                      required
                      autoFocus
                      value={recoveryPassword}
                      onChange={(e) => {
                        setRecoveryPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Enter your password"
                      className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-4 pr-11 text-sm font-semibold text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRecoveryPassword((prev) => !prev)}
                      aria-label={showRecoveryPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                    >
                      {showRecoveryPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#6E6552] dark:text-[#A89F8C]">
                      <input
                        type="checkbox"
                        checked={showRecoveryPassword}
                        onChange={(e) => setShowRecoveryPassword(e.target.checked)}
                        className="h-4 w-4 rounded border-[#D4AF37]/40 accent-[#D4AF37]"
                      />
                      <span>Show password</span>
                    </label>

                    <button
                      type="button"
                      disabled={verifyingLogin || forgotSendingPin}
                      onClick={() => void handleStartForgotPassword(false)}
                      className="text-xs font-extrabold text-[#8A6208] hover:underline disabled:opacity-50 cursor-pointer dark:text-[#F5D77A]"
                    >
                      {forgotSendingPin ? 'Sending code...' : 'Forgot password?'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-5">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('signin', 240)}
                    disabled={verifyingLogin || forgotSendingPin}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>
                  <button
                    type="submit"
                    disabled={verifyingLogin || forgotSendingPin || !recoveryPassword.trim()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#D4AF37] px-7 py-2.5 text-xs font-extrabold text-[#0A0906] shadow-md hover:bg-[#E5C150] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {verifyingLogin ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Signing In...</span>
                      </>
                    ) : (
                      <>
                        <span>Sign In</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* SCREEN 1B-FORGOT (1): ENTER 4-DIGIT CODE SENT VIA RESEND (AUTO-VERIFIES ON 4TH DIGIT) */}
            {!loadingMessage && screen === 'forgot-pin' && (
              <div className="mt-6 space-y-5">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-2.5 py-0.5 text-[10px] font-extrabold text-[#8A6208] dark:text-[#F5D77A]">
                    <KeyRound className="h-3 w-3" />
                    <span>4-Digit Recovery Code</span>
                  </div>
                  <h2 className="mt-2 font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Enter verification code
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6552] dark:text-[#A89F8C]">
                    We sent a 4-digit code to{' '}
                    <span className="font-mono font-bold text-[#1A160D] dark:text-[#F5D77A]">
                      {forgotMaskedEmail || 'your account email'}
                    </span>{' '}
                    for <span className="font-mono font-semibold">{recoveryEmail}</span>.
                  </p>
                </div>

                {/* 4-Digit Auto-Submitting Code Boxes */}
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-4 gap-3 max-w-[260px] mx-auto">
                    {[0, 1, 2, 3].map((idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          pinBoxRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        maxLength={4}
                        disabled={forgotVerifyingPin || forgotSendingPin}
                        value={forgotPin[idx] || ''}
                        onChange={(e) => {
                          const typed = e.target.value.replace(/\D/g, '');
                          if (typed.length > 1) {
                            applyForgotPinDigits(typed);
                            const nextFocus = Math.min(3, typed.length - 1);
                            pinBoxRefs.current[nextFocus]?.focus();
                            return;
                          }
                          const chars = [0, 1, 2, 3].map((i) => forgotPin[i] || '');
                          chars[idx] = typed;
                          const joined = chars.join('');
                          applyForgotPinDigits(joined);
                          if (typed && idx < 3) {
                            pinBoxRefs.current[idx + 1]?.focus();
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Backspace' && !forgotPin[idx] && idx > 0) {
                            e.preventDefault();
                            const chars = [0, 1, 2, 3].map((i) => forgotPin[i] || '');
                            chars[idx - 1] = '';
                            setForgotPin(chars.join(''));
                            if (error) setError(null);
                            pinBoxRefs.current[idx - 1]?.focus();
                          }
                        }}
                        onPaste={(e) => {
                          e.preventDefault();
                          const pasted = e.clipboardData
                            .getData('text')
                            .replace(/\D/g, '')
                            .slice(0, 4);
                          if (!pasted) return;
                          applyForgotPinDigits(pasted);
                          pinBoxRefs.current[Math.min(3, pasted.length - 1)]?.focus();
                        }}
                        aria-label={`Verification digit ${idx + 1}`}
                        className="h-14 w-full rounded-2xl border-2 border-[#D4AF37]/40 bg-[#FAF7F0] text-center font-mono text-2xl font-black text-[#1A160D] focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/30 disabled:opacity-60 dark:bg-[#0A0906] dark:text-[#F5D77A]"
                      />
                    ))}
                  </div>

                  <p className="text-center text-[11px] font-medium text-[#8A7F6A] dark:text-[#A89F8C]">
                    {forgotVerifyingPin ? (
                      <span className="inline-flex items-center gap-1.5 font-bold text-[#8A6208] dark:text-[#F5D77A]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Checking 4-digit code...</span>
                      </span>
                    ) : (
                      'Type the 4-digit code — verifies automatically as soon as the 4th digit is entered'
                    )}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-4">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('signin-password', 220)}
                    disabled={forgotVerifyingPin || forgotSendingPin}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>

                  <button
                    type="button"
                    disabled={forgotCooldown > 0 || forgotSendingPin || forgotVerifyingPin}
                    onClick={() => void handleStartForgotPassword(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-1.5 text-xs font-extrabold text-[#8A6208] hover:bg-[#D4AF37]/20 disabled:opacity-50 cursor-pointer dark:text-[#F5D77A]"
                  >
                    <RotateCw className={`h-3.5 w-3.5 ${forgotSendingPin ? 'animate-spin' : ''}`} />
                    <span>
                      {forgotCooldown > 0
                        ? `Resend code in ${forgotCooldown}s`
                        : 'Resend 4-digit code'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* SCREEN 1B-FORGOT (2): RESET PASSWORD (FIRST PASSWORD + CONFIRM PASSWORD -> AUTO SIGN IN) */}
            {!loadingMessage && screen === 'forgot-reset' && (
              <form onSubmit={handleSubmitForgotReset} className="mt-6 space-y-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                    <Check className="h-3 w-3 stroke-[3]" />
                    <span>Code Verified</span>
                  </div>
                  <h2 className="mt-2 font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Create new password
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    Set a new password for{' '}
                    <span className="font-mono font-bold text-[#1A160D] dark:text-[#F5D77A]">
                      {recoveryEmail}
                    </span>{' '}
                    and sign straight into your inbox
                  </p>
                </div>

                <div className="space-y-3 pt-1">
                  <div className="relative">
                    <input
                      type={showNewResetPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoFocus
                      value={newResetPassword}
                      onChange={(e) => {
                        setNewResetPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="New password (min 6 characters)"
                      className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-4 pr-11 text-sm font-semibold text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewResetPassword((prev) => !prev)}
                      aria-label={showNewResetPassword ? 'Hide passwords' : 'Show passwords'}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                    >
                      {showNewResetPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <input
                    type={showNewResetPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmResetPassword}
                    onChange={(e) => {
                      setConfirmResetPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Confirm new password"
                    className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-4 text-sm font-semibold text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                  />

                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#6E6552] dark:text-[#A89F8C]">
                    <input
                      type="checkbox"
                      checked={showNewResetPassword}
                      onChange={(e) => setShowNewResetPassword(e.target.checked)}
                      className="h-4 w-4 rounded border-[#D4AF37]/40 accent-[#D4AF37]"
                    />
                    <span>Show passwords</span>
                  </label>
                </div>

                <div className="flex items-center justify-between pt-4">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('signin-password', 220)}
                    disabled={savingNewPassword}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Cancel</span>
                  </button>

                  <button
                    type="submit"
                    disabled={
                      savingNewPassword ||
                      newResetPassword.trim().length < 6 ||
                      confirmResetPassword.trim().length < 6
                    }
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#D4AF37] px-7 py-2.5 text-xs font-extrabold text-[#0A0906] shadow-md hover:bg-[#E5C150] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {savingNewPassword ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <span>Confirm &amp; Sign In</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* SCREEN 1D: FIRST NAME & SECOND NAME */}
            {!loadingMessage && screen === 'name' && (
              <form onSubmit={handleNameNext} className="mt-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Create a VeriBox Mail
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    {modeLabel(accountMode)} · Enter your first name and second name
                  </p>
                </div>

                <div className="space-y-3 pt-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                      First name
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={firstName}
                      onChange={(e) => {
                        setFirstName(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="First name"
                      className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-4 text-sm font-semibold text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                      Second name <span className="font-normal opacity-75">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={lastName}
                      onChange={(e) => {
                        setLastName(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Second / Last name (optional)"
                      className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-4 text-sm font-semibold text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-6">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('signin')}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>
                  <button
                    type="submit"
                    disabled={firstName.trim().length < 2}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#D4AF37] px-7 py-2.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] shadow-md disabled:opacity-45 cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* SCREEN 2: BIRTHDAY & AGE / DATE */}
            {!loadingMessage && screen === 'birthdate' && (
              <form onSubmit={handleBirthdateNext} className="mt-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                      Basic information
                    </h2>
                    <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                      {firstName.trim() ? `${firstName.trim()} · ` : ''}Enter your birthday and gender
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2">
                  {/* Month */}
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                      Month
                    </label>
                    <select
                      value={birthMonth}
                      onChange={(e) => setBirthMonth(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-2.5 text-xs font-semibold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    >
                      {MONTH_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Day */}
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                      Day
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={birthDay}
                      onChange={(e) => setBirthDay(e.target.value)}
                      placeholder="18"
                      className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-3 font-mono text-xs font-semibold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    />
                  </div>

                  {/* Year */}
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                      Year
                    </label>
                    <input
                      type="number"
                      min={1920}
                      max={2026}
                      value={birthYear}
                      onChange={(e) => setBirthYear(e.target.value)}
                      placeholder="2000"
                      className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-3 font-mono text-xs font-semibold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    />
                  </div>
                </div>

                {/* Gender */}
                <div className="pt-1">
                  <label className="mb-1 block text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                    Gender
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-3 text-xs font-semibold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                  >
                    {GENDER_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between pt-6">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('name')}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>
                  <button
                    type="submit"
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#D4AF37] px-7 py-2.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] shadow-md cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* SCREEN 3: CHOOSE OR CREATE CUSTOM @veribox.name.ng ADDRESS */}
            {!loadingMessage && screen === 'choose' && (
              <div className="mt-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Choose your @{activeDomain} address
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    {isOwnerAdmin
                      ? 'Pick a suggested address or type your own custom username (Free Unlimited for Owner)'
                      : 'Pick a suggested address or type your own custom username (Included in your Pass)'}
                  </p>
                </div>

                {/* Pass & Wallet Status Summary Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] px-3.5 py-2.5 text-xs dark:bg-[#0A0906]">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span className="font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                      Wallet: ₦{effectiveBalance.toLocaleString()}
                    </span>
                  </div>
                  {isOwnerAdmin ? (
                    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                      Owner Free · ₦0
                    </span>
                  ) : emailPassUnlocked ? (
                    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 tabular-nums dark:text-emerald-300">
                      Pass Unlocked · {emailPassDaysLeft}d left
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenEmailPass?.()}
                      className="rounded-md bg-[#D4AF37] px-2.5 py-0.5 text-[11px] font-extrabold text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                    >
                      Unlock Pass · From $8
                    </button>
                  )}
                </div>

                {!isOwnerAdmin && !emailPassUnlocked && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/50 bg-gradient-to-r from-[#1D1912] to-[#0D0B08] px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-[#FCE69B]">
                      Custom Email Pass required ($8 – $54) to create a new custom mailbox.
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenEmailPass?.()}
                      className="rounded-lg bg-[#D4AF37] px-3 py-1 text-[11px] font-extrabold text-[#0A0906] hover:bg-[#E5C150] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Unlock Now
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-xs font-bold text-[#1A160D] dark:text-[#FAF6EC] flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>Recommended High-Trust Addresses</span>
                  </p>
                  <button
                    type="button"
                    onClick={handleShuffleRealisticNames}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#8A6208] hover:text-[#D4AF37] cursor-pointer dark:text-[#F5D77A]"
                  >
                    <Dices className="h-3.5 w-3.5" />
                    <span>Shuffle Names</span>
                  </button>
                </div>

                <div className="divide-y divide-[#D4AF37]/15 overflow-hidden rounded-2xl border border-[#D4AF37]/25 bg-[#FAF7F0]/70 dark:bg-[#0A0906]">
                  {options.map((opt) => {
                    const isSelected = selectedOption?.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSelectedOption(opt);
                          setError(null);
                        }}
                        className={`flex min-h-[50px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#D4AF37]/15' : 'hover:bg-[#D4AF37]/10'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                              isSelected
                                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0A0906]'
                                : 'border-[#8A7F6A]'
                            }`}
                          >
                            {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                          </span>
                          <span className="truncate font-mono text-xs font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                            {opt.address}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
                          {isOwnerAdmin || emailPassUnlocked ? 'Included' : 'Pass'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Username Picker */}
                <div className="rounded-2xl border border-[#D4AF37]/30 bg-[#FAF7F0]/70 p-3.5 space-y-2.5 dark:bg-[#0A0906]">
                  <p className="text-xs font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                    Or create your own custom username
                  </p>
                  <div className="flex items-center gap-2">
                    <div className="flex flex-1 min-w-0 items-center rounded-xl border border-[#D4AF37]/35 bg-white px-3 dark:bg-[#14120D]">
                      <input
                        type="text"
                        value={customUsername}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCustomUsername(raw);
                          setCustomStatus(null);
                          setError(null);
                          const norm = normalizeCustomUsername(raw);
                          if (norm.length >= 3) {
                            setSelectedOption({
                              id: 'custom',
                              address: `${norm}@${activeDomain}`,
                              username: norm,
                              domain: activeDomain,
                              provider: 'veribox',
                              providerLabel: `@${activeDomain}`,
                            });
                          }
                        }}
                        placeholder="yourname"
                        className="h-10 min-w-0 flex-1 bg-transparent font-mono text-xs font-bold text-[#1A160D] placeholder:text-[#8A7F6A] focus:outline-none dark:text-[#FAF6EC]"
                      />
                      <span className="shrink-0 font-mono text-[11px] font-bold text-[#8A6208] dark:text-[#D4AF37]">
                        @{activeDomain}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCheckCustomUsername()}
                      disabled={checkingCustom || customUsername.trim().length < 3}
                      className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-3 text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/25 disabled:opacity-50 cursor-pointer dark:text-[#F5D77A]"
                    >
                      {checkingCustom ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Check'}
                    </button>
                  </div>
                  {customStatus && (
                    <div className="space-y-1.5">
                      <p
                        className={`text-[11px] font-semibold ${
                          customStatus.available
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-600 dark:text-rose-300'
                        }`}
                      >
                        {customStatus.message}
                      </p>
                      {!customStatus.available && customStatus.suggestedAlternative && (
                        <button
                          type="button"
                          onClick={() => {
                            const alt = customStatus.suggestedAlternative!;
                            const altUser = alt.split('@')[0] || '';
                            setCustomUsername(altUser);
                            setSelectedOption({
                              id: 'custom',
                              address: alt,
                              username: altUser,
                              domain: activeDomain,
                              provider: 'veribox',
                              providerLabel: `@${activeDomain}`,
                            });
                            setCustomStatus({
                              available: true,
                              address: alt,
                              message: `${alt} is unclaimed and ready!`,
                            });
                            setError(null);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-700 hover:bg-emerald-500/20 cursor-pointer dark:text-emerald-300"
                        >
                          <span>Use {customStatus.suggestedAlternative}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Identity Trust Evaluation Pill */}
                {selectedOption && (() => {
                  const trust = evaluateIdentityTrust(selectedOption.username);
                  return (
                    <div
                      className={`rounded-xl border p-2.5 text-xs space-y-1 ${
                        trust.isSocialSafe
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                          : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold">
                          {trust.isSocialSafe ? (
                            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          )}
                          <span>{trust.label}</span>
                        </div>
                        <span className="font-mono text-[10px] font-extrabold rounded px-1.5 py-0.5 bg-black/5 dark:bg-white/10">
                          {trust.score}% Trust Score
                        </span>
                      </div>
                      {trust.reasons[0] && (
                        <p className="text-[11px] opacity-90 leading-relaxed">
                          {trust.reasons[0]}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Social Anti-Ban Tips accordion */}
                <div className="rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-2.5 dark:bg-[#0B0A07]">
                  <button
                    type="button"
                    onClick={() => setShowAntiBanGuide((prev) => !prev)}
                    className="flex w-full items-center justify-between text-xs font-bold text-[#6E6552] hover:text-[#1A160D] cursor-pointer dark:text-[#A89F8C] dark:hover:text-[#FAF6EC]"
                  >
                    <span className="flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-[#D4AF37]" />
                      <span>Facebook &amp; Instagram Anti-Ban Guide</span>
                    </span>
                    {showAntiBanGuide ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showAntiBanGuide && (
                    <div className="mt-2 space-y-1.5 text-[11px] text-[#6E6552] dark:text-[#A89F8C] pt-1 border-t border-[#D4AF37]/15">
                      <p>
                        <strong>1. Use Incognito / Fresh Browser:</strong> If Facebook recently refreshed or blocked a signup, old tracking cookies will auto-ban new accounts. Always open a fresh Incognito tab.
                      </p>
                      <p>
                        <strong>2. Use Mobile 4G/5G Hotspot:</strong> Cellular carrier IP addresses have the highest trust rating with Meta. Avoid VPNs or dirty shared Wi-Fi IPs.
                      </p>
                      <p>
                        <strong>3. Match Name on Facebook:</strong> Set the First &amp; Last Name on your Facebook profile to match your chosen email address.
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-6">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('birthdate')}
                    disabled={checkingStepBalance}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleChooseNext()}
                    disabled={!selectedOption || checkingStepBalance}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#D4AF37] px-7 py-2.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] shadow-md disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {checkingStepBalance ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Checking...</span>
                      </>
                    ) : (
                      <>
                        <span>
                          {isOwnerAdmin
                            ? 'Next · Free'
                            : 'Next'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* SCREEN 4: PASSWORD */}
            {!loadingMessage && screen === 'password' && (
              <form onSubmit={handlePasswordNext} className="mt-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Create a strong password
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    Save this password — you can use it anytime to sign back in or recover your email
                  </p>
                </div>

                <div className="pt-2 space-y-3">
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 characters)"
                      className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-4 pr-11 text-sm font-semibold text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0A0906] dark:text-[#FAF6EC]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#6E6552] dark:text-[#A89F8C]">
                    <input
                      type="checkbox"
                      checked={showPassword}
                      onChange={(e) => setShowPassword(e.target.checked)}
                      className="h-4 w-4 rounded border-[#D4AF37]/40 accent-[#D4AF37]"
                    />
                    <span>Show password</span>
                  </label>
                </div>

                <div className="flex items-center justify-between pt-6">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('choose')}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>
                  <button
                    type="submit"
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#D4AF37] px-7 py-2.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] shadow-md cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* SCREEN 5: PRIVACY & TERMS SCROLL WITH ALLOW */}
            {!loadingMessage && screen === 'terms' && selectedOption && (
              <div className="mt-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
                    Privacy and Terms
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    Scroll and review your options, then tap Confirm to activate
                  </p>
                </div>

                {/* Selected email summary chip */}
                <div className="rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] p-3 dark:bg-[#0A0906]">
                  <p className="text-[11px] font-bold text-[#8A7F6A]">Your Account Address:</p>
                  <p className="font-mono text-xs font-bold text-[#8A6208] dark:text-[#F5D77A] truncate">
                    {selectedOption.address}
                  </p>
                </div>

                {/* Scrollable Terms & Options Box */}
                <div
                  ref={termsBoxRef}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 16) {
                      setHasScrolledTermsToBottom(true);
                    }
                  }}
                  className="max-h-48 overflow-y-auto space-y-2.5 rounded-2xl border border-[#D4AF37]/35 bg-[#FAF7F0]/80 p-3.5 text-xs text-[#3E3522] dark:bg-[#0A0906]/90 dark:text-[#D5CCB8] focus:outline-none"
                  tabIndex={0}
                  aria-label="Terms of VeriBox Custom Mail"
                >
                  <p className="font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                    Terms of VeriBox Custom Domain Mail (@{activeDomain}):
                  </p>
                  <p className="leading-relaxed">
                    By tapping Allow &amp; Confirm, you activate your dedicated @{activeDomain} mailbox. Your
                    inbox receives incoming verification codes and emails routed to {activeDomain} in real time with enterprise Cloudflare routing.
                  </p>
                  <p className="leading-relaxed text-[11px] opacity-85">
                    1. <strong>Strict Zero-Log Security:</strong> Verification messages are processed and delivered directly to your session. We never inspect, store, or sell email contents.
                  </p>
                  <p className="leading-relaxed text-[11px] opacity-85">
                    2. <strong>Autonomous 4-Digit Password Recovery:</strong> Mailbox passwords can be reset across any device using a secure 4-digit verification code delivered to your registered account email.
                  </p>
                  <p className="leading-relaxed text-[11px] opacity-85">
                    3. <strong>Anti-Spam &amp; Bot Defense:</strong> Automated filters shield your inbox from malicious payloads, brute-force attempts, and unauthorized relaying.
                  </p>

                  <div className="pt-2 space-y-2.5 border-t border-[#D4AF37]/20">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={agreeSpamShield}
                        onChange={(e) => setAgreeSpamShield(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-[#D4AF37]/50 accent-[#D4AF37] cursor-pointer"
                      />
                      <span className="font-semibold text-[#1A160D] dark:text-[#FAF6EC]">
                        Automatic incoming bot &amp; spam shielding
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={agreeOtpExtract}
                        onChange={(e) => setAgreeOtpExtract(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-[#D4AF37]/50 accent-[#D4AF37] cursor-pointer"
                      />
                      <span className="font-semibold text-[#1A160D] dark:text-[#FAF6EC]">
                        Automatic OTP code extraction &amp; copy icon
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={agreeEncryption}
                        onChange={(e) => setAgreeEncryption(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-[#D4AF37]/50 accent-[#D4AF37] cursor-pointer"
                      />
                      <span className="font-semibold text-[#1A160D] dark:text-[#FAF6EC]">
                        Password-protected recovery on this device
                      </span>
                    </label>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-5 gap-3">
                  <button
                    type="button"
                    onClick={() => navigateBrowserTo('password')}
                    disabled={creatingFinal}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-[#7B6F57] hover:bg-[#D4AF37]/10 dark:text-[#A89F8C]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>

                  {(!hasScrolledTermsToBottom || !agreeSpamShield || !agreeOtpExtract || !agreeEncryption) ? (
                    <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-right">
                      <Lock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                        {!hasScrolledTermsToBottom
                          ? 'Scroll terms to bottom to unlock'
                          : 'Check all 3 boxes above'}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleAllowAndFinish()}
                      disabled={creatingFinal}
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#D4AF37] px-8 py-2.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] shadow-lg shadow-[#D4AF37]/25 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer animate-in fade-in"
                    >
                      {creatingFinal ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Activating...</span>
                        </>
                      ) : (
                        <>
                          <Check className="h-4 w-4 stroke-[3]" />
                          <span>Allow &amp; Confirm</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
