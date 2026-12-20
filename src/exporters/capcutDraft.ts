import { getProjectDuration } from '../store/useEditorStore';
import type { EditorProject } from '../types/project';
import { createId } from '../utils/time';
import { getCanvasResolution } from './download';

const SEC_TO_US = 1_000_000;

function toUs(sec: number): number {
  return Math.max(0, Math.round(sec * SEC_TO_US));
}

/**
 * Generates a CapCut Desktop compatible draft_content.json structure.
 * All timestamps use microseconds (sec * 1_000_000).
 */
export function generateCapCutDraftJson(project: EditorProject): string {
  const { width, height } = getCanvasResolution(project.aspectRatio);
  const totalUs = toUs(getProjectDuration(project));
  const fps = Math.max(1, project.fps || 30);

  const videos: unknown[] = [];
  const audios: unknown[] = [];
  const texts: unknown[] = [];

  const mainVideoSegments: unknown[] = [];
  for (const clip of project.mainTrack) {
    const asset = project.assets.find((a) => a.id === clip.assetId);
    const matId = createId('matv');
    videos.push({
      id: matId,
      type: 'video',
      path: asset?.name || 'main_video.mp4',
      material_name: asset?.name || 'main_video.mp4',
      duration: toUs(asset?.durationSec || clip.sourceEndSec),
      width: asset?.width || width,
      height: asset?.height || height,
    });

    const srcDurUs = Math.max(100_000, toUs(clip.sourceEndSec - clip.sourceStartSec));
    mainVideoSegments.push({
      id: createId('segv'),
      material_id: matId,
      source_timerange: {
        start: toUs(clip.sourceStartSec),
        duration: srcDurUs,
      },
      target_timerange: {
        start: toUs(clip.timelineStartSec),
        duration: srcDurUs,
      },
      clip: {
        scale: { x: clip.scale || 1, y: clip.scale || 1 },
        transform: { x: 0, y: 0 },
        alpha: 1,
      },
      volume: clip.muted ? 0 : 1,
    });
  }

  const brollSegments: unknown[] = [];
  for (const b of project.brollTrack) {
    const asset = b.assetId ? project.assets.find((a) => a.id === b.assetId) : undefined;
    const matId = createId('matb');
    const durUs = Math.max(100_000, toUs(b.timelineEndSec - b.timelineStartSec));
    videos.push({
      id: matId,
      type: asset?.type === 'image' ? 'photo' : 'video',
      path: asset?.name || `${b.keyword}.mp4`,
      material_name: b.keyword,
      duration: toUs(asset?.durationSec || durUs / SEC_TO_US),
      width: asset?.width || width,
      height: asset?.height || height,
    });
    brollSegments.push({
      id: createId('segb'),
      material_id: matId,
      source_timerange: { start: 0, duration: durUs },
      target_timerange: { start: toUs(b.timelineStartSec), duration: durUs },
      clip: { scale: { x: 1, y: 1 }, transform: { x: 0, y: 0 }, alpha: b.opacity },
      volume: 0,
    });
  }

  const textSegments: unknown[] = [];
  for (const seg of project.captions.segments) {
    const matId = createId('matt');
    const durUs = Math.max(100_000, toUs(seg.endSec - seg.startSec));
    texts.push({
      id: matId,
      type: 'text',
      content: JSON.stringify({
        text: seg.text,
        styles: [
          {
            fill: { content: { solid: { color: [1, 1, 1] } } },
            size: project.captions.fontSizePx,
          },
        ],
      }),
      alignment: 1,
    });
    textSegments.push({
      id: createId('segt'),
      material_id: matId,
      source_timerange: { start: 0, duration: durUs },
      target_timerange: { start: toUs(seg.startSec), duration: durUs },
      clip: {
        scale: { x: 1, y: 1 },
        transform: { x: 0, y: Number((((project.captions.yPositionPercent - 50) / 50) * -1).toFixed(2)) },
      },
    });
  }

  const audioSegments: unknown[] = [];
  for (const fx of project.sfxTrack) {
    const asset = fx.customAssetId
      ? project.assets.find((a) => a.id === fx.customAssetId)
      : undefined;
    const matId = createId('mata');
    const durUs = Math.max(100_000, toUs(fx.durationSec));
    audios.push({
      id: matId,
      type: 'sound',
      name: fx.label,
      path: asset?.name || `sfx_${fx.kind}.wav`,
      duration: durUs,
    });
    audioSegments.push({
      id: createId('sega'),
      material_id: matId,
      source_timerange: { start: 0, duration: durUs },
      target_timerange: { start: toUs(fx.timelineStartSec), duration: durUs },
      volume: Number(Math.pow(10, fx.volumeDb / 20).toFixed(3)),
    });
  }

  const draft = {
    id: project.id,
    name: project.name,
    fps,
    duration: totalUs,
    canvas_config: {
      width,
      height,
      ratio: project.aspectRatio,
    },
    materials: {
      videos,
      audios,
      texts,
    },
    tracks: [
      { id: createId('trk_main'), type: 'video', segments: mainVideoSegments },
      ...(brollSegments.length > 0
        ? [{ id: createId('trk_broll'), type: 'video', segments: brollSegments }]
        : []),
      ...(textSegments.length > 0
        ? [{ id: createId('trk_text'), type: 'text', segments: textSegments }]
        : []),
      ...(audioSegments.length > 0
        ? [{ id: createId('trk_sfx'), type: 'audio', segments: audioSegments }]
        : []),
    ],
  };

  return JSON.stringify(draft, null, 2);
}
