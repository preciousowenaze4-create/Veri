import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Crown,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import type {
  BadgeBillingPeriod,
  PendingUnlockIntent,
  VerifiedBadgeColor,
  VerifiedBadgeQuote,
  VerifiedBadgeState,
} from '../types';
import { parseJsonResponse } from '../utils/apiFetch';
import { ensureSupabaseClient, getActiveSupabaseClient } from '../utils/supabase';
import { VerifiedBadge } from './VerifiedBadge';

interface VerifiedBadgeModalProps {
  open: boolean;
  isAuthenticated: boolean;
  walletBalance: number;
  userEmail?: string | null;
  userName?: string | null;
  userAvatar?: string | null;
  badgeState: VerifiedBadgeState | null;
  onClose: () => void;
  onRequireAuth: (reason: string, resumeAfterAuth: () => void) => void;
  onOpenTopUp: (suggestedAmount?: number, unlockIntent?: PendingUnlockIntent) => void;
  onBadgeActivated?: (nextState: VerifiedBadgeState, newWalletBalance?: number | null) => void;
  onShowToast?: (msg: string) => void;
}

const FALLBACK_BADGE_QUOTES: VerifiedBadgeQuote[] = [
  {
    badgeColor: 'blue',
    badgeLabel: 'Verified Blue',
    billingPeriod: 'monthly',
    periodLabel: 'Monthly',
    periodShortLabel: '1 month',
    durationDays: 30,
    amountNgn: 6000,
    originalAmountNgn: 10000,
    discountPercent: 40,
  },
  {
    badgeColor: 'blue',
    badgeLabel: 'Verified Blue',
    billingPeriod: 'yearly',
    periodLabel: 'Yearly',
    periodShortLabel: '1 year',
    durationDays: 365,
    amountNgn: 55000,
    originalAmountNgn: 100000,
    discountPercent: 45,
  },
  {
    badgeColor: 'gold',
    badgeLabel: 'Executive Gold',
    billingPeriod: 'monthly',
    periodLabel: 'Monthly',
    periodShortLabel: '1 month',
    durationDays: 30,
    amountNgn: 9000,
    originalAmountNgn: 15000,
    discountPercent: 40,
  },
  {
    badgeColor: 'gold',
    badgeLabel: 'Executive Gold',
    billingPeriod: 'yearly',
    periodLabel: 'Yearly',
    periodShortLabel: '1 year',
    durationDays: 365,
    amountNgn: 80000,
    originalAmountNgn: 150000,
    discountPercent: 47,
  },
  {
    badgeColor: 'red',
    badgeLabel: 'Apex Red',
    billingPeriod: 'monthly',
    periodLabel: 'Monthly',
    periodShortLabel: '1 month',
    durationDays: 30,
    amountNgn: 12000,
    originalAmountNgn: 20000,
    discountPercent: 40,
  },
  {
    badgeColor: 'red',
    badgeLabel: 'Apex Red',
    billingPeriod: 'yearly',
    periodLabel: 'Yearly',
    periodShortLabel: '1 year',
    durationDays: 365,
    amountNgn: 100000,
    originalAmountNgn: 190000,
    discountPercent: 47,
  },
];

