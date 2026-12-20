import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Film,
  Loader2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { generateAfterEffectsJsx } from '../exporters/afterEffectsJsx';
import { generateCapCutDraftJson } from '../exporters/capcutDraft';
import { downloadBlob, downloadTextFile, sanitizeFilename } from '../exporters/download';
import { generatePremiereXml } from '../exporters/premiereXml';
import { generateSrtContent, parseProjectJson, serializeProjectJson } from '../exporters/srtExporter';
import { renderQuickWebm } from '../exporters/webmRecorder';
import { getProjectDuration, useEditorStore } from '../store/useEditorStore';
import { formatDurationShort } from '../utils/time';

const CAPCUT_WINDOWS_PATH = '%LOCALAPPDATA%\\CapCut\\User Data\\Projects\\com.lveditor.draft\\';

export function ExportModal({ onClose }: { onClose: () => void }) {
  const projectImportRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [copiedPath, setCopiedPath] = useState(false);

  const project = useEditorStore((s) => s.project);
  const showNotice = useEditorStore((s) => s.showNotice);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const baseName = sanitizeFilename(project.name);
  const totalDuration = getProjectDuration(project);

  const handleExportXml = () => {
    const xml = generatePremiereXml(project);
    downloadTextFile(xml, `${baseName}.xml`, 'application/xml;charset=utf-8');
    showNotice('success', `Berhasil mengunduh ${baseName}.xml untuk Premiere Pro / DaVinci Resolve.`);
  };

  const handleExportJsx = () => {
    const jsx = generateAfterEffectsJsx(project);
    downloadTextFile(jsx, `${baseName}.jsx`, 'application/javascript;charset=utf-8');
    showNotice('success', `Berhasil mengunduh ${baseName}.jsx untuk After Effects.`);
  };

  const handleExportCapCut = () => {
    const json = generateCapCutDraftJson(project);
    downloadTextFile(json, 'draft_content.json', 'application/json;charset=utf-8');
    showNotice('success', 'Berhasil mengunduh draft_content.json untuk CapCut Desktop.');
  };

  const handleExportSrt = () => {
    if (project.captions.segments.length === 0) {
      showNotice('error', 'Belum ada segmen caption untuk diekspor ke .srt.');
      return;
    }
    const srt = generateSrtContent(project);
    downloadTextFile(srt, `${baseName}.srt`, 'text/plain;charset=utf-8');
    showNotice('success', `Berhasil mengunduh ${baseName}.srt.`);
  };

  const handleExportProjectJson = () => {
    const json = serializeProjectJson(project);
    downloadTextFile(json, `${baseName}.project.json`, 'application/json;charset=utf-8');
    showNotice('success', `Backup proyek disimpan ke ${baseName}.project.json.`);
  };

  const handleImportProjectJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = parseProjectJson(text);
      pushHistory();
      useEditorStore.setState({
        project: loaded,
        currentTimeSec: 0,
        selectedItem: null,
        notice: {
          type: 'info',
          message: `Proyek "${loaded.name}" dibuka. Unggah ulang file video sumber jika preview perlu terhubung kembali.`,
        },
      });
      onClose();
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'File project.json gagal dibaca.',
      );
    }
  };

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(CAPCUT_WINDOWS_PATH);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRenderWebm = async () => {
    if (project.mainTrack.length === 0) {
      showNotice('error', 'Unggah video utama terlebih dahulu sebelum render .webm.');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setIsRendering(true);
    setRenderProgress(0);

    try {
      const blob = await renderQuickWebm(project, setRenderProgress, controller.signal);
      downloadBlob(blob, `${baseName}.webm`);
      showNotice('success', `Render cepat selesai: ${baseName}.webm berhasil diunduh.`);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Render WebM gagal.',
      );
    } finally {
      setIsRendering(false);
      abortRef.current = null;
    }
  };

  const handleClose = () => {
    if (isRendering) {
      abortRef.current?.abort();
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <input
        ref={projectImportRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleImportProjectJson(e)}
      />

      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#101318] border border-[#262D3B] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#222732] flex items-center justify-between gap-4">
          <div>
            <h2 id="export-modal-title" className="text-sm font-bold text-[#F8FAFC]">
              Multi-NLE Export
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
              {project.name} · {project.aspectRatio} · {project.fps}fps · {formatDurationShort(totalDuration)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup modal export"
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E232D] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Premiere Pro / DaVinci Resolve */}
            <div className="p-4 rounded-md bg-[#0B0D10] border border-[#222732] flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9]">
                  <Film className="w-4 h-4 text-[#60A5FA]" />
                  Premiere Pro / DaVinci
                </div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  File FCP7 XML (`.xml`) dengan Video Track 1, B-Roll Track 2, dan SFX Audio Track sesuai frame count.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportXml}
                className="h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh .XML
              </button>
            </div>

            {/* After Effects */}
            <div className="p-4 rounded-md bg-[#0B0D10] border border-[#222732] flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9]">
                  <FileCode2 className="w-4 h-4 text-[#A78BFA]" />
                  After Effects (.jsx)
                </div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  Jalankan lewat File → Scripts → Run Script File untuk membuat comp, keyframe jump-cut zoom, dan TextLayer.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportJsx}
                className="h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh .JSX
              </button>
            </div>

            {/* CapCut Desktop */}
            <div className="p-4 rounded-md bg-[#0B0D10] border border-[#222732] flex flex-col justify-between gap-3 sm:col-span-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9]">
                    <FileJson className="w-4 h-4 text-[#2DD4BF]" />
                    CapCut Desktop (`draft_content.json`)
                  </div>
                  <button
                    type="button"
                    onClick={handleExportCapCut}
                    className="h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh draft_content.json
                  </button>
                </div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  Waktu otomatis dikonversi ke mikrodetik (`detik × 1.000.000`). Salin ke dalam folder proyek CapCut Drafts Anda di Windows:
                </p>
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded bg-[#141820] border border-[#222732]">
                  <code className="text-[10px] font-mono text-[#CBD5E1] truncate flex-1">
                    {CAPCUT_WINDOWS_PATH}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyPath()}
                    className="text-[10px] text-[#94A3B8] hover:text-white flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedPath ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
                    {copiedPath ? 'Disalin' : 'Salin'}
                  </button>
                </div>
              </div>
            </div>

            {/* Subtitle SRT */}
            <div className="p-4 rounded-md bg-[#0B0D10] border border-[#222732] flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9]">
                  <FileText className="w-4 h-4 text-[#FBBF24]" />
                  Subtitle Universal (.srt)
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  {project.captions.segments.length} segmen caption siap dipakai di editor apa pun atau YouTube.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportSrt}
                disabled={project.captions.segments.length === 0}
                className="h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh .SRT
              </button>
            </div>

            {/* Project JSON Backup / Restore */}
            <div className="p-4 rounded-md bg-[#0B0D10] border border-[#222732] flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9]">
                  <FileJson className="w-4 h-4 text-[#94A3B8]" />
                  Backup Proyek (`.json`)
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  Simpan atau muat ulang seluruh struktur timeline SpeedCut AI kapan saja.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportProjectJson}
                  className="flex-1 h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Simpan
                </button>
                <button
                  type="button"
                  onClick={() => projectImportRef.current?.click()}
                  className="flex-1 h-8 px-3 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#2A3140] text-xs font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Buka
                </button>
              </div>
            </div>
          </div>

          {/* Quick Browser WebM Render */}
          <div className="p-4 rounded-md bg-[#141820] border border-[#2B3342] space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                  <Video className="w-4 h-4 text-[#F59E0B]" />
                  Quick Preview Render (`.webm`)
                </div>
                <p className="text-[11px] text-[#94A3B8] mt-0.5">
                  Render cepat langsung di browser (disarankan &lt; 60 detik) beserta zoom, B-Roll, motion, dan caption.
                </p>
              </div>

              {isRendering ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="h-9 px-3.5 rounded-md bg-[#2B2023] border border-[#7F1D1D] text-xs font-medium text-[#FCA5A5] cursor-pointer shrink-0"
                >
                  Batal
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRenderWebm()}
                  disabled={project.mainTrack.length === 0}
                  className="h-9 px-4 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Render .WebM
                </button>
              )}
            </div>

            {isRendering && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#CBD5E1]">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F59E0B]" />
                    Merender frame secara real-time...
                  </span>
                  <span className="font-mono tabular-nums text-[#F59E0B]">{renderProgress}%</span>
                </div>
                <div className="h-1.5 w-full bg-[#0B0D10] rounded-full overflow-hidden">
                  <div
                    style={{ width: `${renderProgress}%` }}
                    className="h-full bg-[#F59E0B] transition-all duration-150"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
