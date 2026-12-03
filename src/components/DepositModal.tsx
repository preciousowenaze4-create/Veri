import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Building2,
  Coins,
  CreditCard,
  Globe,
  Loader2,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { parseJsonResponse } from '../utils/apiFetch';
import { isDeviceOffline, isOfflineNetworkError } from '../utils/network';
import { ensureSupabaseClient, getActiveSupabaseClient } from '../utils/supabase';

interface DepositModalProps {
  open: boolean;
  walletBalance: number;
  walletUserId: string;
  userEmail?: string | null;
  suggestedAmount?: number | null;
  unlockIntentLabel?: string | null;
  onClose: () => void;
  onCreditSuccess: (amount: number, message: string, serverBalance?: number | null) => void;
}

type FiatCurrencyCode = 'NGN' | 'USD' | 'GBP' | 'EUR' | 'CAD' | 'GHS' | 'KES' | 'ZAR';
type DepositMethodTab = 'fiat' | 'crypto';

interface CurrencyOption {
  code: FiatCurrencyCode;
  symbol: string;
  name: string;
  minAmount: number;
  presets: number[];
  decimals: number;
  rateToNgn: number;
  paystackDirect: boolean;
}

interface CryptoOption {
  code: string;
  label: string;
  short: string;
  network: string;
  minUsd: number;
}

const DEFAULT_CURRENCY_OPTIONS: CurrencyOption[] = [
  {
    code: 'NGN',
    symbol: '₦',
    name: 'Nigerian Naira',
    minAmount: 100,
    presets: [500, 1000, 2000, 5000, 10000, 20000],
    decimals: 0,
    rateToNgn: 1,
    paystackDirect: true,
  },
  {
    code: 'USD',
    symbol: '$',
    name: 'US Dollar',
    minAmount: 1,
    presets: [2, 5, 10, 25, 50, 100],
    decimals: 2,
    rateToNgn: 1450,
    paystackDirect: true,
  },
  {
    code: 'GBP',
    symbol: '£',
    name: 'British Pound',
    minAmount: 1,
    presets: [2, 5, 10, 25, 50, 100],
    decimals: 2,
    rateToNgn: 1850,
    paystackDirect: false,
  },
  {
    code: 'EUR',
    symbol: '€',
    name: 'Euro',
    minAmount: 1,
    presets: [2, 5, 10, 25, 50, 100],
    decimals: 2,
    rateToNgn: 1575,
    paystackDirect: false,
  },
  {
    code: 'CAD',
    symbol: 'CA$',
    name: 'Canadian Dollar',
    minAmount: 2,
    presets: [5, 10, 20, 50, 100, 200],
    decimals: 2,
    rateToNgn: 1050,
    paystackDirect: false,
  },
  {
    code: 'GHS',
    symbol: '₵',
    name: 'Ghanaian Cedi',
    minAmount: 5,
    presets: [20, 50, 100, 200, 500, 1000],
    decimals: 2,
    rateToNgn: 100,
    paystackDirect: true,
  },
  {
    code: 'KES',
    symbol: 'KSh',
    name: 'Kenyan Shilling',
    minAmount: 50,
    presets: [200, 500, 1000, 2500, 5000, 10000],
    decimals: 0,
    rateToNgn: 11.2,
    paystackDirect: true,
  },
  {
    code: 'ZAR',
    symbol: 'R',
    name: 'South African Rand',
    minAmount: 10,
    presets: [50, 100, 250, 500, 1000, 2500],
    decimals: 2,
    rateToNgn: 80,
    paystackDirect: true,
  },
];

const DEFAULT_CRYPTO_OPTIONS: CryptoOption[] = [
  { code: 'usdttrc20', label: 'USDT (TRC20)', short: 'USDT', network: 'TRON', minUsd: 2 },
  { code: 'usdterc20', label: 'USDT (ERC20)', short: 'USDT', network: 'Ethereum', minUsd: 5 },
  { code: 'usdc', label: 'USDC', short: 'USDC', network: 'Multi-chain', minUsd: 2 },
  { code: 'sol', label: 'Solana (SOL)', short: 'SOL', network: 'Solana', minUsd: 2 },
  { code: 'btc', label: 'Bitcoin (BTC)', short: 'BTC', network: 'Bitcoin', minUsd: 5 },
  { code: 'ltc', label: 'Litecoin (LTC)', short: 'LTC', network: 'Litecoin', minUsd: 2 },
];