export function VerifiedBadgeModal({
  open,
  isAuthenticated,
  walletBalance,
  userEmail,
  userName,
  userAvatar,
  badgeState,
  onClose,
  onRequireAuth,
  onOpenTopUp,
  onBadgeActivated,
  onShowToast,
}: VerifiedBadgeModalProps) {
  const [selectedColor, setSelectedColor] = useState<VerifiedBadgeColor>('blue');
  const [selectedPeriod, setSelectedPeriod] = useState<BadgeBillingPeriod>('monthly');
  const [submittingWallet, setSubmittingWallet] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (badgeState?.badgeColor) {
      setSelectedColor(badgeState.badgeColor);
    }
  }, [open, badgeState?.badgeColor]);

  const quote = useMemo<VerifiedBadgeQuote>(() => {
    const plans = badgeState?.plans?.length ? badgeState.plans : FALLBACK_BADGE_QUOTES;
    const match = plans.find(
      (p) => p.badgeColor === selectedColor && p.billingPeriod === selectedPeriod
    );
    if (match) return match;
    return (
      FALLBACK_BADGE_QUOTES.find(
        (p) => p.badgeColor === selectedColor && p.billingPeriod === selectedPeriod
      ) || FALLBACK_BADGE_QUOTES[0]
    );
  }, [selectedColor, selectedPeriod, badgeState?.plans]);

  if (!open) return null;

  const paystackConfigured = badgeState?.paystackConfigured !== false;
  const canPayFromWallet = walletBalance >= quote.amountNgn;

  const getBearerHeaders = async (): Promise<Record<string, string>> => {
    const sb = getActiveSupabaseClient() || (await ensureSupabaseClient());
    let token: string | undefined;
    if (sb) {
      try {
        const { data } = await sb.auth.getSession();
        token = data.session?.access_token;
      } catch {
        // non-blocking
      }
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  const handleWalletSubscribe = async () => {
    setSubmittingWallet(true);
    setError(null);
    try {
      const headers = await getBearerHeaders();
      const res = await fetch('/api/badge/subscribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          badgeColor: selectedColor,
          billingPeriod: selectedPeriod,
        }),
      });
      const data = await parseJsonResponse<
        VerifiedBadgeState & {
          ok?: boolean;
          walletBalance?: number | null;
          error?: string;
        }
      >(res);

      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not activate Verified Badge from wallet.');
        return;
      }

      onShowToast?.(`${quote.badgeLabel} unlocked & verified!`);
      onBadgeActivated?.(data, data.walletBalance);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process wallet payment');
    } finally {
      setSubmittingWallet(false);
    }
  };

  const handleStartCheckout = async () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google or Email to bind your Verified Badge to your account', () => {
        // Resume
      });
      return;
    }

    setCheckoutBusy(true);
    setError(null);

    try {
      const headers = await getBearerHeaders();
      const res = await fetch('/api/badge/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          badgeColor: selectedColor,
          billingPeriod: selectedPeriod,
        }),
      });

      const data = await parseJsonResponse<{
        configured?: boolean;
        authorization_url?: string;
        reference?: string;
        error?: string;
      }>(res);

      if (!res.ok || !data.configured || !data.authorization_url) {
        setError(data.error || 'Direct payment gateway is unavailable right now.');
        return;
      }

      if (data.reference) {
        try {
          localStorage.setItem('veribox_pending_badge_ref', data.reference);
        } catch {
          // ignore
        }
      }

      window.location.href = data.authorization_url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to launch checkout');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handlePrimaryClick = () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google or Email to bind your Verified Badge to your account', () => {
        // Resume
      });
      return;
    }
    if (canPayFromWallet) {
      void handleWalletSubscribe();
      return;
    }
    const shortfall = Math.max(100, quote.amountNgn - walletBalance);
    const intent: PendingUnlockIntent = {
      kind: 'badge',
      badgeColor: selectedColor,
      billingPeriod: selectedPeriod,
      requiredAmount: quote.amountNgn,
      label: `${quote.badgeLabel} (${quote.periodLabel})`,
      createdAt: Date.now(),
    };
    onClose();
    onOpenTopUp(shortfall, intent);
  };

  const displayName = userName || (userEmail ? userEmail.split('@')[0] : 'VeriBox Member');

  return (
    <div
      data-custom-backdrop="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verified-badge-modal-title"
    >
      <div
        data-custom-backdrop="true"
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-[420px] flex-col overflow-hidden rounded-[28px] border border-[#D4AF37]/60 bg-gradient-to-b from-[#1E1911] via-[#14110C] to-[#0A0906] text-[#FAF6EC] shadow-[0_24px_80px_rgba(0,0,0,0.9)]">
        {/* Ambient Top Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full bg-[#D4AF37]/15 blur-3xl"
        />

        {/* Top Header */}
        <div className="relative flex items-center justify-between px-5 pt-4 pb-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[#F5D77A]">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            <p className="text-xs font-bold text-[#EAE2CF]">Account Verification</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D4AF37]/40 bg-white/10 text-[#FAF6EC] hover:bg-white/20 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Inner Scroll Body */}
        <div className="app-scroll-region relative flex-1 px-4 pb-5 pt-2 sm:px-5 space-y-4">
          <div className="text-center space-y-1">
            <h2
              id="verified-badge-modal-title"
              className="font-display text-2xl font-black text-[#F5D77A] tracking-tight"
            >
              Get Verified on VeriBox
            </h2>
            <p className="text-xs text-[#C5BBA4] leading-relaxed">
              Stand out with an official verified badge beside your name across chats, mailboxes, and admin logs.
            </p>
          </div>

          {/* Live Preview Card */}
          <div className="rounded-2xl border border-[#D4AF37]/40 bg-[#16130E] p-4 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9E9582] mb-2.5">
              Live Profile Preview
            </p>
            <div className="inline-flex items-center gap-3 rounded-2xl border border-[#D4AF37]/35 bg-[#0A0906] px-4 py-2.5 shadow-inner">
              {userAvatar ? (
                <img
                  src={userAvatar}
                  alt={displayName}
                  className="h-9 w-9 rounded-full border border-[#D4AF37]/50 object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#D4AF37]/50 bg-[#251E13] font-bold text-[#F5D77A]">
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-sm text-[#FAF6EC] truncate max-w-[170px]">
                    {displayName}
                  </span>
                  <VerifiedBadge size="md" color={selectedColor} />
                </div>
                <p className="text-[11px] font-mono text-[#A89F8C] truncate max-w-[170px]">
                  {userEmail || 'verified.member@veribox.app'}
                </p>
              </div>
            </div>
          </div>

          {/* Color Chooser (Blue, Gold, Red) */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-[#FAF6EC]">Choose Badge Color</span>
            <div className="grid grid-cols-3 gap-2">
              {/* Blue */}
              <button
                type="button"
                onClick={() => setSelectedColor('blue')}
                className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors cursor-pointer ${
                  selectedColor === 'blue'
                    ? 'border-[#1D9BF0] bg-[#1D9BF0]/15 text-white shadow-xs'
                    : 'border-white/10 bg-[#12100B] text-[#9E9582] hover:border-white/25'
                }`}
              >
                <VerifiedBadge size="lg" color="blue" />
                <span className="text-xs font-black">Classic Blue</span>
                <span className="text-[10px] opacity-75">From ₦6,000</span>
              </button>

              {/* Gold */}
              <button
                type="button"
                onClick={() => setSelectedColor('gold')}
                className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors cursor-pointer ${
                  selectedColor === 'gold'
                    ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#FCE69B] shadow-xs'
                    : 'border-white/10 bg-[#12100B] text-[#9E9582] hover:border-white/25'
                }`}
              >
                <VerifiedBadge size="lg" color="gold" />
                <span className="text-xs font-black">Executive Gold</span>
                <span className="text-[10px] opacity-75">From ₦9,000</span>
              </button>

              {/* Red */}
              <button
                type="button"
                onClick={() => setSelectedColor('red')}
                className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors cursor-pointer ${
                  selectedColor === 'red'
                    ? 'border-[#EF4444] bg-[#EF4444]/15 text-rose-200 shadow-xs'
                    : 'border-white/10 bg-[#12100B] text-[#9E9582] hover:border-white/25'
                }`}
              >
                <VerifiedBadge size="lg" color="red" />
                <span className="text-xs font-black">VIP Red</span>
                <span className="text-[10px] opacity-75">From ₦12,000</span>
              </button>
            </div>
          </div>

          {/* Period Chooser (Monthly vs Yearly) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#FAF6EC]">Billing Period</span>
              <span className="text-[10px] font-bold text-[#D4AF37]">
                Save up to 30% yearly
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSelectedPeriod('monthly')}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                  selectedPeriod === 'monthly'
                    ? 'border-[#D4AF37] bg-[#2A2315] text-[#FAF6EC]'
                    : 'border-white/10 bg-[#12100B] text-[#9E9582] hover:border-white/25'
                }`}
              >
                <div className="text-left">
                  <p className="text-xs font-bold">Monthly</p>
                  <p className="text-[11px] opacity-75">30 days badge</p>
                </div>
                {selectedPeriod === 'monthly' && <Check className="h-4 w-4 text-[#D4AF37]" />}
              </button>

              <button
                type="button"
                onClick={() => setSelectedPeriod('yearly')}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                  selectedPeriod === 'yearly'
                    ? 'border-[#D4AF37] bg-[#2A2315] text-[#FCE69B]'
                    : 'border-white/10 bg-[#12100B] text-[#9E9582] hover:border-white/25'
                }`}
              >
                <div className="text-left">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold">Yearly</p>
                    <span className="rounded bg-[#D4AF37] px-1 py-0.2 text-[9px] font-black text-[#0A0906]">
                      SAVE
                    </span>
                  </div>
                  <p className="text-[11px] opacity-75">365 days badge</p>
                </div>
                {selectedPeriod === 'yearly' && <Check className="h-4 w-4 text-[#D4AF37]" />}
              </button>
            </div>
          </div>

          {/* Price Summary */}
          <div className="rounded-2xl border border-[#D4AF37]/35 bg-[#0C0B08] p-3.5 space-y-2">
            <div className="flex items-baseline justify-between">
              <div>
                <span className="font-display text-2xl font-black text-[#F5D77A] tabular-nums">
                  ₦{quote.amountNgn.toLocaleString('en-US')}
                </span>
                <span className="text-xs text-[#A89F8C]"> / {quote.periodShortLabel}</span>
              </div>
              <span className="font-mono text-xs text-[#8A7F6A] line-through tabular-nums">
                ₦{quote.originalAmountNgn.toLocaleString('en-US')}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[#A89F8C] leading-snug">
                Uses your top Wallet Balance or direct Paystack checkout.
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[#BDB39E] tabular-nums">
                <Wallet className="h-3 w-3 text-[#D4AF37]" />
                <span>Wallet: ₦{walletBalance.toLocaleString('en-US')}</span>
              </span>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 p-2.5 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          {/* Primary Checkout / Wallet Button */}
          <button
            type="button"
            disabled={checkoutBusy || submittingWallet}
            onClick={handlePrimaryClick}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#FCE69B] via-[#E5BE5C] to-[#D4AF37] px-5 py-3 text-sm font-black text-[#0A0906] shadow-lg transition-transform hover:brightness-105 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
          >
            {submittingWallet || checkoutBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#0A0906]" />
                <span>
                  {checkoutBusy ? 'Opening Paystack...' : 'Activating Badge...'}
                </span>
              </>
            ) : !isAuthenticated ? (
              <>
                <ShieldCheck className="h-4 w-4 stroke-[2.5]" />
                <span>Sign In to Get Verified</span>
              </>
            ) : canPayFromWallet ? (
              <>
                <ShieldCheck className="h-4 w-4 stroke-[2.5]" />
                <span>
                  Unlock {quote.badgeLabel} · Use Wallet ₦{quote.amountNgn.toLocaleString('en-US')}
                </span>
              </>
            ) : (
              <>
                <Wallet className="h-4 w-4 stroke-[2.5]" />
                <span>
                  Top Up Wallet &amp; Unlock (Need ₦{Math.max(100, quote.amountNgn - walletBalance).toLocaleString('en-US')})
                </span>
              </>
            )}
          </button>

          {isAuthenticated && paystackConfigured && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#A89F8C]">
              <button
                type="button"
                disabled={checkoutBusy || submittingWallet}
                onClick={() => void handleStartCheckout()}
                className="underline decoration-[#D4AF37]/60 hover:text-[#FCE69B] cursor-pointer"
              >
                {canPayFromWallet
                  ? 'Or pay via Paystack (Card / Bank)'
                  : `Or pay ₦${quote.amountNgn.toLocaleString('en-US')} directly via Paystack`}
              </button>
              <span>Instant verification</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
