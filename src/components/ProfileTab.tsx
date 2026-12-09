import { useEffect, useMemo, useState, useRef, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Ban,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Eye,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MailPlus,
  MessageSquareText,
  Minus,
  Moon,
  PauseCircle,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  User,
  UserCheck,
  Video,
  Upload,
  Wallet,
  XCircle,
} from 'lucide-react';
import { detectMessageBrand } from '../utils/detectMessageBrand';
import { AppLogo } from './AppLogo';
import type {
  AdminAiBrainReport,
  AdminDiagnosticsResponse,
  AdminInboundTestResult,
  AdminManagedUser,
  AdminTransferRecord,
  CopiedOtpRecord,
  GlobalBackgroundConfig,
  NumbersLockConfig,
  PhoneNumberEntry,
  StrictBanEntry,
  TempEmailAccount,
  UserModerationAction,
  UserModerationStatus,
  VerifiedBadgeColor,
  VerifiedBadgeSubscriptionRecord,
  WallpaperPlanTier,
  WallpaperSubscriptionState,
  WalletTransferRecord,
} from '../types';
import { formatCompactNaira } from '../utils/formatNaira';
import { formatRelativeTime } from '../utils/clipboard';
import {
  clearStoredCustomBackground,
  saveCustomBackgroundFile,
  type CustomBackgroundState,
} from '../utils/customBackgroundStorage';
import {
  getActiveGlobalSlotIndex,
  type BackgroundSourcePreference,
} from './BackgroundLayer';
import { PWAInstallButton } from './PWAInstallButton';
import { VerifiedBadge } from './VerifiedBadge';

export type ProfileSubTab = 'account' | 'transfers' | 'admin';

