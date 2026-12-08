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
  brandId?: string | null;
  brandName?: string | null;
  versionKey?: string;
  createdAt: number;
  sticky?: boolean;
}

const SEEN_UPDATE_KEY_STORAGE = 'veribox_notified_update_key';
let audioCtxRef: AudioContext | null = null;
let audioListenerAttached = false;
let lastSyncedEndpointKey = '';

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

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3500)),
    ]);
    if (ready) return ready;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg || null;
  } catch {
    return null;
  }
}

export async function ensurePushSubscription(opts?: {
  userId?: string | null;
  email?: string | null;
  accessToken?: string | null;
  forceSync?: boolean;
}): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  if (Notification.permission !== 'granted') return null;

  try {
    const reg = await getReadyServiceWorkerRegistration();
    if (!reg || !reg.pushManager) return null;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const keyRes = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
      if (!keyRes.ok) return null;
      const keyData = (await keyRes.json()) as { publicKey?: string };
      if (!keyData.publicKey) return null;

      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
      });
    }

    const syncKey = `${sub.endpoint}|${opts?.userId || ''}|${opts?.email || ''}`;
    if (opts?.forceSync || lastSyncedEndpointKey !== syncKey) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (opts?.accessToken) {
        headers.Authorization = `Bearer ${opts.accessToken}`;
      }
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          subscription: sub.toJSON(),
          userId: opts?.userId || null,
          email: opts?.email || null,
        }),
      });
      if (res.ok) {
        lastSyncedEndpointKey = syncKey;
      }
    }

    return sub;
  } catch {
    return null;
  }
}

export async function sendTestPhonePush(opts?: {
  userId?: string | null;
  email?: string | null;
  accessToken?: string | null;
  endpoint?: string | null;
}): Promise<boolean> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts?.accessToken) {
      headers.Authorization = `Bearer ${opts.accessToken}`;
    }
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: opts?.userId || null,
        email: opts?.email || null,
        endpoint: opts?.endpoint || null,
      }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { sent?: number };
    return Boolean(data.sent && data.sent > 0);
  } catch {
    return false;
  }
}

export async function requestPhoneNotificationsNow(opts?: {
  userId?: string | null;
  email?: string | null;
  accessToken?: string | null;
}): Promise<{
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}> {
  void getAudioContext();
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { permission: 'unsupported', subscribed: false };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    return { permission, subscribed: false };
  }

  playNotificationFeedback('wallet');
  const sub = await ensurePushSubscription({ ...opts, forceSync: true });

  const pushed = await sendTestPhonePush({
    userId: opts?.userId,
    email: opts?.email,
    accessToken: opts?.accessToken,
    endpoint: sub?.endpoint || null,
  });

  if (!pushed) {
    await triggerSystemNotification({
      title: 'VeriBox Notifications Active',
      body: 'Real-time SMS codes, emails, and upgrades will now pop up and ring on your phone.',
      tag: `veribox-enabled-${Date.now()}`,
      url: '/',
      requireInteraction: false,
      data: { kind: 'wallet', targetTab: 'home' },
    });
  }

  return { permission, subscribed: Boolean(sub) };
}

export function initAlwaysOnNotificationPermission(): void {
  if (typeof window === 'undefined' || audioListenerAttached) return;
  audioListenerAttached = true;

  const unlockAudio = () => {
    void getAudioContext();
    window.removeEventListener('pointerdown', unlockAudio, true);
    window.removeEventListener('keydown', unlockAudio, true);
  };

  window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { capture: true, passive: true });
}

export function playNotificationFeedback(kind: RealtimeNotificationKind): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(kind === 'update' ? [120, 60, 160] : [160, 70, 210]);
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
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.085 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.21);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.22);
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
  requireInteraction?: boolean;
  data?: Record<string, unknown>;
}): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const options: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
    silent?: boolean;
  } = {
    body: params.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: params.tag,
    renotify: true,
    silent: false,
    requireInteraction: Boolean(params.requireInteraction),
    vibrate: [180, 70, 220],
    data: {
      url: params.url || '/',
      ...(params.data || {}),
    },
  };

  try {
    const reg = await getReadyServiceWorkerRegistration();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(params.title, options);
      return;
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
