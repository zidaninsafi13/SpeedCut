import type { EditorProject, SfxEvent, TimelineClip } from '../types/project';
import { createId, roundTime } from '../utils/time';

/**
 * Alternates scale between 1.0 and zoomScale on consecutive mainTrack clips
 * to mask jump-cuts dynamically (Vedit-inspired Jump-Cut Masking).
 */
export function buildJumpCutZoomTrack(
  mainTrack: TimelineClip[],
  enabled: boolean,
  zoomScale = 1.12,
): TimelineClip[] {
  const sorted = [...mainTrack].sort((a, b) => a.timelineStartSec - b.timelineStartSec);
  return sorted.map((clip, idx) => ({
    ...clip,
    scale: enabled && idx % 2 === 1 ? zoomScale : 1.0,
    transitionIn: enabled && idx > 0 && idx % 2 === 1 ? 'zoom-in' : clip.transitionIn === 'zoom-in' && !enabled ? 'cut' : clip.transitionIn,
  }));
}

/**
 * Rule engine: places whoosh 0.15s before B-Roll entries & zoom-in/slide-up clips,
 * and places pop right when MotionOverlays enter.
 */
export function generateAutoSfxEvents(project: EditorProject): SfxEvent[] {
  const events: SfxEvent[] = [];

  const addIfUnique = (candidate: Omit<SfxEvent, 'id'>) => {
    const start = roundTime(Math.max(0, candidate.timelineStartSec));
    const dup = events.some(
      (ev) => ev.kind === candidate.kind && Math.abs(ev.timelineStartSec - start) < 0.14,
    );
    if (!dup) {
      events.push({
        id: createId('sfx'),
        ...candidate,
        timelineStartSec: start,
      });
    }
  };

  // B-Roll entrances -> whoosh 0.15s before start
  for (const b of project.brollTrack) {
    addIfUnique({
      kind: 'whoosh',
      label: `Whoosh (${b.keyword})`,
      timelineStartSec: Math.max(0, b.timelineStartSec - 0.15),
      durationSec: 0.35,
      volumeDb: -14,
    });
  }

  // Main clips with zoom-in / slide-up transitions -> whoosh 0.15s before cut
  for (const clip of project.mainTrack) {
    if (clip.transitionIn === 'zoom-in' || clip.transitionIn === 'slide-up') {
      addIfUnique({
        kind: 'whoosh',
        label: clip.transitionIn === 'zoom-in' ? 'Whoosh Zoom' : 'Whoosh Slide',
        timelineStartSec: Math.max(0, clip.timelineStartSec - 0.15),
        durationSec: 0.35,
        volumeDb: -14,
      });
    }
  }

  // Motion overlays -> pop right at entrance
  for (const m of project.motionTrack) {
    addIfUnique({
      kind: 'pop',
      label: `Pop (${m.props.title || m.type})`,
      timelineStartSec: m.timelineStartSec,
      durationSec: 0.18,
      volumeDb: -14,
    });
  }

  return events.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
}
