import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Crown,
  Image as ImageIcon,
  Loader2,
  Lock,
  Sparkles,
  Upload,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import type {
  WallpaperBillingPeriod,
  WallpaperBonusChoice,
  WallpaperPlanQuote,
  WallpaperPlanTier,
  WallpaperSubscriptionState,
} from '../types';
import { parseJsonResponse } from '../utils/apiFetch';
import { ensureSupabaseClient, getActiveSupabaseClient } from '../utils/supabase';

interface WallpaperSubscriptionModalProps {
  open: boolean;
  isAuthenticated: boolean;
  isOwnerAdmin?: boolean;
  walletBalance: number;
  subscriptionState: WallpaperSubscriptionState | null;
  initialPlanTier?: WallpaperPlanTier;
  expiredNotice?: boolean;
  onClose: () => void;
  onRequireAuth: (reason: string, resumeAfterAuth: () => void) => void;
  onOpenTopUp: (suggestedAmount?: number, hintLabel?: string) => void;
  onSubscriptionActivated: (
    nextState: WallpaperSubscriptionState,
    newWalletBalance?: number | null,
    openPickerImmediately?: boolean
  ) => void;
  onUploadNow?: () => void;
  onShowToast?: (msg: string) => void;
}

const FALLBACK_QUOTES: WallpaperPlanQuote[] = [
  // 1. STANDARD (Picture Only)
  {
    planTier: 'standard',
    planLabel: 'Picture Pass',
    billingPeriod: 'monthly',
    periodLabel: 'Monthly',
    periodShortLabel: '1 month',
    bonusChoice: 'bonus_time',
    baseMonths: 1,
    durationDays: 30,
    bonusDays: 5,
    totalDays: 35,
    amountNgn: 800,
    originalAmountNgn: 1600,
    discountPercent: 50,
    perMonthNgn: 686,
    allowsVideo: false,
    allowsPicture: true,
  },
  {
    planTier: 'standard',
    planLabel: 'Picture Pass',
    billingPeriod: '5months',
    periodLabel: '5 Months',
    periodShortLabel: '5 months',
    bonusChoice: 'bonus_time',
    baseMonths: 5,
    durationDays: 150,
    bonusDays: 20,
    totalDays: 170,
    amountNgn: 3000,
    originalAmountNgn: 6000,
    discountPercent: 50,
    perMonthNgn: 529,
    allowsVideo: false,
    allowsPicture: true,
  },
  {
    planTier: 'standard',
    planLabel: 'Picture Pass',
    billingPeriod: 'yearly',
    periodLabel: 'Yearly',
    periodShortLabel: '1 year',
    bonusChoice: 'bonus_time',
    baseMonths: 12,
    durationDays: 365,
    bonusDays: 45,
    totalDays: 410,
    amountNgn: 6000,
    originalAmountNgn: 12000,
    discountPercent: 50,
    perMonthNgn: 439,
    allowsVideo: false,
    allowsPicture: true,
  },
  {
    planTier: 'standard',
    planLabel: 'Picture Pass',
    billingPeriod: '2years',
    periodLabel: '2 Years',
    periodShortLabel: '2 years',
    bonusChoice: 'bonus_time',
    baseMonths: 24,
    durationDays: 730,
    bonusDays: 90,
    totalDays: 820,
    amountNgn: 10000,
    originalAmountNgn: 24000,
    discountPercent: 58,
    perMonthNgn: 366,
    allowsVideo: false,
    allowsPicture: true,
  },

  // 2. VIDEO ONLY
  {
    planTier: 'video',
    planLabel: 'Video Only Pass',
    billingPeriod: 'monthly',
    periodLabel: 'Monthly',
    periodShortLabel: '1 month',
    bonusChoice: 'bonus_time',
    baseMonths: 1,
    durationDays: 30,
    bonusDays: 7,
    totalDays: 37,
    amountNgn: 1000,
    originalAmountNgn: 2000,
    discountPercent: 50,
    perMonthNgn: 811,
    allowsVideo: true,
    allowsPicture: false,
  },
  {
    planTier: 'video',
    planLabel: 'Video Only Pass',
    billingPeriod: '5months',
    periodLabel: '5 Months',
    periodShortLabel: '5 months',
    bonusChoice: 'bonus_time',
    baseMonths: 5,
    durationDays: 150,
    bonusDays: 25,
    totalDays: 175,
    amountNgn: 3800,
    originalAmountNgn: 7600,
    discountPercent: 50,
    perMonthNgn: 651,
    allowsVideo: true,
    allowsPicture: false,
  },
  {
    planTier: 'video',
    planLabel: 'Video Only Pass',
    billingPeriod: 'yearly',
    periodLabel: 'Yearly',
    periodShortLabel: '1 year',
    bonusChoice: 'bonus_time',
    baseMonths: 12,
    durationDays: 365,
    bonusDays: 50,
    totalDays: 415,
    amountNgn: 7500,
    originalAmountNgn: 15000,
    discountPercent: 50,
    perMonthNgn: 542,
    allowsVideo: true,
    allowsPicture: false,
  },
  {
    planTier: 'video',
    planLabel: 'Video Only Pass',
    billingPeriod: '2years',
    periodLabel: '2 Years',
    periodShortLabel: '2 years',
    bonusChoice: 'bonus_time',
    baseMonths: 24,
    durationDays: 730,
    bonusDays: 100,
    totalDays: 830,
    amountNgn: 12500,
    originalAmountNgn: 28000,
    discountPercent: 55,
    perMonthNgn: 452,
    allowsVideo: true,
    allowsPicture: false,
  },

  // 3. PRO (Video + Picture)
  {
    planTier: 'pro',
    planLabel: 'Video + Picture Pass',
    billingPeriod: 'monthly',
    periodLabel: 'Monthly',
    periodShortLabel: '1 month',
    bonusChoice: 'bonus_time',
    baseMonths: 1,
    durationDays: 30,
    bonusDays: 10,
    totalDays: 40,
    amountNgn: 1500,
    originalAmountNgn: 3000,
    discountPercent: 50,
    perMonthNgn: 1125,
    allowsVideo: true,
    allowsPicture: true,
  },
  {
    planTier: 'pro',
    planLabel: 'Video + Picture Pass',
    billingPeriod: '5months',
    periodLabel: '5 Months',
    periodShortLabel: '5 months',
    bonusChoice: 'bonus_time',
    baseMonths: 5,
    durationDays: 150,
    bonusDays: 35,
    totalDays: 185,
    amountNgn: 5500,
    originalAmountNgn: 11000,
    discountPercent: 50,
    perMonthNgn: 892,
    allowsVideo: true,
    allowsPicture: true,
  },
  {
    planTier: 'pro',
    planLabel: 'Video + Picture Pass',
    billingPeriod: 'yearly',
    periodLabel: 'Yearly',
    periodShortLabel: '1 year',
    bonusChoice: 'bonus_time',
    baseMonths: 12,
    durationDays: 365,
    bonusDays: 60,
    totalDays: 425,
    amountNgn: 10000,
    originalAmountNgn: 22000,
    discountPercent: 55,
    perMonthNgn: 706,
    allowsVideo: true,
    allowsPicture: true,
  },
  {
    planTier: 'pro',
    planLabel: 'Video + Picture Pass',
    billingPeriod: '2years',
    periodLabel: '2 Years',
    periodShortLabel: '2 years',
    bonusChoice: 'bonus_time',
    baseMonths: 24,
    durationDays: 730,
    bonusDays: 120,
    totalDays: 850,
    amountNgn: 17000,
    originalAmountNgn: 40000,
    discountPercent: 58,
    perMonthNgn: 600,
    allowsVideo: true,
    allowsPicture: true,
  },
];

