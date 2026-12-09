import { useCallback, useEffect, useRef, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { BanLockoutModal } from './components/BanLockoutModal';
import {
  BackgroundLayer,
  type BackgroundSourcePreference,
  type ResolvedActiveBackground,
} from './components/BackgroundLayer';
import { BottomNav } from './components/BottomNav';
import { CornerDrawer } from './components/CornerDrawer';
import { CreateEmailTab } from './components/CreateEmailTab';
import { DepositModal } from './components/DepositModal';
import { EmailSubscriptionModal } from './components/EmailSubscriptionModal';
import { HomeEmailTab } from './components/HomeEmailTab';
import { ImageGenTab } from './components/ImageGenTab';
import { ProfileTab, type ProfileSubTab } from './components/ProfileTab';
import { AndroidAutoInstallModal, AndroidInstallBanner } from './components/PWAInstallButton';
import {
  PhoneNotificationAccessBanner,
  RealtimeNotificationCenter,
} from './components/RealtimeNotificationCenter';
import { SecurityPasswordModal } from './components/SecurityPasswordModal';
import { SmsTab } from './components/SmsTab';
import { TopBar } from './components/TopBar';
import { VerifiedBadgeModal } from './components/VerifiedBadgeModal';
import { WallpaperSubscriptionModal } from './components/WallpaperSubscriptionModal';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  ensurePushSubscription,
  getNotificationPermission,
  getRunningAppBuildId,
  hasSeenUpdateVersionKey,
  initAlwaysOnNotificationPermission,
  markUpdateVersionKeySeen,
  playNotificationFeedback,
  triggerSystemNotification,
  type RealtimeNotificationItem,
} from './utils/realtimeNotifications';
import type {
  AdminAiBrainReport,
  AdminDiagnosticsResponse,
  AdminInboundTestResult,
  AdminManagedUser,
  AdminTransferRecord,
  BanAppealRecord,
  CopiedOtpRecord,
  EmailCreatorSubscriptionState,
  EmailMessageDetail,
  EmailMessageSummary,
  GlobalBackgroundConfig,
  LowestNumberDeal,
  NumberCountryOption,
  NumberProviderId,
  NumberProviderQuote,
  NumberServiceOption,
  NumbersLockConfig,
  PhoneNumberEntry,
  PlatformFilter,
  PrivateNumberOrder,
  StrictBanEntry,
  TabId,
  TempEmailAccount,
  UserModerationAction,
  UserModerationLockoutState,
  VerifiedBadgeColor,
  VerifiedBadgeState,
  WallpaperPlanTier,
  WallpaperSubscriptionState,
  WalletTransferRecord,
} from './types';
import { parseJsonResponse } from './utils/apiFetch';
import { copyToClipboard } from './utils/clipboard';
import {
  loadStoredCustomBackground,
  readSyncLegacyCustomBackground,
  type CustomBackgroundState,
} from './utils/customBackgroundStorage';
import { CUSTOM_EMAIL_DOMAIN } from './utils/directEmailFallback';
import { cleanReadableMessageText, detectMessageBrand } from './utils/detectMessageBrand';
import { isDeviceOffline, isOfflineNetworkError } from './utils/network';
import {
  ensureSupabaseClient,
  getActiveSupabaseClient,
  getOwnerAdminEmails,
  isOwnerAdminEmail,
  readCachedAuthUser,
  refreshSupabasePublicConfig,
  syncSupabaseRealtimeAuth,
  writeCachedAuthUser,
} from './utils/supabase';

const STORAGE_KEYS = {
  emails: 'veribox_saved_emails_v3',
  deletedEmails: 'veribox_deleted_emails_v3',
  activeEmail: 'veribox_active_email_v3',
  savedNumbers: 'veribox_saved_numbers_v2',
  otpHistory: 'veribox_otp_history_v2',
  theme: 'veribox_theme_v2',
  autoRefresh: 'veribox_autorefresh_v2',
  activeOrders: 'veribox_active_orders_v2',
  numberHistory: 'veribox_number_history_v2',
  walletBalance: 'veribox_wallet_balance_v2',
  walletUserId: 'veribox_wallet_user_id_v2',
  creditedRefs: 'veribox_credited_refs_v2',
  pendingRef: 'veribox_pending_paystack_ref',
  pendingWallpaperRef: 'veribox_pending_wallpaper_ref',
  pendingEmailPassRef: 'veribox_pending_email_pass_ref',
  pendingBadgeRef: 'veribox_pending_badge_ref',
  wallpaperSubCache: 'veribox_wallpaper_sub_v1',
  emailPassSubCache: 'veribox_email_pass_sub_v1',
  badgeStateCache: 'veribox_badge_state_v1',
  weeklyGenerateQuota: 'veribox_weekly_generate_quota_v1',
  globalBgCache: 'veribox_global_bg_cache_v1',
  numbersLockCache: 'veribox_numbers_lock_cache_v1',
  moderationLockoutCache: 'veribox_moderation_lockout_v1',
  lastAuthEmail: 'veribox_last_auth_email_v1',
  verifiedBadgeCache: 'veribox_verified_badge_cache_v1',
  numbersServicesCache: 'veribox_numbers_services_v1',
  numbersLowestDealsCache: 'veribox_numbers_lowest_deals_v1',
};

const FREE_WEEKLY_EMAIL_LIMIT = 5;

function getLocalWeekKey(): string {
  const now = new Date();
  const dayOfWeek = (now.getDay() + 6) % 7;
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
  const y = weekStart.getFullYear();
  const m = String(weekStart.getMonth() + 1).padStart(2, '0');
  const d = String(weekStart.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readWeeklyGenerateCount(userId: string): number {
  const weekKey = getLocalWeekKey();
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.weeklyGenerateQuota);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, { week?: string; count?: number }>;
    const entry = map[userId];
    if (!entry || entry.week !== weekKey) return 0;
    return Math.max(0, Math.min(FREE_WEEKLY_EMAIL_LIMIT, Number(entry.count) || 0));
  } catch {
    return 0;
  }
}

function writeWeeklyGenerateCount(userId: string, nextCount: number): number {
  const weekKey = getLocalWeekKey();
  const clamped = Math.max(0, Math.min(FREE_WEEKLY_EMAIL_LIMIT, nextCount));
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.weeklyGenerateQuota);
    const map = raw ? (JSON.parse(raw) as Record<string, { week?: string; count?: number }>) : {};
    map[userId] = { week: weekKey, count: clamped };
    localStorage.setItem(STORAGE_KEYS.weeklyGenerateQuota, JSON.stringify(map));
  } catch {
    // Non-blocking
  }
  return clamped;
}

const DEFAULT_SERVICES: NumberServiceOption[] = [
  { id: 'whatsapp', name: 'WhatsApp', popular: true },
  { id: 'instagram', name: 'Instagram', popular: true },
  { id: 'facebook', name: 'Facebook', popular: true },
  { id: 'tiktok', name: 'TikTok', popular: true },
  { id: 'telegram', name: 'Telegram', popular: true },
  { id: 'google', name: 'Google / Gmail', popular: true },
];

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function readLastAuthEmail(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.lastAuthEmail);
    return raw && raw.includes('@') ? raw.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

function writeLastAuthEmail(email: string | null) {
  try {
    if (email && email.includes('@')) {
      localStorage.setItem(STORAGE_KEYS.lastAuthEmail, email.trim().toLowerCase());
    } else {
      localStorage.removeItem(STORAGE_KEYS.lastAuthEmail);
    }
  } catch {
    // non-blocking
  }
}

function readCachedModerationLockout(): UserModerationLockoutState | null {
  const cached = readStorage<UserModerationLockoutState | null>(
    STORAGE_KEYS.moderationLockoutCache,
    null
  );
  if (!cached || !cached.blocked) return null;
  return cached;
}

function writeCachedModerationLockout(lockout: UserModerationLockoutState | null) {
  try {
    if (lockout && lockout.blocked) {
      localStorage.setItem(STORAGE_KEYS.moderationLockoutCache, JSON.stringify(lockout));
    } else {
      localStorage.removeItem(STORAGE_KEYS.moderationLockoutCache);
    }
  } catch {
    // non-blocking
  }
}

