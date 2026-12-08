import { ArrowRight, BellRing, Check, Copy, Mail, Phone, Rocket, Volume2, Wallet, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  getNotificationPermission,
  requestPhoneNotificationsNow,
  type RealtimeNotificationItem,
} from '../utils/realtimeNotifications';
import { AppLogo } from './AppLogo';

interface PhoneNotificationAccessBannerProps {
  userId?: string | null;
  email?: string | null;
  getAccessToken: () => Promise<string | null>;
  onResult?: (granted: boolean, message: string) => void;
}

export function PhoneNotificationAccessBanner({
  userId,
  email,
  getAccessToken,
  onResult,
}: PhoneNotificationAccessBannerProps) {
  const [permission, setPermission] = useState(() => getNotificationPermission());
  const [busy, setBusy] = useState(false);
  const [dismissedDenied, setDismissedDenied] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setPermission(getNotificationPermission());
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  if (permission === 'unsupported' || permission === 'granted') {
    return null;
  }

  if (permission === 'denied' && dismissedDenied) {
    return null;
  }

  const handleEnableClick = async () => {
    setBusy(true);
    try {
      const accessToken = await getAccessToken().catch(() => null);
      const res = await requestPhoneNotificationsNow({
        userId,
        email,
        accessToken,
      });
      setPermission(res.permission);
      if (res.permission === 'granted') {
        onResult?.(
          true,
          'Phone notifications enabled! Incoming codes, emails, and updates will pop up and sound on your phone.'
        );
      } else if (res.permission === 'denied') {
        onResult?.(
          false,
          'Notification access is blocked in browser/phone settings. Allow notifications in site/app settings to hear alerts.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-2.5 w-full max-w-7xl px-3 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#D4AF37]/45 bg-[#14110A] px-3.5 py-2.5 text-[#FAF6EC] shadow-md">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/20 text-[#F5D77A]">
            {permission === 'denied' ? (
              <BellRing className="h-4 w-4 text-amber-400" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[#F5D77A]">
              {permission === 'denied'
                ? 'Phone Notifications Blocked'
                : 'Turn On Phone Screen & Sound Alerts'}
            </p>
            <p className="text-[11px] leading-snug text-[#D5CCB8]">
              {permission === 'denied'
                ? 'Open browser/Android App Info -> Notifications and allow VeriBox so codes pop up and ring on your phone.'
                : 'Allow real phone notifications so SMS codes, emails & app updates pop up and ring like WhatsApp even when minimized.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {permission === 'default' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnableClick()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>{busy ? 'Enabling...' : 'Allow Notifications'}</span>
            </button>
          )}
          {permission === 'denied' && (
            <button
              type="button"
              onClick={() => setDismissedDenied(true)}
              aria-label="Dismiss notification hint"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#D5CCB8] hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface RealtimeNotificationCenterProps {
  items: RealtimeNotificationItem[];
  onDismiss: (item: RealtimeNotificationItem) => void;
  onAction: (item: RealtimeNotificationItem) => void;
  onCopyCode: (code: string) => void;
}

export function RealtimeNotificationCenter({
  items,
  onDismiss,
  onAction,
  onCopyCode,
}: RealtimeNotificationCenterProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(0.6rem+env(safe-area-inset-top,0px))] z-50 mx-auto flex w-[calc(100%-1.25rem)] max-w-md flex-col gap-2"
    >
      {items.map((item) => {
        const Icon =
          item.kind === 'sms'
            ? Phone
            : item.kind === 'email'
              ? Mail
              : item.kind === 'update'
                ? Rocket
                : Wallet;

        const accentClass =
          item.kind === 'update'
            ? 'border-[#D4AF37] bg-[#14110A] text-[#FAF6EC] shadow-2xl shadow-[#D4AF37]/20'
            : 'border-[#D4AF37]/50 bg-white/95 text-[#1A160D] shadow-2xl dark:bg-[#14120D]/95 dark:text-[#FAF6EC]';

        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto rounded-2xl border p-3.5 backdrop-blur-md animate-in fade-in slide-in-from-top-3 duration-200 ${accentClass}`}
          >
            <div className="flex items-start gap-2.5">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/50 bg-[#0A0906]">
                {item.brandId || item.brandName ? (
                  <AppLogo
                    id={item.brandId || item.brandName || 'other'}
                    name={item.brandName || item.brandId || 'App'}
                    size="lg"
                  />
                ) : (
                  <img
                    src="/pwa-192x192.png"
                    alt="VeriBox"
                    className="h-full w-full rounded-xl object-cover"
                  />
                )}
                <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#0A0906] bg-[#D4AF37] text-[#0A0906]">
                  <Icon className="h-2.5 w-2.5 stroke-[2.5]" />
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p
                    className={`text-xs font-extrabold truncate ${
                      item.kind === 'update'
                        ? 'text-[#F5D77A]'
                        : 'text-[#8A6208] dark:text-[#F5D77A]'
                    }`}
                  >
                    {item.title}
                  </p>
                  <button
                    type="button"
                    onClick={() => onDismiss(item)}
                    aria-label="Dismiss notification"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg opacity-70 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <p
                  className={`mt-0.5 text-xs leading-snug break-words ${
                    item.kind === 'update'
                      ? 'text-[#E8DFCA]'
                      : 'text-[#4F4736] dark:text-[#D5CCB8]'
                  }`}
                >
                  {item.body}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {item.code && (
                    <button
                      type="button"
                      onClick={() => {
                        onCopyCode(item.code!);
                        setCopiedId(item.id);
                        window.setTimeout(() => setCopiedId(null), 1800);
                      }}
                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-2.5 py-1 font-mono text-xs font-black text-[#8A6208] hover:bg-[#D4AF37]/25 dark:text-[#F5D77A] cursor-pointer"
                    >
                      {copiedId === item.id ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedId === item.id ? 'Copied!' : item.code}</span>
                    </button>
                  )}

                  {item.actionLabel && (
                    <button
                      type="button"
                      onClick={() => onAction(item)}
                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3 py-1 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                    >
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
