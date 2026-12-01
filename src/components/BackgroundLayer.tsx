import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GlobalBackgroundConfig, GlobalBackgroundSlot } from '../types';
import type { CustomBackgroundState } from '../utils/customBackgroundStorage';

export type BackgroundSourcePreference = 'auto' | 'owner' | 'personal';

export interface ResolvedActiveBackground {
  id: string;
  src: string;
  type: 'video' | 'image';
  source: 'owner' | 'personal';
  slotIndex?: 0 | 1 | 2;
}

interface BackgroundLayerProps {
  globalConfig: GlobalBackgroundConfig | null;
  serverTimeOffsetMs: number;
  personalBackground: CustomBackgroundState | null;
  personalAllowed?: boolean;
  preference: BackgroundSourcePreference;
  isDark?: boolean;
  blockOwnerBroadcast?: boolean;
  onResolvedBackgroundChange?: (resolved: ResolvedActiveBackground | null) => void;
  onGlobalSlotsBrokenChange?: (allBroken: boolean) => void;
  onMediaVisualReady?: () => void;
}

interface RenderLayerItem {
  uid: string;
  mediaId: string;
  slotId?: string;
  rawUrl?: string;
  remoteUrl?: string | null;
  src: string;
  type: 'video' | 'image';
  ready: boolean;
  retryStep: number;
}

const GLOBAL_BG_CACHE_NAME = 'veribox-global-bg-v1';

export function getActiveGlobalSlotIndex(
  config: GlobalBackgroundConfig | null,
  serverTimeOffsetMs: number,
  nowMs: number = Date.now(),
  brokenIds?: ReadonlySet<string>
): {
  populated: GlobalBackgroundSlot[];
  activeIndexInPopulated: number;
  activeSlot: GlobalBackgroundSlot | null;
  nextSwitchMs: number;
} {
  const rawSlots: Array<GlobalBackgroundSlot | null> = config?.slots ? [...config.slots] : [];
  const populated: GlobalBackgroundSlot[] = rawSlots.filter(
    (s): s is GlobalBackgroundSlot =>
      Boolean(s && s.url && !s.mediaMissing && (!brokenIds || !brokenIds.has(s.id)))
  );
  if (!config?.enabled || populated.length === 0) {
    return {
      populated,
      activeIndexInPopulated: -1,
      activeSlot: null,
      nextSwitchMs: 0,
    };
  }

  const intervalMs = Math.max(1, config.intervalMinutes || 20) * 60_000;
  const serverNow = nowMs + serverTimeOffsetMs;
  const startedAt = config.startedAt || serverNow;
  const elapsed = Math.max(0, serverNow - startedAt);
  const cycleIdx = Math.floor(elapsed / intervalMs) % populated.length;
  const activeSlot = populated[cycleIdx] || populated[0] || null;
  const msIntoSlot = elapsed % intervalMs;
  const nextSwitchMs = populated.length > 1 ? Math.max(250, intervalMs - msIntoSlot) : 0;

  return {
    populated,
    activeIndexInPopulated: cycleIdx,
    activeSlot,
    nextSwitchMs,
  };
}

