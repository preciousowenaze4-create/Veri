export const MONETAG_META_CONTENT = 'ec0ac650f3fbdec308d03bd8b2881c28';
export const MONETAG_DIRECT_LINK_URL = 'https://uplcm.com/4/12397720';

export function openMonetagDirectLink(placement: 'generate_email' = 'generate_email'): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  try {
    window.dispatchEvent(
      new CustomEvent('veribox:monetag-trigger', {
        detail: {
          placement,
          meta: MONETAG_META_CONTENT,
          directLink: MONETAG_DIRECT_LINK_URL,
          timestamp: Date.now(),
        },
      })
    );
  } catch {
    // Non-blocking
  }

  // Trigger any loaded Monetag SDK zone callbacks if present
  try {
    const winRecord = window as unknown as Record<string, unknown>;
    const sdkKeys = Object.keys(winRecord).filter(
      (key) => /^show_\d+$/i.test(key) && typeof winRecord[key] === 'function'
    );
    for (const key of sdkKeys) {
      const fn = winRecord[key] as () => unknown;
      Promise.resolve(fn()).catch(() => {});
    }
  } catch {
    // Non-blocking
  }

  // Open the Monetag Direct Link ad URL in a new tab/window synchronously inside the tap gesture
  try {
    const anchor = document.createElement('a');
    anchor.href = MONETAG_DIRECT_LINK_URL;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } catch {
    // Non-blocking fallback
  }
}
