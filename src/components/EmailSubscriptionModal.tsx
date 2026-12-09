import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Crown,
  Loader2,
  Lock,
  MailCheck,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import type {
  EmailCreatorBillingPeriod,
  EmailCreatorBonusChoice,
  EmailCreatorPlanQuote,
  EmailCreatorSubscriptionState,
} from '../types';
import { parseJsonResponse } from '../utils/apiFetch';
import { ensureSupabaseClient, getActiveSupabaseClient } from '../utils/supabase';

interface EmailSubscriptionModalProps {
  open: boolean;
  isAuthenticated: boolean;
  isOwnerAdmin?: boolean;
  walletBalance: number;
  subscriptionState: EmailCreatorSubscriptionState | null;
  expiredNotice?: boolean;
  onClose: () => void;
  onRequireAuth: (reason: string, resumeAfterAuth: () => void) => void;
  onOpenTopUp: (suggestedAmount?: number, hintLabel?: string) => void;
  onSubscriptionActivated: (
    nextState: EmailCreatorSubscriptionState,
    newWalletBalance?: number | null
  ) => void;
  onStartCreating?: () => void;
  onShowToast?: (msg: string) => void;
}

const DEFAULT_FALLBACK_RATE = 1600;

function makeFallbackQuote(
  billingPeriod: EmailCreatorBillingPeriod,
  bonusChoice: EmailCreatorBonusChoice,
  usdToNgn: number
): EmailCreatorPlanQuote {
  const table: Record<
    EmailCreatorBillingPeriod,
    {
      periodLabel: string;
      periodShortLabel: string;
      baseMonths: number;
      durationDays: number;
      bonusDays: number;
      amountUsd: number;
      originalAmountUsd: number;
    }
  > = {
    monthly: {
      periodLabel: 'Monthly',
      periodShortLabel: '1 month',
      baseMonths: 1,
      durationDays: 30,
      bonusDays: 5,
      amountUsd: 8,
      originalAmountUsd: 16,
    },
    '2months': {
      periodLabel: '2 Months',
      periodShortLabel: '2 months',
      baseMonths: 2,
      durationDays: 60,
      bonusDays: 10,
      amountUsd: 15,
      originalAmountUsd: 32,
    },
    yearly: {
      periodLabel: 'Yearly',
      periodShortLabel: '1 year',
      baseMonths: 12,
      durationDays: 365,
      bonusDays: 45,
      amountUsd: 35,
      originalAmountUsd: 96,
    },
    '3years': {
      periodLabel: '3 Years',
      periodShortLabel: '3 years',
      baseMonths: 36,
      durationDays: 1095,
      bonusDays: 90,
      amountUsd: 54,
      originalAmountUsd: 288,
    },
  };

  const meta = table[billingPeriod];
  const safeRate = Number.isFinite(usdToNgn) && usdToNgn > 100 ? usdToNgn : DEFAULT_FALLBACK_RATE;
  const bonusDays = bonusChoice === 'bonus_time' ? meta.bonusDays : 0;
  const totalDays = meta.durationDays + bonusDays;
  const amountNgn = Math.max(100, Math.round((meta.amountUsd * safeRate) / 100) * 100);
  const originalAmountNgn = Math.max(
    amountNgn + 100,
    Math.round((meta.originalAmountUsd * safeRate) / 100) * 100
  );
  const discountPercent = Math.max(
    10,
    Math.round(((meta.originalAmountUsd - meta.amountUsd) / meta.originalAmountUsd) * 100)
  );
  const effectiveMonths = Math.max(1, meta.baseMonths + bonusDays / 30);
  const perMonthUsd = Math.round((meta.amountUsd / effectiveMonths) * 100) / 100;
  const perMonthNgn = Math.max(100, Math.round(amountNgn / effectiveMonths));

  return {
    billingPeriod,
    periodLabel: meta.periodLabel,
    periodShortLabel: meta.periodShortLabel,
    bonusChoice,
    baseMonths: meta.baseMonths,
    durationDays: meta.durationDays,
    bonusDays,
    totalDays,
    amountUsd: meta.amountUsd,
    originalAmountUsd: meta.originalAmountUsd,
    amountNgn,
    originalAmountNgn,
    usdToNgn: Math.round(safeRate),
    discountPercent,
    perMonthUsd,
    perMonthNgn,
  };
}

