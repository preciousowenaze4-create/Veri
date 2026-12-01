import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Play, Sparkles, Volume2, VolumeX, X } from 'lucide-react';

interface GenerateVideoModalProps {
  open: boolean;
  videoSources: string[];
  emailDomain?: string;
  isOwnerAdmin?: boolean;
  actionLabel?: string;
  onCancel: () => void;
  onContinue: () => void;
}

const PRE_GENERATE_SECONDS = 4;

export function GenerateVideoModal({
  open,
  videoSources,
  emailDomain = 'veribox.name.ng',
  isOwnerAdmin = false,
  actionLabel = 'Generate Email',
  onCancel,
  onContinue,
}: GenerateVideoModalProps) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [allFailed, setAllFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(PRE_GENERATE_SECONDS);
  const [isBuffering, setIsBuffering] = useState(true);
  const rotationOffsetRef = useRef(0);
  const completedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const finishOnce = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onContinue();
  }, [onContinue]);

  useEffect(() => {
    if (!open) return;
    completedRef.current = false;
    setAllFailed(false);
    setIsBuffering(true);
    setSecondsLeft(PRE_GENERATE_SECONDS);
    setMuted(true);

    if (videoSources.length > 0) {
      const startIdx = rotationOffsetRef.current % videoSources.length;
      rotationOffsetRef.current += 1;
      setSourceIndex(startIdx);
    } else {
      setSourceIndex(0);
      setAllFailed(true);
    }
  }, [open, videoSources.length]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (secondsLeft === 0) {
      finishOnce();
    }
  }, [open, secondsLeft, finishOnce]);

  useEffect(() => {
    if (!open || allFailed) return;
    const el = videoRef.current;
    if (!el) return;
    el.muted = muted;
    if (el.paused) {
      void el.play().catch(() => {});
    }
  }, [open, sourceIndex, muted, allFailed]);

  if (!open) return null;

  const activeSrc = videoSources[sourceIndex] || '';
  const progressPercent = Math.min(
    100,
    Math.max(8, ((PRE_GENERATE_SECONDS - secondsLeft) / PRE_GENERATE_SECONDS) * 100)
  );
  const canContinueEarly = isOwnerAdmin || secondsLeft <= 1;

  const handleVideoError = () => {
    const triedAll = sourceIndex + 1 >= videoSources.length;
    if (triedAll && videoSources.length <= 1) {
      setAllFailed(true);
      setIsBuffering(false);
      return;
    }
    if (sourceIndex + 1 < videoSources.length) {
      setSourceIndex((prev) => prev + 1);
      setIsBuffering(true);
    } else {
      setAllFailed(true);
      setIsBuffering(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="generate-video-modal-title"
    >
      <div
        data-custom-backdrop="true"
        className="fixed inset-0 bg-black/85 backdrop-blur-sm transition-opacity"
        onClick={onCancel}
      />

      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-[#D4AF37]/45 bg-[#12100B] text-[#FAF6EC] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#D4AF37]/20 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[#F5D77A]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="generate-video-modal-title"
                className="truncate font-display text-sm font-extrabold text-[#FAF6EC]"
              >
                {actionLabel}
              </h2>
              <p className="truncate text-[11px] text-[#A89F8C]">
                Preparing your @{emailDomain} mailbox
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel email generation"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/25 bg-black/40 text-[#D5CCB8] hover:border-[#D4AF37]/60 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Video Viewport */}
        <div className="relative aspect-video w-full overflow-hidden bg-[#070604]">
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
              onLoadedData={() => setIsBuffering(false)}
              onPlaying={() => setIsBuffering(false)}
              onEnded={() => finishOnce()}
              onError={handleVideoError}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_50%_35%,rgba(212,175,55,0.22),#070604_72%)] p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F5D77A]">
                <Play className="h-6 w-6" />
              </div>
              <p className="font-display text-sm font-extrabold text-[#FAF6EC]">
                Activating @{emailDomain} Mailbox
              </p>
            </div>
          )}

          {isBuffering && !allFailed && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45">
              <Loader2 className="h-7 w-7 animate-spin text-[#F5D77A]" />
            </div>
          )}

          {/* Top overlay controls: countdown pill & audio toggle */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-black/70 px-2.5 py-1 text-[11px] font-bold text-[#F5D77A] backdrop-blur-xs">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>{secondsLeft > 0 ? `Generating in ${secondsLeft}s` : 'Generating...'}</span>
            </span>

            {!allFailed && (
              <button
                type="button"
                onClick={() => setMuted((prev) => !prev)}
                aria-label={muted ? 'Unmute video' : 'Mute video'}
                className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white hover:border-[#D4AF37]/60 cursor-pointer backdrop-blur-xs"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>

          {/* Bottom progress bar */}
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
            <div
              className="h-full bg-gradient-to-r from-[#D4AF37] to-[#F5D77A] transition-all duration-700 ease-linear"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Footer Action */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5">
          <p className="text-xs font-medium text-[#A89F8C]">
            {secondsLeft > 0
              ? `Your email will generate automatically in ${secondsLeft}s`
              : 'Generating your mailbox now...'}
          </p>

          <button
            type="button"
            onClick={finishOnce}
            disabled={!canContinueEarly}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-1.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{isOwnerAdmin ? 'Skip & Generate' : 'Generate Now'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
