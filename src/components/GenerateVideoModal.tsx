import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Volume2, VolumeX } from 'lucide-react';

interface GenerateVideoModalProps {
  open: boolean;
  videoSources: string[];
  emailDomain?: string;
  onComplete: () => void;
}

const FALLBACK_AD_DURATION_SECONDS = 7;

export function GenerateVideoModal({
  open,
  videoSources,
  emailDomain = 'veribox.name.ng',
  onComplete,
}: GenerateVideoModalProps) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [allFailed, setAllFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(FALLBACK_AD_DURATION_SECONDS);
  const [currentSec, setCurrentSec] = useState(0);
  const [isBuffering, setIsBuffering] = useState(true);
  const completedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const finishAd = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    if (!open) return;
    completedRef.current = false;
    setSourceIndex(0);
    setAllFailed(videoSources.length === 0);
    setIsBuffering(videoSources.length > 0);
    setDurationSec(FALLBACK_AD_DURATION_SECONDS);
    setCurrentSec(0);
    setMuted(false);
  }, [open, videoSources.length]);

  useEffect(() => {
    if (!open || allFailed) return;
    const el = videoRef.current;
    if (!el) return;

    el.muted = muted;
    if (el.paused) {
      void el.play().catch(() => {
        if (!el.muted) {
          el.muted = true;
          setMuted(true);
          void el.play().catch(() => {});
        }
      });
    }
  }, [open, sourceIndex, muted, allFailed]);

  // Safety fallback timer ONLY when video streams fail completely so generation never hangs
  useEffect(() => {
    if (!open || !allFailed) return;
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        const next = prev + 1;
        if (next >= FALLBACK_AD_DURATION_SECONDS) {
          window.clearInterval(timer);
          return FALLBACK_AD_DURATION_SECONDS;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, allFailed]);

  useEffect(() => {
    if (!open || !allFailed) return;
    if (currentSec >= FALLBACK_AD_DURATION_SECONDS) {
      finishAd();
    }
  }, [open, allFailed, currentSec, finishAd]);

  if (!open) return null;

  const activeSrc = videoSources[sourceIndex] || '';
  const effectiveDuration = durationSec > 0 ? durationSec : FALLBACK_AD_DURATION_SECONDS;
  const secondsLeft = Math.max(0, Math.ceil(effectiveDuration - currentSec));
  const progressPercent = Math.min(100, Math.max(2, (currentSec / effectiveDuration) * 100));

  const handleVideoError = () => {
    if (sourceIndex + 1 < videoSources.length) {
      setSourceIndex((prev) => prev + 1);
      setIsBuffering(true);
      setCurrentSec(0);
    } else {
      setAllFailed(true);
      setIsBuffering(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9999] h-[100dvh] w-screen overflow-hidden bg-black text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Full screen video advertisement"
    >
      {!allFailed && activeSrc ? (
        <video
          key={activeSrc}
          ref={videoRef}
          src={activeSrc}
          autoPlay
          playsInline
          muted={muted}
          preload="auto"
          controls={false}
          controlsList="nofullscreen nodownload noremoteplayback noplaybackrate"
          disablePictureInPicture
          disableRemotePlayback
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDurationSec(d);
            }
          }}
          onLoadedData={() => setIsBuffering(false)}
          onPlaying={() => setIsBuffering(false)}
          onTimeUpdate={(e) => {
            setCurrentSec(e.currentTarget.currentTime || 0);
          }}
          onEnded={() => {
            setCurrentSec(effectiveDuration);
            finishAd();
          }}
          onError={handleVideoError}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_40%,#1d180e_0%,#050403_75%)] p-6 text-center">
          <Loader2 className="h-10 w-10 animate-spin text-[#F5D77A]" />
          <p className="mt-4 font-display text-lg font-extrabold text-[#FAF6EC]">
            Preparing your @{emailDomain} email...
          </p>
          <p className="mt-1 text-xs text-[#A89F8C]">
            Please wait {secondsLeft}s
          </p>
        </div>
      )}

      {isBuffering && !allFailed && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45">
          <Loader2 className="h-9 w-9 animate-spin text-[#F5D77A]" />
        </div>
      )}

      {/* Top HUD: Ad countdown pill (left) and audio mute/unmute toggle (right) — No Cancel or Skip */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-4"
        style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/70 px-3 py-1.5 text-xs font-extrabold tracking-wide text-white backdrop-blur-md">
          <span className="rounded bg-[#D4AF37] px-1.5 py-0.5 text-[10px] font-black text-black">
            AD
          </span>
          <span className="tabular-nums">
            {secondsLeft > 0 ? `${secondsLeft}s` : 'Finishing...'}
          </span>
        </div>

        {!allFailed && (
          <button
            type="button"
            onClick={() => setMuted((prev) => !prev)}
            aria-label={muted ? 'Unmute video ad' : 'Mute video ad'}
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white hover:border-[#D4AF37] cursor-pointer backdrop-blur-md"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* Bottom full-width progress bar */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-4 pt-8"
        style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-center justify-between text-[11px] font-semibold text-white/85">
          <span>Watch full video to unlock free email</span>
          <span className="tabular-nums font-bold text-[#F5D77A]">
            {Math.round(progressPercent)}%
          </span>
        </div>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/25">
          <div
            className="h-full bg-gradient-to-r from-[#D4AF37] to-[#F5D77A] transition-[width] duration-150 ease-linear"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    </div>
  );
}
