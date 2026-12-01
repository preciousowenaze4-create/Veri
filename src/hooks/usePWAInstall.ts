import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

// Module-level singleton capture so `beforeinstallprompt` is never missed
// even when install buttons mount later inside drawers or profile tabs.
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedInstalled = false;
const subscribers = new Set<() => void>();

const NON_APK_ANDROID_REFERRERS = [
  'com.whatsapp',
  'org.telegram',
  'com.facebook',
  'com.instagram',
  'com.twitter',
  'com.snapchat',
  'com.zhiliaoapp',
  'com.ss.android.ugc',
  'com.google.android.gm',
  'com.google.android.apps.messaging',
  'com.google.android.googlequicksearchbox',
  'com.android.chrome',
  'com.sec.android.app.sbrowser',
  'com.opera',
  'com.brave',
  'org.mozilla',
];

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

export function detectAndroidCustomTabContext(): {
  isCustomTab: boolean;
  isBrowserMode: boolean;
  referrerPackage: string | null;
} {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { isCustomTab: false, isBrowserMode: true, referrerPackage: null };
  }
  try {
    const isStandaloneDisplay =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    const isBrowserMode = !isStandaloneDisplay;
    const ref = typeof document.referrer === 'string' ? document.referrer : '';
    const refMatch = ref.match(/^android-app:\/\/([^/]+)/i);
    const referrerPackage = refMatch?.[1]?.toLowerCase() || null;

    // A Chrome Custom Tab launched from WhatsApp/Telegram/etc., OR an unverified TWA APK
    // that fell back to Custom Tab toolbar, has an android-app:// referrer while still
    // reporting browser/non-standalone display mode.
    const isCustomTab = Boolean(referrerPackage && isBrowserMode);
    return { isCustomTab, isBrowserMode, referrerPackage };
  } catch {
    return { isCustomTab: false, isBrowserMode: true, referrerPackage: null };
  }
}

export function detectStandaloneOrApkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const isStandaloneDisplay =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    const ua = window.navigator.userAgent || '';
    const win = window as unknown as {
      Android?: unknown;
      ReactNativeWebView?: unknown;
      VeriBoxAndroid?: unknown;
    };
    const isAndroidWebViewApk =
      (/\bAndroid\b/i.test(ua) && /\bwv\b/i.test(ua)) ||
      Boolean(win.Android || win.ReactNativeWebView || win.VeriBoxAndroid);

    if (isStandaloneDisplay || isAndroidWebViewApk) {
      return true;
    }

    // Only count an android-app:// referrer as standalone TWA if display-mode is NOT browser
    // AND it isn't a known messaging/browser app opening a link in a Custom Tab.
    const ref = typeof document !== 'undefined' ? document.referrer || '' : '';
    if (ref.startsWith('android-app://') && !window.matchMedia('(display-mode: browser)').matches) {
      const pkg = ref.slice('android-app://'.length).split('/')[0].toLowerCase();
      const isThirdPartyAppLink = NON_APK_ANDROID_REFERRERS.some((prefix) => pkg.startsWith(prefix));
      if (!isThirdPartyAppLink) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

if (typeof window !== 'undefined') {
  sharedInstalled = detectStandaloneOrApkMode();
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.appMode = sharedInstalled ? 'standalone' : 'browser';
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    sharedInstalled = true;
    sharedDeferredPrompt = null;
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.appMode = 'standalone';
    }
    notifySubscribers();
  });
}

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);
  const [isCustomTab, setIsCustomTab] = useState(false);
  const [referrerPackage, setReferrerPackage] = useState<string | null>(null);

  useEffect(() => {
    const syncMode = () => {
      const standalone = detectStandaloneOrApkMode();
      if (standalone !== sharedInstalled) {
        sharedInstalled = standalone;
        if (typeof document !== 'undefined') {
          document.documentElement.dataset.appMode = standalone ? 'standalone' : 'browser';
        }
      }
      const tabCtx = detectAndroidCustomTabContext();
      setIsCustomTab(tabCtx.isCustomTab);
      setReferrerPackage(tabCtx.referrerPackage);
      setTick((t) => t + 1);
    };

    const ua = (window.navigator.userAgent || '').toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));
    setIsInAppBrowser(
      /fban|fbav|instagram|whatsapp|telegram|tiktok|musical_ly|snapchat|line\/|\bwv\b/.test(ua)
    );

    const listener = () => setTick((t) => t + 1);
    subscribers.add(listener);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    mediaQuery.addEventListener?.('change', syncMode);
    syncMode();

    return () => {
      subscribers.delete(listener);
      mediaQuery.removeEventListener?.('change', syncMode);
    };
  }, []);

  const install = async () => {
    if (!sharedDeferredPrompt) return false;
    await sharedDeferredPrompt.prompt();
    const { outcome } = await sharedDeferredPrompt.userChoice;
    if (outcome === 'accepted') {
      sharedInstalled = true;
      sharedDeferredPrompt = null;
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.appMode = 'standalone';
      }
      notifySubscribers();
      return true;
    }
    return false;
  };

  const isInAppOrCustomTab = isInAppBrowser || isCustomTab;

  return {
    isInstallable: Boolean(sharedDeferredPrompt),
    isInstalled: sharedInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    isCustomTab,
    isInAppOrCustomTab,
    referrerPackage,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const syncNavigator = () => {
      if (typeof navigator !== 'undefined') {
        setIsOnline(navigator.onLine !== false);
      }
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onConnectivityHint = (event: Event) => {
      const detail = (event as CustomEvent<{ online?: boolean }>).detail;
      if (typeof detail?.online === 'boolean') {
        if (!detail.online || typeof navigator === 'undefined' || navigator.onLine !== false) {
          setIsOnline(detail.online);
        }
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('veribox:connectivity', onConnectivityHint);
    window.addEventListener('focus', syncNavigator);
    document.addEventListener('visibilitychange', syncNavigator);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('veribox:connectivity', onConnectivityHint);
      window.removeEventListener('focus', syncNavigator);
      document.removeEventListener('visibilitychange', syncNavigator);
    };
  }, []);

  return isOnline;
}