function computeLocalQuote(
  planTier: WallpaperPlanTier,
  billingPeriod: WallpaperBillingPeriod,
  bonusChoice: WallpaperBonusChoice,
  serverPlans?: WallpaperPlanQuote[]
): WallpaperPlanQuote {
  const exact = serverPlans?.find(
    (p) =>
      p.planTier === planTier &&
      p.billingPeriod === billingPeriod &&
      p.bonusChoice === bonusChoice
  );
  if (exact) return exact;

  const base =
    FALLBACK_QUOTES.find(
      (p) => p.planTier === planTier && p.billingPeriod === billingPeriod
    ) || FALLBACK_QUOTES[0];

  if (bonusChoice === 'hd_swaps') {
    return {
      ...base,
      bonusChoice: 'hd_swaps',
      bonusDays: 0,
      totalDays: base.durationDays,
      perMonthNgn: Math.max(100, Math.round(base.amountNgn / Math.max(1, base.baseMonths))),
    };
  }
  return base;
}

export function WallpaperSubscriptionModal({
  open,
  isAuthenticated,
  isOwnerAdmin = false,
  walletBalance,
  subscriptionState,
  initialPlanTier,
  expiredNotice = false,
  onClose,
  onRequireAuth,
  onOpenTopUp,
  onSubscriptionActivated,
  onUploadNow,
  onShowToast,
}: WallpaperSubscriptionModalProps) {
  const [planTier, setPlanTier] = useState<WallpaperPlanTier>(initialPlanTier || 'pro');
  const [billingPeriod, setBillingPeriod] = useState<WallpaperBillingPeriod>('yearly');
  const [bonusChoice, setBonusChoice] = useState<WallpaperBonusChoice>('bonus_time');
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
    if (initialPlanTier) {
      setPlanTier(initialPlanTier);
    } else if (activeSub?.planTier) {
      setPlanTier(activeSub.planTier);
    } else {
      setPlanTier('pro');
    }
    if (activeSub?.billingPeriod) {
      setBillingPeriod(activeSub.billingPeriod);
    }
  }, [
    open,
    initialPlanTier,
    subscriptionState?.active,
    subscriptionState?.subscription,
  ]);

  const quote = useMemo(
    () => computeLocalQuote(planTier, billingPeriod, bonusChoice, subscriptionState?.plans),
    [planTier, billingPeriod, bonusChoice, subscriptionState?.plans]
  );

  const maxHeroDiscount = useMemo(() => {
    const all = subscriptionState?.plans?.length ? subscriptionState.plans : FALLBACK_QUOTES;
    return all.reduce((max, item) => Math.max(max, item.discountPercent), 65);
  }, [subscriptionState?.plans]);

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
  const activeTier = activeSub?.planTier;
  const isSelectedTierAlreadyUnlocked = Boolean(
    isOwnerAdmin ||
      (activeTier &&
        (activeTier === 'pro' ||
          (activeTier === 'video' && planTier === 'video') ||
          (activeTier === 'standard' && planTier === 'standard')))
  );
  const isUpgradeNeeded = Boolean(activeTier && !isSelectedTierAlreadyUnlocked);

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
      const res = await fetch('/api/wallpaper/subscribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          planTier,
          billingPeriod,
          bonusChoice,
        }),
      });
      const data = await parseJsonResponse<
        WallpaperSubscriptionState & {
          ok?: boolean;
          walletBalance?: number | null;
          error?: string;
        }
      >(res);

      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not activate Wallpaper Pass');
        return;
      }

      onShowToast?.(
        `Wallpaper Pass unlocked! ${quote.planLabel} active for ${quote.totalDays} days.`
      );
      onSubscriptionActivated(data, data.walletBalance, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process Wallpaper Pass payment');
    } finally {
      setSubmitting(false);
    }
  };

  const executeDirectCheckout = async () => {
    setCheckoutBusy(true);
    setError(null);
    try {
      const headers = await getBearerHeaders();
      const res = await fetch('/api/wallpaper/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          planTier,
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
          localStorage.setItem('veribox_pending_wallpaper_ref', data.reference);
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
      onRequireAuth('Sign in with Google or Email to tie your Wallpaper Pass to your account', () => {
        // Re-open or let user click confirm cleanly once signed in
      });
      return;
    }

    if (isSelectedTierAlreadyUnlocked) {
      onClose();
      onUploadNow?.();
      return;
    }

    if (canPayFromWallet) {
      void executeWalletSubscribe();
      return;
    }

    const shortfall = Math.max(100, quote.amountNgn - walletBalance);
    onClose();
    onOpenTopUp(shortfall, `${quote.planLabel} (${quote.periodLabel})`);
  };

  const handleExtendOrPayClick = () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google or Email to extend your Wallpaper Pass', () => {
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
    onOpenTopUp(shortfall, `${quote.planLabel} (${quote.periodLabel})`);
  };

  const PERIOD_OPTIONS: Array<{ id: WallpaperBillingPeriod; label: string }> = [
    { id: '2years', label: '2 Years' },
    { id: 'yearly', label: 'Yearly' },
    { id: '5months', label: '5 Months' },
    { id: 'monthly', label: 'Monthly' },
  ];

  const isExpiredOrRenewing = Boolean((expiredNotice || subscriptionState?.expired) && !isCurrentlyActive);

  return (
    <div
      data-custom-backdrop="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallpaper-pass-title"
    >
      <div
        data-custom-backdrop="true"
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Luminous Gold Promo Sheet */}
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
                  ? `Active Pass · ${activeDaysLeft}d remaining`
                  : 'Private Wallpaper Pass'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Wallpaper Pass modal"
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
              PERSONAL WALLPAPER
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
            <h2 id="wallpaper-pass-title" className="sr-only">
              Personal Wallpaper Pass Subscription
            </h2>
          </div>

          {isCurrentlyActive && activeSub && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-100">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
              <div className="min-w-0">
                <p className="font-black text-emerald-200">
                  {activeSub.planTier === 'pro'
                    ? 'Video + Photo Pass Unlocked'
                    : activeSub.planTier === 'video'
                      ? 'Video Pass Unlocked'
                      : 'Picture Pass Unlocked'}{' '}
                  ({activeDaysLeft}d left)
                </p>
                <p className="text-[11px] text-emerald-100/80">
                  Active until{' '}
                  {new Date(subExpMs).toLocaleDateString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                  . Upload or swap your wallpaper freely anytime until expiry.
                </p>
              </div>
            </div>
          )}

          {isExpiredOrRenewing && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/12 px-3 py-2 text-[11px] font-semibold text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>
                Your previous pass ended — Owner broadcast is showing until you renew.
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
                    : `${quote.baseMonths} mo · Unlimited`}
                </p>
                <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                  <span className="rounded-md border border-[#D4AF37]/40 bg-white/12 px-2 py-0.5 text-white whitespace-nowrap">
                    {quote.durationDays}d pass
                  </span>
                  <span className="text-[#A89F8C]">+</span>
                  <span className="rounded-md border border-[#D4AF37]/50 bg-[#8E6F24]/55 px-2 py-0.5 text-[#FCE69B] whitespace-nowrap">
                    {bonusChoice === 'bonus_time'
                      ? `+${quote.bonusDays}d bonus`
                      : quote.allowsVideo
                        ? 'HD Video + Photo'
                        : 'Photo Swaps'}
                  </span>
                </div>
                <p className="text-[10px] text-[#9E9582]">
                  Private to your ID only · Never changes owner wall
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Selector Box */}
          <div className="rounded-2xl border border-[#D4AF37]/45 bg-[#0E0C08]/95 p-3.5 sm:p-4 space-y-3">
            {/* Row 1: Plan */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#FAF6EC] shrink-0">Plan</span>
              <div className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/35 bg-[#17140E] p-1">
                <button
                  type="button"
                  data-selected={planTier === 'standard' ? 'true' : undefined}
                  onClick={() => setPlanTier('standard')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    planTier === 'standard'
                      ? 'border border-[#D4AF37]/75 bg-[#352F23] text-white shadow-xs'
                      : 'text-[#9E9582] hover:text-white'
                  }`}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>Photo Only</span>
                </button>
                <button
                  type="button"
                  data-selected={planTier === 'video' ? 'true' : undefined}
                  onClick={() => setPlanTier('video')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    planTier === 'video'
                      ? 'border border-[#D4AF37]/75 bg-[#352F23] text-[#FCE69B] shadow-xs'
                      : 'text-[#9E9582] hover:text-white'
                  }`}
                >
                  <Video className="h-3.5 w-3.5" />
                  <span>Video Only</span>
                </button>
                <button
                  type="button"
                  data-selected={planTier === 'pro' ? 'true' : undefined}
                  onClick={() => setPlanTier('pro')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    planTier === 'pro'
                      ? 'border border-[#D4AF37]/75 bg-[#352F23] text-[#FCE69B] shadow-xs'
                      : 'text-[#9E9582] hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Video + Photo</span>
                </button>
              </div>
            </div>

            {/* Row 2: Billing Period (2 Years, Yearly, 5 Months, Monthly) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#FAF6EC]">Billing period</span>
                <span className="text-[10px] font-semibold text-[#A89F8C]">
                  Auto-locks on expiry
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
                      className={`min-h-[36px] rounded-lg px-1.5 py-1 text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap text-center cursor-pointer ${
                        selected
                          ? 'border border-[#D4AF37]/75 bg-[#352F23] text-white shadow-xs'
                          : 'text-[#9E9582] hover:text-white'
                      }`}
                    >
                      {opt.label}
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
                  data-selected={bonusChoice === 'hd_swaps' ? 'true' : undefined}
                  onClick={() => setBonusChoice('hd_swaps')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    bonusChoice === 'hd_swaps'
                      ? 'border border-[#D4AF37]/75 bg-[#352F23] text-[#FCE69B] shadow-xs'
                      : 'text-[#9E9582] hover:text-white'
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Free Swaps</span>
                </button>
              </div>
            </div>

            {/* Price Line (Affordable Nigerian Naira) */}
            <div className="pt-1 border-t border-[#D4AF37]/25">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="font-display text-3xl sm:text-[34px] font-black tracking-tight text-white tabular-nums">
                  {isSelectedTierAlreadyUnlocked
                    ? '₦0'
                    : `₦${quote.amountNgn.toLocaleString('en-US')}`}
                </span>
                <div className="flex flex-col leading-tight">
                  {!isSelectedTierAlreadyUnlocked && (
                    <span className="font-mono text-xs text-[#8D8472] line-through tabular-nums">
                      ₦{quote.originalAmountNgn.toLocaleString('en-US')}
                    </span>
                  )}
                  <span className="text-xs font-bold text-[#FAF6EC]">
                    {isSelectedTierAlreadyUnlocked
                      ? 'Already unlocked on your account'
                      : `/ ${quote.periodShortLabel}`}
                  </span>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[#E5BE5C] tabular-nums">
                  {isSelectedTierAlreadyUnlocked
                    ? 'No extra charge required to upload or change'
                    : `Exact ₦${quote.amountNgn.toLocaleString('en-US')} needed (As low as ₦${quote.perMonthNgn.toLocaleString('en-US')}/mo)`}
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
                isSelectedTierAlreadyUnlocked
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
                <span>Sign In to Unlock Wallpaper</span>
              ) : isSelectedTierAlreadyUnlocked ? (
                <>
                  <Upload className="h-4 w-4 stroke-[2.5]" />
                  <span>Upload / Change Wallpaper Now</span>
                </>
              ) : canPayFromWallet ? (
                <span>
                  {isUpgradeNeeded ? 'Upgrade Pass' : `Buy ${quote.planLabel}`} · Use Wallet ₦
                  {quote.amountNgn.toLocaleString('en-US')}
                </span>
              ) : (
                <span>
                  Deposit to Wallet (Need ₦{Math.max(100, quote.amountNgn - walletBalance).toLocaleString('en-US')} more)
                </span>
              )}
            </button>

            {/* Optional Extend Pass button when already unlocked */}
            {isAuthenticated && isSelectedTierAlreadyUnlocked && !isOwnerAdmin && (
              <button
                type="button"
                disabled={submitting || checkoutBusy}
                onClick={handleExtendOrPayClick}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/40 bg-[#1A160D] px-4 py-2 text-xs font-bold text-[#FCE69B] hover:bg-[#251E13] cursor-pointer"
              >
                {canPayFromWallet
                  ? `Extend Time (+${quote.periodShortLabel} · Use Wallet ₦${quote.amountNgn.toLocaleString('en-US')})`
                  : `Extend Time (Deposit ₦${Math.max(100, quote.amountNgn - walletBalance).toLocaleString('en-US')} more)`}
              </button>
            )}

            {/* Secondary Option: Direct Checkout or Wallet Top-Up Link */}
            {isAuthenticated && !isSelectedTierAlreadyUnlocked && (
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
                      : `Or pay ₦${quote.amountNgn.toLocaleString('en-US')} directly via Paystack`}
                  </button>
                ) : (
                  <span>
                    {canPayFromWallet
                      ? 'Exact amount deducted on Buy only'
                      : 'Deposit funds first, then tap Buy'}
                  </span>
                )}
                <span>Change wallpaper anytime until expiry</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
