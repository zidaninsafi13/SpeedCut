import type { SilenceConfig } from '../types/project';
import { clamp, roundTime } from '../utils/time';

export interface ActiveSegment {
  startSec: number;
  endSec: number;
}

export interface DecodedAudioAnalysis {
  assetId: string;
  durationSec: number;
  windowSec: number;
  rmsDbSeries: number[];
  waveformPeaks: number[];
}

export interface SilenceDetectionResult {
  keepSegments: ActiveSegment[];
  removedSilenceCount: number;
  originalDurationSec: number;
  keptDurationSec: number;
  savedSec: number;
}

const WINDOW_SEC = 0.02; // 20ms RMS window as specified in PRD
const MIN_KEEP_CLIP_SEC = 0.12;
const WAVEFORM_BINS = 480;

/**
 * Decodes audio from an uploaded video/audio URL using Web Audio API,
 * computes RMS in dB per 20ms window, and builds normalized waveform peaks.
 */
export async function analyzeMediaAudio(
  url: string,
  assetId: string,
): Promise<DecodedAudioAnalysis> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Gagal membaca file media untuk analisis audio.');
  }

  const arrayBuffer = await response.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Browser ini tidak mendukung Web Audio API.');
  }

  const audioCtx = new AudioCtx();
  try {
    let audioBuffer: AudioBuffer;
    try {
      audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      throw new Error('Video tidak memiliki track audio atau codec audio tidak didukung.');
    }

    const { sampleRate, length, numberOfChannels, duration } = audioBuffer;
    const windowSamples = Math.max(1, Math.floor(sampleRate * WINDOW_SEC));
    const windowCount = Math.ceil(length / windowSamples);

    // Pre-fetch channel data arrays for fast single-pass RMS calculation
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < numberOfChannels; ch += 1) {
      channels.push(audioBuffer.getChannelData(ch));
    }

    const rmsDbSeries = new Array<number>(windowCount);
    for (let w = 0; w < windowCount; w += 1) {
      const start = w * windowSamples;
      const end = Math.min(length, start + windowSamples);
      const count = end - start;
      let sumSquares = 0;

      for (let i = start; i < end; i += 1) {
        let mono = 0;
        for (let ch = 0; ch < channels.length; ch += 1) {
          mono += channels[ch][i];
        }
        mono /= channels.length;
        sumSquares += mono * mono;
      }

      const rms = Math.sqrt(sumSquares / Math.max(1, count));
      const db = rms > 1e-6 ? 20 * Math.log10(rms) : -100;
      rmsDbSeries[w] = Math.max(-100, Math.min(0, db));
    }

    // Build compact visual waveform peaks normalized to 0..1
    const binCount = Math.min(WAVEFORM_BINS, Math.max(120, Math.ceil(duration * 10)));
    const binSize = Math.max(1, Math.floor(length / binCount));
    const waveformPeaks = new Array<number>(binCount);
    let globalPeak = 0.01;

    for (let b = 0; b < binCount; b += 1) {
      const start = b * binSize;
      const end = Math.min(length, start + binSize);
      // Stride slightly on very long files so UI stays instant on standard laptops
      const stride = Math.max(1, Math.floor((end - start) / 1024));
      let peak = 0;

      for (let i = start; i < end; i += stride) {
        let absMono = 0;
        for (let ch = 0; ch < channels.length; ch += 1) {
          absMono += Math.abs(channels[ch][i]);
        }
        absMono /= channels.length;
        if (absMono > peak) peak = absMono;
      }

      waveformPeaks[b] = peak;
      if (peak > globalPeak) globalPeak = peak;
    }

    for (let b = 0; b < binCount; b += 1) {
      waveformPeaks[b] = clamp(waveformPeaks[b] / globalPeak, 0, 1);
    }

    return {
      assetId,
      durationSec: duration,
      windowSec: WINDOW_SEC,
      rmsDbSeries,
      waveformPeaks,
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

/**
 * Pure deterministic silence cutter operating on precomputed 20ms RMS dB windows.
 * Changing sliders recalculates immediately without re-decoding audio.
 */
export function detectActiveSegments(
  analysis: DecodedAudioAnalysis,
  config: SilenceConfig,
): SilenceDetectionResult {
  const { rmsDbSeries, windowSec, durationSec } = analysis;
  const { thresholdDb, minSilenceSec, paddingSec } = config;

  if (rmsDbSeries.length === 0 || durationSec <= 0) {
    return {
      keepSegments: [],
      removedSilenceCount: 0,
      originalDurationSec: durationSec,
      keptDurationSec: 0,
      savedSec: 0,
    };
  }

  // 1. Identify raw active speech regions above thresholdDb
  const rawActive: ActiveSegment[] = [];
  let inActive = false;
  let activeStart = 0;

  for (let i = 0; i < rmsDbSeries.length; i += 1) {
    const isLoud = rmsDbSeries[i] >= thresholdDb;
    const t = i * windowSec;

    if (isLoud && !inActive) {
      inActive = true;
      activeStart = t;
    } else if (!isLoud && inActive) {
      inActive = false;
      rawActive.push({
        startSec: activeStart,
        endSec: Math.min(durationSec, t),
      });
    }
  }

  if (inActive) {
    rawActive.push({
      startSec: activeStart,
      endSec: durationSec,
    });
  }

  if (rawActive.length === 0) {
    return {
      keepSegments: [],
      removedSilenceCount: 1,
      originalDurationSec: roundTime(durationSec),
      keptDurationSec: 0,
      savedSec: roundTime(durationSec),
    };
  }

  // 2. Bridge gaps shorter than minSilenceSec (keep natural quick pauses between words)
  const bridged: ActiveSegment[] = [{ ...rawActive[0] }];
  for (let i = 1; i < rawActive.length; i += 1) {
    const prev = bridged[bridged.length - 1];
    const curr = rawActive[i];
    const gap = curr.startSec - prev.endSec;

    if (gap < minSilenceSec) {
      prev.endSec = curr.endSec;
    } else {
      bridged.push({ ...curr });
    }
  }

  // 3. Apply paddingSec to preserve consonant attack/decay and merge overlaps
  const padded: ActiveSegment[] = bridged.map((seg) => ({
    startSec: clamp(seg.startSec - paddingSec, 0, durationSec),
    endSec: clamp(seg.endSec + paddingSec, 0, durationSec),
  }));

  const merged: ActiveSegment[] = [];
  for (const seg of padded) {
    if (merged.length === 0) {
      merged.push({ ...seg });
      continue;
    }
    const prev = merged[merged.length - 1];
    if (seg.startSec <= prev.endSec + 0.02) {
      prev.endSec = Math.max(prev.endSec, seg.endSec);
    } else {
      merged.push({ ...seg });
    }
  }

  // 4. Filter out tiny noise clicks shorter than MIN_KEEP_CLIP_SEC
  const keepSegments = merged
    .map((seg) => ({
      startSec: roundTime(seg.startSec),
      endSec: roundTime(seg.endSec),
    }))
    .filter((seg) => seg.endSec - seg.startSec >= MIN_KEEP_CLIP_SEC);

  const keptDurationSec = roundTime(
    keepSegments.reduce((acc, s) => acc + (s.endSec - s.startSec), 0),
  );

  // Count how many silence gaps were actually removed (leading, internal, trailing)
  let removedSilenceCount = 0;
  if (keepSegments.length > 0) {
    if (keepSegments[0].startSec > 0.05) removedSilenceCount += 1;
    for (let i = 1; i < keepSegments.length; i += 1) {
      if (keepSegments[i].startSec - keepSegments[i - 1].endSec > 0.05) {
        removedSilenceCount += 1;
      }
    }
    if (durationSec - keepSegments[keepSegments.length - 1].endSec > 0.05) {
      removedSilenceCount += 1;
    }
  }

  return {
    keepSegments,
    removedSilenceCount,
    originalDurationSec: roundTime(durationSec),
    keptDurationSec,
    savedSec: roundTime(Math.max(0, durationSec - keptDurationSec)),
  };
}
