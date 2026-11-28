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

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

export function detectStandaloneOrApkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const isStandaloneDisplay =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    const isAndroidTwaReferrer =
      typeof document !== 'undefined' &&
      typeof document.referrer === 'string' &&
      document.referrer.startsWith('android-app://');

    const ua = window.navigator.userAgent || '';
    const win = window as unknown as {
      Android?: unknown;
      ReactNativeWebView?: unknown;
      VeriBoxAndroid?: unknown;
    };
    const isAndroidWebViewApk =
      (/\bAndroid\b/i.test(ua) && /\bwv\b/i.test(ua)) ||
      Boolean(win.Android || win.ReactNativeWebView || win.VeriBoxAndroid);

    return isStandaloneDisplay || isAndroidTwaReferrer || isAndroidWebViewApk;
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

  useEffect(() => {
    const syncMode = () => {
      const standalone = detectStandaloneOrApkMode();
      if (standalone !== sharedInstalled) {
        sharedInstalled = standalone;
        if (typeof document !== 'undefined') {
          document.documentElement.dataset.appMode = standalone ? 'standalone' : 'browser';
        }
      }
      setTick((t) => t + 1);
    };

    const ua = (window.navigator.userAgent || '').toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));
    setIsInAppBrowser(
      /fban|fbav|instagram|whatsapp|telegram|tiktok|musical_ly|snapchat|line\//.test(ua)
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

  return {
    isInstallable: Boolean(sharedDeferredPrompt),
    isInstalled: sharedInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
