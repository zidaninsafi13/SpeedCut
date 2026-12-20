import { useRef } from 'react';
import {
  Bot,
  Download,
  Film,
  Loader2,
  Maximize2,
  Redo2,
  Scissors,
  Undo2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { AspectRatio } from '../types/project';

const ASPECT_OPTIONS: AspectRatio[] = ['9:16', '16:9', '1:1', '4:5'];

export function TopBar({
  isChatOpen,
  onToggleChat,
  onOpenExport,
}: {
  isChatOpen: boolean;
  onToggleChat: () => void;
  onOpenExport: () => void;
}) {
  const mainInputRef = useRef<HTMLInputElement>(null);
  const brollInputRef = useRef<HTMLInputElement>(null);

  const projectName = useEditorStore((s) => s.project.name);
  const aspectRatio = useEditorStore((s) => s.project.aspectRatio);
  const mainTrack = useEditorStore((s) => s.project.mainTrack);
  const hasMainVideo = mainTrack.length > 0;
  const isJumpCutActive = mainTrack.some((c, i) => i % 2 === 1 && c.scale > 1.01);
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const isImporting = useEditorStore((s) => s.isImporting);
  const isAnalyzingSilence = useEditorStore((s) => s.isAnalyzingSilence);

  const setProjectName = useEditorStore((s) => s.setProjectName);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const importMainVideo = useEditorStore((s) => s.importMainVideo);
  const importBroll = useEditorStore((s) => s.importBroll);
  const runAutoCutSilence = useEditorStore((s) => s.runAutoCutSilence);
  const applyJumpCutZoom = useEditorStore((s) => s.applyJumpCutZoom);
  const runAutoSfx = useEditorStore((s) => s.runAutoSfx);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);

  const handleMainChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void importMainVideo(file);
    }
    e.target.value = '';
  };

  const handleBrollChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void importBroll(file);
    }
    e.target.value = '';
  };

  return (
    <header className="h-14 shrink-0 bg-[#101318] border-b border-[#222732] px-4 flex items-center justify-between gap-4 overflow-x-auto">
      {/* Hidden local file inputs */}
      <input
        ref={mainInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={handleMainChange}
      />
      <input
        ref={brollInputRef}
        type="file"
        accept="video/*,image/*"
        className="hidden"
        onChange={handleBrollChange}
      />

      {/* Zone 1: Brand wordmark + editable project title */}
      <div className="flex items-center gap-3 shrink-0 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-md bg-[#F59E0B] flex items-center justify-center text-[#0B0D10]">
            <Scissors className="w-4 h-4 stroke-[2.5]" />
          </div>
          <span className="text-sm font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
            SpeedCut AI
          </span>
        </div>

        <span className="text-[#333A48] select-none" aria-hidden="true">
          /
        </span>

        <input
          type="text"
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          aria-label="Nama Proyek"
          className="bg-transparent text-sm text-[#CBD5E1] hover:text-white focus:text-white focus:bg-[#181C24] px-2 py-1 rounded border border-transparent focus:border-[#333A48] outline-none w-36 lg:w-44 truncate transition-colors"
        />
      </div>

      {/* Zone 2: Upload & Aspect Ratio controls */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => mainInputRef.current?.click()}
          disabled={isImporting}
          className="h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
        >
          {isImporting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F59E0B]" />
          ) : (
            <Upload className="w-3.5 h-3.5 text-[#94A3B8]" />
          )}
          Video Utama
        </button>

        <button
          type="button"
          onClick={() => brollInputRef.current?.click()}
          disabled={isImporting}
          className="h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#CBD5E1] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Film className="w-3.5 h-3.5 text-[#2DD4BF]" />
          B-Roll
        </button>

        <div className="h-5 w-px bg-[#222732] mx-1" aria-hidden="true" />

        <div
          className="flex items-center bg-[#0B0D10] border border-[#222732] rounded-md p-0.5 shrink-0"
          role="group"
          aria-label="Rasio aspek"
        >
          {ASPECT_OPTIONS.map((ratio) => {
            const active = aspectRatio === ratio;
            return (
              <button
                key={ratio}
                type="button"
                onClick={() => setAspectRatio(ratio)}
                className={`h-7 px-2 text-[11px] font-mono tabular-nums rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#222834] text-[#F8FAFC] font-semibold'
                    : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {ratio}
              </button>
            );
          })}
        </div>
      </div>

      {/* Zone 3: 1-Click Speed-Edit + Undo/Redo */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => applyJumpCutZoom(!isJumpCutActive, 1.12)}
          disabled={!hasMainVideo}
          title="Auto Jump-Cut Zoom selang-seling 1.00x / 1.12x"
          className={`h-8 px-2.5 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors ${
            isJumpCutActive
              ? 'bg-[#1D232E] border-[#F59E0B] text-[#FDE68A]'
              : 'bg-[#181C24] hover:bg-[#222834] border-[#2A3140] text-[#CBD5E1]'
          }`}
        >
          <Maximize2 className="w-3.5 h-3.5" />
          Jump-Cut
        </button>

        <button
          type="button"
          onClick={runAutoSfx}
          title="Otomatis pasang SFX whoosh & pop"
          className="h-8 px-2.5 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#CBD5E1] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Volume2 className="w-3.5 h-3.5 text-[#FBBF24]" />
          Auto-SFX
        </button>

        <button
          type="button"
          onClick={() => void runAutoCutSilence()}
          disabled={!hasMainVideo || isAnalyzingSilence}
          className="h-8 px-3.5 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isAnalyzingSilence ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Scissors className="w-3.5 h-3.5 stroke-[2.25]" />
          )}
          {isAnalyzingSilence ? 'Menganalisis...' : 'Auto-Cut Hening'}
        </button>

        <button
          type="button"
          onClick={onToggleChat}
          title="Buka / Tutup Chat AI Editor"
          className={`h-8 px-2.5 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            isChatOpen
              ? 'bg-[#1D232E] border-[#F59E0B] text-[#FDE68A]'
              : 'bg-[#181C24] hover:bg-[#222834] border-[#2A3140] text-[#E2E8F0]'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          Chat AI
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          title="Export Multi-NLE (.xml, .jsx, CapCut, .srt, .webm)"
          className="h-8 px-2.5 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Download className="w-3.5 h-3.5 text-[#F59E0B]" />
          Export
        </button>

        <div className="h-5 w-px bg-[#222732] mx-0.5" aria-hidden="true" />

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#CBD5E1] hover:bg-[#1E232D] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#CBD5E1] hover:bg-[#1E232D] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
