import type { CaptionPresetId, CaptionSegment, CaptionWord } from '../types/project';
import { createId, roundTime } from '../utils/time';

export interface CaptionPresetMeta {
  id: CaptionPresetId;
  name: string;
  description: string;
  sample: string;
}

export const CAPTION_PRESETS: CaptionPresetMeta[] = [
  {
    id: 'viral-pop',
    name: 'Viral Pop',
    description: 'Uppercase tebal, stroke hitam, kata aktif membesar.',
    sample: 'GASPOL',
  },
  {
    id: 'magazine-serif',
    name: 'Magazine Serif',
    description: 'Serif editorial elegan dengan scrim halus.',
    sample: 'Elegan',
  },
  {
    id: 'minimal-clean',
    name: 'Minimal Clean',
    description: 'Sans-serif bersih dengan bayangan tipis.',
    sample: 'Bersih',
  },
  {
    id: 'neon-glow',
    name: 'Neon Glow',
    description: 'Cahaya aksen lembut pada kata yang aktif.',
    sample: 'GLOW',
  },
  {
    id: 'box-highlight',
    name: 'Box Highlight',
    description: 'Kotak warna solid mengikuti kata aktif.',
    sample: 'FOKUS',
  },
];

/**
 * Generates evenly distributed word timestamps across a segment
 * so word-by-word highlight presets work immediately.
 */
export function buildWordsForSegment(
  text: string,
  startSec: number,
  endSec: number,
): CaptionWord[] {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const totalDur = Math.max(0.15, endSec - startSec);
  // Weight slightly by word length so longer words linger naturally
  const weights = tokens.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = startSec;
  return tokens.map((word, idx) => {
    const portion = (weights[idx] / totalWeight) * totalDur;
    const wStart = roundTime(cursor);
    const wEnd = idx === tokens.length - 1 ? roundTime(endSec) : roundTime(cursor + portion);
    cursor = wEnd;
    return {
      word,
      startSec: wStart,
      endSec: wEnd,
      highlight: idx === 0,
    };
  });
}

function parseSrtTimestamp(raw: string): number {
  const match = raw.trim().match(/(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/);
  if (!match) return 0;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  const ms = Number(match[4].padEnd(3, '0'));
  return roundTime(h * 3600 + m * 60 + s + ms / 1000);
}

/**
 * Parses standard .srt subtitle text into CaptionSegment[] with estimated word timestamps.
 */
export function parseSrtToSegments(srtContent: string): CaptionSegment[] {
  const normalized = srtContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const segments: CaptionSegment[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;

    const timeLineIndex = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIndex === -1) continue;

    const [startRaw, endRaw] = lines[timeLineIndex].split('-->');
    if (!startRaw || !endRaw) continue;

    const startSec = parseSrtTimestamp(startRaw);
    const endSec = Math.max(roundTime(startSec + 0.2), parseSrtTimestamp(endRaw));
    const text = lines
      .slice(timeLineIndex + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();

    if (!text) continue;

    segments.push({
      id: createId('cap'),
      text,
      startSec,
      endSec,
      words: buildWordsForSegment(text, startSec, endSec),
    });
  }

  return segments.sort((a, b) => a.startSec - b.startSec);
}

export function isWordActive(word: CaptionWord, currentTimeSec: number): boolean {
  return currentTimeSec >= word.startSec && currentTimeSec <= word.endSec;
}