export function EmailSubscriptionModal({
  open,
  isAuthenticated,
  isOwnerAdmin = false,
  walletBalance,
  subscriptionState,
  expiredNotice = false,
  onClose,
  onRequireAuth,
  onOpenTopUp,
  onSubscriptionActivated,
  onStartCreating,
  onShowToast,
}: EmailSubscriptionModalProps) {
  const [billingPeriod, setBillingPeriod] = useState<EmailCreatorBillingPeriod>('yearly');
  const [bonusChoice, setBonusChoice] = useState<EmailCreatorBonusChoice>('bonus_time');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [checkoutBusy, setCheckoutBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const activeSub =
      subscriptionState?.active &&
      subscriptionState.subscription?.expiresAt &&
      Date.parse(subscriptionState.subscription.expiresAt) > Date.now()
        ? subscriptionState.subscription
        : null;
    if (activeSub?.billingPeriod) {
      setBillingPeriod(activeSub.billingPeriod);
    } else {
      setBillingPeriod('yearly');
    }
  }, [open, subscriptionState?.active, subscriptionState?.subscription]);

  const usdToNgn = subscriptionState?.usdToNgn || DEFAULT_FALLBACK_RATE;

  const quote = useMemo(() => {
    const exact = subscriptionState?.plans?.find(
      (p) => p.billingPeriod === billingPeriod && p.bonusChoice === bonusChoice
    );
    if (exact) return exact;
    return makeFallbackQuote(billingPeriod, bonusChoice, usdToNgn);
  }, [billingPeriod, bonusChoice, subscriptionState?.plans, usdToNgn]);

  const maxHeroDiscount = useMemo(() => {
    const all = subscriptionState?.plans?.length
      ? subscriptionState.plans
      : [makeFallbackQuote('3years', 'bonus_time', usdToNgn)];
    return all.reduce((max, item) => Math.max(max, item.discountPercent), 81);
  }, [subscriptionState?.plans, usdToNgn]);

  if (!open) return null;

  const nowMs = Date.now();
  const subExpMs = subscriptionState?.subscription?.expiresAt
    ? Date.parse(subscriptionState.subscription.expiresAt)
    : 0;
  const isCurrentlyActive = Boolean(
    subscriptionState?.active &&
      subscriptionState.subscription &&
      Number.isFinite(subExpMs) &&
      subExpMs > nowMs
  );
  const activeSub = isCurrentlyActive ? subscriptionState?.subscription : null;
  const activeDaysLeft = isCurrentlyActive
    ? Math.max(1, Math.ceil((subExpMs - nowMs) / 86_400_000))
    : 0;
  const isAlreadyUnlocked = Boolean(isOwnerAdmin || isCurrentlyActive);

  const paystackConfigured = Boolean(subscriptionState?.paystackConfigured);
  const canPayFromWallet = walletBalance >= quote.amountNgn;

  const getBearerHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const sb = getActiveSupabaseClient() || (await ensureSupabaseClient());
    if (sb) {
      try {
        const { data } = await sb.auth.getSession();
        if (data.session?.access_token) {
          headers.Authorization = `Bearer ${data.session.access_token}`;
        }
      } catch {
        // non-blocking
      }
    }
    return headers;
  };

  const executeWalletSubscribe = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const headers = await getBearerHeaders();
      const res = await fetch('/api/email-pass/subscribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          billingPeriod,
          bonusChoice,
        }),
      });
      const data = await parseJsonResponse<
        EmailCreatorSubscriptionState & {
          ok?: boolean;
          walletBalance?: number | null;
          error?: string;
        }
      >(res);

      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not activate Email Creator Pass');
        return;
      }

      onShowToast?.(
        `Custom Email Pass unlocked! Active for ${quote.totalDays} days.`
      );
      onSubscriptionActivated(data, data.walletBalance);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to process Email Creator Pass payment'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const executeDirectCheckout = async () => {
    setCheckoutBusy(true);
    setError(null);
    try {
      const headers = await getBearerHeaders();
      const res = await fetch('/api/email-pass/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          billingPeriod,
          bonusChoice,
        }),
      });
      const data = await parseJsonResponse<{
        configured?: boolean;
        authorization_url?: string;
        reference?: string;
        error?: string;
      }>(res);

      if (!res.ok || !data.configured || !data.authorization_url) {
        setError(
          data.error || 'Direct checkout is unavailable right now. Please top up your wallet.'
        );
        return;
      }

      if (data.reference) {
        try {
          localStorage.setItem('veribox_pending_email_pass_ref', data.reference);
        } catch {
          // non-blocking
        }
      }
      window.location.href = data.authorization_url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start checkout');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handlePrimaryDealClick = () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google or Email to unlock Custom Email Creation', () => {
        // Modal reopens cleanly
      });
      return;
    }

    if (isAlreadyUnlocked) {
      onClose();
      onStartCreating?.();
      return;
    }

    if (canPayFromWallet) {
      void executeWalletSubscribe();
      return;
    }

    const shortfall = Math.max(100, quote.amountNgn - walletBalance);
    onClose();
    onOpenTopUp(
      shortfall,
      `Email Creator Pass · $${quote.amountUsd} (${quote.periodLabel})`
    );
  };

  const handleExtendOrPayClick = () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in to extend your Email Creator Pass', () => {
        // Resume
      });
      return;
    }
    if (canPayFromWallet) {
      void executeWalletSubscribe();
      return;
    }
    const shortfall = Math.max(100, quote.amountNgn - walletBalance);
    onClose();
    onOpenTopUp(
      shortfall,
      `Extend Email Creator Pass · $${quote.amountUsd} (${quote.periodLabel})`
    );
  };

  const PERIOD_OPTIONS: Array<{
    id: EmailCreatorBillingPeriod;
    label: string;
    priceTag: string;
  }> = [
    { id: '3years', label: '3 Years', priceTag: '$54' },
    { id: 'yearly', label: 'Yearly', priceTag: '$35' },
    { id: '2months', label: '2 Months', priceTag: '$15' },
    { id: 'monthly', label: 'Monthly', priceTag: '$8' },
  ];

  const isExpiredOrRenewing = Boolean(
    (expiredNotice || subscriptionState?.expired) && !isCurrentlyActive
  );

  return (
    <div
      data-custom-backdrop="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-pass-title"
    >
      <div
        data-custom-backdrop="true"
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Luminous Gold Promo Sheet (Matched to Wallpaper Pass Design) */}
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-[28px] border border-[#D4AF37]/60 bg-gradient-to-b from-[#1D1912] via-[#13110C] to-[#0D0B08] text-[#FAF6EC] shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
        {/* Subtle Gold Ambient Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-48 w-80 -translate-x-1/2 rounded-full bg-[#D4AF37]/14 blur-3xl"
        />

        {/* Top Row: Offer Subtitle + Close Button */}
        <div className="relative flex items-center justify-between px-5 pt-4 pb-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[#F5D77A]">
              <Crown className="h-3.5 w-3.5" />
            </span>
            <p className="text-xs font-bold tracking-wide text-[#EAE2CF] truncate">
              {isExpiredOrRenewing
                ? 'Pass Expired · Renew to Unlock'
                : isCurrentlyActive
                  ? `Active Email Pass · ${activeDaysLeft}d remaining`
                  : 'Custom Email Creator Pass'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Email Creator Pass modal"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#D4AF37]/40 bg-white/10 text-[#FAF6EC] hover:bg-white/20 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Inner Body */}
        <div className="app-scroll-region relative flex-1 px-4 pb-5 pt-1 sm:px-5 space-y-3.5">
          {/* Overlapping Gold Hero Header */}
          <div className="relative flex flex-col items-center pt-1 pb-0.5 text-center select-none">
            <span
              aria-hidden="true"
              className="font-display text-[22px] sm:text-[26px] font-black uppercase tracking-[0.06em] text-white/30 leading-none"
            >
              CUSTOM EMAIL PASS
            </span>
            <div className="-mt-3 flex items-baseline justify-center gap-2">
              <span className="font-display text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                UP TO
              </span>
              <span className="font-display text-[52px] sm:text-[60px] font-black leading-none tracking-tight bg-gradient-to-b from-[#FCE69B] via-[#E5BE5C] to-[#C29631] bg-clip-text text-transparent drop-shadow-[0_0_16px_rgba(245,215,122,0.55)] tabular-nums">
                {maxHeroDiscount}%
              </span>
              <span className="font-display text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                OFF
              </span>
            </div>
            <h2 id="email-pass-title" className="sr-only">
              Custom Email Creator Pass Subscription
            </h2>
          </div>

          {isCurrentlyActive && activeSub && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-100">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
              <div className="min-w-0">
                <p className="font-black text-emerald-200">
                  Custom Email Creator Unlocked ({activeDaysLeft}d left)
                </p>
                <p className="text-[11px] text-emerald-100/80">
                  Active until{' '}
                  {new Date(subExpMs).toLocaleDateString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                  . Create custom password-protected mailboxes anytime until expiry.
                </p>
              </div>
            </div>
          )}

          {isExpiredOrRenewing && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/12 px-3 py-2 text-[11px] font-semibold text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>
                Your previous Email Creator Pass ended — renew to create new custom mailboxes.
              </span>
            </div>
          )}

          {/* Split Value Comparison Box ("You buy" -> "You get up to") */}
          <div className="relative rounded-2xl border border-[#D4AF37]/45 bg-[#17140E]/90 px-4 py-3.5">
            <div className="grid grid-cols-[1fr_auto_1.25fr] items-center gap-3">
              {/* Left Side: You Buy */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[#BDB39E]">You buy</p>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display text-2xl font-black text-white tabular-nums">
                    {quote.baseMonths}
                  </span>
                  <span className="text-xs font-bold text-[#EAE2CF]">
                    {quote.baseMonths === 1 ? 'month' : 'months'}
                  </span>
                </div>
                <span className="inline-block rounded-md bg-[#D4AF37] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#0A0906]">
                  {quote.discountPercent}% OFF
                </span>
              </div>

              {/* Center Arrow Divider */}
              <div className="flex flex-col items-center justify-center">
                <span className="h-5 w-px bg-[#D4AF37]/35" />
                <span className="my-1 flex h-7 w-7 items-center justify-center rounded-full border border-[#D4AF37]/60 bg-[#241E12] text-[#F5D77A]">
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
                <span className="h-5 w-px bg-[#D4AF37]/35" />
              </div>

              {/* Right Side: You Get */}
              <div className="space-y-1.5 min-w-0">
                <p className="text-[11px] font-semibold text-[#F5D77A]">You get up to</p>
                <p className="font-display text-xl sm:text-[22px] font-black leading-tight text-[#F5D77A] tabular-nums">
                  {bonusChoice === 'bonus_time'
                    ? `${quote.totalDays} days`
                    : `${quote.baseMonths} mo · Priority`}
                </p>
                <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                  <span className="rounded-md border border-[#D4AF37]/40 bg-white/12 px-2 py-0.5 text-white whitespace-nowrap">
                    {quote.durationDays}d pass
                  </span>
                  <span className="text-[#A89F8C]">+</span>
                  <span className="rounded-md border border-[#D4AF37]/50 bg-[#8E6F24]/55 px-2 py-0.5 text-[#FCE69B] whitespace-nowrap">
                    {bonusChoice === 'bonus_time'
                      ? `+${quote.bonusDays}d bonus`
                      : 'Priority OTP'}
                  </span>
                </div>
                <p className="text-[10px] text-[#9E9582]">
                  Personal, Work &amp; Stealth custom accounts included
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Selector Box */}
          <div className="rounded-2xl border border-[#D4AF37]/45 bg-[#0E0C08]/95 p-3.5 sm:p-4 space-y-3">
            {/* Row 1: Included Perks Summary */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/25 bg-[#17140E] px-3 py-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#FAF6EC]">
                <MailCheck className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>Custom @veribox.name.ng Mailboxes</span>
              </span>
              <span className="text-[10px] font-extrabold text-[#FCE69B]">
                Password + 4-Digit Recovery
              </span>
            </div>

            {/* Row 2: Billing Period ($8 Monthly -> $15 2 Months -> $35 Yearly -> $54 3 Years) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#FAF6EC]">Billing period</span>
                <span className="text-[10px] font-semibold text-[#A89F8C]">
                  $8 – $54 · Auto-locks on expiry
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-[#D4AF37]/35 bg-[#17140E] p-1">
                {PERIOD_OPTIONS.map((opt) => {
                  const selected = billingPeriod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-selected={selected ? 'true' : undefined}
                      onClick={() => setBillingPeriod(opt.id)}
                      className={`min-h-[42px] rounded-lg px-1 py-1.5 flex flex-col items-center justify-center transition-colors whitespace-nowrap text-center cursor-pointer ${
                        selected
                          ? 'border border-[#D4AF37]/75 bg-[#352F23] text-white shadow-xs'
                          : 'text-[#9E9582] hover:text-white'
                      }`}
                    >
                      <span className="text-[11px] font-extrabold leading-tight">{opt.label}</span>
                      <span
                        className={`font-mono text-[10px] font-bold leading-tight mt-0.5 ${
                          selected ? 'text-[#FCE69B]' : 'text-[#8D8472]'
                        }`}
                      >
                        {opt.priceTag}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 3: Choose your bonus */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#FAF6EC] shrink-0">
                Choose your bonus
              </span>
              <div className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/35 bg-[#17140E] p-1">
                <button
                  type="button"
                  data-selected={bonusChoice === 'bonus_time' ? 'true' : undefined}
                  onClick={() => setBonusChoice('bonus_time')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    bonusChoice === 'bonus_time'
                      ? 'border border-[#D4AF37]/75 bg-[#352F23] text-[#FCE69B] shadow-xs'
                      : 'text-[#9E9582] hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Extra Days</span>
                </button>
                <button
                  type="button"
                  data-selected={bonusChoice === 'priority_otp' ? 'true' : undefined}
                  onClick={() => setBonusChoice('priority_otp')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    bonusChoice === 'priority_otp'
                      ? 'border border-[#D4AF37]/75 bg-[#352F23] text-[#FCE69B] shadow-xs'
                      : 'text-[#9E9582] hover:text-white'
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  <span>Priority OTP</span>
                </button>
              </div>
            </div>

            {/* Price Line ($USD Plan Price + Live NGN Wallet/Paystack Equivalent) */}
            <div className="pt-1 border-t border-[#D4AF37]/25">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="font-display text-3xl sm:text-[34px] font-black tracking-tight text-white tabular-nums">
                    {isAlreadyUnlocked ? '$0' : `$${quote.amountUsd}`}
                  </span>
                  <div className="flex flex-col leading-tight">
                    {!isAlreadyUnlocked && (
                      <span className="font-mono text-xs text-[#8D8472] line-through tabular-nums">
                        ${quote.originalAmountUsd}
                      </span>
                    )}
                    <span className="text-xs font-bold text-[#FAF6EC]">
                      {isAlreadyUnlocked
                        ? 'Already unlocked on your account'
                        : `/ ${quote.periodShortLabel}`}
                    </span>
                  </div>
                </div>
                {!isAlreadyUnlocked && (
                  <span className="rounded-lg border border-[#D4AF37]/40 bg-[#17140E] px-2.5 py-1 font-mono text-xs font-black text-[#FCE69B] tabular-nums">
                    ₦{quote.amountNgn.toLocaleString('en-US')}
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[#E5BE5C] tabular-nums">
                  {isAlreadyUnlocked
                    ? 'Create custom mailboxes anytime at no extra fee'
                    : `Pays from Naira Wallet / Paystack (~$${quote.perMonthUsd}/mo)`}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[#BDB39E] tabular-nums">
                  <Wallet className="h-3 w-3 text-[#D4AF37]" />
                  <span>Wallet: ₦{walletBalance.toLocaleString('en-US')}</span>
                </span>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" />
                <span>{error}</span>
              </div>
            )}

            {/* Primary CTA Button */}
            <button
              type="button"
              disabled={submitting || checkoutBusy}
              onClick={handlePrimaryDealClick}
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-black shadow-lg transition-transform hover:brightness-105 active:scale-[0.99] disabled:opacity-60 cursor-pointer ${
                isAlreadyUnlocked
                  ? 'bg-emerald-500 text-[#05140C]'
                  : 'bg-gradient-to-r from-[#E6C365] via-[#DFB958] to-[#D4AF37] text-[#110F0A]'
              }`}
            >
              {submitting || checkoutBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {checkoutBusy ? 'Opening Checkout...' : 'Activating Pass...'}
                  </span>
                </>
              ) : !isAuthenticated ? (
                <span>Sign In to Unlock Custom Email</span>
              ) : isAlreadyUnlocked ? (
                <>
                  <MailCheck className="h-4 w-4 stroke-[2.5]" />
                  <span>Create Custom Email Now</span>
                </>
              ) : canPayFromWallet ? (
                <span>
                  Unlock {quote.periodLabel} (${quote.amountUsd}) · Use Wallet ₦
                  {quote.amountNgn.toLocaleString('en-US')}
                </span>
              ) : (
                <span>
                  Deposit to Wallet (Need ₦
                  {Math.max(100, quote.amountNgn - walletBalance).toLocaleString('en-US')} more)
                </span>
              )}
            </button>

            {/* Optional Extend Pass button when already unlocked */}
            {isAuthenticated && isAlreadyUnlocked && !isOwnerAdmin && (
              <button
                type="button"
                disabled={submitting || checkoutBusy}
                onClick={handleExtendOrPayClick}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/40 bg-[#1A160D] px-4 py-2 text-xs font-bold text-[#FCE69B] hover:bg-[#251E13] cursor-pointer"
              >
                {canPayFromWallet
                  ? `Extend Time (+${quote.periodShortLabel} · Wallet ₦${quote.amountNgn.toLocaleString('en-US')})`
                  : `Extend Time (Deposit ₦${Math.max(100, quote.amountNgn - walletBalance).toLocaleString('en-US')} more)`}
              </button>
            )}

            {/* Secondary Option: Direct Paystack Checkout or Hint */}
            {isAuthenticated && !isAlreadyUnlocked && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-[#A89F8C]">
                {paystackConfigured ? (
                  <button
                    type="button"
                    disabled={checkoutBusy || submitting}
                    onClick={() => void executeDirectCheckout()}
                    className="underline decoration-[#D4AF37]/60 hover:text-[#FCE69B] cursor-pointer"
                  >
                    {canPayFromWallet
                      ? 'Or pay via Paystack (Card / Bank)'
                      : `Or pay ₦${quote.amountNgn.toLocaleString('en-US')} ($${quote.amountUsd}) via Paystack`}
                  </button>
                ) : (
                  <span>
                    {canPayFromWallet
                      ? 'Deducts from your Naira wallet on Confirm'
                      : 'Top up Paystack wallet first, then unlock'}
                  </span>
                )}
                <span>Random Generate remains free</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
