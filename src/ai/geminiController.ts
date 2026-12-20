import { extractCompactWavBase64 } from './audioExtractor';
import { generateAutoSfxEvents } from '../engine/autoRules';
import { buildJumpCutZoomTrack } from '../engine/autoRules';
import { buildWordsForSegment } from '../presets/captions';
import { getProjectDuration, useEditorStore } from '../store/useEditorStore';
import type {
  BrollClip,
  CaptionPresetId,
  CaptionSegment,
  EditorProject,
  MotionComponentType,
  MotionOverlay,
  TrackKey,
} from '../types/project';
import { clamp, createId, roundTime } from '../utils/time';

const VALID_PRESETS = new Set<CaptionPresetId>([
  'viral-pop',
  'magazine-serif',
  'minimal-clean',
  'neon-glow',
  'box-highlight',
]);

const VALID_MOTION_TYPES = new Set<MotionComponentType>([
  'notification-banner',
  'typing-text',
  'keyword-callout',
  'lower-third',
]);

const VALID_TRACKS = new Set<TrackKey>(['main', 'broll', 'motion', 'caption', 'sfx']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface AiChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface ExecutedActionLog {
  name: string;
  summary: string;
}

export interface AiChatResponse {
  replyText: string;
  executedActions: ExecutedActionLog[];
}

interface RawToolCall {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
}

function summarizeProjectForAi(project: EditorProject) {
  return {
    name: project.name,
    aspectRatio: project.aspectRatio,
    fps: project.fps,
    totalDurationSec: roundTime(getProjectDuration(project)),
    mainTrack: project.mainTrack.map((c) => ({
      id: c.id,
      timelineStartSec: c.timelineStartSec,
      timelineEndSec: c.timelineEndSec,
      scale: c.scale,
      transitionIn: c.transitionIn,
    })),
    brollTrack: project.brollTrack.map((b) => ({
      id: b.id,
      keyword: b.keyword,
      startSec: b.timelineStartSec,
      endSec: b.timelineEndSec,
    })),
    motionTrack: project.motionTrack.map((m) => ({
      id: m.id,
      type: m.type,
      title: m.props.title,
      startSec: m.timelineStartSec,
      endSec: m.timelineEndSec,
    })),
    captions: {
      enabled: project.captions.enabled,
      preset: project.captions.preset,
      accentColor: project.captions.accentColor,
      segments: project.captions.segments.slice(0, 40).map((s) => ({
        id: s.id,
        text: s.text,
        startSec: s.startSec,
        endSec: s.endSec,
      })),
    },
    sfxCount: project.sfxTrack.length,
  };
}

/**
 * Applies a batch of Gemini function calls atomically against the Zustand store,
 * pushing exactly one Undo snapshot so Ctrl+Z reverts the entire AI turn cleanly.
 */
function executeToolCallsBatch(toolCalls: RawToolCall[]): ExecutedActionLog[] {
  if (toolCalls.length === 0) return [];

  const store = useEditorStore.getState();
  store.pushHistory();

  const logs: ExecutedActionLog[] = [];
  let draft: EditorProject = {
    ...store.project,
    mainTrack: store.project.mainTrack.map((c) => ({ ...c })),
    brollTrack: store.project.brollTrack.map((b) => ({ ...b })),
    motionTrack: store.project.motionTrack.map((m) => ({ ...m, props: { ...m.props } })),
    sfxTrack: store.project.sfxTrack.map((s) => ({ ...s })),
    captions: {
      ...store.project.captions,
      segments: store.project.captions.segments.map((s) => ({
        ...s,
        words: s.words.map((w) => ({ ...w })),
      })),
    },
  };

  for (const call of toolCalls) {
    const args = call.arguments ?? {};

    if (call.name === 'apply_caption_preset') {
      const rawPreset = String(args.preset ?? '') as CaptionPresetId;
      if (!VALID_PRESETS.has(rawPreset)) continue;

      const rawColor = typeof args.accentColor === 'string' ? args.accentColor.trim() : '';
      const validColor = HEX_COLOR_RE.test(rawColor) ? rawColor : draft.captions.accentColor;
      const fontSize =
        typeof args.fontSizePx === 'number' && Number.isFinite(args.fontSizePx)
          ? clamp(Math.round(args.fontSizePx), 20, 72)
          : draft.captions.fontSizePx;

      draft = {
        ...draft,
        captions: {
          ...draft.captions,
          enabled: true,
          preset: rawPreset,
          accentColor: validColor,
          fontSizePx: fontSize,
        },
      };
      logs.push({
        name: call.name,
        summary: `Caption → ${rawPreset} (${validColor})`,
      });
      continue;
    }

    if (call.name === 'apply_jump_cut_zoom') {
      const enabled = Boolean(args.enabled);
      const scale =
        typeof args.zoomScale === 'number' && Number.isFinite(args.zoomScale)
          ? clamp(Math.round(args.zoomScale * 100) / 100, 1.05, 1.4)
          : 1.12;
      if (draft.mainTrack.length > 0) {
        draft = {
          ...draft,
          mainTrack: buildJumpCutZoomTrack(draft.mainTrack, enabled, scale),
        };
        logs.push({
          name: call.name,
          summary: enabled ? `Jump-Cut Zoom aktif (${scale.toFixed(2)}x)` : 'Jump-Cut Zoom dimatikan',
        });
      }
      continue;
    }

    if (call.name === 'add_broll_slot') {
      const startSec = roundTime(Math.max(0, Number(args.startSec) || 0));
      const endSec = roundTime(Math.max(startSec + 0.5, Number(args.endSec) || startSec + 2.5));
      const keyword = String(args.keyword ?? 'B-Roll').trim().slice(0, 60) || 'B-Roll';
      const broll: BrollClip = {
        id: createId('broll'),
        keyword,
        timelineStartSec: startSec,
        timelineEndSec: endSec,
        opacity: 0.92,
        transitionIn: 'fade',
      };
      draft = {
        ...draft,
        brollTrack: [...draft.brollTrack, broll].sort(
          (a, b) => a.timelineStartSec - b.timelineStartSec,
        ),
      };
      logs.push({
        name: call.name,
        summary: `B-Roll "${keyword}" (${startSec.toFixed(1)}–${endSec.toFixed(1)}s)`,
      });
      continue;
    }

    if (call.name === 'add_motion_overlay') {
      const rawType = String(args.type ?? '') as MotionComponentType;
      if (!VALID_MOTION_TYPES.has(rawType)) continue;
      const startSec = roundTime(Math.max(0, Number(args.startSec) || 0));
      const endSec = roundTime(Math.max(startSec + 0.5, Number(args.endSec) || startSec + 2.5));
      const title = String(args.title ?? 'Sorotan').trim().slice(0, 80);
      const subtitle =
        typeof args.subtitle === 'string' ? args.subtitle.trim().slice(0, 140) : undefined;
      const rawPos = String(args.position ?? '');
      const position: 'top' | 'center' | 'bottom' =
        rawPos === 'top' || rawPos === 'center' || rawPos === 'bottom'
          ? rawPos
          : rawType === 'notification-banner'
            ? 'top'
            : rawType === 'lower-third'
              ? 'bottom'
              : 'center';
      const rawColor = typeof args.accentColor === 'string' ? args.accentColor.trim() : '';
      const accentColor = HEX_COLOR_RE.test(rawColor) ? rawColor : draft.captions.accentColor;

      const overlay: MotionOverlay = {
        id: createId('motion'),
        type: rawType,
        timelineStartSec: startSec,
        timelineEndSec: endSec,
        props: { title, subtitle, position, accentColor },
      };
      draft = {
        ...draft,
        motionTrack: [...draft.motionTrack, overlay].sort(
          (a, b) => a.timelineStartSec - b.timelineStartSec,
        ),
      };
      logs.push({
        name: call.name,
        summary: `Motion ${rawType}: "${title}" (${startSec.toFixed(1)}–${endSec.toFixed(1)}s)`,
      });
      continue;
    }

    if (call.name === 'auto_generate_sfx') {
      const generated = generateAutoSfxEvents(draft);
      if (generated.length > 0) {
        draft = { ...draft, sfxTrack: generated };
        logs.push({
          name: call.name,
          summary: `Auto-SFX dipasang (${generated.length} efek)`,
        });
      }
      continue;
    }

    if (call.name === 'update_item_timing') {
      const track = String(args.track ?? '') as TrackKey;
      const itemId = String(args.itemId ?? '');
      const startSec = roundTime(Math.max(0, Number(args.startSec) || 0));
      const endSec = roundTime(Math.max(startSec + 0.15, Number(args.endSec) || startSec + 1));
      if (!VALID_TRACKS.has(track) || !itemId) continue;

      if (track === 'broll') {
        draft.brollTrack = draft.brollTrack.map((b) =>
          b.id === itemId ? { ...b, timelineStartSec: startSec, timelineEndSec: endSec } : b,
        );
      } else if (track === 'motion') {
        draft.motionTrack = draft.motionTrack.map((m) =>
          m.id === itemId ? { ...m, timelineStartSec: startSec, timelineEndSec: endSec } : m,
        );
      } else if (track === 'caption') {
        draft.captions.segments = draft.captions.segments.map((s) =>
          s.id === itemId
            ? {
                ...s,
                startSec,
                endSec,
                words: buildWordsForSegment(s.text, startSec, endSec),
              }
            : s,
        );
      } else if (track === 'sfx') {
        draft.sfxTrack = draft.sfxTrack.map((fx) =>
          fx.id === itemId
            ? { ...fx, timelineStartSec: startSec, durationSec: roundTime(endSec - startSec) }
            : fx,
        );
      }
      logs.push({
        name: call.name,
        summary: `Update timing ${track} → ${startSec.toFixed(1)}–${endSec.toFixed(1)}s`,
      });
      continue;
    }

    if (call.name === 'delete_item') {
      const track = String(args.track ?? '') as TrackKey;
      const itemId = String(args.itemId ?? '');
      if (!VALID_TRACKS.has(track) || !itemId) continue;

      if (track === 'main') {
        draft.mainTrack = draft.mainTrack.filter((c) => c.id !== itemId);
      } else if (track === 'broll') {
        draft.brollTrack = draft.brollTrack.filter((b) => b.id !== itemId);
      } else if (track === 'motion') {
        draft.motionTrack = draft.motionTrack.filter((m) => m.id !== itemId);
      } else if (track === 'caption') {
        draft.captions.segments = draft.captions.segments.filter((s) => s.id !== itemId);
      } else if (track === 'sfx') {
        draft.sfxTrack = draft.sfxTrack.filter((fx) => fx.id !== itemId);
      }
      logs.push({
        name: call.name,
        summary: `Hapus item di track ${track}`,
      });
    }
  }

  if (logs.length > 0) {
    useEditorStore.setState({
      project: draft,
      notice: {
        type: 'success',
        message: `AI menerapkan ${logs.length} perubahan timeline (Ctrl+Z untuk batal).`,
      },
    });
  }

  return logs;
}

export async function sendAiChatMessage(
  message: string,
  history: AiChatHistoryItem[],
): Promise<AiChatResponse> {
  const project = useEditorStore.getState().project;
  const projectSummary = summarizeProjectForAi(project);

  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, projectSummary, history }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    replyText?: string;
    toolCalls?: RawToolCall[];
  };

  if (!res.ok) {
    throw new Error(data.error || 'Gagal menghubungi Chat AI.');
  }

  const toolCalls = Array.isArray(data.toolCalls) ? data.toolCalls : [];
  const executedActions = executeToolCallsBatch(toolCalls);

  let replyText = typeof data.replyText === 'string' ? data.replyText.trim() : '';
  if (!replyText && executedActions.length > 0) {
    replyText = `Siap! Sudah kuubah di timeline: ${executedActions.map((a) => a.summary).join(', ')}.`;
  } else if (!replyText) {
    replyText = 'Perintah diterima, tapi belum ada perubahan yang diperlukan di timeline.';
  }

  return { replyText, executedActions };
}

