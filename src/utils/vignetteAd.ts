const VIGNETTE_ZONE_ID = '12397965';
const VIGNETTE_SCRIPT_SRC = 'https://n6wxm.com/vignette.min.js';

export interface VignetteCheckResult {
  verified: boolean;
  message?: string;
}

type ScriptStatus = 'unknown' | 'loaded' | 'error';

let trackedStatus: ScriptStatus = 'unknown';
let listenersAttached = false;

function findVignetteScript(): HTMLScriptElement | null {
  if (typeof document === 'undefined') return null;
  return (
    document.querySelector<HTMLScriptElement>(`script[data-zone="${VIGNETTE_ZONE_ID}"]`) ||
    document.querySelector<HTMLScriptElement>(`script[src*="n6wxm.com/vignette"]`)
  );
}

function hasLoadedResourceEntry(): boolean {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return false;
  }
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    return entries.some(
      (entry) =>
        typeof entry.name === 'string' &&
        entry.name.includes('n6wxm.com/vignette') &&
        entry.responseEnd > 0
    );
  } catch {
    return false;
  }
}

export function initVignetteMonitor(): void {
  if (typeof document === 'undefined' || listenersAttached) return;
  listenersAttached = true;

  const existing = findVignetteScript();
  if (!existing) return;

  if (hasLoadedResourceEntry()) {
    trackedStatus = 'loaded';
    return;
  }

  existing.addEventListener('load', () => {
    trackedStatus = 'loaded';
  });
  existing.addEventListener('error', () => {
    trackedStatus = 'error';
  });
}

async function ensureVignetteScriptReady(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  initVignetteMonitor();

  // Active reachability & ad-blocker probe (no-cors rejects immediately if blocked by client/DNS)
  try {
    await fetch(VIGNETTE_SCRIPT_SRC, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      signal: AbortSignal.timeout(5500),
    });
  } catch {
    trackedStatus = 'error';
    return false;
  }

  if (trackedStatus === 'loaded' || hasLoadedResourceEntry()) {
    trackedStatus = 'loaded';
    return true;
  }

  const existing = findVignetteScript();
  if (existing && trackedStatus !== 'error') {
    const loadedWait = await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      const timer = window.setTimeout(() => {
        done(hasLoadedResourceEntry());
      }, 3000);
      existing.addEventListener(
        'load',
        () => {
          window.clearTimeout(timer);
          trackedStatus = 'loaded';
          done(true);
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          window.clearTimeout(timer);
          trackedStatus = 'error';
          done(false);
        },
        { once: true }
      );
    });
    if (loadedWait) return true;
  }

  // Re-inject exact zone script if initial tag missed or failed
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const s = document.createElement('script');
    s.dataset.zone = VIGNETTE_ZONE_ID;
    s.src = VIGNETTE_SCRIPT_SRC;

    const timer = window.setTimeout(() => {
      finish(hasLoadedResourceEntry());
    }, 5500);

    s.onload = () => {
      window.clearTimeout(timer);
      trackedStatus = 'loaded';
      finish(true);
    };
    s.onerror = () => {
      window.clearTimeout(timer);
      trackedStatus = 'error';
      finish(false);
    };

    ([document.documentElement, document.body].filter(Boolean).pop() || document.head).appendChild(s);
  });
}

function isExternalAdNode(node: Node): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  if (node.id === 'root' || node.id === 'veribox-boot-splash') return false;
  if (node.closest('#root')) return false;
  if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'LINK') {
    return false;
  }
  const hasIframe = node.tagName === 'IFRAME' || Boolean(node.querySelector('iframe'));
  const style = window.getComputedStyle(node);
  const isFixedOverlay =
    style.position === 'fixed' &&
    (Number(style.zIndex) >= 100 || style.inset === '0px' || node.offsetHeight > 120);
  return hasIframe || isFixedOverlay;
}

async function waitForVignetteInteraction(): Promise<{ overlayFailed: boolean }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { overlayFailed: false };
  }

  return new Promise<{ overlayFailed: boolean }>((resolve) => {
    let settled = false;
    let detectedNode: HTMLElement | null = null;
    let detectedAt = 0;

    const finish = (overlayFailed: boolean) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(appearTimer);
      window.clearTimeout(maxWaitTimer);
      resolve({ overlayFailed });
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const added of Array.from(m.addedNodes)) {
          if (!detectedNode && isExternalAdNode(added)) {
            detectedNode = added;
            detectedAt = Date.now();
            window.clearTimeout(appearTimer);
          }
        }
        if (detectedNode && m.type === 'childList') {
          for (const removed of Array.from(m.removedNodes)) {
            if (removed === detectedNode || (removed instanceof HTMLElement && removed.contains(detectedNode))) {
              const elapsed = Date.now() - detectedAt;
              finish(elapsed < 350);
              return;
            }
          }
        }
      }

      if (detectedNode) {
        if (!detectedNode.isConnected) {
          const elapsed = Date.now() - detectedAt;
          finish(elapsed < 350);
          return;
        }
        const st = window.getComputedStyle(detectedNode);
        if (st.display === 'none' || st.visibility === 'hidden') {
          const elapsed = Date.now() - detectedAt;
          finish(elapsed < 350);
        }
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden'],
    });

    // Give Monetag Vignette time to render an overlay after the click
    const appearTimer = window.setTimeout(() => {
      if (!detectedNode) {
        finish(false);
      }
    }, 1250);

    // Safety cap if an overlay remains open very long
    const maxWaitTimer = window.setTimeout(() => {
      finish(false);
    }, 60000);
  });
}

export async function triggerAndVerifyVignetteAd(): Promise<VignetteCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      verified: false,
      message: 'Ad did not complete because you are offline. Reconnect and try again.',
    };
  }

  const scriptReady = await ensureVignetteScriptReady();
  if (!scriptReady) {
    return {
      verified: false,
      message:
        'Ad/video failed to load or was blocked. Please disable any ad blocker and try again.',
    };
  }

  // Trigger zone callback if Monetag exposed one on window
  try {
    const winRecord = window as unknown as Record<string, unknown>;
    const zoneFn =
      typeof winRecord[`show_${VIGNETTE_ZONE_ID}`] === 'function'
        ? (winRecord[`show_${VIGNETTE_ZONE_ID}`] as () => Promise<unknown> | unknown)
        : null;
    if (zoneFn) {
      await Promise.resolve(zoneFn());
      return { verified: true };
    }
  } catch {
    return {
      verified: false,
      message: 'Ad verification did not complete. Please allow and finish the ad to continue.',
    };
  }

  const { overlayFailed } = await waitForVignetteInteraction();
  if (overlayFailed) {
    return {
      verified: false,
      message: 'Ad did not complete or was closed by a blocker before verifying.',
    };
  }

  if (trackedStatus === 'error') {
    return {
      verified: false,
      message: 'Ad verification did not complete. Please allow ads and try again.',
    };
  }

  return { verified: true };
}
