import type { MediaAsset, SfxEvent, SfxKind } from '../types/project';

let sharedCtx: AudioContext | null = null;
const customBufferCache = new Map<string, AudioBuffer>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function dbToGain(db: number): number {
  return Math.pow(10, Math.max(-60, Math.min(6, db)) / 20);
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function playSynthSfx(kind: Exclude<SfxKind, 'custom'>, volumeDb = -14): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const baseGain = dbToGain(volumeDb);

  if (kind === 'whoosh') {
    const dur = 0.34;
    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, dur);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.4, now);
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(340, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(baseGain * 1.4, now + dur * 0.42);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);
    return;
  }

  if (kind === 'pop') {
    const dur = 0.14;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(150, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(baseGain * 1.2, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    return;
  }

  if (kind === 'click') {
    const dur = 0.045;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1800, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(baseGain * 1.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
    return;
  }

  if (kind === 'riser') {
    const dur = 0.85;
    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, dur);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(180, now);
    filter.frequency.exponentialRampToValueAtTime(4200, now + dur);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + dur);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.exponentialRampToValueAtTime(baseGain * 0.9, now + dur * 0.88);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.exponentialRampToValueAtTime(baseGain * 0.25, now + dur * 0.88);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);

    noise.start(now);
    osc.start(now);
    noise.stop(now + dur + 0.02);
    osc.stop(now + dur + 0.02);
  }
}

export async function playCustomSfxAsset(url: string, volumeDb = -14): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx) return;

  let buffer = customBufferCache.get(url);
  if (!buffer) {
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    buffer = await ctx.decodeAudioData(arr);
    customBufferCache.set(url, buffer);
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.value = dbToGain(volumeDb);

  source.connect(gain);
  gain.connect(ctx.destination);
  source.start();
}

export function playSfxEvent(event: SfxEvent, assets: MediaAsset[], masterMuted = false, masterVolume = 1): void {
  if (masterMuted || masterVolume <= 0) return;
  const masterDbOffset = 20 * Math.log10(Math.max(0.01, masterVolume));
  const finalDb = event.volumeDb + masterDbOffset;

  if (event.kind === 'custom' && event.customAssetId) {
    const asset = assets.find((a) => a.id === event.customAssetId);
    if (asset) {
      void playCustomSfxAsset(asset.url, finalDb).catch(() => {});
    }
    return;
  }

  if (event.kind !== 'custom') {
    playSynthSfx(event.kind, finalDb);
  }
}

export const BUILTIN_SFX_OPTIONS: { kind: Exclude<SfxKind, 'custom'>; label: string; durationSec: number }[] = [
  { kind: 'whoosh', label: 'Whoosh', durationSec: 0.35 },
  { kind: 'pop', label: 'Pop', durationSec: 0.16 },
  { kind: 'click', label: 'Click', durationSec: 0.12 },
  { kind: 'riser', label: 'Riser', durationSec: 0.85 },
];