/**
 * Maps a raw source-audio timestamp interval onto edited mainTrack timeline coordinates.
 * Keeps captions synchronized even after Auto-Cut Hening has removed pauses.
 */
function mapSourceSegmentToTimeline(
  seg: { text: string; startSec: number; endSec: number },
  project: EditorProject,
): { startSec: number; endSec: number } | null {
  if (project.mainTrack.length === 0) {
    return { startSec: seg.startSec, endSec: seg.endSec };
  }

  const mid = (seg.startSec + seg.endSec) / 2;
  const containing =
    project.mainTrack.find((c) => mid >= c.sourceStartSec && mid <= c.sourceEndSec) ??
    project.mainTrack.find(
      (c) => seg.endSec > c.sourceStartSec && seg.startSec < c.sourceEndSec,
    );

  if (!containing) return null;

  const clampedStart = Math.max(containing.sourceStartSec, seg.startSec);
  const clampedEnd = Math.min(containing.sourceEndSec, Math.max(clampedStart + 0.25, seg.endSec));
  const timelineStart = roundTime(
    containing.timelineStartSec + (clampedStart - containing.sourceStartSec),
  );
  const timelineEnd = roundTime(
    Math.min(
      containing.timelineEndSec,
      containing.timelineStartSec + (clampedEnd - containing.sourceStartSec),
    ),
  );

  if (timelineEnd <= timelineStart + 0.1) return null;
  return { startSec: timelineStart, endSec: timelineEnd };
}

