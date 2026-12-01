import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import type {
  BadgeBillingPeriod,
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
  onOpenTopUp: (suggestedAmount?: number, hintLabel?: string) => void;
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
  const [selectingOwned, setSelectingOwned] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const activeOwned = badgeState?.subscription?.activeColor || badgeState?.badgeColor;
    if (activeOwned === 'blue' || activeOwned === 'gold' || activeOwned === 'red') {
      setSelectedColor(activeOwned);
    }
  }, [open, badgeState?.subscription?.activeColor, badgeState?.badgeColor]);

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

  const nowMs = Date.now();
  const getOwnedColorInfo = (color: VerifiedBadgeColor) => {
    const entry = badgeState?.ownedColors?.[color] || null;
    const expMs = entry?.expiresAt ? Date.parse(entry.expiresAt) : 0;
    const isActive = Boolean(entry && Number.isFinite(expMs) && expMs > nowMs);
    const daysLeft = isActive ? Math.max(1, Math.ceil((expMs - nowMs) / 86_400_000)) : 0;
    const isExpired = Boolean(entry && !isActive);
    return { entry, expMs, isActive, daysLeft, isExpired };
  };

  const selectedOwned = getOwnedColorInfo(selectedColor);
  const equippedColor = badgeState?.subscription?.activeColor || badgeState?.badgeColor || null;
  const isCurrentlyWearingSelected = Boolean(
    selectedOwned.isActive && equippedColor === selectedColor
  );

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

  const handleSelectOwnedBadge = async () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in to switch your Verified Badge color', () => {
        // Resume
      });
      return;
    }
    setSelectingOwned(true);
    setError(null);
    try {
      const headers = await getBearerHeaders();
      const res = await fetch('/api/badge/select', {
        method: 'POST',
        headers,
        body: JSON.stringify({ badgeColor: selectedColor }),
      });
      const data = await parseJsonResponse<
        VerifiedBadgeState & { ok?: boolean; error?: string }
      >(res);
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not switch badge color.');
        return;
      }
      onShowToast?.(`${quote.badgeLabel} is now selected on your profile!`);
      onBadgeActivated?.(data, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch badge color');
    } finally {
      setSelectingOwned(false);
    }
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

    if (selectedOwned.isActive) {
      if (isCurrentlyWearingSelected) {
        onClose();
        return;
      }
      void handleSelectOwnedBadge();
      return;
    }

    if (canPayFromWallet) {
      void handleWalletSubscribe();
      return;
    }

    const shortfall = Math.max(100, quote.amountNgn - walletBalance);
    onClose();
    onOpenTopUp(shortfall, `${quote.badgeLabel} (${quote.periodLabel})`);
  };

  const handleExtendOwnedClick = () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in to extend your Verified Badge', () => {
        // Resume
      });
      return;
    }
    if (canPayFromWallet) {
      void handleWalletSubscribe();
      return;
    }
    const shortfall = Math.max(100, quote.amountNgn - walletBalance);
    onClose();
    onOpenTopUp(shortfall, `${quote.badgeLabel} (${quote.periodLabel})`);
  };

  const displayName = userName || (userEmail ? userEmail.split('@')[0] : 'VeriBox Member');

  const colorCards: Array<{
    color: VerifiedBadgeColor;
    title: string;
    fromLabel: string;
    activeClass: string;
  }> = [
    {
      color: 'blue',
      title: 'Classic Blue',
      fromLabel: 'From ₦6,000',
      activeClass: 'border-[#1D9BF0] bg-[#1D9BF0]/15 text-white shadow-xs',
    },
    {
      color: 'gold',
      title: 'Executive Gold',
      fromLabel: 'From ₦9,000',
      activeClass: 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#FCE69B] shadow-xs',
    },
    {
      color: 'red',
      title: 'VIP Red',
      fromLabel: 'From ₦12,000',
      activeClass: 'border-[#EF4444] bg-[#EF4444]/15 text-rose-200 shadow-xs',
    },
  ];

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
              Buy your preferred badge color &amp; duration. Purchased colors stay yours to switch anytime until their expiry date.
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
              {colorCards.map((card) => {
                const info = getOwnedColorInfo(card.color);
                const isSelected = selectedColor === card.color;
                return (
                  <button
                    key={card.color}
                    type="button"
                    onClick={() => setSelectedColor(card.color)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? card.activeClass
                        : 'border-white/10 bg-[#12100B] text-[#9E9582] hover:border-white/25'
                    }`}
                  >
                    <VerifiedBadge size="lg" color={card.color} />
                    <span className="text-xs font-black">{card.title}</span>
                    {info.isActive ? (
                      <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                        {equippedColor === card.color ? `Wearing · ${info.daysLeft}d` : `Owned · ${info.daysLeft}d`}
                      </span>
                    ) : info.isExpired ? (
                      <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        Expired
                      </span>
                    ) : (
                      <span className="text-[10px] opacity-75">{card.fromLabel}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Period Chooser (Monthly vs Yearly) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#FAF6EC]">Billing Period</span>
              <span className="text-[10px] font-bold text-[#D4AF37]">
                Auto-locks on expiry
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

          {/* Owned Status Banner OR Price Summary */}
          {selectedOwned.isActive ? (
            <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/12 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="text-xs font-black">
                    {quote.badgeLabel} Already Bought
                  </span>
                </div>
                <span className="font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                  {selectedOwned.daysLeft}d left
                </span>
              </div>
              <p className="text-[11px] text-emerald-100/85">
                Active until{' '}
                {new Date(selectedOwned.expMs).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
                . You can wear or switch to it at no extra cost until expiry.
              </p>
              <div className="flex items-center justify-between text-[11px] text-[#BDB39E] pt-1 border-t border-emerald-500/20">
                <span>Wallet Balance</span>
                <span className="font-mono font-bold tabular-nums">
                  ₦{walletBalance.toLocaleString('en-US')}
                </span>
              </div>
            </div>
          ) : (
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
                  Exact ₦{quote.amountNgn.toLocaleString('en-US')} required in Wallet (nothing deducted automatically on deposit).
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[#BDB39E] tabular-nums">
                  <Wallet className="h-3 w-3 text-[#D4AF37]" />
                  <span>Wallet: ₦{walletBalance.toLocaleString('en-US')}</span>
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 p-2.5 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          {/* Primary Action Button */}
          <button
            type="button"
            disabled={checkoutBusy || submittingWallet || selectingOwned}
            onClick={handlePrimaryClick}
            className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-black shadow-lg transition-transform hover:brightness-105 active:scale-[0.99] disabled:opacity-60 cursor-pointer ${
              selectedOwned.isActive
                ? 'bg-emerald-500 text-[#05140C]'
                : 'bg-gradient-to-r from-[#FCE69B] via-[#E5BE5C] to-[#D4AF37] text-[#0A0906]'
            }`}
          >
            {submittingWallet || checkoutBusy || selectingOwned ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {selectingOwned
                    ? 'Switching Badge...'
                    : checkoutBusy
                      ? 'Opening Paystack...'
                      : 'Buying Badge...'}
                </span>
              </>
            ) : !isAuthenticated ? (
              <>
                <ShieldCheck className="h-4 w-4 stroke-[2.5]" />
                <span>Sign In to Get Verified</span>
              </>
            ) : selectedOwned.isActive ? (
              isCurrentlyWearingSelected ? (
                <>
                  <CheckCircle2 className="h-4 w-4 stroke-[2.5]" />
                  <span>Currently Active · Done</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 stroke-[2.5]" />
                  <span>Select {quote.badgeLabel} (Free · Already Bought)</span>
                </>
              )
            ) : canPayFromWallet ? (
              <>
                <ShieldCheck className="h-4 w-4 stroke-[2.5]" />
                <span>
                  Buy {quote.badgeLabel} · Use Wallet ₦{quote.amountNgn.toLocaleString('en-US')}
                </span>
              </>
            ) : (
              <>
                <Wallet className="h-4 w-4 stroke-[2.5]" />
                <span>
                  Deposit to Wallet (Need ₦{Math.max(100, quote.amountNgn - walletBalance).toLocaleString('en-US')} more)
                </span>
              </>
            )}
          </button>

          {/* Optional Extend Button for Already-Owned Color */}
          {isAuthenticated && selectedOwned.isActive && (
            <button
              type="button"
              disabled={submittingWallet || checkoutBusy || selectingOwned}
              onClick={handleExtendOwnedClick}
              className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/40 bg-[#1A160D] px-4 py-2 text-xs font-bold text-[#FCE69B] hover:bg-[#251E13] cursor-pointer"
            >
              {canPayFromWallet
                ? `Extend ${quote.badgeLabel} (+${quote.periodShortLabel} · Use Wallet ₦${quote.amountNgn.toLocaleString('en-US')})`
                : `Extend ${quote.badgeLabel} (Deposit ₦${Math.max(100, quote.amountNgn - walletBalance).toLocaleString('en-US')} more)`}
            </button>
          )}

          {isAuthenticated && paystackConfigured && !selectedOwned.isActive && (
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
              <span>Expires cleanly after period</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
