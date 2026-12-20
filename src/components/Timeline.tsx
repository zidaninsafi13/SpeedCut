import { useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  Film,
  Layers,
  Minus,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getProjectDuration, useEditorStore } from '../store/useEditorStore';
import type { TrackKey } from '../types/project';
import { formatRulerTime } from '../utils/time';

interface DragState {
  mode: 'move' | 'trim-left' | 'trim-right';
  track: TrackKey;
  id: string;
  startClientX: number;
  initialStartSec: number;
  initialEndSec: number;
  historyPushed: boolean;
}

function ClipWaveform({
  peaks,
  assetDuration,
  sourceStartSec,
  sourceEndSec,
}: {
  peaks: number[];
  assetDuration: number;
  sourceStartSec: number;
  sourceEndSec: number;
}) {
  const bars = useMemo(() => {
    if (peaks.length === 0 || assetDuration <= 0) return [];
    const startRatio = Math.max(0, Math.min(1, sourceStartSec / assetDuration));
    const endRatio = Math.max(startRatio, Math.min(1, sourceEndSec / assetDuration));
    const startIdx = Math.floor(startRatio * peaks.length);
    const endIdx = Math.max(startIdx + 1, Math.ceil(endRatio * peaks.length));
    const slice = peaks.slice(startIdx, endIdx);

    // Downsample to at most 48 crisp bars per clip for ultra-light rendering
    const maxBars = 48;
    if (slice.length <= maxBars) return slice;
    const step = slice.length / maxBars;
    const out: number[] = [];
    for (let i = 0; i < maxBars; i += 1) {
      const a = Math.floor(i * step);
      const b = Math.min(slice.length, Math.ceil((i + 1) * step));
      let m = 0;
      for (let j = a; j < b; j += 1) {
        if (slice[j] > m) m = slice[j];
      }
      out.push(m);
    }
    return out;
  }, [peaks, assetDuration, sourceStartSec, sourceEndSec]);

  if (bars.length === 0) return null;

  return (
    <div
      className="absolute inset-x-0 bottom-0 h-5 flex items-end gap-[1px] px-0.5 opacity-45 pointer-events-none overflow-hidden"
      aria-hidden="true"
    >
      {bars.map((v, idx) => (
        <div
          key={idx}
          style={{ height: `${Math.max(12, Math.round(v * 100))}%` }}
          className="flex-1 bg-[#BFDBFE] rounded-t-[1px]"
        />
      ))}
    </div>
  );
}