interface ProfileTabProps {
  isAuthenticated: boolean;
  isAccountVerified?: boolean;
  badgeColor?: VerifiedBadgeColor | null;
  badgeSubscription?: VerifiedBadgeSubscriptionRecord | null;
  onOpenBadgeModal?: () => void;
  isOwnerAdmin?: boolean;
  ownerEmail?: string;
  emailDomain?: string;
  initialSubTab?: ProfileSubTab;
  userEmail?: string | null;
  userName?: string | null;
  avatarUrl?: string | null;
  customBackground?: CustomBackgroundState | null;
  onSaveCustomBackground?: (bg: CustomBackgroundState | null) => void;
  globalBgConfig?: GlobalBackgroundConfig | null;
  globalBgServerOffsetMs?: number;
  bgSourcePreference?: BackgroundSourcePreference;
  onChangeBgSourcePreference?: (pref: BackgroundSourcePreference) => void;
  onUploadGlobalBgSlot?: (
    slot: 0 | 1 | 2,
    file: File,
    onProgress?: (percent: number) => void
  ) => Promise<{ ok: boolean; error?: string }>;
  onSaveGlobalBgConfig?: (payload: {
    enabled?: boolean;
    intervalMinutes?: number;
    resetRelay?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteGlobalBgSlot?: (slot: 0 | 1 | 2) => Promise<{ ok: boolean; error?: string }>;
  numbersLock?: NumbersLockConfig | null;
  onSaveNumbersLock?: (payload: {
    locked: boolean;
    message?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  walletUserId?: string;
  wallpaperSub?: WallpaperSubscriptionState | null;
  isWallpaperPaidActive?: boolean;
  wallpaperPickerRequestToken?: number;
  onOpenWallpaperPaywall?: (options?: {
    initialPlanTier?: WallpaperPlanTier;
    openPickerAfterPay?: boolean;
  }) => void;
  onShowToast?: (msg: string) => void;
  activeEmail: TempEmailAccount | null;
  savedEmails: TempEmailAccount[];
  savedNumbers: PhoneNumberEntry[];
  otpHistory: CopiedOtpRecord[];
  autoRefresh: boolean;
  isDark: boolean;
  walletBalance?: number;
  transfers?: WalletTransferRecord[];
  transfersLoading?: boolean;
  transfersError?: string | null;
  // Owner-only props (empty/undefined for non-owners)
  adminDiagnostics?: AdminDiagnosticsResponse | null;
  adminLoading?: boolean;
  adminError?: string | null;
  adminUsers?: AdminManagedUser[];
  strictBans?: StrictBanEntry[];
  banningVisitor?: boolean;
  adminUsersLoading?: boolean;
  adminUsersError?: string | null;
  moderatingUserId?: string | null;
  adminTransfers?: AdminTransferRecord[];
  adminTransfersLoading?: boolean;
  adminTransfersError?: string | null;
  testingInbound?: boolean;
  adminTestResult?: AdminInboundTestResult | null;
  adminTestError?: string | null;
  aiBrainReport?: AdminAiBrainReport | null;
  aiBrainLoading?: boolean;
  aiReviewWaitHours?: number;
  onCreateEmail: () => void;
  onSelectEmail: (account: TempEmailAccount) => void;
  onOpenSmsNumber: (entry: PhoneNumberEntry) => void;
  onRemoveSavedNumber: (digits: string) => void;
  onToggleAutoRefresh: () => void;
  onToggleTheme: () => void;
  onClearHistory: () => void;
  onCopyText: (value: string, label: string) => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onBackToHome: () => void;
  onRefreshTransfers?: () => void;
  onSendTransfer?: (payload: {
    recipientEmail: string;
    amount: number;
    note?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onOpenDeposit?: () => void;
  onRefreshAdmin?: () => void;
  onRefreshAdminUsers?: () => void;
  onModerateUser?: (
    userId: string,
    action: UserModerationAction,
    options?: { reason?: string; strict?: boolean }
  ) => void;
  onBanVisitor?: (payload: {
    targetType: 'email' | 'ip';
    targetValue: string;
    reason?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onRemoveStrictBan?: (banId: string) => void;
  onRefreshAdminTransfers?: () => void;
  onClearAdminAlerts?: () => void;
  onTestInbound?: (targetAddress: string) => void;
  onSendEmail?: (payload: {
    fromAddress: string;
    toAddress: string;
    subject: string;
    text: string;
  }) => Promise<{ ok: boolean; id?: string | null; error?: string }>;
  onRunAiBrainScan?: () => Promise<void>;
  onRegenerateUserBanScript?: (userId: string) => Promise<void>;
  onSaveAiWaitHours?: (hours: number) => Promise<void>;
  onDecideAppeal?: (
    appealId: string,
    decision: 'approve' | 'reject',
    note?: string
  ) => Promise<void>;
  onGrantUserCoins?: (payload: {
    email: string;
    amount: number;
    mode: 'add' | 'deduct' | 'set';
    note?: string;
  }) => Promise<{
    ok: boolean;
    email?: string;
    previousBalance?: number;
    balance?: number;
    error?: string;
  }>;
  androidApkConfig?: {
    packageName: string;
    sha256Fingerprints: string[];
    configured: boolean;
  };
  onSaveAndroidApkConfig?: (payload: {
    packageName: string;
    sha256Fingerprint: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onPublishAppRelease?: (payload: {
    title: string;
    notes: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

type UserTransferFilter = 'all' | 'sent' | 'received' | 'deposit' | 'debit';
type AdminTransferFilter = 'all' | 'p2p_transfer' | 'deposit' | 'debit' | 'refund' | 'issues';

export function ProfileTab({
  isAuthenticated,
  isAccountVerified = false,
  badgeColor = null,
  badgeSubscription = null,
  onOpenBadgeModal,
  isOwnerAdmin = false,
  ownerEmail = 'preciousddkid@gmail.com',
  emailDomain = 'veribox.name.ng',
  initialSubTab = 'account',
  userEmail,
  userName,
  avatarUrl,
  activeEmail,
  savedEmails,
  savedNumbers,
  otpHistory,
  autoRefresh,
  isDark,
  walletBalance = 0,
  transfers = [],
  transfersLoading = false,
  transfersError = null,
  adminDiagnostics = null,
  adminLoading = false,
  adminError = null,
  adminUsers = [],
  strictBans = [],
  banningVisitor = false,
  adminUsersLoading = false,
  adminUsersError = null,
  moderatingUserId = null,
  adminTransfers = [],
  adminTransfersLoading = false,
  adminTransfersError = null,
  testingInbound = false,
  adminTestResult = null,
  adminTestError = null,
  aiBrainReport = null,
  aiBrainLoading = false,
  aiReviewWaitHours = 6,
  onCreateEmail,
  onSelectEmail,
  onOpenSmsNumber,
  onRemoveSavedNumber,
  onToggleAutoRefresh,
  onToggleTheme,
  onClearHistory,
  onCopyText,
  onOpenAuth,
  onSignOut,
  onBackToHome,
  onRefreshTransfers,
  onSendTransfer,
  onOpenDeposit,
  onRefreshAdmin,
  onRefreshAdminUsers,
  onModerateUser,
  onBanVisitor,
  onRemoveStrictBan,
  onRefreshAdminTransfers,
  onClearAdminAlerts,
  onTestInbound,
  onSendEmail,
  onRunAiBrainScan,
  onRegenerateUserBanScript,
  onSaveAiWaitHours,
  onDecideAppeal,
  onGrantUserCoins,
  androidApkConfig,
  onSaveAndroidApkConfig,
  onPublishAppRelease,
  customBackground,
  onSaveCustomBackground,
  globalBgConfig = null,
  globalBgServerOffsetMs = 0,
  bgSourcePreference = 'auto',
  onChangeBgSourcePreference,
  onUploadGlobalBgSlot,
  onSaveGlobalBgConfig,
  onDeleteGlobalBgSlot,
  numbersLock = null,
  onSaveNumbersLock,
  walletUserId,
  wallpaperSub = null,
  isWallpaperPaidActive = false,
  wallpaperPickerRequestToken = 0,
  onOpenWallpaperPaywall,
  onShowToast,
}: ProfileTabProps) {
  const [subTab, setSubTab] = useState<ProfileSubTab>(
    initialSubTab === 'admin' && isOwnerAdmin ? 'admin' : initialSubTab
  );

  const backgroundFileInputRef = useRef<HTMLInputElement | null>(null);
  const [bgUploading, setBgUploading] = useState<boolean>(false);
  const globalSlotInputRefs = useRef<Array<HTMLInputElement | null>>([null, null, null]);
  const [uploadingGlobalSlot, setUploadingGlobalSlot] = useState<0 | 1 | 2 | null>(null);
  const [globalSlotProgress, setGlobalSlotProgress] = useState<Partial<Record<0 | 1 | 2, number>>>({});
  const [globalSlotLocalPreviews, setGlobalSlotLocalPreviews] = useState<
    Partial<Record<0 | 1 | 2, { url: string; type: 'video' | 'image'; name: string; sizeBytes: number }>>
  >({});
  const globalSlotPreviewUrlsRef = useRef<Partial<Record<0 | 1 | 2, string>>>({});
  const [deletingGlobalSlot, setDeletingGlobalSlot] = useState<0 | 1 | 2 | null>(null);
  const [brokenPreviewSlots, setBrokenPreviewSlots] = useState<Record<string, boolean>>({});
  const [savingGlobalBgConfig, setSavingGlobalBgConfig] = useState<boolean>(false);
  const [globalBgFeedback, setGlobalBgFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [savingNumbersLock, setSavingNumbersLock] = useState<boolean>(false);
  const [numbersLockMsgInput, setNumbersLockMsgInput] = useState<string>(
    numbersLock?.message || 'Number not available right now.'
  );
  const [numbersLockFeedback, setNumbersLockFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [relayNowMs, setRelayNowMs] = useState<number>(() => Date.now());
  const handledPickerTokenRef = useRef<number>(wallpaperPickerRequestToken);

  const canUploadPersonalWallpaper = Boolean(isOwnerAdmin || isWallpaperPaidActive);

  useEffect(() => {
    if (numbersLock?.message) {
      setNumbersLockMsgInput(numbersLock.message);
    }
  }, [numbersLock?.message]);

  useEffect(() => {
    const urlsRef = globalSlotPreviewUrlsRef;
    return () => {
      Object.values(urlsRef.current).forEach((url) => {
        if (url) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // non-blocking
          }
        }
      });
    };
  }, []);

  useEffect(() => {
    if (
      wallpaperPickerRequestToken > 0 &&
      wallpaperPickerRequestToken !== handledPickerTokenRef.current
    ) {
      handledPickerTokenRef.current = wallpaperPickerRequestToken;
      if (canUploadPersonalWallpaper) {
        backgroundFileInputRef.current?.click();
      }
    }
  }, [wallpaperPickerRequestToken, canUploadPersonalWallpaper]);

  useEffect(() => {
    if (!isOwnerAdmin || subTab !== 'admin' || !globalBgConfig?.enabled) return;
    setRelayNowMs(Date.now());
    const id = window.setInterval(() => setRelayNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOwnerAdmin, subTab, globalBgConfig?.enabled]);

  const ownerRelayInfo = useMemo(() => {
    const info = getActiveGlobalSlotIndex(globalBgConfig, globalBgServerOffsetMs, relayNowMs);
    const totalSecondsLeft = Math.max(0, Math.ceil(info.nextSwitchMs / 1000));
    const mins = Math.floor(totalSecondsLeft / 60);
    const secs = totalSecondsLeft % 60;
    return {
      ...info,
      countdownText: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    };
  }, [globalBgConfig, globalBgServerOffsetMs, relayNowMs]);

  const handleTriggerPersonalUpload = () => {
    if (!canUploadPersonalWallpaper) {
      onOpenWallpaperPaywall?.({ openPickerAfterPay: true });
      return;
    }
    backgroundFileInputRef.current?.click();
  };

  const handleUploadBackgroundFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!canUploadPersonalWallpaper) {
      onOpenWallpaperPaywall?.({ openPickerAfterPay: true });
      return;
    }

    const lowerName = (file.name || '').toLowerCase();
    const isVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(lowerName);
    const isImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp|heic|heif|avif)$/i.test(lowerName);
    if (!isVideo && !isImage) {
      onShowToast?.('Please choose a valid video or picture');
      return;
    }

    if (!isOwnerAdmin) {
      const activeTier = wallpaperSub?.subscription?.planTier;
      if (activeTier === 'standard' && isVideo) {
        onShowToast?.('Picture Pass covers photos only. Upgrade to Video or Pro Pass for video wallpapers.');
        onOpenWallpaperPaywall?.({ initialPlanTier: 'video', openPickerAfterPay: true });
        return;
      }
      if (activeTier === 'video' && isImage) {
        onShowToast?.('Video Pass covers video wallpapers only. Upgrade to Pro Pass for photos.');
        onOpenWallpaperPaywall?.({ initialPlanTier: 'pro', openPickerAfterPay: true });
        return;
      }
    }

    setBgUploading(true);
    try {
      const saved = await saveCustomBackgroundFile(file, walletUserId);
      onSaveCustomBackground?.(saved);
      onChangeBgSourcePreference?.('personal');
      onShowToast?.(
        saved.type === 'video'
          ? 'Your private background video is live!'
          : 'Your private background picture is live!'
      );
    } catch {
      onShowToast?.('Could not save background file');
    } finally {
      setBgUploading(false);
    }
  };

  // Sync if caller explicitly switches into Profile -> Admin (e.g. from an alert)
  useEffect(() => {
    if (initialSubTab === 'admin' && isOwnerAdmin) {
      setSubTab('admin');
    } else if (!isOwnerAdmin && subTab === 'admin') {
      setSubTab('account');
    }
  }, [initialSubTab, isOwnerAdmin, subTab]);

  // Account expandables
  const [expandedAccountSection, setExpandedAccountSection] = useState<
    'emails' | 'numbers' | 'otps' | null
  >(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // User Transfers state
  const [transferSearch, setTransferSearch] = useState('');
  const [transferFilter, setTransferFilter] = useState<UserTransferFilter>('all');
  const [showSendForm, setShowSendForm] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [sendingTransfer, setSendingTransfer] = useState(false);
  const [transferFeedback, setTransferFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Owner Admin Console state
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | UserModerationStatus>('all');
  const [moderationReasonInput, setModerationReasonInput] = useState('');
  const [expandedScriptUserId, setExpandedScriptUserId] = useState<string | null>(null);
  const [regeneratingScriptUserId, setRegeneratingScriptUserId] = useState<string | null>(null);
  const [decidingAppealId, setDecidingAppealId] = useState<string | null>(null);
  const [savingWaitHours, setSavingWaitHours] = useState<boolean>(false);
  const [visitorBanType, setVisitorBanType] = useState<'email' | 'ip'>('ip');
  const [visitorBanValue, setVisitorBanValue] = useState('');
  const [visitorBanReason, setVisitorBanReason] = useState('');
  const [visitorBanFeedback, setVisitorBanFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [adminTransferSearch, setAdminTransferSearch] = useState('');
  const [adminTransferFilter, setAdminTransferFilter] = useState<AdminTransferFilter>('all');
  const [dashEmail, setDashEmail] = useState('');
  const [dashMode, setDashMode] = useState<'add' | 'deduct' | 'set'>('add');
  const [dashAmount, setDashAmount] = useState('');
  const [dashNote, setDashNote] = useState('');
  const [sendingDash, setSendingDash] = useState(false);
  const [dashFeedback, setDashFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showInboundTools, setShowInboundTools] = useState(false);
  const [testAddress, setTestAddress] = useState(
    activeEmail?.address || `diag.test@${emailDomain}`
  );
  const [copiedSpf, setCopiedSpf] = useState(false);
  const [warmupFrom, setWarmupFrom] = useState(activeEmail?.address || `hello@${emailDomain}`);
  const [warmupTo, setWarmupTo] = useState(ownerEmail);
  const [warmupSubject, setWarmupSubject] = useState('Quick hello from VeriBox Mail');
  const [warmupText, setWarmupText] = useState(
    'Hi, testing real two-way email delivery from @veribox.name.ng. Reply from Gmail to verify live inbox delivery.'
  );
  const [warmupSending, setWarmupSending] = useState(false);
  const [warmupStatus, setWarmupStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [apkPackageInput, setApkPackageInput] = useState(androidApkConfig?.packageName || '');
  const [apkShaInput, setApkShaInput] = useState(
    (androidApkConfig?.sha256Fingerprints || []).join(', ')
  );
  const [savingApkConfig, setSavingApkConfig] = useState(false);
  const [apkConfigFeedback, setApkConfigFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [releaseTitleInput, setReleaseTitleInput] = useState('New VeriBox Upgrade Live');
  const [releaseNotesInput, setReleaseNotesInput] = useState(
    'New features and speed improvements are now live. Tap to enter the upgraded app.'
  );
  const [publishingRelease, setPublishingRelease] = useState(false);
  const [releaseFeedback, setReleaseFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (androidApkConfig?.packageName) {
      setApkPackageInput(androidApkConfig.packageName);
    }
    if (androidApkConfig?.sha256Fingerprints?.length) {
      setApkShaInput(androidApkConfig.sha256Fingerprints.join(', '));
    }
  }, [androidApkConfig?.packageName, androidApkConfig?.sha256Fingerprints]);

  useEffect(() => {
    if (activeEmail?.address) {
      setTestAddress(activeEmail.address);
      setWarmupFrom(activeEmail.address);
    }
  }, [activeEmail?.address]);

  const recommendedSpf =
    adminDiagnostics?.dnsCheck?.recommendedSpfRecord || `v=spf1 include:send.${emailDomain} ~all`;

  const handleCopySpf = () => {
    void navigator.clipboard.writeText(recommendedSpf);
    setCopiedSpf(true);
    window.setTimeout(() => setCopiedSpf(false), 2200);
  };

  const handleSendWarmup = async () => {
    if (!onSendEmail || warmupSending) return;
    setWarmupSending(true);
    setWarmupStatus(null);
    const res = await onSendEmail({
      fromAddress: warmupFrom.trim().toLowerCase(),
      toAddress: warmupTo.trim().toLowerCase(),
      subject: warmupSubject.trim(),
      text: warmupText.trim(),
    });
    setWarmupSending(false);
    if (res.ok) {
      setWarmupStatus({
        ok: true,
        text: `Sent via Resend (${res.id || 'queued'}). Reply from ${warmupTo.trim()} to see replies arrive in ${warmupFrom.trim()}.`,
      });
    } else {
      setWarmupStatus({
        ok: false,
        text: res.error || 'Could not send email via Resend.',
      });
    }
  };

  const handleCopy = (id: string, value: string, label: string) => {
    onCopyText(value, label);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const filteredTransfers = useMemo(() => {
    const q = transferSearch.trim().toLowerCase();
    return transfers.filter((t) => {
      if (transferFilter === 'sent' && t.direction !== 'sent') return false;
      if (
        transferFilter === 'received' &&
        t.direction !== 'received' &&
        t.direction !== 'refund'
      ) {
        return false;
      }
      if (transferFilter === 'deposit' && t.direction !== 'deposit') return false;
      if (transferFilter === 'debit' && t.direction !== 'debit') return false;
      if (!q) return true;
      return (
        t.reference.toLowerCase().includes(q) ||
        t.details.toLowerCase().includes(q) ||
        t.counterpartyLabel.toLowerCase().includes(q) ||
        t.senderLabel.toLowerCase().includes(q) ||
        t.recipientLabel.toLowerCase().includes(q) ||
        (t.senderEmail || '').toLowerCase().includes(q) ||
        (t.recipientEmail || '').toLowerCase().includes(q) ||
        t.status.toLowerCase().includes(q)
      );
    });
  }, [transfers, transferSearch, transferFilter]);

  const filteredAdminUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return adminUsers.filter((u) => {
      if (userStatusFilter !== 'all' && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        (u.fullName || '').toLowerCase().includes(q) ||
        u.status.toLowerCase().includes(q)
      );
    });
  }, [adminUsers, userSearch, userStatusFilter]);

  const userCounts = useMemo(
    () => ({
      all: adminUsers.length,
      verified: adminUsers.filter((u) => u.status === 'verified').length,
      restricted: adminUsers.filter((u) => u.status === 'restricted').length,
      suspended: adminUsers.filter((u) => u.status === 'suspended').length,
      banned: adminUsers.filter((u) => u.status === 'banned').length,
    }),
    [adminUsers]
  );

  const activeAppeals = useMemo(
    () => adminUsers.filter((u) => u.appeal && u.appeal.status !== 'none'),
    [adminUsers]
  );

  const filteredAdminTransfers = useMemo(() => {
    const q = adminTransferSearch.trim().toLowerCase();
    return adminTransfers.filter((t) => {
      if (adminTransferFilter === 'p2p_transfer' && t.txType !== 'p2p_transfer') return false;
      if (adminTransferFilter === 'deposit' && t.txType !== 'deposit') return false;
      if (adminTransferFilter === 'debit' && t.txType !== 'debit') return false;
      if (adminTransferFilter === 'refund' && t.txType !== 'refund') return false;
      if (
        adminTransferFilter === 'issues' &&
        !['pending', 'failed', 'error'].includes(t.status.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.reference.toLowerCase().includes(q) ||
        t.senderLabel.toLowerCase().includes(q) ||
        t.recipientLabel.toLowerCase().includes(q) ||
        (t.senderEmail || '').toLowerCase().includes(q) ||
        (t.recipientEmail || '').toLowerCase().includes(q) ||
        t.details.toLowerCase().includes(q) ||
        t.status.toLowerCase().includes(q)
      );
    });
  }, [adminTransfers, adminTransferSearch, adminTransferFilter]);

  const handleTransferSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSendTransfer) return;
    setTransferFeedback(null);
    const cleanEmail = recipientEmail.trim().toLowerCase();
    const numericAmount = Math.round(Number(transferAmount));
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setTransferFeedback({
        type: 'error',
        text: 'Enter a valid recipient email address.',
      });
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 50) {
      setTransferFeedback({
        type: 'error',
        text: 'Minimum transfer amount is ₦50.',
      });
      return;
    }

    setSendingTransfer(true);
    try {
      const result = await onSendTransfer({
        recipientEmail: cleanEmail,
        amount: numericAmount,
        note: transferNote.trim() || undefined,
      });
      if (result.ok) {
        setRecipientEmail('');
        setTransferAmount('');
        setTransferNote('');
        setShowSendForm(false);
        setTransferFeedback({
          type: 'success',
          text: `Sent ₦${numericAmount.toLocaleString()} to ${cleanEmail}.`,
        });
      } else {
        setTransferFeedback({
          type: 'error',
          text: result.error || 'Transfer could not be completed.',
        });
      }
    } finally {
      setSendingTransfer(false);
    }
  };

  const env = adminDiagnostics?.environment;
  const recentErrors = adminDiagnostics?.recentErrors || [];
  const supabaseHealthy = Boolean(
    env?.supabaseConfigured &&
      adminDiagnostics?.probes.mailboxes.ok &&
      adminDiagnostics?.probes.mailboxMessages.ok &&
      (adminDiagnostics?.probes.inboundWebhookLogs?.ok ?? true) &&
      (adminDiagnostics?.probes.wallets?.ok ?? true) &&
      (adminDiagnostics?.probes.walletTransactions?.ok ?? true) &&
      (adminDiagnostics?.probes.appErrorLogs?.ok ?? true)
  );

  const tableProbes = adminDiagnostics
    ? [
        { name: 'mailboxes', probe: adminDiagnostics.probes.mailboxes },
        { name: 'mailbox_messages', probe: adminDiagnostics.probes.mailboxMessages },
        { name: 'inbound_webhook_logs', probe: adminDiagnostics.probes.inboundWebhookLogs },
        { name: 'wallets', probe: adminDiagnostics.probes.wallets },
        { name: 'wallet_transactions', probe: adminDiagnostics.probes.walletTransactions },
        { name: 'app_error_logs', probe: adminDiagnostics.probes.appErrorLogs },
        { name: 'created_email_registry', probe: adminDiagnostics.probes.createdEmailRegistry },
        { name: 'user_moderation', probe: adminDiagnostics.probes.userModeration },
      ].filter((item) => Boolean(item.probe))
    : [];

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* Compact Profile Header with VeriBox Logo */}
      <div className="flex items-center justify-between gap-3 px-0.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#D4AF37]/70 bg-[#14120D]">
            <img
              src="/pwa-192x192.png"
              alt="VeriBox"
              className="h-full w-full object-cover"
            />
          </div>
          <h1 className="font-display text-xl font-black tracking-tight text-[#1A160D] dark:text-[#FAF6EC]">
            Profile
          </h1>
        </div>
        <p
          title={`₦${walletBalance.toLocaleString()}`}
          className="font-mono text-xs font-semibold text-[#6E6552] truncate dark:text-[#A89F8C]"
        >
          {savedEmails.length} emails · ₦{formatCompactNaira(walletBalance)}
        </p>
      </div>

      {/* Segmented Tabs: Account | Transfers | (Owner-Only) Admin */}
      <nav
        aria-label="Profile sections"
        className="flex items-center gap-1 rounded-2xl border border-[#D4AF37]/25 bg-white p-1 dark:bg-[#14120D]"
      >
        <button
          type="button"
          onClick={() => setSubTab('account')}
          className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
            subTab === 'account'
              ? 'bg-[#D4AF37] text-[#0A0906] shadow-xs'
              : 'text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#D5CCB8]'
          }`}
        >
          <span>Account</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('transfers');
            if (isAuthenticated) {
              onRefreshTransfers?.();
            }
          }}
          className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
            subTab === 'transfers'
              ? 'bg-[#D4AF37] text-[#0A0906] shadow-xs'
              : 'text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#D5CCB8]'
          }`}
        >
          <span>Transfers</span>
          {isAuthenticated && transfers.length > 0 && (
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-black tabular-nums ${
                subTab === 'transfers'
                  ? 'bg-[#0A0906]/15 text-[#0A0906]'
                  : 'bg-[#D4AF37]/20 text-[#8A6208] dark:text-[#F5D77A]'
              }`}
            >
              {transfers.length}
            </span>
          )}
        </button>

        {isOwnerAdmin && (
          <button
            type="button"
            onClick={() => {
              setSubTab('admin');
              onRefreshAdmin?.();
            }}
            className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
              subTab === 'admin'
                ? 'bg-[#D4AF37] text-[#0A0906] shadow-xs'
                : 'text-[#8A6208] hover:bg-[#D4AF37]/10 dark:text-[#F5D77A]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Admin</span>
          </button>
        )}
      </nav>

      {/* ======================================================== */}
      {/* TAB 1: ACCOUNT                                           */}
      {/* ======================================================== */}
      {subTab === 'account' && (
        <div className="space-y-4">
          {/* Centered Profile Card */}
          <section className="rounded-2xl border border-[#D4AF37]/25 bg-white px-5 py-6 text-center dark:bg-[#14120D]">
            <div className="relative mx-auto h-16 w-16 group">
              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 border-[#D4AF37] bg-[#14120D] text-[#F5D77A] shadow-md">
                {isAuthenticated && avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={userName || 'User avatar'}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <User className="h-7 w-7" />
                )}
              </div>
              <button
                type="button"
                onClick={handleTriggerPersonalUpload}
                aria-label={
                  canUploadPersonalWallpaper
                    ? 'Upload background video or picture'
                    : 'Unlock Wallpaper Pass to upload custom background'
                }
                title={
                  canUploadPersonalWallpaper
                    ? 'Upload background video or picture'
                    : 'Unlock Wallpaper Pass to upload your own wallpaper'
                }
                className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#0A0906] bg-[#D4AF37] text-[#0A0906] shadow-md transition-transform hover:scale-105 active:scale-95 cursor-pointer"
              >
                {canUploadPersonalWallpaper ? (
                  <Video className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              <h2 className="font-display text-lg font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                {isAuthenticated
                  ? userName || userEmail || 'VeriBox Account'
                  : 'Guest Preview'}
              </h2>
              {isAuthenticated && (isAccountVerified || Boolean(badgeColor)) && (
                <VerifiedBadge size="md" color={badgeColor || 'blue'} />
              )}
              {isOwnerAdmin && (
                <span className="rounded-full bg-[#D4AF37] px-2 py-0.5 font-mono text-[10px] font-black uppercase text-[#0A0906]">
                  Owner
                </span>
              )}
            </div>

            {isAuthenticated && userEmail && (
              <p className="mt-0.5 font-mono text-xs text-[#6E6552] dark:text-[#A89F8C]">
                {userEmail}
              </p>
            )}

            <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 py-1 text-[11px] font-semibold text-[#6E6552] dark:bg-[#0B0A07] dark:text-[#D5CCB8]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isAuthenticated ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span>{isAuthenticated ? 'Supabase · Active' : 'Sign in to sync'}</span>
            </div>
          </section>

          {/* Paid Verified Badge Card */}
          <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 sm:p-5 text-left shadow-sm dark:bg-[#14120D]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                      Account Verification Badge
                    </h3>
                    {(badgeColor || isAccountVerified) && (
                      <VerifiedBadge size="sm" color={badgeColor || 'blue'} />
                    )}
                  </div>
                  <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                    {badgeSubscription && Date.parse(badgeSubscription.expiresAt) > Date.now()
                      ? `${(badgeSubscription.activeColor || badgeSubscription.badgeColor).toUpperCase()} Badge active until ${new Date(badgeSubscription.expiresAt).toLocaleDateString()}`
                      : isAccountVerified
                        ? 'Account Verified'
                        : 'Blue, Gold, or Red tick badge · Starting ₦6,000'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!isAuthenticated) {
                    onOpenAuth();
                  } else {
                    onOpenBadgeModal?.();
                  }
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] shadow-sm active:scale-95 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {badgeSubscription && Date.parse(badgeSubscription.expiresAt) > Date.now()
                    ? 'Manage Badge'
                    : isAccountVerified
                      ? 'Select Badge'
                      : 'Get Verified Badge'}
                </span>
              </button>
            </div>
          </section>

          {/* Full-Screen Background Video & Picture Studio */}
          <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-5 text-left shadow-sm dark:bg-[#14120D]">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                  {canUploadPersonalWallpaper ? (
                    <Video className="h-5 w-5" />
                  ) : (
                    <Lock className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Personal Wallpaper Studio
                  </h3>
                  <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                    Only you see your upload — other accounts keep the owner wallpaper
                  </p>
                </div>
              </div>

              {customBackground && canUploadPersonalWallpaper && (
                <button
                  type="button"
                  onClick={() => {
                    void clearStoredCustomBackground(walletUserId);
                    onSaveCustomBackground?.(null);
                    onShowToast?.('Personal background removed');
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-500/20 cursor-pointer dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            {/* Subscription Status Strip */}
            {!isOwnerAdmin && (
              <div
                className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  isWallpaperPaidActive && wallpaperSub?.subscription
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : wallpaperSub?.expired
                      ? 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-200'
                      : 'border-[#D4AF37]/30 bg-[#FAF7F0] text-[#6E6552] dark:bg-[#0B0A07] dark:text-[#D5CCB8]'
                }`}
              >
                <div className="min-w-0">
                  {isWallpaperPaidActive && wallpaperSub?.subscription ? (
                    <p className="font-bold">
                      {wallpaperSub.subscription.planTier === 'pro'
                        ? 'Video + Photo Pass Active'
                        : wallpaperSub.subscription.planTier === 'video'
                          ? 'Video Pass Active'
                          : 'Picture Pass Active'}{' '}
                      · Until{' '}
                      {new Date(wallpaperSub.subscription.expiresAt).toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                  ) : wallpaperSub?.expired ? (
                    <p className="font-bold">
                      Pass Expired · Locked until you renew
                    </p>
                  ) : (
                    <p className="font-semibold">
                      Personal Upload Locked · Get a Monthly, 5-Mo, Yearly, or 2-Year Pass
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenWallpaperPaywall?.({ openPickerAfterPay: !isWallpaperPaidActive })
                  }
                  className="shrink-0 rounded-lg bg-[#D4AF37] px-2.5 py-1 text-[11px] font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                >
                  {isWallpaperPaidActive
                    ? 'Extend'
                    : wallpaperSub?.expired
                      ? 'Recharge'
                      : 'Unlock'}
                </button>
              </div>
            )}

            <input
              ref={backgroundFileInputRef}
              type="file"
              accept={
                !isOwnerAdmin && wallpaperSub?.subscription?.planTier === 'standard'
                  ? 'image/*'
                  : !isOwnerAdmin && wallpaperSub?.subscription?.planTier === 'video'
                    ? 'video/*'
                    : 'video/*,image/*'
              }
              className="hidden"
              onChange={handleUploadBackgroundFile}
            />

            <button
              type="button"
              disabled={bgUploading}
              onClick={handleTriggerPersonalUpload}
              className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#D4AF37]/40 bg-[#FAF7F0] px-4 py-3 text-xs font-extrabold text-[#8A6208] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer dark:bg-[#0B0A07] dark:text-[#F5D77A]"
            >
              {bgUploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Processing upload...</span>
                </>
              ) : !canUploadPersonalWallpaper ? (
                <>
                  <Lock className="h-4 w-4" />
                  <span>
                    {wallpaperSub?.expired
                      ? 'Pass Expired · Recharge to Upload Picture or Video'
                      : 'Upload Your Own Picture or Video'}
                  </span>
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  <span>
                    {customBackground
                      ? 'Change Background Video / Picture'
                      : wallpaperSub?.subscription?.planTier === 'standard' && !isOwnerAdmin
                        ? 'Upload Background Picture'
                        : 'Upload Background Video or Picture'}
                  </span>
                </>
              )}
            </button>

            {customBackground && canUploadPersonalWallpaper && (
              <div className="mt-2.5 flex items-center justify-between rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                <span className="truncate">
                  Personal Upload Saved: {customBackground.type === 'video' ? 'Background video' : 'Custom picture'}
                </span>
                <span className="shrink-0 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px]">
                  {bgSourcePreference === 'owner' &&
                  globalBgConfig?.enabled &&
                  globalBgConfig.slots.some(Boolean)
                    ? 'Paused (Owner Live)'
                    : 'Active For You'}
                </span>
              </div>
            )}

            {globalBgConfig?.enabled && globalBgConfig.slots.some(Boolean) && (
              <div className="mt-3 rounded-xl border border-[#D4AF37]/35 bg-[#D4AF37]/10 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#8A6208] dark:text-[#F5D77A]">
                  <span>
                    {!canUploadPersonalWallpaper || !customBackground
                      ? 'Showing Owner Global Background'
                      : 'Owner Global Background Available'}
                  </span>
                  <span className="rounded-md bg-[#D4AF37] px-2 py-0.5 font-mono text-[10px] font-black text-[#0A0906]">
                    {globalBgConfig.intervalMinutes || 20}m Relay
                  </span>
                </div>
                {canUploadPersonalWallpaper && customBackground && onChangeBgSourcePreference && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeBgSourcePreference('personal')}
                      className={`flex-1 min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                        bgSourcePreference !== 'owner'
                          ? 'bg-[#D4AF37] text-[#0A0906]'
                          : 'border border-[#D4AF37]/30 text-[#6E6552] dark:text-[#D5CCB8]'
                      }`}
                    >
                      My Personal Background
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeBgSourcePreference('owner')}
                      className={`flex-1 min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                        bgSourcePreference === 'owner'
                          ? 'bg-[#D4AF37] text-[#0A0906]'
                          : 'border border-[#D4AF37]/30 text-[#6E6552] dark:text-[#D5CCB8]'
                      }`}
                    >
                      Owner Broadcast (Live)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Compact Account Settings & Saved Items */}
          <section className="overflow-hidden rounded-2xl border border-[#D4AF37]/25 bg-white divide-y divide-[#D4AF37]/15 dark:bg-[#14120D]">
            {/* Auto-Refresh */}
            <button
              type="button"
              role="switch"
              aria-checked={autoRefresh}
              onClick={onToggleAutoRefresh}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#D4AF37]/5 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                  <RefreshCw className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                    Auto-Refresh Inboxes
                  </p>
                  <p className="text-xs text-[#6E6552] truncate dark:text-[#A89F8C]">
                    Live email &amp; SMS code stream
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  autoRefresh ? 'bg-[#D4AF37]' : 'bg-[#6E6552]/30 dark:bg-[#2A2418]'
                }`}
              >
                <span
                  data-keep-solid="true"
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    autoRefresh ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {/* Theme */}
            <button
              type="button"
              role="switch"
              aria-checked={isDark}
              onClick={onToggleTheme}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#D4AF37]/5 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                  {isDark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                    {isDark ? 'Obsidian Gold Theme' : 'Warm Ivory Theme'}
                  </p>
                  <p className="text-xs text-[#6E6552] truncate dark:text-[#A89F8C]">
                    Switch dark &amp; light appearance
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  isDark ? 'bg-[#D4AF37]' : 'bg-[#6E6552]/30'
                }`}
              >
                <span
                  data-keep-solid="true"
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    isDark ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {/* Created Emails */}
            <div>
              <div className="flex min-h-[56px] items-center justify-between gap-2 px-4 py-3">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedAccountSection((prev) => (prev === 'emails' ? null : 'emails'))
                  }
                  className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                      Created Emails
                    </p>
                    <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                      {savedEmails.length} custom @{emailDomain} addresses
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={isAuthenticated ? onCreateEmail : onOpenAuth}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#D4AF37] px-2.5 py-1 text-[11px] font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                  >
                    <MailPlus className="h-3 w-3" />
                    <span>Create</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle created emails list"
                    onClick={() =>
                      setExpandedAccountSection((prev) => (prev === 'emails' ? null : 'emails'))
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#A89F8C]"
                  >
                    {expandedAccountSection === 'emails' ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {expandedAccountSection === 'emails' && (
                <div className="border-t border-[#D4AF37]/15 bg-[#FAF7F0] px-4 py-3 space-y-2 dark:bg-[#0B0A07]">
                  {savedEmails.length === 0 ? (
                    <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                      No created emails yet.
                    </p>
                  ) : (
                    savedEmails.map((acct) => {
                      const isActive = activeEmail?.address === acct.address;
                      return (
                        <div
                          key={acct.address}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/20 bg-white px-3 py-2 dark:bg-[#14120D]"
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-bold text-[#1A160D] truncate dark:text-[#FAF6EC]">
                              {acct.address}
                            </p>
                            <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                              {isActive ? 'Active inbox' : formatRelativeTime(acct.createdAt)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onSelectEmail(acct)}
                              className="rounded-lg bg-[#D4AF37] px-2.5 py-1 text-[11px] font-bold text-[#0A0906] cursor-pointer"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(acct.address, acct.address, 'Email copied')}
                              aria-label="Copy email"
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4AF37]/25 text-[#6E6552] cursor-pointer dark:text-[#D5CCB8]"
                            >
                              {copiedId === acct.address ? (
                                <Check className="h-3.5 w-3.5 text-[#D4AF37]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Saved Phone Numbers */}
            <div>
              <button
                type="button"
                onClick={() =>
                  setExpandedAccountSection((prev) => (prev === 'numbers' ? null : 'numbers'))
                }
                className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#D4AF37]/5 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                    <Phone className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                      Saved Phone Numbers
                    </p>
                    <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                      {savedNumbers.length} bookmarked numbers
                    </p>
                  </div>
                </div>
                {expandedAccountSection === 'numbers' ? (
                  <ChevronUp className="h-4 w-4 text-[#6E6552] dark:text-[#A89F8C]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#6E6552] dark:text-[#A89F8C]" />
                )}
              </button>

              {expandedAccountSection === 'numbers' && (
                <div className="border-t border-[#D4AF37]/15 bg-[#FAF7F0] px-4 py-3 space-y-2 dark:bg-[#0B0A07]">
                  {savedNumbers.length === 0 ? (
                    <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                      No saved phone numbers yet.
                    </p>
                  ) : (
                    savedNumbers.map((entry) => (
                      <div
                        key={entry.digits}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/20 bg-white px-3 py-2 dark:bg-[#14120D]"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                            {entry.number}
                          </p>
                          <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                            {entry.country} · {entry.platform}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenSmsNumber(entry)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#D4AF37] px-2.5 py-1 text-[11px] font-bold text-[#0A0906] cursor-pointer"
                          >
                            <MessageSquareText className="h-3 w-3" />
                            <span>SMS</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveSavedNumber(entry.digits)}
                            aria-label="Remove saved number"
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4AF37]/25 text-[#6E6552] hover:text-rose-500 cursor-pointer dark:text-[#A89F8C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Copied OTP History */}
            <div>
              <div className="flex min-h-[56px] items-center justify-between gap-2 px-4 py-3">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedAccountSection((prev) => (prev === 'otps' ? null : 'otps'))
                  }
                  className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                      Copied OTP History
                    </p>
                    <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                      {otpHistory.length} saved verification codes
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {otpHistory.length > 0 && !confirmClear && (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="rounded-lg border border-[#D4AF37]/25 px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-500/10 cursor-pointer dark:text-rose-400"
                    >
                      Clear
                    </button>
                  )}
                  {confirmClear && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearHistory();
                        setConfirmClear(false);
                      }}
                      className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Confirm
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Toggle copied OTP list"
                    onClick={() =>
                      setExpandedAccountSection((prev) => (prev === 'otps' ? null : 'otps'))
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6E6552] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#A89F8C]"
                  >
                    {expandedAccountSection === 'otps' ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {expandedAccountSection === 'otps' && (
                <div className="border-t border-[#D4AF37]/15 bg-[#FAF7F0] px-4 py-3 space-y-2 dark:bg-[#0B0A07]">
                  {otpHistory.length === 0 ? (
                    <p className="text-xs text-[#6E6552] dark:text-[#A89F8C]">
                      Codes you copy from SMS or Email will appear here.
                    </p>
                  ) : (
                    otpHistory.slice(0, 12).map((item) => {
                      const otpBrand = detectMessageBrand({ senderName: item.source });
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2.5 rounded-xl border border-[#D4AF37]/20 bg-white px-3 py-2 dark:bg-[#14120D]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <AppLogo id={otpBrand.id} name={otpBrand.name} size="md" />
                            <div className="min-w-0">
                              <p className="font-mono text-sm font-black tracking-wider text-[#1A160D] dark:text-[#F5D77A] tabular-nums">
                                {item.code}
                              </p>
                              <p className="text-[11px] text-[#6E6552] truncate dark:text-[#A89F8C]">
                                {item.channel} · {item.source} · {formatRelativeTime(item.copiedAt)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy(item.id, item.code, `OTP ${item.code} copied`)}
                            className="rounded-lg border border-[#D4AF37]/25 px-2.5 py-1 text-[11px] font-bold text-[#8A6208] cursor-pointer dark:text-[#F5D77A]"
                          >
                            {copiedId === item.id ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </section>

          <div className="flex justify-center">
            <PWAInstallButton />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: TRANSFERS (USER'S OWN HISTORY + SEND TRANSFER)    */}
      {/* ======================================================== */}
      {subTab === 'transfers' && (
        !isAuthenticated ? (
          <section className="rounded-2xl border border-[#D4AF37]/25 bg-white p-6 text-center space-y-3 dark:bg-[#14120D]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D4AF37]/15 text-[#D4AF37]">
              <Wallet className="h-6 w-6" />
            </div>
            <h2 className="font-display text-base font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
              Sign in to view Transfer History
            </h2>
            <p className="mx-auto max-w-sm text-xs text-[#6E6552] dark:text-[#A89F8C]">
              See transfers you sent or received and manage your Naira wallet.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D4AF37] px-5 py-2 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
            >
              <span>Get Started</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </section>
        ) : (
          <div className="space-y-4">
            {/* Compact Wallet & Send Transfer Bar */}
            <section className="rounded-2xl border border-[#D4AF37]/25 bg-white p-4 space-y-3 dark:bg-[#14120D]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C]">
                    Available Wallet Balance
                  </p>
                  <p className="font-mono text-xl font-black text-[#8A6208] dark:text-[#F5D77A]">
                    ₦{walletBalance.toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {onOpenDeposit && (
                    <button
                      type="button"
                      onClick={onOpenDeposit}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#D4AF37]/35 px-3 py-1.5 text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Deposit</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowSendForm((prev) => !prev);
                      setTransferFeedback(null);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{showSendForm ? 'Close' : 'Send Transfer'}</span>
                  </button>
                </div>
              </div>

              {transferFeedback && (
                <div
                  className={`rounded-xl border p-2.5 text-xs font-semibold ${
                    transferFeedback.type === 'success'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  {transferFeedback.text}
                </div>
              )}

              {showSendForm && (
                <form onSubmit={handleTransferSubmit} className="space-y-2.5 border-t border-[#D4AF37]/15 pt-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="email"
                      required
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      placeholder="Recipient email"
                      className="min-h-[40px] w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 py-2 text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                    />
                    <input
                      type="number"
                      min={50}
                      max={500000}
                      step={1}
                      required
                      value={transferAmount}
                      onChange={(e) => setTransferAmount(e.target.value)}
                      placeholder="Amount (₦)"
                      className="min-h-[40px] w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 py-2 font-mono text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={120}
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      placeholder="Note (optional)"
                      className="min-h-[40px] flex-1 rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 py-2 text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                    />
                    <button
                      type="submit"
                      disabled={sendingTransfer || !onSendTransfer}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#D4AF37] px-4 py-2 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer shrink-0"
                    >
                      {sendingTransfer ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>{sendingTransfer ? 'Sending...' : 'Send ₦'}</span>
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* User's Own Transfer History */}
            <section className="rounded-2xl border border-[#D4AF37]/25 bg-white p-4 space-y-3 dark:bg-[#14120D]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  Transfer History
                </h2>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    {transfers.length} records
                  </span>
                  {onRefreshTransfers && (
                    <button
                      type="button"
                      onClick={onRefreshTransfers}
                      disabled={transfersLoading}
                      aria-label="Refresh transfer history"
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#D4AF37]/30 text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${transfersLoading ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A7F6A]" />
                <input
                  type="text"
                  value={transferSearch}
                  onChange={(e) => setTransferSearch(e.target.value)}
                  placeholder="Search transfers..."
                  className="h-9 w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] pl-9 pr-3 text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'sent', label: 'Sent' },
                    { id: 'received', label: 'Received' },
                    { id: 'deposit', label: 'Deposits' },
                    { id: 'debit', label: 'Spends' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setTransferFilter(chip.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      transferFilter === chip.id
                        ? 'bg-[#D4AF37] text-[#0A0906]'
                        : 'border border-[#D4AF37]/20 bg-[#FAF7F0] text-[#6E6552] hover:bg-[#D4AF37]/10 dark:bg-[#0B0A07] dark:text-[#D5CCB8]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {transfersError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-200">
                  {transfersError}
                </div>
              )}

              {transfersLoading && transfers.length === 0 ? (
                <div className="flex items-center gap-2 py-6 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
                  <span>Loading your transfers...</span>
                </div>
              ) : filteredTransfers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D4AF37]/25 py-8 text-center text-xs text-[#6E6552] dark:text-[#A89F8C]">
                  {transfers.length === 0
                    ? 'No transfers recorded for your account yet.'
                    : 'No transfers match this filter.'}
                </div>
              ) : (
                <div className="divide-y divide-[#D4AF37]/15 max-h-[420px] overflow-y-auto">
                  {filteredTransfers.map((item) => {
                    const isIncoming =
                      item.direction === 'received' ||
                      item.direction === 'deposit' ||
                      item.direction === 'refund';
                    const statusBadge =
                      item.status === 'failed' || item.status === 'error'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : item.status === 'pending'
                          ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';

                    return (
                      <div key={item.reference} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                              isIncoming
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]'
                            }`}
                          >
                            {isIncoming ? (
                              <ArrowDownLeft className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC] truncate">
                                {item.counterpartyLabel}
                              </span>
                              <span
                                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${statusBadge}`}
                              >
                                {item.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#6E6552] truncate dark:text-[#A89F8C]">
                              {formatRelativeTime(item.createdAt)} · {item.details}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p
                            className={`font-mono text-sm font-black tabular-nums ${
                              isIncoming
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-[#1A160D] dark:text-[#FAF6EC]'
                            }`}
                          >
                            {isIncoming ? '+' : '-'}₦{item.amount.toLocaleString()}
                          </p>
                          <p className="font-mono text-[10px] text-[#8A7F6A] dark:text-[#A89F8C]">
                            {item.reference.slice(-8)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )
      )}

      {/* ======================================================== */}
      {/* TAB 3: ADMIN (OWNER-ONLY — COMPACT, RIGHT INSIDE PROFILE) */}
      {/* ======================================================== */}
      {isOwnerAdmin && subTab === 'admin' && (
        <div className="space-y-5">
          {/* 00. Owner Global 3-Video / Picture Broadcast Studio */}
          {onUploadGlobalBgSlot && onSaveGlobalBgConfig && (
            <section
              id="owner-global-background-section"
              className="rounded-2xl border border-[#D4AF37]/45 bg-white p-5 sm:p-6 space-y-5 dark:bg-[#14120D]"
            >
              {/* Spacious Header & Master ON/OFF Switch */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37] text-[#0A0906]">
                    <Video className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h2 className="font-display text-base font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                      Global Background Broadcast (3-Video Relay)
                    </h2>
                    <p className="text-xs leading-relaxed text-[#6E6552] dark:text-[#A89F8C]">
                      Upload up to 3 videos or pictures below. When turned ON, they automatically play full-screen on every user&apos;s app and smoothly change every {globalBgConfig?.intervalMinutes || 20} minutes without blinking.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(globalBgConfig?.enabled)}
                  disabled={savingGlobalBgConfig}
                  onClick={async () => {
                    setGlobalBgFeedback(null);
                    setSavingGlobalBgConfig(true);
                    const nextEnabled = !globalBgConfig?.enabled;
                    const res = await onSaveGlobalBgConfig({
                      enabled: nextEnabled,
                      intervalMinutes: globalBgConfig?.intervalMinutes || 20,
                      resetRelay: nextEnabled,
                    });
                    setSavingGlobalBgConfig(false);
                    if (res.ok) {
                      setGlobalBgFeedback({
                        type: 'success',
                        text: nextEnabled
                          ? 'Broadcast is ON! Every user sees your rotating slots live.'
                          : 'Broadcast turned OFF. Users return to their personal background.',
                      });
                    } else {
                      setGlobalBgFeedback({
                        type: 'error',
                        text: res.error || 'Could not update broadcast toggle',
                      });
                    }
                  }}
                  className="inline-flex min-h-[44px] items-center gap-3 rounded-2xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-4 py-2 text-xs font-extrabold text-[#1A160D] hover:bg-[#D4AF37]/10 disabled:opacity-60 cursor-pointer shrink-0 dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                >
                  <span>
                    {globalBgConfig?.enabled ? 'Broadcast ON' : 'Broadcast OFF'}
                  </span>
                  <span
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      globalBgConfig?.enabled ? 'bg-emerald-500' : 'bg-[#6E6552]/40 dark:bg-[#2A2418]'
                    }`}
                  >
                    <span
                      data-keep-solid="true"
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        globalBgConfig?.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>

              {/* Relay Countdown & Interval Controls */}
              <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-4 space-y-3.5 dark:bg-[#0B0A07]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                    <Clock className="h-4 w-4 text-[#D4AF37] shrink-0" />
                    {globalBgConfig?.enabled && ownerRelayInfo.activeSlot ? (
                      <span>
                        Playing Now: <strong className="text-[#8A6208] dark:text-[#F5D77A]">Slot {ownerRelayInfo.activeSlot.slot + 1}</strong>
                        {ownerRelayInfo.populated.length > 1
                          ? ` · Next switch in ${ownerRelayInfo.countdownText}`
                          : ' · Single slot continuous'}
                      </span>
                    ) : (
                      <span>
                        Relay Timer: Every <strong>{globalBgConfig?.intervalMinutes || 20} minutes</strong> ({ownerRelayInfo.populated.length}/3 slots uploaded)
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={savingGlobalBgConfig || ownerRelayInfo.populated.length === 0}
                    onClick={async () => {
                      setGlobalBgFeedback(null);
                      setSavingGlobalBgConfig(true);
                      const res = await onSaveGlobalBgConfig({
                        enabled: true,
                        intervalMinutes: globalBgConfig?.intervalMinutes || 20,
                        resetRelay: true,
                      });
                      setSavingGlobalBgConfig(false);
                      if (res.ok) {
                        setGlobalBgFeedback({
                          type: 'success',
                          text: 'Saved and synced live! Relay restarted from Slot 1 for all users.',
                        });
                      } else {
                        setGlobalBgFeedback({
                          type: 'error',
                          text: res.error || 'Could not sync relay',
                        });
                      }
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-50 cursor-pointer"
                  >
                    {savingGlobalBgConfig ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>Save &amp; Sync Relay</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-[#6E6552] dark:text-[#A89F8C] mr-1">
                    Switch Every:
                  </span>
                  {[
                    { mins: 20, label: '20 Min (Default)' },
                    { mins: 10, label: '10 Min' },
                    { mins: 5, label: '5 Min' },
                    { mins: 1, label: '1 Min (Test)' },
                  ].map((opt) => {
                    const activeInterval = (globalBgConfig?.intervalMinutes || 20) === opt.mins;
                    return (
                      <button
                        key={opt.mins}
                        type="button"
                        disabled={savingGlobalBgConfig}
                        onClick={async () => {
                          setGlobalBgFeedback(null);
                          setSavingGlobalBgConfig(true);
                          const res = await onSaveGlobalBgConfig({
                            intervalMinutes: opt.mins,
                            resetRelay: true,
                          });
                          setSavingGlobalBgConfig(false);
                          if (res.ok) {
                            setGlobalBgFeedback({
                              type: 'success',
                              text: `Relay timing updated to every ${opt.mins} minute(s).`,
                            });
                          } else {
                            setGlobalBgFeedback({
                              type: 'error',
                              text: res.error || 'Could not update interval',
                            });
                          }
                        }}
                        className={`rounded-xl px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                          activeInterval
                            ? 'bg-[#D4AF37] text-[#0A0906]'
                            : 'border border-[#D4AF37]/25 bg-white text-[#6E6552] hover:bg-[#D4AF37]/10 dark:bg-[#14120D] dark:text-[#D5CCB8]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3 Spacious Upload Cards (Slot 1, Slot 2, Slot 3) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {([0, 1, 2] as const).map((slotIndex) => {
                  const slotData = globalBgConfig?.slots?.[slotIndex] || null;
                  const localPreview = globalSlotLocalPreviews[slotIndex] || null;
                  const uploadPct = globalSlotProgress[slotIndex];
                  const isLiveNow =
                    Boolean(globalBgConfig?.enabled) &&
                    ownerRelayInfo.activeSlot?.slot === slotIndex;
                  const isUploadingThis = uploadingGlobalSlot === slotIndex;
                  const isDeletingThis = deletingGlobalSlot === slotIndex;
                  const displaySlot = localPreview
                    ? {
                        id: localPreview.url,
                        type: localPreview.type,
                        url: localPreview.url,
                        name: localPreview.name,
                        sizeBytes: localPreview.sizeBytes,
                        mediaMissing: false,
                        isLocal: true,
                      }
                    : slotData
                      ? {
                          ...slotData,
                          isLocal: false,
                        }
                      : null;

                  return (
                    <div
                      key={slotIndex}
                      className={`rounded-2xl border p-4 space-y-3.5 transition-colors ${
                        isLiveNow
                          ? 'border-emerald-500/70 bg-emerald-500/5'
                          : 'border-[#D4AF37]/30 bg-[#FAF7F0]/70 dark:bg-[#0B0A07]'
                      }`}
                    >
                      <input
                        ref={(el) => {
                          globalSlotInputRefs.current[slotIndex] = el;
                        }}
                        type="file"
                        accept="video/*,image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          const lowerName = (file.name || '').toLowerCase();
                          const isImg =
                            file.type.startsWith('image/') ||
                            /\.(png|jpe?g|webp|gif|bmp|heic|heif|avif|svg)$/i.test(lowerName);
                          const isVid =
                            file.type.startsWith('video/') ||
                            /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(lowerName);
                          if (!isImg && !isVid) {
                            setGlobalBgFeedback({
                              type: 'error',
                              text: 'Please choose a valid video or picture file.',
                            });
                            return;
                          }
                          const mediaKind: 'image' | 'video' = isImg ? 'image' : 'video';
                          const prevLocalUrl = globalSlotPreviewUrlsRef.current[slotIndex];
                          if (prevLocalUrl) {
                            try {
                              URL.revokeObjectURL(prevLocalUrl);
                            } catch {
                              // non-blocking
                            }
                          }
                          const localUrl = URL.createObjectURL(file);
                          globalSlotPreviewUrlsRef.current[slotIndex] = localUrl;
                          setGlobalSlotLocalPreviews((prev) => ({
                            ...prev,
                            [slotIndex]: {
                              url: localUrl,
                              type: mediaKind,
                              name: file.name || `Slot ${slotIndex + 1}`,
                              sizeBytes: file.size,
                            },
                          }));
                          setBrokenPreviewSlots({});
                          setGlobalBgFeedback(null);
                          setUploadingGlobalSlot(slotIndex);
                          setGlobalSlotProgress((prev) => ({ ...prev, [slotIndex]: 5 }));

                          const res = await onUploadGlobalBgSlot(slotIndex, file, (pct) => {
                            setGlobalSlotProgress((prev) => ({ ...prev, [slotIndex]: pct }));
                          });

                          setUploadingGlobalSlot(null);
                          setGlobalSlotProgress((prev) => {
                            const next = { ...prev };
                            delete next[slotIndex];
                            return next;
                          });

                          if (res.ok) {
                            setGlobalSlotLocalPreviews((prev) => {
                              const next = { ...prev };
                              delete next[slotIndex];
                              return next;
                            });
                            if (globalSlotPreviewUrlsRef.current[slotIndex] === localUrl) {
                              delete globalSlotPreviewUrlsRef.current[slotIndex];
                              window.setTimeout(() => {
                                try {
                                  URL.revokeObjectURL(localUrl);
                                } catch {
                                  // non-blocking
                                }
                              }, 400);
                            }
                            setGlobalBgFeedback({
                              type: 'success',
                              text: `Slot ${slotIndex + 1} uploaded & live right now!`,
                            });
                          } else {
                            setGlobalSlotLocalPreviews((prev) => {
                              const next = { ...prev };
                              delete next[slotIndex];
                              return next;
                            });
                            if (globalSlotPreviewUrlsRef.current[slotIndex] === localUrl) {
                              delete globalSlotPreviewUrlsRef.current[slotIndex];
                              try {
                                URL.revokeObjectURL(localUrl);
                              } catch {
                                // non-blocking
                              }
                            }
                            setGlobalBgFeedback({
                              type: 'error',
                              text: res.error || `Failed to upload Slot ${slotIndex + 1}`,
                            });
                          }
                        }}
                      />

                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                          Video / Picture {slotIndex + 1}
                        </span>
                        {isUploadingThis ? (
                          <span className="rounded-full bg-[#D4AF37] px-2.5 py-0.5 font-mono text-[10px] font-black uppercase text-[#0A0906]">
                            {typeof uploadPct === 'number' ? `${uploadPct}%` : 'Uploading'}
                          </span>
                        ) : slotData && (slotData.mediaMissing || brokenPreviewSlots[slotData.id]) ? (
                          <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 font-mono text-[10px] font-black uppercase text-amber-700 dark:text-amber-300">
                            Re-upload Needed
                          </span>
                        ) : isLiveNow ? (
                          <span className="rounded-full bg-emerald-500 px-2.5 py-0.5 font-mono text-[10px] font-black uppercase text-white">
                            LIVE NOW
                          </span>
                        ) : slotData ? (
                          <span className="rounded-full bg-[#D4AF37]/20 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#8A6208] dark:text-[#F5D77A]">
                            Ready
                          </span>
                        ) : (
                          <span className="rounded-full border border-[#D4AF37]/25 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#6E6552] dark:text-[#A89F8C]">
                            Empty
                          </span>
                        )}
                      </div>

                      {displaySlot ? (
                        !displaySlot.isLocal &&
                        (displaySlot.mediaMissing || brokenPreviewSlots[displaySlot.id]) ? (
                          <button
                            type="button"
                            disabled={isUploadingThis}
                            onClick={() => globalSlotInputRefs.current[slotIndex]?.click()}
                            className="flex h-44 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-amber-500/50 bg-amber-500/10 px-4 text-center text-xs font-bold text-amber-800 hover:bg-amber-500/15 transition-colors cursor-pointer dark:text-amber-200"
                          >
                            <AlertTriangle className="h-6 w-6 text-amber-500" />
                            <span>File missing from storage</span>
                            <span className="text-[11px] font-semibold opacity-90">
                              Tap here to re-upload Slot {slotIndex + 1}
                            </span>
                          </button>
                        ) : (
                          <div className="relative h-44 w-full overflow-hidden rounded-xl border border-[#D4AF37]/30 bg-[#0A0906]">
                            {displaySlot.type === 'video' ? (
                              <video
                                key={displaySlot.id}
                                src={displaySlot.url}
                                autoPlay
                                loop
                                muted
                                playsInline
                                preload="metadata"
                                onError={(evt) => {
                                  if (displaySlot.isLocal) return;
                                  const vid = evt.currentTarget;
                                  if (!vid.dataset.triedCompat) {
                                    vid.dataset.triedCompat = '1';
                                    vid.src = `${displaySlot.url}?compat=mp4`;
                                    return;
                                  }
                                  setBrokenPreviewSlots((prev) => ({
                                    ...prev,
                                    [displaySlot.id]: true,
                                  }));
                                }}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <img
                                key={displaySlot.id}
                                src={displaySlot.url}
                                alt={displaySlot.name}
                                onError={() => {
                                  if (displaySlot.isLocal) return;
                                  setBrokenPreviewSlots((prev) => ({
                                    ...prev,
                                    [displaySlot.id]: true,
                                  }));
                                }}
                                className="h-full w-full object-cover"
                              />
                            )}
                            {isUploadingThis && (
                              <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center gap-2 rounded-xl bg-black/75 px-3 py-1.5 text-[11px] font-bold text-[#FAF6EC] backdrop-blur-sm">
                                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#D4AF37]" />
                                <span className="truncate">
                                  Uploading{typeof uploadPct === 'number' ? ` ${uploadPct}%` : '...'}
                                </span>
                              </div>
                            )}
                          </div>
                        )
                      ) : (
                        <button
                          type="button"
                          disabled={isUploadingThis}
                          onClick={() => globalSlotInputRefs.current[slotIndex]?.click()}
                          className="flex h-44 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#D4AF37]/35 bg-white/60 px-4 text-center text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer dark:bg-[#14120D] dark:text-[#F5D77A]"
                        >
                          <Upload className="h-6 w-6 text-[#D4AF37]" />
                          <span>Tap to upload Slot {slotIndex + 1}</span>
                          <span className="text-[10px] font-normal text-[#6E6552] dark:text-[#A89F8C]">
                            Video or Picture (up to 100MB)
                          </span>
                        </button>
                      )}

                      {displaySlot && (
                        <p className="truncate font-mono text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                          {displaySlot.name}
                          {typeof displaySlot.sizeBytes === 'number'
                            ? ` · ${(displaySlot.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                            : ''}
                        </p>
                      )}

                      <div className="flex items-center gap-2.5 pt-0.5">
                        <button
                          type="button"
                          disabled={isUploadingThis || isDeletingThis}
                          onClick={() => globalSlotInputRefs.current[slotIndex]?.click()}
                          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#D4AF37] px-3 py-2 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
                        >
                          {isUploadingThis ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isUploadingThis
                              ? 'Uploading...'
                              : slotData
                                ? 'Replace'
                                : 'Upload'}
                          </span>
                        </button>

                        {slotData && onDeleteGlobalBgSlot && (
                          <button
                            type="button"
                            disabled={isUploadingThis || isDeletingThis}
                            onClick={async () => {
                              setGlobalBgFeedback(null);
                              setDeletingGlobalSlot(slotIndex);
                              const res = await onDeleteGlobalBgSlot(slotIndex);
                              setDeletingGlobalSlot(null);
                              if (!res.ok) {
                                setGlobalBgFeedback({
                                  type: 'error',
                                  text: res.error || `Could not remove Slot ${slotIndex + 1}`,
                                });
                              }
                            }}
                            aria-label={`Remove slot ${slotIndex + 1}`}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-500/20 disabled:opacity-60 cursor-pointer dark:text-rose-300"
                          >
                            {isDeletingThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {globalBgFeedback && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    globalBgFeedback.type === 'success'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  {globalBgFeedback.text}
                </div>
              )}
            </section>
          )}

          {/* 00b. Owner Virtual Phone Number Key Lock Control */}
          {onSaveNumbersLock && (
            <section
              id="owner-numbers-lock-section"
              className="rounded-2xl border border-[#D4AF37]/45 bg-white p-5 sm:p-6 space-y-4 dark:bg-[#14120D]"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37] text-[#0A0906]">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h2 className="font-display text-base font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                      Phone Number Key Lock
                    </h2>
                    <p className="text-xs leading-relaxed text-[#6E6552] dark:text-[#A89F8C]">
                      Turn ON to put a key lock on Virtual Phone Numbers while your upstream balance is empty. Everyone still sees the Numbers face &amp; prices, and tapping to buy says &ldquo;{numbersLock?.message || 'Number not available right now.'}&rdquo;. Turn OFF anytime to reopen buying instantly.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(numbersLock?.locked)}
                  disabled={savingNumbersLock}
                  onClick={async () => {
                    setNumbersLockFeedback(null);
                    setSavingNumbersLock(true);
                    const nextLocked = !numbersLock?.locked;
                    const msg =
                      numbersLockMsgInput.trim() ||
                      numbersLock?.message ||
                      'Number not available right now.';
                    const res = await onSaveNumbersLock({
                      locked: nextLocked,
                      message: msg,
                    });
                    setSavingNumbersLock(false);
                    if (res.ok) {
                      setNumbersLockFeedback({
                        type: 'success',
                        text: nextLocked
                          ? 'Key Lock turned ON — Virtual Phone Numbers now show locked across all users.'
                          : 'Key Lock turned OFF — Users can buy Virtual Phone Numbers again.',
                      });
                    } else {
                      setNumbersLockFeedback({
                        type: 'error',
                        text: res.error || 'Could not update Phone Number Key Lock',
                      });
                    }
                  }}
                  className="inline-flex min-h-[44px] items-center gap-3 rounded-2xl border border-[#D4AF37]/35 bg-[#FAF7F0] px-4 py-2 text-xs font-extrabold text-[#1A160D] hover:bg-[#D4AF37]/10 disabled:opacity-60 cursor-pointer shrink-0 dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                >
                  <span>
                    {numbersLock?.locked ? 'Key Locked (ON)' : 'Unlocked (OFF)'}
                  </span>
                  <span
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      numbersLock?.locked ? 'bg-amber-500' : 'bg-[#6E6552]/40 dark:bg-[#2A2418]'
                    }`}
                  >
                    <span
                      data-keep-solid="true"
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        numbersLock?.locked ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  value={numbersLockMsgInput}
                  onChange={(e) => setNumbersLockMsgInput(e.target.value)}
                  maxLength={180}
                  placeholder="Number not available right now."
                  className="min-h-[40px] flex-1 rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] px-3 py-2 text-xs font-medium text-[#1A160D] outline-none focus:border-[#D4AF37] dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
                <button
                  type="button"
                  disabled={savingNumbersLock}
                  onClick={async () => {
                    setNumbersLockFeedback(null);
                    setSavingNumbersLock(true);
                    const msg = numbersLockMsgInput.trim() || 'Number not available right now.';
                    const res = await onSaveNumbersLock({
                      locked: Boolean(numbersLock?.locked),
                      message: msg,
                    });
                    setSavingNumbersLock(false);
                    if (res.ok) {
                      setNumbersLockFeedback({
                        type: 'success',
                        text: 'Phone lock message saved!',
                      });
                    } else {
                      setNumbersLockFeedback({
                        type: 'error',
                        text: res.error || 'Could not save lock message',
                      });
                    }
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#D4AF37]/35 bg-[#D4AF37]/15 px-4 py-2 text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/25 disabled:opacity-60 cursor-pointer shrink-0 dark:text-[#F5D77A]"
                >
                  {savingNumbersLock ? 'Saving...' : 'Save Message'}
                </button>
              </div>

              {numbersLockFeedback && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    numbersLockFeedback.type === 'success'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  {numbersLockFeedback.text}
                </div>
              )}
            </section>
          )}

          {/* 0a. Owner Dash User Coins / Token Top-Up */}
          {onGrantUserCoins && (
            <section
              id="owner-dash-coins-section"
              className="rounded-2xl border border-[#D4AF37]/40 bg-white p-4 space-y-3 dark:bg-[#14120D]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37] text-[#0A0906]">
                    <Wallet className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                      Dash User Coins &amp; Token Top-Up
                    </h2>
                    <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                      Enter any registered email and amount to add, minus (withdraw), or set their wallet balance immediately
                    </p>
                  </div>
                </div>

                <div className="inline-flex flex-wrap rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-0.5 dark:bg-[#0B0A07]">
                  <button
                    type="button"
                    onClick={() => {
                      setDashMode('add');
                      setDashFeedback(null);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      dashMode === 'add'
                        ? 'bg-[#D4AF37] text-[#0A0906]'
                        : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#D5CCB8]'
                    }`}
                  >
                    Add (+₦)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDashMode('deduct');
                      setDashFeedback(null);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      dashMode === 'deduct'
                        ? 'bg-rose-500 text-white'
                        : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#D5CCB8]'
                    }`}
                  >
                    Minus (-₦)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDashMode('set');
                      setDashFeedback(null);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      dashMode === 'set'
                        ? 'bg-[#D4AF37] text-[#0A0906]'
                        : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#D5CCB8]'
                    }`}
                  >
                    Set Balance (=₦)
                  </button>
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (sendingDash) return;
                  setDashFeedback(null);
                  const cleanEmail = dashEmail.trim().toLowerCase();
                  const numericAmount = Math.round(Number(dashAmount));
                  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                    setDashFeedback({
                      type: 'error',
                      text: 'Enter a valid registered user email address.',
                    });
                    return;
                  }
                  if (
                    !Number.isFinite(numericAmount) ||
                    ((dashMode === 'add' || dashMode === 'deduct') && numericAmount < 1) ||
                    (dashMode === 'set' && numericAmount < 0)
                  ) {
                    setDashFeedback({
                      type: 'error',
                      text:
                        dashMode === 'set'
                          ? 'Enter a valid balance of ₦0 or more.'
                          : dashMode === 'deduct'
                            ? 'Enter an amount to minus of at least ₦1.'
                            : 'Enter an amount of at least ₦1.',
                    });
                    return;
                  }
                  setSendingDash(true);
                  try {
                    const res = await onGrantUserCoins({
                      email: cleanEmail,
                      amount: numericAmount,
                      mode: dashMode,
                      note: dashNote.trim() || undefined,
                    });
                    if (res.ok) {
                      const prevTxt =
                        typeof res.previousBalance === 'number'
                          ? `₦${res.previousBalance.toLocaleString()} → `
                          : '';
                      const nextTxt =
                        typeof res.balance === 'number'
                          ? `₦${res.balance.toLocaleString()}`
                          : `₦${numericAmount.toLocaleString()}`;
                      setDashFeedback({
                        type: 'success',
                        text:
                          dashMode === 'deduct'
                            ? `Minused coins from ${res.email || cleanEmail}: ${prevTxt}${nextTxt} (withdrawn immediately)`
                            : `Updated ${res.email || cleanEmail}: ${prevTxt}${nextTxt} (synced immediately)`,
                      });
                      setDashAmount('');
                      setDashNote('');
                    } else {
                      setDashFeedback({
                        type: 'error',
                        text: res.error || 'Could not update user coins.',
                      });
                    }
                  } finally {
                    setSendingDash(false);
                  }
                }}
                className="space-y-2.5"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    id="owner-dash-email-input"
                    type="email"
                    required
                    list="admin-registered-emails"
                    value={dashEmail}
                    onChange={(e) => setDashEmail(e.target.value)}
                    placeholder="User email (e.g. user@gmail.com)"
                    className="h-10 w-full rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] px-3 font-mono text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                  />
                  <datalist id="admin-registered-emails">
                    {adminUsers.map((u) => (
                      <option key={u.id} value={u.email} />
                    ))}
                  </datalist>

                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#8A7F6A]">
                      {dashMode === 'deduct' ? '-₦' : '₦'}
                    </span>
                    <input
                      type="number"
                      min={dashMode === 'set' ? 0 : 1}
                      max={10000000}
                      step={1}
                      required
                      value={dashAmount}
                      onChange={(e) => setDashAmount(e.target.value)}
                      placeholder={
                        dashMode === 'set'
                          ? 'Exact balance (e.g. 500)'
                          : dashMode === 'deduct'
                            ? 'Coins to minus (e.g. 500)'
                            : 'Coins to send (e.g. 500)'
                      }
                      className="h-10 w-full rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] pl-8 pr-3 font-mono text-xs font-bold tabular-nums text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[50, 100, 500, 1000, 5000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDashAmount(String(preset))}
                      className="rounded-lg border border-[#D4AF37]/25 bg-[#FAF7F0] px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums text-[#8A6208] hover:bg-[#D4AF37]/15 whitespace-nowrap shrink-0 cursor-pointer dark:bg-[#0B0A07] dark:text-[#F5D77A]"
                    >
                      {dashMode === 'deduct' ? '-' : ''}₦{preset.toLocaleString()}
                    </button>
                  ))}
                  <input
                    type="text"
                    maxLength={140}
                    value={dashNote}
                    onChange={(e) => setDashNote(e.target.value)}
                    placeholder={
                      dashMode === 'deduct'
                        ? 'Optional note (e.g. Withdrawal / adjustment)'
                        : 'Optional note (e.g. Bonus coins)'
                    }
                    className="h-8 min-w-[160px] flex-1 rounded-lg border border-[#D4AF37]/20 bg-[#FAF7F0] px-2.5 text-[11px] text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                  />
                  <button
                    type="submit"
                    disabled={sendingDash}
                    className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-black disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer ${
                      dashMode === 'deduct'
                        ? 'bg-rose-500 text-white hover:bg-rose-600'
                        : 'bg-[#D4AF37] text-[#0A0906] hover:bg-[#E5C150]'
                    }`}
                  >
                    {sendingDash ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : dashMode === 'deduct' ? (
                      <Minus className="h-3.5 w-3.5" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {sendingDash
                        ? dashMode === 'deduct'
                          ? 'Withdrawing...'
                          : 'Sending...'
                        : dashMode === 'set'
                          ? 'Update Balance'
                          : dashMode === 'deduct'
                            ? 'Minus Coins'
                            : 'Send Coins'}
                    </span>
                  </button>
                </div>

                {dashFeedback && (
                  <div
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                      dashFeedback.type === 'success'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                    }`}
                  >
                    {dashFeedback.text}
                  </div>
                )}
              </form>
            </section>
          )}

          {/* 0. Owner AI Security Brain & Appeal Verification Center */}
          <section className="rounded-2xl border border-[#D4AF37]/35 bg-white p-4 space-y-3.5 dark:bg-[#14120D]">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1A160D] text-[#F5D77A] border border-[#D4AF37]/40">
                  <Brain className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    AI Security Brain &amp; Appeals
                  </h2>
                  <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                    Monitors login days, failed deposit attempts &amp; 30-day free usage · Generates unique ban explanations
                  </p>
                </div>
              </div>

              {onRunAiBrainScan && (
                <button
                  type="button"
                  disabled={aiBrainLoading}
                  onClick={() => void onRunAiBrainScan()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3 py-1.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {aiBrainLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{aiBrainLoading ? 'Scanning Accounts...' : 'Scan All Accounts'}</span>
                </button>
              )}
            </div>

            {/* AI Appeal Review Countdown Window Selector */}
            {onSaveAiWaitHours && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/20 bg-[#FAF7F0] px-3 py-2 dark:bg-[#0B0A07]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6E6552] dark:text-[#D5CCB8]">
                  <Clock className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>Appeal wait countdown after email confirmation:</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[5, 6, 12, 24].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      disabled={savingWaitHours}
                      onClick={async () => {
                        setSavingWaitHours(true);
                        try {
                          await onSaveAiWaitHours(hrs);
                        } finally {
                          setSavingWaitHours(false);
                        }
                      }}
                      className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        aiReviewWaitHours === hrs
                          ? 'bg-[#D4AF37] text-[#0A0906]'
                          : 'border border-[#D4AF37]/25 bg-white text-[#6E6552] hover:bg-[#D4AF37]/10 dark:bg-[#14120D] dark:text-[#D5CCB8]'
                      }`}
                    >
                      {hrs}h
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* AI Security Scan Results */}
            {aiBrainReport && (
              <div className="space-y-2.5 rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-3 dark:bg-[#0B0A07]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Live AI Risk Assessment
                  </span>
                  <span className="font-mono text-[10px] text-[#6E6552] dark:text-[#A89F8C]">
                    {aiBrainReport.provider} · {formatRelativeTime(aiBrainReport.analyzedAt)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#4A4231] dark:text-[#D5CCB8]">
                  {aiBrainReport.summary}
                </p>

                {aiBrainReport.flaggedUsers.length === 0 ? (
                  <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    No suspicious deposit attempts or high-risk accounts flagged in this scan.
                  </p>
                ) : (
                  <div className="divide-y divide-[#D4AF37]/15 max-h-72 overflow-y-auto">
                    {aiBrainReport.flaggedUsers.map((flag) => (
                      <div key={`${flag.userId}-${flag.flagType}`} className="py-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-extrabold text-[#1A160D] truncate dark:text-[#FAF6EC]">
                              {flag.email}
                            </p>
                            <p className="text-[11px] text-[#6E6552] tabular-nums dark:text-[#A89F8C]">
                              <span
                                className={
                                  flag.riskLevel === 'high'
                                    ? 'font-bold text-rose-600 dark:text-rose-400'
                                    : flag.riskLevel === 'medium'
                                      ? 'font-bold text-amber-600 dark:text-amber-300'
                                      : 'font-bold text-emerald-600 dark:text-emerald-300'
                                }
                              >
                                {flag.riskLevel.toUpperCase()} RISK
                              </span>
                              {' · '}
                              {flag.flagType}
                              {' · '}
                              Age: {flag.accountAgeDays}d
                              {flag.lastLoginDay ? ` · Login: ${flag.lastLoginDay}` : ''}
                            </p>
                          </div>

                          {onModerateUser && (
                            <button
                              type="button"
                              disabled={moderatingUserId === flag.userId}
                              onClick={() => {
                                const action =
                                  flag.recommendedAction === 'verify'
                                    ? 'verify'
                                    : flag.recommendedAction === 'restrict'
                                      ? 'restrict'
                                      : 'ban';
                                onModerateUser(flag.userId, action, {
                                  reason: flag.insight,
                                  strict: action === 'ban',
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-500/20 whitespace-nowrap shrink-0 cursor-pointer dark:text-rose-300"
                            >
                              <Ban className="h-3 w-3" />
                              <span>
                                {flag.recommendedAction === 'verify'
                                  ? 'Verify'
                                  : flag.recommendedAction === 'restrict'
                                    ? 'Restrict'
                                    : 'Ban with AI'}
                              </span>
                            </button>
                          )}
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-[#4A4231] dark:text-[#D5CCB8]">
                          {flag.insight}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Submitted Appeals Queue */}
            <div className="space-y-2 rounded-xl border border-[#D4AF37]/20 bg-[#FAF7F0] p-3 dark:bg-[#0B0A07]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  Submitted Appeals ({activeAppeals.length})
                </span>
                <span className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                  Real-time email &amp; browser confirmation status
                </span>
              </div>

              {activeAppeals.length === 0 ? (
                <p className="py-2 text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                  No pending or completed user appeals right now.
                </p>
              ) : (
                <div className="divide-y divide-[#D4AF37]/15 max-h-72 overflow-y-auto">
                  {activeAppeals.map((u) => {
                    const appeal = u.appeal!;
                    const busyAppeal = decidingAppealId === appeal.appealId;
                    const statusLabel =
                      appeal.status === 'pending_email_link'
                        ? 'Awaiting Email Link Tap'
                        : appeal.status === 'email_confirmed_waiting'
                          ? `Browser Confirmed · ${appeal.reviewWaitHours}h Timer`
                          : appeal.status === 'ai_verified_restored'
                            ? 'AI Verified & Restored'
                            : 'Declined';

                    return (
                      <div key={appeal.appealId} className="py-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-extrabold text-[#1A160D] truncate dark:text-[#FAF6EC]">
                              {appeal.submittedEmail}
                            </p>
                            <p className="text-[11px] text-[#6E6552] tabular-nums dark:text-[#A89F8C]">
                              {appeal.registeredAuthProvider === 'google' ? 'Google Login' : 'Email Login'}
                              {' · '}
                              <span className="font-semibold text-[#1A160D] dark:text-[#F5D77A]">
                                {statusLabel}
                              </span>
                              {appeal.emailConfirmedAt
                                ? ` · Confirmed ${formatRelativeTime(appeal.emailConfirmedAt)}`
                                : ` · Submitted ${formatRelativeTime(appeal.submittedAt)}`}
                            </p>
                          </div>

                          {onDecideAppeal &&
                            (appeal.status === 'pending_email_link' ||
                              appeal.status === 'email_confirmed_waiting') && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={busyAppeal}
                                  onClick={async () => {
                                    setDecidingAppealId(appeal.appealId);
                                    try {
                                      await onDecideAppeal(appeal.appealId, 'approve');
                                    } finally {
                                      setDecidingAppealId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Approve &amp; Verify</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAppeal}
                                  onClick={async () => {
                                    setDecidingAppealId(appeal.appealId);
                                    try {
                                      await onDecideAppeal(appeal.appealId, 'reject');
                                    } finally {
                                      setDecidingAppealId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer dark:text-rose-300"
                                >
                                  <XCircle className="h-3 w-3" />
                                  <span>Reject</span>
                                </button>
                              </div>
                            )}
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-[#4A4231] dark:text-[#D5CCB8]">
                          “{appeal.appealDetails}”
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 1. Compact Owner Admin Console (Users Ban / Verify / Restrict) */}
          <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 space-y-3 dark:bg-[#14120D]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1A160D] text-[#F5D77A] border border-[#D4AF37]/40">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Owner Admin Console
                  </h2>
                  <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                    {userCounts.all} signed-in · {userCounts.verified} verified ·{' '}
                    {userCounts.restricted} restricted · {userCounts.banned} banned
                  </p>
                </div>
              </div>

              {onRefreshAdminUsers && (
                <button
                  type="button"
                  onClick={onRefreshAdminUsers}
                  disabled={adminUsersLoading}
                  aria-label="Refresh users"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${adminUsersLoading ? 'animate-spin' : ''}`}
                  />
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A7F6A]" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search signed-in user email or name..."
                className="h-9 w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] pl-9 pr-3 text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
              />
            </div>

            <input
              type="text"
              maxLength={140}
              value={moderationReasonInput}
              onChange={(e) => setModerationReasonInput(e.target.value)}
              placeholder="Optional ban/restriction reason (applies to next Ban, Restrict, or Suspend)..."
              className="h-9 w-full rounded-xl border border-[#D4AF37]/20 bg-[#FAF7F0] px-3 text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${userCounts.all})` },
                  { id: 'verified', label: `Verified (${userCounts.verified})` },
                  { id: 'restricted', label: `Restricted (${userCounts.restricted})` },
                  { id: 'banned', label: `Banned (${userCounts.banned})` },
                  ...(userCounts.suspended > 0
                    ? [{ id: 'suspended' as const, label: `Suspended (${userCounts.suspended})` }]
                    : []),
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setUserStatusFilter(chip.id)}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    userStatusFilter === chip.id
                      ? 'bg-[#D4AF37] text-[#0A0906]'
                      : 'border border-[#D4AF37]/20 bg-[#FAF7F0] text-[#6E6552] hover:bg-[#D4AF37]/10 dark:bg-[#0B0A07] dark:text-[#D5CCB8]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {adminUsersError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 font-mono text-[11px] text-rose-700 dark:text-rose-200">
                {adminUsersError}
              </div>
            )}

            {adminUsersLoading && adminUsers.length === 0 ? (
              <div className="flex items-center gap-2 py-6 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
                <span>Loading users...</span>
              </div>
            ) : filteredAdminUsers.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#D4AF37]/25 py-6 text-center text-xs text-[#6E6552] dark:text-[#A89F8C]">
                No matching users found.
              </p>
            ) : (
              <div className="divide-y divide-[#D4AF37]/15 max-h-96 overflow-y-auto">
                {filteredAdminUsers.map((u) => {
                  const isSelf = u.email.trim().toLowerCase() === ownerEmail.trim().toLowerCase();
                  const busy = moderatingUserId === u.id;
                  return (
                    <div key={u.id} className="py-3 space-y-2">
                      {/* Action Row on Top */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {onModerateUser && !isSelf ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onModerateUser(
                                  u.id,
                                  u.status === 'banned' ? 'restore' : 'ban',
                                  {
                                    reason: moderationReasonInput.trim() || undefined,
                                    strict: true,
                                  }
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                                u.status === 'banned'
                                  ? 'border-rose-500 bg-rose-600 text-white'
                                  : 'border-rose-500/35 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300'
                              }`}
                            >
                              <Ban className="h-3 w-3" />
                              <span>{u.status === 'banned' ? 'Banned (Unban)' : 'Strict Ban'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onModerateUser(u.id, u.status === 'verified' ? 'restore' : 'verify')
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                                u.status === 'verified'
                                  ? 'border-[#1D9BF0] bg-[#1D9BF0] text-white'
                                  : 'border-[#1D9BF0]/45 bg-[#1D9BF0]/10 text-[#1D9BF0] hover:bg-[#1D9BF0]/20'
                              }`}
                            >
                              <UserCheck className="h-3 w-3" />
                              <span>{u.status === 'verified' ? 'Verified ✓' : 'Verify'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onModerateUser(
                                  u.id,
                                  u.status === 'restricted' ? 'restore' : 'restrict',
                                  { reason: moderationReasonInput.trim() || undefined }
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                                u.status === 'restricted'
                                  ? 'border-amber-500 bg-amber-500 text-[#0A0906]'
                                  : 'border-amber-500/35 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300'
                              }`}
                            >
                              <ShieldAlert className="h-3 w-3" />
                              <span>{u.status === 'restricted' ? 'Restricted' : 'Restrict'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onModerateUser(
                                  u.id,
                                  u.status === 'suspended' ? 'restore' : 'suspend',
                                  { reason: moderationReasonInput.trim() || undefined }
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                                u.status === 'suspended'
                                  ? 'border-orange-500 bg-orange-500 text-white'
                                  : 'border-orange-500/35 bg-orange-500/10 text-orange-700 hover:bg-orange-500/20 dark:text-orange-300'
                              }`}
                            >
                              <PauseCircle className="h-3 w-3" />
                              <span>{u.status === 'suspended' ? 'Suspended' : 'Suspend'}</span>
                            </button>
                          </div>
                        ) : (
                          <span className="rounded-full bg-[#D4AF37] px-2.5 py-0.5 font-mono text-[10px] font-black uppercase text-[#0A0906]">
                            Owner
                          </span>
                        )}

                        <span className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                          {u.lastSignInAt ? formatRelativeTime(u.lastSignInAt) : 'Never'}
                        </span>
                      </div>

                      {/* Identity & Wallet Summary */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-mono text-xs font-extrabold text-[#1A160D] truncate dark:text-[#FAF6EC]">
                              {u.email || u.id}
                            </p>
                            {(u.status === 'verified' || u.badgeColor) && (
                              <VerifiedBadge size="sm" color={u.badgeColor || 'blue'} />
                            )}
                            {u.strictBanned && (
                              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-rose-600 dark:text-rose-300">
                                STRICT BAN
                              </span>
                            )}
                            {u.lastIp && (
                              <span className="rounded bg-[#FAF7F0] px-1.5 py-0.5 font-mono text-[9.5px] text-[#6E6552] border border-[#D4AF37]/20 dark:bg-[#0B0A07] dark:text-[#A89F8C]">
                                {u.lastIp}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#6E6552] truncate tabular-nums dark:text-[#A89F8C]">
                            {u.fullName || 'VeriBox User'}
                            {u.authProvider ? ` · ${u.authProvider}` : ''}
                            {typeof u.accountAgeDays === 'number' ? ` · ${u.accountAgeDays}d old` : ''}
                            {` · ${u.mailboxCount} emails`}
                            {typeof u.totalDepositedNgn === 'number'
                              ? ` · ₦${u.totalDepositedNgn.toLocaleString()} dep`
                              : ''}
                            {typeof u.failedDepositAttempts === 'number' && u.failedDepositAttempts > 0
                              ? ` · ${u.failedDepositAttempts} failed dep`
                              : ''}
                            {u.moderationReason ? ` · ${u.moderationReason}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-xs font-black text-[#8A6208] tabular-nums dark:text-[#F5D77A]">
                            ₦{u.walletBalance.toLocaleString()}
                          </span>
                          {onGrantUserCoins && u.email && (
                            <button
                              type="button"
                              onClick={() => {
                                setDashEmail(u.email);
                                setDashFeedback(null);
                                document
                                  .getElementById('owner-dash-coins-section')
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }}
                              className="rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2 py-0.5 text-[10.5px] font-extrabold text-[#8A6208] hover:bg-[#D4AF37]/20 whitespace-nowrap shrink-0 cursor-pointer dark:text-[#F5D77A]"
                            >
                              Dash
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Unique AI Ban Script Inspector & Regenerator for Moderated Accounts */}
                      {!isSelf && (u.banScript || u.status === 'banned' || u.status === 'suspended') && (
                        <div className="pt-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {u.banScript && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedScriptUserId((prev) => (prev === u.id ? null : u.id))
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/30 px-2.5 py-1 text-[11px] font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 whitespace-nowrap shrink-0 cursor-pointer dark:text-[#F5D77A]"
                              >
                                <Eye className="h-3 w-3" />
                                <span>
                                  {expandedScriptUserId === u.id
                                    ? 'Hide AI Script'
                                    : `View AI Script (${u.banScript.caseId})`}
                                </span>
                              </button>
                            )}
                            {onRegenerateUserBanScript && (
                              <button
                                type="button"
                                disabled={regeneratingScriptUserId === u.id}
                                onClick={async () => {
                                  setRegeneratingScriptUserId(u.id);
                                  try {
                                    await onRegenerateUserBanScript(u.id);
                                    setExpandedScriptUserId(u.id);
                                  } finally {
                                    setRegeneratingScriptUserId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/25 px-2.5 py-1 text-[11px] font-bold text-[#6E6552] hover:bg-[#D4AF37]/10 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer dark:text-[#D5CCB8]"
                              >
                                {regeneratingScriptUserId === u.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3 w-3 text-[#D4AF37]" />
                                )}
                                <span>Regenerate Unique AI Script</span>
                              </button>
                            )}
                          </div>

                          {expandedScriptUserId === u.id && u.banScript && (
                            <div className="max-h-56 overflow-y-auto rounded-xl border border-rose-500/25 bg-[#FAF7F0] p-3 space-y-2 text-[11.5px] leading-relaxed text-[#4A4231] dark:bg-[#0B0A07] dark:text-[#D5CCB8]">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                                <span>{u.banScript.headline}</span>
                                <span className="font-mono text-[10px] text-[#6E6552] dark:text-[#A89F8C]">
                                  {u.banScript.category} · {u.banScript.generatedBy}
                                </span>
                              </div>
                              <p className="font-semibold text-[#1A160D] dark:text-[#FAF6EC]">
                                {u.banScript.summaryParagraph}
                              </p>
                              {u.banScript.paragraphs.map((p, idx) => (
                                <p key={idx}>{p}</p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 1b. Strict Visitor & IP / Email Blocker */}
          <section className="rounded-2xl border border-rose-500/30 bg-white p-4 space-y-3 dark:bg-[#14120D]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Ban className="h-4 w-4 text-rose-500 shrink-0" />
                <div>
                  <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Visitor &amp; IP / Email Blocker ({strictBans.length})
                  </h2>
                  <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                    Strictly block abusive visitors by IP address or email before they can use any VeriBox tool
                  </p>
                </div>
              </div>
            </div>

            {onBanVisitor && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setVisitorBanFeedback(null);
                  const cleanVal = visitorBanValue.trim();
                  if (!cleanVal) {
                    setVisitorBanFeedback({
                      type: 'error',
                      text: `Enter a valid ${visitorBanType === 'ip' ? 'IP address' : 'email address'} to block.`,
                    });
                    return;
                  }
                  const res = await onBanVisitor({
                    targetType: visitorBanType,
                    targetValue: cleanVal,
                    reason: visitorBanReason.trim() || undefined,
                  });
                  if (res.ok) {
                    setVisitorBanValue('');
                    setVisitorBanReason('');
                    setVisitorBanFeedback({
                      type: 'success',
                      text: `Blocked ${visitorBanType.toUpperCase()} "${cleanVal}" strictly.`,
                    });
                  } else {
                    setVisitorBanFeedback({
                      type: 'error',
                      text: res.error || 'Could not apply visitor ban.',
                    });
                  }
                }}
                className="space-y-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['ip', 'email'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setVisitorBanType(t)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        visitorBanType === t
                          ? 'bg-rose-600 text-white'
                          : 'border border-[#D4AF37]/25 bg-[#FAF7F0] text-[#6E6552] dark:bg-[#0B0A07] dark:text-[#D5CCB8]'
                      }`}
                    >
                      {t === 'ip' ? 'Ban Visitor IP' : 'Ban Email'}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={visitorBanValue}
                    onChange={(e) => setVisitorBanValue(e.target.value)}
                    placeholder={
                      visitorBanType === 'ip'
                        ? 'IP address (e.g. 102.89.40.12)'
                        : 'Email address (e.g. abuser@gmail.com)'
                    }
                    className="h-9 w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 font-mono text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-rose-500 focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                  />
                  <input
                    type="text"
                    maxLength={140}
                    value={visitorBanReason}
                    onChange={(e) => setVisitorBanReason(e.target.value)}
                    placeholder="Reason (optional)"
                    className="h-9 w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-rose-500 focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  {visitorBanFeedback ? (
                    <span
                      className={`text-[11px] font-semibold ${
                        visitorBanFeedback.type === 'success'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {visitorBanFeedback.text}
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#8A7F6A] dark:text-[#A89F8C]">
                      Blocks all API &amp; UI access immediately
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={banningVisitor}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-rose-500 disabled:opacity-60 cursor-pointer shrink-0"
                  >
                    {banningVisitor ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Ban className="h-3.5 w-3.5" />
                    )}
                    <span>Block Visitor</span>
                  </button>
                </div>
              </form>
            )}

            {strictBans.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#D4AF37]/20 py-4 text-center text-xs text-[#6E6552] dark:text-[#A89F8C]">
                No strict email or IP bans active.
              </p>
            ) : (
              <div className="divide-y divide-[#D4AF37]/15 max-h-60 overflow-y-auto">
                {strictBans.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold uppercase text-rose-600 dark:text-rose-300">
                          {entry.targetType}
                        </span>
                        <span className="font-mono text-xs font-bold text-[#1A160D] truncate dark:text-[#FAF6EC]">
                          {entry.targetValue}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6E6552] truncate dark:text-[#A89F8C]">
                        {entry.reason || 'Strict ban active'} · {formatRelativeTime(entry.createdAt)}
                      </p>
                    </div>
                    {onRemoveStrictBan && (
                      <button
                        type="button"
                        onClick={() => onRemoveStrictBan(entry.id)}
                        className="rounded-lg border border-[#D4AF37]/30 px-2.5 py-1 text-[11px] font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer shrink-0 dark:text-[#F5D77A]"
                      >
                        Unban
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2. Owner Transfer History (All Users) */}
          <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 space-y-3 dark:bg-[#14120D]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="h-4 w-4 text-[#D4AF37]" />
                <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  Transfer History ({adminTransfers.length})
                </h2>
              </div>
              {onRefreshAdminTransfers && (
                <button
                  type="button"
                  onClick={onRefreshAdminTransfers}
                  disabled={adminTransfersLoading}
                  aria-label="Refresh all transfers"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#D4AF37]/30 text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${adminTransfersLoading ? 'animate-spin' : ''}`}
                  />
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A7F6A]" />
              <input
                type="text"
                value={adminTransferSearch}
                onChange={(e) => setAdminTransferSearch(e.target.value)}
                placeholder="Search sender, recipient, reference, or details..."
                className="h-9 w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] pl-9 pr-3 text-xs text-[#1A160D] placeholder:text-[#8A7F6A] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'p2p_transfer', label: 'P2P' },
                  { id: 'deposit', label: 'Deposits' },
                  { id: 'debit', label: 'Spends' },
                  { id: 'refund', label: 'Refunds' },
                  { id: 'issues', label: 'Failed / Pending' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setAdminTransferFilter(chip.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    adminTransferFilter === chip.id
                      ? 'bg-[#D4AF37] text-[#0A0906]'
                      : 'border border-[#D4AF37]/20 bg-[#FAF7F0] text-[#6E6552] hover:bg-[#D4AF37]/10 dark:bg-[#0B0A07] dark:text-[#D5CCB8]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {adminTransfersError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 font-mono text-[11px] text-rose-700 dark:text-rose-200">
                {adminTransfersError}
              </div>
            )}

            {adminTransfersLoading && adminTransfers.length === 0 ? (
              <div className="flex items-center gap-2 py-5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
                <span>Loading transfer history...</span>
              </div>
            ) : filteredAdminTransfers.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#D4AF37]/25 py-5 text-center text-xs text-[#6E6552] dark:text-[#A89F8C]">
                {adminTransfers.length === 0
                  ? 'No wallet transfers recorded yet.'
                  : 'No transfers match this filter.'}
              </p>
            ) : (
              <div className="divide-y divide-[#D4AF37]/15 max-h-80 overflow-y-auto">
                {filteredAdminTransfers.map((tx) => {
                  const statusTone =
                    tx.status === 'failed' || tx.status === 'error'
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : tx.status === 'pending'
                        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
                  return (
                    <div key={tx.reference} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC] truncate">
                            {tx.senderLabel} → {tx.recipientLabel}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase shrink-0 ${statusTone}`}
                          >
                            {tx.status}
                          </span>
                        </div>
                        <span className="font-mono text-xs font-black tabular-nums text-[#8A6208] shrink-0 dark:text-[#F5D77A]">
                          ₦{tx.amount.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                        <span className="truncate">
                          {formatRelativeTime(tx.createdAt)} · {tx.details}
                        </span>
                        <span className="font-mono text-[10px]">{tx.reference.slice(-10)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. Compact Supabase Connection & Errors Card */}
          <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 space-y-3 dark:bg-[#14120D]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Database className="h-4 w-4 text-[#D4AF37] shrink-0" />
                <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  Supabase Status &amp; Errors
                </h2>
                {adminDiagnostics && (
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                      supabaseHealthy
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {supabaseHealthy ? 'Connected' : 'Error'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {adminDiagnostics?.supabaseProjectHost && (
                  <span className="hidden sm:inline font-mono text-[10px] text-[#6E6552] dark:text-[#A89F8C]">
                    {adminDiagnostics.supabaseProjectHost}
                  </span>
                )}
                {onRefreshAdmin && (
                  <button
                    type="button"
                    onClick={onRefreshAdmin}
                    disabled={adminLoading}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/35 px-2.5 py-1 text-[11px] font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${adminLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Check</span>
                  </button>
                )}
              </div>
            </div>

            {adminError && (typeof navigator === 'undefined' || navigator.onLine !== false) && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 font-mono text-[11px] text-rose-700 dark:text-rose-200">
                {adminError}
              </div>
            )}

            {/* Compact Table Chips */}
            {tableProbes.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tableProbes.map(({ name, probe }) => (
                  <span
                    key={name}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold ${
                      probe?.ok
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                    }`}
                  >
                    {probe?.ok ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    <span>{name}</span>
                    {probe?.ok && typeof probe.rowCount === 'number' && (
                      <span className="opacity-75">({probe.rowCount})</span>
                    )}
                  </span>
                ))}
              </div>
            )}

            {/* Recent App / Database / Webhook Errors */}
            <div className="rounded-xl border border-[#D4AF37]/20 bg-[#FAF7F0] p-3 space-y-2 dark:bg-[#0B0A07]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  Recent Errors ({recentErrors.length})
                </span>
                {recentErrors.length > 0 && onClearAdminAlerts && (
                  <button
                    type="button"
                    onClick={onClearAdminAlerts}
                    className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer dark:text-rose-400"
                  >
                    Clear Log
                  </button>
                )}
              </div>

              {recentErrors.length === 0 ? (
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  No Supabase, webhook, wallet, or routing errors detected.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {recentErrors.map((errItem) => (
                    <div
                      key={errItem.id}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-2.5 py-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold uppercase text-rose-700 dark:text-rose-300">
                          {errItem.source}
                          {errItem.code ? ` · ${errItem.code}` : ''}
                        </span>
                        <span className="font-mono text-[10px] text-[#6E6552] dark:text-[#A89F8C]">
                          {formatRelativeTime(errItem.timestamp)}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-rose-700 dark:text-rose-200 break-words">
                        {errItem.message}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Collapsible System Readiness Check (non-polluting: does not insert emails or fake codes) */}
            {onTestInbound && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowInboundTools((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-xl border border-[#D4AF37]/20 px-3 py-2 text-xs font-bold text-[#6E6552] hover:bg-[#D4AF37]/5 cursor-pointer dark:text-[#D5CCB8]"
                >
                  <span>System Readiness Check &amp; DNS</span>
                  {showInboundTools ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>

                {showInboundTools && (
                  <div className="mt-2.5 space-y-2.5 rounded-xl border border-[#D4AF37]/20 bg-[#FAF7F0] p-3 dark:bg-[#0B0A07]">
                    <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                      Verifies Resend API key, Svix webhook signature check, Supabase schema, custom domain routing, and DNS without creating fake codes or inserting emails.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={testAddress}
                        onChange={(e) => setTestAddress(e.target.value)}
                        placeholder={`Optional mailbox check (e.g. user@${emailDomain})`}
                        className="min-h-[36px] flex-1 rounded-lg border border-[#D4AF37]/25 bg-white px-2.5 font-mono text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                      />
                      <button
                        type="button"
                        disabled={testingInbound}
                        onClick={() => onTestInbound(testAddress)}
                        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
                      >
                        {testingInbound ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>{testingInbound ? 'Checking...' : 'Check Readiness'}</span>
                      </button>
                    </div>
                    {adminTestError && (
                      <p className="font-mono text-[11px] text-rose-600 dark:text-rose-300 break-words">
                        {adminTestError}
                      </p>
                    )}
                    {adminTestResult && (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                          <span
                            className={`rounded px-1.5 py-0.5 font-bold ${
                              adminTestResult.ready === false ||
                              (typeof adminTestResult.ready !== 'boolean' &&
                                adminTestResult.httpStatus >= 400)
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {adminTestResult.ready === false ? 'NOT READY' : 'READY'} · Svix Probe HTTP {adminTestResult.httpStatus || 'ERR'} · {adminTestResult.latencyMs}ms
                          </span>
                        </div>
                        {Array.isArray(adminTestResult.checks) && adminTestResult.checks.length > 0 && (
                          <div className="space-y-1">
                            {adminTestResult.checks.map((item) => (
                              <div
                                key={item.key}
                                className={`rounded-lg border px-2 py-1 font-mono text-[10px] break-words ${
                                  item.ok === true
                                    ? 'border-emerald-500/25 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                                    : item.ok === false
                                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                                      : 'border-amber-500/25 bg-amber-500/5 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                <span className="font-bold">
                                  [{item.ok === true ? 'OK' : item.ok === false ? 'ERR' : 'SKIP'}] {item.label}:
                                </span>{' '}
                                {item.error || item.detail}
                              </div>
                            ))}
                          </div>
                        )}
                        {adminTestResult.dnsCheck && !adminTestResult.dnsCheck.spfOk && (
                          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-2.5 text-[10px] text-rose-700 dark:text-rose-200 space-y-1.5">
                            <p className="font-bold flex items-center gap-1.5">
                              <AlertTriangle className="h-3 w-3 shrink-0 text-rose-600" />
                              <span>Missing Root SPF TXT Record on Cloudflare DNS</span>
                            </p>
                            <p className="opacity-95 leading-relaxed">
                              Do <strong>NOT</strong> turn on Cloudflare Email Routing (it conflicts with Resend MX records). Instead go to <strong>Cloudflare → DNS → Records → Add TXT</strong> with Name <code className="font-mono">@</code> and Content:
                            </p>
                            <div className="flex items-center justify-between gap-2 rounded bg-white/80 px-2 py-1 font-mono dark:bg-[#14120D]">
                              <span className="font-bold select-all break-all">
                                {adminTestResult.dnsCheck.recommendedSpfRecord || recommendedSpf}
                              </span>
                              <button
                                type="button"
                                onClick={handleCopySpf}
                                className="shrink-0 rounded bg-[#D4AF37] px-2 py-0.5 text-[10px] font-extrabold text-[#0A0906] cursor-pointer"
                              >
                                {copiedSpf ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 4. Domain Trust (Cloudflare DNS Fix) & Gmail Two-Way Warmup */}
          <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 space-y-3 dark:bg-[#14120D]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
                <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                  Domain Trust &amp; Two-Way Gmail Chat
                </h2>
              </div>
              {typeof adminDiagnostics?.dnsCheck?.trustScore === 'number' && (
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                    adminDiagnostics.dnsCheck.trustScore >= 90
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  DNS Trust: {adminDiagnostics.dnsCheck.trustScore}/100
                </span>
              )}
            </div>

            {adminDiagnostics?.dnsCheck && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] font-mono">
                <div className="rounded-lg border border-[#D4AF37]/20 bg-[#FAF7F0] px-2.5 py-1.5 dark:bg-[#0B0A07]">
                  <p className="text-[#6E6552] dark:text-[#A89F8C]">Resend MX</p>
                  <p className={adminDiagnostics.dnsCheck.mxOk ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-rose-600'}>
                    {adminDiagnostics.dnsCheck.mxOk ? 'Active' : 'Missing'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#D4AF37]/20 bg-[#FAF7F0] px-2.5 py-1.5 dark:bg-[#0B0A07]">
                  <p className="text-[#6E6552] dark:text-[#A89F8C]">Root SPF (@)</p>
                  <p className={adminDiagnostics.dnsCheck.spfOk ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-rose-600'}>
                    {adminDiagnostics.dnsCheck.spfOk ? 'Valid' : 'Missing'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#D4AF37]/20 bg-[#FAF7F0] px-2.5 py-1.5 dark:bg-[#0B0A07]">
                  <p className="text-[#6E6552] dark:text-[#A89F8C]">Resend DKIM</p>
                  <p className={adminDiagnostics.dnsCheck.dkimOk ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-amber-600'}>
                    {adminDiagnostics.dnsCheck.dkimOk ? 'Verified' : 'Pending'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#D4AF37]/20 bg-[#FAF7F0] px-2.5 py-1.5 dark:bg-[#0B0A07]">
                  <p className="text-[#6E6552] dark:text-[#A89F8C]">DMARC</p>
                  <p className={adminDiagnostics.dnsCheck.dmarcOk ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-amber-600'}>
                    {adminDiagnostics.dnsCheck.dmarcOk ? 'Configured' : 'Missing'}
                  </p>
                </div>
              </div>
            )}

            {adminDiagnostics?.dnsCheck && !adminDiagnostics.dnsCheck.spfOk && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-[11px] text-rose-800 dark:text-rose-200 space-y-2">
                <p className="font-extrabold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  <span>Cloudflare Fix: Add Root SPF in DNS → Records (Not Email Routing)</span>
                </p>
                <p className="leading-relaxed">
                  Cloudflare Email Routing fails with <em>&quot;Existing non-Cloudflare MX records conflict&quot;</em> because Resend already owns your MX records. Leave Email Routing turned OFF and open <strong>Cloudflare → DNS → Records → Add record</strong> (Type: <strong>TXT</strong>, Name: <strong>@</strong>):
                </p>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/25 bg-white/90 px-2.5 py-1.5 font-mono dark:bg-[#0B0A07]">
                  <span className="font-bold text-[#1A160D] dark:text-[#F5D77A] select-all break-all">
                    {recommendedSpf}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySpf}
                    className="inline-flex items-center gap-1 shrink-0 rounded-md bg-[#D4AF37] px-2.5 py-1 text-[10px] font-extrabold text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                  >
                    {copiedSpf ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedSpf ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}

            {onSendEmail && (
              <div className="rounded-xl border border-[#D4AF37]/20 bg-[#FAF7F0] p-3 space-y-2 dark:bg-[#0B0A07]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Send Warmup Email to Gmail (Real Resend Outbound)
                  </span>
                  <span className="font-mono text-[10px] text-[#6E6552] dark:text-[#A89F8C]">
                    Two-way reply enabled
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="email"
                    value={warmupFrom}
                    onChange={(e) => setWarmupFrom(e.target.value)}
                    placeholder={`From (@${emailDomain})`}
                    className="h-9 rounded-lg border border-[#D4AF37]/25 bg-white px-2.5 font-mono text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                  />
                  <input
                    type="email"
                    value={warmupTo}
                    onChange={(e) => setWarmupTo(e.target.value)}
                    placeholder="Recipient Gmail (e.g. name@gmail.com)"
                    className="h-9 rounded-lg border border-[#D4AF37]/25 bg-white px-2.5 font-mono text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                  />
                </div>
                <input
                  type="text"
                  value={warmupSubject}
                  onChange={(e) => setWarmupSubject(e.target.value)}
                  placeholder="Subject"
                  className="h-9 w-full rounded-lg border border-[#D4AF37]/25 bg-white px-2.5 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                />
                <textarea
                  rows={2}
                  value={warmupText}
                  onChange={(e) => setWarmupText(e.target.value)}
                  placeholder="Write a conversational message to Gmail..."
                  className="w-full rounded-lg border border-[#D4AF37]/25 bg-white p-2.5 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={warmupSending}
                    onClick={() => void handleSendWarmup()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
                  >
                    {warmupSending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{warmupSending ? 'Sending...' : 'Send to Gmail'}</span>
                  </button>
                  {warmupStatus && (
                    <p
                      className={`text-[11px] font-semibold ${
                        warmupStatus.ok
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {warmupStatus.text}
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Android APK & Standalone Full-Screen Verification */}
          {onSaveAndroidApkConfig && (
            <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 space-y-3 dark:bg-[#14120D]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                    <Smartphone className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                      Android APK &amp; Browser-Free Mode
                    </h2>
                    <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                      Link your APK package &amp; SHA-256 fingerprint to serve{' '}
                      <span className="font-mono">/.well-known/assetlinks.json</span> so your APK hides browser bars
                    </p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                    androidApkConfig?.configured
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {androidApkConfig?.configured ? 'APK Verified' : 'Optional TWA Link'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={apkPackageInput}
                  onChange={(e) => setApkPackageInput(e.target.value)}
                  placeholder="Package name (e.g. ng.name.veribox.app)"
                  className="h-10 rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 font-mono text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
                <input
                  type="text"
                  value={apkShaInput}
                  onChange={(e) => setApkShaInput(e.target.value)}
                  placeholder="SHA-256 Fingerprint (AA:BB:CC:...)"
                  className="h-10 rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 font-mono text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
              </div>

              {apkConfigFeedback && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    apkConfigFeedback.type === 'success'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {apkConfigFeedback.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        `${window.location.origin}/manifest.json`,
                        'Web Manifest URL'
                      )
                    }
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 px-3 py-1.5 text-xs font-bold text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#D5CCB8] cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Web Manifest URL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        `${window.location.origin}/.well-known/assetlinks.json`,
                        'AssetLinks URL'
                      )
                    }
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#D4AF37]/30 px-3 py-1.5 text-xs font-bold text-[#6E6552] hover:bg-[#D4AF37]/10 dark:text-[#D5CCB8] cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy AssetLinks URL</span>
                  </button>
                </div>
                <button
                  type="button"
                  disabled={savingApkConfig}
                  onClick={async () => {
                    setApkConfigFeedback(null);
                    setSavingApkConfig(true);
                    const result = await onSaveAndroidApkConfig({
                      packageName: apkPackageInput,
                      sha256Fingerprint: apkShaInput,
                    });
                    setSavingApkConfig(false);
                    if (result.ok) {
                      setApkConfigFeedback({
                        type: 'success',
                        text: 'Saved! /.well-known/assetlinks.json is now live for your Android APK.',
                      });
                    } else {
                      setApkConfigFeedback({
                        type: 'error',
                        text: result.error || 'Failed to save Android APK config',
                      });
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
                >
                  {savingApkConfig ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  <span>{savingApkConfig ? 'Saving...' : 'Save APK AssetLinks'}</span>
                </button>
              </div>
            </section>
          )}

          {/* Real-Time App Upgrade Notification Broadcast */}
          {onPublishAppRelease && (
            <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 space-y-3 dark:bg-[#14120D]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#8A6208] dark:text-[#F5D77A]">
                  <Rocket className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Publish App Upgrade Alert
                  </h2>
                  <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                    GitHub &amp; Vercel deploys auto-notify users once; send a custom upgrade notice anytime
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <input
                  type="text"
                  value={releaseTitleInput}
                  onChange={(e) => setReleaseTitleInput(e.target.value)}
                  placeholder="Upgrade title (e.g. New VeriBox Upgrade Live)"
                  className="h-10 w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 text-xs font-semibold text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
                <input
                  type="text"
                  value={releaseNotesInput}
                  onChange={(e) => setReleaseNotesInput(e.target.value)}
                  placeholder="What changed? (shown in real-time notification)"
                  className="h-10 w-full rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] px-3 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
              </div>

              {releaseFeedback && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    releaseFeedback.type === 'success'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {releaseFeedback.text}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={publishingRelease}
                  onClick={async () => {
                    setReleaseFeedback(null);
                    setPublishingRelease(true);
                    const result = await onPublishAppRelease({
                      title: releaseTitleInput,
                      notes: releaseNotesInput,
                    });
                    setPublishingRelease(false);
                    if (result.ok) {
                      setReleaseFeedback({
                        type: 'success',
                        text: 'Sent! Connected users received a one-time real-time notification to enter the upgraded app.',
                      });
                    } else {
                      setReleaseFeedback({
                        type: 'error',
                        text: result.error || 'Failed to publish upgrade notice',
                      });
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
                >
                  {publishingRelease ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Rocket className="h-3.5 w-3.5" />
                  )}
                  <span>{publishingRelease ? 'Publishing...' : 'Notify Users of Upgrade'}</span>
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Clean Bottom Action Bar (like reference screenshots) */}
      <div className="flex items-center gap-2.5 pt-1">
        {isAuthenticated ? (
          <>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-[#D4AF37]/30 bg-white px-4 py-2 text-xs font-extrabold text-rose-600 transition-colors hover:bg-rose-500/10 cursor-pointer dark:bg-[#14120D] dark:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#1A160D] px-4 py-2 text-xs font-extrabold text-[#F5D77A] transition-colors hover:bg-[#2A2418] cursor-pointer dark:bg-[#D4AF37] dark:text-[#0A0906] dark:hover:bg-[#E5C150]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Home</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-4 py-2 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
          >
            <span>Get Started</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
