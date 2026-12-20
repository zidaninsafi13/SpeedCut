import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Pause,
  Play,
  SkipBack,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CaptionOverlay } from './CaptionOverlay';
import { playSfxEvent } from '../engine/sfxSynth';
import { MotionOverlayLayer } from '../plugins/MotionOverlays';
import { getProjectDuration, useEditorStore } from '../store/useEditorStore';
import type { AspectRatio, TransitionType } from '../types/project';
import { formatTimecode } from '../utils/time';

function getTransitionClass(t?: TransitionType): string {
  switch (t) {
    case 'fade':
      return 'sc-anim-fade';
    case 'slide-up':
      return 'sc-anim-slide-up';
    case 'zoom-in':
      return 'sc-anim-zoom-in';
    default:
      return '';
  }
}

const RATIO_VALUE: Record<AspectRatio, number> = {
  '9:16': 9 / 16,
  '16:9': 16 / 9,
  '1:1': 1,
  '4:5': 4 / 5,
};

export function VideoStage() {
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const brollVideoRef = useRef<HTMLVideoElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const lastLoadedMainUrlRef = useRef<string>('');
  const lastLoadedBrollUrlRef = useRef<string>('');
  const lastClipIdRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);
  const firedSfxIdsRef = useRef<Set<string>>(new Set());
  const prevPlayTimeRef = useRef<number>(0);

  const [isDragOver, setIsDragOver] = useState(false);
  const [stageBounds, setStageBounds] = useState({ width: 640, height: 360 });

  const project = useEditorStore((s) => s.project);
  const currentTimeSec = useEditorStore((s) => s.currentTimeSec);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const volume = useEditorStore((s) => s.volume);
  const isMuted = useEditorStore((s) => s.isMuted);
  const lastSilenceResult = useEditorStore((s) => s.lastSilenceResult);

  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const setVolume = useEditorStore((s) => s.setVolume);
  const toggleMute = useEditorStore((s) => s.toggleMute);
  const importMainVideo = useEditorStore((s) => s.importMainVideo);

  const totalDuration = useMemo(() => getProjectDuration(project), [project]);

  // Measure available stage area to fit exact aspect ratio without overflow
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setStageBounds({
          width: Math.max(120, rect.width - 32),
          height: Math.max(120, rect.height - 24),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const frameSize = useMemo(() => {
    const targetRatio = RATIO_VALUE[project.aspectRatio];
    const maxW = stageBounds.width;
    const maxH = stageBounds.height;
    let w = maxW;
    let h = w / targetRatio;
    if (h > maxH) {
      h = maxH;
      w = h * targetRatio;
    }
    return { width: Math.floor(w), height: Math.floor(h) };
  }, [project.aspectRatio, stageBounds]);

  // Find active main clip & asset at current playhead
  const activeMainClip = useMemo(() => {
    return (
      project.mainTrack.find(
        (c) => currentTimeSec >= c.timelineStartSec && currentTimeSec < c.timelineEndSec,
      ) ??
      (currentTimeSec === totalDuration && project.mainTrack.length > 0
        ? project.mainTrack.find((c) => c.timelineEndSec === totalDuration) ?? null
        : null)
    );
  }, [project.mainTrack, currentTimeSec, totalDuration]);

  const activeMainAsset = useMemo(
    () => (activeMainClip ? project.assets.find((a) => a.id === activeMainClip.assetId) ?? null : null),
    [activeMainClip, project.assets],
  );

  // Fallback asset URL so <video> stays warm even inside a short cut gap
  const primaryAsset = useMemo(() => {
    const first = project.mainTrack[0];
    if (!first) return null;
    return project.assets.find((a) => a.id === first.assetId) ?? null;
  }, [project.mainTrack, project.assets]);

  // Active B-Roll overlay at current playhead (topmost matching clip)
  const activeBroll = useMemo(() => {
    const matches = project.brollTrack.filter(
      (b) => currentTimeSec >= b.timelineStartSec && currentTimeSec < b.timelineEndSec,
    );
    return matches.length > 0 ? matches[matches.length - 1] : null;
  }, [project.brollTrack, currentTimeSec]);

  const activeBrollAsset = useMemo(
    () => (activeBroll?.assetId ? project.assets.find((a) => a.id === activeBroll.assetId) ?? null : null),
    [activeBroll, project.assets],
  );

  // Clear fired SFX cache when pausing or seeking backward
  useEffect(() => {
    if (!isPlaying) {
      firedSfxIdsRef.current.clear();
      prevPlayTimeRef.current = currentTimeSec;
    }
  }, [isPlaying, currentTimeSec]);

  // Master timeline clock using requestAnimationFrame (+ synchronized SFX trigger)
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastFrameTsRef.current = null;
      return;
    }

    prevPlayTimeRef.current = useEditorStore.getState().currentTimeSec;
    firedSfxIdsRef.current.clear();

    const tick = (ts: number) => {
      if (lastFrameTsRef.current === null) {
        lastFrameTsRef.current = ts;
      }
      const deltaSec = Math.min(0.1, (ts - lastFrameTsRef.current) / 1000);
      lastFrameTsRef.current = ts;

      const state = useEditorStore.getState();
      const total = getProjectDuration(state.project);
      if (total <= 0) {
        state.setIsPlaying(false);
        return;
      }

      const prevTime = prevPlayTimeRef.current;
      const nextTime = Math.min(total, state.currentTimeSec + deltaSec);

      // Fire any SFX events whose startSec falls in [prevTime, nextTime]
      for (const fx of state.project.sfxTrack) {
        if (
          !firedSfxIdsRef.current.has(fx.id) &&
          fx.timelineStartSec >= prevTime - 0.03 &&
          fx.timelineStartSec <= nextTime + 0.01
        ) {
          firedSfxIdsRef.current.add(fx.id);
          playSfxEvent(fx, state.project.assets, state.isMuted, state.volume);
        }
      }

      prevPlayTimeRef.current = nextTime;

      if (nextTime >= total) {
        state.setCurrentTime(total);
        state.setIsPlaying(false);
        return;
      }

      state.setCurrentTime(nextTime);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying]);

  // Sync main <video> element to active timeline clip (skips cut silences automatically)
  useEffect(() => {
    const video = mainVideoRef.current;
    if (!video) return;

    const targetAsset = activeMainAsset ?? primaryAsset;
    if (!targetAsset) {
      if (lastLoadedMainUrlRef.current) {
        video.pause();
        video.removeAttribute('src');
        video.load();
        lastLoadedMainUrlRef.current = '';
      }
      return;
    }

    if (lastLoadedMainUrlRef.current !== targetAsset.url) {
      video.src = targetAsset.url;
      video.load();
      lastLoadedMainUrlRef.current = targetAsset.url;
      lastClipIdRef.current = null;
    }

    video.volume = isMuted || activeMainClip?.muted ? 0 : volume;
    video.muted = isMuted || Boolean(activeMainClip?.muted);

    if (!activeMainClip) {
      if (!video.paused) video.pause();
      lastClipIdRef.current = null;
      return;
    }

    const expectedSourceTime =
      activeMainClip.sourceStartSec + (currentTimeSec - activeMainClip.timelineStartSec);
    const clampedSource = Math.max(
      0,
      Math.min(targetAsset.durationSec - 0.01, expectedSourceTime),
    );
    const clipChanged = lastClipIdRef.current !== activeMainClip.id;
    lastClipIdRef.current = activeMainClip.id;

    const seekSafely = (time: number) => {
      if (video.readyState >= 1) {
        try {
          video.currentTime = time;
        } catch {
          // Ignore seek errors while metadata buffers
        }
      }
    };

    if (isPlaying) {
      const drift = Math.abs(video.currentTime - clampedSource);
      if (clipChanged || drift > 0.16) {
        seekSafely(clampedSource);
      }
      if (video.paused) {
        void video.play().catch(() => {});
      }
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(video.currentTime - clampedSource) > 0.025) {
        seekSafely(clampedSource);
      }
    }
  }, [activeMainAsset, activeMainClip, primaryAsset, currentTimeSec, isPlaying, volume, isMuted]);

  // Sync B-Roll <video> overlay if active B-roll is a video
  useEffect(() => {
    const video = brollVideoRef.current;
    if (!video || !activeBroll || !activeBrollAsset || activeBrollAsset.type !== 'video') {
      if (video && !video.paused) video.pause();
      return;
    }

    if (lastLoadedBrollUrlRef.current !== activeBrollAsset.url) {
      video.src = activeBrollAsset.url;
      video.load();
      lastLoadedBrollUrlRef.current = activeBrollAsset.url;
    }

    const localTime = Math.max(0, currentTimeSec - activeBroll.timelineStartSec);
    const looped =
      activeBrollAsset.durationSec > 0 ? localTime % activeBrollAsset.durationSec : localTime;

    if (isPlaying) {
      if (Math.abs(video.currentTime - looped) > 0.25 && video.readyState >= 1) {
        video.currentTime = looped;
      }
      if (video.paused) void video.play().catch(() => {});
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(video.currentTime - looped) > 0.03 && video.readyState >= 1) {
        video.currentTime = looped;
      }
    }
  }, [activeBroll, activeBrollAsset, currentTimeSec, isPlaying]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('video/')) {
      void importMainVideo(file);
    }
  };

  const hasVideo = project.mainTrack.length > 0;
  const hasStageContent =
    hasVideo ||
    project.brollTrack.length > 0 ||
    project.motionTrack.length > 0 ||
    project.captions.segments.length > 0;
  const clipCount = project.mainTrack.length;

  return (
    <section
      className="flex-1 min-w-0 flex flex-col bg-[#090B0E] relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <input
        ref={uploadInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importMainVideo(f);
          e.target.value = '';
        }}
      />

      {/* Preview canvas area */}
      <div
        ref={stageContainerRef}
        className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden"
      >
        {hasStageContent ? (
          <div
            style={{ width: `${frameSize.width}px`, height: `${frameSize.height}px`, containerType: 'inline-size' }}
            className={`relative bg-black rounded-md overflow-hidden border transition-colors ${
              isDragOver ? 'border-[#F59E0B]' : 'border-[#1E232E]'
            }`}
          >
            {/* Main Video Layer */}
            <video
              ref={mainVideoRef}
              playsInline
              preload="auto"
              onClick={togglePlay}
              style={{
                transform: `scale(${activeMainClip?.scale ?? 1})`,
                opacity: activeMainClip ? 1 : 0,
              }}
              className="w-full h-full object-contain cursor-pointer transition-transform duration-150 ease-out"
            />

            {/* B-Roll Overlay Layer */}
            {activeBroll && (
              <div
                key={activeBroll.id}
                style={{ opacity: activeBroll.opacity }}
                className={`absolute inset-0 pointer-events-none flex items-center justify-center transition-opacity duration-150 ${getTransitionClass(activeBroll.transitionIn)}`}
              >
                {activeBrollAsset?.type === 'video' ? (
                  <video
                    ref={brollVideoRef}
                    muted
                    playsInline
                    preload="auto"
                    className="w-full h-full object-cover"
                  />
                ) : activeBrollAsset?.type === 'image' ? (
                  <img
                    src={activeBrollAsset.url}
                    alt={activeBroll.keyword}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="px-4 py-2.5 rounded-md bg-[#0B0D10]/85 border border-[#2DD4BF]/50 text-center max-w-[80%]">
                    <p className="text-[11px] font-medium text-[#2DD4BF] mb-0.5">
                      Slot B-Roll
                    </p>
                    <p className="text-sm font-semibold text-white truncate">
                      {activeBroll.keyword}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Motion Graphics Overlays (FloomHQ-style) */}
            <MotionOverlayLayer
              overlays={project.motionTrack}
              currentTimeSec={currentTimeSec}
            />

            {/* Animated Caption Overlay (Tscaps-style) */}
            {project.captions.enabled && (
              <CaptionOverlay
                segments={project.captions.segments}
                preset={project.captions.preset}
                accentColor={project.captions.accentColor}
                fontSizePx={project.captions.fontSizePx}
                yPositionPercent={project.captions.yPositionPercent}
                currentTimeSec={currentTimeSec}
                containerWidth={frameSize.width}
              />
            )}

            {/* Subtle gap state when playhead sits between cuts */}
            {hasVideo && !activeMainClip && !activeBroll && project.motionTrack.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="text-xs font-mono text-[#64748B]">Celah kosong</span>
              </div>
            )}
          </div>
        ) : (
          <div
            onClick={() => uploadInputRef.current?.click()}
            className={`w-full max-w-lg border border-dashed rounded-lg px-8 py-12 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
              isDragOver
                ? 'border-[#F59E0B] bg-[#F59E0B]/5'
                : 'border-[#2B3240] hover:border-[#475569] bg-[#0F1218]'
            }`}
          >
            <div className="w-12 h-12 rounded-lg bg-[#181C24] border border-[#2A3140] flex items-center justify-center mb-4">
              <Film className="w-5 h-5 text-[#F59E0B]" />
            </div>
            <h2 className="text-base font-semibold text-[#F1F5F9] mb-1.5">
              Unggah Video Utama
            </h2>
            <p className="text-sm text-[#94A3B8] max-w-sm mb-5 leading-relaxed">
              Tarik dan lepas file video ke sini, atau pilih dari perangkat untuk mulai memotong jeda hening secara lokal.
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                uploadInputRef.current?.click();
              }}
              className="h-9 px-4 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Pilih File Video
            </button>
            <p className="mt-4 text-[11px] font-mono text-[#64748B]">
              MP4 · WebM · MOV — diproses 100% di browser
            </p>
          </div>
        )}
      </div>

      {/* Transport bar */}
      <div className="h-11 shrink-0 bg-[#101318] border-t border-[#222732] px-4 flex items-center justify-between gap-4">
        {/* Left: Playback controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCurrentTime(0)}
            disabled={!hasStageContent}
            title="Ke Awal"
            aria-label="Ke awal timeline"
            className="w-7 h-7 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E232D] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setCurrentTime(currentTimeSec - 0.1)}
            disabled={!hasStageContent}
            title="Mundur 0.1 detik (←)"
            aria-label="Mundur 0.1 detik"
            className="w-7 h-7 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E232D] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            disabled={!hasStageContent}
            title="Putar / Jeda (Space)"
            aria-label={isPlaying ? 'Jeda' : 'Putar'}
            className="w-8 h-8 rounded-md bg-[#1E232D] hover:bg-[#2B3342] text-white flex items-center justify-center disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setCurrentTime(currentTimeSec + 0.1)}
            disabled={!hasStageContent}
            title="Maju 0.1 detik (→)"
            aria-label="Maju 0.1 detik"
            className="w-7 h-7 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E232D] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="ml-2 flex items-center gap-1.5 font-mono text-xs tabular-nums whitespace-nowrap">
            <span className="text-[#F8FAFC] font-medium">{formatTimecode(currentTimeSec)}</span>
            <span className="text-[#475569]">/</span>
            <span className="text-[#94A3B8]">{formatTimecode(totalDuration)}</span>
          </div>
        </div>

        {/* Right: Quiet cut metadata & Volume */}
        <div className="flex items-center gap-4 shrink-0">
          {hasVideo && (
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#94A3B8] tabular-nums whitespace-nowrap">
              <span>{clipCount} klip</span>
              <span aria-hidden="true">·</span>
              <span>{project.aspectRatio}</span>
              {lastSilenceResult && lastSilenceResult.savedSec > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#F59E0B]">
                    hemat {lastSilenceResult.savedSec.toFixed(1)}s
                  </span>
                </>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Nyalakan suara' : 'Bisukan suara'}
              className="w-7 h-7 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E232D] cursor-pointer"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-3.5 h-3.5" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volume"
              className="studio-slider w-16"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
