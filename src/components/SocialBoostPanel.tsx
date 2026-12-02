import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  History,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
  Wallet,
  WifiOff,
} from 'lucide-react';
import type { SmmBoostOrder, SmmPlatformId, SmmServiceOption } from '../types';
import { formatRelativeTime } from '../utils/clipboard';
import { AppLogo } from './AppLogo';

interface SocialBoostPanelProps {
  isOnline?: boolean;
  configured: boolean;
  loadingServices: boolean;
  servicesError: string | null;
  services: SmmServiceOption[];
  orders: SmmBoostOrder[];
  walletBalance: number;
  reservedBalance?: number;
  submittingOrder: boolean;
  checkingOrderId: number | null;
  onRefreshServices: () => void;
  onOpenDeposit?: () => void;
  onPlaceOrder: (payload: {
    service: number;
    link: string;
    quantity: number;
  }) => Promise<{ ok: boolean; error?: string; order?: SmmBoostOrder }>;
  onCheckStatus: (orderId: number) => Promise<void>;
  onCopyText: (value: string, label: string) => void;
}

const PLATFORM_OPTIONS: Array<{
  id: SmmPlatformId;
  label: string;
  logoId?: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'tiktok', label: 'TikTok', logoId: 'tiktok' },
  { id: 'instagram', label: 'Instagram', logoId: 'instagram' },
  { id: 'youtube', label: 'YouTube', logoId: 'youtube' },
  { id: 'facebook', label: 'Facebook', logoId: 'facebook' },
  { id: 'twitter', label: 'X / Twitter', logoId: 'twitter' },
  { id: 'telegram', label: 'Telegram', logoId: 'telegram' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'threads', label: 'Threads' },
  { id: 'discord', label: 'Discord', logoId: 'discord' },
  { id: 'other', label: 'Other' },
];

function PlatformIconBadge({ id, label }: { id: SmmPlatformId; label: string }) {
  if (id === 'all') {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D4AF37]/20 text-[#8A6208] dark:text-[#F5D77A]">
        <TrendingUp className="h-4 w-4" />
      </div>
    );
  }
  if (id === 'spotify') {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white">
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
          <path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12S6.2 22.5 12 22.5 22.5 17.8 22.5 12 17.8 1.5 12 1.5Zm4.81 15.15a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.15a.75.75 0 0 1-.33-1.46c4.57-1.04 8.49-.6 11.66 1.33a.75.75 0 0 1 .25 1.03Zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.98-8.15-2.55-11.97-1.39a.94.94 0 1 1-.54-1.8c4.36-1.32 9.78-.68 13.49 1.6a.94.94 0 0 1 .31 1.28Zm.13-3.4c-3.87-2.3-10.26-2.51-13.96-1.39a1.12 1.12 0 1 1-.65-2.15c4.25-1.29 11.3-1.04 15.76 1.6a1.12 1.12 0 1 1-1.15 1.94Z" />
        </svg>
      </div>
    );
  }
  if (id === 'threads') {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#18181B] text-white border border-white/15">
        <span className="font-display text-sm font-black">@</span>
      </div>
    );
  }
  if (id === 'other') {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2A2418] text-[#F5D77A]">
        <ShoppingBag className="h-4 w-4" />
      </div>
    );
  }
  return <AppLogo id={id} name={label} size="sm" />;
}

function getStatusColorClass(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('complete')) return 'text-emerald-700 dark:text-emerald-400';
  if (s.includes('progress') || s.includes('process')) return 'text-sky-700 dark:text-sky-400';
  if (s.includes('cancel') || s.includes('fail') || s.includes('refund')) {
    return 'text-rose-700 dark:text-rose-400';
  }
  return 'text-[#9A6F09] dark:text-[#F5D77A]';
}

