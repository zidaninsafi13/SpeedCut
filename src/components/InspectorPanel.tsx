import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Loader2,
  Maximize2,
  MessageSquareText,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { runAutoTranscribe } from '../ai/geminiController';
import { BUILTIN_SFX_OPTIONS, playSfxEvent, playSynthSfx } from '../engine/sfxSynth';
import { MOTION_PRESETS } from '../plugins/MotionOverlays';
import { CAPTION_PRESETS } from '../presets/captions';
import { getProjectDuration, useEditorStore } from '../store/useEditorStore';
import type { MotionComponentType, TransitionType } from '../types/project';
import { formatDurationShort } from '../utils/time';

type InspectorTab = 'autocut' | 'caption' | 'motion';

const TRANSITION_OPTIONS: { value: TransitionType; label: string }[] = [
  { value: 'none', label: 'Tanpa Transisi' },
  { value: 'cut', label: 'Hard Cut' },
  { value: 'zoom-in', label: 'Zoom In' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'fade', label: 'Fade' },
];

const ACCENT_SWATCHES = ['#F59E0B', '#22C55E', '#38BDF8', '#F43F5E', '#FFFFFF'];

function SilenceLevelGraph() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioAnalysis = useEditorStore((s) => s.audioAnalysis);
  const thresholdDb = useEditorStore((s) => s.project.silenceConfig.thresholdDb);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioAnalysis || audioAnalysis.rmsDbSeries.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = '#090B0E';
    ctx.fillRect(0, 0, width, height);

    const minDb = -70;
    const maxDb = 0;
    const dbToY = (db: number) => {
      const norm = Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb)));
      return height - norm * height;
    };

    const series = audioAnalysis.rmsDbSeries;
    const step = series.length / width;

    for (let x = 0; x < width; x += 1) {
      const start = Math.floor(x * step);
      const end = Math.min(series.length, Math.ceil((x + 1) * step));
      let peakDb = -100;
      for (let i = start; i < end; i += 1) {
        if (series[i] > peakDb) peakDb = series[i];
      }
      const y = dbToY(peakDb);
      ctx.fillStyle = peakDb >= thresholdDb ? '#3B82F6' : '#334155';
      ctx.fillRect(x, y, 1, Math.max(1, height - y));
    }

    const ty = dbToY(thresholdDb);
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(width, ty);
    ctx.stroke();
    ctx.setLineDash([]);
  }, [audioAnalysis, thresholdDb]);

  if (!audioAnalysis) return null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
        <span>Profil Level Audio (RMS)</span>
        <span className="font-mono tabular-nums text-[#F59E0B]">{thresholdDb} dB</span>
      </div>
      <div className="rounded border border-[#222732] overflow-hidden">
        <canvas ref={canvasRef} width={270} height={64} className="w-full h-16 block" />
      </div>
      <div className="flex items-center justify-between text-[10px] text-[#64748B]">
        <span>Biru: aktif (dipertahankan)</span>
        <span>Abu: hening (dipotong)</span>
      </div>
    </div>
  );
}

function getMotionIcon(type: MotionComponentType) {
  switch (type) {
    case 'notification-banner':
      return <Bell className="w-3.5 h-3.5 text-[#F59E0B]" />;
    case 'typing-text':
      return <Type className="w-3.5 h-3.5 text-[#38BDF8]" />;
    case 'keyword-callout':
      return <Zap className="w-3.5 h-3.5 text-[#A78BFA]" />;
    case 'lower-third':
      return <MessageSquareText className="w-3.5 h-3.5 text-[#2DD4BF]" />;
  }
}