function getOrCreateWalletUserId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEYS.walletUserId);
    if (existing) return existing;
    const created = `vbw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(STORAGE_KEYS.walletUserId, created);
    return created;
  } catch {
    return 'vbw-default';
  }
}

function markReferenceCredited(reference: string): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.creditedRefs);
    const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    if (list.includes(reference)) return false;
    const next = [reference, ...list].slice(0, 100);
    localStorage.setItem(STORAGE_KEYS.creditedRefs, JSON.stringify(next));
    return true;
  } catch {
    return true;
  }
}

function isCustomDomainMailbox(
  account: TempEmailAccount | null | undefined,
  domain: string = CUSTOM_EMAIL_DOMAIN
): account is TempEmailAccount {
  const cleanDomain = (domain || CUSTOM_EMAIL_DOMAIN).trim().toLowerCase().replace(/^@+/, '');
  return Boolean(
    account &&
      typeof account.address === 'string' &&
      account.address.toLowerCase().endsWith(`@${cleanDomain}`)
  );
}

function scopedEmailStorageKey(baseKey: string, userId: string): string {
  return `${baseKey}:${userId || 'guest'}`;
}

function readScopedEmailList(
  baseKey: string,
  userId: string,
  domain: string = CUSTOM_EMAIL_DOMAIN
): TempEmailAccount[] {
  return readStorage<TempEmailAccount[]>(scopedEmailStorageKey(baseKey, userId), []).filter((a) =>
    isCustomDomainMailbox(a, domain)
  );
}

function readScopedActiveEmail(
  userId: string,
  domain: string = CUSTOM_EMAIL_DOMAIN
): TempEmailAccount | null {
  const stored = readStorage<TempEmailAccount | null>(
    scopedEmailStorageKey(STORAGE_KEYS.activeEmail, userId),
    null
  );
  return isCustomDomainMailbox(stored, domain) ? stored : null;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [fiveSimConfigured, setFiveSimConfigured] = useState<boolean>(true);
  const [grizzlyConfigured, setGrizzlyConfigured] = useState<boolean>(true);

  const [isDark, setIsDark] = useState<boolean>(() => {
    const stored = readStorage<string | null>(STORAGE_KEYS.theme, null);
    if (stored === 'light') return false;
    return true;
  });

  const [autoRefresh, setAutoRefresh] = useState<boolean>(() =>
    readStorage<boolean>(STORAGE_KEYS.autoRefresh, true)
  );
  const countdown = 3;

  // Supabase Auth & Naira Wallet Balance state (0ms cached hydration for installed PWAs, verified quietly in background)
  const [authUser, setAuthUser] = useState<SupabaseUser | null>(() => readCachedAuthUser());
  const [authHydrated, setAuthHydrated] = useState<boolean>(() => Boolean(readCachedAuthUser()));
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authActionReason, setAuthActionReason] = useState<string | null>(null);
  const [securityPasswordDismissedUid, setSecurityPasswordDismissedUid] = useState<string | null>(null);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState<boolean>(false);
  const pendingAuthActionRef = useRef<(() => void) | null>(null);
  const handledManualAuthRef = useRef<boolean>(false);
  const suppressTransientSignOutRef = useRef<boolean>(false);

  const [guestWalletId] = useState<string>(() => getOrCreateWalletUserId());
  const [ownerAdminEmails, setOwnerAdminEmails] = useState<string[]>(() => getOwnerAdminEmails());
  useEffect(() => {
    let active = true;
    void refreshSupabasePublicConfig().then((emails) => {
      if (active && Array.isArray(emails) && emails.length > 0) {
        setOwnerAdminEmails(emails);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  const isAuthenticated = Boolean(authUser);
  const isOwnerAdmin = isOwnerAdminEmail(authUser?.email, ownerAdminEmails);
  const walletUserId = authUser?.id || guestWalletId;
  const [walletBalance, setWalletBalance] = useState<number>(() =>
    readStorage<number>(scopedEmailStorageKey(STORAGE_KEYS.walletBalance, walletUserId), 0)
  );
  const [walletScopeId, setWalletScopeId] = useState<string>(walletUserId);
  const [reservedBalance, setReservedBalance] = useState<number>(0);
  const [depositModalOpen, setDepositModalOpen] = useState<boolean>(false);
  const [moderationLockout, setModerationLockout] = useState<UserModerationLockoutState | null>(() => {
    const cached = readCachedAuthUser();
    if (isOwnerAdminEmail(cached?.email)) return null;
    return readCachedModerationLockout();
  });
  const [isAccountVerified, setIsAccountVerified] = useState<boolean>(() => {
    const map = readStorage<Record<string, boolean>>(STORAGE_KEYS.verifiedBadgeCache, {});
    return Boolean(map[walletUserId]);
  });
  const [accountBadgeColor, setAccountBadgeColor] = useState<VerifiedBadgeColor | null>(null);
  const [badgeState, setBadgeState] = useState<VerifiedBadgeState | null>(() =>
    readStorage<VerifiedBadgeState | null>(
      `${STORAGE_KEYS.badgeStateCache}:${walletUserId}`,
      null
    )
  );
  const [badgeModalOpen, setBadgeModalOpen] = useState<boolean>(false);
  const [depositSuggestedAmount, setDepositSuggestedAmount] = useState<number | null>(null);
  const [depositIntentLabel, setDepositIntentLabel] = useState<string | null>(null);
  const moderationCheckSeqRef = useRef<number>(0);
  const [pendingAppealVerifyToken, setPendingAppealVerifyToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('appeal_verify');
    } catch {
      return null;
    }
  });
  const [appealVerifyBusy, setAppealVerifyBusy] = useState<boolean>(false);
  const [appealVerifyError, setAppealVerifyError] = useState<string | null>(null);
  const [appealVerifyResult, setAppealVerifyResult] = useState<{
    appeal: BanAppealRecord;
    unlocked: boolean;
    message: string;
  } | null>(null);

  // Owner Admin Diagnostics state (only active when signed in as preciousddkid@gmail.com)
  const [adminDiagnostics, setAdminDiagnostics] = useState<AdminDiagnosticsResponse | null>(null);
  const [adminLoading, setAdminLoading] = useState<boolean>(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [testingInbound, setTestingInbound] = useState<boolean>(false);
  const [adminTestResult, setAdminTestResult] = useState<AdminInboundTestResult | null>(null);
  const [adminTestError, setAdminTestError] = useState<string | null>(null);
  const [profileInitialSubTab, setProfileInitialSubTab] = useState<ProfileSubTab>('account');
  const [adminUsers, setAdminUsers] = useState<AdminManagedUser[]>([]);
  const [strictBans, setStrictBans] = useState<StrictBanEntry[]>([]);
  const [banningVisitor, setBanningVisitor] = useState<boolean>(false);
  const [adminUsersLoading, setAdminUsersLoading] = useState<boolean>(false);
  const [adminUsersError, setAdminUsersError] = useState<string | null>(null);
  const [moderatingUserId, setModeratingUserId] = useState<string | null>(null);
  const [aiBrainReport, setAiBrainReport] = useState<AdminAiBrainReport | null>(null);
  const [aiBrainLoading, setAiBrainLoading] = useState<boolean>(false);
  const [aiReviewWaitHours, setAiReviewWaitHours] = useState<number>(6);
  const [androidApkConfig, setAndroidApkConfig] = useState<{
    packageName: string;
    sha256Fingerprints: string[];
    configured: boolean;
  }>({ packageName: '', sha256Fingerprints: [], configured: false });
  const [adminTransfers, setAdminTransfers] = useState<AdminTransferRecord[]>([]);
  const [adminTransfersLoading, setAdminTransfersLoading] = useState<boolean>(false);
  const [adminTransfersError, setAdminTransfersError] = useState<string | null>(null);
  const [userTransfers, setUserTransfers] = useState<WalletTransferRecord[]>([]);
  const [userTransfersLoading, setUserTransfersLoading] = useState<boolean>(false);
  const [userTransfersError, setUserTransfersError] = useState<string | null>(null);
  const autoSwitchedAdminUserIdRef = useRef<string | null>(null);
  const adminDiagnosticsInFlightRef = useRef<boolean>(false);
  const splashDismissedRef = useRef<boolean>(false);
  const [personalBgHydrated, setPersonalBgHydrated] = useState<boolean>(false);
  const [mediaVisualReady, setMediaVisualReady] = useState<boolean>(false);

  const [customBackground, setCustomBackground] = useState<CustomBackgroundState | null>(() =>
    readSyncLegacyCustomBackground(walletUserId)
  );
  const [wallpaperSub, setWallpaperSub] = useState<WallpaperSubscriptionState | null>(() =>
    readStorage<WallpaperSubscriptionState | null>(
      `${STORAGE_KEYS.wallpaperSubCache}:${walletUserId}`,
      null
    )
  );
  const [wallpaperExpiryNowMs, setWallpaperExpiryNowMs] = useState<number>(() => Date.now());
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState<boolean>(false);
  const [wallpaperModalInitialTier, setWallpaperModalInitialTier] = useState<
    WallpaperPlanTier | undefined
  >(undefined);
  const [wallpaperPickerRequestToken, setWallpaperPickerRequestToken] = useState<number>(0);
  const pendingPickerAfterPayRef = useRef<boolean>(false);

  const [emailPassSub, setEmailPassSub] = useState<EmailCreatorSubscriptionState | null>(() =>
    readStorage<EmailCreatorSubscriptionState | null>(
      `${STORAGE_KEYS.emailPassSubCache}:${walletUserId}`,
      null
    )
  );
  const [emailPassExpiryNowMs, setEmailPassExpiryNowMs] = useState<number>(() => Date.now());
  const [emailPassModalOpen, setEmailPassModalOpen] = useState<boolean>(false);

  const [globalBgConfig, setGlobalBgConfig] = useState<GlobalBackgroundConfig | null>(() =>
    readStorage<GlobalBackgroundConfig | null>(STORAGE_KEYS.globalBgCache, null)
  );
  const [numbersLock, setNumbersLock] = useState<NumbersLockConfig>(() => {
    const cachedLock = readStorage<NumbersLockConfig | null>(STORAGE_KEYS.numbersLockCache, null);
    if (cachedLock && typeof cachedLock.locked === 'boolean') return cachedLock;
    const cachedBg = readStorage<GlobalBackgroundConfig | null>(STORAGE_KEYS.globalBgCache, null);
    if (cachedBg?.numbersLock && typeof cachedBg.numbersLock.locked === 'boolean') {
      return cachedBg.numbersLock;
    }
    return {
      locked: false,
      message: 'Number not available right now.',
      updatedAt: new Date(0).toISOString(),
      updatedBy: null,
    };
  });
  const [globalBgServerOffsetMs, setGlobalBgServerOffsetMs] = useState<number>(0);
  const [bgSourcePreference, setBgSourcePreference] = useState<BackgroundSourcePreference>(() => {
    const saved = readStorage<string | null>('veribox_bg_source_pref_v1', null);
    if (saved === 'personal' || saved === 'owner' || saved === 'auto') return saved;
    return 'auto';
  });
  const [resolvedActiveBg, setResolvedActiveBg] = useState<ResolvedActiveBackground | null>(null);
  const [allGlobalSlotsBroken, setAllGlobalSlotsBroken] = useState<boolean>(false);
  const activeBgObjectUrlRef = useRef<string | null>(null);

  const securityPasswordModalOpen = Boolean(
    isOnline &&
      authHydrated &&
      authUser &&
      !authModalOpen &&
      !moderationLockout?.blocked &&
      (passwordRecoveryMode ||
        ((authUser.app_metadata?.provider === 'google' ||
          (Array.isArray(authUser.identities) &&
            authUser.identities.some((i) => i.provider === 'google'))) &&
          !Boolean(authUser.user_metadata?.has_app_password) &&
          !(
            Array.isArray(authUser.identities) &&
            authUser.identities.some((i) => i.provider === 'email')
          ) &&
          securityPasswordDismissedUid !== authUser.id))
  );

  // When an overlay or modal (Sign In, Corner Menu, Wallet/Badge/Wallpaper, Security Password) is open,
  // hide the underlying inbox and bottom bar so only the live wallpaper and active card appear cleanly.
  const isOverlayOpen = Boolean(authModalOpen || drawerOpen);
  const isBackgroundHidden = Boolean(
    isOverlayOpen ||
      depositModalOpen ||
      wallpaperModalOpen ||
      emailPassModalOpen ||
      badgeModalOpen ||
      securityPasswordModalOpen
  );

  const handleChangeBgSourcePreference = useCallback((pref: BackgroundSourcePreference) => {
    setBgSourcePreference(pref);
    try {
      localStorage.setItem('veribox_bg_source_pref_v1', JSON.stringify(pref));
    } catch {
      // ignore
    }
  }, []);

  const handleSaveCustomBackground = useCallback((nextBg: CustomBackgroundState | null) => {
    const previousUrl = activeBgObjectUrlRef.current;
    activeBgObjectUrlRef.current = nextBg?.isObjectUrl ? nextBg.url : null;
    setCustomBackground(nextBg);
    if (previousUrl && previousUrl !== nextBg?.url) {
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(previousUrl);
        } catch {
          // Non-blocking
        }
      }, 250);
    }
  }, []);

  // Load strict per-user custom wallpaper whenever walletUserId switches (never leak across users!)
  useEffect(() => {
    let cancelled = false;
    const syncCached = readSyncLegacyCustomBackground(walletUserId);
    if (syncCached) {
      handleSaveCustomBackground(syncCached);
    }

    void loadStoredCustomBackground(walletUserId)
      .then((loaded) => {
        if (cancelled) {
          if (loaded?.isObjectUrl) {
            try {
              URL.revokeObjectURL(loaded.url);
            } catch {
              // Non-blocking
            }
          }
          return;
        }
        handleSaveCustomBackground(loaded);
      })
      .finally(() => {
        if (!cancelled) {
          setPersonalBgHydrated(true);
        }
      });
    return () => {
      cancelled = true;
      const activeUrl = activeBgObjectUrlRef.current;
      if (activeUrl) {
        try {
          URL.revokeObjectURL(activeUrl);
        } catch {
          // Non-blocking
        }
        activeBgObjectUrlRef.current = null;
      }
    };
  }, [walletUserId, handleSaveCustomBackground]);

  const isWallpaperPaidActive = Boolean(
    isOwnerAdmin ||
      (wallpaperSub?.active &&
        wallpaperSub.subscription?.expiresAt &&
        Date.parse(wallpaperSub.subscription.expiresAt) > wallpaperExpiryNowMs)
  );

  const emailPassExpiresMs = emailPassSub?.subscription?.expiresAt
    ? Date.parse(emailPassSub.subscription.expiresAt)
    : 0;
  const isEmailPassUnlocked = Boolean(
    isOwnerAdmin ||
      (emailPassSub?.active &&
        emailPassSub.subscription?.expiresAt &&
        emailPassExpiresMs > emailPassExpiryNowMs)
  );
  const emailPassDaysLeft =
    isEmailPassUnlocked && Number.isFinite(emailPassExpiresMs) && emailPassExpiresMs > emailPassExpiryNowMs
      ? Math.max(1, Math.ceil((emailPassExpiresMs - emailPassExpiryNowMs) / 86_400_000))
      : 0;

  const applyNumbersLockPayload = useCallback((lockCfg: NumbersLockConfig | null | undefined) => {
    if (!lockCfg || typeof lockCfg.locked !== 'boolean') return;
    const normalized: NumbersLockConfig = {
      locked: Boolean(lockCfg.locked),
      message:
        typeof lockCfg.message === 'string' && lockCfg.message.trim()
          ? lockCfg.message.trim()
          : 'Number not available right now.',
      updatedAt: lockCfg.updatedAt || new Date().toISOString(),
      updatedBy: lockCfg.updatedBy ?? null,
    };
    setNumbersLock(normalized);
    if (!normalized.locked) {
      setAcquireError(null);
      setFiveSimConfigured(true);
      setGrizzlyConfigured(true);
    }
    try {
      localStorage.setItem(STORAGE_KEYS.numbersLockCache, JSON.stringify(normalized));
    } catch {
      // non-blocking
    }
  }, []);

  const applyGlobalBgPayload = useCallback(
    (data: GlobalBackgroundConfig | null) => {
      if (!data || !Array.isArray(data.slots)) return;
      setAllGlobalSlotsBroken(false);
      if (typeof data.serverNow === 'number' && Number.isFinite(data.serverNow)) {
        setGlobalBgServerOffsetMs(data.serverNow - Date.now());
      }
      setGlobalBgConfig(data);
      try {
        localStorage.setItem(STORAGE_KEYS.globalBgCache, JSON.stringify(data));
      } catch {
        // non-blocking
      }
      if (data.numbersLock) {
        applyNumbersLockPayload(data.numbersLock);
      }
    },
    [applyNumbersLockPayload]
  );

  // Lock Safari / iOS / Android PWA pinch-zoom & reset viewport scroll cleanly across rotation and keyboard close
  useEffect(() => {
    const isEditableFocused = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (el as HTMLElement).isContentEditable
      );
    };

    const resetDocumentScroll = () => {
      try {
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      } catch {
        // non-blocking
      }
    };

    let settleTimers: number[] = [];
    const handleOrientationOrResize = () => {
      resetDocumentScroll();
      settleTimers.forEach((id) => window.clearTimeout(id));
      settleTimers = [
        window.setTimeout(resetDocumentScroll, 120),
        window.setTimeout(resetDocumentScroll, 360),
      ];
    };

    const handleFocusOut = () => {
      window.setTimeout(() => {
        if (!isEditableFocused()) {
          resetDocumentScroll();
        }
      }, 60);
    };

    const handleVisualViewportScroll = () => {
      if (!isEditableFocused() && (window.visualViewport?.offsetTop || window.scrollY)) {
        resetDocumentScroll();
      }
    };

    resetDocumentScroll();
    window.addEventListener('resize', handleOrientationOrResize);
    window.addEventListener('orientationchange', handleOrientationOrResize);
    window.addEventListener('pageshow', handleOrientationOrResize);
    window.addEventListener('focusout', handleFocusOut);
    window.visualViewport?.addEventListener('resize', handleOrientationOrResize);
    window.visualViewport?.addEventListener('scroll', handleVisualViewportScroll);

    const preventGesture = (e: Event) => {
      e.preventDefault();
    };
    const preventPinchTouch = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };
    document.addEventListener('gesturestart', preventGesture, { passive: false });
    document.addEventListener('gesturechange', preventGesture, { passive: false });
    document.addEventListener('gestureend', preventGesture, { passive: false });
    document.addEventListener('touchmove', preventPinchTouch, { passive: false });
    return () => {
      settleTimers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', handleOrientationOrResize);
      window.removeEventListener('orientationchange', handleOrientationOrResize);
      window.removeEventListener('pageshow', handleOrientationOrResize);
      window.removeEventListener('focusout', handleFocusOut);
      window.visualViewport?.removeEventListener('resize', handleOrientationOrResize);
      window.visualViewport?.removeEventListener('scroll', handleVisualViewportScroll);
      document.removeEventListener('gesturestart', preventGesture);
      document.removeEventListener('gesturechange', preventGesture);
      document.removeEventListener('gestureend', preventGesture);
      document.removeEventListener('touchmove', preventPinchTouch);
    };
  }, []);

  // Real-time SSE + hydration for Owner's Global 3-Video/Picture Background Broadcast & Phone Number Key Lock
  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    const fetchLatestGlobalBg = async () => {
      if (isDeviceOffline()) return;
      try {
        const res = await fetch('/api/background/global', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await parseJsonResponse<GlobalBackgroundConfig>(res);
        if (active) {
          applyGlobalBgPayload(data);
        }
      } catch {
        // non-blocking
      }
    };

    const connectStream = () => {
      if (!active || isDeviceOffline()) return;
      try {
        source?.close();
      } catch {
        // ignore
      }
      source = new EventSource('/api/background/stream');
      source.addEventListener('background', (evt: MessageEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(evt.data) as GlobalBackgroundConfig;
          applyGlobalBgPayload(parsed);
        } catch {
          // ignore malformed keepalive
        }
      });
      source.addEventListener('numbers_lock', (evt: MessageEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(evt.data) as NumbersLockConfig;
          applyNumbersLockPayload(parsed);
        } catch {
          // ignore
        }
      });
      source.onerror = () => {
        if (!active) return;
        try {
          source?.close();
        } catch {
          // ignore
        }
        source = null;
        if (reconnectTimer === null && !isDeviceOffline()) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connectStream();
          }, 4000);
        }
      };
    };

    void fetchLatestGlobalBg();
    connectStream();

    const handleResumeSync = () => {
      if (document.visibilityState === 'hidden' || isDeviceOffline()) return;
      void fetchLatestGlobalBg();
    };
    window.addEventListener('online', handleResumeSync);
    window.addEventListener('focus', handleResumeSync);

    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try {
        source?.close();
      } catch {
        // ignore
      }
      window.removeEventListener('online', handleResumeSync);
      window.removeEventListener('focus', handleResumeSync);
    };
  }, [isOnline, applyGlobalBgPayload, applyNumbersLockPayload]);

  // Private Numbers Flow state (Setup -> Active Receiver -> History)
  const [services, setServices] = useState<NumberServiceOption[]>(() => {
    const cached = readStorage<NumberServiceOption[]>(STORAGE_KEYS.numbersServicesCache, []);
    return cached.length > 0 ? cached : DEFAULT_SERVICES;
  });
  const [selectedService, setSelectedService] = useState<NumberServiceOption | null>(null);
  const [servicesLoading, setServicesLoading] = useState<boolean>(false);

  const [countries, setCountries] = useState<NumberCountryOption[]>([]);
  const [selectedCountry, setSelectedCountry] = useState<NumberCountryOption | null>(null);
  const [selectedProviderQuote, setSelectedProviderQuote] = useState<NumberProviderQuote | null>(null);
  const [countriesLoading, setCountriesLoading] = useState<boolean>(false);
  const [lowestDeals, setLowestDeals] = useState<LowestNumberDeal[]>(() =>
    readStorage<LowestNumberDeal[]>(STORAGE_KEYS.numbersLowestDealsCache, [])
  );
  const [lowestDealsLoading, setLowestDealsLoading] = useState<boolean>(false);
  const [quantity, setQuantity] = useState<number>(1);

  const [activeOrders, setActiveOrders] = useState<PrivateNumberOrder[]>(() =>
    readStorage<PrivateNumberOrder[]>(STORAGE_KEYS.activeOrders, [])
  );
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(() => {
    const saved = readStorage<PrivateNumberOrder[]>(STORAGE_KEYS.activeOrders, []);
    return saved[0]?.id ?? null;
  });
  const [numberHistory, setNumberHistory] = useState<PrivateNumberOrder[]>(() =>
    readStorage<PrivateNumberOrder[]>(STORAGE_KEYS.numberHistory, [])
  );
  const [numbersViewMode, setNumbersViewMode] = useState<'setup' | 'receiver' | 'history'>('setup');
  const [acquiring, setAcquiring] = useState<boolean>(false);
  const [acquireError, setAcquireError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState<boolean>(false);

  // Email state (custom domain from process.env.EMAIL_DOMAIN, strictly isolated per walletUserId)
  const [emailDomain, setEmailDomain] = useState<string>(CUSTOM_EMAIL_DOMAIN);
  const [emailScopeId, setEmailScopeId] = useState<string>(walletUserId);
  const [savedEmails, setSavedEmails] = useState<TempEmailAccount[]>(() =>
    readScopedEmailList(STORAGE_KEYS.emails, walletUserId, CUSTOM_EMAIL_DOMAIN)
  );
  const [deletedEmails, setDeletedEmails] = useState<TempEmailAccount[]>(() =>
    readScopedEmailList(STORAGE_KEYS.deletedEmails, walletUserId, CUSTOM_EMAIL_DOMAIN)
  );
  const [activeEmail, setActiveEmail] = useState<TempEmailAccount | null>(() =>
    readScopedActiveEmail(walletUserId, CUSTOM_EMAIL_DOMAIN)
  );
  const [emailMessages, setEmailMessages] = useState<EmailMessageSummary[]>([]);
  const [selectedEmailDetail, setSelectedEmailDetail] = useState<EmailMessageDetail | null>(null);
  const [loadingEmailMessages, setLoadingEmailMessages] = useState<boolean>(false);
  const [loadingEmailDetail, setLoadingEmailDetail] = useState<boolean>(false);
  const [generatingEmail, setGeneratingEmail] = useState<boolean>(false);
  const [emailStreamConnected, setEmailStreamConnected] = useState<boolean>(false);
  const [supabaseRealtimeConnected, setSupabaseRealtimeConnected] = useState<boolean>(false);
  const [lastEmailCheckedAt, setLastEmailCheckedAt] = useState<string | null>(null);
  const [weeklyGenerateUsed, setWeeklyGenerateUsed] = useState<number>(() =>
    readWeeklyGenerateCount(walletUserId)
  );
  const [emailError, setEmailError] = useState<string | null>(null);
  const [generateEmailError, setGenerateEmailError] = useState<string | null>(null);

  // Profile / Vault state
  const [savedNumbers, setSavedNumbers] = useState<PhoneNumberEntry[]>(() =>
    readStorage<PhoneNumberEntry[]>(STORAGE_KEYS.savedNumbers, [])
  );
  const [otpHistory, setOtpHistory] = useState<CopiedOtpRecord[]>(() =>
    readStorage<CopiedOtpRecord[]>(STORAGE_KEYS.otpHistory, [])
  );

  const lastFetchedAddressRef = useRef<string | null>(null);
  const knownEmailMsgIdsRef = useRef<Set<string>>(new Set());
  const emailMessagesRef = useRef<EmailMessageSummary[]>(emailMessages);
  emailMessagesRef.current = emailMessages;
  const inboxPollInFlightRef = useRef<boolean>(false);
  const notifiedSmsOrderIdsRef = useRef<Set<number>>(new Set());
  const notifiedEmailAlertIdsRef = useRef<Set<string>>(new Set());
  const notifiedVersionKeysRef = useRef<Set<string>>(new Set());
  const autoRefundedOrderIdsRef = useRef<Set<number>>(new Set());
  const [realtimeAlerts, setRealtimeAlerts] = useState<RealtimeNotificationItem[]>([]);
  const walletBalanceRef = useRef<number>(walletBalance);
  walletBalanceRef.current = walletBalance;

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#0A0906' : '#FAF7F0');
    }
    localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(isDark ? 'dark' : 'light'));
  }, [isDark]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.autoRefresh, JSON.stringify(autoRefresh));
  }, [autoRefresh]);

  // Switch isolated email vault whenever the active user (or guest session) changes
  useEffect(() => {
    if (walletUserId === emailScopeId) return;
    lastFetchedAddressRef.current = null;
    knownEmailMsgIdsRef.current = new Set();
    setEmailMessages([]);
    setSelectedEmailDetail(null);
    setEmailError(null);
    setSavedEmails(readScopedEmailList(STORAGE_KEYS.emails, walletUserId, emailDomain));
    setDeletedEmails(readScopedEmailList(STORAGE_KEYS.deletedEmails, walletUserId, emailDomain));
    setActiveEmail(readScopedActiveEmail(walletUserId, emailDomain));
    setEmailScopeId(walletUserId);
  }, [walletUserId, emailScopeId, emailDomain]);

  useEffect(() => {
    if (emailScopeId !== walletUserId) return;
    localStorage.setItem(
      scopedEmailStorageKey(STORAGE_KEYS.emails, emailScopeId),
      JSON.stringify(savedEmails)
    );
  }, [savedEmails, emailScopeId, walletUserId]);

  useEffect(() => {
    if (emailScopeId !== walletUserId) return;
    localStorage.setItem(
      scopedEmailStorageKey(STORAGE_KEYS.deletedEmails, emailScopeId),
      JSON.stringify(deletedEmails)
    );
  }, [deletedEmails, emailScopeId, walletUserId]);

  useEffect(() => {
    if (emailScopeId !== walletUserId) return;
    localStorage.setItem(
      scopedEmailStorageKey(STORAGE_KEYS.activeEmail, emailScopeId),
      JSON.stringify(activeEmail)
    );
  }, [activeEmail, emailScopeId, walletUserId]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.savedNumbers, JSON.stringify(savedNumbers));
  }, [savedNumbers]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.otpHistory, JSON.stringify(otpHistory));
  }, [otpHistory]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.activeOrders, JSON.stringify(activeOrders));
  }, [activeOrders]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.numberHistory, JSON.stringify(numberHistory));
  }, [numberHistory]);

  // Switch scoped wallet balance cleanly when switching user / guest session
  useEffect(() => {
    if (walletUserId === walletScopeId) return;
    const scopedCached = readStorage<number | null>(
      scopedEmailStorageKey(STORAGE_KEYS.walletBalance, walletUserId),
      null
    );
    if (typeof scopedCached === 'number') {
      setWalletBalance(scopedCached);
    } else {
      setWalletBalance(0);
    }
    setWalletScopeId(walletUserId);
  }, [walletUserId, walletScopeId]);

  useEffect(() => {
    if (walletScopeId !== walletUserId) return;
    localStorage.setItem(
      scopedEmailStorageKey(STORAGE_KEYS.walletBalance, walletScopeId),
      JSON.stringify(walletBalance)
    );
  }, [walletBalance, walletScopeId, walletUserId]);

  useEffect(() => {
    setWeeklyGenerateUsed(readWeeklyGenerateCount(walletUserId));
  }, [walletUserId]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2400);
  }, []);

  const pushRealtimeNotification = useCallback(
    (
      item: Omit<RealtimeNotificationItem, 'createdAt'> & {
        swTag?: string;
        swUrl?: string;
      }
    ) => {
      const entry: RealtimeNotificationItem = {
        ...item,
        createdAt: Date.now(),
      };
      setRealtimeAlerts((prev) => [entry, ...prev.filter((x) => x.id !== entry.id)].slice(0, 3));
      playNotificationFeedback(entry.kind);
      void triggerSystemNotification({
        title: entry.title,
        body: entry.body,
        tag: item.swTag || entry.id,
        url: item.swUrl || '/',
        data: {
          kind: entry.kind,
          targetTab: entry.targetTab,
          emailMessageId: entry.emailMessageId,
          orderId: entry.orderId,
          versionKey: entry.versionKey,
        },
      });
      if (!entry.sticky) {
        window.setTimeout(() => {
          setRealtimeAlerts((prev) => prev.filter((x) => x.id !== entry.id));
        }, 8500);
      }
    },
    []
  );

  const applyAppUpgradeReload = useCallback(async (versionKey?: string) => {
    if (versionKey) {
      markUpdateVersionKeySeen(versionKey);
    }
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        await reg?.update().catch(() => undefined);
      }
    } catch {
      // ignore SW skip errors
    }
    window.location.reload();
  }, []);

  const checkServerAppVersion = useCallback(async () => {
    if (isDeviceOffline()) return;
    try {
      const res = await fetch('/api/app/version', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await parseJsonResponse<{
        buildId?: string;
        releaseId?: string | null;
        title?: string;
        notes?: string;
        releasedAt?: string | null;
      }>(res);

      const runningBuild = getRunningAppBuildId();
      const serverBuild = (data.buildId || '').trim();
      const hasNewDeploy =
        Boolean(serverBuild) &&
        serverBuild !== 'dev-local' &&
        runningBuild !== 'dev-local' &&
        serverBuild !== runningBuild;

      let versionKey: string | null = null;
      let updateTitle = data.title || 'New VeriBox Upgrade Live';
      let updateBody =
        data.notes ||
        'A fresh upgrade has been published. Tap to enter the updated app.';

      if (hasNewDeploy) {
        versionKey = `build:${serverBuild}`;
      } else if (data.releaseId) {
        const releasedMs = data.releasedAt ? Date.parse(data.releasedAt) : NaN;
        const isRecent = !Number.isFinite(releasedMs) || Date.now() - releasedMs < 1000 * 60 * 60 * 24 * 7;
        if (isRecent) {
          versionKey = `rel:${data.releaseId}`;
        }
      }

      if (!versionKey) return;
      if (hasSeenUpdateVersionKey(versionKey) || notifiedVersionKeysRef.current.has(versionKey)) {
        return;
      }
      notifiedVersionKeysRef.current.add(versionKey);

      pushRealtimeNotification({
        id: `upgrade-${versionKey}`,
        kind: 'update',
        title: updateTitle,
        body: updateBody,
        actionLabel: 'Enter Updated App',
        versionKey,
        sticky: true,
        swTag: `veribox-upgrade-${versionKey}`,
        swUrl: '/',
      });
    } catch {
      // ignore transient offline errors
    }
  }, [pushRealtimeNotification]);

  useEffect(() => {
    initAlwaysOnNotificationPermission();

    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as {
        type?: string;
        payload?: {
          title?: string;
          body?: string;
          data?: {
            kind?: string;
            versionKey?: string;
          };
        };
        data?: {
          kind?: string;
          targetTab?: 'home' | 'numbers' | 'profile';
          orderId?: number;
          versionKey?: string;
        };
      } | null;
      if (!msg) return;

      if (msg.type === 'VERIBOX_PUSH_RECEIVED') {
        const pushKind = msg.payload?.data?.kind;
        if (pushKind === 'update') {
          void checkServerAppVersion();
        }
        return;
      }

      if (msg.type !== 'VERIBOX_NOTIFICATION_CLICK') return;
      const d = msg.data || {};
      if (d.kind === 'update') {
        void applyAppUpgradeReload(d.versionKey);
        return;
      }
      if (d.targetTab === 'numbers') {
        if (d.orderId) setSelectedOrderId(d.orderId);
        setNumbersViewMode('receiver');
        setActiveTab('numbers');
      } else if (d.targetTab === 'home') {
        setActiveTab('home');
      } else if (d.targetTab === 'profile') {
        setActiveTab('profile');
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      void navigator.serviceWorker.getRegistration().then((reg) => {
        if (!reg) return;
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              const swKey = `sw:${Date.now().toString(36)}`;
              if (notifiedVersionKeysRef.current.has('sw-waiting')) return;
              notifiedVersionKeysRef.current.add('sw-waiting');
              pushRealtimeNotification({
                id: 'upgrade-sw-waiting',
                kind: 'update',
                title: 'New VeriBox Upgrade Ready',
                body: 'A new version of VeriBox was just deployed. Tap to enter the upgraded app.',
                actionLabel: 'Enter Updated App',
                versionKey: swKey,
                sticky: true,
                swTag: 'veribox-upgrade-sw',
                swUrl: '/',
              });
            }
          });
        });
      });
    }

    if (!isOnline) {
      return () => {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.removeEventListener('message', handleSwMessage);
        }
      };
    }

    void checkServerAppVersion();
    const versionTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || isDeviceOffline()) return;
      void checkServerAppVersion();
    }, 30000);

    const handleResumeCheck = () => {
      if (document.visibilityState === 'hidden' || isDeviceOffline()) return;
      void checkServerAppVersion();
    };
    window.addEventListener('focus', handleResumeCheck);
    document.addEventListener('visibilitychange', handleResumeCheck);

    return () => {
      window.clearInterval(versionTimer);
      window.removeEventListener('focus', handleResumeCheck);
      document.removeEventListener('visibilitychange', handleResumeCheck);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [isOnline, applyAppUpgradeReload, checkServerAppVersion, pushRealtimeNotification]);



  const openAuthModal = useCallback((reason?: string, pendingAction?: () => void) => {
    pendingAuthActionRef.current = pendingAction || null;
    setAuthActionReason(reason || null);
    setAuthModalOpen(true);
  }, []);

  const requireAuth = useCallback(
    (reason: string, action: () => void) => {
      if (authUser) {
        action();
        return;
      }
      openAuthModal(reason, action);
    },
    [authUser, openAuthModal]
  );

  const getAuthAccessToken = useCallback(async (): Promise<string | null> => {
    const client = getActiveSupabaseClient() || (await ensureSupabaseClient());
    if (!client) return null;
    try {
      const { data } = await client.auth.getSession();
      const session = data.session;
      const nowSec = Math.floor(Date.now() / 1000);
      const expiresSoon =
        typeof session?.expires_at === 'number' && session.expires_at - nowSec <= 45;
      if (!session?.access_token || expiresSoon) {
        const refreshed = await client.auth.refreshSession().catch(() => null);
        if (refreshed?.data?.session?.access_token) {
          return refreshed.data.session.access_token;
        }
      }
      return session?.access_token || null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!isOnline) return;
    const syncPush = async () => {
      if (isDeviceOffline() || getNotificationPermission() !== 'granted') return;
      const accessToken = await getAuthAccessToken().catch(() => null);
      await ensurePushSubscription({
        userId: walletUserId,
        email: authUser?.email || activeEmail?.address || null,
        accessToken,
      });
    };
    void syncPush();
    const onFocus = () => {
      void syncPush();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [isOnline, walletUserId, authUser?.id, authUser?.email, activeEmail?.address, getAuthAccessToken]);

  const handleModerationHttpFailure = useCallback(
    (
      status: number,
      data: {
        code?: string;
        error?: string;
        moderation?: UserModerationLockoutState;
      }
    ): boolean => {
      if (status === 403 && data?.code === 'ACCOUNT_MODERATED') {
        const nextLockout: UserModerationLockoutState = data.moderation || {
          blocked: true,
          status: 'banned',
          reason: data.error || 'Access blocked by administrator.',
          strict: true,
        };
        if (nextLockout.email) {
          writeLastAuthEmail(nextLockout.email);
        }
        setModerationLockout(nextLockout);
        writeCachedModerationLockout(nextLockout);
        return true;
      }
      return false;
    },
    []
  );

  const checkModerationStatus = useCallback(
    async (explicitEmailOverride?: string) => {
      if (isOwnerAdmin) {
        moderationCheckSeqRef.current += 1;
        setModerationLockout(null);
        writeCachedModerationLockout(null);
        setIsAccountVerified(true);
        setAccountBadgeColor((prev) =>
          badgeState?.paidActive && badgeState.badgeColor ? badgeState.badgeColor : prev || 'gold'
        );
        return;
      }
      if (isDeviceOffline()) return;
      const seq = ++moderationCheckSeqRef.current;
      try {
        const token = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const knownEmail = (
          explicitEmailOverride ||
          authUser?.email ||
          moderationLockout?.email ||
          moderationLockout?.appeal?.submittedEmail ||
          readLastAuthEmail() ||
          ''
        )
          .trim()
          .toLowerCase();
        if (authUser?.email) {
          writeLastAuthEmail(authUser.email);
        }

        const params = new URLSearchParams();
        if (walletUserId) params.set('userId', walletUserId);
        if (knownEmail) params.set('email', knownEmail);

        const res = await fetch(`/api/auth/moderation-status?${params.toString()}`, {
          cache: 'no-store',
          headers,
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok || seq !== moderationCheckSeqRef.current) return;
        const data = await parseJsonResponse<UserModerationLockoutState>(res);
        if (seq !== moderationCheckSeqRef.current) return;

        const nextVerified = Boolean(
          data.isVerified || data.status === 'verified' || data.badgeColor
        );
        setIsAccountVerified(nextVerified);
        setAccountBadgeColor(
          data.badgeColor || (nextVerified ? 'blue' : null)
        );
        try {
          const map = readStorage<Record<string, boolean>>(STORAGE_KEYS.verifiedBadgeCache, {});
          map[walletUserId] = nextVerified;
          localStorage.setItem(STORAGE_KEYS.verifiedBadgeCache, JSON.stringify(map));
        } catch {
          // non-blocking
        }

        if (data.blocked) {
          const merged: UserModerationLockoutState = {
            ...data,
            email: data.email || knownEmail || undefined,
          };
          if (merged.email) {
            writeLastAuthEmail(merged.email);
          }
          setModerationLockout(merged);
          writeCachedModerationLockout(merged);
        } else {
          setModerationLockout(null);
          writeCachedModerationLockout(null);
        }
      } catch {
        // Keep current cached state cleanly without flickering on transient network blips
      }
    },
    [
      isOwnerAdmin,
      badgeState?.paidActive,
      badgeState?.badgeColor,
      getAuthAccessToken,
      walletUserId,
      authUser?.email,
      moderationLockout?.email,
      moderationLockout?.appeal?.submittedEmail,
    ]
  );

  const fetchAdminDiagnostics = useCallback(
    async (silent = false) => {
      if (!isOwnerAdmin || adminDiagnosticsInFlightRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      adminDiagnosticsInFlightRef.current = true;
      if (!silent) {
        setAdminLoading(true);
        setAdminError(null);
      }
      try {
        const token = await getAuthAccessToken();
        if (!token) {
          if (!silent) {
            setAdminError(
              'Active owner session expired or unavailable. Sign out and sign back in to restore Admin access.'
            );
          }
          return;
        }
        const res = await fetch(silent ? '/api/admin/diagnostics' : '/api/admin/diagnostics?force=1', {
          cache: 'no-store',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(14000),
        });
        const data = await parseJsonResponse<AdminDiagnosticsResponse & { error?: string }>(res);
        if (!res.ok) {
          throw new Error(
            `HTTP ${res.status}: ${data.error || res.statusText || 'Failed to load diagnostics'}`
          );
        }
        setAdminDiagnostics(data);
        setAdminError(null);
      } catch (err) {
        // Keep background polling and offline mode silent with zero intrusive error alerts
        if (!silent && !isOfflineNetworkError(err)) {
          const message =
            err instanceof Error
              ? err.name === 'TimeoutError' || err.name === 'AbortError'
                ? 'Diagnostics check took longer than expected. Tap Check to retry.'
                : err.message
              : 'Failed to load admin diagnostics';
          setAdminError(message);
        }
      } finally {
        adminDiagnosticsInFlightRef.current = false;
        if (!silent) {
          setAdminLoading(false);
        }
      }
    },
    [isOwnerAdmin, getAuthAccessToken]
  );

  const handleTestInboundPipeline = useCallback(
    async (targetAddress: string) => {
      if (!isOwnerAdmin) return;
      if (isDeviceOffline()) return;
      setTestingInbound(true);
      setAdminTestError(null);
      try {
        const token = await getAuthAccessToken();
        if (!token) {
          throw new Error('HTTP 401: Missing active Supabase session token.');
        }
        const res = await fetch('/api/admin/test-inbound', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            recipientAddress: targetAddress,
            targetAddress,
          }),
          signal: AbortSignal.timeout(12000),
        });
        const data = await parseJsonResponse<AdminInboundTestResult & { error?: string }>(res);
        if (!res.ok && typeof data.httpStatus !== 'number') {
          throw new Error(
            `HTTP ${res.status}: ${data.error || res.statusText || 'Inbound test request failed'}`
          );
        }
        setAdminTestResult(data);
        adminDiagnosticsInFlightRef.current = false;
        await fetchAdminDiagnostics(true);
      } catch (err) {
        if (!isOfflineNetworkError(err)) {
          const message =
            err instanceof Error
              ? err.name === 'TimeoutError' || err.name === 'AbortError'
                ? 'Request timed out while checking system readiness'
                : err.message
              : 'System readiness check failed';
          setAdminTestError(message);
        }
      } finally {
        setTestingInbound(false);
      }
    },
    [isOwnerAdmin, getAuthAccessToken, fetchAdminDiagnostics]
  );

  const fetchAdminUsers = useCallback(async () => {
    if (!isOwnerAdmin) return;
    if (isDeviceOffline()) return;
    setAdminUsersLoading(true);
    setAdminUsersError(null);
    try {
      const token = await getAuthAccessToken();
      if (!token) {
        setAdminUsersError(
          'Active owner session expired or unavailable. Sign out and sign back in to load registered users.'
        );
        return;
      }
      const res = await fetch('/api/admin/users', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(12000),
      });
      const data = await parseJsonResponse<{
        users?: AdminManagedUser[];
        strictBans?: StrictBanEntry[];
        reviewWaitHours?: number;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${data.error || res.statusText || 'Failed to load users'}`);
      }
      setAdminUsers(Array.isArray(data.users) ? data.users : []);
      setStrictBans(Array.isArray(data.strictBans) ? data.strictBans : []);
      if (typeof data.reviewWaitHours === 'number') {
        setAiReviewWaitHours(data.reviewWaitHours);
      }
    } catch (err) {
      if (!isOfflineNetworkError(err)) {
        setAdminUsersError(
          err instanceof Error ? err.message : 'Failed to load registered users'
        );
      }
    } finally {
      setAdminUsersLoading(false);
    }
  }, [isOwnerAdmin, getAuthAccessToken]);

  const handleModerateUser = useCallback(
    async (
      userId: string,
      action: UserModerationAction,
      options?: { reason?: string; strict?: boolean }
    ) => {
      if (!isOwnerAdmin) return;
      setModeratingUserId(userId);
      setAdminUsersError(null);
      try {
        const token = await getAuthAccessToken();
        if (!token) {
          throw new Error('HTTP 401: Missing active Supabase session token.');
        }
        const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action,
            reason: options?.reason?.trim() || undefined,
            strict: options?.strict ?? action === 'ban',
          }),
          signal: AbortSignal.timeout(9000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          status?: AdminManagedUser['status'];
          emailConfirmed?: boolean;
          reason?: string | null;
          strictBanned?: boolean;
          error?: string;
        }>(res);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}: ${data.error || 'User action failed'}`);
        }
        setAdminUsers((prev) =>
          prev.map((u) =>
            u.id === userId
              ? {
                  ...u,
                  status: data.status || u.status,
                  emailConfirmed:
                    typeof data.emailConfirmed === 'boolean'
                      ? data.emailConfirmed
                      : u.emailConfirmed,
                  moderationReason:
                    typeof data.reason !== 'undefined' ? data.reason : u.moderationReason,
                  strictBanned:
                    typeof data.strictBanned === 'boolean'
                      ? data.strictBanned
                      : u.strictBanned,
                }
              : u
          )
        );
        showToast(
          action === 'ban'
            ? 'User strictly banned & signed out everywhere'
            : `User updated: ${data.status || action}`
        );
        void fetchAdminUsers();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update user';
        setAdminUsersError(msg);
        showToast(msg);
      } finally {
        setModeratingUserId(null);
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast, fetchAdminUsers]
  );

  const handleBanVisitor = useCallback(
    async (payload: { targetType: 'email' | 'ip'; targetValue: string; reason?: string }) => {
      if (!isOwnerAdmin) return { ok: false, error: 'Owner access required' };
      setBanningVisitor(true);
      setAdminUsersError(null);
      try {
        const token = await getAuthAccessToken();
        if (!token) {
          throw new Error('HTTP 401: Missing active Supabase session token.');
        }
        const res = await fetch('/api/admin/bans', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(9000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          strictBans?: StrictBanEntry[];
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}: Failed to apply strict ban`);
        }
        if (Array.isArray(data.strictBans)) {
          setStrictBans(data.strictBans);
        }
        showToast(`Strict ${payload.targetType.toUpperCase()} ban applied: ${payload.targetValue}`);
        void fetchAdminUsers();
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to ban visitor';
        setAdminUsersError(msg);
        showToast(msg);
        return { ok: false, error: msg };
      } finally {
        setBanningVisitor(false);
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast, fetchAdminUsers]
  );

  const handleRemoveStrictBan = useCallback(
    async (banId: string) => {
      if (!isOwnerAdmin) return;
      try {
        const token = await getAuthAccessToken();
        if (!token) return;
        const res = await fetch('/api/admin/bans/remove', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ id: banId }),
          signal: AbortSignal.timeout(9000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          strictBans?: StrictBanEntry[];
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not remove ban');
        }
        if (Array.isArray(data.strictBans)) {
          setStrictBans(data.strictBans);
        }
        showToast('Strict ban removed');
        void fetchAdminUsers();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not remove ban');
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast, fetchAdminUsers]
  );

  const handleConfirmAppealLink = useCallback(async () => {
    if (!pendingAppealVerifyToken) return;
    setAppealVerifyBusy(true);
    setAppealVerifyError(null);
    try {
      const res = await fetch('/api/auth/ban-appeal/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: pendingAppealVerifyToken }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        appeal?: BanAppealRecord;
        unlocked?: boolean;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok || !data.appeal) {
        throw new Error(data.error || 'Could not confirm this email appeal link.');
      }
      setAppealVerifyResult({
        appeal: data.appeal,
        unlocked: Boolean(data.unlocked),
        message:
          data.message ||
          'Email confirmed in your browser. Return to VeriBox to track your live verification timer.',
      });
      void checkModerationStatus();
    } catch (err) {
      setAppealVerifyError(
        err instanceof Error ? err.message : 'Could not verify appeal confirmation link.'
      );
    } finally {
      setAppealVerifyBusy(false);
    }
  }, [pendingAppealVerifyToken, checkModerationStatus]);

  const handleDismissAppealVerifyScreen = useCallback(() => {
    setPendingAppealVerifyToken(null);
    setAppealVerifyResult(null);
    setAppealVerifyError(null);
    try {
      const clean = new URL(window.location.href);
      clean.searchParams.delete('appeal_verify');
      window.history.replaceState({}, document.title, `${clean.pathname}${clean.search}`);
    } catch {
      // non-blocking
    }
    void checkModerationStatus();
  }, [checkModerationStatus]);

  const handleRunAiBrainScan = useCallback(async () => {
    if (!isOwnerAdmin) return;
    setAiBrainLoading(true);
    setAdminUsersError(null);
    try {
      const token = await getAuthAccessToken();
      if (!token) throw new Error('HTTP 401: Missing active Supabase session token.');
      const res = await fetch('/api/admin/ai-brain/scan', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(25000),
      });
      const data = await parseJsonResponse<AdminAiBrainReport & { error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}: AI Brain scan failed`);
      }
      setAiBrainReport(data);
      if (typeof data.reviewWaitHours === 'number') {
        setAiReviewWaitHours(data.reviewWaitHours);
      }
      showToast(`AI Brain scanned accounts (${data.flaggedUsers?.length || 0} flagged)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Security Brain scan failed';
      setAdminUsersError(msg);
      showToast(msg);
    } finally {
      setAiBrainLoading(false);
    }
  }, [isOwnerAdmin, getAuthAccessToken, showToast]);

  const handleRegenerateUserBanScript = useCallback(
    async (userId: string) => {
      if (!isOwnerAdmin) return;
      try {
        const token = await getAuthAccessToken();
        if (!token) throw new Error('HTTP 401: Missing active Supabase session token.');
        const res = await fetch('/api/admin/ai-brain/ban-script', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ userId }),
          signal: AbortSignal.timeout(20000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          banScript?: AdminManagedUser['banScript'];
          error?: string;
        }>(res);
        if (!res.ok || !data.ok || !data.banScript) {
          throw new Error(data.error || 'Could not regenerate unique AI ban script');
        }
        setAdminUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, banScript: data.banScript } : u))
        );
        showToast(`Generated fresh AI ban script (${data.banScript.caseId})`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to generate AI ban script');
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast]
  );

  const handleSaveAiWaitHours = useCallback(
    async (hours: number) => {
      if (!isOwnerAdmin) return;
      try {
        const token = await getAuthAccessToken();
        if (!token) throw new Error('HTTP 401: Missing active Supabase session token.');
        const res = await fetch('/api/admin/ai-brain/settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ reviewWaitHours: hours }),
          signal: AbortSignal.timeout(10000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          reviewWaitHours?: number;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not save wait hours');
        }
        setAiReviewWaitHours(data.reviewWaitHours || hours);
        showToast(`Appeal wait timer set to ${data.reviewWaitHours || hours} hours`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update wait duration');
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast]
  );

  const handleDecideAppeal = useCallback(
    async (appealId: string, decision: 'approve' | 'reject', note?: string) => {
      if (!isOwnerAdmin) return;
      try {
        const token = await getAuthAccessToken();
        if (!token) throw new Error('HTTP 401: Missing active Supabase session token.');
        const res = await fetch(`/api/admin/appeals/${encodeURIComponent(appealId)}/decide`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ decision, note }),
          signal: AbortSignal.timeout(12000),
        });
        const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not update appeal');
        }
        showToast(
          decision === 'approve'
            ? 'Appeal approved & account verified in Supabase'
            : 'Appeal declined'
        );
        void fetchAdminUsers();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to decide appeal');
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast, fetchAdminUsers]
  );

  const fetchAdminTransfers = useCallback(async () => {
    if (!isOwnerAdmin) return;
    if (isDeviceOffline()) return;
    setAdminTransfersLoading(true);
    setAdminTransfersError(null);
    try {
      const token = await getAuthAccessToken();
      if (!token) {
        setAdminTransfersError(
          'Active owner session expired or unavailable. Sign out and sign back in to load transfers.'
        );
        return;
      }
      const res = await fetch('/api/admin/transfers', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(12000),
      });
      const data = await parseJsonResponse<{
        transfers?: AdminTransferRecord[];
        error?: string;
        probeError?: string | null;
      }>(res);
      if (!res.ok) {
        throw new Error(
          `HTTP ${res.status}: ${data.error || res.statusText || 'Failed to load transfer history'}`
        );
      }
      setAdminTransfers(Array.isArray(data.transfers) ? data.transfers : []);
      if (data.probeError) {
        setAdminTransfersError(data.probeError);
      }
    } catch (err) {
      if (!isOfflineNetworkError(err)) {
        setAdminTransfersError(
          err instanceof Error ? err.message : 'Failed to load transfer history'
        );
      }
    } finally {
      setAdminTransfersLoading(false);
    }
  }, [isOwnerAdmin, getAuthAccessToken]);

  const clearAdminAlerts = useCallback(async () => {
    if (!isOwnerAdmin) return;
    try {
      const token = await getAuthAccessToken();
      if (!token) {
        setAdminError(
          'Active owner session expired or unavailable. Sign out and sign back in to clear alerts.'
        );
        return;
      }
      const res = await fetch('/api/admin/diagnostics/clear-alerts', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: Could not clear error log`);
      }
      adminDiagnosticsInFlightRef.current = false;
      await fetchAdminDiagnostics(true);
      showToast('Error log cleared');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear error log');
    }
  }, [isOwnerAdmin, getAuthAccessToken, fetchAdminDiagnostics, showToast]);

  const fetchUserTransfers = useCallback(async () => {
    if (!authUser?.id) {
      setUserTransfers([]);
      setUserTransfersError(null);
      return;
    }
    if (isDeviceOffline()) return;
    setUserTransfersLoading(true);
    setUserTransfersError(null);
    try {
      const token = await getAuthAccessToken();
      if (!token) {
        return;
      }
      const res = await fetch('/api/wallet/transfers', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(12000),
      });
      const data = await parseJsonResponse<{
        transfers?: WalletTransferRecord[];
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}: Could not load transfers`);
      }
      setUserTransfers(Array.isArray(data.transfers) ? data.transfers : []);
    } catch (err) {
      if (!isOfflineNetworkError(err)) {
        setUserTransfersError(
          err instanceof Error ? err.message : 'Failed to load your transfer history'
        );
      }
    } finally {
      setUserTransfersLoading(false);
    }
  }, [authUser?.id, getAuthAccessToken]);

  const handleSendP2pTransfer = useCallback(
    async (payload: {
      recipientEmail: string;
      amount: number;
      note?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      try {
        const token = await getAuthAccessToken();
        if (!token) {
          return { ok: false, error: 'Please sign in to send a Naira transfer.' };
        }
        const res = await fetch('/api/wallet/transfer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(12000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          balance?: number;
          transfer?: WalletTransferRecord;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || `Transfer failed (HTTP ${res.status})` };
        }
        if (typeof data.balance === 'number') {
          setWalletBalance(data.balance);
        }
        if (data.transfer) {
          setUserTransfers((prev) => [data.transfer!, ...prev]);
        }
        showToast(`Sent ₦${payload.amount.toLocaleString()} to ${payload.recipientEmail}`);
        void fetchUserTransfers();
        if (isOwnerAdmin) {
          void fetchAdminTransfers();
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Transfer failed',
        };
      }
    },
    [getAuthAccessToken, showToast, fetchUserTransfers, isOwnerAdmin, fetchAdminTransfers]
  );

  const handleOwnerGrantCoins = useCallback(
    async (payload: {
      email: string;
      amount: number;
      mode: 'add' | 'deduct' | 'set';
      note?: string;
    }): Promise<{
      ok: boolean;
      email?: string;
      previousBalance?: number;
      balance?: number;
      error?: string;
    }> => {
      if (!isOwnerAdmin) {
        return { ok: false, error: 'Owner access required' };
      }
      try {
        const token = await getAuthAccessToken();
        if (!token) {
          return { ok: false, error: 'Missing active Supabase session token.' };
        }
        const res = await fetch('/api/admin/wallet/grant', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(12000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          userId?: string;
          email?: string;
          previousBalance?: number;
          balance?: number;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || `Failed (HTTP ${res.status})` };
        }
        if (typeof data.balance === 'number') {
          if (data.userId && data.userId === authUser?.id) {
            setWalletBalance(data.balance);
          }
          setAdminUsers((prev) =>
            prev.map((u) =>
              (data.userId && u.id === data.userId) ||
              u.email.trim().toLowerCase() === (data.email || payload.email).trim().toLowerCase()
                ? { ...u, walletBalance: data.balance! }
                : u
            )
          );
        }
        const targetLabel = data.email || payload.email;
        const deductedAmt = Math.max(
          0,
          (data.previousBalance ?? payload.amount) - (data.balance ?? 0)
        );
        showToast(
          payload.mode === 'set'
            ? `Updated ${targetLabel} wallet to ₦${(data.balance ?? payload.amount).toLocaleString()}`
            : payload.mode === 'deduct'
              ? `Minused ₦${(deductedAmt || payload.amount).toLocaleString()} from ${targetLabel} (Balance: ₦${(data.balance ?? 0).toLocaleString()})`
              : `Dashed ₦${payload.amount.toLocaleString()} coins to ${targetLabel}`
        );
        void fetchAdminUsers();
        void fetchAdminTransfers();
        void fetchUserTransfers();
        return {
          ok: true,
          email: data.email || payload.email,
          previousBalance: data.previousBalance,
          balance: data.balance,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to send coins',
        };
      }
    },
    [
      isOwnerAdmin,
      getAuthAccessToken,
      authUser?.id,
      showToast,
      fetchAdminUsers,
      fetchAdminTransfers,
      fetchUserTransfers,
    ]
  );

  const fetchAndroidApkConfig = useCallback(async () => {
    if (!isOwnerAdmin) return;
    try {
      const token = await getAuthAccessToken();
      if (!token) return;
      const res = await fetch('/api/admin/android-apk-config', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await parseJsonResponse<{
        packageName?: string;
        sha256Fingerprints?: string[];
        configured?: boolean;
      }>(res);
      setAndroidApkConfig({
        packageName: data.packageName || '',
        sha256Fingerprints: Array.isArray(data.sha256Fingerprints) ? data.sha256Fingerprints : [],
        configured: Boolean(data.configured),
      });
    } catch {
      // ignore
    }
  }, [isOwnerAdmin, getAuthAccessToken]);

  const handleSaveAndroidApkConfig = useCallback(
    async (payload: {
      packageName: string;
      sha256Fingerprint: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!isOwnerAdmin) return { ok: false, error: 'Owner access required' };
      try {
        const token = await getAuthAccessToken();
        if (!token) return { ok: false, error: 'Missing active Supabase session token.' };
        const res = await fetch('/api/admin/android-apk-config', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          packageName?: string;
          sha256Fingerprints?: string[];
          configured?: boolean;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || `Save failed (HTTP ${res.status})` };
        }
        setAndroidApkConfig({
          packageName: data.packageName || payload.packageName,
          sha256Fingerprints: Array.isArray(data.sha256Fingerprints) ? data.sha256Fingerprints : [],
          configured: Boolean(data.configured),
        });
        showToast('Android APK Digital Asset Links saved');
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error saving APK config',
        };
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast]
  );

  const handlePublishAppRelease = useCallback(
    async (payload: {
      title: string;
      notes: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!isOwnerAdmin) return { ok: false, error: 'Owner access required' };
      try {
        const token = await getAuthAccessToken();
        if (!token) return { ok: false, error: 'Missing active Supabase session token.' };
        const res = await fetch('/api/admin/app-release', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });
        const data = await parseJsonResponse<{ ok?: boolean; releaseId?: string; error?: string }>(res);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || `Failed (HTTP ${res.status})` };
        }
        if (data.releaseId) {
          markUpdateVersionKeySeen(`rel:${data.releaseId}`);
        }
        showToast('App upgrade notification broadcast to users!');
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to publish upgrade notice',
        };
      }
    },
    [isOwnerAdmin, getAuthAccessToken, showToast]
  );

  const handleUploadGlobalBgSlot = useCallback(
    async (
      slot: 0 | 1 | 2,
      file: File,
      onProgress?: (percent: number) => void
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!isOwnerAdmin) return { ok: false, error: 'Owner access required' };
      try {
        const token = await getAuthAccessToken();
        if (!token) {
          return {
            ok: false,
            error: 'Active owner session expired or unavailable. Sign out and sign back in.',
          };
        }
        const lowerName = (file.name || '').toLowerCase();
        const inferredImage =
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif|bmp|heic|heif|avif|svg)$/i.test(lowerName);
        const inferredMime =
          file.type || (inferredImage ? 'image/jpeg' : 'video/mp4');
        const mediaType = inferredImage ? 'image' : 'video';
        const safeName = file.name || `slot-${slot + 1}`;
        const DIRECT_LIMIT_BYTES = 3 * 1024 * 1024;
        const CHUNK_SIZE_BYTES = 2 * 1024 * 1024;

        const uploadViaChunks = async (): Promise<{
          ok?: boolean;
          config?: GlobalBackgroundConfig;
          error?: string;
        }> => {
          const uploadId = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
          const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
          onProgress?.(5);
          for (let idx = 0; idx < totalChunks; idx += 1) {
            const start = idx * CHUNK_SIZE_BYTES;
            const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
            const slice = file.slice(start, end);
            const chunkRes = await fetch('/api/admin/global-background/upload-chunk', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'x-upload-id': uploadId,
                'x-chunk-index': String(idx),
                'Content-Type': 'application/octet-stream',
              },
              body: slice,
              signal: AbortSignal.timeout(45000),
            });
            const chunkJson = await parseJsonResponse<{ ok?: boolean; error?: string }>(chunkRes);
            if (!chunkRes.ok || !chunkJson.ok) {
              throw new Error(
                chunkJson.error || `Chunk ${idx + 1}/${totalChunks} failed (HTTP ${chunkRes.status})`
              );
            }
            const pct = Math.min(90, Math.round(((idx + 1) / totalChunks) * 85) + 5);
            onProgress?.(pct);
          }
          onProgress?.(94);
          const completeRes = await fetch('/api/admin/global-background/upload-complete', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              slot,
              uploadId,
              totalChunks,
              fileName: safeName,
              mimeType: inferredMime,
              mediaType,
              autoEnable: true,
            }),
            signal: AbortSignal.timeout(60000),
          });
          const completeData = await parseJsonResponse<{
            ok?: boolean;
            config?: GlobalBackgroundConfig;
            error?: string;
          }>(completeRes);
          if (!completeRes.ok || !completeData.ok) {
            throw new Error(
              completeData.error || `Upload finalize failed (HTTP ${completeRes.status})`
            );
          }
          onProgress?.(100);
          return completeData;
        };

        let data: {
          ok?: boolean;
          config?: GlobalBackgroundConfig;
          error?: string;
        };

        if (file.size <= DIRECT_LIMIT_BYTES) {
          onProgress?.(15);
          try {
            const res = await fetch('/api/admin/global-background/upload', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'x-slot-index': String(slot),
                'x-file-name': encodeURIComponent(safeName),
                'x-media-type': mediaType,
                'Content-Type': inferredMime,
              },
              body: file,
              signal: AbortSignal.timeout(45000),
            });
            if (res.status === 413 || res.status === 502 || res.status === 504) {
              data = await uploadViaChunks();
            } else {
              const directData = await parseJsonResponse<{
                ok?: boolean;
                config?: GlobalBackgroundConfig;
                error?: string;
              }>(res);
              if (!res.ok || !directData.ok) {
                return {
                  ok: false,
                  error: directData.error || `Upload failed (HTTP ${res.status})`,
                };
              }
              onProgress?.(100);
              data = directData;
            }
          } catch {
            data = await uploadViaChunks();
          }
        } else {
          data = await uploadViaChunks();
        }

        if (data.config) {
          applyGlobalBgPayload(data.config);
          if (data.config.enabled) {
            handleChangeBgSourcePreference('owner');
          }
        }
        showToast(
          data.config?.enabled
            ? `Saved Global Slot ${slot + 1} — showing live to all users!`
            : `Saved Global Slot ${slot + 1}! Turn Broadcast ON to show live.`
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to upload global background file',
        };
      }
    },
    [
      isOwnerAdmin,
      getAuthAccessToken,
      applyGlobalBgPayload,
      handleChangeBgSourcePreference,
      showToast,
    ]
  );

  const handleSaveGlobalBgConfig = useCallback(
    async (payload: {
      enabled?: boolean;
      intervalMinutes?: number;
      resetRelay?: boolean;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!isOwnerAdmin) return { ok: false, error: 'Owner access required' };
      try {
        const token = await getAuthAccessToken();
        if (!token) return { ok: false, error: 'Missing active Supabase session token.' };
        const res = await fetch('/api/admin/global-background/config', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          config?: GlobalBackgroundConfig;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || `Save failed (HTTP ${res.status})` };
        }
        if (data.config) {
          applyGlobalBgPayload(data.config);
          if (data.config.enabled) {
            handleChangeBgSourcePreference('owner');
          }
        }
        if (typeof payload.enabled === 'boolean') {
          showToast(
            payload.enabled
              ? 'Global 3-video broadcast turned ON for everyone!'
              : 'Global broadcast turned OFF — personal backgrounds restored'
          );
        } else {
          showToast('Global background relay synced live!');
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to update broadcast settings',
        };
      }
    },
    [
      isOwnerAdmin,
      getAuthAccessToken,
      applyGlobalBgPayload,
      handleChangeBgSourcePreference,
      showToast,
    ]
  );

  const handleDeleteGlobalBgSlot = useCallback(
    async (slot: 0 | 1 | 2): Promise<{ ok: boolean; error?: string }> => {
      if (!isOwnerAdmin) return { ok: false, error: 'Owner access required' };
      try {
        const token = await getAuthAccessToken();
        if (!token) return { ok: false, error: 'Missing active Supabase session token.' };
        const res = await fetch(`/api/admin/global-background/slot/${slot}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          config?: GlobalBackgroundConfig;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || `Delete failed (HTTP ${res.status})` };
        }
        if (data.config) {
          applyGlobalBgPayload(data.config);
        }
        showToast(`Cleared Global Slot ${slot + 1}`);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to clear slot',
        };
      }
    },
    [isOwnerAdmin, getAuthAccessToken, applyGlobalBgPayload, showToast]
  );

  const handleSaveNumbersLock = useCallback(
    async (payload: {
      locked: boolean;
      message?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!isOwnerAdmin) return { ok: false, error: 'Owner access required' };
      try {
        const token = await getAuthAccessToken();
        if (!token) return { ok: false, error: 'Missing active Supabase session token.' };
        const res = await fetch('/api/admin/numbers/lock', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          numbersLock?: NumbersLockConfig;
          config?: GlobalBackgroundConfig;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || `Update failed (HTTP ${res.status})` };
        }
        if (data.config) {
          applyGlobalBgPayload(data.config);
        }
        if (data.numbersLock) {
          applyNumbersLockPayload(data.numbersLock);
        }
        const effectiveLocked = data.numbersLock?.locked ?? payload.locked;
        showToast(
          effectiveLocked
            ? 'Phone Numbers locked for everyone'
            : 'Phone Numbers unlocked for buying'
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to update Phone Number Key Lock',
        };
      }
    },
    [isOwnerAdmin, getAuthAccessToken, applyGlobalBgPayload, applyNumbersLockPayload, showToast]
  );

  // Preload owner admin data quietly on sign-in (without leaving Home), and clear/lock on non-owner
  useEffect(() => {
    if (isOwnerAdmin && authUser?.id) {
      if (autoSwitchedAdminUserIdRef.current !== authUser.id) {
        autoSwitchedAdminUserIdRef.current = authUser.id;
        void fetchAdminDiagnostics(true);
        void fetchAdminUsers();
        void fetchAdminTransfers();
      }
    } else {
      autoSwitchedAdminUserIdRef.current = null;
      setAdminDiagnostics(null);
      setAdminError(null);
      setAdminTestResult(null);
      setAdminTestError(null);
      setAdminUsers([]);
      setStrictBans([]);
      setAdminUsersError(null);
      setAdminTransfers([]);
      setAdminTransfersError(null);
      setAiBrainReport(null);
      setProfileInitialSubTab((prev) => (prev === 'admin' ? 'account' : prev));
      setActiveTab((prev) => (prev === 'admin' ? 'home' : prev));
    }
  }, [isOwnerAdmin, authUser?.id, fetchAdminDiagnostics, fetchAdminUsers, fetchAdminTransfers]);

  // Real-time moderation & appeal status polling + window focus check
  const activeAppealStatus = moderationLockout?.appeal?.status;
  useEffect(() => {
    if (!isOnline) return;
    void checkModerationStatus();
    const handleFocus = () => {
      if (document.visibilityState !== 'hidden' && !isDeviceOffline()) {
        void checkModerationStatus();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    const pollMs =
      activeAppealStatus === 'pending_email_link' ||
      activeAppealStatus === 'email_confirmed_waiting'
        ? 5000
        : 25000;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && !isDeviceOffline()) {
        void checkModerationStatus();
      }
    }, pollMs);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [isOnline, checkModerationStatus, activeAppealStatus]);

  // Real-time Supabase Postgres subscription for user_moderation (unlocks/appeal updates instantly)
  useEffect(() => {
    if (!isOnline || !authUser?.id || isOwnerAdmin) return;
    let active = true;
    let cleanupChannel: (() => void) | null = null;

    void ensureSupabaseClient().then(async (sb) => {
      if (!active || !sb) return;
      const token = await syncSupabaseRealtimeAuth(sb);
      if (!active || !token) return;
      const channel = sb
        .channel(`user-moderation-realtime-${authUser.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'user_moderation' },
          (payload) => {
            const row = (payload.new || payload.old) as { user_id?: string } | undefined;
            if (row?.user_id === 'app_release:latest') {
              void checkServerAppVersion();
              return;
            }
            void checkModerationStatus();
          }
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            void sb.removeChannel(channel);
          }
        });
      cleanupChannel = () => {
        void sb.removeChannel(channel);
      };
    });

    return () => {
      active = false;
      cleanupChannel?.();
    };
  }, [isOnline, authUser?.id, isOwnerAdmin, checkModerationStatus, checkServerAppVersion]);

  // Real-time Supabase Postgres subscription for owner admin
  useEffect(() => {
    if (!isOnline || !isOwnerAdmin || !authUser?.id) {
      return;
    }

    let active = true;
    let cleanupChannel: (() => void) | null = null;

    void ensureSupabaseClient().then(async (sb) => {
      if (!active || !sb) return;
      const token = await syncSupabaseRealtimeAuth(sb);
      if (!active || !token) return;
      const channel = sb
        .channel(`owner-admin-realtime-${authUser.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'inbound_webhook_logs' },
          () => {
            void fetchAdminDiagnostics(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'mailbox_messages' },
          () => {
            void fetchAdminDiagnostics(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'mailboxes' },
          () => {
            void fetchAdminDiagnostics(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'wallet_transactions' },
          () => {
            void fetchAdminTransfers();
            void fetchAdminDiagnostics(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'user_moderation' },
          () => {
            void fetchAdminUsers();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'app_error_logs' },
          () => {
            void fetchAdminDiagnostics(true);
          }
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            void sb.removeChannel(channel);
          }
        });

      cleanupChannel = () => {
        void sb.removeChannel(channel);
      };
    });

    return () => {
      active = false;
      cleanupChannel?.();
    };
  }, [isOnline, isOwnerAdmin, authUser?.id, fetchAdminDiagnostics, fetchAdminTransfers, fetchAdminUsers]);

  // Real-time silent polling while owner is viewing Profile/Admin
  useEffect(() => {
    if (!isOnline || !isOwnerAdmin) return;

    const handleResume = () => {
      if (document.visibilityState === 'hidden' || isDeviceOffline()) return;
      void fetchAdminDiagnostics(true);
    };

    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    const intervalMs = activeTab === 'profile' ? 6000 : 45000;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || isDeviceOffline()) return;
      void fetchAdminDiagnostics(true);
    }, intervalMs);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [isOnline, isOwnerAdmin, activeTab, fetchAdminDiagnostics]);

  const handleSignOut = useCallback(async () => {
    const wasStrictlyLocked = Boolean(
      moderationLockout?.blocked && moderationLockout.status !== 'restricted'
    );
    const lockedEmail = (
      moderationLockout?.email ||
      moderationLockout?.appeal?.submittedEmail ||
      authUser?.email ||
      readLastAuthEmail() ||
      ''
    )
      .trim()
      .toLowerCase();

    const client = getActiveSupabaseClient() || (await ensureSupabaseClient());
    if (client) {
      await client.auth.signOut().catch(() => undefined);
    }
    pendingAuthActionRef.current = null;
    autoSwitchedAdminUserIdRef.current = null;
    lastFetchedAddressRef.current = null;
    knownEmailMsgIdsRef.current = new Set();
    setEmailMessages([]);
    setSelectedEmailDetail(null);
    setEmailError(null);
    setAuthUser(null);
    writeCachedAuthUser(null);
    setWalletBalance(0);
    setReservedBalance(0);
    setIsAccountVerified(false);
    if (wasStrictlyLocked && lockedEmail) {
      writeLastAuthEmail(lockedEmail);
    } else {
      writeLastAuthEmail(null);
      setModerationLockout(null);
      writeCachedModerationLockout(null);
    }
    setUserTransfers([]);
    setUserTransfersError(null);
    setAdminDiagnostics(null);
    setAdminError(null);
    setAdminTestResult(null);
    setAdminTestError(null);
    setAdminUsers([]);
    setStrictBans([]);
    setAdminUsersError(null);
    setAdminTransfers([]);
    setAdminTransfersError(null);
    setProfileInitialSubTab('account');
    setActiveTab((prev) => (prev === 'admin' ? 'home' : prev));
    setAuthModalOpen(false);
    setAuthActionReason(null);
    setSecurityPasswordDismissedUid(null);
    setPasswordRecoveryMode(false);
    showToast('Signed out');
    void checkModerationStatus(wasStrictlyLocked ? lockedEmail : undefined);
  }, [showToast, checkModerationStatus, moderationLockout, authUser?.email]);

  // Hydrate Supabase Auth session and listen for Google OAuth / Email Sign-In events
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error_description') || params.get('error');
    if (oauthError) {
      showToast(oauthError);
      if (/ban|suspend|disable|restrict/i.test(oauthError)) {
        const remembered = readLastAuthEmail();
        void checkModerationStatus(remembered || undefined);
      }
      const clean = new URL(window.location.href);
      clean.searchParams.delete('error');
      clean.searchParams.delete('error_description');
      clean.searchParams.delete('error_code');
      window.history.replaceState({}, document.title, `${clean.pathname}${clean.search}`);
    }

    void ensureSupabaseClient().then(async (client) => {
      if (!active) return;
      if (!client) {
        setAuthHydrated(true);
        return;
      }

      try {
        const { data, error } = await client.auth.getSession();
        if (active && data.session?.access_token) {
          void client.realtime.setAuth(data.session.access_token);
        }
        if (active && data.session?.user) {
          setAuthUser(data.session.user);
          writeCachedAuthUser(data.session.user);
          if (data.session.user.email) {
            writeLastAuthEmail(data.session.user.email);
          }
        } else if (active && !error && !data.session) {
          setAuthUser(null);
          writeCachedAuthUser(null);
        }
      } catch {
        // Non-blocking
      } finally {
        if (active) {
          setAuthHydrated(true);
        }
      }

      const { data: listener } = client.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (session?.access_token) {
          void client.realtime.setAuth(session.access_token);
        }
        const nextUser = session?.user ?? null;
        if (!nextUser && suppressTransientSignOutRef.current) {
          return;
        }
        setAuthUser(nextUser);
        writeCachedAuthUser(nextUser);

        if (nextUser && (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'PASSWORD_RECOVERY')) {
          setAuthModalOpen(false);
          setAuthActionReason(null);
          if (event === 'PASSWORD_RECOVERY') {
            setPasswordRecoveryMode(true);
            setActiveTab('home');
          }
          if (nextUser.email) {
            writeLastAuthEmail(nextUser.email);
          }
          void checkModerationStatus(nextUser.email || undefined);

          const url = new URL(window.location.href);
          if (url.searchParams.has('code') || url.hash.includes('access_token')) {
            url.searchParams.delete('code');
            url.searchParams.delete('state');
            window.history.replaceState({}, document.title, `${url.pathname}${url.search}`);
          }

          if (handledManualAuthRef.current) {
            return;
          }

          const pending = pendingAuthActionRef.current;
          pendingAuthActionRef.current = null;
          if (pending) {
            pending();
          } else if (event === 'SIGNED_IN') {
            const label =
              (nextUser.user_metadata?.full_name as string | undefined) ||
              nextUser.email ||
              'your account';
            showToast(`Signed in as ${label}`);
          }
        } else if (event === 'SIGNED_OUT') {
          pendingAuthActionRef.current = null;
          writeCachedAuthUser(null);
          setWalletBalance(0);
          setSecurityPasswordDismissedUid(null);
          setPasswordRecoveryMode(false);
        }
      });

      unsubscribe = () => listener.subscription.unsubscribe();
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [showToast]);

  const syncServerWalletBalance = useCallback(async () => {
    if (isDeviceOffline()) return;
    try {
      const sbToken = await getAuthAccessToken();
      const headers: Record<string, string> = {};
      if (sbToken) {
        headers.Authorization = `Bearer ${sbToken}`;
      }
      const res = await fetch(
        `/api/wallet/balance?userId=${encodeURIComponent(walletUserId)}`,
        { headers, cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await parseJsonResponse<{
        balance?: number | null;
        reservedBalance?: number;
        supabasePersisted?: boolean;
      }>(res);
      if (
        typeof data.balance === 'number' &&
        (data.supabasePersisted || data.balance > 0)
      ) {
        setWalletBalance(data.balance);
      }
      if (typeof data.reservedBalance === 'number') {
        setReservedBalance(data.reservedBalance);
      }
    } catch {
      // Keep local balance when offline
    }
  }, [walletUserId, getAuthAccessToken]);

  const verifyDepositReference = useCallback(
    async (reference: string) => {
      if (!reference) return;
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const res = await fetch(
          `/api/wallet/verify/${encodeURIComponent(reference)}?userId=${encodeURIComponent(
            walletUserId
          )}`,
          { headers, cache: 'no-store' }
        );
        const data = await parseJsonResponse<{
          success?: boolean;
          amount?: number;
          balance?: number | null;
          supabasePersisted?: boolean;
          alreadyProcessed?: boolean;
        }>(res);
        if (res.ok && data.success) {
          try {
            localStorage.removeItem(STORAGE_KEYS.pendingRef);
          } catch {
            // Non-blocking
          }
          const isNewForClient = markReferenceCredited(reference);
          let resolvedBalance: number | null = null;
          if (typeof data.balance === 'number' && (data.supabasePersisted || data.balance > 0)) {
            resolvedBalance = data.balance;
            setWalletBalance(data.balance);
            if (isNewForClient && data.amount) {
              showToast(
                `Deposit confirmed! ₦${data.amount.toLocaleString()} credited to wallet`
              );
            }
          } else if (isNewForClient && data.amount) {
            setWalletBalance((prev) => {
              resolvedBalance = prev + data.amount!;
              return resolvedBalance;
            });
            showToast(
              `Deposit confirmed! ₦${data.amount.toLocaleString()} credited to wallet`
            );
          }
          void fetchUserTransfers();
        }
      } catch {
        // Retry on next focus if transient
      }
    },
    [walletUserId, getAuthAccessToken, showToast, fetchUserTransfers]
  );

  const applyWallpaperSubPayload = useCallback(
    (nextState: WallpaperSubscriptionState | null) => {
      if (!nextState) return;
      const expiresMs = nextState.subscription?.expiresAt
        ? Date.parse(nextState.subscription.expiresAt)
        : 0;
      const now = Date.now();
      const computedExpired = Boolean(
        nextState.subscription && (!Number.isFinite(expiresMs) || expiresMs <= now)
      );
      const computedActive = Boolean(
        nextState.subscription && Number.isFinite(expiresMs) && expiresMs > now
      );
      const normalized: WallpaperSubscriptionState = {
        ...nextState,
        active: nextState.active && computedActive,
        expired: Boolean(nextState.expired || computedExpired),
      };
      setWallpaperSub(normalized);
      setWallpaperExpiryNowMs(now);
      try {
        localStorage.setItem(
          `${STORAGE_KEYS.wallpaperSubCache}:${walletUserId}`,
          JSON.stringify(normalized)
        );
      } catch {
        // Non-blocking
      }
    },
    [walletUserId]
  );

  const syncWallpaperSubscription = useCallback(async () => {
    if (isDeviceOffline()) return;
    try {
      const sbToken = await getAuthAccessToken();
      const headers: Record<string, string> = {};
      if (sbToken) {
        headers.Authorization = `Bearer ${sbToken}`;
      }
      const res = await fetch('/api/wallpaper/subscription', {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await parseJsonResponse<WallpaperSubscriptionState>(res);
      applyWallpaperSubPayload(data);
    } catch {
      // Non-blocking fallback to cached status
    }
  }, [getAuthAccessToken, applyWallpaperSubPayload]);

  const verifyWallpaperReference = useCallback(
    async (reference: string) => {
      if (!reference || isDeviceOffline()) return;
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const res = await fetch(
          `/api/wallpaper/verify/${encodeURIComponent(reference)}`,
          { headers, cache: 'no-store' }
        );
        const data = await parseJsonResponse<
          WallpaperSubscriptionState & {
            ok?: boolean;
            success?: boolean;
            alreadyProcessed?: boolean;
            error?: string;
          }
        >(res);

        if (res.ok && (data.ok || data.success)) {
          try {
            localStorage.removeItem(STORAGE_KEYS.pendingWallpaperRef);
          } catch {
            // Non-blocking
          }
          applyWallpaperSubPayload(data);
          handleChangeBgSourcePreference('personal');
          if (!data.alreadyProcessed) {
            showToast('Wallpaper Pass activated! You can now upload your background.');
          }
          setActiveTab('profile');
          setProfileInitialSubTab('account');
          setWallpaperPickerRequestToken((prev) => prev + 1);
        }
      } catch {
        // Retry on next focus if transient
      }
    },
    [getAuthAccessToken, applyWallpaperSubPayload, handleChangeBgSourcePreference, showToast]
  );

  const applyEmailPassSubPayload = useCallback(
    (nextState: EmailCreatorSubscriptionState | null | undefined) => {
      if (!nextState) return;
      const expiresMs = nextState.subscription?.expiresAt
        ? Date.parse(nextState.subscription.expiresAt)
        : 0;
      const now = Date.now();
      const computedExpired = Boolean(
        nextState.subscription && (!Number.isFinite(expiresMs) || expiresMs <= now)
      );
      const computedActive = Boolean(
        nextState.subscription && Number.isFinite(expiresMs) && expiresMs > now
      );
      const normalized: EmailCreatorSubscriptionState = {
        ...nextState,
        active: nextState.active && computedActive,
        expired: Boolean(nextState.expired || computedExpired),
      };
      setEmailPassSub(normalized);
      setEmailPassExpiryNowMs(now);
      try {
        localStorage.setItem(
          `${STORAGE_KEYS.emailPassSubCache}:${walletUserId}`,
          JSON.stringify(normalized)
        );
      } catch {
        // Non-blocking
      }
    },
    [walletUserId]
  );

  const syncEmailPassSubscription = useCallback(async () => {
    if (isDeviceOffline()) return;
    try {
      const sbToken = await getAuthAccessToken();
      const headers: Record<string, string> = {};
      if (sbToken) {
        headers.Authorization = `Bearer ${sbToken}`;
      }
      const res = await fetch('/api/email-pass/subscription', {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await parseJsonResponse<EmailCreatorSubscriptionState>(res);
      applyEmailPassSubPayload(data);
    } catch {
      // Non-blocking fallback
    }
  }, [getAuthAccessToken, applyEmailPassSubPayload]);

  const verifyEmailPassReference = useCallback(
    async (reference: string) => {
      if (!reference || isDeviceOffline()) return;
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const res = await fetch(
          `/api/email-pass/verify/${encodeURIComponent(reference)}`,
          { headers, cache: 'no-store' }
        );
        const data = await parseJsonResponse<
          EmailCreatorSubscriptionState & {
            ok?: boolean;
            success?: boolean;
            alreadyProcessed?: boolean;
            error?: string;
          }
        >(res);

        if (res.ok && (data.ok || data.success)) {
          try {
            localStorage.removeItem(STORAGE_KEYS.pendingEmailPassRef);
          } catch {
            // Non-blocking
          }
          applyEmailPassSubPayload(data);
          if (!data.alreadyProcessed) {
            showToast('Custom Email Pass activated! You can now create custom mailboxes.');
          }
          setActiveTab('create');
        }
      } catch {
        // Retry on next focus
      }
    },
    [getAuthAccessToken, applyEmailPassSubPayload, showToast]
  );

  const applyBadgeStatePayload = useCallback(
    (payload: VerifiedBadgeState | null | undefined) => {
      if (!payload) return;
      setBadgeState(payload);
      const nextVerified = Boolean(payload.isVerified || payload.paidActive || isOwnerAdmin);
      setIsAccountVerified(nextVerified);
      setAccountBadgeColor(
        payload.badgeColor || (isOwnerAdmin ? 'gold' : nextVerified ? 'blue' : null)
      );
      try {
        const vMap = readStorage<Record<string, boolean>>(STORAGE_KEYS.verifiedBadgeCache, {});
        vMap[walletUserId] = nextVerified;
        localStorage.setItem(STORAGE_KEYS.verifiedBadgeCache, JSON.stringify(vMap));
        localStorage.setItem(
          `${STORAGE_KEYS.badgeStateCache}:${walletUserId}`,
          JSON.stringify(payload)
        );
      } catch {
        // Non-blocking
      }
    },
    [walletUserId, isOwnerAdmin]
  );

  const syncBadgeSubscription = useCallback(async () => {
    if (isDeviceOffline()) return;
    try {
      const sbToken = await getAuthAccessToken();
      const headers: Record<string, string> = {};
      if (sbToken) {
        headers.Authorization = `Bearer ${sbToken}`;
      }
      const params = new URLSearchParams();
      if (walletUserId) params.set('userId', walletUserId);
      if (authUser?.email) params.set('email', authUser.email);
      const res = await fetch(`/api/badge/subscription?${params.toString()}`, {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await parseJsonResponse<VerifiedBadgeState>(res);
      applyBadgeStatePayload(data);
    } catch {
      // Non-blocking fallback
    }
  }, [getAuthAccessToken, walletUserId, authUser?.email, applyBadgeStatePayload]);

  const verifyBadgeReference = useCallback(
    async (reference: string) => {
      if (!reference) return;
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const res = await fetch(`/api/badge/verify/${encodeURIComponent(reference)}`, {
          headers,
          cache: 'no-store',
        });
        const data = await parseJsonResponse<
          VerifiedBadgeState & {
            ok?: boolean;
            success?: boolean;
            alreadyProcessed?: boolean;
            error?: string;
          }
        >(res);

        if (res.ok && (data.ok || data.success)) {
          try {
            localStorage.removeItem(STORAGE_KEYS.pendingBadgeRef);
          } catch {
            // Non-blocking
          }
          applyBadgeStatePayload(data);
          void checkModerationStatus();
          if (!data.alreadyProcessed) {
            showToast(
              `Your ${(data.badgeColor || 'verified').toUpperCase()} Verified Badge is now active!`
            );
          }
          setActiveTab('profile');
          setProfileInitialSubTab('account');
        }
      } catch {
        // Retry on next focus if transient
      }
    },
    [getAuthAccessToken, applyBadgeStatePayload, checkModerationStatus, showToast]
  );

  const openDepositWithIntent = useCallback(
    (suggestedAmount?: number, hintLabel?: string) => {
      try {
        localStorage.removeItem('veribox_pending_unlock_intent_v1');
      } catch {
        // ignore
      }
      setDepositSuggestedAmount(suggestedAmount ?? null);
      setDepositIntentLabel(hintLabel ?? null);
      requireAuth('Sign in to fund your Naira wallet', () => setDepositModalOpen(true));
    },
    [requireAuth]
  );

  // Real-time Wallpaper Pass & Verified Badge sync
  useEffect(() => {
    const cached = readStorage<WallpaperSubscriptionState | null>(
      `${STORAGE_KEYS.wallpaperSubCache}:${walletUserId}`,
      null
    );
    setWallpaperSub(cached);
    setWallpaperExpiryNowMs(Date.now());
    void syncWallpaperSubscription();

    const cachedEmailPass = readStorage<EmailCreatorSubscriptionState | null>(
      `${STORAGE_KEYS.emailPassSubCache}:${walletUserId}`,
      null
    );
    setEmailPassSub(cachedEmailPass);
    setEmailPassExpiryNowMs(Date.now());
    void syncEmailPassSubscription();

    const cachedBadge = readStorage<VerifiedBadgeState | null>(
      `${STORAGE_KEYS.badgeStateCache}:${walletUserId}`,
      null
    );
    setBadgeState(cachedBadge);
    void syncBadgeSubscription();
  }, [walletUserId, syncWallpaperSubscription, syncEmailPassSubscription, syncBadgeSubscription]);

  useEffect(() => {
    const expiresIso = emailPassSub?.subscription?.expiresAt;
    if (!expiresIso) return;
    const expiresMs = Date.parse(expiresIso);
    if (!Number.isFinite(expiresMs)) return;

    const remainingMs = expiresMs - Date.now();
    if (remainingMs <= 0) {
      setEmailPassExpiryNowMs(Date.now());
      if (emailPassSub?.active) {
        setEmailPassSub((prev) =>
          prev ? { ...prev, active: false, expired: true } : prev
        );
      }
      return;
    }

    const waitMs = Math.min(remainingMs + 150, 2_147_000_000);
    const timeoutId = window.setTimeout(() => {
      setEmailPassExpiryNowMs(Date.now());
      void syncEmailPassSubscription();
    }, waitMs);

    return () => window.clearTimeout(timeoutId);
  }, [emailPassSub?.subscription?.expiresAt, emailPassSub?.active, syncEmailPassSubscription]);

  useEffect(() => {
    const expiresIso = wallpaperSub?.subscription?.expiresAt;
    if (!expiresIso) return;
    const expiresMs = Date.parse(expiresIso);
    if (!Number.isFinite(expiresMs)) return;

    const remainingMs = expiresMs - Date.now();
    if (remainingMs <= 0) {
      setWallpaperExpiryNowMs(Date.now());
      if (wallpaperSub?.active) {
        setWallpaperSub((prev) =>
          prev ? { ...prev, active: false, expired: true } : prev
        );
      }
      return;
    }

    const waitMs = Math.min(remainingMs + 150, 2_147_000_000);
    const timeoutId = window.setTimeout(() => {
      setWallpaperExpiryNowMs(Date.now());
      void syncWallpaperSubscription();
    }, waitMs);

    return () => window.clearTimeout(timeoutId);
  }, [wallpaperSub?.subscription?.expiresAt, wallpaperSub?.active, syncWallpaperSubscription]);

  // Real-time Verified Badge expiry timer (automatically locks & clears badge once period ends)
  useEffect(() => {
    const expiresIso = badgeState?.subscription?.expiresAt;
    if (!expiresIso) return;
    const expiresMs = Date.parse(expiresIso);
    if (!Number.isFinite(expiresMs)) return;

    const remainingMs = expiresMs - Date.now();
    if (remainingMs <= 0) {
      if (badgeState?.paidActive) {
        void syncBadgeSubscription();
        void checkModerationStatus();
      }
      return;
    }

    const waitMs = Math.min(remainingMs + 200, 2_147_000_000);
    const timeoutId = window.setTimeout(() => {
      void syncBadgeSubscription();
      void checkModerationStatus();
    }, waitMs);

    return () => window.clearTimeout(timeoutId);
  }, [
    badgeState?.subscription?.expiresAt,
    badgeState?.paidActive,
    syncBadgeSubscription,
    checkModerationStatus,
  ]);

  // Sync wallet balance & user's own transfer history from server/Supabase + subscribe to Supabase Realtime & lightweight 6s polling when signed in
  useEffect(() => {
    if (!authUser) {
      setUserTransfers([]);
      setUserTransfersError(null);
      return;
    }
    if (!isOnline) {
      return;
    }

    void syncServerWalletBalance();
    void fetchUserTransfers();

    const pollId = window.setInterval(() => {
      if (!isDeviceOffline()) {
        void syncServerWalletBalance();
      }
    }, 6000);

    let active = true;
    let cleanupChannel: (() => void) | null = null;

    void ensureSupabaseClient().then(async (sb) => {
      if (!active || !sb) return;
      const token = await syncSupabaseRealtimeAuth(sb);
      if (!active || !token) return;
      const channel = sb
        .channel(`wallet-sync-${walletUserId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'wallets',
            filter: `user_id=eq.${walletUserId}`,
          },
          (payload) => {
            const nextRow = payload.new as { balance?: number | string } | undefined;
            if (nextRow && typeof nextRow.balance !== 'undefined') {
              const numeric = Math.max(0, Number(nextRow.balance) || 0);
              const prevBal = walletBalanceRef.current;
              setWalletBalance(numeric);
              if (numeric > prevBal) {
                const diff = numeric - prevBal;
                showToast(`Wallet updated: +₦${diff.toLocaleString()} received!`);
                pushRealtimeNotification({
                  id: `wallet-${Date.now()}`,
                  kind: 'wallet',
                  title: 'Wallet Credited',
                  body: `+₦${diff.toLocaleString()} added to your wallet. Balance is now ₦${numeric.toLocaleString()}.`,
                  actionLabel: 'View Wallet',
                  targetTab: 'profile',
                  swTag: 'veribox-wallet-credit',
                  swUrl: '/',
                });
              }
            }
            void fetchUserTransfers();
          }
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            void sb.removeChannel(channel);
          }
        });

      cleanupChannel = () => {
        void sb.removeChannel(channel);
      };
    });

    return () => {
      active = false;
      window.clearInterval(pollId);
      cleanupChannel?.();
    };
  }, [isOnline, authUser, walletUserId, syncServerWalletBalance, fetchUserTransfers, showToast]);

  // Automatically verify payment redirect / pending Paystack reference after auth hydrates & on tab focus
  useEffect(() => {
    if (!authHydrated || !isOnline) return;

    const params = new URLSearchParams(window.location.search);
    const urlReference = params.get('reference') || params.get('trxref');
    const isWallpaperVerify = params.get('wallpaper_verify') === '1';
    const isEmailPassVerify = params.get('email_pass_verify') === '1';
    const isBadgeVerify = params.get('badge_verify') === '1';

    if (urlReference && isBadgeVerify) {
      void verifyBadgeReference(urlReference).finally(() => {
        const clean = new URL(window.location.href);
        clean.searchParams.delete('badge_verify');
        clean.searchParams.delete('reference');
        clean.searchParams.delete('trxref');
        window.history.replaceState({}, document.title, `${clean.pathname}${clean.search}`);
      });
    } else if (urlReference && isEmailPassVerify) {
      void verifyEmailPassReference(urlReference).finally(() => {
        const clean = new URL(window.location.href);
        clean.searchParams.delete('email_pass_verify');
        clean.searchParams.delete('reference');
        clean.searchParams.delete('trxref');
        window.history.replaceState({}, document.title, `${clean.pathname}${clean.search}`);
      });
    } else if (urlReference && isWallpaperVerify) {
      void verifyWallpaperReference(urlReference).finally(() => {
        const clean = new URL(window.location.href);
        clean.searchParams.delete('wallpaper_verify');
        clean.searchParams.delete('reference');
        clean.searchParams.delete('trxref');
        window.history.replaceState({}, document.title, `${clean.pathname}${clean.search}`);
      });
    } else if (urlReference) {
      void verifyDepositReference(urlReference).finally(() => {
        const clean = new URL(window.location.href);
        clean.searchParams.delete('payment_verify');
        clean.searchParams.delete('reference');
        clean.searchParams.delete('trxref');
        window.history.replaceState({}, document.title, `${clean.pathname}${clean.search}`);
      });
    } else {
      try {
        const pendingBadgeRef = localStorage.getItem(STORAGE_KEYS.pendingBadgeRef);
        if (pendingBadgeRef) {
          void verifyBadgeReference(pendingBadgeRef);
        }
        const pendingEmailPassRef = localStorage.getItem(STORAGE_KEYS.pendingEmailPassRef);
        if (pendingEmailPassRef) {
          void verifyEmailPassReference(pendingEmailPassRef);
        }
        const pendingWallpaperRef = localStorage.getItem(STORAGE_KEYS.pendingWallpaperRef);
        if (pendingWallpaperRef) {
          void verifyWallpaperReference(pendingWallpaperRef);
        }
        const pendingRef = localStorage.getItem(STORAGE_KEYS.pendingRef);
        if (pendingRef) {
          void verifyDepositReference(pendingRef);
        }
      } catch {
        // Non-blocking
      }
    }

    const handleResume = () => {
      if (isDeviceOffline()) return;
      void syncServerWalletBalance();
      void syncWallpaperSubscription();
      void syncEmailPassSubscription();
      void syncBadgeSubscription();
      try {
        const pendingBadgeRef = localStorage.getItem(STORAGE_KEYS.pendingBadgeRef);
        if (pendingBadgeRef) {
          void verifyBadgeReference(pendingBadgeRef);
        }
        const pendingEmailPassRef = localStorage.getItem(STORAGE_KEYS.pendingEmailPassRef);
        if (pendingEmailPassRef) {
          void verifyEmailPassReference(pendingEmailPassRef);
        }
        const pendingWallpaperRef = localStorage.getItem(STORAGE_KEYS.pendingWallpaperRef);
        if (pendingWallpaperRef) {
          void verifyWallpaperReference(pendingWallpaperRef);
        }
        const pendingRef = localStorage.getItem(STORAGE_KEYS.pendingRef);
        if (pendingRef) {
          void verifyDepositReference(pendingRef);
        }
      } catch {
        // Non-blocking
      }
    };

    window.addEventListener('focus', handleResume);
    return () => window.removeEventListener('focus', handleResume);
  }, [
    isOnline,
    authHydrated,
    verifyDepositReference,
    verifyWallpaperReference,
    verifyEmailPassReference,
    verifyBadgeReference,
    syncServerWalletBalance,
    syncWallpaperSubscription,
    syncEmailPassSubscription,
    syncBadgeSubscription,
  ]);

  const handleCopyText = useCallback(
    async (
      value: string,
      label: string,
      otpMeta?: { source: string; channel: 'SMS' | 'Email' }
    ) => {
      const ok = await copyToClipboard(value);
      if (ok) {
        showToast(label);
        if (otpMeta) {
          setOtpHistory((prev) => [
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              code: value,
              source: otpMeta.source,
              channel: otpMeta.channel,
              copiedAt: new Date().toISOString(),
            },
            ...prev
              .filter((item) => item.code !== value || item.source !== otpMeta.source)
              .slice(0, 19),
          ]);
        }
      }
    },
    [showToast]
  );

  // Private Numbers API helpers
  const loadServices = useCallback(async () => {
    if (isDeviceOffline()) {
      setServicesLoading(false);
      return;
    }
    setServicesLoading(true);
    try {
      const res = await fetch('/api/numbers/services');
      const data = await parseJsonResponse<{
        configured?: boolean;
        fivesimConfigured?: boolean;
        grizzlyConfigured?: boolean;
        services?: NumberServiceOption[];
      }>(res);
      if (typeof data.fivesimConfigured === 'boolean') {
        setFiveSimConfigured(data.fivesimConfigured);
      } else if (typeof data.configured === 'boolean') {
        setFiveSimConfigured(data.configured);
      }
      if (typeof data.grizzlyConfigured === 'boolean') {
        setGrizzlyConfigured(data.grizzlyConfigured);
      }
      if (Array.isArray(data.services) && data.services.length > 0) {
        setServices(data.services);
        try {
          localStorage.setItem(STORAGE_KEYS.numbersServicesCache, JSON.stringify(data.services));
        } catch {
          // non-blocking
        }
      }
    } catch {
      // Keep default / cached services cleanly
    } finally {
      setServicesLoading(false);
    }
  }, []);

  const loadLowestDeals = useCallback(async (refresh = false) => {
    if (isDeviceOffline()) {
      setLowestDealsLoading(false);
      return;
    }
    setLowestDealsLoading(true);
    try {
      const res = await fetch(`/api/numbers/lowest${refresh ? '?refresh=1' : ''}`);
      const data = await parseJsonResponse<{ deals?: LowestNumberDeal[] }>(res);
      if (res.ok && Array.isArray(data.deals)) {
        setLowestDeals(data.deals);
        try {
          localStorage.setItem(STORAGE_KEYS.numbersLowestDealsCache, JSON.stringify(data.deals));
        } catch {
          // non-blocking
        }
      }
    } catch {
      // Non-blocking
    } finally {
      setLowestDealsLoading(false);
    }
  }, []);

  const pickBestProviderForCountry = useCallback(
    (country: NumberCountryOption, preferredProvider?: NumberProviderId): NumberProviderQuote | null => {
      const list = country.providers || [];
      if (list.length === 0) return null;
      if (preferredProvider) {
        const match = list.find((p) => p.provider === preferredProvider);
        if (match) return match;
      }
      return list.find((p) => p.configured) || list[0];
    },
    []
  );

  const loadCountriesForService = useCallback(
    async (
      serviceId: string,
      refresh = false,
      preselectCountrySlug?: string,
      preselectProviderId?: NumberProviderId
    ) => {
      if (isDeviceOffline()) {
        setCountriesLoading(false);
        return;
      }
      setCountriesLoading(true);
      setAcquireError(null);
      setCountries([]);
      setSelectedCountry(null);
      setSelectedProviderQuote(null);
      try {
        const res = await fetch(
          `/api/numbers/countries?service=${encodeURIComponent(serviceId)}${refresh ? '&refresh=1' : ''}`
        );
        const data = await parseJsonResponse<{ countries?: NumberCountryOption[]; error?: string }>(res);
        if (!res.ok) {
          throw new Error(data.error || 'Could not load countries for this app');
        }
        if (Array.isArray(data.countries)) {
          setCountries(data.countries);
          if (preselectCountrySlug) {
            const matched = data.countries.find((c) => c.slug === preselectCountrySlug);
            if (matched) {
              setSelectedCountry(matched);
              setSelectedProviderQuote(pickBestProviderForCountry(matched, preselectProviderId));
            }
          }
        }
      } catch (err) {
        if (!isOfflineNetworkError(err)) {
          setAcquireError(
            err instanceof Error ? err.message : 'Unable to fetch country availability'
          );
        }
      } finally {
        setCountriesLoading(false);
      }
    },
    [pickBestProviderForCountry]
  );

  const activeOrdersRef = useRef(activeOrders);
  activeOrdersRef.current = activeOrders;
  const numberHistoryRef = useRef(numberHistory);
  numberHistoryRef.current = numberHistory;

  const refundOrderHold = useCallback(
    async (orderId: number, amountNgn: number, toastMessage?: string) => {
      if (amountNgn <= 0 || autoRefundedOrderIdsRef.current.has(orderId)) return;
      autoRefundedOrderIdsRef.current.add(orderId);
      setWalletBalance((prev) => prev + amountNgn);
      try {
        const res = await fetch('/api/wallet/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: walletUserId,
            amount: amountNgn,
            reference: `refund-${orderId}`,
          }),
        });
        const data = await parseJsonResponse<{ balance?: number | null }>(res);
        if (res.ok && typeof data.balance === 'number') {
          setWalletBalance(data.balance);
        }
      } catch {
        // Local optimistic refund already applied; webhook/sync reconciles
      }
      if (toastMessage) {
        showToast(toastMessage);
      }
    },
    [walletUserId, showToast]
  );

  const computedLocalHoldNgn = activeOrders.reduce((sum, o) => {
    const waiting =
      o.chargeOnCode !== false &&
      !o.charged &&
      o.sms.length === 0 &&
      !['FINISHED', 'CANCELED', 'TIMEOUT', 'BANNED'].includes(o.status);
    return sum + (waiting ? Math.round(o.price || 0) : 0);
  }, 0);
  const effectiveReservedBalance = Math.max(reservedBalance, computedLocalHoldNgn);

  const syncOrderIntoState = useCallback(
    (
      updated: PrivateNumberOrder,
      serverBalances?: {
        walletBalance?: number | null;
        reservedBalance?: number;
        chargedNow?: boolean;
        chargedAmount?: number;
      }
    ) => {
      const existing =
        activeOrdersRef.current.find((o) => o.id === updated.id) ||
        numberHistoryRef.current.find((o) => o.id === updated.id);

      const mergedSms = Array.isArray(updated.sms) ? updated.sms : existing?.sms || [];
      const orderPrice = updated.price ?? existing?.price ?? 0;
      const isChargeOnCode = updated.chargeOnCode ?? existing?.chargeOnCode ?? true;
      const wasChargedBefore = Boolean(existing?.charged);
      const isNowCharged = Boolean(updated.charged) || (mergedSms.length > 0 && wasChargedBefore);

      if (typeof serverBalances?.walletBalance === 'number') {
        setWalletBalance(serverBalances.walletBalance);
      }
      if (typeof serverBalances?.reservedBalance === 'number') {
        setReservedBalance(serverBalances.reservedBalance);
      }

      if (mergedSms.length > 0 && !notifiedSmsOrderIdsRef.current.has(updated.id)) {
        notifiedSmsOrderIdsRef.current.add(updated.id);
        const latestSms = mergedSms[mergedSms.length - 1];
        const smsCode = latestSms?.otp
          ? String(latestSms.otp).trim()
          : latestSms?.text?.match(/\b(\d{4,8})\b/)?.[1] || null;
        const serviceLabel = existing?.serviceName || updated.serviceName || 'Verification';
        const phoneLabel = existing?.phone || updated.phone || String(updated.id);
        const smsBrand = detectMessageBrand({
          senderName: latestSms?.sender,
          text: latestSms?.text,
          serviceId: existing?.service || updated.service,
          serviceName: serviceLabel,
        });
        const cleanSmsSnippet = cleanReadableMessageText(latestSms?.text).slice(0, 140);
        const chargedLabel =
          serverBalances?.chargedAmount && serverBalances.chargedAmount > 0
            ? ` · ₦${serverBalances.chargedAmount.toLocaleString()} deducted`
            : orderPrice > 0 && !wasChargedBefore
              ? ` · ₦${orderPrice.toLocaleString()} deducted`
              : '';
        showToast(`${smsBrand.name} code received!${chargedLabel}`);
        pushRealtimeNotification({
          id: `sms-${updated.id}`,
          kind: 'sms',
          brandId: smsBrand.id,
          brandName: smsBrand.name,
          title: smsBrand.viaName
            ? `${smsBrand.name} via ${smsBrand.viaName}`
            : `${smsBrand.name} SMS Received`,
          body: cleanSmsSnippet
            ? `${cleanSmsSnippet}${chargedLabel}`
            : smsCode
              ? `Code ${smsCode} arrived on ${phoneLabel}${chargedLabel}`
              : `New SMS arrived on ${phoneLabel}${chargedLabel}`,
          code: smsCode,
          actionLabel: 'Open Number',
          targetTab: 'numbers',
          orderId: updated.id,
          swTag: `veribox-sms-${updated.id}`,
          swUrl: '/',
        });

        if (
          typeof serverBalances?.walletBalance !== 'number' &&
          orderPrice > 0 &&
          !wasChargedBefore &&
          !updated.charged
        ) {
          setWalletBalance((prev) => Math.max(0, prev - orderPrice));
          void getAuthAccessToken().then((sbToken) => {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (sbToken) headers.Authorization = `Bearer ${sbToken}`;
            return fetch('/api/wallet/deduct', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                userId: walletUserId,
                amount: orderPrice,
                reference: `order-${updated.id}`,
                details: `${existing?.serviceName || updated.serviceName || 'Verification'} private number (${existing?.phone || updated.phone || updated.id})`,
              }),
            })
              .then((r) => parseJsonResponse<{ balance?: number | null }>(r).then((d) => ({ ok: r.ok, d })))
              .then(({ ok, d }) => {
                if (ok && typeof d.balance === 'number') {
                  setWalletBalance(d.balance);
                }
              })
              .catch(() => undefined);
          });
        }
      }

      if (
        mergedSms.length === 0 &&
        ['CANCELED', 'TIMEOUT', 'BANNED'].includes(updated.status) &&
        !autoRefundedOrderIdsRef.current.has(updated.id)
      ) {
        autoRefundedOrderIdsRef.current.add(updated.id);
        if (!isChargeOnCode && wasChargedBefore && orderPrice > 0) {
          void refundOrderHold(
            updated.id,
            orderPrice,
            `Order ${updated.status.toLowerCase()} · ₦${orderPrice.toLocaleString()} refunded`
          );
        } else {
          showToast(`Number ${updated.status.toLowerCase()} · Hold released (₦0 charged)`);
        }
      }

      const mergeOrder = (o: PrivateNumberOrder): PrivateNumberOrder => ({
        ...o,
        ...updated,
        provider: o.provider || updated.provider,
        phone: updated.phone || o.phone,
        digits: updated.digits || o.digits,
        country: updated.country || o.country,
        countryCode: o.countryCode || updated.countryCode,
        service: updated.service || o.service,
        serviceName: o.serviceName || updated.serviceName,
        price: updated.price ?? o.price,
        rawPriceUsd: updated.rawPriceUsd ?? o.rawPriceUsd,
        currency: o.currency || updated.currency,
        expires: updated.expires || o.expires,
        createdAt: o.createdAt || updated.createdAt,
        sms: Array.isArray(updated.sms) ? updated.sms : o.sms,
        chargeOnCode: updated.chargeOnCode ?? o.chargeOnCode,
        charged: isNowCharged || Boolean(updated.charged),
        chargeToken: updated.chargeToken || o.chargeToken,
      });

      setActiveOrders((prev) => prev.map((o) => (o.id === updated.id ? mergeOrder(o) : o)));
      setNumberHistory((prev) => prev.map((o) => (o.id === updated.id ? mergeOrder(o) : o)));
    },
    [refundOrderHold, showToast, getAuthAccessToken, walletUserId]
  );

  const acquireNumbersForParams = useCallback(
    async (params: {
      provider: NumberProviderId;
      countryId: string;
      countryName: string;
      service: string;
      serviceName: string;
      countrySlug: string;
      countryCode?: string;
      unitPriceNgn: number;
      qty: number;
    }): Promise<PrivateNumberOrder[] | null> => {
      if (numbersLock.locked) {
        const lockMsg = numbersLock.message || 'Number not available right now.';
        setAcquireError(lockMsg);
        showToast(lockMsg);
        return null;
      }
      if (!isOnline || isDeviceOffline()) {
        showToast('You are offline — reconnect to buy a phone number.');
        return null;
      }

      const availableBalance = Math.max(0, walletBalance - effectiveReservedBalance);
      const requiredNgn = params.unitPriceNgn * params.qty;
      if (requiredNgn > 0 && availableBalance < requiredNgn) {
        setDepositModalOpen(true);
        showToast(
          `Insufficient available balance (₦${availableBalance.toLocaleString()}). Required: ₦${requiredNgn.toLocaleString()} — Top up to proceed.`
        );
        return null;
      }

      setAcquiring(true);
      setAcquireError(null);
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const res = await fetch('/api/numbers/acquire', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            userId: walletUserId,
            provider: params.provider,
            countryId: params.countryId,
            countryName: params.countryName,
            service: params.service,
            serviceName: params.serviceName,
            country: params.countrySlug,
            countryCode: params.countryCode,
            quantity: params.qty,
            walletBalance,
          }),
        });
        const data = await parseJsonResponse<{
          orders?: PrivateNumberOrder[];
          walletBalance?: number | null;
          reservedBalance?: number;
          balance?: number;
          locked?: boolean;
          code?: string;
          moderation?: UserModerationLockoutState;
          error?: string;
        }>(res);
        if (res.status === 503 && data.code === 'NUMBERS_LOCKED') {
          const lockMsg = data.error || 'Number not available right now.';
          applyNumbersLockPayload({
            locked: true,
            message: lockMsg,
            updatedAt: new Date().toISOString(),
          });
          throw new Error(lockMsg);
        }
        if (handleModerationHttpFailure(res.status, data)) {
          throw new Error(data.error || 'Access restricted by administrator.');
        }
        if (res.status === 402) {
          if (typeof data.balance === 'number') {
            setWalletBalance(data.balance);
          }
          setDepositModalOpen(true);
          throw new Error(data.error || 'Insufficient available wallet balance.');
        }
        if (!res.ok || !Array.isArray(data.orders) || data.orders.length === 0) {
          throw new Error(data.error || 'Could not assign numbers right now.');
        }

        if (typeof data.walletBalance === 'number') {
          setWalletBalance(data.walletBalance);
        }
        if (typeof data.reservedBalance === 'number') {
          setReservedBalance(data.reservedBalance);
        }

        const preparedOrders: PrivateNumberOrder[] = data.orders.map((ord) => ({
          ...ord,
          charged: false,
          chargeOnCode: true,
        }));

        setActiveOrders((prev) => {
          const newIds = new Set(preparedOrders.map((o) => o.id));
          return [...preparedOrders, ...prev.filter((o) => !newIds.has(o.id))];
        });
        setSelectedOrderId(preparedOrders[0].id);
        setNumberHistory((prev) => {
          const existingIds = new Set(preparedOrders.map((o) => o.id));
          return [...preparedOrders, ...prev.filter((o) => !existingIds.has(o.id))].slice(0, 50);
        });
        setNumbersViewMode('receiver');
        showToast(
          preparedOrders.length === 1
            ? `Assigned ${preparedOrders[0].phone} (₦0 charged until SMS arrives)`
            : `Assigned ${preparedOrders.length} numbers (₦0 charged until SMS arrives)`
        );
        return preparedOrders;
      } catch (err) {
        if (!isOfflineNetworkError(err)) {
          const msg = err instanceof Error ? err.message : 'Unable to assign numbers';
          setAcquireError(msg);
          showToast(msg);
        } else {
          showToast('Offline — reconnect to buy a phone number.');
        }
        return null;
      } finally {
        setAcquiring(false);
      }
    },
    [
      isOnline,
      numbersLock.locked,
      numbersLock.message,
      walletBalance,
      effectiveReservedBalance,
      walletUserId,
      getAuthAccessToken,
      applyNumbersLockPayload,
      handleModerationHttpFailure,
      showToast,
    ]
  );

  const handleCheckOrder = useCallback(
    async (orderId: number, providerOverride?: NumberProviderId, tokenOverride?: string) => {
      if (isDeviceOffline()) return;
      const matched =
        activeOrdersRef.current.find((o) => o.id === orderId) ||
        numberHistoryRef.current.find((o) => o.id === orderId);
      const provider = providerOverride || matched?.provider || 'fivesim';
      const chargeToken = tokenOverride || matched?.chargeToken;
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const qs = new URLSearchParams({
          provider,
          userId: walletUserId,
        });
        if (chargeToken) {
          qs.set('chargeToken', chargeToken);
        }
        const res = await fetch(`/api/numbers/check/${orderId}?${qs.toString()}`, {
          headers,
        });
        const data = await parseJsonResponse<{
          order?: PrivateNumberOrder;
          walletBalance?: number | null;
          reservedBalance?: number;
          chargedNow?: boolean;
          chargedAmount?: number;
          code?: string;
          moderation?: UserModerationLockoutState;
          error?: string;
        }>(res);
        if (handleModerationHttpFailure(res.status, data)) {
          return;
        }
        if (res.ok && data.order) {
          syncOrderIntoState(data.order, {
            walletBalance: data.walletBalance,
            reservedBalance: data.reservedBalance,
            chargedNow: data.chargedNow,
            chargedAmount: data.chargedAmount,
          });
        }
      } catch {
        // Non-blocking
      }
    },
    [syncOrderIntoState, getAuthAccessToken, walletUserId, handleModerationHttpFailure]
  );

  const handleAcquireNumbers = useCallback(async () => {
    if (numbersLock.locked) {
      const lockMsg = numbersLock.message || 'Number not available right now.';
      setAcquireError(lockMsg);
      showToast(lockMsg);
      return;
    }
    if (!selectedService || !selectedCountry) return;
    const chosenProvider: NumberProviderId =
      selectedProviderQuote?.provider ||
      selectedCountry.providers?.[0]?.provider ||
      'fivesim';
    const chosenCountryId =
      selectedProviderQuote?.countryId ||
      selectedCountry.providers?.[0]?.countryId ||
      selectedCountry.slug;
    const unitPriceNgn =
      selectedProviderQuote?.minPrice ||
      selectedCountry.minPrice ||
      selectedProviderQuote?.inStockMinPrice ||
      selectedCountry.inStockMinPrice ||
      0;

    const acquired = await acquireNumbersForParams({
      provider: chosenProvider,
      countryId: chosenCountryId,
      countryName: selectedCountry.country,
      service: selectedService.id,
      serviceName: selectedService.name,
      countrySlug: selectedCountry.slug,
      countryCode: selectedCountry.countryCode,
      unitPriceNgn,
      qty: quantity,
    });
    if (acquired?.[0]) {
      void handleCheckOrder(acquired[0].id, acquired[0].provider || 'fivesim', acquired[0].chargeToken);
    }
  }, [numbersLock.locked, numbersLock.message, showToast, selectedService, selectedCountry, selectedProviderQuote, quantity, acquireNumbersForParams, handleCheckOrder]);

  const handleCancelOrder = useCallback(
    async (orderId: number, suppressNavigateSetup = false): Promise<boolean> => {
      const targetOrder = activeOrdersRef.current.find((o) => o.id === orderId);
      const provider = targetOrder?.provider || 'fivesim';
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const res = await fetch(
          `/api/numbers/cancel/${orderId}?provider=${encodeURIComponent(provider)}`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              userId: walletUserId,
              refundAmount: targetOrder?.price || 0,
              chargeToken: targetOrder?.chargeToken,
              wasCharged: Boolean(targetOrder?.charged && targetOrder?.chargeOnCode === false),
            }),
          }
        );
        const data = await parseJsonResponse<{
          cancelled?: boolean;
          holdReleased?: boolean;
          alreadyHasSms?: boolean;
          refunded?: boolean;
          refundedAmount?: number;
          walletBalance?: number | null;
          reservedBalance?: number;
          order?: PrivateNumberOrder;
          code?: string;
          moderation?: UserModerationLockoutState;
          error?: string;
        }>(res);

        if (handleModerationHttpFailure(res.status, data)) {
          return false;
        }

        if (res.status === 409 && data.alreadyHasSms) {
          if (data.order) {
            syncOrderIntoState(data.order, {
              walletBalance: data.walletBalance,
              reservedBalance: data.reservedBalance,
            });
          }
          showToast(data.error || 'Verification code already arrived — charge finalized.');
          return false;
        }

        if (!res.ok) {
          throw new Error(data.error || 'Could not cancel number session');
        }

        autoRefundedOrderIdsRef.current.add(orderId);
        if (typeof data.walletBalance === 'number') {
          setWalletBalance(data.walletBalance);
        }
        if (typeof data.reservedBalance === 'number') {
          setReservedBalance(data.reservedBalance);
        }

        if (data.order) {
          syncOrderIntoState(data.order, {
            walletBalance: data.walletBalance,
            reservedBalance: data.reservedBalance,
          });
        } else {
          setNumberHistory((prev) =>
            prev.map((o) => (o.id === orderId ? { ...o, status: 'CANCELED' } : o))
          );
        }

        if (
          !data.holdReleased &&
          data.refunded &&
          typeof data.walletBalance !== 'number' &&
          targetOrder?.price
        ) {
          await refundOrderHold(targetOrder.id, targetOrder.price);
        }

        setActiveOrders((prev) => {
          const remaining = prev.filter((o) => o.id !== orderId);
          setSelectedOrderId((curr) => (curr === orderId ? remaining[0]?.id ?? null : curr));
          if (remaining.length === 0 && !suppressNavigateSetup) {
            setNumbersViewMode('setup');
          }
          return remaining;
        });

        const refundedAmt = data.refundedAmount || 0;
        if (refundedAmt > 0) {
          showToast(`Number cancelled · ₦${refundedAmt.toLocaleString()} refunded`);
        } else if (!suppressNavigateSetup) {
          showToast('Number cancelled · Hold released (₦0 charged)');
        }
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not cancel number session');
        return false;
      }
    },
    [walletUserId, getAuthAccessToken, handleModerationHttpFailure, syncOrderIntoState, refundOrderHold, showToast]
  );

  const handleSwapNumber = useCallback(
    async (order: PrivateNumberOrder) => {
      if (numbersLock.locked) {
        const lockMsg = numbersLock.message || 'Number not available right now.';
        setAcquireError(lockMsg);
        showToast(lockMsg);
        return;
      }
      const isWaiting =
        order.sms.length === 0 && ['PENDING', 'RECEIVED'].includes(order.status);
      if (isWaiting) {
        const ok = await handleCancelOrder(order.id, true);
        if (!ok) return;
      }

      const provider = order.provider || 'fivesim';
      const matchingCountry =
        countries.find(
          (c) =>
            c.slug.toLowerCase() === order.country.toLowerCase() ||
            c.country.toLowerCase() === order.country.toLowerCase() ||
            (order.countryCode && c.countryCode.toUpperCase() === order.countryCode.toUpperCase())
        ) || selectedCountry;
      const matchingQuote = matchingCountry?.providers?.find((p) => p.provider === provider);
      const countryId =
        matchingQuote?.countryId ||
        matchingCountry?.slug ||
        order.country.toLowerCase().replace(/[^a-z0-9]/g, '');

      const fresh = await acquireNumbersForParams({
        provider,
        countryId,
        countryName: order.country,
        service: order.service,
        serviceName: order.serviceName,
        countrySlug: matchingCountry?.slug || countryId,
        countryCode: order.countryCode || matchingCountry?.countryCode,
        unitPriceNgn: order.price || matchingQuote?.minPrice || 0,
        qty: 1,
      });
      if (fresh?.[0]) {
        void handleCheckOrder(fresh[0].id, fresh[0].provider || 'fivesim', fresh[0].chargeToken);
      }
    },
    [numbersLock.locked, numbersLock.message, showToast, handleCancelOrder, countries, selectedCountry, acquireNumbersForParams, handleCheckOrder]
  );

  const handleFinishOrder = useCallback(
    async (orderId: number) => {
      const targetOrder =
        activeOrders.find((o) => o.id === orderId) ||
        numberHistory.find((o) => o.id === orderId);
      const provider = targetOrder?.provider || 'fivesim';
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        const res = await fetch(
          `/api/numbers/finish/${orderId}?provider=${encodeURIComponent(provider)}`,
          { method: 'POST', headers }
        );
        const data = await parseJsonResponse<{
          order?: PrivateNumberOrder;
          code?: string;
          moderation?: UserModerationLockoutState;
        }>(res);
        if (handleModerationHttpFailure(res.status, data)) {
          return;
        }
        if (res.ok && data.order) {
          syncOrderIntoState(data.order);
        }
        showToast('Number marked complete');
      } catch {
        showToast('Could not complete session');
      }
    },
    [activeOrders, numberHistory, getAuthAccessToken, handleModerationHttpFailure, syncOrderIntoState, showToast]
  );

  const handleReuseFromHistory = useCallback(
    (order: PrivateNumberOrder) => {
      setActiveOrders((prev) => {
        if (prev.some((o) => o.id === order.id)) return prev;
        return [order, ...prev];
      });
      setSelectedOrderId(order.id);
      setNumbersViewMode('receiver');
      void handleCheckOrder(order.id, order.provider || 'fivesim', order.chargeToken);
    },
    [handleCheckOrder]
  );

  const handleDeleteFromHistory = useCallback(
    (orderId: number) => {
      setNumberHistory((prev) => prev.filter((o) => o.id !== orderId));
      setActiveOrders((prev) => prev.filter((o) => o.id !== orderId));
      showToast('Removed from history');
    },
    [showToast]
  );

  const selectedOrder =
    activeOrders.find((o) => o.id === selectedOrderId) || activeOrders[0] || null;

  // Live SSE stream for active selected private number
  useEffect(() => {
    if (
      !isOnline ||
      activeTab !== 'numbers' ||
      numbersViewMode !== 'receiver' ||
      !selectedOrder ||
      ['FINISHED', 'CANCELED', 'TIMEOUT', 'BANNED'].includes(selectedOrder.status)
    ) {
      setStreamConnected(false);
      return;
    }

    const provider = selectedOrder.provider || 'fivesim';
    const qs = new URLSearchParams({
      provider,
      userId: walletUserId,
    });
    if (selectedOrder.chargeToken) {
      qs.set('chargeToken', selectedOrder.chargeToken);
    }
    const es = new EventSource(`/api/numbers/stream/${selectedOrder.id}?${qs.toString()}`);
    es.onopen = () => setStreamConnected(true);
    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as {
          type?: string;
          order?: PrivateNumberOrder;
          walletBalance?: number | null;
          reservedBalance?: number;
          chargedNow?: boolean;
          chargedAmount?: number;
        };
        if (payload.type === 'order' && payload.order) {
          syncOrderIntoState(payload.order, {
            walletBalance: payload.walletBalance,
            reservedBalance: payload.reservedBalance,
            chargedNow: payload.chargedNow,
            chargedAmount: payload.chargedAmount,
          });
        }
      } catch {
        // Ignore parse glitch
      }
    };
    es.onerror = () => setStreamConnected(false);

    return () => {
      es.close();
      setStreamConnected(false);
    };
  }, [
    isOnline,
    activeTab,
    numbersViewMode,
    selectedOrder?.id,
    selectedOrder?.provider,
    selectedOrder?.status,
    selectedOrder?.chargeToken,
    walletUserId,
    syncOrderIntoState,
  ]);

  // Fast, zero-lag polling for active waiting numbers (2s on Receiver, 4s background across all tabs so notifications always fire!)
  const waitingOrder =
    (selectedOrder && !['FINISHED', 'CANCELED', 'TIMEOUT', 'BANNED'].includes(selectedOrder.status)
      ? selectedOrder
      : activeOrders.find(
          (o) => !['FINISHED', 'CANCELED', 'TIMEOUT', 'BANNED'].includes(o.status) && o.sms.length === 0
        )) || null;

  useEffect(() => {
    if (!isOnline || !waitingOrder) {
      return;
    }

    let cancelled = false;
    let inFlight = false;
    const isForegroundReceiver = activeTab === 'numbers' && numbersViewMode === 'receiver';

    const pollNow = async () => {
      if (cancelled || inFlight || isDeviceOffline()) return;
      inFlight = true;
      try {
        await handleCheckOrder(waitingOrder.id, waitingOrder.provider || 'fivesim', waitingOrder.chargeToken);
      } finally {
        inFlight = false;
      }
    };

    void pollNow();
    const timer = window.setInterval(() => {
      void pollNow();
    }, isForegroundReceiver ? 2000 : 4000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    isOnline,
    activeTab,
    numbersViewMode,
    waitingOrder?.id,
    waitingOrder?.provider,
    waitingOrder?.status,
    waitingOrder?.chargeToken,
    handleCheckOrder,
  ]);

  const handlePickPlatformFromDrawer = useCallback(
    (p: PlatformFilter) => {
      const match = services.find((s) => s.id === p) || {
        id: p === 'all' ? 'other' : p,
        name: p === 'all' ? 'Other App' : p.charAt(0).toUpperCase() + p.slice(1),
      };
      setSelectedService(match);
      setAcquireError(null);
      setNumbersViewMode('setup');
      setActiveTab('numbers');
      void loadCountriesForService(match.id);
    },
    [services, loadCountriesForService]
  );

  const applyInboxSnapshot = useCallback(
    (address: string, nextMessages: EmailMessageSummary[], notifyNew = false) => {
      const normalized = address.toLowerCase();
      if (lastFetchedAddressRef.current !== normalized) {
        knownEmailMsgIdsRef.current = new Set(nextMessages.map((m) => m.id));
        lastFetchedAddressRef.current = normalized;
      } else if (notifyNew) {
        const newlyArrived = nextMessages.filter((m) => !knownEmailMsgIdsRef.current.has(m.id));
        if (newlyArrived.length > 0) {
          const newest = newlyArrived[0];
          const emailBrand = detectMessageBrand({
            senderName: newest.fromName,
            senderAddress: newest.fromAddress,
            subject: newest.subject,
            text: newest.intro,
          });
          showToast(
            newest.otp
              ? `New ${emailBrand.name} email · Code ${newest.otp}`
              : `New ${emailBrand.name} email: ${newest.subject}`
          );
          if (!notifiedEmailAlertIdsRef.current.has(newest.id)) {
            notifiedEmailAlertIdsRef.current.add(newest.id);
            pushRealtimeNotification({
              id: `email-${newest.id}`,
              kind: 'email',
              brandId: emailBrand.id,
              brandName: emailBrand.name,
              title: newest.otp
                ? `${emailBrand.name} Code`
                : `New ${emailBrand.name} Email`,
              body: newest.subject || cleanReadableMessageText(newest.intro) || `Received at ${address}`,
              code: newest.otp || null,
              actionLabel: 'Open Inbox',
              targetTab: 'home',
              emailMessageId: newest.id,
              swTag: `veribox-email-${newest.id}`,
              swUrl: '/',
            });
          }
        }
        for (const m of nextMessages) knownEmailMsgIdsRef.current.add(m.id);
      } else {
        for (const m of nextMessages) knownEmailMsgIdsRef.current.add(m.id);
      }
      setEmailMessages(nextMessages);
    },
    [showToast, pushRealtimeNotification]
  );

  const refreshEmailInbox = useCallback(
    async (accountOverride?: TempEmailAccount | null, silent = false) => {
      const target = accountOverride ?? activeEmail;
      if (!target) return;
      if (!isOnline || isDeviceOffline()) {
        if (!silent) {
          setLoadingEmailMessages(false);
        }
        return;
      }
      if (silent && inboxPollInFlightRef.current) return;
      inboxPollInFlightRef.current = true;
      if (!silent) {
        setLoadingEmailMessages(true);
        setEmailError(null);
      }
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {
          Authorization: `Bearer ${target.token}`,
          'x-email-provider': 'veribox',
          'x-email-address': target.address,
          'Cache-Control': 'no-cache',
        };
        if (sbToken) {
          headers['x-supabase-token'] = sbToken;
        }
        const res = await fetch('/api/email/messages', {
          cache: 'no-store',
          headers,
          signal: AbortSignal.timeout(10000),
        });

        const data = await parseJsonResponse<{
          messages?: EmailMessageSummary[];
          error?: string;
          warning?: string;
          code?: string;
        }>(res);
        if (!res.ok) {
          const codeSuffix = data.code ? ` [${data.code}]` : '';
          throw new Error(
            `HTTP ${res.status}${codeSuffix}: ${data.error || res.statusText || 'Could not load inbox emails'}`
          );
        }
        applyInboxSnapshot(target.address, data.messages || [], silent);
        setLastEmailCheckedAt(new Date().toISOString());
        setEmailError(data.warning ? `Sync warning: ${data.warning}` : null);
      } catch (err) {
        if (isOfflineNetworkError(err) || isDeviceOffline()) {
          if (!silent) {
            setEmailError(null);
          }
          return;
        }
        if (!silent) {
          const message =
            err instanceof Error ? err.message : 'Unable to sync inbox right now';
          setEmailError(message);
        }
      } finally {
        inboxPollInFlightRef.current = false;
        if (!silent) {
          setLoadingEmailMessages(false);
        }
      }
    },
    [isOnline, activeEmail, applyInboxSnapshot, getAuthAccessToken]
  );

  const handleGenerateCustomEmail = useCallback(async () => {
    if (generatingEmail) return;
    setGenerateEmailError(null);
    if (!isOnline || isDeviceOffline()) {
      const msg = 'You are offline — reconnect to generate a new email.';
      setGenerateEmailError(msg);
      showToast(msg);
      return;
    }
    const usedThisWeek = readWeeklyGenerateCount(walletUserId);
    setWeeklyGenerateUsed(usedThisWeek);
    if (!isOwnerAdmin && usedThisWeek >= FREE_WEEKLY_EMAIL_LIMIT) {
      const limitMsg = `Weekly free limit reached (${FREE_WEEKLY_EMAIL_LIMIT}/${FREE_WEEKLY_EMAIL_LIMIT} this week). Resets next week, or unlock Custom Email in Create.`;
      setGenerateEmailError(limitMsg);
      showToast(limitMsg);
      return;
    }

    setGeneratingEmail(true);
    setEmailError(null);
    try {
      const sbToken = await getAuthAccessToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sbToken) {
        headers['x-supabase-token'] = sbToken;
      }

      const res = await fetch('/api/email/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId: walletUserId,
          accountMode: 'personal',
        }),
        signal: AbortSignal.timeout(9000),
      });
      const data = await parseJsonResponse<
        TempEmailAccount & { error?: string; ownerUnlimited?: boolean }
      >(res);
      if (!res.ok || !data.address) {
        throw new Error(data.error || `Could not generate @${emailDomain} email`);
      }

      const unlimited = isOwnerAdmin || Boolean(data.ownerUnlimited);
      let remaining = FREE_WEEKLY_EMAIL_LIMIT;
      if (!unlimited) {
        const nextUsed = writeWeeklyGenerateCount(walletUserId, usedThisWeek + 1);
        setWeeklyGenerateUsed(nextUsed);
        remaining = Math.max(0, FREE_WEEKLY_EMAIL_LIMIT - nextUsed);
      }

      lastFetchedAddressRef.current = null;
      knownEmailMsgIdsRef.current = new Set();
      setActiveEmail(data);
      setSavedEmails((prev) =>
        [data, ...prev.filter((a) => a.address.toLowerCase() !== data.address.toLowerCase())].slice(
          0,
          20
        )
      );
      setSelectedEmailDetail(null);
      setEmailMessages([]);
      showToast(
        unlimited
          ? `Generated ${data.address} · Owner Unlimited`
          : `Generated ${data.address} · ${remaining}/${FREE_WEEKLY_EMAIL_LIMIT} free left this week`
      );
    } catch (err) {
      if (isOfflineNetworkError(err) || isDeviceOffline()) {
        showToast('You are offline — reconnect to generate a new email.');
      } else {
        const msg = err instanceof Error ? err.message : `Could not generate @${emailDomain} email`;
        setGenerateEmailError(msg);
        showToast(msg);
      }
    } finally {
      setGeneratingEmail(false);
    }
  }, [generatingEmail, isOnline, walletUserId, isOwnerAdmin, emailDomain, getAuthAccessToken, showToast]);

  const handleOpenEmailDetail = useCallback(
    async (id: string) => {
      if (!activeEmail) return;
      if (!isOnline || isDeviceOffline()) {
        showToast('You are offline — reconnect to open this email.');
        return;
      }
      setLoadingEmailDetail(true);
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {
          Authorization: `Bearer ${activeEmail.token}`,
          'x-email-provider': 'veribox',
          'x-email-address': activeEmail.address,
        };
        if (sbToken) {
          headers['x-supabase-token'] = sbToken;
        }
        const res = await fetch(`/api/email/messages/${encodeURIComponent(id)}`, {
          headers,
          signal: AbortSignal.timeout(8000),
        });
        const data = await parseJsonResponse<EmailMessageDetail & { error?: string }>(res);
        if (!res.ok || !data.id) {
          throw new Error(`HTTP ${res.status}: ${data.error || res.statusText || 'Could not load email'}`);
        }

        setSelectedEmailDetail(data);
        setEmailMessages((prev) => prev.map((m) => (m.id === id ? { ...m, seen: true } : m)));
        setEmailError(null);
      } catch (err) {
        if (isOfflineNetworkError(err) || isDeviceOffline()) {
          showToast('You are offline — reconnect to open this email.');
        } else {
          const msg = err instanceof Error ? err.message : 'Failed to open email';
          setEmailError(msg);
          showToast(msg);
        }
      } finally {
        setLoadingEmailDetail(false);
      }
    },
    [isOnline, activeEmail, getAuthAccessToken, showToast]
  );

  const handleDeleteEmailMessage = useCallback(
    async (id: string) => {
      if (!activeEmail) return;
      if (!isOnline || isDeviceOffline()) {
        showToast('You are offline — reconnect to delete messages.');
        return;
      }
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {
          Authorization: `Bearer ${activeEmail.token}`,
          'x-email-provider': 'veribox',
          'x-email-address': activeEmail.address,
        };
        if (sbToken) {
          headers['x-supabase-token'] = sbToken;
        }
        await fetch(`/api/email/messages/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers,
          signal: AbortSignal.timeout(6000),
        });
        setEmailMessages((prev) => prev.filter((m) => m.id !== id));
        setSelectedEmailDetail(null);
        showToast('Email deleted');
      } catch {
        showToast(isDeviceOffline() ? 'You are offline — reconnect to delete messages.' : 'Could not delete email');
      }
    },
    [isOnline, activeEmail, getAuthAccessToken, showToast]
  );

  const handleSendEmail = useCallback(
    async (payload: {
      fromAddress: string;
      toAddress: string;
      subject: string;
      text: string;
    }): Promise<{ ok: boolean; id?: string | null; error?: string }> => {
      if (!isOnline || isDeviceOffline()) {
        return {
          ok: false,
          error: 'You are offline — reconnect to send emails.',
        };
      }
      try {
        const sbToken = await getAuthAccessToken();
        const matchingAcct =
          activeEmail?.address.toLowerCase() === payload.fromAddress.toLowerCase()
            ? activeEmail
            : savedEmails.find(
                (e) => e.address.toLowerCase() === payload.fromAddress.toLowerCase()
              ) || null;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'x-email-address': payload.fromAddress,
        };
        if (matchingAcct?.token) {
          headers.Authorization = `Bearer ${matchingAcct.token}`;
        } else if (sbToken) {
          headers.Authorization = `Bearer ${sbToken}`;
        }
        if (sbToken) {
          headers['x-supabase-token'] = sbToken;
        }

        const res = await fetch('/api/email/send', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(12000),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          id?: string | null;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          return {
            ok: false,
            error: data.error || `HTTP ${res.status}: Failed to send email`,
          };
        }
        showToast(`Email sent to ${payload.toAddress}`);
        return { ok: true, id: data.id || null };
      } catch (err) {
        if (isOfflineNetworkError(err) || isDeviceOffline()) {
          return {
            ok: false,
            error: 'You are offline — reconnect to send emails.',
          };
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to send email',
        };
      }
    },
    [isOnline, activeEmail, savedEmails, getAuthAccessToken, showToast]
  );

  useEffect(() => {
    if (!isOnline || isDeviceOffline()) return;
    void loadServices();
    void loadLowestDeals();
    void (async () => {
      try {
        const res = await fetch('/api/email/domains');
        if (!res.ok) return;
        const data = await parseJsonResponse<{ domain?: string }>(res);
        if (data.domain && typeof data.domain === 'string') {
          const clean = data.domain.trim().toLowerCase().replace(/^@+/, '');
          if (clean) setEmailDomain(clean);
        }
      } catch {
        // Keep default configured domain
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Automatically activate live Numbers prices when owner unlocks Numbers while online
  useEffect(() => {
    if (!isOnline || isDeviceOffline() || numbersLock.locked) return;
    setAcquireError(null);
    void loadServices();
    void loadLowestDeals(true);
  }, [isOnline, numbersLock.locked, loadServices, loadLowestDeals]);

  const handleDeleteEmailAccount = useCallback(
    (address: string) => {
      const lower = address.toLowerCase();
      const target =
        savedEmails.find((e) => e.address.toLowerCase() === lower) ||
        (activeEmail?.address.toLowerCase() === lower ? activeEmail : null);

      if (target) {
        setDeletedEmails((prev) =>
          [target, ...prev.filter((d) => d.address.toLowerCase() !== lower)].slice(0, 25)
        );
        void fetch('/api/email/manage/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: target.address, token: target.token }),
        }).catch(() => undefined);
      }

      const remaining = savedEmails.filter((e) => e.address.toLowerCase() !== lower);
      setSavedEmails(remaining);

      if (activeEmail?.address.toLowerCase() === lower) {
        const nextActive = remaining[0] || null;
        lastFetchedAddressRef.current = null;
        knownEmailMsgIdsRef.current = new Set();
        setActiveEmail(nextActive);
        setSelectedEmailDetail(null);
        setEmailMessages([]);
        setEmailError(null);
      }

      showToast('Email deleted from Home · Recover anytime in Create with its password');
    },
    [savedEmails, activeEmail, showToast]
  );

  // Sync user's saved mailboxes when signed in (strictly scoped to authUser.id)
  useEffect(() => {
    if (!isOnline || !authUser || emailScopeId !== authUser.id) return;
    let active = true;
    void (async () => {
      try {
        const sbToken = await getAuthAccessToken();
        const headers: Record<string, string> = {};
        if (sbToken) {
          headers['x-supabase-token'] = sbToken;
        }
        const res = await fetch(`/api/email/list?userId=${encodeURIComponent(authUser.id)}`, {
          headers,
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok || !active) return;
        const data = await parseJsonResponse<{ accounts?: TempEmailAccount[] }>(res);
        if (!active || !Array.isArray(data.accounts) || data.accounts.length === 0) return;
        const serverList = data.accounts.filter((a) => isCustomDomainMailbox(a, emailDomain));
        if (serverList.length === 0) return;
        setSavedEmails((prev) => {
          const map = new Map<string, TempEmailAccount>();
          for (const item of prev) map.set(item.address.toLowerCase(), item);
          for (const srv of serverList) {
            const existing = map.get(srv.address.toLowerCase());
            map.set(srv.address.toLowerCase(), {
              ...srv,
              password: existing?.password || srv.password || '',
            });
          }
          return Array.from(map.values()).slice(0, 20);
        });
        setActiveEmail((prev) => prev || serverList[0]);
      } catch {
        // Non-blocking
      }
    })();
    return () => {
      active = false;
    };
  }, [isOnline, authUser, emailScopeId, emailDomain, getAuthAccessToken]);

  // Fetch inbox immediately when active email changes (only when online)
  useEffect(() => {
    if (!isOnline) return;
    if (activeEmail && lastFetchedAddressRef.current !== activeEmail.address.toLowerCase()) {
      knownEmailMsgIdsRef.current = new Set();
      void refreshEmailInbox(activeEmail, false);
    }
  }, [isOnline, activeEmail, refreshEmailInbox]);

  // 1. Supabase Realtime INSERT subscription filtered for the active mailbox (auto-reconnects cleanly & never blocks HTTPS sync)
  useEffect(() => {
    if (!isOnline || !autoRefresh || !activeEmail?.address || !authUser?.id) {
      setSupabaseRealtimeConnected(false);
      return;
    }

    const targetAddr = activeEmail.address.trim().toLowerCase();
    let cancelled = false;
    let cleanupChannel: (() => void) | null = null;
    let retryTimer: number | null = null;
    let retryCount = 0;

    const connectRealtime = async () => {
      const sb = await ensureSupabaseClient();
      if (cancelled || !sb) return;

      const accessToken = await syncSupabaseRealtimeAuth(sb);
      if (cancelled || !accessToken) {
        setSupabaseRealtimeConnected(false);
        return;
      }

      cleanupChannel?.();
      cleanupChannel = null;

      const channel = sb
        .channel(`inbox-realtime-${authUser.id}-${targetAddr}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'mailbox_messages',
            filter: `recipient_address=eq.${targetAddr}`,
          },
          (payload) => {
            if (cancelled) return;
            const row = payload.new as Record<string, unknown> | undefined;
            if (!row || !row.id) return;
            const rowId = String(row.id);
            if (rowId.startsWith('att_')) return;

            const rawBodyText = String(row.body_text || '').trim();
            const rawBodyHtml = String(row.body_html || '').trim();
            const fallbackBodyText = rawBodyText || cleanReadableMessageText(rawBodyHtml.replace(/<[^>]+>/g, ' '));

            const incomingMsg: EmailMessageSummary = {
              id: rowId,
              fromName: String(row.from_name || row.from_address || 'Unknown sender'),
              fromAddress: String(row.from_address || ''),
              subject: String(row.subject || '(No subject)'),
              intro: cleanReadableMessageText(fallbackBodyText).slice(0, 220),
              seen: Boolean(row.seen),
              createdAt: String(row.created_at || new Date().toISOString()),
              otp: row.otp ? String(row.otp) : null,
            };

            const nextList = [
              incomingMsg,
              ...emailMessagesRef.current.filter((m) => m.id !== rowId),
            ].slice(0, 50);
            applyInboxSnapshot(targetAddr, nextList, true);
            setLastEmailCheckedAt(new Date().toISOString());
          }
        )
        .subscribe((status) => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') {
            retryCount = 0;
            setSupabaseRealtimeConnected(true);
            return;
          }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setSupabaseRealtimeConnected(false);
            void sb.removeChannel(channel);
            // Immediately pull via HTTPS so incoming codes are never delayed if mobile WebSocket drops
            void refreshEmailInbox(activeEmail, true);
            if (!cancelled && retryCount < 3) {
              const delayMs = [5000, 12000, 25000][retryCount] ?? 25000;
              retryCount += 1;
              if (retryTimer !== null) window.clearTimeout(retryTimer);
              retryTimer = window.setTimeout(() => {
                if (!cancelled) void connectRealtime();
              }, delayMs);
            }
          }
        });

      cleanupChannel = () => {
        void sb.removeChannel(channel);
      };
    };

    void connectRealtime();

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      setSupabaseRealtimeConnected(false);
      cleanupChannel?.();
    };
  }, [autoRefresh, activeEmail?.address, authUser?.id, applyInboxSnapshot, refreshEmailInbox]);

  // 2. Real-time SSE stream for instant incoming emails on persistent local server
  useEffect(() => {
    const isLocalHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    if (!isOnline || !isLocalHost || !autoRefresh || activeTab !== 'home' || !activeEmail) {
      setEmailStreamConnected(false);
      return;
    }

    const params = new URLSearchParams({
      address: activeEmail.address,
      token: activeEmail.token,
    });
    const es = new EventSource(`/api/email/stream?${params.toString()}`);
    es.onopen = () => setEmailStreamConnected(true);
    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as {
          type?: string;
          messages?: EmailMessageSummary[];
        };
        if (Array.isArray(payload.messages)) {
          applyInboxSnapshot(
            activeEmail.address,
            payload.messages,
            payload.type === 'new_email'
          );
          setLastEmailCheckedAt(new Date().toISOString());
        }
      } catch {
        // Ignore malformed SSE event
      }
    };
    es.onerror = () => setEmailStreamConnected(false);

    return () => {
      es.close();
      setEmailStreamConnected(false);
    };
  }, [isOnline, autoRefresh, activeTab, activeEmail?.address, activeEmail?.token, applyInboxSnapshot]);

  // 3. Lightweight HTTPS live sync (2.5s on Home, 5s across other tabs so email notifications fire even while on Numbers/Profile)
  useEffect(() => {
    if (!isOnline || !autoRefresh || !activeEmail) return;
    if (lastFetchedAddressRef.current === activeEmail.address.toLowerCase()) {
      void refreshEmailInbox(activeEmail, true);
    }
    const timer = window.setInterval(
      () => {
        if (!isDeviceOffline()) {
          void refreshEmailInbox(activeEmail, true);
        }
      },
      activeTab === 'home' ? 2500 : 5000
    );

    const handleResume = () => {
      if (document.visibilityState === 'hidden' || isDeviceOffline()) return;
      void refreshEmailInbox(activeEmail, true);
    };

    window.addEventListener('focus', handleResume);
    window.addEventListener('pageshow', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('pageshow', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [isOnline, autoRefresh, activeTab, activeEmail, refreshEmailInbox]);

  const unreadEmailCount = emailMessages.filter((m) => !m.seen).length;
  const personalHasVisibleMedia = Boolean(
    customBackground &&
      (isOwnerAdmin || isWallpaperPaidActive) &&
      bgSourcePreference !== 'owner'
  );
  const ownerBroadcastHasMedia = Boolean(
    globalBgConfig?.enabled &&
      !allGlobalSlotsBroken &&
      globalBgConfig.slots.some((s) => Boolean(s && s.url && !s.mediaMissing)) &&
      !personalHasVisibleMedia
  );
  const isCustomBgActive = Boolean(
    resolvedActiveBg || personalHasVisibleMedia || ownerBroadcastHasMedia
  );
  const isSparkleActive = Boolean(isCustomBgActive || isDark);

  useEffect(() => {
    document.documentElement.dataset.customBg = isSparkleActive ? 'true' : 'false';
  }, [isSparkleActive]);

  useEffect(() => {
    const syncStandaloneClass = () => {
      const navStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone);
      const mediaStandalone = Boolean(
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
          window.matchMedia?.('(display-mode: fullscreen)')?.matches
      );
      document.documentElement.classList.toggle('vb-standalone', navStandalone || mediaStandalone);
    };
    syncStandaloneClass();
    const mqStandalone = window.matchMedia?.('(display-mode: standalone)');
    const mqFullscreen = window.matchMedia?.('(display-mode: fullscreen)');
    mqStandalone?.addEventListener?.('change', syncStandaloneClass);
    mqFullscreen?.addEventListener?.('change', syncStandaloneClass);
    return () => {
      mqStandalone?.removeEventListener?.('change', syncStandaloneClass);
      mqFullscreen?.removeEventListener?.('change', syncStandaloneClass);
    };
  }, []);

  // Smoothly dismiss the pre-React VeriBox logo splash screen once auth, personal cache, and active wallpaper first frame are ready
  useEffect(() => {
    if (splashDismissedRef.current) return;
    const dismissSplash = () => {
      if (splashDismissedRef.current) return;
      splashDismissedRef.current = true;
      const el = document.getElementById('veribox-boot-splash');
      if (!el) return;
      el.classList.add('is-fading');
      window.setTimeout(() => {
        el.remove();
      }, 300);
    };

    const forceTimer = window.setTimeout(dismissSplash, 400);

    const readyNow = Boolean(
      authHydrated && personalBgHydrated && (mediaVisualReady || !isCustomBgActive)
    );
    if (!readyNow) {
      return () => window.clearTimeout(forceTimer);
    }

    window.clearTimeout(forceTimer);
    dismissSplash();
    return undefined;
  }, [authHydrated, personalBgHydrated, mediaVisualReady, isCustomBgActive]);

  // Quietly pause & clear transient errors offline; re-sync wallet, numbers catalog, moderation, inbox, and admin when back online
  useEffect(() => {
    if (!isOnline) {
      setEmailError(null);
      setGenerateEmailError(null);
      setAcquireError(null);
      setAdminError(null);
      setAdminUsersError(null);
      setAdminTransfersError(null);
      setUserTransfersError(null);
      setAdminTestError(null);
      setLoadingEmailMessages(false);
      setCountriesLoading(false);
      setServicesLoading(false);
      setLowestDealsLoading(false);
      return;
    }
    void loadServices();
    void loadLowestDeals();
    void syncServerWalletBalance();
    void syncWallpaperSubscription();
    void syncBadgeSubscription();
    void checkModerationStatus();
    if (activeEmail) {
      void refreshEmailInbox(activeEmail, true);
    }
    if (isOwnerAdmin) {
      void fetchAdminDiagnostics(true);
    }
  }, [
    isOnline,
    loadServices,
    loadLowestDeals,
    syncServerWalletBalance,
    syncWallpaperSubscription,
    syncBadgeSubscription,
    checkModerationStatus,
    activeEmail,
    refreshEmailInbox,
    isOwnerAdmin,
    fetchAdminDiagnostics,
  ]);

  return (
    <>
    {/* Full-Screen Zero-Blink Background Layer (Paid Personal Media, Owner 20-Min Relay, or HD Obsidian-Gold Backdrop) */}
    <BackgroundLayer
      globalConfig={globalBgConfig}
      serverTimeOffsetMs={globalBgServerOffsetMs}
      personalBackground={customBackground}
      personalAllowed={Boolean(isOwnerAdmin || isWallpaperPaidActive)}
      preference={bgSourcePreference}
      isDark={isDark}
      blockOwnerBroadcast={Boolean(
        isWallpaperPaidActive && !isOwnerAdmin && bgSourcePreference !== 'owner'
      )}
      onResolvedBackgroundChange={setResolvedActiveBg}
      onGlobalSlotsBrokenChange={setAllGlobalSlotsBroken}
      onMediaVisualReady={() => setMediaVisualReady(true)}
    />

    <div
      data-custom-bg={isSparkleActive}
      className={`app-shell-viewport z-10 ${
        isSparkleActive
          ? 'bg-transparent text-[#FAF6EC]'
          : 'bg-[#FAF7F0] text-[#1A160D] dark:bg-[#0A0906] dark:text-[#FAF6EC]'
      }`}
    >
      <div className="relative z-10 flex flex-1 min-h-0 flex-col w-full overflow-hidden">
        {!isOverlayOpen && (
          <>
            <TopBar
              isAuthenticated={isAuthenticated}
              userEmail={authUser?.email ?? null}
              userName={
                (authUser?.user_metadata?.full_name as string | undefined) ||
                (authUser?.user_metadata?.name as string | undefined) ||
                null
              }
              avatarUrl={(authUser?.user_metadata?.avatar_url as string | undefined) || null}
              walletBalance={walletBalance}
              onOpenDrawer={() => setDrawerOpen(true)}
              onOpenDeposit={() => openDepositWithIntent()}
              onOpenProfile={() => {
                setProfileInitialSubTab('account');
                setActiveTab('profile');
                if (authUser) {
                  void fetchUserTransfers();
                }
                if (isOwnerAdmin) {
                  void fetchAdminDiagnostics(true);
                  void fetchAdminUsers();
                  void fetchAdminTransfers();
                  void fetchAndroidApkConfig();
                }
              }}
              onOpenAuth={() => openAuthModal()}
            />

            {!isBackgroundHidden && (
              <>
                <AndroidInstallBanner />
                <AndroidAutoInstallModal />
              </>
            )}

            {!isOnline && (
              <div className="mx-auto mt-2 w-full max-w-7xl px-3 sm:px-6">
                <div className="flex items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/35 bg-[#14120D]/90 px-3.5 py-2 text-xs font-bold text-[#F5D77A] shadow-sm backdrop-blur-md">
                  <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                  <span>You&apos;re offline — showing saved data until connection returns</span>
                </div>
              </div>
            )}

            {!isBackgroundHidden && (
              <PhoneNotificationAccessBanner
                userId={walletUserId}
                email={authUser?.email || activeEmail?.address || null}
                getAccessToken={getAuthAccessToken}
                onResult={(_granted, message) => {
                  showToast(message);
                }}
              />
            )}
          </>
        )}

      <CornerDrawer
        open={drawerOpen}
        isAuthenticated={isAuthenticated}
        userEmail={authUser?.email ?? null}
        userName={
          (authUser?.user_metadata?.full_name as string | undefined) ||
          (authUser?.user_metadata?.name as string | undefined) ||
          null
        }
        badgeColor={
          badgeState?.paidActive && badgeState.badgeColor
            ? badgeState.badgeColor
            : isOwnerAdmin
              ? 'gold'
              : accountBadgeColor || (isAccountVerified ? 'blue' : null)
        }
        activeTab={activeTab}
        activeEmailAddress={activeEmail?.address ?? null}
        walletBalance={walletBalance}
        numbersLocked={Boolean(numbersLock.locked)}
        isDark={isDark}
        onClose={() => setDrawerOpen(false)}
        onNavigate={(tab) => {
          if (tab === 'profile') {
            setProfileInitialSubTab('account');
            if (authUser) {
              void fetchUserTransfers();
            }
            if (isOwnerAdmin) {
              void fetchAdminDiagnostics(true);
              void fetchAdminUsers();
              void fetchAdminTransfers();
            }
          }
          setActiveTab(tab);
        }}
        onSelectPlatform={(p) =>
          requireAuth('Sign in to get a dedicated phone number', () =>
            handlePickPlatformFromDrawer(p)
          )
        }
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onOpenDeposit={() => openDepositWithIntent()}
        onOpenAuth={() => openAuthModal()}
        onSignOut={() => void handleSignOut()}
      />

      <AuthModal
        open={authModalOpen}
        actionReason={authActionReason}
        onClose={() => {
          pendingAuthActionRef.current = null;
          setAuthModalOpen(false);
          setAuthActionReason(null);
        }}
        onModerationBlocked={(lockout) => {
          if (lockout.email) {
            writeLastAuthEmail(lockout.email);
          }
          setModerationLockout(lockout);
          writeCachedModerationLockout(lockout);
          setAuthModalOpen(false);
          setAuthActionReason(null);
        }}
        onAuthSuccess={(user, msg) => {
          handledManualAuthRef.current = true;
          window.setTimeout(() => {
            handledManualAuthRef.current = false;
          }, 1500);
          setAuthUser(user);
          writeCachedAuthUser(user);
          if (user.email) {
            writeLastAuthEmail(user.email);
          }
          setAuthModalOpen(false);
          setAuthActionReason(null);
          showToast(msg);
          void checkModerationStatus(user.email || undefined);
          const pending = pendingAuthActionRef.current;
          pendingAuthActionRef.current = null;
          if (pending) {
            if (isOwnerAdminEmail(user.email, ownerAdminEmails)) {
              autoSwitchedAdminUserIdRef.current = user.id;
            }
            pending();
          }
        }}
      />

      <SecurityPasswordModal
        open={securityPasswordModalOpen}
        userEmail={authUser?.email || ''}
        isRecoveryMode={passwordRecoveryMode}
        getAuthToken={getAuthAccessToken}
        onSavingAuthSession={(saving) => {
          if (saving) {
            handledManualAuthRef.current = true;
            suppressTransientSignOutRef.current = true;
          } else {
            window.setTimeout(() => {
              handledManualAuthRef.current = false;
              suppressTransientSignOutRef.current = false;
            }, 1800);
          }
        }}
        onDismiss={() => {
          setPasswordRecoveryMode(false);
          if (authUser?.id) {
            setSecurityPasswordDismissedUid(authUser.id);
          }
        }}
        onSuccess={(message, updatedUser) => {
          setPasswordRecoveryMode(false);
          const resolvedUid = updatedUser?.id || authUser?.id;
          if (resolvedUid) {
            setSecurityPasswordDismissedUid(resolvedUid);
          }
          if (updatedUser) {
            setAuthUser(updatedUser);
            writeCachedAuthUser(updatedUser);
          } else if (authUser) {
            const patchedUser: SupabaseUser = {
              ...authUser,
              user_metadata: {
                ...(authUser.user_metadata || {}),
                has_app_password: true,
              },
            };
            setAuthUser(patchedUser);
            writeCachedAuthUser(patchedUser);
          }
          showToast(message);
        }}
      />

      <DepositModal
        open={depositModalOpen}
        walletBalance={walletBalance}
        walletUserId={walletUserId}
        userEmail={authUser?.email || activeEmail?.address || null}
        suggestedAmount={depositSuggestedAmount}
        unlockIntentLabel={depositIntentLabel}
        onClose={() => {
          setDepositModalOpen(false);
          setDepositSuggestedAmount(null);
          setDepositIntentLabel(null);
        }}
        onCreditSuccess={(creditedAmount, message, serverBalance) => {
          if (typeof serverBalance === 'number') {
            setWalletBalance(serverBalance);
          } else {
            setWalletBalance((prev) => prev + creditedAmount);
          }
          showToast(message);
          void fetchUserTransfers();
          if (isOwnerAdmin) {
            void fetchAdminTransfers();
          }
        }}
      />

      <RealtimeNotificationCenter
        items={realtimeAlerts}
        onDismiss={(item) => {
          if (item.versionKey) {
            markUpdateVersionKeySeen(item.versionKey);
          }
          setRealtimeAlerts((prev) => prev.filter((x) => x.id !== item.id));
        }}
        onAction={(item) => {
          setRealtimeAlerts((prev) => prev.filter((x) => x.id !== item.id));
          if (item.kind === 'update') {
            void applyAppUpgradeReload(item.versionKey);
            return;
          }
          if (item.targetTab === 'numbers') {
            if (item.orderId) setSelectedOrderId(item.orderId);
            setNumbersViewMode('receiver');
            setActiveTab('numbers');
          } else if (item.targetTab === 'home') {
            setActiveTab('home');
          } else if (item.targetTab === 'profile') {
            setActiveTab('profile');
          }
        }}
        onCopyCode={(code) => {
          void handleCopyText(code, 'Verification code');
        }}
      />

      {toast && (
        <div
          role="status"
          className="fixed left-1/2 top-16 z-40 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border border-[#D4AF37]/40 bg-[#1A160D] px-4 py-2 text-center text-xs font-bold text-[#F5D77A] shadow-xl whitespace-normal break-words"
        >
          {toast}
        </div>
      )}

      {pendingAppealVerifyToken ? (
        <main className={isBackgroundHidden ? 'hidden' : 'app-scroll-region mx-auto flex-1 min-h-0 w-full max-w-lg px-4 py-10'}>
          <div className="w-full rounded-3xl border border-[#D4AF37]/40 bg-white p-6 shadow-2xl space-y-4 dark:bg-[#14120D]">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                {appealVerifyResult ? (
                  <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                ) : (
                  <ShieldAlert className="h-6 w-6" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#8A6208] dark:text-[#F5D77A]">
                  VeriBox Appeal Email Verification
                </p>
                <h1 className="mt-0.5 font-display text-lg font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  {appealVerifyResult
                    ? 'Email Confirmed in Browser'
                    : 'Confirm Your Account Appeal'}
                </h1>
              </div>
            </div>

            {appealVerifyError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs font-medium text-rose-700 dark:text-rose-200">
                {appealVerifyError}
              </div>
            )}

            {appealVerifyResult ? (
              <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs text-emerald-800 dark:text-emerald-200">
                <p className="font-bold">
                  {appealVerifyResult.message}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    Email: <strong className="font-mono">{appealVerifyResult.appeal.submittedEmail}</strong>
                    {' · '}
                    Review Window: <strong>{appealVerifyResult.appeal.reviewWaitHours}h</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleDismissAppealVerifyScreen}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-4 py-2 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                >
                  <span>Return to VeriBox App</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-[#4A4231] dark:text-[#D5CCB8]">
                  Tap the confirmation button below to verify your email ownership in this browser. Once confirmed, return to your VeriBox app where your live AI verification timer will begin counting down.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={appealVerifyBusy}
                    onClick={() => void handleConfirmAppealLink()}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
                  >
                    {appealVerifyBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>{appealVerifyBusy ? 'Confirming Email...' : 'Confirm Email in Browser'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissAppealVerifyScreen}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#D4AF37]/30 px-3.5 py-2 text-xs font-bold text-[#6E6552] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#D5CCB8]"
                  >
                    Back to App
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      ) : moderationLockout?.blocked && moderationLockout.status !== 'restricted' && !isOwnerAdmin ? (
        <BanLockoutModal
          lockout={moderationLockout}
          isAuthenticated={isAuthenticated}
          defaultEmail={authUser?.email ?? readLastAuthEmail()}
          onAppealUpdated={(updatedAppeal, unlocked) => {
            if (unlocked) {
              setModerationLockout(null);
              writeCachedModerationLockout(null);
              showToast('Your account has been verified and restored!');
              void checkModerationStatus();
              return;
            }
            setModerationLockout((prev) => {
              if (!prev) return prev;
              const next = { ...prev, appeal: updatedAppeal };
              writeCachedModerationLockout(next);
              return next;
            });
          }}
          onRefreshStatus={() => checkModerationStatus()}
          onSignOut={handleSignOut}
          onSwitchAccount={() =>
            openAuthModal('Sign in with another active VeriBox account')
          }
        />
      ) : (
        <>
          {moderationLockout?.blocked && moderationLockout.status === 'restricted' && !isOwnerAdmin && !isBackgroundHidden && (
            <div className="mx-auto mt-3 w-full max-w-7xl px-3 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/50 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                  <span>
                    Your account is currently restricted: {moderationLockout.reason || 'Purchases and email actions are paused by the owner.'}
                  </span>
                </div>
              </div>
            </div>
          )}

      <main className={isBackgroundHidden ? 'hidden' : 'app-scroll-region mx-auto flex-1 min-h-0 w-full max-w-7xl px-3 pb-4 pt-3 sm:px-6 sm:pt-5'}>
        {activeTab === 'home' && (
          <HomeEmailTab
            isOnline={isOnline}
            emailDomain={emailDomain}
            isOwnerAdmin={isOwnerAdmin}
            numbersLocked={Boolean(numbersLock.locked)}
            activeEmail={activeEmail}
            savedEmails={savedEmails}
            messages={emailMessages}
            selectedMessage={selectedEmailDetail}
            loadingMessages={loadingEmailMessages}
            loadingDetail={loadingEmailDetail}
            generatingEmail={generatingEmail}
            emailStreamConnected={emailStreamConnected || supabaseRealtimeConnected}
            lastCheckedAt={lastEmailCheckedAt}
            dailyGenerateUsed={weeklyGenerateUsed}
            dailyGenerateLimit={FREE_WEEKLY_EMAIL_LIMIT}
            emailError={emailError}
            generateError={generateEmailError}
            countdown={countdown}
            autoRefresh={autoRefresh}
            onGenerateEmail={() =>
              requireAuth(`Sign in to generate a live @${emailDomain} email`, () => {
                void handleGenerateCustomEmail();
              })
            }
            onGoToCreate={() =>
              requireAuth(`Sign in to create an @${emailDomain} email`, () =>
                setActiveTab('create')
              )
            }
            onGoToNumbers={() => setActiveTab('numbers')}
            onSelectAccount={(acct) =>
              requireAuth('Sign in to switch email accounts', () => {
                setActiveEmail(acct);
                setSelectedEmailDetail(null);
                showToast(`Switched to ${acct.address}`);
              })
            }
            onDeleteAccount={(address) =>
              requireAuth('Sign in to manage email addresses', () => {
                handleDeleteEmailAccount(address);
              })
            }
            onRefreshInbox={() =>
              requireAuth('Sign in to check your email inbox', () => {
                void refreshEmailInbox(activeEmail, false);
              })
            }
            onOpenMessage={(id) =>
              requireAuth('Sign in to read inbox messages', () => {
                void handleOpenEmailDetail(id);
              })
            }
            onCloseMessage={() => setSelectedEmailDetail(null)}
            onDeleteMessage={(id) =>
              requireAuth('Sign in to manage inbox messages', () => {
                void handleDeleteEmailMessage(id);
              })
            }
            onSendEmail={(payload) => {
              if (!isAuthenticated) {
                openAuthModal('Sign in to send emails from VeriBox');
                return Promise.resolve({ ok: false, error: 'Sign in required' });
              }
              return handleSendEmail(payload);
            }}
            onCopyText={handleCopyText}
          />
        )}

        {activeTab === 'create' && (
          <CreateEmailTab
            emailDomain={emailDomain}
            isOwnerAdmin={isOwnerAdmin}
            isAuthenticated={isAuthenticated}
            emailPassUnlocked={isEmailPassUnlocked}
            emailPassDaysLeft={emailPassDaysLeft}
            emailPassExpired={Boolean(emailPassSub?.expired)}
            onOpenEmailPass={() => {
              void syncEmailPassSubscription();
              setEmailPassModalOpen(true);
            }}
            onRequireAuth={(reason) =>
              openAuthModal(reason || 'Sign in to create an email', () => setActiveTab('create'))
            }
            walletBalance={walletBalance}
            walletUserId={walletUserId}
            onWalletBalanceChange={setWalletBalance}
            onOpenDeposit={() => openDepositWithIntent()}
            savedEmails={savedEmails}
            deletedEmails={deletedEmails}
            onComplete={(newAccount) => {
              setDeletedEmails((prev) =>
                prev.filter((d) => d.address.toLowerCase() !== newAccount.address.toLowerCase())
              );
              setActiveEmail(newAccount);
              setSavedEmails((prev) =>
                [newAccount, ...prev.filter((a) => a.address !== newAccount.address)].slice(0, 12)
              );
              setSelectedEmailDetail(null);
              setEmailMessages([]);
              setActiveTab('home');
              void fetchUserTransfers();
              if (isOwnerAdmin) {
                void fetchAdminTransfers();
              }
            }}
            onSelectExisting={(acct) => {
              lastFetchedAddressRef.current = null;
              setDeletedEmails((prev) =>
                prev.filter((d) => d.address.toLowerCase() !== acct.address.toLowerCase())
              );
              setSavedEmails((prev) =>
                [acct, ...prev.filter((a) => a.address.toLowerCase() !== acct.address.toLowerCase())].slice(
                  0,
                  12
                )
              );
              setActiveEmail(acct);
              setSelectedEmailDetail(null);
              setActiveTab('home');
            }}
            onCancel={() => setActiveTab('home')}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'numbers' && (
          <SmsTab
            fiveSimConfigured={fiveSimConfigured}
            grizzlyConfigured={grizzlyConfigured}
            isOnline={isOnline}
            numbersLocked={Boolean(numbersLock.locked)}
            numbersLockMessage={numbersLock.message}
            services={services}
            selectedService={selectedService}
            servicesLoading={servicesLoading}
            countries={countries}
            selectedCountry={selectedCountry}
            selectedProviderQuote={selectedProviderQuote}
            countriesLoading={countriesLoading}
            lowestDeals={lowestDeals}
            lowestDealsLoading={lowestDealsLoading}
            quantity={quantity}
            walletBalance={walletBalance}
            reservedBalance={effectiveReservedBalance}
            activeOrders={activeOrders}
            selectedOrder={selectedOrder}
            acquiring={acquiring}
            acquireError={acquireError}
            streamConnected={streamConnected}
            numberHistory={numberHistory}
            viewMode={numbersViewMode}
            onChangeViewMode={(mode) => setNumbersViewMode(mode)}
            onSelectService={(svc) =>
              requireAuth(`Sign in to get a ${svc.name} phone number`, () => {
                setSelectedService(svc);
                setAcquireError(null);
                void loadCountriesForService(svc.id, false);
              })
            }
            onSelectCountry={(c) => {
              setSelectedCountry(c);
              setSelectedProviderQuote(pickBestProviderForCountry(c));
              setAcquireError(null);
            }}
            onSelectProviderQuote={(quote) => {
              setSelectedProviderQuote(quote);
              setAcquireError(null);
            }}
            onSelectLowestDeal={(deal) => {
              if (numbersLock.locked) {
                const lockMsg = numbersLock.message || 'Number not available right now.';
                setAcquireError(lockMsg);
                showToast(lockMsg);
                return;
              }
              requireAuth(
                `Sign in to get a ${deal.serviceName} number (${deal.country})`,
                () => {
                  const svcMatch = services.find((s) => s.id === deal.serviceId) || {
                    id: deal.serviceId,
                    name: deal.serviceName,
                    popular: true,
                  };
                  setSelectedService(svcMatch);
                  setAcquireError(null);
                  void loadCountriesForService(deal.serviceId, false, deal.slug, deal.provider);
                }
              );
            }}
            onRefreshLowestDeals={() => void loadLowestDeals(true)}
            onRefreshCountries={() => {
              if (selectedService) {
                void loadCountriesForService(selectedService.id, true);
              }
            }}
            onChangeQuantity={(qty) => setQuantity(qty)}
            onOpenDeposit={() => openDepositWithIntent()}
            onAcquireNumbers={() =>
              requireAuth('Sign in to acquire dedicated phone numbers', () => {
                void handleAcquireNumbers();
              })
            }
            onLockedTap={(msg) => {
              setAcquireError(msg);
              showToast(msg);
            }}
            onSelectOrder={(ord) => setSelectedOrderId(ord.id)}
            onCheckOrder={(id) => void handleCheckOrder(id)}
            onCancelOrder={(id) => void handleCancelOrder(id)}
            onSwapNumber={(ord) =>
              requireAuth('Sign in to swap to a fresh phone number', () => {
                void handleSwapNumber(ord);
              })
            }
            onFinishOrder={(id) => void handleFinishOrder(id)}
            onReuseFromHistory={handleReuseFromHistory}
            onDeleteFromHistory={handleDeleteFromHistory}
            onCopyText={handleCopyText}
          />
        )}

        {activeTab === 'images' && (
          <ImageGenTab
            isOwnerAdmin={isOwnerAdmin}
            isAuthenticated={isAuthenticated}
            getAuthToken={getAuthAccessToken}
            onModerationBlocked={(status, payload) => {
              handleModerationHttpFailure(status, payload);
            }}
            onRequireAuth={(reason) =>
              openAuthModal(reason || 'Sign in to generate free AI images')
            }
            onCopyText={(val, label) => void handleCopyText(val, label)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileTab
            isAuthenticated={isAuthenticated}
            isAccountVerified={Boolean(
              isAccountVerified || (badgeState?.active && badgeState?.badgeColor)
            )}
            badgeColor={
              badgeState?.paidActive && badgeState.badgeColor
                ? badgeState.badgeColor
                : isOwnerAdmin
                  ? 'gold'
                  : badgeState?.active && badgeState.badgeColor
                    ? badgeState.badgeColor
                    : accountBadgeColor || (isAccountVerified ? 'blue' : null)
            }
            badgeSubscription={badgeState?.paidActive ? badgeState.subscription ?? null : null}
            onOpenBadgeModal={() => {
              void syncBadgeSubscription();
              setBadgeModalOpen(true);
            }}
            isOwnerAdmin={isOwnerAdmin}
            ownerEmail={authUser?.email || ownerAdminEmails[0] || 'preciousddkid@gmail.com'}
            emailDomain={emailDomain}
            initialSubTab={profileInitialSubTab}
            userEmail={authUser?.email ?? null}
            userName={
              (authUser?.user_metadata?.full_name as string | undefined) ||
              (authUser?.user_metadata?.name as string | undefined) ||
              null
            }
            avatarUrl={(authUser?.user_metadata?.avatar_url as string | undefined) || null}
            activeEmail={activeEmail}
            savedEmails={savedEmails}
            savedNumbers={savedNumbers}
            otpHistory={otpHistory}
            autoRefresh={autoRefresh}
            isDark={isDark}
            walletBalance={walletBalance}
            transfers={userTransfers}
            transfersLoading={userTransfersLoading}
            transfersError={userTransfersError}
            adminDiagnostics={isOwnerAdmin ? adminDiagnostics : null}
            adminLoading={adminLoading}
            adminError={adminError}
            adminUsers={isOwnerAdmin ? adminUsers : []}
            strictBans={isOwnerAdmin ? strictBans : []}
            banningVisitor={banningVisitor}
            adminUsersLoading={adminUsersLoading}
            adminUsersError={adminUsersError}
            moderatingUserId={moderatingUserId}
            adminTransfers={isOwnerAdmin ? adminTransfers : []}
            adminTransfersLoading={adminTransfersLoading}
            adminTransfersError={adminTransfersError}
            testingInbound={testingInbound}
            adminTestResult={isOwnerAdmin ? adminTestResult : null}
            adminTestError={isOwnerAdmin ? adminTestError : null}
            aiBrainReport={isOwnerAdmin ? aiBrainReport : null}
            aiBrainLoading={aiBrainLoading}
            aiReviewWaitHours={aiReviewWaitHours}
            onCreateEmail={() =>
              requireAuth('Sign in to create an email', () => setActiveTab('create'))
            }
            onSelectEmail={(acct) => {
              setActiveEmail(acct);
              setSelectedEmailDetail(null);
              setActiveTab('home');
            }}
            onOpenSmsNumber={(entry) => {
              const matched = numberHistory.find((h) => h.digits === entry.digits);
              if (matched) {
                handleReuseFromHistory(matched);
              } else {
                setNumbersViewMode('setup');
              }
              setActiveTab('numbers');
            }}
            onRemoveSavedNumber={(digits) => {
              setSavedNumbers((prev) => prev.filter((n) => n.digits !== digits));
              showToast('Number removed');
            }}
            onToggleAutoRefresh={() => setAutoRefresh((prev) => !prev)}
            onToggleTheme={() => setIsDark((prev) => !prev)}
            onClearHistory={() => {
              setOtpHistory([]);
              showToast('OTP history cleared');
            }}
            onCopyText={(val, label) => void handleCopyText(val, label)}
            onOpenAuth={() => openAuthModal()}
            onSignOut={() => void handleSignOut()}
            onBackToHome={() => setActiveTab('home')}
            onRefreshTransfers={() => void fetchUserTransfers()}
            onSendTransfer={handleSendP2pTransfer}
            onOpenDeposit={() => openDepositWithIntent()}
            onRefreshAdmin={
              isOwnerAdmin
                ? () => {
                    void fetchAdminDiagnostics(false);
                    void fetchAdminUsers();
                    void fetchAdminTransfers();
                  }
                : undefined
            }
            onRefreshAdminUsers={isOwnerAdmin ? () => void fetchAdminUsers() : undefined}
            onModerateUser={
              isOwnerAdmin
                ? (userId, action, options) => void handleModerateUser(userId, action, options)
                : undefined
            }
            onBanVisitor={isOwnerAdmin ? handleBanVisitor : undefined}
            onRemoveStrictBan={isOwnerAdmin ? (id) => void handleRemoveStrictBan(id) : undefined}
            onRefreshAdminTransfers={isOwnerAdmin ? () => void fetchAdminTransfers() : undefined}
            onClearAdminAlerts={isOwnerAdmin ? () => void clearAdminAlerts() : undefined}
            onTestInbound={
              isOwnerAdmin ? (addr) => void handleTestInboundPipeline(addr) : undefined
            }
            onSendEmail={isOwnerAdmin ? handleSendEmail : undefined}
            onRunAiBrainScan={isOwnerAdmin ? handleRunAiBrainScan : undefined}
            onRegenerateUserBanScript={isOwnerAdmin ? handleRegenerateUserBanScript : undefined}
            onSaveAiWaitHours={isOwnerAdmin ? handleSaveAiWaitHours : undefined}
            onDecideAppeal={isOwnerAdmin ? handleDecideAppeal : undefined}
            onGrantUserCoins={isOwnerAdmin ? handleOwnerGrantCoins : undefined}
            androidApkConfig={isOwnerAdmin ? androidApkConfig : undefined}
            onSaveAndroidApkConfig={isOwnerAdmin ? handleSaveAndroidApkConfig : undefined}
            onPublishAppRelease={isOwnerAdmin ? handlePublishAppRelease : undefined}
            customBackground={customBackground}
            onSaveCustomBackground={handleSaveCustomBackground}
            globalBgConfig={globalBgConfig}
            globalBgServerOffsetMs={globalBgServerOffsetMs}
            bgSourcePreference={bgSourcePreference}
            onChangeBgSourcePreference={handleChangeBgSourcePreference}
            onUploadGlobalBgSlot={isOwnerAdmin ? handleUploadGlobalBgSlot : undefined}
            onSaveGlobalBgConfig={isOwnerAdmin ? handleSaveGlobalBgConfig : undefined}
            onDeleteGlobalBgSlot={isOwnerAdmin ? handleDeleteGlobalBgSlot : undefined}
            numbersLock={numbersLock}
            onSaveNumbersLock={isOwnerAdmin ? handleSaveNumbersLock : undefined}
            walletUserId={walletUserId}
            wallpaperSub={wallpaperSub}
            isWallpaperPaidActive={isWallpaperPaidActive}
            wallpaperPickerRequestToken={wallpaperPickerRequestToken}
            onOpenWallpaperPaywall={(opts) => {
              setWallpaperModalInitialTier(opts?.initialPlanTier);
              pendingPickerAfterPayRef.current = Boolean(opts?.openPickerAfterPay);
              void syncWallpaperSubscription();
              setWallpaperModalOpen(true);
            }}
            onShowToast={showToast}
          />
        )}
      </main>

      {!isBackgroundHidden && (
        <BottomNav
          activeTab={activeTab}
          unreadEmailCount={unreadEmailCount}
          numbersLocked={Boolean(numbersLock.locked)}
          onChange={(tab) => {
            if (tab === 'profile') {
              setProfileInitialSubTab('account');
              if (authUser) {
                void fetchUserTransfers();
              }
              if (isOwnerAdmin) {
                void fetchAdminDiagnostics(true);
                void fetchAdminUsers();
                void fetchAdminTransfers();
                void fetchAndroidApkConfig();
              }
            }
            setActiveTab(tab);
          }}
        />
      )}
        </>
      )}
      </div>
    </div>

    <WallpaperSubscriptionModal
      open={wallpaperModalOpen}
      isAuthenticated={isAuthenticated}
      isOwnerAdmin={isOwnerAdmin}
      walletBalance={walletBalance}
      subscriptionState={wallpaperSub}
      initialPlanTier={wallpaperModalInitialTier}
      expiredNotice={Boolean(wallpaperSub?.expired)}
      onClose={() => {
        pendingPickerAfterPayRef.current = false;
        setWallpaperModalOpen(false);
      }}
      onRequireAuth={(reason, resumeAfterAuth) => {
        setWallpaperModalOpen(false);
        requireAuth(reason, () => {
          resumeAfterAuth();
          setWallpaperModalOpen(true);
        });
      }}
      onOpenTopUp={(suggestedAmount, hintLabel) => {
        setWallpaperModalOpen(false);
        openDepositWithIntent(suggestedAmount, hintLabel);
      }}
      onSubscriptionActivated={(nextState, newWalletBalance, openPickerImmediately) => {
        applyWallpaperSubPayload(nextState);
        handleChangeBgSourcePreference('personal');
        if (typeof newWalletBalance === 'number') {
          setWalletBalance(newWalletBalance);
        }
        void fetchUserTransfers();
        setWallpaperModalOpen(false);
        const shouldOpenPicker = openPickerImmediately || pendingPickerAfterPayRef.current;
        pendingPickerAfterPayRef.current = false;
        if (shouldOpenPicker) {
          setWallpaperPickerRequestToken((prev) => prev + 1);
        }
      }}
      onUploadNow={() => {
        setWallpaperModalOpen(false);
        pendingPickerAfterPayRef.current = false;
        setActiveTab('profile');
        setProfileInitialSubTab('account');
        setWallpaperPickerRequestToken((prev) => prev + 1);
      }}
      onShowToast={showToast}
    />

    <VerifiedBadgeModal
      open={badgeModalOpen}
      isAuthenticated={isAuthenticated}
      walletBalance={walletBalance}
      userEmail={authUser?.email ?? null}
      userName={
        (authUser?.user_metadata?.full_name as string | undefined) ||
        (authUser?.user_metadata?.name as string | undefined) ||
        null
      }
      userAvatar={(authUser?.user_metadata?.avatar_url as string | undefined) || null}
      badgeState={badgeState}
      onClose={() => setBadgeModalOpen(false)}
      onRequireAuth={(reason, resumeAfterAuth) => {
        setBadgeModalOpen(false);
        requireAuth(reason, () => {
          resumeAfterAuth();
          setBadgeModalOpen(true);
        });
      }}
      onOpenTopUp={(suggestedAmount, hintLabel) => {
        setBadgeModalOpen(false);
        openDepositWithIntent(suggestedAmount, hintLabel);
      }}
      onBadgeActivated={(nextState, newWalletBalance) => {
        applyBadgeStatePayload(nextState);
        if (typeof newWalletBalance === 'number') {
          setWalletBalance(newWalletBalance);
        }
        void fetchUserTransfers();
        void checkModerationStatus();
        setBadgeModalOpen(false);
      }}
      onShowToast={showToast}
    />
    <EmailSubscriptionModal
      open={emailPassModalOpen}
      isAuthenticated={isAuthenticated}
      isOwnerAdmin={isOwnerAdmin}
      walletBalance={walletBalance}
      subscriptionState={emailPassSub}
      expiredNotice={Boolean(emailPassSub?.expired)}
      onClose={() => setEmailPassModalOpen(false)}
      onRequireAuth={(reason, resumeAfterAuth) => {
        setEmailPassModalOpen(false);
        requireAuth(reason, () => {
          resumeAfterAuth();
          setEmailPassModalOpen(true);
        });
      }}
      onOpenTopUp={(suggestedAmount, hintLabel) => {
        setEmailPassModalOpen(false);
        openDepositWithIntent(suggestedAmount, hintLabel);
      }}
      onSubscriptionActivated={(nextState, newWalletBalance) => {
        applyEmailPassSubPayload(nextState);
        if (typeof newWalletBalance === 'number') {
          setWalletBalance(newWalletBalance);
        }
        void fetchUserTransfers();
        setEmailPassModalOpen(false);
        setActiveTab('create');
      }}
      onStartCreating={() => {
        setEmailPassModalOpen(false);
        setActiveTab('create');
      }}
      onShowToast={showToast}
    />
    </>
  );
}
