export type AspectRatio = '9:16' | '16:9' | '1:1' | '4:5';

export type CaptionPresetId =
  | 'viral-pop'
  | 'magazine-serif'
  | 'minimal-clean'
  | 'neon-glow'
  | 'box-highlight';

export type TransitionType = 'none' | 'cut' | 'zoom-in' | 'slide-up' | 'fade';

export type SfxKind = 'whoosh' | 'pop' | 'click' | 'riser' | 'custom';

export type MotionComponentType =
  | 'notification-banner'
  | 'typing-text'
  | 'keyword-callout'
  | 'lower-third';

export type TrackKey = 'main' | 'broll' | 'caption' | 'motion' | 'sfx';

export interface SelectedItem {
  track: TrackKey;
  id: string;
}

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'image';
  url: string;
  durationSec: number;
  width?: number;
  height?: number;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  sourceStartSec: number;
  sourceEndSec: number;
  timelineStartSec: number;
  timelineEndSec: number;
  scale: number;
  transitionIn: TransitionType;
  muted?: boolean;
}

export interface BrollClip {
  id: string;
  assetId?: string;
  keyword: string;
  timelineStartSec: number;
  timelineEndSec: number;
  opacity: number;
  transitionIn: TransitionType;
}

export interface CaptionWord {
  word: string;
  startSec: number;
  endSec: number;
  highlight?: boolean;
}

export interface CaptionSegment {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  words: CaptionWord[];
}

export interface MotionOverlay {
  id: string;
  type: MotionComponentType;
  timelineStartSec: number;
  timelineEndSec: number;
  props: {
    title?: string;
    subtitle?: string;
    accentColor?: string;
    position?: 'top' | 'center' | 'bottom';
  };
}

export interface SfxEvent {
  id: string;
  kind: SfxKind;
  label: string;
  timelineStartSec: number;
  durationSec: number;
  volumeDb: number;
  customAssetId?: string;
}

export interface SilenceConfig {
  thresholdDb: number;
  minSilenceSec: number;
  paddingSec: number;
}

export interface EditorProject {
  id: string;
  name: string;
  fps: number;
  aspectRatio: AspectRatio;
  assets: MediaAsset[];
  mainTrack: TimelineClip[];
  brollTrack: BrollClip[];
  captions: {
    enabled: boolean;
    preset: CaptionPresetId;
    accentColor: string;
    fontSizePx: number;
    yPositionPercent: number;
    segments: CaptionSegment[];
  };
  motionTrack: MotionOverlay[];
  sfxTrack: SfxEvent[];
  silenceConfig: SilenceConfig;
}