export function Timeline() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const [dragInfo, setDragInfo] = useState<string | null>(null);

  const project = useEditorStore((s) => s.project);
  const currentTimeSec = useEditorStore((s) => s.currentTimeSec);
  const zoomPxPerSec = useEditorStore((s) => s.zoomPxPerSec);
  const selectedItem = useEditorStore((s) => s.selectedItem);
  const audioAnalysis = useEditorStore((s) => s.audioAnalysis);

  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setZoomPxPerSec = useEditorStore((s) => s.setZoomPxPerSec);
  const setSelectedItem = useEditorStore((s) => s.setSelectedItem);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const deleteSelectedItem = useEditorStore((s) => s.deleteSelectedItem);
  const ripplePackMain = useEditorStore((s) => s.ripplePackMain);
  const addBrollPlaceholder = useEditorStore((s) => s.addBrollPlaceholder);
  const moveItem = useEditorStore((s) => s.moveItem);
  const trimItem = useEditorStore((s) => s.trimItem);

  const totalDuration = useMemo(() => getProjectDuration(project), [project]);
  const displayDuration = Math.max(12, totalDuration + 4);
  const timelineWidthPx = Math.max(760, Math.ceil(displayDuration * zoomPxPerSec));

  // Adaptive ruler major tick interval
  const majorTickSec = useMemo(() => {
    const pxPerSec = zoomPxPerSec;
    if (pxPerSec >= 110) return 1;
    if (pxPerSec >= 55) return 2;
    if (pxPerSec >= 28) return 5;
    return 10;
  }, [zoomPxPerSec]);

  const ticks = useMemo(() => {
    const list: number[] = [];
    for (let t = 0; t <= displayDuration; t += majorTickSec) {
      list.push(t);
    }
    return list;
  }, [displayDuration, majorTickSec]);

  const timeFromClientX = (clientX: number): number => {
    const el = trackAreaRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    return Math.max(0, x / zoomPxPerSec);
  };

  // Ruler scrubbing handler
  const handleRulerPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setCurrentTime(timeFromClientX(e.clientX));

    const onMove = (ev: PointerEvent) => {
      setCurrentTime(timeFromClientX(ev.clientX));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Track background click jumps playhead and clears selection
  const handleTrackBgClick = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    setSelectedItem(null);
    setCurrentTime(timeFromClientX(e.clientX));
  };

  // Generic item move / trim drag handler
  const startItemDrag = (
    e: React.PointerEvent,
    mode: DragState['mode'],
    track: TrackKey,
    id: string,
    initialStartSec: number,
    initialEndSec: number,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    setSelectedItem({ track, id });
    const state: DragState = {
      mode,
      track,
      id,
      startClientX: e.clientX,
      initialStartSec,
      initialEndSec,
      historyPushed: false,
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - state.startClientX;
      if (Math.abs(dx) < 2 && !state.historyPushed) return;

      if (!state.historyPushed) {
        pushHistory();
        state.historyPushed = true;
        setDragInfo(`${track}:${id}:${mode}`);
      }

      const deltaSec = dx / zoomPxPerSec;
      if (state.mode === 'move') {
        moveItem(state.track, state.id, state.initialStartSec + deltaSec);
      } else if (state.mode === 'trim-left') {
        trimItem(state.track, state.id, 'left', state.initialStartSec + deltaSec);
      } else {
        trimItem(state.track, state.id, 'right', state.initialEndSec + deltaSec);
      }
    };

    const onUp = () => {
      setDragInfo(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleFitZoom = () => {
    const containerW = scrollContainerRef.current?.clientWidth ?? 900;
    if (totalDuration <= 0) {
      setZoomPxPerSec(60);
      return;
    }
    const target = Math.floor((containerW - 48) / Math.max(4, totalDuration));
    setZoomPxPerSec(target);
  };

  const playheadLeftPx = Math.round(currentTimeSec * zoomPxPerSec);
  const canSplit = project.mainTrack.length > 0 || project.brollTrack.length > 0;
  const hasMultipleMainClips = project.mainTrack.length > 1;

  const isSelected = (track: TrackKey, id: string) =>
    selectedItem?.track === track && selectedItem?.id === id;

  return (
    <section className="h-[272px] shrink-0 bg-[#0E1116] border-t border-[#222732] flex flex-col select-none">
      {/* Timeline toolbar */}
      <div className="h-10 shrink-0 bg-[#12161D] border-b border-[#222732] px-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={splitAtPlayhead}
            disabled={!canSplit}
            title="Split di Playhead (S)"
            className="h-7 px-2.5 rounded bg-[#1A202B] hover:bg-[#242B3A] border border-[#2C3445] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Scissors className="w-3.5 h-3.5 text-[#F59E0B]" />
            Split
          </button>

          <button
            type="button"
            onClick={() => deleteSelectedItem(true)}
            disabled={!selectedItem}
            title="Hapus Item Terpilih (Delete)"
            className="h-7 px-2.5 rounded bg-[#1A202B] hover:bg-[#2B2023] border border-[#2C3445] hover:border-[#7F1D1D] text-xs font-medium text-[#CBD5E1] hover:text-[#FCA5A5] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Hapus
          </button>

          {hasMultipleMainClips && (
            <button
              type="button"
              onClick={ripplePackMain}
              title="Rapatkan celah kosong pada Main Video"
              className="h-7 px-2.5 rounded bg-[#1A202B] hover:bg-[#242B3A] border border-[#2C3445] text-xs font-medium text-[#CBD5E1] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <AlignLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
              Rapatkan Celah
            </button>
          )}

          <div className="h-4 w-px bg-[#222732] mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={() => addBrollPlaceholder('B-Roll')}
            className="h-7 px-2.5 rounded hover:bg-[#1E2430] text-xs font-medium text-[#94A3B8] hover:text-[#5EEAD4] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Slot B-Roll
          </button>
        </div>

        {/* Zoom controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleFitZoom}
            className="h-6 px-2 rounded text-[11px] font-medium text-[#94A3B8] hover:text-white hover:bg-[#1E2430] cursor-pointer whitespace-nowrap"
          >
            Pas Layar
          </button>
          <button
            type="button"
            onClick={() => setZoomPxPerSec(zoomPxPerSec - 15)}
            aria-label="Perkecil timeline"
            className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E2430] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={15}
            max={220}
            step={1}
            value={zoomPxPerSec}
            onChange={(e) => setZoomPxPerSec(Number(e.target.value))}
            aria-label="Zoom timeline"
            className="studio-slider w-20"
          />
          <button
            type="button"
            onClick={() => setZoomPxPerSec(zoomPxPerSec + 15)}
            aria-label="Perbesar timeline"
            className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E2430] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="hidden md:inline text-[11px] font-mono tabular-nums text-[#64748B] w-14 text-right">
            {zoomPxPerSec}px/s
          </span>
        </div>
      </div>

      {/* Main timeline grid: fixed track headers + scrollable lanes */}
      <div className="flex-1 min-h-0 flex">
        {/* Track headers column */}
        <div className="w-36 shrink-0 bg-[#101318] border-r border-[#222732] flex flex-col">
          <div className="h-7 border-b border-[#222732] px-3 flex items-center text-[11px] font-mono text-[#64748B]">
            Tracks
          </div>
          <div className="h-16 border-b border-[#1B2029] px-3 flex items-center gap-2 text-xs font-medium text-[#E2E8F0]">
            <Video className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
            <span className="truncate">Main Video</span>
          </div>
          <div className="h-12 border-b border-[#1B2029] px-3 flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
            <Film className="w-3.5 h-3.5 text-[#2DD4BF] shrink-0" />
            <span className="truncate">B-Roll</span>
          </div>
          <div className="h-12 border-b border-[#1B2029] px-3 flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
            <Sparkles className="w-3.5 h-3.5 text-[#A78BFA] shrink-0" />
            <span className="truncate">Motion & Teks</span>
          </div>
          <div className="h-11 px-3 flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
            <Volume2 className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
            <span className="truncate">SFX</span>
          </div>
        </div>

        {/* Scrollable timeline lanes */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden relative bg-[#0B0D10]"
        >
          <div
            ref={trackAreaRef}
            style={{ width: `${timelineWidthPx}px` }}
            className="relative h-full flex flex-col"
          >
            {/* Time ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="h-7 shrink-0 border-b border-[#222732] bg-[#101318] relative cursor-ew-resize"
            >
              {ticks.map((t) => {
                const left = Math.round(t * zoomPxPerSec);
                return (
                  <div
                    key={t}
                    style={{ left: `${left}px` }}
                    className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-[#64748B] pl-1 pt-0.5 leading-none">
                      {formatRulerTime(t)}
                    </span>
                    <div className="w-px h-2 bg-[#2C3445]" />
                  </div>
                );
              })}
            </div>

            {/* Track 1: Main Video */}
            <div
              onClick={handleTrackBgClick}
              className="h-16 border-b border-[#181C24] relative flex items-center"
            >
              {project.mainTrack.length === 0 && (
                <div className="px-4 text-xs text-[#475569] pointer-events-none">
                  Belum ada video utama — klik tombol Video Utama di atas
                </div>
              )}

              {project.mainTrack.map((clip) => {
                const asset = project.assets.find((a) => a.id === clip.assetId);
                const left = clip.timelineStartSec * zoomPxPerSec;
                const width = Math.max(12, (clip.timelineEndSec - clip.timelineStartSec) * zoomPxPerSec);
                const selected = isSelected('main', clip.id);
                const hasWave =
                  audioAnalysis && asset && audioAnalysis.assetId === asset.id;

                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) =>
                      startItemDrag(
                        e,
                        'move',
                        'main',
                        clip.id,
                        clip.timelineStartSec,
                        clip.timelineEndSec,
                      )
                    }
                    style={{ left: `${left}px`, width: `${width}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded overflow-hidden cursor-grab active:cursor-grabbing border transition-colors ${
                      selected
                        ? 'bg-[#1D3557] border-[#F59E0B] z-10'
                        : 'bg-[#172840] border-[#2A4A75] hover:border-[#4B79B8]'
                    } ${dragInfo === `main:${clip.id}:move` ? 'opacity-90' : ''}`}
                  >
                    {/* Waveform inside clip */}
                    {hasWave && asset && (
                      <ClipWaveform
                        peaks={audioAnalysis.waveformPeaks}
                        assetDuration={asset.durationSec}
                        sourceStartSec={clip.sourceStartSec}
                        sourceEndSec={clip.sourceEndSec}
                      />
                    )}

                    {/* Clip label */}
                    <div className="relative z-10 px-2 pt-1 flex items-center justify-between gap-1 text-[11px] pointer-events-none">
                      <span className="font-medium text-[#E2E8F0] truncate">
                        {asset?.name ?? 'Klip'}
                      </span>
                      {width > 64 && clip.scale !== 1 && (
                        <span className="font-mono tabular-nums text-[10px] text-[#FCD34D] shrink-0">
                          {clip.scale.toFixed(2)}x
                        </span>
                      )}
                    </div>
                    {width > 80 && (
                      <div className="relative z-10 px-2 text-[10px] font-mono tabular-nums text-[#93C5FD]/80 pointer-events-none truncate">
                        {(clip.timelineEndSec - clip.timelineStartSec).toFixed(1)}s
                      </div>
                    )}

                    {/* Left trim handle */}
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'trim-left',
                          'main',
                          clip.id,
                          clip.timelineStartSec,
                          clip.timelineEndSec,
                        )
                      }
                      title="Geser untuk trim awal"
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-[#F59E0B]/70 z-20"
                    />
                    {/* Right trim handle */}
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'trim-right',
                          'main',
                          clip.id,
                          clip.timelineStartSec,
                          clip.timelineEndSec,
                        )
                      }
                      title="Geser untuk trim akhir"
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-[#F59E0B]/70 z-20"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 2: B-Roll */}
            <div
              onClick={handleTrackBgClick}
              className="h-12 border-b border-[#181C24] relative"
            >
              {project.brollTrack.length === 0 && (
                <div className="h-full flex items-center px-4 text-[11px] text-[#334155] pointer-events-none">
                  Track B-Roll
                </div>
              )}

              {project.brollTrack.map((b) => {
                const left = b.timelineStartSec * zoomPxPerSec;
                const width = Math.max(18, (b.timelineEndSec - b.timelineStartSec) * zoomPxPerSec);
                const selected = isSelected('broll', b.id);

                return (
                  <div
                    key={b.id}
                    onPointerDown={(e) =>
                      startItemDrag(
                        e,
                        'move',
                        'broll',
                        b.id,
                        b.timelineStartSec,
                        b.timelineEndSec,
                      )
                    }
                    style={{ left: `${left}px`, width: `${width}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded overflow-hidden cursor-grab active:cursor-grabbing border flex items-center px-2 ${
                      selected
                        ? 'bg-[#134E4A] border-[#F59E0B] z-10'
                        : 'bg-[#113734] border-[#1F6B64] hover:border-[#2DD4BF]'
                    }`}
                  >
                    <Layers className="w-3 h-3 text-[#5EEAD4] mr-1.5 shrink-0 pointer-events-none" />
                    <span className="text-[11px] font-medium text-[#CCFBF1] truncate pointer-events-none">
                      {b.keyword}
                    </span>

                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'trim-left',
                          'broll',
                          b.id,
                          b.timelineStartSec,
                          b.timelineEndSec,
                        )
                      }
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[#F59E0B]/70 z-20"
                    />
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'trim-right',
                          'broll',
                          b.id,
                          b.timelineStartSec,
                          b.timelineEndSec,
                        )
                      }
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[#F59E0B]/70 z-20"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 3: Motion & Captions */}
            <div
              onClick={handleTrackBgClick}
              className="h-12 border-b border-[#181C24] relative"
            >
              {project.motionTrack.length === 0 && project.captions.segments.length === 0 && (
                <div className="h-full flex items-center px-4 text-[11px] text-[#334155] pointer-events-none">
                  Track Motion & Captions — tambah dari panel kanan
                </div>
              )}

              {project.motionTrack.map((m) => {
                const left = m.timelineStartSec * zoomPxPerSec;
                const width = Math.max(18, (m.timelineEndSec - m.timelineStartSec) * zoomPxPerSec);
                const selected = isSelected('motion', m.id);
                return (
                  <div
                    key={m.id}
                    onPointerDown={(e) =>
                      startItemDrag(e, 'move', 'motion', m.id, m.timelineStartSec, m.timelineEndSec)
                    }
                    style={{ left: `${left}px`, width: `${width}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded overflow-hidden cursor-grab border flex items-center px-2 ${
                      selected
                        ? 'bg-[#3B2667] border-[#F59E0B] z-10'
                        : 'bg-[#281C47] border-[#5B4196] hover:border-[#A78BFA]'
                    }`}
                  >
                    <span className="text-[11px] text-[#EDE9FE] truncate pointer-events-none">
                      {m.props.title || m.type}
                    </span>
                  </div>
                );
              })}

              {project.captions.segments.map((seg) => {
                const left = seg.startSec * zoomPxPerSec;
                const width = Math.max(18, (seg.endSec - seg.startSec) * zoomPxPerSec);
                const selected = isSelected('caption', seg.id);
                return (
                  <div
                    key={seg.id}
                    onPointerDown={(e) =>
                      startItemDrag(e, 'move', 'caption', seg.id, seg.startSec, seg.endSec)
                    }
                    style={{ left: `${left}px`, width: `${width}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded overflow-hidden cursor-grab border flex items-center px-2 ${
                      selected
                        ? 'bg-[#3F2E56] border-[#F59E0B] z-10'
                        : 'bg-[#241B35] border-[#4C3A6B] hover:border-[#A78BFA]'
                    }`}
                  >
                    <span className="text-[11px] text-[#DDD6FE] truncate pointer-events-none">
                      {seg.text}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Track 4: SFX */}
            <div onClick={handleTrackBgClick} className="h-11 relative">
              {project.sfxTrack.length === 0 && (
                <div className="h-full flex items-center px-4 text-[11px] text-[#334155] pointer-events-none">
                  Track SFX — klik Auto-SFX atau tambah manual
                </div>
              )}

              {project.sfxTrack.map((fx) => {
                const left = fx.timelineStartSec * zoomPxPerSec;
                const width = Math.max(20, fx.durationSec * zoomPxPerSec);
                const selected = isSelected('sfx', fx.id);
                return (
                  <div
                    key={fx.id}
                    onPointerDown={(e) =>
                      startItemDrag(
                        e,
                        'move',
                        'sfx',
                        fx.id,
                        fx.timelineStartSec,
                        fx.timelineStartSec + fx.durationSec,
                      )
                    }
                    style={{ left: `${left}px`, width: `${width}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded overflow-hidden cursor-grab border flex items-center px-2 ${
                      selected
                        ? 'bg-[#5C3B09] border-[#F59E0B] z-10'
                        : 'bg-[#3A270B] border-[#78500F] hover:border-[#F59E0B]'
                    }`}
                  >
                    <Minus className="w-3 h-3 text-[#FBBF24] mr-1 shrink-0 pointer-events-none" />
                    <span className="text-[10px] font-mono text-[#FDE68A] truncate pointer-events-none">
                      {fx.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Vertical playhead spanning ruler + all 4 tracks */}
            <div
              style={{ left: `${playheadLeftPx}px` }}
              className="absolute top-0 bottom-0 w-px bg-[#F59E0B] z-30 pointer-events-none"
            >
              <div className="w-3 h-3 -ml-[5.5px] bg-[#F59E0B] rounded-b-[3px] rounded-t-[1px]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