export function SocialBoostPanel({
  isOnline = true,
  configured,
  loadingServices,
  servicesError,
  services,
  orders,
  walletBalance,
  reservedBalance = 0,
  submittingOrder,
  checkingOrderId,
  onRefreshServices,
  onOpenDeposit,
  onPlaceOrder,
  onCheckStatus,
  onCopyText,
}: SocialBoostPanelProps) {
  const [subTab, setSubTab] = useState<'new' | 'orders'>('new');
  const [platformFilter, setPlatformFilter] = useState<SmmPlatformId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [serviceOpen, setServiceOpen] = useState(false);

  const [link, setLink] = useState('');
  const [quantityInput, setQuantityInput] = useState('1000');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [copiedOrderKey, setCopiedOrderKey] = useState<string | null>(null);

  const categoryRef = useRef<HTMLDivElement>(null);
  const serviceRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (categoryRef.current && !categoryRef.current.contains(target)) {
        setCategoryOpen(false);
      }
      if (serviceRef.current && !serviceRef.current.contains(target)) {
        setServiceOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const platformFilteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((svc) => {
      if (platformFilter !== 'all' && svc.platform !== platformFilter) {
        return false;
      }
      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q) ||
        String(svc.service).includes(q)
      );
    });
  }, [services, platformFilter, searchQuery]);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const svc of platformFilteredServices) {
      if (!seen.has(svc.category)) {
        seen.add(svc.category);
        list.push(svc.category);
      }
    }
    return list;
  }, [platformFilteredServices]);

  const effectiveCategory = useMemo(() => {
    if (selectedCategory && categories.includes(selectedCategory)) {
      return selectedCategory;
    }
    return categories[0] || '';
  }, [categories, selectedCategory]);

  const categoryServices = useMemo(() => {
    if (!effectiveCategory) return platformFilteredServices;
    return platformFilteredServices.filter((s) => s.category === effectiveCategory);
  }, [platformFilteredServices, effectiveCategory]);

  const selectedService = useMemo(() => {
    if (selectedServiceId !== null) {
      const match = categoryServices.find((s) => s.service === selectedServiceId);
      if (match) return match;
    }
    return categoryServices[0] || null;
  }, [categoryServices, selectedServiceId]);

  useEffect(() => {
    if (!selectedService) return;
    const currentQty = Math.floor(Number(quantityInput) || 0);
    if (currentQty < selectedService.min || currentQty > selectedService.max) {
      const nextDefault =
        selectedService.min <= 1000 && selectedService.max >= 1000
          ? 1000
          : selectedService.min;
      setQuantityInput(String(nextDefault));
    }
  }, [selectedService?.service]);

  const availableWallet = Math.max(0, walletBalance - reservedBalance);
  const parsedQuantity = Math.max(0, Math.floor(Number(quantityInput) || 0));
  const totalPriceNgn = useMemo(() => {
    if (!selectedService || parsedQuantity <= 0) return 0;
    return Math.max(1, Math.round((selectedService.ratePer1000Ngn / 1000) * parsedQuantity));
  }, [selectedService, parsedQuantity]);

  const quickPresets = useMemo(() => {
    if (!selectedService) return [100, 500, 1000, 5000];
    const candidates = [
      selectedService.min,
      100,
      500,
      1000,
      5000,
      10000,
    ].filter((n) => n >= selectedService.min && n <= selectedService.max);
    return Array.from(new Set(candidates)).slice(0, 4);
  }, [selectedService]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!isOnline) {
      setFormError('You are offline — reconnect to place a boost order.');
      return;
    }
    if (!selectedService) {
      setFormError('Select a service first.');
      return;
    }
    const cleanLink = link.trim();
    if (!cleanLink || cleanLink.length < 3) {
      setFormError('Enter your profile or post link.');
      return;
    }
    if (parsedQuantity < selectedService.min || parsedQuantity > selectedService.max) {
      setFormError(
        `Quantity must be between ${selectedService.min.toLocaleString()} and ${selectedService.max.toLocaleString()}.`
      );
      return;
    }
    if (availableWallet < totalPriceNgn) {
      setFormError(
        `Insufficient wallet balance (₦${totalPriceNgn.toLocaleString()} required, available ₦${availableWallet.toLocaleString()}). Deposit first to place this order.`
      );
      return;
    }

    const res = await onPlaceOrder({
      service: selectedService.service,
      link: cleanLink,
      quantity: parsedQuantity,
    });

    if (res.ok && res.order) {
      setFormSuccess(
        `Order #${res.order.order} submitted! Track progress anytime under My Boost Orders.`
      );
      setLink('');
      setSubTab('orders');
    } else if (res.error) {
      setFormError(res.error);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation: New Order / My Boost Orders */}
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-2 gap-1.5 rounded-2xl border border-[#D4AF37]/25 bg-white p-1.5 shadow-xs dark:bg-[#14120D]">
          <button
            type="button"
            onClick={() => setSubTab('new')}
            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-extrabold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'new'
                ? 'bg-[#D4AF37] text-[#0A0906]'
                : 'text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#D5CCB8]'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            <span>New Boost Order</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-extrabold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'orders'
                ? 'bg-[#D4AF37] text-[#0A0906]'
                : 'text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#D5CCB8]'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" />
            <span>My Boosts ({orders.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onRefreshServices}
          disabled={loadingServices || !isOnline}
          title="Refresh live services & prices"
          aria-label="Refresh boost services"
          className="flex h-[54px] w-[48px] shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/30 bg-white text-[#8A6208] hover:bg-[#D4AF37]/10 disabled:opacity-50 cursor-pointer dark:bg-[#14120D] dark:text-[#F5D77A]"
        >
          <RefreshCw className={`h-4 w-4 ${loadingServices ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] p-3.5 text-xs font-medium text-[#6E6552] dark:bg-[#0B0A07] dark:text-[#D5CCB8]">
          <WifiOff className="h-4 w-4 shrink-0 text-[#D4AF37]" />
          <span>
            You&apos;re offline — reconnect to load live boost services and place orders.
          </span>
        </div>
      )}

      {subTab === 'new' && (
        <section className="rounded-3xl border border-[#D4AF37]/30 bg-white p-4 sm:p-6 shadow-lg space-y-4 dark:bg-[#14120D]">
          {/* Platform Icon Filter Grid */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                {platformFilter === 'all'
                  ? 'Select Platform'
                  : `Filtered by ${
                      PLATFORM_OPTIONS.find((p) => p.id === platformFilter)?.label || platformFilter
                    }`}
              </p>
              {platformFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setPlatformFilter('all');
                    setSelectedCategory('');
                    setSelectedServiceId(null);
                  }}
                  className="text-xs font-extrabold text-[#9A6F09] hover:underline cursor-pointer dark:text-[#F5D77A]"
                >
                  Clear filter
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {PLATFORM_OPTIONS.map((platform) => {
                const isActive = platformFilter === platform.id;
                return (
                  <button
                    key={platform.id}
                    type="button"
                    data-selected={isActive ? 'true' : undefined}
                    onClick={() => {
                      setPlatformFilter(platform.id);
                      setSelectedCategory('');
                      setSelectedServiceId(null);
                    }}
                    className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border p-2 text-center transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#D4AF37] bg-[#D4AF37]/15 shadow-sm'
                        : 'border-[#D4AF37]/25 bg-[#FAF7F0] hover:border-[#D4AF37]/60 dark:bg-[#0B0A07]'
                    }`}
                  >
                    <PlatformIconBadge id={platform.id} label={platform.label} />
                    <span className="max-w-full truncate text-[10.5px] font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                      {platform.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {!configured && !loadingServices && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs font-medium text-amber-800 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {servicesError ||
                  'Social boosting services are currently unavailable. Please check back shortly.'}
              </span>
            </div>
          )}

          {configured && loadingServices && services.length === 0 ? (
            <div className="flex items-center justify-center gap-2.5 py-10 text-xs font-bold text-[#8A7F6A] dark:text-[#A89F8C]">
              <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
              <span>Loading live social boost services...</span>
            </div>
          ) : services.length > 0 ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {/* Search Bar */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSelectedCategory('');
                    setSelectedServiceId(null);
                  }}
                  placeholder={`Search ${services.length.toLocaleString()} services (followers, likes, views, #ID...)`}
                  className="h-11 w-full rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] pl-10 pr-3.5 text-xs sm:text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
              </div>

              {/* Category Selector */}
              <div className="relative" ref={categoryRef}>
                <label className="mb-1.5 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Category
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryOpen((prev) => !prev);
                    setServiceOpen(false);
                  }}
                  className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-3.5 py-2 text-left text-xs sm:text-sm font-bold text-[#1A160D] hover:border-[#D4AF37] cursor-pointer dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                >
                  <span className="truncate">
                    {effectiveCategory || 'No matching categories'}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#D4AF37] transition-transform ${
                      categoryOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {categoryOpen && categories.length > 0 && (
                  <div className="absolute left-0 right-0 z-40 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-[#D4AF37]/35 bg-white p-1.5 shadow-2xl dark:bg-[#14120D]">
                    {categories.map((cat) => {
                      const active = cat === effectiveCategory;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setSelectedCategory(cat);
                            setSelectedServiceId(null);
                            setCategoryOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#D4AF37]/20 text-[#8A6208] dark:text-[#F5D77A]'
                              : 'text-[#1A160D] hover:bg-[#D4AF37]/10 dark:text-[#FAF6EC]'
                          }`}
                        >
                          <span className="truncate">{cat}</span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Service Selector */}
              <div className="relative" ref={serviceRef}>
                <label className="mb-1.5 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Service
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setServiceOpen((prev) => !prev);
                    setCategoryOpen(false);
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-3.5 py-2 text-left text-xs sm:text-sm font-bold text-[#1A160D] hover:border-[#D4AF37] cursor-pointer dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {selectedService ? (
                      <>
                        <span className="shrink-0 font-mono text-[11px] font-black text-[#9A6F09] dark:text-[#F5D77A]">
                          #{selectedService.service}
                        </span>
                        <span className="truncate">{selectedService.name}</span>
                      </>
                    ) : (
                      <span className="truncate text-[#8A7F6A]">No matching services</span>
                    )}
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#D4AF37] transition-transform ${
                      serviceOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {serviceOpen && categoryServices.length > 0 && (
                  <div className="absolute left-0 right-0 z-40 mt-1.5 max-h-72 overflow-y-auto rounded-2xl border border-[#D4AF37]/35 bg-white p-1.5 shadow-2xl dark:bg-[#14120D]">
                    {categoryServices.map((svc) => {
                      const active = selectedService?.service === svc.service;
                      return (
                        <button
                          key={svc.service}
                          type="button"
                          onClick={() => {
                            setSelectedServiceId(svc.service);
                            setServiceOpen(false);
                          }}
                          className={`flex w-full items-start justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#D4AF37]/20 text-[#8A6208] dark:text-[#F5D77A]'
                              : 'text-[#1A160D] hover:bg-[#D4AF37]/10 dark:text-[#FAF6EC]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold leading-snug">
                              <span className="mr-1.5 font-mono text-[11px] font-black text-[#9A6F09] dark:text-[#F5D77A]">
                                #{svc.service}
                              </span>
                              {svc.name}
                            </p>
                            <p className="mt-0.5 text-[10.5px] text-[#6E6552] dark:text-[#A89F8C]">
                              Min {svc.min.toLocaleString()} · Max {svc.max.toLocaleString()}
                              {svc.refill ? ' · Refill' : ''}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                            ₦{svc.ratePer1000Ngn.toLocaleString()}/1k
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedService && (
                  <p className="mt-1.5 text-[11px] font-semibold text-[#6E6552] dark:text-[#A89F8C]">
                    Rate: <span className="font-mono text-[#1A160D] dark:text-[#F5D77A]">₦{selectedService.ratePer1000Ngn.toLocaleString()}</span> per 1,000 · Min{' '}
                    {selectedService.min.toLocaleString()} · Max{' '}
                    {selectedService.max.toLocaleString()}
                    {selectedService.refill ? ' · Refill enabled' : ''}
                  </p>
                )}
              </div>

              {/* Target Link */}
              <div>
                <label
                  htmlFor="smm-target-link"
                  className="mb-1.5 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                >
                  Link (Profile, Username, or Post URL)
                </label>
                <div className="relative">
                  <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7F6A]" />
                  <input
                    id="smm-target-link"
                    type="text"
                    required
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    placeholder="https://www.tiktok.com/@yourname or post link"
                    className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-10 pr-3.5 text-sm text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                  />
                </div>
              </div>

              {/* Quantity & Quick Presets */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="smm-quantity"
                    className="text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]"
                  >
                    Quantity
                  </label>
                  {selectedService && (
                    <span className="text-[11px] font-semibold text-[#8A7F6A] dark:text-[#A89F8C]">
                      Min {selectedService.min.toLocaleString()} – Max{' '}
                      {selectedService.max.toLocaleString()}
                    </span>
                  )}
                </div>
                <input
                  id="smm-quantity"
                  type="number"
                  inputMode="numeric"
                  min={selectedService?.min || 1}
                  max={selectedService?.max || 10000000}
                  required
                  value={quantityInput}
                  onChange={(e) => setQuantityInput(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-3.5 font-mono text-sm font-bold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
                {quickPresets.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {quickPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setQuantityInput(String(preset))}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                          parsedQuantity === preset
                            ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0A0906]'
                            : 'border-[#D4AF37]/30 bg-[#FAF7F0] text-[#4F4736] hover:border-[#D4AF37] dark:bg-[#0B0A07] dark:text-[#F5D77A]'
                        }`}
                      >
                        {preset.toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Price Summary & Wallet Check */}
              <div className="rounded-2xl border border-[#D4AF37]/30 bg-[#FAF7F0] p-3.5 space-y-2 dark:bg-[#0B0A07]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#6E6552] dark:text-[#A89F8C]">
                    Available Wallet
                  </span>
                  <span className="font-mono font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    ₦{availableWallet.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[#D4AF37]/15 pt-2">
                  <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Total Charge
                  </span>
                  <span className="font-mono text-lg font-black text-emerald-700 dark:text-emerald-300">
                    ₦{totalPriceNgn.toLocaleString()}
                  </span>
                </div>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <span>{formError}</span>
                </div>
              )}

              {formSuccess && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                  <span>{formSuccess}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                {availableWallet < totalPriceNgn && onOpenDeposit && (
                  <button
                    type="button"
                    onClick={onOpenDeposit}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[#D4AF37] bg-[#D4AF37]/15 px-4 py-3 text-xs font-extrabold text-[#8A6208] hover:bg-[#D4AF37]/25 cursor-pointer dark:text-[#F5D77A]"
                  >
                    <Wallet className="h-4 w-4" />
                    <span>Deposit Funds</span>
                  </button>
                )}

                <button
                  type="submit"
                  disabled={submittingOrder || !selectedService || !isOnline}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0A0906] shadow-lg shadow-[#D4AF37]/25 transition-all hover:bg-[#E5C150] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                >
                  {submittingOrder ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Submitting Order...</span>
                    </>
                  ) : (
                    <>
                      <ShoppingBag className="h-4 w-4" />
                      <span>
                        Submit Boost Order · ₦{totalPriceNgn.toLocaleString()}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            configured &&
            servicesError && (
              <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs font-medium text-rose-700 dark:text-rose-200">
                <span>{servicesError}</span>
                <button
                  type="button"
                  onClick={onRefreshServices}
                  className="shrink-0 font-extrabold underline cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )
          )}
        </section>
      )}

      {subTab === 'orders' && (
        <section className="rounded-3xl border border-[#D4AF37]/30 bg-white p-4 sm:p-6 shadow-lg space-y-3 dark:bg-[#14120D]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                Social Boost Orders
              </h2>
              <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                Tap Check Status anytime to pull live delivery progress.
              </p>
            </div>
          </div>

          {orders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D4AF37]/30 p-8 text-center">
              <TrendingUp className="mx-auto h-7 w-7 text-[#D4AF37]/70" />
              <p className="mt-2 text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                No boost orders yet
              </p>
              <p className="mt-1 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                Switch to New Boost Order to boost TikTok, Instagram, YouTube, and more.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((ord) => {
                const isChecking = checkingOrderId === ord.order;
                return (
                  <div
                    key={ord.order}
                    className="rounded-2xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-3.5 space-y-2.5 dark:bg-[#0B0A07]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-extrabold">
                          <span className="font-mono text-[#9A6F09] dark:text-[#F5D77A]">
                            Order #{ord.order}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={getStatusColorClass(ord.status)}>
                            {ord.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                          {ord.serviceName}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                        ₦{ord.chargeNgn.toLocaleString()}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                      <span className="truncate font-mono">{ord.link}</span>
                      <button
                        type="button"
                        onClick={() => {
                          onCopyText(String(ord.order), `Order #${ord.order} copied`);
                          setCopiedOrderKey(`ord-${ord.order}`);
                          window.setTimeout(() => setCopiedOrderKey(null), 1500);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 font-bold text-[#8A6208] hover:underline cursor-pointer dark:text-[#F5D77A]"
                      >
                        {copiedOrderKey === `ord-${ord.order}` ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>Copy ID</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D4AF37]/15 pt-2 text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                      <span>
                        Qty {ord.quantity.toLocaleString()}
                        {ord.startCount ? ` · Start ${ord.startCount}` : ''}
                        {ord.remains ? ` · Remains ${ord.remains}` : ''} ·{' '}
                        {formatRelativeTime(ord.createdAt)}
                      </span>

                      <button
                        type="button"
                        disabled={isChecking || !isOnline}
                        onClick={() => void onCheckStatus(ord.order)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/35 px-2.5 py-1 text-[11px] font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 disabled:opacity-50 cursor-pointer dark:text-[#F5D77A]"
                      >
                        <RefreshCw className={`h-3 w-3 ${isChecking ? 'animate-spin' : ''}`} />
                        <span>{isChecking ? 'Checking...' : 'Check Status'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
