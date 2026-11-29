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
  onResolvedBackgroundChange?: (resolved: ResolvedActiveBackground | null) => void;
}

interface RenderLayerItem {
  uid: string;
  mediaId: string;
  src: string;
  type: 'video' | 'image';
  ready: boolean;
}

const GLOBAL_BG_CACHE_NAME = 'veribox-global-bg-v1';

export function getActiveGlobalSlotIndex(
  config: GlobalBackgroundConfig | null,
  serverTimeOffsetMs: number,
  nowMs: number = Date.now()
): {
  populated: GlobalBackgroundSlot[];
  activeIndexInPopulated: number;
  activeSlot: GlobalBackgroundSlot | null;
  nextSwitchMs: number;
} {
  const rawSlots: Array<GlobalBackgroundSlot | null> = config?.slots ? [...config.slots] : [];
  const populated: GlobalBackgroundSlot[] = rawSlots.filter(
    (s): s is GlobalBackgroundSlot => Boolean(s && s.url)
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
  onResolvedBackgroundChange,
}: BackgroundLayerProps) {
  const [cachedBlobUrls, setCachedBlobUrls] = useState<Record<string, string>>({});
  const cachedBlobUrlsRef = useRef<Record<string, string>>({});
  cachedBlobUrlsRef.current = cachedBlobUrls;

  const inFlightPreloadsRef = useRef<Set<string>>(new Set());
  const [relayTick, setRelayTick] = useState<number>(() => Date.now());

  const populatedGlobalSlots = useMemo<GlobalBackgroundSlot[]>(() => {
    const rawSlots: Array<GlobalBackgroundSlot | null> = globalConfig?.slots
      ? [...globalConfig.slots]
      : [];
    return rawSlots.filter((s): s is GlobalBackgroundSlot => Boolean(s && s.url));
  }, [globalConfig]);

  const personalReadyToShow = Boolean(
    personalAllowed && personalBackground && preference !== 'owner'
  );

  const ownerBroadcastActive = Boolean(
    globalConfig?.enabled &&
      populatedGlobalSlots.length > 0 &&
      !personalReadyToShow
  );

  // Synchronized 20-minute timer tick + resume recalculation + 10s backup tick for mobile sleep
  useEffect(() => {
    if (!ownerBroadcastActive || !globalConfig) return;

    const { nextSwitchMs } = getActiveGlobalSlotIndex(
      globalConfig,
      serverTimeOffsetMs,
      Date.now()
    );

    let timerId: number | null = null;
    if (nextSwitchMs > 0) {
      timerId = window.setTimeout(() => {
        setRelayTick(Date.now());
      }, nextSwitchMs + 40);
    }

    let backupIntervalId: number | null = null;
    if (populatedGlobalSlots.length > 1) {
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
  }, [ownerBroadcastActive, globalConfig, populatedGlobalSlots.length, serverTimeOffsetMs, relayTick]);

  // Background pre-warmer: silently caches all active owner slots into Cache API & Blob URLs
  // so 20-minute switches never blink or lag even on slow mobile connections.
  useEffect(() => {
    let cancelled = false;
    const activeIds = new Set(populatedGlobalSlots.map((s) => s.id));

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

    if (populatedGlobalSlots.length === 0) return;

    const warmSlot = async (slot: GlobalBackgroundSlot) => {
      if (cachedBlobUrlsRef.current[slot.id] || inFlightPreloadsRef.current.has(slot.id)) {
        return;
      }
      inFlightPreloadsRef.current.add(slot.id);
      try {
        if (slot.type === 'image') {
          const preImg = new Image();
          preImg.decoding = 'async';
          preImg.src = slot.url;
        }

        let blob: Blob | null = null;
        if ('caches' in window) {
          const cache = await window.caches.open(GLOBAL_BG_CACHE_NAME);
          const cachedRes = await cache.match(slot.url);
          if (cachedRes && cachedRes.ok) {
            blob = await cachedRes.blob();
          } else {
            const netRes = await fetch(slot.url, { cache: 'force-cache' });
            if (netRes.ok) {
              await cache.put(slot.url, netRes.clone()).catch(() => {});
              blob = await netRes.blob();
            }
          }
        } else {
          const netRes = await fetch(slot.url, { cache: 'force-cache' });
          if (netRes.ok) {
            blob = await netRes.blob();
          }
        }

        if (!cancelled && blob && blob.size > 0) {
          const objectUrl = URL.createObjectURL(blob);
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

    // Prioritize active slot first (so cache hits right away), then warm remaining slots in parallel
    const { activeSlot } = getActiveGlobalSlotIndex(globalConfig, serverTimeOffsetMs, Date.now());
    const ordered = [...populatedGlobalSlots].sort((a, b) => {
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
  }, [populatedGlobalSlots, globalConfig, serverTimeOffsetMs]);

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

  const targetBackground = useMemo<ResolvedActiveBackground | null>(() => {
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
        relayTick
      );
      if (activeSlot) {
        return {
          id: `owner:${activeSlot.id}`,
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
  ]);

  useEffect(() => {
    onResolvedBackgroundChange?.(targetBackground);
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
      // Keep max 2 layers (current visible + incoming preparing) so transitions never flicker
      const preservedCurrent = latest ? [{ ...latest, ready: true }] : [];
      const incoming: RenderLayerItem = {
        uid: nextUid,
        mediaId: targetBackground.id,
        src: targetBackground.src,
        type: targetBackground.type,
        ready: preservedCurrent.length === 0,
      };
      return [...preservedCurrent, incoming];
    });
  }, [targetBackground]);

  const markLayerReady = useCallback((uid: string) => {
    setLayers((prev) =>
      prev.map((item) => (item.uid === uid && !item.ready ? { ...item, ready: true } : item))
    );
  }, []);

  // Fallback safeguard if a video takes too long to emit onPlaying so UI never gets stuck
  useEffect(() => {
    if (layers.length < 2) return;
    const incoming = layers[layers.length - 1];
    if (!incoming || incoming.ready) return;

    const fallbackId = window.setTimeout(() => {
      markLayerReady(incoming.uid);
    }, 3500);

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

  if (layers.length === 0) {
    return null;
  }

  return (
    <div
      data-keep-solid="true"
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#0A0906]"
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
                onCanPlay={() => {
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
                className="h-full w-full object-cover pointer-events-none select-none"
              />
            ) : (
              <img
                src={layer.src}
                alt="Background"
                decoding="async"
                onLoad={() => {
                  markLayerReady(layer.uid);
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