const CRYPTO_USD_PRESETS = [5, 10, 25, 50, 100, 250];

interface RatesApiResponse {
  usdToNgn?: number;
  currencies?: CurrencyOption[];
  paystackConfigured?: boolean;
  cryptoConfigured?: boolean;
  cryptoCurrencies?: CryptoOption[];
  updatedAt?: string;
}

export function DepositModal({
  open,
  walletBalance,
  walletUserId,
  userEmail,
  suggestedAmount = null,
  unlockIntentLabel = null,
  onClose,
  onCreditSuccess,
}: DepositModalProps) {
  const [methodTab, setMethodTab] = useState<DepositMethodTab>('fiat');
  const [selectedCurrency, setSelectedCurrency] = useState<FiatCurrencyCode>('NGN');
  const [currencies, setCurrencies] = useState<CurrencyOption[]>(DEFAULT_CURRENCY_OPTIONS);
  const [cryptoOptions, setCryptoOptions] = useState<CryptoOption[]>(DEFAULT_CRYPTO_OPTIONS);
  const [selectedCrypto, setSelectedCrypto] = useState<string>('usdttrc20');
  const [usdToNgn, setUsdToNgn] = useState<number>(1450);

  const [amount, setAmount] = useState<number>(5000);
  const [customInput, setCustomInput] = useState<string>('5000');
  const [cryptoUsdAmount, setCryptoUsdAmount] = useState<number>(10);
  const [cryptoCustomInput, setCryptoCustomInput] = useState<string>('10');

  const [email, setEmail] = useState<string>(userEmail || '');
  const [emailTouched, setEmailTouched] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshingRates, setRefreshingRates] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [paystackConfigured, setPaystackConfigured] = useState<boolean | null>(null);
  const [cryptoConfigured, setCryptoConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    if (!emailTouched && userEmail) {
      setEmail(userEmail);
    }
  }, [userEmail, emailTouched]);

  const fetchRates = useCallback(async (force = false) => {
    if (isDeviceOffline()) return;
    if (force) setRefreshingRates(true);
    try {
      const res = await fetch(`/api/wallet/rates${force ? '?refresh=1' : ''}`, {
        cache: 'no-store',
      });
      const data = await parseJsonResponse<RatesApiResponse>(res);
      if (res.ok) {
        if (typeof data.usdToNgn === 'number' && data.usdToNgn > 100) {
          setUsdToNgn(data.usdToNgn);
        }
        if (Array.isArray(data.currencies) && data.currencies.length > 0) {
          setCurrencies(data.currencies);
        }
        if (Array.isArray(data.cryptoCurrencies) && data.cryptoCurrencies.length > 0) {
          setCryptoOptions(data.cryptoCurrencies);
        }
        if (typeof data.paystackConfigured === 'boolean') {
          setPaystackConfigured(data.paystackConfigured);
        }
        if (typeof data.cryptoConfigured === 'boolean') {
          setCryptoConfigured(data.cryptoConfigured);
        }
      }
    } catch {
      // Fallback to status endpoint if needed
      try {
        const statusRes = await fetch('/api/wallet/status');
        const statusData = await parseJsonResponse<{
          configured?: boolean;
          cryptoConfigured?: boolean;
          usdToNgn?: number;
        }>(statusRes);
        setPaystackConfigured(Boolean(statusData.configured));
        setCryptoConfigured(Boolean(statusData.cryptoConfigured));
        if (typeof statusData.usdToNgn === 'number' && statusData.usdToNgn > 100) {
          setUsdToNgn(statusData.usdToNgn);
        }
      } catch {
        setPaystackConfigured(false);
        setCryptoConfigured(false);
      }
    } finally {
      if (force) setRefreshingRates(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (suggestedAmount && suggestedAmount >= 100) {
      const nextVal = Math.ceil(suggestedAmount);
      setSelectedCurrency('NGN');
      setMethodTab('fiat');
      setAmount(nextVal);
      setCustomInput(String(nextVal));
    }
    void fetchRates(false);
  }, [open, suggestedAmount, fetchRates]);

  const activeCurrencyMeta = useMemo(() => {
    return (
      currencies.find((c) => c.code === selectedCurrency) ||
      DEFAULT_CURRENCY_OPTIONS[0]
    );
  }, [currencies, selectedCurrency]);

  const activeCryptoMeta = useMemo(() => {
    return (
      cryptoOptions.find((c) => c.code === selectedCrypto) ||
      DEFAULT_CRYPTO_OPTIONS[0]
    );
  }, [cryptoOptions, selectedCrypto]);

  const convertedFiatNgn = useMemo(() => {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    if (selectedCurrency === 'NGN') return Math.round(amount);
    return Math.max(0, Math.round(amount * activeCurrencyMeta.rateToNgn));
  }, [amount, selectedCurrency, activeCurrencyMeta]);

  const convertedCryptoNgn = useMemo(() => {
    if (!Number.isFinite(cryptoUsdAmount) || cryptoUsdAmount <= 0) return 0;
    return Math.max(0, Math.round(cryptoUsdAmount * usdToNgn));
  }, [cryptoUsdAmount, usdToNgn]);

  const walletUsdApprox = useMemo(() => {
    if (!walletBalance || usdToNgn <= 0) return 0;
    return walletBalance / usdToNgn;
  }, [walletBalance, usdToNgn]);

  if (!open) return null;

  const handleSelectCurrency = (code: FiatCurrencyCode) => {
    setSelectedCurrency(code);
    setError(null);
    const meta = currencies.find((c) => c.code === code) || DEFAULT_CURRENCY_OPTIONS[0];
    const defaultVal = code === 'NGN' ? 5000 : meta.presets[2] ?? meta.presets[0];
    setAmount(defaultVal);
    setCustomInput(String(defaultVal));
  };

  const handleSelectPreset = (val: number) => {
    setAmount(val);
    setCustomInput(String(val));
    setError(null);
  };

  const handleCustomChange = (val: string) => {
    if (activeCurrencyMeta.decimals === 0) {
      const clean = val.replace(/\D/g, '');
      setCustomInput(clean);
      setAmount(Number(clean) || 0);
    } else {
      const sanitized = val.replace(/[^0-9.]/g, '');
      const parts = sanitized.split('.');
      const normalized =
        parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : sanitized;
      const [intPart, decPart] = normalized.split('.');
      const capped =
        decPart !== undefined ? `${intPart}.${decPart.slice(0, 2)}` : normalized;
      setCustomInput(capped);
      setAmount(Number(capped) || 0);
    }
    setError(null);
  };

  const handleCryptoPreset = (val: number) => {
    setCryptoUsdAmount(val);
    setCryptoCustomInput(String(val));
    setError(null);
  };

  const handleCryptoCustomChange = (val: string) => {
    const sanitized = val.replace(/[^0-9.]/g, '');
    const parts = sanitized.split('.');
    const normalized =
      parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : sanitized;
    const [intPart, decPart] = normalized.split('.');
    const capped =
      decPart !== undefined ? `${intPart}.${decPart.slice(0, 2)}` : normalized;
    setCryptoCustomInput(capped);
    setCryptoUsdAmount(Number(capped) || 0);
    setError(null);
  };

  const getAuthHeaders = async () => {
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
    }
    return headers;
  };

  const handleProceedFiatDeposit = async () => {
    if (!amount || convertedFiatNgn < 100) {
      setError(
        `Minimum deposit is ₦100 equivalent (${activeCurrencyMeta.symbol}${activeCurrencyMeta.minAmount} ${selectedCurrency})`
      );
      return;
    }
    const finalEmail = email.trim() || userEmail || 'customer@veribox.app';
    if (!finalEmail.includes('@')) {
      setError('Please provide a valid email address for receipt');
      return;
    }

    if (isDeviceOffline()) {
      setError('You are offline — reconnect to start a deposit.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/wallet/initialize', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          amount,
          currency: selectedCurrency,
          email: finalEmail,
          userId: walletUserId,
        }),
      });

      const data = await parseJsonResponse<{
        configured?: boolean;
        demoMode?: boolean;
        authorization_url?: string;
        reference?: string;
        amount?: number;
        error?: string;
      }>(res);

      if (res.ok && data.configured && data.authorization_url) {
        if (data.reference) {
          try {
            localStorage.setItem('veribox_pending_paystack_ref', data.reference);
          } catch {
            // Non-blocking
          }
        }
        window.location.href = data.authorization_url;
        return;
      }

      if (res.ok && data.configured === false) {
        const demoRes = await fetch('/api/wallet/demo-credit', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            amount,
            currency: selectedCurrency,
            userId: walletUserId,
            email: finalEmail,
          }),
        });
        const demoData = await parseJsonResponse<{
          success?: boolean;
          amount?: number;
          balance?: number;
          error?: string;
        }>(demoRes);
        if (demoRes.ok && demoData.success) {
          const credited = typeof demoData.amount === 'number' ? demoData.amount : convertedFiatNgn;
          onCreditSuccess(
            credited,
            `Test deposit of ₦${credited.toLocaleString()} credited to wallet!`,
            typeof demoData.balance === 'number' ? demoData.balance : null
          );
          onClose();
          return;
        }
        throw new Error(demoData.error || 'Unable to credit test wallet');
      }

      throw new Error(data.error || 'Unable to process deposit');
    } catch (err) {
      setError(
        isOfflineNetworkError(err)
          ? 'You are offline — reconnect to start a deposit.'
          : err instanceof Error
            ? err.message
            : 'Deposit initiation failed'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleProceedCryptoDeposit = async () => {
    if (!cryptoUsdAmount || cryptoUsdAmount < activeCryptoMeta.minUsd) {
      setError(
        `Minimum ${activeCryptoMeta.label} deposit is $${activeCryptoMeta.minUsd} USD`
      );
      return;
    }
    if (!cryptoConfigured) {
      setError(
        'Live crypto checkout requires NOWPAYMENTS_API_KEY on the server. Use USD/GBP/EUR under Cards & Fiat to pay now.'
      );
      return;
    }
    if (isDeviceOffline()) {
      setError('You are offline — reconnect to start a crypto deposit.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/wallet/crypto/initialize', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          usdAmount: cryptoUsdAmount,
          payCurrency: selectedCrypto,
          email: email.trim() || userEmail || undefined,
          userId: walletUserId,
        }),
      });
      const data = await parseJsonResponse<{
        configured?: boolean;
        reference?: string;
        invoiceUrl?: string;
        error?: string;
      }>(res);

      if (!res.ok || !data.invoiceUrl) {
        throw new Error(data.error || 'Unable to create crypto checkout invoice');
      }

      if (data.reference) {
        try {
          localStorage.setItem('veribox_pending_crypto_ref', data.reference);
        } catch {
          // Non-blocking
        }
      }
      window.location.href = data.invoiceUrl;
    } catch (err) {
      setError(
        isOfflineNetworkError(err)
          ? 'You are offline — reconnect to start a crypto deposit.'
          : err instanceof Error
            ? err.message
            : 'Crypto deposit initiation failed'
      );
    } finally {
      setLoading(false);
    }
  };

  const formatSourceAmount = (val: number, meta: CurrencyOption) => {
    if (!Number.isFinite(val) || val <= 0) return `${meta.symbol}0`;
    if (meta.decimals === 0) return `${meta.symbol}${Math.round(val).toLocaleString()}`;
    return `${meta.symbol}${val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deposit-modal-title"
    >
      {/* Backdrop */}
      <div
        data-custom-backdrop="true"
        className="fixed inset-0 bg-black/75 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Modal Container */}
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-3xl border border-[#D4AF37]/35 bg-white shadow-2xl dark:bg-[#14120D]">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#D4AF37]/20 p-4 sm:p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="deposit-modal-title"
                className="font-display text-lg font-extrabold text-[#1A160D] dark:text-[#FAF6EC]"
              >
                Multi-Currency Top-Up
              </h2>
              <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                Fund in NGN, USD, GBP, EUR, GHS, KES, ZAR, CAD or Crypto
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close deposit modal"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#6E6552] hover:bg-[#D4AF37]/15 dark:text-[#A89F8C] dark:hover:bg-[#D4AF37]/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="max-h-[78vh] overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Current Balance Bar */}
          <div className="flex items-center justify-between rounded-2xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-4 dark:bg-[#0B0A07]">
            <div>
              <span className="text-xs font-semibold text-[#6E6552] dark:text-[#A89F8C]">
                Current Wallet Balance
              </span>
              <div className="mt-0.5 flex items-baseline gap-2">
                <p className="font-mono text-2xl font-black text-[#8A6208] dark:text-[#F5D77A]">
                  ₦{walletBalance.toLocaleString('en-US')}
                </p>
                {walletBalance > 0 && (
                  <span className="font-mono text-xs font-semibold text-[#6E6552] dark:text-[#A89F8C]">
                    ≈ ${walletUsdApprox.toFixed(2)} USD
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void fetchRates(true)}
              disabled={refreshingRates}
              title="Refresh live exchange rates"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#8A6208] transition-colors hover:bg-[#D4AF37]/15 dark:bg-[#14120D] dark:text-[#F5D77A]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingRates ? 'animate-spin' : ''}`} />
              <span>$1 = ₦{usdToNgn.toLocaleString()}</span>
            </button>
          </div>

          {unlockIntentLabel && (
            <div className="flex items-start gap-2 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/12 px-3.5 py-2.5 text-xs font-semibold text-[#8A6208] dark:text-[#F5D77A]">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Deposit adds to your wallet only. After depositing, return and tap{' '}
                <strong className="font-black">Buy</strong> to unlock {unlockIntentLabel}.
              </span>
            </div>
          )}

          {/* Method Switcher: Fiat & Cards vs Crypto */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-1.5 dark:bg-[#0B0A07]">
            <button
              type="button"
              onClick={() => {
                setMethodTab('fiat');
                setError(null);
              }}
              className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-extrabold transition-all ${
                methodTab === 'fiat'
                  ? 'bg-[#D4AF37] text-[#0A0906] shadow-sm'
                  : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#A89F8C] dark:hover:text-[#FAF6EC]'
              }`}
            >
              <Globe className="h-4 w-4" />
              <span>Cards &amp; Currencies</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMethodTab('crypto');
                setError(null);
              }}
              className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-extrabold transition-all ${
                methodTab === 'crypto'
                  ? 'bg-[#D4AF37] text-[#0A0906] shadow-sm'
                  : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#A89F8C] dark:hover:text-[#FAF6EC]'
              }`}
            >
              <Coins className="h-4 w-4" />
              <span>Crypto / Stablecoins</span>
            </button>
          </div>

          {methodTab === 'fiat' && paystackConfigured === false && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
              Paystack live key is not set on this server — deposits convert at live FX rates and credit your test wallet immediately.
            </div>
          )}

          {methodTab === 'crypto' && cryptoConfigured === false && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
              Crypto invoice checkout activates once <code className="font-mono font-bold">NOWPAYMENTS_API_KEY</code> is added to server environment variables. International USD/GBP/EUR cards work immediately under <strong className="font-bold">Cards &amp; Currencies</strong>.
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs font-medium text-rose-700 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
              <span>{error}</span>
            </div>
          )}

          {methodTab === 'fiat' ? (
            <>
              {/* Currency Selector Grid */}
              <div>
                <label className="mb-2 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Choose Payment Currency
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {currencies.map((cur) => {
                    const active = cur.code === selectedCurrency;
                    return (
                      <button
                        key={cur.code}
                        type="button"
                        onClick={() => handleSelectCurrency(cur.code)}
                        className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 transition-all ${
                          active
                            ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0A0906] shadow-sm'
                            : 'border-[#D4AF37]/25 bg-[#FAF7F0] text-[#3E3522] hover:bg-[#D4AF37]/15 dark:bg-[#0B0A07] dark:text-[#EAE2CF]'
                        }`}
                      >
                        <span className="text-xs font-black">{cur.code}</span>
                        <span
                          className={`text-[10px] font-semibold ${
                            active ? 'text-[#0A0906]/80' : 'text-[#8A7F6A]'
                          }`}
                        >
                          {cur.symbol}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Amount Presets */}
              <div>
                <label className="mb-2 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Select {activeCurrencyMeta.name} ({activeCurrencyMeta.code}) Amount
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {activeCurrencyMeta.presets.map((val) => {
                    const isSelected = amount === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        data-selected={isSelected ? 'true' : undefined}
                        onClick={() => handleSelectPreset(val)}
                        className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-extrabold transition-all ${
                          isSelected
                            ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0A0906] shadow-sm'
                            : 'border-[#D4AF37]/25 bg-[#FAF7F0] text-[#3E3522] hover:bg-[#D4AF37]/15 dark:bg-[#0B0A07] dark:text-[#EAE2CF]'
                        }`}
                      >
                        {activeCurrencyMeta.symbol}
                        {val.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Amount Field */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Or Enter Custom Amount ({activeCurrencyMeta.code})
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-[#8A7F6A]">
                    {activeCurrencyMeta.symbol}
                  </span>
                  <input
                    type="text"
                    inputMode={activeCurrencyMeta.decimals > 0 ? 'decimal' : 'numeric'}
                    value={customInput}
                    onChange={(e) => handleCustomChange(e.target.value)}
                    placeholder={String(activeCurrencyMeta.presets[1] || 10)}
                    className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-11 pr-16 font-mono text-base font-extrabold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#8A7F6A]">
                    {activeCurrencyMeta.code}
                  </span>
                </div>
              </div>

              {/* Live Conversion Preview for Non-NGN Currencies */}
              {selectedCurrency !== 'NGN' && (
                <div className="rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/10 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#6E6552] dark:text-[#D5CCB8]">
                      <ArrowRightLeft className="h-3.5 w-3.5 text-[#D4AF37]" />
                      Live Exchange Rate
                    </span>
                    <span className="font-mono font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                      1 {selectedCurrency} = ₦{activeCurrencyMeta.rateToNgn.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#6E6552] dark:text-[#D5CCB8]">
                      Wallet Credit (NGN)
                    </span>
                    <span className="font-mono text-base font-black text-[#8A6208] dark:text-[#F5D77A]">
                      ₦{convertedFiatNgn.toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                    International Visa, Mastercard &amp; supported regional channels settle automatically into your Naira wallet.
                  </p>
                </div>
              )}

              {/* Receipt Email Address */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Email Address (for confirmation)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmailTouched(true);
                    setEmail(e.target.value);
                  }}
                  placeholder="you@veribox.name.ng"
                  className="h-11 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-3.5 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
              </div>

              {/* Supported Channels Badges */}
              <div className="rounded-2xl border border-[#D4AF37]/15 bg-[#FAF7F0]/60 p-3.5 dark:bg-[#0B0A07]/60">
                <p className="text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Payment Channels Supported:
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-[#3E3522] dark:text-[#D5CCB8]">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>Global Visa / Mastercard</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Building2 className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>Bank Transfer (NGN)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Smartphone className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>Mobile Money (GHS/KES)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <PhoneCall className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>USSD / OPay / Kuda</span>
                  </div>
                </div>
              </div>

              {/* Primary Action Button */}
              <button
                type="button"
                onClick={() => void handleProceedFiatDeposit()}
                disabled={loading || !amount || convertedFiatNgn < 100}
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0A0906] transition-all hover:bg-[#E5C150] active:scale-[0.98] disabled:opacity-60 cursor-pointer shadow-lg shadow-[#D4AF37]/20"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      {paystackConfigured === false
                        ? 'Crediting Test Wallet...'
                        : 'Connecting to Secure Checkout...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Wallet className="h-4 w-4" />
                    <span>
                      {paystackConfigured === false
                        ? `Add Test Credit (${formatSourceAmount(amount, activeCurrencyMeta)} → ₦${convertedFiatNgn.toLocaleString()})`
                        : selectedCurrency === 'NGN'
                          ? `Pay ₦${convertedFiatNgn.toLocaleString()}`
                          : `Pay ${formatSourceAmount(amount, activeCurrencyMeta)} (Receive ₦${convertedFiatNgn.toLocaleString()})`}
                    </span>
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              {/* Crypto Asset Selection */}
              <div>
                <label className="mb-2 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Select Cryptocurrency / Network
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {cryptoOptions.map((coin) => {
                    const active = coin.code === selectedCrypto;
                    return (
                      <button
                        key={coin.code}
                        type="button"
                        onClick={() => {
                          setSelectedCrypto(coin.code);
                          setError(null);
                        }}
                        className={`flex min-h-[50px] flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-all ${
                          active
                            ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0A0906] shadow-sm'
                            : 'border-[#D4AF37]/25 bg-[#FAF7F0] text-[#3E3522] hover:bg-[#D4AF37]/15 dark:bg-[#0B0A07] dark:text-[#EAE2CF]'
                        }`}
                      >
                        <span className="text-xs font-black">{coin.label}</span>
                        <span
                          className={`text-[10px] font-semibold ${
                            active ? 'text-[#0A0906]/80' : 'text-[#8A7F6A]'
                          }`}
                        >
                          {coin.network} · Min ${coin.minUsd}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Crypto USD Amount Presets */}
              <div>
                <label className="mb-2 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Select Amount (USD Value)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {CRYPTO_USD_PRESETS.map((val) => {
                    const isSelected = cryptoUsdAmount === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => handleCryptoPreset(val)}
                        className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-extrabold transition-all ${
                          isSelected
                            ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0A0906] shadow-sm'
                            : 'border-[#D4AF37]/25 bg-[#FAF7F0] text-[#3E3522] hover:bg-[#D4AF37]/15 dark:bg-[#0B0A07] dark:text-[#EAE2CF]'
                        }`}
                      >
                        ${val.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Crypto USD Amount */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#6E6552] dark:text-[#A89F8C]">
                  Or Enter Custom USD Amount
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-mono text-base font-bold text-[#8A7F6A]">
                    $
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={cryptoCustomInput}
                    onChange={(e) => handleCryptoCustomChange(e.target.value)}
                    placeholder="10"
                    className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] pl-9 pr-16 font-mono text-base font-extrabold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#8A7F6A]">
                    USD
                  </span>
                </div>
              </div>

              {/* Live Crypto Conversion Card */}
              <div className="rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/10 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#6E6552] dark:text-[#D5CCB8]">
                    Selected Asset
                  </span>
                  <span className="font-mono font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                    {activeCryptoMeta.label}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#6E6552] dark:text-[#D5CCB8]">
                    Wallet Credit (NGN)
                  </span>
                  <span className="font-mono text-base font-black text-[#8A6208] dark:text-[#F5D77A]">
                    ₦{convertedCryptoNgn.toLocaleString()}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleProceedCryptoDeposit()}
                disabled={
                  loading ||
                  !cryptoUsdAmount ||
                  cryptoUsdAmount < activeCryptoMeta.minUsd ||
                  cryptoConfigured === false
                }
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0A0906] transition-all hover:bg-[#E5C150] active:scale-[0.98] disabled:opacity-60 cursor-pointer shadow-lg shadow-[#D4AF37]/20"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Creating {activeCryptoMeta.short} Invoice...</span>
                  </>
                ) : (
                  <>
                    <Coins className="h-4 w-4" />
                    <span>
                      Pay ${cryptoUsdAmount ? cryptoUsdAmount.toFixed(2) : '0.00'} via{' '}
                      {activeCryptoMeta.short} (Receive ₦{convertedCryptoNgn.toLocaleString()})
                    </span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
