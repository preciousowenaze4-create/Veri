import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

const DISMISS_STORAGE_KEY = 'veribox_pwa_banner_dismissed_at';

function buildChromeIntentHref(): string {
  if (typeof window === 'undefined') return '#';
  const host = window.location.host;
  const path = window.location.pathname || '/';
  const search = window.location.search || '';
  return `intent://${host}${path}${search}#Intent;scheme=https;package=com.android.chrome;end`;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isInAppOrCustomTab,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) return null;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  if (isInstallable && !isInAppOrCustomTab) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37] px-4 py-2 text-xs font-extrabold text-[#0A0906] shadow-sm transition-colors hover:bg-[#E5C150] whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{compact ? 'Install App' : 'Install VeriBox App'}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3.5 py-2 text-xs font-semibold text-[#8A6208] transition-colors hover:bg-[#D4AF37]/20 whitespace-nowrap shrink-0 dark:text-[#F5D77A] cursor-pointer"
      >
        <Smartphone className="h-3.5 w-3.5 shrink-0" />
        <span>{compact ? 'Install App' : 'Install Mobile App'}</span>
      </button>

      {showGuide && (
        <div
          data-custom-backdrop="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Install VeriBox App"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#D4AF37]/35 bg-white p-5 shadow-2xl dark:bg-[#14120D]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="VeriBox"
                  className="h-9 w-9 rounded-xl border border-[#D4AF37]/40"
                />
                <h3 className="font-display text-base font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                  Install VeriBox Full-Screen
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#6E6552] hover:bg-black/5 dark:text-[#A89F8C] dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-3 space-y-2 text-sm text-[#4F4736] dark:text-[#D5CCB8]">
                <li>
                  1. Tap the <strong>Share</strong> icon in Safari.
                </li>
                <li>
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  3. Tap <strong>Add</strong> to launch VeriBox full-screen with no browser bar.
                </li>
              </ol>
            ) : isInAppOrCustomTab ? (
              <div className="mt-3 space-y-3">
                <p className="text-xs leading-relaxed text-[#4F4736] dark:text-[#D5CCB8]">
                  You are viewing VeriBox inside an in-app tab (which shows the top X/Share bar and creates shortcuts with a browser icon). Open in <strong>Google Chrome</strong> first to install the real standalone app:
                </p>
                <ol className="space-y-1.5 text-xs text-[#4F4736] dark:text-[#D5CCB8]">
                  <li>1. Tap <strong>Open in Chrome</strong> below (or tap <strong>⋮ → Open in Chrome</strong>).</li>
                  <li>2. In Chrome, tap <strong>Install VeriBox App</strong> (or <strong>⋮ → Add to Home screen → Install</strong>).</li>
                  <li>3. Wait ~5 seconds for Android to finish installing — it opens full-screen with no browser icon badge.</li>
                </ol>
                <div className="flex flex-col gap-2">
                  {isAndroid && (
                    <a
                      href={buildChromeIntentHref()}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-3 py-2 text-xs font-black text-[#0A0906] hover:bg-[#E5C150]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open in Chrome</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-2 text-xs font-bold text-[#8A6208] dark:text-[#F5D77A] cursor-pointer"
                  >
                    {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedUrl ? 'Link Copied! Paste in Chrome' : 'Copy App Link for Chrome'}</span>
                  </button>
                </div>
              </div>
            ) : isAndroid ? (
              <div className="mt-3 space-y-2.5 text-sm text-[#4F4736] dark:text-[#D5CCB8]">
                <p className="text-xs leading-relaxed">
                  Install VeriBox as a real standalone Android app (no top bar, no browser icon badge):
                </p>
                <ol className="space-y-2 text-xs">
                  <li>
                    1. Tap Chrome’s <strong>⋮</strong> menu in the top corner.
                  </li>
                  <li>
                    2. Tap <strong>Add to Home screen</strong> → choose <strong>Install</strong> (never “Create shortcut”).
                  </li>
                  <li>
                    3. Wait a few seconds for Android to finish installing, then open VeriBox from your app drawer — no X/Share bar will appear.
                  </li>
                </ol>
              </div>
            ) : (
              <ol className="mt-3 space-y-2 text-sm text-[#4F4736] dark:text-[#D5CCB8]">
                <li>1. Open your browser menu (three dots in the corner).</li>
                <li>
                  2. Tap <strong>Install app</strong> or <strong>Add to Home screen → Install</strong>.
                </li>
                <li>3. Launch VeriBox from your home screen in standalone full-screen mode.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[44px] w-full rounded-xl bg-[#D4AF37] px-4 py-2 text-sm font-bold text-[#0A0906] transition-colors hover:bg-[#E5C150] cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function AndroidInstallBanner() {
  const {
    isInstallable,
    isInstalled,
    isAndroid,
    isInAppOrCustomTab,
    install,
  } = usePWAInstall();
  const [dismissed, setDismissed] = useState(() => {
    try {
      const ts = Number(localStorage.getItem(DISMISS_STORAGE_KEY) || '0');
      return ts > 0 && Date.now() - ts < 1000 * 60 * 60 * 12;
    } catch {
      return false;
    }
  });
  const [copied, setCopied] = useState(false);

  // Never show when already running as a genuine standalone PWA or verified APK
  if (isInstalled) return null;
  // Always keep Custom Tab alert visible even if previously dismissed, so users stuck in X/Share mode see how to escape
  if (!isInAppOrCustomTab && dismissed) return null;
  if (!isInstallable && !isAndroid) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-3 pt-2.5 sm:px-6">
      <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#D4AF37]/40 bg-[#14120D] px-3.5 py-2.5 text-[#FAF6EC] shadow-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="VeriBox"
            className="h-9 w-9 shrink-0 rounded-xl border border-[#D4AF37]/50 object-cover"
          />
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[#F5D77A] truncate">
              {isInAppOrCustomTab
                ? 'Open in Chrome to Hide Top Browser Bar'
                : 'Install VeriBox Full-Screen App'}
            </p>
            <p className="text-[11px] text-[#D5CCB8] leading-snug">
              {isInAppOrCustomTab
                ? 'This view is an in-app browser tab (X / Share bar). Open in Chrome → Install for true standalone app.'
                : isInstallable
                  ? 'Installs standalone with no browser icon badge or top bar'
                  : 'In Chrome tap ⋮ → Add to Home screen → Install (not Create shortcut)'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isInAppOrCustomTab ? (
            <a
              href={buildChromeIntentHref()}
              onClick={() => {
                void navigator.clipboard?.writeText(window.location.origin).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                });
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{copied ? 'Copied' : 'Open Chrome'}</span>
            </a>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3 py-1.5 text-xs font-black text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </button>
          ) : (
            <PWAInstallButton compact />
          )}

          {!isInAppOrCustomTab && (
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss install banner"
              className="flex min-h-[36px] min-w-[32px] items-center justify-center rounded-lg text-[#A89F8C] hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