export async function runAutoTranscribe(): Promise<number> {
  const store = useEditorStore.getState();
  const primaryClip = store.project.mainTrack[0];
  if (!primaryClip) {
    throw new Error('Unggah video utama terlebih dahulu sebelum Auto-Transcribe.');
  }
  const asset = store.project.assets.find((a) => a.id === primaryClip.assetId);
  if (!asset) {
    throw new Error('Aset video utama tidak ditemukan.');
  }

  const { audioBase64, mimeType, durationSec, truncated } = await extractCompactWavBase64(
    asset.url,
    120,
  );

  const res = await fetch('/api/ai/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType, durationSec }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    segments?: Array<{ text: string; startSec: number; endSec: number }>;
  };

  if (!res.ok) {
    throw new Error(data.error || 'Transkrip otomatis gagal.');
  }

  const rawSegments = Array.isArray(data.segments) ? data.segments : [];
  if (rawSegments.length === 0) {
    throw new Error('Tidak ada ucapan yang terdeteksi dalam audio.');
  }

  const latestProject = useEditorStore.getState().project;
  const captionSegments: CaptionSegment[] = [];

  for (const raw of rawSegments) {
    const mapped = mapSourceSegmentToTimeline(raw, latestProject);
    if (!mapped) continue;
    captionSegments.push({
      id: createId('cap'),
      text: raw.text,
      startSec: mapped.startSec,
      endSec: mapped.endSec,
      words: buildWordsForSegment(raw.text, mapped.startSec, mapped.endSec),
    });
  }

  if (captionSegments.length === 0) {
    throw new Error('Ucapan terdeteksi, tetapi tidak cocok dengan klip aktif di timeline.');
  }

  captionSegments.sort((a, b) => a.startSec - b.startSec);

  store.pushHistory();
  useEditorStore.setState((s) => ({
    project: {
      ...s.project,
      captions: {
        ...s.project.captions,
        enabled: true,
        segments: captionSegments,
      },
    },
    selectedItem: { track: 'caption', id: captionSegments[0].id },
    notice: {
      type: 'success',
      message: truncated
        ? `Transkrip selesai (2 menit pertama): ${captionSegments.length} segmen caption dibuat.`
        : `Transkrip selesai: ${captionSegments.length} segmen caption dibuat.`,
    },
  }));

  return captionSegments.length;
}
