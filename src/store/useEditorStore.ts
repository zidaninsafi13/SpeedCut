import { create } from 'zustand';
import type {
  AspectRatio,
  BrollClip,
  CaptionPresetId,
  CaptionSegment,
  EditorProject,
  MediaAsset,
  MotionComponentType,
  MotionOverlay,
  SelectedItem,
  SfxEvent,
  SfxKind,
  SilenceConfig,
  TimelineClip,
  TrackKey,
  TransitionType,
} from '../types/project';
import {
  analyzeMediaAudio,
  detectActiveSegments,
  type DecodedAudioAnalysis,
  type SilenceDetectionResult,
} from '../engine/silenceDetector';
import { buildJumpCutZoomTrack, generateAutoSfxEvents } from '../engine/autoRules';
import { buildWordsForSegment, parseSrtToSegments } from '../presets/captions';
import { MOTION_PRESETS } from '../plugins/MotionOverlays';
import { loadMediaFile } from '../utils/mediaLoader';
import { clamp, createId, roundTime } from '../utils/time';

const MAX_HISTORY = 50;
const MIN_ITEM_DURATION = 0.12;

function createInitialProject(): EditorProject {
  return {
    id: createId('proj'),
    name: 'Proyek SpeedCut Baru',
    fps: 30,
    aspectRatio: '9:16',
    assets: [],
    mainTrack: [],
    brollTrack: [],
    captions: {
      enabled: true,
      preset: 'viral-pop',
      accentColor: '#F59E0B',
      fontSizePx: 42,
      yPositionPercent: 78,
      segments: [],
    },
    motionTrack: [],
    sfxTrack: [],
    silenceConfig: {
      thresholdDb: -35,
      minSilenceSec: 0.45,
      paddingSec: 0.08,
    },
  };
}

function cloneProject(project: EditorProject): EditorProject {
  return {
    ...project,
    assets: [...project.assets],
    mainTrack: project.mainTrack.map((c) => ({ ...c })),
    brollTrack: project.brollTrack.map((c) => ({ ...c })),
    captions: {
      ...project.captions,
      segments: project.captions.segments.map((s) => ({
        ...s,
        words: s.words.map((w) => ({ ...w })),
      })),
    },
    motionTrack: project.motionTrack.map((m) => ({ ...m, props: { ...m.props } })),
    sfxTrack: project.sfxTrack.map((s) => ({ ...s })),
    silenceConfig: { ...project.silenceConfig },
  };
}

function packMainTrack(clips: TimelineClip[]): TimelineClip[] {
  const sorted = [...clips].sort((a, b) => a.timelineStartSec - b.timelineStartSec);
  let cursor = 0;
  return sorted.map((clip) => {
    const dur = Math.max(MIN_ITEM_DURATION, clip.sourceEndSec - clip.sourceStartSec);
    const start = roundTime(cursor);
    const end = roundTime(cursor + dur);
    cursor = end;
    return {
      ...clip,
      timelineStartSec: start,
      timelineEndSec: end,
    };
  });
}

export function getProjectDuration(project: EditorProject): number {
  let maxEnd = 0;
  for (const c of project.mainTrack) maxEnd = Math.max(maxEnd, c.timelineEndSec);
  for (const b of project.brollTrack) maxEnd = Math.max(maxEnd, b.timelineEndSec);
  for (const m of project.motionTrack) maxEnd = Math.max(maxEnd, m.timelineEndSec);
  for (const s of project.captions.segments) maxEnd = Math.max(maxEnd, s.endSec);
  for (const fx of project.sfxTrack) maxEnd = Math.max(maxEnd, fx.timelineStartSec + fx.durationSec);
  return maxEnd;
}

interface EditorNotice {
  type: 'info' | 'success' | 'error';
  message: string;
}

interface EditorStoreState {
  project: EditorProject;
  past: EditorProject[];
  future: EditorProject[];

  currentTimeSec: number;
  isPlaying: boolean;
  zoomPxPerSec: number;
  volume: number;
  isMuted: boolean;
  selectedItem: SelectedItem | null;

  isImporting: boolean;
  isAnalyzingSilence: boolean;
  audioAnalysis: DecodedAudioAnalysis | null;
  lastSilenceResult: SilenceDetectionResult | null;
  notice: EditorNotice | null;

