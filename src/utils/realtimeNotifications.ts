export type RealtimeNotificationKind = 'sms' | 'email' | 'update' | 'wallet';

export interface RealtimeNotificationItem {
  id: string;
  kind: RealtimeNotificationKind;
  title: string;
  body: string;
  code?: string | null;
  actionLabel?: string;
  targetTab?: 'home' | 'numbers' | 'profile';
  emailMessageId?: string;
  orderId?: number;
  versionKey?: string;
  createdAt: number;
  sticky?: boolean;
}

const SEEN_UPDATE_KEY_STORAGE = 'veribox_notified_update_key';
let audioCtxRef: AudioContext | null = null;
let permissionListenerAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtxRef) {
      audioCtxRef = new AudioCtx();
    }
    if (audioCtxRef.state === 'suspended') {
      void audioCtxRef.resume().catch(() => undefined);
    }
    return audioCtxRef;
  } catch {
    return null;
  }
}

export function initAlwaysOnNotificationPermission(): void {
  if (typeof window === 'undefined' || permissionListenerAttached) return;
  permissionListenerAttached = true;

  const unlockAndAsk = () => {
    void getAudioContext();
    if ('Notification' in window && Notification.permission === 'default') {
      try {
        const res = Notification.requestPermission();
        if (res && typeof res.catch === 'function') {
          void res.catch(() => undefined);
        }
      } catch {
        // Older browsers handled silently
      }
    }
    window.removeEventListener('pointerdown', unlockAndAsk, true);
    window.removeEventListener('keydown', unlockAndAsk, true);
  };

  window.addEventListener('pointerdown', unlockAndAsk, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAndAsk, { capture: true, passive: true });
}

export function playNotificationFeedback(kind: RealtimeNotificationKind): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(kind === 'update' ? [80, 50, 120] : [110, 50, 160]);
    } catch {
      // Ignore if vibration blocked
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const notes =
      kind === 'sms'
        ? [880, 1174.66]
        : kind === 'email'
          ? [659.25, 987.77]
          : kind === 'update'
            ? [587.33, 880, 1174.66]
            : [783.99, 1046.5];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.085 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.19);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.2);
    });
  } catch {
    // Non-blocking if audio context blocked
  }
}

export async function triggerSystemNotification(params: {
  title: string;
  body: string;
  tag: string;
  url?: string;
  data?: Record<string, unknown>;
}): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const options: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body: params.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: params.tag,
    renotify: true,
    vibrate: [110, 50, 160],
    data: {
      url: params.url || '/',
      ...(params.data || {}),
    },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(params.title, options);
        return;
      }
    }
  } catch {
    // Fall back to window Notification
  }

  try {
    new Notification(params.title, options);
  } catch {
    // Ignore when browser forbids constructor in background tab
  }
}

export function hasSeenUpdateVersionKey(key: string): boolean {
  if (!key) return true;
  try {
    return localStorage.getItem(SEEN_UPDATE_KEY_STORAGE) === key;
  } catch {
    return false;
  }
}

export function markUpdateVersionKeySeen(key: string): void {
  if (!key) return;
  try {
    localStorage.setItem(SEEN_UPDATE_KEY_STORAGE, key);
  } catch {
    // ignore
  }
}

export function getRunningAppBuildId(): string {
  try {
    return typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : 'dev-local';
  } catch {
    return 'dev-local';
  }
}