export function BackgroundLayer({
  globalConfig,
  serverTimeOffsetMs,
  personalBackground,
  personalAllowed = true,
  preference,
  isDark = true,
  blockOwnerBroadcast = false,
  onResolvedBackgroundChange,
  onGlobalSlotsBrokenChange,
  onMediaVisualReady,
}: BackgroundLayerProps) {
  const [cachedBlobUrls, setCachedBlobUrls] = useState<Record<string, string>>({});
  const cachedBlobUrlsRef = useRef<Record<string, string>>({});
  cachedBlobUrlsRef.current = cachedBlobUrls;
  const visualNotifiedRef = useRef<boolean>(false);
  const notifyVisualReady = useCallback(() => {
    if (visualNotifiedRef.current) return;
    visualNotifiedRef.current = true;
    onMediaVisualReady?.();
  }, [onMediaVisualReady]);

  const [brokenSlotIds, setBrokenSlotIds] = useState<Set<string>>(() => new Set());
  const inFlightPreloadsRef = useRef<Set<string>>(new Set());
  const [relayTick, setRelayTick] = useState<number>(() => Date.now());

  const slotSignature = useMemo(
    () =>
      (globalConfig?.slots || [])
        .map((s) => (s ? `${s.slot}:${s.id}:${s.mediaMissing ? '1' : '0'}` : `${''}`))
        .join('|'),
    [globalConfig?.slots]
  );

  // Clear stale error tracking whenever the owner updates/re-uploads slots or toggles config
  useEffect(() => {
    setBrokenSlotIds(new Set());
  }, [globalConfig?.updatedAt, slotSignature]);

  const rawPopulatedSlots = useMemo<GlobalBackgroundSlot[]>(() => {
    const rawSlots: Array<GlobalBackgroundSlot | null> = globalConfig?.slots
      ? [...globalConfig.slots]
      : [];
    return rawSlots.filter(
      (s): s is GlobalBackgroundSlot => Boolean(s && s.url && !s.mediaMissing)
    );
  }, [globalConfig?.slots]);

  const healthyGlobalSlots = useMemo<GlobalBackgroundSlot[]>(() => {
    return rawPopulatedSlots.filter((s) => !brokenSlotIds.has(s.id));
  }, [rawPopulatedSlots, brokenSlotIds]);

  const personalReadyToShow = Boolean(
    personalAllowed && personalBackground && preference !== 'owner'
  );

  const ownerBroadcastActive = Boolean(
    !blockOwnerBroadcast &&
      globalConfig?.enabled &&
      healthyGlobalSlots.length > 0 &&
      !personalReadyToShow
  );

  useEffect(() => {
    if (!onGlobalSlotsBrokenChange) return;
    const rawAnySlots = (globalConfig?.slots || []).some(Boolean);
    const allUnusable = Boolean(
      globalConfig?.enabled && rawAnySlots && healthyGlobalSlots.length === 0
    );
    onGlobalSlotsBrokenChange(allUnusable);
  }, [globalConfig, healthyGlobalSlots.length, onGlobalSlotsBrokenChange]);

  const markSlotBroken = useCallback((slotId: string) => {
    setBrokenSlotIds((prev) => {
      if (prev.has(slotId)) return prev;
      const next = new Set(prev);
      next.add(slotId);
      return next;
    });
  }, []);

  // Synchronized 20-minute timer tick + resume recalculation + 10s backup tick for mobile sleep
  useEffect(() => {
    if (!ownerBroadcastActive || !globalConfig) return;

    const { nextSwitchMs } = getActiveGlobalSlotIndex(
      globalConfig,
      serverTimeOffsetMs,
      Date.now(),
      brokenSlotIds
    );

    let timerId: number | null = null;
    if (nextSwitchMs > 0) {
      timerId = window.setTimeout(() => {
        setRelayTick(Date.now());
      }, nextSwitchMs + 40);
    }

    let backupIntervalId: number | null = null;
    if (healthyGlobalSlots.length > 1) {
      backupIntervalId = window.setInterval(() => {
        setRelayTick(Date.now());
      }, 10_000);
    }

    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      setRelayTick(Date.now());
    };

    window.addEventListener('focus', handleResume);
    window.addEventListener('pageshow', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      if (backupIntervalId !== null) window.clearInterval(backupIntervalId);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('pageshow', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [
    ownerBroadcastActive,
    globalConfig,
    healthyGlobalSlots.length,
    brokenSlotIds,
    serverTimeOffsetMs,
    relayTick,
  ]);

  // Background pre-warmer: silently caches all active owner slots into Cache API & Blob URLs
  // so 20-minute switches never blink or lag even on slow mobile connections.
  useEffect(() => {
    let cancelled = false;
    const activeIds = new Set(rawPopulatedSlots.map((s) => s.id));
    const activeUrlSet = new Set(rawPopulatedSlots.map((s) => s.url));

    // Prune removed slot blob URLs cleanly
    setCachedBlobUrls((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [id, blobUrl] of Object.entries(prev)) {
        if (activeIds.has(id)) {
          next[id] = blobUrl;
        } else {
          changed = true;
          window.setTimeout(() => {
            try {
              URL.revokeObjectURL(blobUrl);
            } catch {
              // ignore
            }
          }, 1500);
        }
      }
      return changed ? next : prev;
    });

    if ('caches' in window) {
      void window.caches
        .open(GLOBAL_BG_CACHE_NAME)
        .then(async (cache) => {
          const keys = await cache.keys();
          await Promise.all(
            keys.map((req) => {
              const pathname = new URL(req.url, window.location.origin).pathname;
              if (!activeUrlSet.has(pathname)) {
                return cache.delete(req);
              }
              return Promise.resolve(false);
            })
          );
        })
        .catch(() => {});
    }

    if (healthyGlobalSlots.length === 0) return;

    const warmSlot = async (slot: GlobalBackgroundSlot) => {
      if (cachedBlobUrlsRef.current[slot.id] || inFlightPreloadsRef.current.has(slot.id)) {
        return;
      }
      inFlightPreloadsRef.current.add(slot.id);
      try {
        let blob: Blob | null = null;
        if ('caches' in window) {
          const cache = await window.caches.open(GLOBAL_BG_CACHE_NAME);
          const cachedRes = await cache.match(slot.url);
          if (cachedRes && cachedRes.ok) {
            blob = await cachedRes.blob();
          } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            const netRes = await fetch(slot.url, { cache: 'default' });
            if (netRes.ok) {
              await cache.put(slot.url, netRes.clone()).catch(() => {});
              blob = await netRes.blob();
            } else if (netRes.status === 404 && !slot.remoteUrl) {
              if (!cancelled) markSlotBroken(slot.id);
              return;
            }
          }
        } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          const netRes = await fetch(slot.url, { cache: 'default' });
          if (netRes.ok) {
            blob = await netRes.blob();
          } else if (netRes.status === 404 && !slot.remoteUrl) {
            if (!cancelled) markSlotBroken(slot.id);
            return;
          }
        }

        if (!cancelled && blob && blob.size > 0) {
          // Normalize video/quicktime blobs to video/mp4 for broad Chromium/Android decoding compatibility
          const normalizedBlob =
            slot.type === 'video' && blob.type === 'video/quicktime'
              ? new Blob([blob], { type: 'video/mp4' })
              : blob;
          const objectUrl = URL.createObjectURL(normalizedBlob);
          setCachedBlobUrls((prev) => {
            if (prev[slot.id]) {
              try {
                URL.revokeObjectURL(objectUrl);
              } catch {
                // ignore
              }
              return prev;
            }
            return { ...prev, [slot.id]: objectUrl };
          });
        }
      } catch {
        // Direct streaming URL (/api/background/media/:slot/:id with HTTP 206) remains fallback
      } finally {
        inFlightPreloadsRef.current.delete(slot.id);
      }
    };

    const { activeSlot } = getActiveGlobalSlotIndex(
      globalConfig,
      serverTimeOffsetMs,
      Date.now(),
      brokenSlotIds
    );
    const ordered = [...healthyGlobalSlots].sort((a, b) => {
      if (a.id === activeSlot?.id) return -1;
      if (b.id === activeSlot?.id) return 1;
      return a.slot - b.slot;
    });

    void (async () => {
      const [first, ...rest] = ordered;
      if (first && !cancelled) {
        await warmSlot(first);
      }
      if (!cancelled && rest.length > 0) {
        await Promise.allSettled(rest.map((slot) => warmSlot(slot)));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [rawPopulatedSlots, healthyGlobalSlots, globalConfig, serverTimeOffsetMs, brokenSlotIds, markSlotBroken]);

  // Revoke any remaining cached blob URLs on full unmount
  useEffect(() => {
    return () => {
      for (const blobUrl of Object.values(cachedBlobUrlsRef.current)) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const targetBackground = useMemo<
    (ResolvedActiveBackground & { slotId?: string; rawUrl?: string; remoteUrl?: string | null }) | null
  >(() => {
    if (personalReadyToShow && personalBackground) {
      return {
        id: `personal:${personalBackground.url}`,
        src: personalBackground.url,
        type: personalBackground.type,
        source: 'personal',
      };
    }

    if (ownerBroadcastActive && globalConfig) {
      const { activeSlot } = getActiveGlobalSlotIndex(
        globalConfig,
        serverTimeOffsetMs,
        relayTick,
        brokenSlotIds
      );
      if (activeSlot) {
        return {
          id: `owner:${activeSlot.id}`,
          slotId: activeSlot.id,
          rawUrl: activeSlot.url,
          remoteUrl: activeSlot.remoteUrl || null,
          src: cachedBlobUrlsRef.current[activeSlot.id] || activeSlot.url,
          type: activeSlot.type,
          source: 'owner',
          slotIndex: activeSlot.slot,
        };
      }
    }

    return null;
  }, [
    personalReadyToShow,
    personalBackground,
    ownerBroadcastActive,
    globalConfig,
    serverTimeOffsetMs,
    relayTick,
    brokenSlotIds,
  ]);

  useEffect(() => {
    if (!onResolvedBackgroundChange) return;
    if (!targetBackground) {
      onResolvedBackgroundChange(null);
      return;
    }
    onResolvedBackgroundChange({
      id: targetBackground.id,
      src: targetBackground.src,
      type: targetBackground.type,
      source: targetBackground.source,
      slotIndex: targetBackground.slotIndex,
    });
  }, [targetBackground, onResolvedBackgroundChange]);

  // Dual-layer seamless crossfade queue — never blanks out or blinks while loading next slot
  const [layers, setLayers] = useState<RenderLayerItem[]>([]);
  const videoElsRef = useRef<Record<string, HTMLVideoElement | null>>({});

  useEffect(() => {
    if (!targetBackground) {
      setLayers([]);
      return;
    }

    setLayers((prev) => {
      const latest = prev[prev.length - 1];
      if (latest && latest.mediaId === targetBackground.id) {
        return prev;
      }

      const nextUid = `${targetBackground.id}_${Date.now().toString(36)}`;
      const preservedCurrent = latest ? [{ ...latest, ready: true }] : [];
      const incoming: RenderLayerItem = {
        uid: nextUid,
        mediaId: targetBackground.id,
        slotId: targetBackground.slotId,
        rawUrl: targetBackground.rawUrl,
        remoteUrl: targetBackground.remoteUrl,
        src: targetBackground.src,
        type: targetBackground.type,
        ready: preservedCurrent.length === 0,
        retryStep: 0,
      };
      return [...preservedCurrent, incoming];
    });
  }, [targetBackground]);

  const markLayerReady = useCallback(
    (uid: string) => {
      setLayers((prev) =>
        prev.map((item) => (item.uid === uid && !item.ready ? { ...item, ready: true } : item))
      );
      notifyVisualReady();
    },
    [notifyVisualReady]
  );

  const handleLayerMediaError = useCallback(
    (layer: RenderLayerItem) => {
      if (!layer.slotId || !layer.rawUrl) {
        return;
      }

      // Build ordered fallback URLs for resilient cross-device playback:
      // 1) rawUrl (if blob failed), 2) rawUrl?compat=mp4 (for .mov on Chrome/Android), 3) remoteUrl
      const candidates: string[] = [];
      if (layer.src.startsWith('blob:')) {
        candidates.push(layer.rawUrl);
      }
      if (layer.type === 'video') {
        const compatUrl = `${layer.rawUrl}?compat=mp4`;
        if (layer.src !== compatUrl) {
          candidates.push(compatUrl);
        }
      }
      if (layer.remoteUrl && layer.src !== layer.remoteUrl) {
        candidates.push(layer.remoteUrl);
      }

      const nextCandidate = candidates[layer.retryStep];
      if (nextCandidate && nextCandidate !== layer.src) {
        setLayers((prev) =>
          prev.map((item) =>
            item.uid === layer.uid
              ? { ...item, src: nextCandidate, retryStep: item.retryStep + 1 }
              : item
          )
        );
        return;
      }

      // If offline, avoid permanently marking uncached remote slots broken so they recover when online
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      // Exhausted fallbacks for this slot -> mark broken cleanly so we skip to another healthy slot or theme
      markSlotBroken(layer.slotId);
    },
    [markSlotBroken]
  );

  // Fallback safeguard if a video takes too long to emit onPlaying so UI never gets stuck
  useEffect(() => {
    if (layers.length < 2) return;
    const incoming = layers[layers.length - 1];
    if (!incoming || incoming.ready) return;

    const fallbackId = window.setTimeout(() => {
      markLayerReady(incoming.uid);
    }, 2800);

    return () => window.clearTimeout(fallbackId);
  }, [layers, markLayerReady]);

  // Once incoming layer finishes crossfading in (ready === true), retire the underlying layer smoothly
  useEffect(() => {
    if (layers.length < 2) return;
    const incoming = layers[layers.length - 1];
    if (!incoming?.ready) return;

    const cleanupId = window.setTimeout(() => {
      setLayers((prev) => {
        if (prev.length <= 1) return prev;
        return [prev[prev.length - 1]];
      });
    }, 760);

    return () => window.clearTimeout(cleanupId);
  }, [layers]);

  // Keep all mounted background videos continuously playing when returning to tab / unlocking screen
  useEffect(() => {
    const resumeVideos = () => {
      if (document.visibilityState === 'hidden') return;
      for (const el of Object.values(videoElsRef.current)) {
        if (el) {
          el.muted = true;
          if (el.paused) {
            void el.play().catch(() => {});
          }
        }
      }
    };
    window.addEventListener('focus', resumeVideos);
    window.addEventListener('pageshow', resumeVideos);
    document.addEventListener('visibilitychange', resumeVideos);
    return () => {
      window.removeEventListener('focus', resumeVideos);
      window.removeEventListener('pageshow', resumeVideos);
      document.removeEventListener('visibilitychange', resumeVideos);
    };
  }, []);

  useEffect(() => {
    if (!targetBackground && (globalConfig !== null || isDark)) {
      notifyVisualReady();
    }
  }, [targetBackground, globalConfig, isDark, notifyVisualReady]);

  if (layers.length === 0) {
    if (!isDark) {
      return null;
    }
    return (
      <div
        data-keep-solid="true"
        aria-hidden="true"
        className="vb-bg-layer"
      >
        <div className="absolute inset-0 bg-[#060503]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_95%_60%_at_14%_10%,rgba(245,215,122,0.22),transparent_62%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_85%_55%_at_86%_88%,rgba(212,175,55,0.20),transparent_60%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_28%,rgba(16,185,129,0.12),transparent_50%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_24%_72%,rgba(255,224,116,0.10),transparent_52%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(128deg,rgba(255,224,116,0.09)_0%,transparent_28%,rgba(255,255,255,0.045)_48%,transparent_65%,rgba(212,175,55,0.1)_100%)]" />
        <div className="absolute left-[18%] top-[22%] h-1.5 w-1.5 rounded-full bg-[#FFE074]/70 shadow-[0_0_14px_4px_rgba(255,224,116,0.45)] animate-pulse" />
        <div className="absolute right-[20%] top-[46%] h-1 w-1 rounded-full bg-white/75 shadow-[0_0_12px_3px_rgba(255,255,255,0.35)] animate-pulse" />
        <div className="absolute left-[62%] bottom-[24%] h-1.5 w-1.5 rounded-full bg-[#6EE7B7]/65 shadow-[0_0_14px_4px_rgba(110,231,183,0.35)] animate-pulse" />
      </div>
    );
  }

  return (
    <div
      data-keep-solid="true"
      aria-hidden="true"
      className="vb-bg-layer"
    >
      {layers.map((layer, idx) => {
        const isIncomingOverlay = idx > 0;
        const opacityClass = layer.ready ? 'opacity-100' : 'opacity-0';

        return (
          <div
            key={layer.uid}
            data-keep-solid="true"
            className={`absolute inset-0 h-full w-full transition-opacity duration-700 ease-in-out ${
              isIncomingOverlay ? 'z-10' : 'z-0'
            } ${opacityClass}`}
          >
            {layer.type === 'video' ? (
              <video
                key={layer.src}
                ref={(el) => {
                  if (el) {
                    el.muted = true;
                    el.defaultMuted = true;
                    el.playsInline = true;
                    videoElsRef.current[layer.uid] = el;
                    if (el.paused) {
                      void el.play().catch(() => {});
                    }
                  } else {
                    delete videoElsRef.current[layer.uid];
                  }
                }}
                src={layer.src}
                autoPlay
                loop
                muted
                playsInline
                controls={false}
                controlsList="nofullscreen nodownload noremoteplayback noplaybackrate"
                disablePictureInPicture
                disableRemotePlayback
                tabIndex={-1}
                aria-hidden="true"
                preload="auto"
                onLoadedData={() => {
                  markLayerReady(layer.uid);
                }}
                onCanPlay={() => {
                  markLayerReady(layer.uid);
                  const el = videoElsRef.current[layer.uid];
                  if (el) {
                    el.muted = true;
                    if (el.paused) {
                      void el.play().catch(() => {});
                    }
                  }
                }}
                onPlaying={() => {
                  markLayerReady(layer.uid);
                }}
                onError={() => {
                  handleLayerMediaError(layer);
                }}
                className="h-full w-full object-cover pointer-events-none select-none"
              />
            ) : (
              <img
                key={layer.src}
                src={layer.src}
                alt="Background"
                decoding="async"
                onLoad={() => {
                  markLayerReady(layer.uid);
                }}
                onError={() => {
                  handleLayerMediaError(layer);
                }}
                className="h-full w-full object-cover"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