  // Navigation / playback / UI state
  setCurrentTime: (timeSec: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setZoomPxPerSec: (px: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setSelectedItem: (item: SelectedItem | null) => void;
  clearNotice: () => void;
  showNotice: (type: EditorNotice['type'], message: string) => void;

  // History
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;

  // Project config
  setProjectName: (name: string) => void;
  setAspectRatio: (ratio: AspectRatio) => void;
  setSilenceConfig: (patch: Partial<SilenceConfig>) => void;

  // Media import & real silence auto-cut
  importMainVideo: (file: File) => Promise<void>;
  importBroll: (file: File) => Promise<void>;
  addBrollPlaceholder: (keyword?: string) => void;
  runAutoCutSilence: () => Promise<void>;
  resetMainTrackCuts: () => void;

  // Timeline editing actions
  splitAtPlayhead: () => void;
  deleteSelectedItem: (ripple?: boolean) => void;
  ripplePackMain: () => void;
  moveItem: (track: TrackKey, id: string, newStartSec: number) => void;
  trimItem: (track: TrackKey, id: string, edge: 'left' | 'right', targetTimeSec: number) => void;

  // Fase 2 Speed-Edit actions
  applyJumpCutZoom: (enabled: boolean, zoomScale?: number) => void;
  setCaptionConfig: (
    patch: Partial<{
      enabled: boolean;
      preset: CaptionPresetId;
      accentColor: string;
      fontSizePx: number;
      yPositionPercent: number;
    }>,
  ) => void;
  addCaptionSegment: (text?: string, startSec?: number, endSec?: number) => void;
  importSrtFile: (file: File) => Promise<void>;
  addMotionOverlay: (type: MotionComponentType, startSec?: number, endSec?: number) => void;
  addSfxEvent: (kind: SfxKind, label?: string, startSec?: number, customAssetId?: string) => void;
  importCustomSfx: (file: File) => Promise<void>;
  runAutoSfx: () => void;
  clearSfxTrack: () => void;

  // Inspector patchers
  updateMainClip: (
    id: string,
    patch: Partial<Pick<TimelineClip, 'scale' | 'transitionIn' | 'muted' | 'sourceStartSec' | 'sourceEndSec' | 'timelineStartSec' | 'timelineEndSec'>>,
  ) => void;
  updateBrollClip: (
    id: string,
    patch: Partial<Pick<BrollClip, 'keyword' | 'opacity' | 'transitionIn' | 'timelineStartSec' | 'timelineEndSec'>>,
  ) => void;
  updateMotionOverlay: (
    id: string,
    patch: Partial<Pick<MotionOverlay, 'timelineStartSec' | 'timelineEndSec'>> & { props?: Partial<MotionOverlay['props']> },
  ) => void;
  updateCaptionSegment: (
    id: string,
    patch: Partial<Pick<CaptionSegment, 'text' | 'startSec' | 'endSec'>>,
  ) => void;
  updateSfxEvent: (
    id: string,
    patch: Partial<Pick<SfxEvent, 'label' | 'timelineStartSec' | 'durationSec' | 'volumeDb'>>,
  ) => void;
}

export const useEditorStore = create<EditorStoreState>((set, get) => ({
  project: createInitialProject(),
  past: [],
  future: [],

  currentTimeSec: 0,
  isPlaying: false,
  zoomPxPerSec: 60,
  volume: 1,
  isMuted: false,
  selectedItem: null,

  isImporting: false,
  isAnalyzingSilence: false,
  audioAnalysis: null,
  lastSilenceResult: null,
  notice: null,

  setCurrentTime: (timeSec) => {
    const duration = getProjectDuration(get().project);
    const clamped = clamp(roundTime(timeSec), 0, Math.max(duration, 0));
    set({ currentTimeSec: clamped });
  },

  setIsPlaying: (playing) => set({ isPlaying: playing }),

  togglePlay: () => {
    const { isPlaying, project, currentTimeSec } = get();
    const total = getProjectDuration(project);
    if (total <= 0) return;
    if (!isPlaying && currentTimeSec >= total - 0.05) {
      set({ currentTimeSec: 0, isPlaying: true });
    } else {
      set({ isPlaying: !isPlaying });
    }
  },

  setZoomPxPerSec: (px) => set({ zoomPxPerSec: clamp(Math.round(px), 15, 220) }),

  setVolume: (vol) => set({ volume: clamp(vol, 0, 1), isMuted: vol === 0 }),

  toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),

  setSelectedItem: (item) => set({ selectedItem: item }),

  clearNotice: () => set({ notice: null }),

  showNotice: (type, message) => set({ notice: { type, message } }),

  pushHistory: () => {
    const { project, past } = get();
    const nextPast = [...past, cloneProject(project)];
    if (nextPast.length > MAX_HISTORY) {
      nextPast.shift();
    }
    set({ past: nextPast, future: [] });
  },

  undo: () => {
    const { past, future, project } = get();
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const nextPast = past.slice(0, -1);
    const nextFuture = [cloneProject(project), ...future].slice(0, MAX_HISTORY);
    const total = getProjectDuration(previous);
    set((s) => ({
      project: previous,
      past: nextPast,
      future: nextFuture,
      currentTimeSec: clamp(s.currentTimeSec, 0, Math.max(total, 0)),
      selectedItem: null,
      notice: { type: 'info', message: 'Perubahan dibatalkan (Undo).' },
    }));
  },

  redo: () => {
    const { past, future, project } = get();
    if (future.length === 0) return;
    const next = future[0];
    const nextFuture = future.slice(1);
    const nextPast = [...past, cloneProject(project)].slice(-MAX_HISTORY);
    const total = getProjectDuration(next);
    set((s) => ({
      project: next,
      past: nextPast,
      future: nextFuture,
      currentTimeSec: clamp(s.currentTimeSec, 0, Math.max(total, 0)),
      selectedItem: null,
      notice: { type: 'info', message: 'Perubahan dikembalikan (Redo).' },
    }));
  },

  setProjectName: (name) =>
    set((s) => ({
      project: { ...s.project, name },
    })),

  setAspectRatio: (aspectRatio) => {
    get().pushHistory();
    set((s) => ({
      project: { ...s.project, aspectRatio },
    }));
  },

  setSilenceConfig: (patch) =>
    set((s) => ({
      project: {
        ...s.project,
        silenceConfig: {
          ...s.project.silenceConfig,
          ...patch,
        },
      },
    })),

  importMainVideo: async (file) => {
    set({ isImporting: true, isPlaying: false, notice: null });
    try {
      const asset = await loadMediaFile(file);
      if (asset.type !== 'video') {
        throw new Error('Pilih file video (MP4, WebM, atau MOV) untuk track utama.');
      }

      const clip: TimelineClip = {
        id: createId('clip'),
        assetId: asset.id,
        sourceStartSec: 0,
        sourceEndSec: roundTime(asset.durationSec),
        timelineStartSec: 0,
        timelineEndSec: roundTime(asset.durationSec),
        scale: 1,
        transitionIn: 'none',
        muted: false,
      };

      // Smart default aspect ratio based on uploaded video orientation
      let suggestedRatio: AspectRatio = get().project.aspectRatio;
      if (asset.width && asset.height) {
        const ratio = asset.width / asset.height;
        if (ratio > 1.25) suggestedRatio = '16:9';
        else if (ratio < 0.8) suggestedRatio = '9:16';
        else if (ratio < 1.15) suggestedRatio = '1:1';
      }

      // Compute comfortable initial zoom so video fits cleanly inside timeline
      const autoZoom = clamp(Math.round(920 / Math.max(8, asset.durationSec)), 20, 120);

      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          aspectRatio: suggestedRatio,
          name:
            s.project.name === 'Proyek SpeedCut Baru'
              ? file.name.replace(/\.[^.]+$/, '')
              : s.project.name,
          assets: [...s.project.assets, asset],
          mainTrack: [clip],
        },
        currentTimeSec: 0,
        zoomPxPerSec: autoZoom,
        selectedItem: { track: 'main', id: clip.id },
        audioAnalysis: null,
        lastSilenceResult: null,
        isImporting: false,
        notice: {
          type: 'success',
          message: `Video "${asset.name}" dimuat (${asset.durationSec.toFixed(1)}s). Siap dianalisis.`,
        },
      }));

      // Silently pre-analyze audio waveform in the background so graph is immediately visible
      analyzeMediaAudio(asset.url, asset.id)
        .then((analysis) => {
          const currentMainAsset = get().project.mainTrack[0]?.assetId;
          if (currentMainAsset === asset.id) {
            set({ audioAnalysis: analysis });
          }
        })
        .catch(() => {
          // Video may have no audio track; user will get explicit message if they run Auto-Cut
        });
    } catch (err) {
      set({
        isImporting: false,
        notice: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Gagal memuat video.',
        },
      });
    }
  },

  importBroll: async (file) => {
    set({ isImporting: true, notice: null });
    try {
      const asset = await loadMediaFile(file);
      if (asset.type !== 'video' && asset.type !== 'image') {
        throw new Error('Pilih file video atau gambar untuk B-Roll.');
      }

      const { currentTimeSec, project } = get();
      const total = getProjectDuration(project);
      const startSec = roundTime(currentTimeSec);
      const defaultDur = asset.type === 'image' ? 3 : Math.min(4, Math.max(1, asset.durationSec));
      const endSec = roundTime(total > 0 ? Math.min(total, startSec + defaultDur) : startSec + defaultDur);
      const safeEnd = endSec - startSec >= MIN_ITEM_DURATION ? endSec : roundTime(startSec + defaultDur);

      const broll: BrollClip = {
        id: createId('broll'),
        assetId: asset.id,
        keyword: file.name.replace(/\.[^.]+$/, ''),
        timelineStartSec: startSec,
        timelineEndSec: safeEnd,
        opacity: 1,
        transitionIn: 'fade',
      };

      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          assets: [...s.project.assets, asset],
          brollTrack: [...s.project.brollTrack, broll],
        },
        selectedItem: { track: 'broll', id: broll.id },
        isImporting: false,
        notice: {
          type: 'success',
          message: `B-Roll "${asset.name}" ditambahkan di ${startSec.toFixed(1)}s.`,
        },
      }));
    } catch (err) {
      set({
        isImporting: false,
        notice: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Gagal memuat B-Roll.',
        },
      });
    }
  },

  addBrollPlaceholder: (keyword = 'B-Roll Baru') => {
    const { currentTimeSec, project } = get();
    const startSec = roundTime(currentTimeSec);
    const total = getProjectDuration(project);
    const endSec = roundTime(total > startSec + 0.5 ? Math.min(total, startSec + 2.5) : startSec + 2.5);

    const broll: BrollClip = {
      id: createId('broll'),
      keyword,
      timelineStartSec: startSec,
      timelineEndSec: endSec,
      opacity: 0.9,
      transitionIn: 'fade',
    };

    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        brollTrack: [...s.project.brollTrack, broll],
      },
      selectedItem: { track: 'broll', id: broll.id },
      notice: {
        type: 'info',
        message: `Slot B-Roll "${keyword}" dibuat di ${startSec.toFixed(1)}s.`,
      },
    }));
  },

  runAutoCutSilence: async () => {
    const { project, audioAnalysis } = get();
    const primaryClip = project.mainTrack[0];
    if (!primaryClip) {
      set({
        notice: {
          type: 'error',
          message: 'Unggah video utama terlebih dahulu sebelum menjalankan Auto-Cut Hening.',
        },
      });
      return;
    }

    const asset = project.assets.find((a) => a.id === primaryClip.assetId);
    if (!asset) {
      set({
        notice: {
          type: 'error',
          message: 'Aset video utama tidak ditemukan.',
        },
      });
      return;
    }

    set({ isAnalyzingSilence: true, isPlaying: false, notice: null });
    try {
      const analysis =
        audioAnalysis && audioAnalysis.assetId === asset.id
          ? audioAnalysis
          : await analyzeMediaAudio(asset.url, asset.id);

      const result = detectActiveSegments(analysis, project.silenceConfig);
      if (result.keepSegments.length === 0) {
        set({
          audioAnalysis: analysis,
          lastSilenceResult: result,
          isAnalyzingSilence: false,
          notice: {
            type: 'error',
            message: `Semua bagian berada di bawah ${project.silenceConfig.thresholdDb} dB. Turunkan threshold (mis. -45 dB).`,
          },
        });
        return;
      }

      let cursor = 0;
      const newClips: TimelineClip[] = result.keepSegments.map((seg) => {
        const dur = roundTime(seg.endSec - seg.startSec);
        const start = roundTime(cursor);
        const end = roundTime(cursor + dur);
        cursor = end;
        return {
          id: createId('clip'),
          assetId: asset.id,
          sourceStartSec: seg.startSec,
          sourceEndSec: seg.endSec,
          timelineStartSec: start,
          timelineEndSec: end,
          scale: 1,
          transitionIn: 'cut',
          muted: false,
        };
      });

      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          mainTrack: newClips,
        },
        audioAnalysis: analysis,
        lastSilenceResult: result,
        currentTimeSec: 0,
        selectedItem: newClips[0] ? { track: 'main', id: newClips[0].id } : null,
        isAnalyzingSilence: false,
        notice: {
          type: 'success',
          message: `Auto-Cut selesai: ${newClips.length} klip aktif dipertahankan, hemat ${result.savedSec.toFixed(2)}s (${result.removedSilenceCount} jeda dibuang).`,
        },
      }));
    } catch (err) {
      set({
        isAnalyzingSilence: false,
        notice: {
          type: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Analisis audio gagal. Pastikan video memiliki track suara.',
        },
      });
    }
  },

  resetMainTrackCuts: () => {
    const { project } = get();
    const firstClip = project.mainTrack[0];
    if (!firstClip) return;
    const asset = project.assets.find((a) => a.id === firstClip.assetId);
    if (!asset) return;

    const fullClip: TimelineClip = {
      id: createId('clip'),
      assetId: asset.id,
      sourceStartSec: 0,
      sourceEndSec: roundTime(asset.durationSec),
      timelineStartSec: 0,
      timelineEndSec: roundTime(asset.durationSec),
      scale: 1,
      transitionIn: 'none',
      muted: false,
    };

    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        mainTrack: [fullClip],
      },
      currentTimeSec: 0,
      selectedItem: { track: 'main', id: fullClip.id },
      lastSilenceResult: null,
      notice: {
        type: 'info',
        message: 'Potongan direset ke video utuh.',
      },
    }));
  },

  splitAtPlayhead: () => {
    const { project, currentTimeSec, selectedItem } = get();
    const t = roundTime(currentTimeSec);

    const canSplit = (start: number, end: number) =>
      t - start >= MIN_ITEM_DURATION && end - t >= MIN_ITEM_DURATION;

    // Prioritize selected item if playhead is inside it
    const targetTrack: TrackKey | null = (() => {
      if (selectedItem) {
        if (selectedItem.track === 'main') {
          const c = project.mainTrack.find((x) => x.id === selectedItem.id);
          if (c && canSplit(c.timelineStartSec, c.timelineEndSec)) return 'main';
        }
        if (selectedItem.track === 'broll') {
          const b = project.brollTrack.find((x) => x.id === selectedItem.id);
          if (b && canSplit(b.timelineStartSec, b.timelineEndSec)) return 'broll';
        }
        if (selectedItem.track === 'motion') {
          const m = project.motionTrack.find((x) => x.id === selectedItem.id);
          if (m && canSplit(m.timelineStartSec, m.timelineEndSec)) return 'motion';
        }
        if (selectedItem.track === 'caption') {
          const s = project.captions.segments.find((x) => x.id === selectedItem.id);
          if (s && canSplit(s.startSec, s.endSec)) return 'caption';
        }
      }
      // Fallback: split main track clip under playhead
      if (project.mainTrack.some((c) => canSplit(c.timelineStartSec, c.timelineEndSec))) {
        return 'main';
      }
      return null;
    })();

    if (!targetTrack) {
      set({
        notice: {
          type: 'info',
          message: 'Geser playhead ke tengah klip untuk melakukan Split.',
        },
      });
      return;
    }

    if (targetTrack === 'main') {
      const target =
        (selectedItem?.track === 'main' &&
          project.mainTrack.find(
            (c) => c.id === selectedItem.id && canSplit(c.timelineStartSec, c.timelineEndSec),
          )) ||
        project.mainTrack.find((c) => canSplit(c.timelineStartSec, c.timelineEndSec));
      if (!target) return;

      const offset = roundTime(t - target.timelineStartSec);
      const sourceSplit = roundTime(target.sourceStartSec + offset);
      const left: TimelineClip = {
        ...target,
        sourceEndSec: sourceSplit,
        timelineEndSec: t,
      };
      const right: TimelineClip = {
        ...target,
        id: createId('clip'),
        sourceStartSec: sourceSplit,
        timelineStartSec: t,
        transitionIn: 'cut',
      };

      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          mainTrack: s.project.mainTrack
            .flatMap((c) => (c.id === target.id ? [left, right] : [c]))
            .sort((a, b) => a.timelineStartSec - b.timelineStartSec),
        },
        selectedItem: { track: 'main', id: right.id },
        notice: { type: 'info', message: `Klip dipotong di ${t.toFixed(2)}s.` },
      }));
      return;
    }

    if (targetTrack === 'broll' && selectedItem) {
      const target = project.brollTrack.find((b) => b.id === selectedItem.id);
      if (!target) return;
      const right: BrollClip = {
        ...target,
        id: createId('broll'),
        timelineStartSec: t,
      };
      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          brollTrack: s.project.brollTrack.flatMap((b) =>
            b.id === target.id ? [{ ...b, timelineEndSec: t }, right] : [b],
          ),
        },
        selectedItem: { track: 'broll', id: right.id },
      }));
      return;
    }

    if (targetTrack === 'motion' && selectedItem) {
      const target = project.motionTrack.find((m) => m.id === selectedItem.id);
      if (!target) return;
      const right: MotionOverlay = {
        ...target,
        id: createId('motion'),
        timelineStartSec: t,
        props: { ...target.props },
      };
      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          motionTrack: s.project.motionTrack.flatMap((m) =>
            m.id === target.id ? [{ ...m, timelineEndSec: t }, right] : [m],
          ),
        },
        selectedItem: { track: 'motion', id: right.id },
      }));
      return;
    }

    if (targetTrack === 'caption' && selectedItem) {
      const target = project.captions.segments.find((s) => s.id === selectedItem.id);
      if (!target) return;
      const right: CaptionSegment = {
        ...target,
        id: createId('cap'),
        startSec: t,
        words: target.words.filter((w) => w.startSec >= t),
      };
      const left: CaptionSegment = {
        ...target,
        endSec: t,
        words: target.words.filter((w) => w.startSec < t),
      };
      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          captions: {
            ...s.project.captions,
            segments: s.project.captions.segments.flatMap((c) =>
              c.id === target.id ? [left, right] : [c],
            ),
          },
        },
        selectedItem: { track: 'caption', id: right.id },
      }));
    }
  },

  deleteSelectedItem: (ripple = true) => {
    const { selectedItem, project } = get();
    if (!selectedItem) return;

    get().pushHistory();
    if (selectedItem.track === 'main') {
      const remaining = project.mainTrack.filter((c) => c.id !== selectedItem.id);
      const nextMain = ripple ? packMainTrack(remaining) : remaining;
      set((s) => ({
        project: { ...s.project, mainTrack: nextMain },
        selectedItem: null,
        currentTimeSec: clamp(s.currentTimeSec, 0, Math.max(0, getProjectDuration({ ...s.project, mainTrack: nextMain }))),
        notice: { type: 'info', message: ripple ? 'Klip dihapus & dirapatkan (Ripple).' : 'Klip dihapus.' },
      }));
    } else if (selectedItem.track === 'broll') {
      set((s) => ({
        project: {
          ...s.project,
          brollTrack: s.project.brollTrack.filter((b) => b.id !== selectedItem.id),
        },
        selectedItem: null,
      }));
    } else if (selectedItem.track === 'motion') {
      set((s) => ({
        project: {
          ...s.project,
          motionTrack: s.project.motionTrack.filter((m) => m.id !== selectedItem.id),
        },
        selectedItem: null,
      }));
    } else if (selectedItem.track === 'caption') {
      set((s) => ({
        project: {
          ...s.project,
          captions: {
            ...s.project.captions,
            segments: s.project.captions.segments.filter((c) => c.id !== selectedItem.id),
          },
        },
        selectedItem: null,
      }));
    } else if (selectedItem.track === 'sfx') {
      set((s) => ({
        project: {
          ...s.project,
          sfxTrack: s.project.sfxTrack.filter((fx) => fx.id !== selectedItem.id),
        },
        selectedItem: null,
      }));
    }
  },

  ripplePackMain: () => {
    const { project } = get();
    if (project.mainTrack.length === 0) return;
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        mainTrack: packMainTrack(s.project.mainTrack),
      },
      notice: { type: 'info', message: 'Semua celah kosong pada Main Video dirapatkan.' },
    }));
  },

  moveItem: (track, id, newStartSec) => {
    const safeStart = roundTime(Math.max(0, newStartSec));
    set((s) => {
      if (track === 'main') {
        const nextMain = s.project.mainTrack
          .map((c) => {
            if (c.id !== id) return c;
            const dur = c.timelineEndSec - c.timelineStartSec;
            return {
              ...c,
              timelineStartSec: safeStart,
              timelineEndSec: roundTime(safeStart + dur),
            };
          })
          .sort((a, b) => a.timelineStartSec - b.timelineStartSec);
        return { project: { ...s.project, mainTrack: nextMain } };
      }
      if (track === 'broll') {
        return {
          project: {
            ...s.project,
            brollTrack: s.project.brollTrack.map((b) => {
              if (b.id !== id) return b;
              const dur = b.timelineEndSec - b.timelineStartSec;
              return { ...b, timelineStartSec: safeStart, timelineEndSec: roundTime(safeStart + dur) };
            }),
          },
        };
      }
      if (track === 'motion') {
        return {
          project: {
            ...s.project,
            motionTrack: s.project.motionTrack.map((m) => {
              if (m.id !== id) return m;
              const dur = m.timelineEndSec - m.timelineStartSec;
              return { ...m, timelineStartSec: safeStart, timelineEndSec: roundTime(safeStart + dur) };
            }),
          },
        };
      }
      if (track === 'caption') {
        return {
          project: {
            ...s.project,
            captions: {
              ...s.project.captions,
              segments: s.project.captions.segments.map((seg) => {
                if (seg.id !== id) return seg;
                const dur = seg.endSec - seg.startSec;
                const delta = safeStart - seg.startSec;
                return {
                  ...seg,
                  startSec: safeStart,
                  endSec: roundTime(safeStart + dur),
                  words: seg.words.map((w) => ({
                    ...w,
                    startSec: roundTime(w.startSec + delta),
                    endSec: roundTime(w.endSec + delta),
                  })),
                };
              }),
            },
          },
        };
      }
      if (track === 'sfx') {
        return {
          project: {
            ...s.project,
            sfxTrack: s.project.sfxTrack.map((fx) =>
              fx.id === id ? { ...fx, timelineStartSec: safeStart } : fx,
            ),
          },
        };
      }
      return s;
    });
  },

  trimItem: (track, id, edge, targetTimeSec) => {
    const safeTarget = roundTime(Math.max(0, targetTimeSec));
    set((s) => {
      if (track === 'main') {
        const nextMain = s.project.mainTrack.map((c) => {
          if (c.id !== id) return c;
          const asset = s.project.assets.find((a) => a.id === c.assetId);
          const maxAssetDur = asset ? asset.durationSec : Infinity;

          if (edge === 'left') {
            const minStart = Math.max(0, c.timelineStartSec - c.sourceStartSec);
            const maxStart = c.timelineEndSec - MIN_ITEM_DURATION;
            const nextStart = roundTime(clamp(safeTarget, minStart, maxStart));
            const delta = nextStart - c.timelineStartSec;
            return {
              ...c,
              timelineStartSec: nextStart,
              sourceStartSec: roundTime(clamp(c.sourceStartSec + delta, 0, c.sourceEndSec - MIN_ITEM_DURATION)),
            };
          } else {
            const minEnd = c.timelineStartSec + MIN_ITEM_DURATION;
            const maxEnd = c.timelineEndSec + (maxAssetDur - c.sourceEndSec);
            const nextEnd = roundTime(clamp(safeTarget, minEnd, maxEnd));
            const delta = nextEnd - c.timelineEndSec;
            return {
              ...c,
              timelineEndSec: nextEnd,
              sourceEndSec: roundTime(clamp(c.sourceEndSec + delta, c.sourceStartSec + MIN_ITEM_DURATION, maxAssetDur)),
            };
          }
        });
        return { project: { ...s.project, mainTrack: nextMain } };
      }
      if (track === 'broll') {
        return {
          project: {
            ...s.project,
            brollTrack: s.project.brollTrack.map((b) => {
              if (b.id !== id) return b;
              if (edge === 'left') {
                return { ...b, timelineStartSec: roundTime(clamp(safeTarget, 0, b.timelineEndSec - MIN_ITEM_DURATION)) };
              }
              return { ...b, timelineEndSec: roundTime(Math.max(b.timelineStartSec + MIN_ITEM_DURATION, safeTarget)) };
            }),
          },
        };
      }
      if (track === 'motion') {
        return {
          project: {
            ...s.project,
            motionTrack: s.project.motionTrack.map((m) => {
              if (m.id !== id) return m;
              if (edge === 'left') {
                return { ...m, timelineStartSec: roundTime(clamp(safeTarget, 0, m.timelineEndSec - MIN_ITEM_DURATION)) };
              }
              return { ...m, timelineEndSec: roundTime(Math.max(m.timelineStartSec + MIN_ITEM_DURATION, safeTarget)) };
            }),
          },
        };
      }
      if (track === 'caption') {
        return {
          project: {
            ...s.project,
            captions: {
              ...s.project.captions,
              segments: s.project.captions.segments.map((seg) => {
                if (seg.id !== id) return seg;
                if (edge === 'left') {
                  return { ...seg, startSec: roundTime(clamp(safeTarget, 0, seg.endSec - MIN_ITEM_DURATION)) };
                }
                return { ...seg, endSec: roundTime(Math.max(seg.startSec + MIN_ITEM_DURATION, safeTarget)) };
              }),
            },
          },
        };
      }
      if (track === 'sfx') {
        return {
          project: {
            ...s.project,
            sfxTrack: s.project.sfxTrack.map((fx) => {
              if (fx.id !== id) return fx;
              const end = fx.timelineStartSec + fx.durationSec;
              if (edge === 'left') {
                const nextStart = roundTime(clamp(safeTarget, 0, end - MIN_ITEM_DURATION));
                return { ...fx, timelineStartSec: nextStart, durationSec: roundTime(end - nextStart) };
              }
              const nextEnd = roundTime(Math.max(fx.timelineStartSec + MIN_ITEM_DURATION, safeTarget));
              return { ...fx, durationSec: roundTime(nextEnd - fx.timelineStartSec) };
            }),
          },
        };
      }
      return s;
    });
  },

  updateMainClip: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        mainTrack: s.project.mainTrack.map((c) => {
          if (c.id !== id) return c;
          const next = { ...c, ...patch };
          // Keep duration consistent if user edits timeline bounds from Inspector
          if (patch.timelineStartSec !== undefined && patch.sourceStartSec === undefined && patch.sourceEndSec === undefined) {
            const origDur = Math.max(MIN_ITEM_DURATION, c.timelineEndSec - c.timelineStartSec);
            next.timelineStartSec = roundTime(Math.max(0, patch.timelineStartSec));
            next.timelineEndSec = roundTime(next.timelineStartSec + origDur);
          }
          if (patch.sourceStartSec !== undefined || patch.sourceEndSec !== undefined) {
            const asset = s.project.assets.find((a) => a.id === c.assetId);
            const maxDur = asset ? asset.durationSec : Infinity;
            next.sourceStartSec = roundTime(clamp(next.sourceStartSec, 0, maxDur - MIN_ITEM_DURATION));
            next.sourceEndSec = roundTime(clamp(next.sourceEndSec, next.sourceStartSec + MIN_ITEM_DURATION, maxDur));
            next.timelineEndSec = roundTime(next.timelineStartSec + (next.sourceEndSec - next.sourceStartSec));
          }
          if (patch.scale !== undefined) {
            next.scale = Math.round(clamp(patch.scale, 1, 2.5) * 100) / 100;
          }
          if (patch.transitionIn !== undefined) {
            next.transitionIn = patch.transitionIn as TransitionType;
          }
          return next;
        }),
      },
    })),

  updateBrollClip: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        brollTrack: s.project.brollTrack.map((b) => {
          if (b.id !== id) return b;
          const next = { ...b, ...patch };
          next.timelineStartSec = roundTime(Math.max(0, next.timelineStartSec));
          next.timelineEndSec = roundTime(Math.max(next.timelineStartSec + MIN_ITEM_DURATION, next.timelineEndSec));
          next.opacity = clamp(next.opacity, 0.1, 1);
          return next;
        }),
      },
    })),

  updateMotionOverlay: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        motionTrack: s.project.motionTrack.map((m) => {
          if (m.id !== id) return m;
          const nextStart = roundTime(Math.max(0, patch.timelineStartSec ?? m.timelineStartSec));
          const nextEnd = roundTime(Math.max(nextStart + MIN_ITEM_DURATION, patch.timelineEndSec ?? m.timelineEndSec));
          return {
            ...m,
            timelineStartSec: nextStart,
            timelineEndSec: nextEnd,
            props: patch.props ? { ...m.props, ...patch.props } : m.props,
          };
        }),
      },
    })),

  updateCaptionSegment: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        captions: {
          ...s.project.captions,
          segments: s.project.captions.segments.map((seg) => {
            if (seg.id !== id) return seg;
            const nextText = patch.text ?? seg.text;
            const nextStart = roundTime(Math.max(0, patch.startSec ?? seg.startSec));
            const nextEnd = roundTime(Math.max(nextStart + MIN_ITEM_DURATION, patch.endSec ?? seg.endSec));
            const needsWordsRebuild =
              patch.text !== undefined || patch.startSec !== undefined || patch.endSec !== undefined;
            return {
              ...seg,
              text: nextText,
              startSec: nextStart,
              endSec: nextEnd,
              words: needsWordsRebuild ? buildWordsForSegment(nextText, nextStart, nextEnd) : seg.words,
            };
          }),
        },
      },
    })),

  updateSfxEvent: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        sfxTrack: s.project.sfxTrack.map((fx) => {
          if (fx.id !== id) return fx;
          return {
            ...fx,
            label: patch.label ?? fx.label,
            timelineStartSec: roundTime(Math.max(0, patch.timelineStartSec ?? fx.timelineStartSec)),
            durationSec: roundTime(Math.max(MIN_ITEM_DURATION, patch.durationSec ?? fx.durationSec)),
            volumeDb: clamp(patch.volumeDb ?? fx.volumeDb, -40, 6),
          };
        }),
      },
    })),

  applyJumpCutZoom: (enabled, zoomScale = 1.12) => {
    const { project } = get();
    if (project.mainTrack.length === 0) {
      set({
        notice: { type: 'error', message: 'Unggah video utama terlebih dahulu.' },
      });
      return;
    }
    const nextMain = buildJumpCutZoomTrack(project.mainTrack, enabled, zoomScale);
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        mainTrack: nextMain,
      },
      notice: {
        type: 'success',
        message: enabled
          ? `Jump-Cut Zoom aktif (1.00x ↔ ${zoomScale.toFixed(2)}x) pada ${nextMain.length} klip.`
          : 'Jump-Cut Zoom dinonaktifkan (semua klip kembali 1.00x).',
      },
    }));
  },

  setCaptionConfig: (patch) =>
    set((s) => ({
      project: {
        ...s.project,
        captions: {
          ...s.project.captions,
          ...patch,
          ...(patch.fontSizePx !== undefined ? { fontSizePx: clamp(Math.round(patch.fontSizePx), 18, 84) } : {}),
          ...(patch.yPositionPercent !== undefined
            ? { yPositionPercent: clamp(Math.round(patch.yPositionPercent), 10, 92) }
            : {}),
        },
      },
    })),

  addCaptionSegment: (text = 'Contoh caption viral', startSec, endSec) => {
    const { currentTimeSec, project } = get();
    const sSec = roundTime(Math.max(0, startSec ?? currentTimeSec));
    const total = getProjectDuration(project);
    const defaultEnd = total > sSec + 0.8 ? Math.min(total, sSec + 2.4) : sSec + 2.4;
    const eSec = roundTime(Math.max(sSec + 0.4, endSec ?? defaultEnd));

    const seg: CaptionSegment = {
      id: createId('cap'),
      text,
      startSec: sSec,
      endSec: eSec,
      words: buildWordsForSegment(text, sSec, eSec),
    };

    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        captions: {
          ...s.project.captions,
          enabled: true,
          segments: [...s.project.captions.segments, seg].sort((a, b) => a.startSec - b.startSec),
        },
      },
      selectedItem: { track: 'caption', id: seg.id },
      notice: { type: 'success', message: `Caption ditambahkan di ${sSec.toFixed(1)}s.` },
    }));
  },

  importSrtFile: async (file) => {
    try {
      const content = await file.text();
      const segments = parseSrtToSegments(content);
      if (segments.length === 0) {
        throw new Error('File SRT kosong atau format timestamp tidak valid.');
      }
      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          captions: {
            ...s.project.captions,
            enabled: true,
            segments,
          },
        },
        selectedItem: { track: 'caption', id: segments[0].id },
        notice: {
          type: 'success',
          message: `Berhasil mengimpor ${segments.length} segmen caption dari "${file.name}".`,
        },
      }));
    } catch (err) {
      set({
        notice: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Gagal membaca file SRT.',
        },
      });
    }
  },

  addMotionOverlay: (type, startSec, endSec) => {
    const preset = MOTION_PRESETS.find((p) => p.type === type) ?? MOTION_PRESETS[0];
    const { currentTimeSec, project } = get();
    const sSec = roundTime(Math.max(0, startSec ?? currentTimeSec));
    const total = getProjectDuration(project);
    const defaultEnd =
      total > sSec + 0.6
        ? Math.min(total, sSec + preset.defaultDurationSec)
        : sSec + preset.defaultDurationSec;
    const eSec = roundTime(Math.max(sSec + 0.4, endSec ?? defaultEnd));

    const overlay: MotionOverlay = {
      id: createId('motion'),
      type,
      timelineStartSec: sSec,
      timelineEndSec: eSec,
      props: {
        title: preset.defaultTitle,
        subtitle: preset.defaultSubtitle,
        accentColor: project.captions.accentColor || '#F59E0B',
        position: preset.defaultPosition,
      },
    };

    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        motionTrack: [...s.project.motionTrack, overlay].sort(
          (a, b) => a.timelineStartSec - b.timelineStartSec,
        ),
      },
      selectedItem: { track: 'motion', id: overlay.id },
      notice: { type: 'success', message: `${preset.label} ditambahkan di ${sSec.toFixed(1)}s.` },
    }));
  },

  addSfxEvent: (kind, label, startSec, customAssetId) => {
    const { currentTimeSec } = get();
    const sSec = roundTime(Math.max(0, startSec ?? currentTimeSec));
    const durationMap: Record<SfxKind, number> = {
      whoosh: 0.35,
      pop: 0.16,
      click: 0.12,
      riser: 0.85,
      custom: 0.6,
    };
    const ev: SfxEvent = {
      id: createId('sfx'),
      kind,
      label: label ?? kind.toUpperCase(),
      timelineStartSec: sSec,
      durationSec: durationMap[kind],
      volumeDb: -14,
      ...(customAssetId ? { customAssetId } : {}),
    };

    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        sfxTrack: [...s.project.sfxTrack, ev].sort(
          (a, b) => a.timelineStartSec - b.timelineStartSec,
        ),
      },
      selectedItem: { track: 'sfx', id: ev.id },
      notice: { type: 'info', message: `SFX "${ev.label}" ditambahkan di ${sSec.toFixed(1)}s.` },
    }));
  },

  importCustomSfx: async (file) => {
    try {
      const asset = await loadMediaFile(file);
      if (asset.type !== 'audio') {
        throw new Error('Pilih file audio (.wav, .mp3, .ogg) untuk SFX kustom.');
      }
      const startSec = roundTime(Math.max(0, get().currentTimeSec));
      const ev: SfxEvent = {
        id: createId('sfx'),
        kind: 'custom',
        label: file.name.replace(/\.[^.]+$/, ''),
        timelineStartSec: startSec,
        durationSec: roundTime(Math.max(0.2, Math.min(5, asset.durationSec || 0.6))),
        volumeDb: -10,
        customAssetId: asset.id,
      };
      get().pushHistory();
      set((s) => ({
        project: {
          ...s.project,
          assets: [...s.project.assets, asset],
          sfxTrack: [...s.project.sfxTrack, ev].sort(
            (a, b) => a.timelineStartSec - b.timelineStartSec,
          ),
        },
        selectedItem: { track: 'sfx', id: ev.id },
        notice: { type: 'success', message: `SFX kustom "${asset.name}" ditambahkan.` },
      }));
    } catch (err) {
      set({
        notice: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Gagal memuat file SFX.',
        },
      });
    }
  },

  runAutoSfx: () => {
    const { project } = get();
    const generated = generateAutoSfxEvents(project);
    if (generated.length === 0) {
      set({
        notice: {
          type: 'info',
          message: 'Tambahkan B-Roll, Motion Overlay, atau aktifkan Jump-Cut Zoom dulu agar Auto-SFX punya titik pemicu.',
        },
      });
      return;
    }
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        sfxTrack: generated,
      },
      notice: {
        type: 'success',
        message: `Auto-SFX selesai: ${generated.length} efek suara ditempatkan otomatis.`,
      },
    }));
  },

  clearSfxTrack: () => {
    if (get().project.sfxTrack.length === 0) return;
    get().pushHistory();
    set((s) => ({
      project: {
        ...s.project,
        sfxTrack: [],
      },
      notice: { type: 'info', message: 'Semua event SFX dibersihkan.' },
    }));
  },
}));