export function InspectorPanel() {
  const [activeTab, setActiveTab] = useState<InspectorTab>('autocut');
  const [zoomPreset, setZoomPreset] = useState<number>(1.12);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const sfxInputRef = useRef<HTMLInputElement>(null);

  const project = useEditorStore((s) => s.project);
  const selectedItem = useEditorStore((s) => s.selectedItem);
  const isAnalyzingSilence = useEditorStore((s) => s.isAnalyzingSilence);
  const lastSilenceResult = useEditorStore((s) => s.lastSilenceResult);
  const volume = useEditorStore((s) => s.volume);
  const isMuted = useEditorStore((s) => s.isMuted);

  const setSilenceConfig = useEditorStore((s) => s.setSilenceConfig);
  const runAutoCutSilence = useEditorStore((s) => s.runAutoCutSilence);
  const resetMainTrackCuts = useEditorStore((s) => s.resetMainTrackCuts);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const deleteSelectedItem = useEditorStore((s) => s.deleteSelectedItem);
  const setSelectedItem = useEditorStore((s) => s.setSelectedItem);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const showNotice = useEditorStore((s) => s.showNotice);

  const applyJumpCutZoom = useEditorStore((s) => s.applyJumpCutZoom);
  const setCaptionConfig = useEditorStore((s) => s.setCaptionConfig);
  const addCaptionSegment = useEditorStore((s) => s.addCaptionSegment);
  const importSrtFile = useEditorStore((s) => s.importSrtFile);
  const addMotionOverlay = useEditorStore((s) => s.addMotionOverlay);
  const addSfxEvent = useEditorStore((s) => s.addSfxEvent);
  const importCustomSfx = useEditorStore((s) => s.importCustomSfx);
  const runAutoSfx = useEditorStore((s) => s.runAutoSfx);
  const clearSfxTrack = useEditorStore((s) => s.clearSfxTrack);

  const updateMainClip = useEditorStore((s) => s.updateMainClip);
  const updateBrollClip = useEditorStore((s) => s.updateBrollClip);
  const updateMotionOverlay = useEditorStore((s) => s.updateMotionOverlay);
  const updateCaptionSegment = useEditorStore((s) => s.updateCaptionSegment);
  const updateSfxEvent = useEditorStore((s) => s.updateSfxEvent);

  const totalDuration = useMemo(() => getProjectDuration(project), [project]);

  const primaryAsset = useMemo(() => {
    const first = project.mainTrack[0];
    return first ? project.assets.find((a) => a.id === first.assetId) ?? null : null;
  }, [project.mainTrack, project.assets]);

  const isJumpCutActive = useMemo(
    () => project.mainTrack.some((c, i) => i % 2 === 1 && c.scale > 1.01),
    [project.mainTrack],
  );

  const selectedMain =
    selectedItem?.track === 'main'
      ? project.mainTrack.find((c) => c.id === selectedItem.id) ?? null
      : null;
  const selectedBroll =
    selectedItem?.track === 'broll'
      ? project.brollTrack.find((b) => b.id === selectedItem.id) ?? null
      : null;
  const selectedMotion =
    selectedItem?.track === 'motion'
      ? project.motionTrack.find((m) => m.id === selectedItem.id) ?? null
      : null;
  const selectedCaption =
    selectedItem?.track === 'caption'
      ? project.captions.segments.find((c) => c.id === selectedItem.id) ?? null
      : null;
  const selectedSfx =
    selectedItem?.track === 'sfx'
      ? project.sfxTrack.find((fx) => fx.id === selectedItem.id) ?? null
      : null;

  const hasSelection = Boolean(
    selectedMain || selectedBroll || selectedMotion || selectedCaption || selectedSfx,
  );

  const canResetCuts =
    Boolean(primaryAsset) &&
    (project.mainTrack.length > 1 ||
      (project.mainTrack[0] &&
        (project.mainTrack[0].sourceStartSec > 0.05 ||
          project.mainTrack[0].sourceEndSec < (primaryAsset?.durationSec ?? 0) - 0.05)));

  const handleSrtChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void importSrtFile(file);
    e.target.value = '';
  };

  const handleSfxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void importCustomSfx(file);
    e.target.value = '';
  };

  return (
    <aside className="w-[308px] lg:w-[324px] shrink-0 bg-[#101318] border-l border-[#222732] flex flex-col min-h-0">
      <input
        ref={srtInputRef}
        type="file"
        accept=".srt,text/plain"
        className="hidden"
        onChange={handleSrtChange}
      />
      <input
        ref={sfxInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={handleSfxChange}
      />

      {/* Header / Tabs */}
      {hasSelection ? (
        <div className="h-10 shrink-0 px-4 border-b border-[#222732] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#94A3B8]" />
            <h2 className="text-xs font-semibold text-[#E2E8F0]">Properti Item</h2>
          </div>
          <button
            type="button"
            onClick={() => setSelectedItem(null)}
            className="text-[11px] text-[#94A3B8] hover:text-white cursor-pointer"
          >
            Kembali ke Panel
          </button>
        </div>
      ) : (
        <div
          className="h-10 shrink-0 px-2 border-b border-[#222732] flex items-center gap-1"
          role="tablist"
          aria-label="Panel Speed-Edit"
        >
          {[
            { id: 'autocut' as const, label: 'Auto-Cut' },
            { id: 'caption' as const, label: 'Caption' },
            { id: 'motion' as const, label: 'Motion & SFX' },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 h-7 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#1D232E] text-[#F8FAFC]'
                    : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
        {/* SELECTED: Main Video Clip */}
        {selectedMain && (
          <div className="space-y-4">
            <div className="text-xs text-[#94A3B8]">
              <p className="text-[#F1F5F9] font-medium truncate">
                {project.assets.find((a) => a.id === selectedMain.assetId)?.name ?? 'Klip Utama'}
              </p>
              <p className="font-mono tabular-nums text-[11px] mt-0.5">
                Track Main Video · {(selectedMain.timelineEndSec - selectedMain.timelineStartSec).toFixed(2)}s
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Mulai (dtk)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedMain.timelineStartSec}
                  onChange={(e) =>
                    updateMainClip(selectedMain.id, { timelineStartSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] focus:border-[#F59E0B] text-xs font-mono tabular-nums text-[#F1F5F9] outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Source In</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedMain.sourceStartSec}
                  onChange={(e) =>
                    updateMainClip(selectedMain.id, { sourceStartSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] focus:border-[#F59E0B] text-xs font-mono tabular-nums text-[#F1F5F9] outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Source Out</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedMain.sourceEndSec}
                  onChange={(e) =>
                    updateMainClip(selectedMain.id, { sourceEndSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] focus:border-[#F59E0B] text-xs font-mono tabular-nums text-[#F1F5F9] outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Durasi</span>
                <div className="w-full h-8 px-2.5 rounded bg-[#141820] border border-[#222732] flex items-center text-xs font-mono tabular-nums text-[#CBD5E1]">
                  {(selectedMain.timelineEndSec - selectedMain.timelineStartSec).toFixed(2)}s
                </div>
              </label>
            </div>

            <div className="pt-3 border-t border-[#222732] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#CBD5E1]">Skala (Zoom)</span>
                <span className="font-mono tabular-nums text-[#F59E0B]">
                  {selectedMain.scale.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={2}
                step={0.02}
                value={selectedMain.scale}
                onChange={(e) =>
                  updateMainClip(selectedMain.id, { scale: Number(e.target.value) })
                }
                className="studio-slider w-full"
              />
              <div className="flex items-center gap-1.5 pt-1">
                {[1, 1.12, 1.25, 1.5].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateMainClip(selectedMain.id, { scale: preset })}
                    className={`flex-1 h-6 rounded text-[11px] font-mono tabular-nums border cursor-pointer transition-colors ${
                      Math.abs(selectedMain.scale - preset) < 0.01
                        ? 'bg-[#222834] border-[#F59E0B] text-white'
                        : 'bg-[#0B0D10] border-[#252B36] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {preset}x
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[#94A3B8] block">Transisi Masuk</span>
              <select
                value={selectedMain.transitionIn}
                onChange={(e) =>
                  updateMainClip(selectedMain.id, {
                    transitionIn: e.target.value as TransitionType,
                  })
                }
                className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs text-[#F1F5F9] outline-none focus:border-[#F59E0B]"
              >
                {TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center justify-between py-2 border-t border-[#222732] cursor-pointer">
              <span className="text-xs text-[#CBD5E1]">Bisukan audio klip ini</span>
              <input
                type="checkbox"
                checked={Boolean(selectedMain.muted)}
                onChange={(e) =>
                  updateMainClip(selectedMain.id, { muted: e.target.checked })
                }
                className="accent-[#F59E0B] w-4 h-4 cursor-pointer"
              />
            </label>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={splitAtPlayhead}
                className="flex-1 h-8 rounded-md bg-[#1A202B] hover:bg-[#242B3A] border border-[#2C3445] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5 text-[#F59E0B]" />
                Split
              </button>
              <button
                type="button"
                onClick={() => deleteSelectedItem(true)}
                className="flex-1 h-8 rounded-md bg-[#1A202B] hover:bg-[#2B2023] border border-[#2C3445] hover:border-[#7F1D1D] text-xs font-medium text-[#FCA5A5] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus
              </button>
            </div>
          </div>
        )}

        {/* SELECTED: B-Roll */}
        {selectedBroll && (
          <div className="space-y-4">
            <div className="text-xs text-[#94A3B8]">
              <p className="text-[#5EEAD4] font-medium">Track B-Roll</p>
              <p className="font-mono tabular-nums text-[11px] mt-0.5">
                {selectedBroll.assetId ? 'Media terpasang' : 'Slot keyword'}
              </p>
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] text-[#94A3B8] block">Label / Keyword</span>
              <input
                type="text"
                value={selectedBroll.keyword}
                onChange={(e) => updateBrollClip(selectedBroll.id, { keyword: e.target.value })}
                className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] focus:border-[#F59E0B] text-xs text-[#F1F5F9] outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Mulai (dtk)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedBroll.timelineStartSec}
                  onChange={(e) =>
                    updateBrollClip(selectedBroll.id, { timelineStartSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-[#F1F5F9] outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Selesai (dtk)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.2}
                  value={selectedBroll.timelineEndSec}
                  onChange={(e) =>
                    updateBrollClip(selectedBroll.id, { timelineEndSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-[#F1F5F9] outline-none"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#CBD5E1]">Opasitas</span>
                <span className="font-mono tabular-nums text-[#5EEAD4]">
                  {Math.round(selectedBroll.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={selectedBroll.opacity}
                onChange={(e) =>
                  updateBrollClip(selectedBroll.id, { opacity: Number(e.target.value) })
                }
                className="studio-slider w-full"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[#94A3B8] block">Transisi Masuk</span>
              <select
                value={selectedBroll.transitionIn}
                onChange={(e) =>
                  updateBrollClip(selectedBroll.id, {
                    transitionIn: e.target.value as TransitionType,
                  })
                }
                className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs text-[#F1F5F9] outline-none"
              >
                {TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => deleteSelectedItem(false)}
              className="w-full h-8 rounded-md bg-[#1A202B] hover:bg-[#2B2023] border border-[#2C3445] hover:border-[#7F1D1D] text-xs font-medium text-[#FCA5A5] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus B-Roll
            </button>
          </div>
        )}

        {/* SELECTED: Motion Overlay */}
        {selectedMotion && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              {getMotionIcon(selectedMotion.type)}
              <p className="text-xs font-semibold text-[#EDE9FE]">
                {MOTION_PRESETS.find((p) => p.type === selectedMotion.type)?.label ?? 'Motion Overlay'}
              </p>
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] text-[#94A3B8] block">Judul Utama</span>
              <input
                type="text"
                value={selectedMotion.props.title ?? ''}
                onChange={(e) =>
                  updateMotionOverlay(selectedMotion.id, { props: { title: e.target.value } })
                }
                className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] focus:border-[#F59E0B] text-xs text-white outline-none"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-[#94A3B8] block">Subjudul / Isi</span>
              <textarea
                rows={2}
                value={selectedMotion.props.subtitle ?? ''}
                onChange={(e) =>
                  updateMotionOverlay(selectedMotion.id, { props: { subtitle: e.target.value } })
                }
                className="w-full p-2.5 rounded bg-[#0B0D10] border border-[#2A3140] focus:border-[#F59E0B] text-xs text-white outline-none resize-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Mulai (dtk)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedMotion.timelineStartSec}
                  onChange={(e) =>
                    updateMotionOverlay(selectedMotion.id, {
                      timelineStartSec: Number(e.target.value),
                    })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-white outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Selesai (dtk)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.2}
                  value={selectedMotion.timelineEndSec}
                  onChange={(e) =>
                    updateMotionOverlay(selectedMotion.id, {
                      timelineEndSec: Number(e.target.value),
                    })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-white outline-none"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[#94A3B8] block">Posisi Vertikal</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['top', 'center', 'bottom'] as const).map((pos) => {
                  const active = (selectedMotion.props.position ?? 'center') === pos;
                  return (
                    <button
                      key={pos}
                      type="button"
                      onClick={() =>
                        updateMotionOverlay(selectedMotion.id, { props: { position: pos } })
                      }
                      className={`h-7 rounded text-[11px] capitalize border cursor-pointer ${
                        active
                          ? 'bg-[#222834] border-[#F59E0B] text-white'
                          : 'bg-[#0B0D10] border-[#252B36] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {pos === 'top' ? 'Atas' : pos === 'center' ? 'Tengah' : 'Bawah'}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[#94A3B8] block">Warna Aksen</span>
              <div className="flex items-center gap-2">
                {ACCENT_SWATCHES.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() =>
                      updateMotionOverlay(selectedMotion.id, { props: { accentColor: color } })
                    }
                    style={{ backgroundColor: color }}
                    aria-label={`Pilih warna ${color}`}
                    className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                      selectedMotion.props.accentColor === color
                        ? 'border-white scale-110'
                        : 'border-transparent opacity-80 hover:opacity-100'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  value={selectedMotion.props.accentColor || '#F59E0B'}
                  onChange={(e) =>
                    updateMotionOverlay(selectedMotion.id, {
                      props: { accentColor: e.target.value },
                    })
                  }
                  className="w-7 h-6 bg-transparent border-0 cursor-pointer"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => deleteSelectedItem(false)}
              className="w-full h-8 rounded-md bg-[#1A202B] hover:bg-[#2B2023] border border-[#2C3445] hover:border-[#7F1D1D] text-xs font-medium text-[#FCA5A5] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Overlay
            </button>
          </div>
        )}

        {/* SELECTED: Caption Segment */}
        {selectedCaption && (
          <div className="space-y-4">
            <p className="text-xs font-semibold text-[#DDD6FE]">Segmen Caption</p>
            <label className="space-y-1 block">
              <span className="text-[11px] text-[#94A3B8] block">Teks Caption</span>
              <textarea
                rows={3}
                value={selectedCaption.text}
                onChange={(e) =>
                  updateCaptionSegment(selectedCaption.id, { text: e.target.value })
                }
                className="w-full p-2.5 rounded bg-[#0B0D10] border border-[#2A3140] focus:border-[#F59E0B] text-xs text-white outline-none resize-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Mulai (dtk)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedCaption.startSec}
                  onChange={(e) =>
                    updateCaptionSegment(selectedCaption.id, { startSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-white outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Selesai (dtk)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.2}
                  value={selectedCaption.endSec}
                  onChange={(e) =>
                    updateCaptionSegment(selectedCaption.id, { endSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-white outline-none"
                />
              </label>
            </div>
            <p className="text-[11px] text-[#64748B] leading-relaxed">
              Timestamp highlight per kata otomatis dibagi ulang setiap kali teks atau waktu diubah.
            </p>
            <button
              type="button"
              onClick={() => deleteSelectedItem(false)}
              className="w-full h-8 rounded-md bg-[#1A202B] hover:bg-[#2B2023] border border-[#2C3445] hover:border-[#7F1D1D] text-xs font-medium text-[#FCA5A5] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Caption
            </button>
          </div>
        )}

        {/* SELECTED: SFX Event */}
        {selectedSfx && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[#FBBF24]">Event SFX</p>
              <button
                type="button"
                onClick={() => playSfxEvent(selectedSfx, project.assets, isMuted, volume)}
                className="h-7 px-2.5 rounded bg-[#1D232E] hover:bg-[#283040] text-[11px] text-[#FDE68A] flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                Dengar
              </button>
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] text-[#94A3B8] block">Label</span>
              <input
                type="text"
                value={selectedSfx.label}
                onChange={(e) => updateSfxEvent(selectedSfx.id, { label: e.target.value })}
                className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs text-white outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Mulai (dtk)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  value={selectedSfx.timelineStartSec}
                  onChange={(e) =>
                    updateSfxEvent(selectedSfx.id, { timelineStartSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-white outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Durasi (dtk)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.12}
                  value={selectedSfx.durationSec}
                  onChange={(e) =>
                    updateSfxEvent(selectedSfx.id, { durationSec: Number(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#0B0D10] border border-[#2A3140] text-xs font-mono tabular-nums text-white outline-none"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#CBD5E1]">Volume</span>
                <span className="font-mono tabular-nums text-[#FBBF24]">
                  {selectedSfx.volumeDb} dB
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={3}
                step={1}
                value={selectedSfx.volumeDb}
                onChange={(e) =>
                  updateSfxEvent(selectedSfx.id, { volumeDb: Number(e.target.value) })
                }
                className="studio-slider w-full"
              />
            </div>

            <button
              type="button"
              onClick={() => deleteSelectedItem(false)}
              className="w-full h-8 rounded-md bg-[#1A202B] hover:bg-[#2B2023] border border-[#2C3445] hover:border-[#7F1D1D] text-xs font-medium text-[#FCA5A5] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus SFX
            </button>
          </div>
        )}

        {/* TAB 1: AUTO-CUT & JUMP-CUT ZOOM */}
        {!hasSelection && activeTab === 'autocut' && (
          <>
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[#F1F5F9]">Auto-Cut Hening (Lokal)</h3>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Analisis RMS suara per 20ms langsung di browser via Web Audio API lalu buang jeda diam otomatis.
              </p>

              <SilenceLevelGraph />

              <div className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#CBD5E1]">Threshold hening</span>
                    <span className="font-mono tabular-nums text-[#F59E0B]">
                      {project.silenceConfig.thresholdDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-60}
                    max={-10}
                    step={1}
                    value={project.silenceConfig.thresholdDb}
                    onChange={(e) =>
                      setSilenceConfig({ thresholdDb: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#CBD5E1]">Min. durasi hening</span>
                    <span className="font-mono tabular-nums text-[#E2E8F0]">
                      {project.silenceConfig.minSilenceSec.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={2.0}
                    step={0.05}
                    value={project.silenceConfig.minSilenceSec}
                    onChange={(e) =>
                      setSilenceConfig({ minSilenceSec: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#CBD5E1]">Padding kata</span>
                    <span className="font-mono tabular-nums text-[#E2E8F0]">
                      {project.silenceConfig.paddingSec.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.3}
                    step={0.02}
                    value={project.silenceConfig.paddingSec}
                    onChange={(e) =>
                      setSilenceConfig({ paddingSec: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void runAutoCutSilence()}
                  disabled={project.mainTrack.length === 0 || isAnalyzingSilence}
                  className="flex-1 h-9 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {isAnalyzingSilence ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Scissors className="w-3.5 h-3.5" />
                  )}
                  Potong Hening
                </button>

                {canResetCuts && (
                  <button
                    type="button"
                    onClick={resetMainTrackCuts}
                    title="Reset potongan ke video utuh"
                    className="h-9 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs text-[#CBD5E1] flex items-center justify-center cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {lastSilenceResult && (
                <div className="pt-2 border-t border-[#1D222C] grid grid-cols-2 gap-y-1.5 text-xs">
                  <span className="text-[#94A3B8]">Durasi awal</span>
                  <span className="text-right font-mono tabular-nums text-[#E2E8F0]">
                    {formatDurationShort(lastSilenceResult.originalDurationSec)}
                  </span>
                  <span className="text-[#94A3B8]">Setelah potong</span>
                  <span className="text-right font-mono tabular-nums text-[#E2E8F0]">
                    {formatDurationShort(lastSilenceResult.keptDurationSec)}
                  </span>
                  <span className="text-[#94A3B8]">Total hemat</span>
                  <span className="text-right font-mono tabular-nums text-[#F59E0B]">
                    {formatDurationShort(lastSilenceResult.savedSec)}
                  </span>
                </div>
              )}
            </div>

            {/* Jump-Cut Zoom Masking */}
            <div className="pt-4 border-t border-[#222732] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#F1F5F9]">Auto Jump-Cut Zoom</h3>
                <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                  1.00x ↔ {zoomPreset.toFixed(2)}x
                </span>
              </div>
              <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                Memberi skala selang-seling pada klip berurutan agar potongan terasa lebih dinamis.
              </p>
              <div className="flex items-center gap-1.5">
                {[1.08, 1.12, 1.2].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setZoomPreset(val)}
                    className={`flex-1 h-6 rounded text-[11px] font-mono tabular-nums border cursor-pointer ${
                      zoomPreset === val
                        ? 'bg-[#222834] border-[#F59E0B] text-white'
                        : 'bg-[#0B0D10] border-[#252B36] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {val.toFixed(2)}x
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => applyJumpCutZoom(!isJumpCutActive, zoomPreset)}
                disabled={project.mainTrack.length === 0}
                className={`w-full h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
                  isJumpCutActive
                    ? 'bg-[#1D232E] border-[#F59E0B] text-[#FDE68A]'
                    : 'bg-[#181C24] hover:bg-[#222834] border-[#2A3140] text-[#E2E8F0]'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                {isJumpCutActive ? 'Matikan Jump-Cut Zoom' : 'Aktifkan Jump-Cut Zoom'}
              </button>
            </div>

            {/* Project info */}
            <div className="pt-4 border-t border-[#222732] space-y-1.5 text-xs">
              <h3 className="font-semibold text-[#F1F5F9] mb-2">Ringkasan Proyek</h3>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Rasio & FPS</span>
                <span className="font-mono tabular-nums text-[#E2E8F0]">
                  {project.aspectRatio} · {project.fps}fps
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Durasi timeline</span>
                <span className="font-mono tabular-nums text-[#E2E8F0]">
                  {formatDurationShort(totalDuration)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Klip / Caption / SFX</span>
                <span className="font-mono tabular-nums text-[#E2E8F0]">
                  {project.mainTrack.length} · {project.captions.segments.length} · {project.sfxTrack.length}
                </span>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: CAPTION EDITOR (5 PRESETS + SRT) */}
        {!hasSelection && activeTab === 'caption' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F1F5F9]">Tampilkan Caption</h3>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.captions.enabled}
                  onChange={(e) => setCaptionConfig({ enabled: e.target.checked })}
                  className="accent-[#F59E0B] w-4 h-4 cursor-pointer"
                />
              </label>
            </div>

            {/* 5 Presets */}
            <div className="space-y-1.5">
              <span className="text-[11px] text-[#94A3B8] block">5 Preset Font & Animasi</span>
              <div className="space-y-1.5">
                {CAPTION_PRESETS.map((p) => {
                  const active = project.captions.preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setCaptionConfig({ preset: p.id, enabled: true })}
                      className={`w-full px-3 py-2 rounded-md border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#1D232E] border-[#F59E0B]'
                          : 'bg-[#0B0D10] border-[#222732] hover:border-[#3A4456]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#F1F5F9]">{p.name}</p>
                        <p className="text-[10px] text-[#94A3B8] truncate">{p.description}</p>
                      </div>
                      <span
                        style={
                          p.id === 'box-highlight'
                            ? { backgroundColor: project.captions.accentColor, color: '#0B0D10' }
                            : p.id === 'neon-glow'
                              ? {
                                  color: '#FFFFFF',
                                  textShadow: `0 0 8px ${project.captions.accentColor}`,
                                }
                              : { color: project.captions.accentColor }
                        }
                        className={`text-[11px] shrink-0 px-1.5 py-0.5 rounded ${
                          p.id === 'viral-pop'
                            ? 'font-extrabold uppercase sc-text-stroke'
                            : p.id === 'magazine-serif'
                              ? 'font-editorial italic font-bold'
                              : 'font-bold'
                        }`}
                      >
                        {p.sample}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Accent Color */}
            <div className="space-y-1.5 pt-2 border-t border-[#222732]">
              <span className="text-[11px] text-[#94A3B8] block">Warna Aksen Kata Aktif</span>
              <div className="flex items-center gap-2">
                {ACCENT_SWATCHES.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setCaptionConfig({ accentColor: color })}
                    style={{ backgroundColor: color }}
                    aria-label={`Warna aksen ${color}`}
                    className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                      project.captions.accentColor.toUpperCase() === color
                        ? 'border-white scale-110'
                        : 'border-transparent opacity-80 hover:opacity-100'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  value={project.captions.accentColor}
                  onChange={(e) => setCaptionConfig({ accentColor: e.target.value })}
                  aria-label="Pilih warna kustom"
                  className="w-7 h-6 bg-transparent border-0 cursor-pointer"
                />
              </div>
            </div>

            {/* Size & Y Position */}
            <div className="space-y-3">
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#CBD5E1]">Ukuran font</span>
                  <span className="font-mono tabular-nums text-[#E2E8F0]">
                    {project.captions.fontSizePx}px
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={72}
                  step={1}
                  value={project.captions.fontSizePx}
                  onChange={(e) => setCaptionConfig({ fontSizePx: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#CBD5E1]">Posisi vertikal (Y)</span>
                  <span className="font-mono tabular-nums text-[#E2E8F0]">
                    {project.captions.yPositionPercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={90}
                  step={1}
                  value={project.captions.yPositionPercent}
                  onChange={(e) =>
                    setCaptionConfig({ yPositionPercent: Number(e.target.value) })
                  }
                  className="studio-slider w-full"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2 pt-2 border-t border-[#222732]">
              <button
                type="button"
                disabled={project.mainTrack.length === 0 || isTranscribing}
                onClick={async () => {
                  setIsTranscribing(true);
                  try {
                    await runAutoTranscribe();
                  } catch (err) {
                    showNotice(
                      'error',
                      err instanceof Error ? err.message : 'Auto-Transcribe gagal.',
                    );
                  } finally {
                    setIsTranscribing(false);
                  }
                }}
                className="w-full h-9 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {isTranscribing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {isTranscribing ? 'Mentranskripsi Audio...' : 'Auto-Transcribe (AI)'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => addCaptionSegment()}
                  className="flex-1 h-8 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Segmen Baru
                </button>
                <button
                  type="button"
                  onClick={() => srtInputRef.current?.click()}
                  className="h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  .SRT
                </button>
              </div>
            </div>

            {/* Segment List */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span>Daftar Segmen</span>
                <span className="font-mono tabular-nums">{project.captions.segments.length}</span>
              </div>
              {project.captions.segments.length === 0 ? (
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  Belum ada caption. Klik Segmen Baru atau impor file .srt yang sudah ada.
                </p>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                  {project.captions.segments.map((seg) => (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => {
                        setCurrentTime(seg.startSec + 0.05);
                        setSelectedItem({ track: 'caption', id: seg.id });
                      }}
                      className="w-full px-2.5 py-2 rounded bg-[#0B0D10] hover:bg-[#181C24] border border-[#222732] text-left cursor-pointer"
                    >
                      <span className="block text-[10px] font-mono tabular-nums text-[#F59E0B]">
                        {seg.startSec.toFixed(1)}s – {seg.endSec.toFixed(1)}s
                      </span>
                      <span className="block text-xs text-[#E2E8F0] truncate mt-0.5">
                        {seg.text}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: MOTION GRAPHICS & AUTO-SFX */}
        {!hasSelection && activeTab === 'motion' && (
          <div className="space-y-5">
            {/* Motion Plugins */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#F1F5F9]">Komponen Motion</h3>
                <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                  {project.motionTrack.length} aktif
                </span>
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                Klik untuk menambahkan ke posisi playhead saat ini.
              </p>
              <div className="space-y-1.5">
                {MOTION_PRESETS.map((preset) => (
                  <button
                    key={preset.type}
                    type="button"
                    onClick={() => addMotionOverlay(preset.type)}
                    className="w-full px-3 py-2 rounded-md bg-[#0B0D10] hover:bg-[#181C24] border border-[#222732] hover:border-[#3A4456] text-left flex items-center gap-2.5 cursor-pointer transition-colors"
                  >
                    <div className="w-7 h-7 rounded bg-[#141820] border border-[#252B36] flex items-center justify-center shrink-0">
                      {getMotionIcon(preset.type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#F1F5F9] truncate">
                        {preset.label}
                      </p>
                      <p className="text-[10px] text-[#94A3B8] truncate">{preset.description}</p>
                    </div>
                    <Plus className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                  </button>
                ))}
              </div>
            </div>

            {/* Auto-SFX Engine */}
            <div className="pt-4 border-t border-[#222732] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#F1F5F9]">Auto-SFX Synthesizer</h3>
                <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                  {project.sfxTrack.length} event
                </span>
              </div>
              <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                Otomatis menaruh whoosh sebelum B-Roll/transisi dan pop saat motion overlay muncul.
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={runAutoSfx}
                  className="flex-1 h-9 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Auto-SFX & Transisi
                </button>
                {project.sfxTrack.length > 0 && (
                  <button
                    type="button"
                    onClick={clearSfxTrack}
                    title="Bersihkan semua SFX"
                    className="h-9 px-3 rounded-md bg-[#181C24] hover:bg-[#2B2023] border border-[#2A3140] text-xs text-[#FCA5A5] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="space-y-1.5 pt-1">
                <span className="text-[11px] text-[#94A3B8] block">SFX Bawaan (Web Audio)</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {BUILTIN_SFX_OPTIONS.map((opt) => (
                    <div
                      key={opt.kind}
                      className="flex items-center rounded bg-[#0B0D10] border border-[#222732] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => playSynthSfx(opt.kind, -10)}
                        title={`Dengar ${opt.label}`}
                        className="h-7 px-2 hover:bg-[#1A202B] text-[#FBBF24] cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => addSfxEvent(opt.kind, opt.label)}
                        className="flex-1 h-7 pr-2 text-left text-[11px] font-medium text-[#E2E8F0] hover:bg-[#1A202B] flex items-center justify-between cursor-pointer"
                      >
                        <span>{opt.label}</span>
                        <Plus className="w-3 h-3 text-[#64748B]" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => sfxInputRef.current?.click()}
                className="w-full h-8 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#94A3B8]" />
                Unggah SFX Sendiri (.wav/.mp3)
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
