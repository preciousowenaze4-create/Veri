import type { GlobalBackgroundConfig } from '../types';

export const MONETAG_META_CONTENT = 'ec0ac650f3fbdec308d03bd8b2881c28';

export const BUNDLED_PROMO_VIDEOS: readonly string[] = [
  '/veribox-ad-video.mp4',
  '/backgrounds/bg0-mx30ifvo-575554.mov',
  '/backgrounds/bg1-mx30j2y1-1a3ecb.mov',
  '/backgrounds/bg2-mx30jqdm-13d6b9.mov',
];

export function collectAvailableGenerationVideos(
  globalBgConfig: GlobalBackgroundConfig | null | undefined
): string[] {
  const seen = new Set<string>();
  const list: string[] = [];

  const addUrl = (url: string | null | undefined) => {
    const clean = typeof url === 'string' ? url.trim() : '';
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    list.push(clean);
  };

  addUrl('/veribox-ad-video.mp4');

  if (globalBgConfig?.slots) {
    for (const slot of globalBgConfig.slots) {
      if (slot && slot.type === 'video' && slot.url && !slot.mediaMissing) {
        addUrl(slot.url);
      }
    }
  }

  for (const fallbackUrl of BUNDLED_PROMO_VIDEOS) {
    addUrl(fallbackUrl);
  }

  return list;
}

export async function triggerMonetagSDK(
  placement: 'generate_email'
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  try {
    window.dispatchEvent(
      new CustomEvent('veribox:monetag-trigger', {
        detail: {
          placement,
          meta: MONETAG_META_CONTENT,
          timestamp: Date.now(),
        },
      })
    );
  } catch {
    // Non-blocking
  }

  try {
    const winRecord = window as unknown as Record<string, unknown>;
    const sdkKeys = Object.keys(winRecord).filter(
      (key) => /^show_\d+$/i.test(key) && typeof winRecord[key] === 'function'
    );
    if (sdkKeys.length > 0) {
      const fn = winRecord[sdkKeys[0]] as () => Promise<unknown> | unknown;
      await Promise.resolve(fn());
      return true;
    }
  } catch {
    // Fall through to full-screen in-app video player
  }

  return false;
}
