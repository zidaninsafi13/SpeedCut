/**
 * Decodes video/audio URL in browser via Web Audio API, downsamples to 16kHz mono PCM,
 * and encodes a compact Base64 WAV string suitable for fast transcription upload.
 */
export async function extractCompactWavBase64(
  url: string,
  maxDurationSec = 120,
): Promise<{ audioBase64: string; mimeType: string; durationSec: number; truncated: boolean }> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Gagal membaca file video untuk transkrip.');
  }

  const arrayBuffer = await response.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Browser tidak mendukung Web Audio API.');
  }

  const decodeCtx = new AudioCtx();
  let sourceBuffer: AudioBuffer;
  try {
    sourceBuffer = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    throw new Error('Video tidak memiliki track suara yang dapat ditranskripsi.');
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const targetSampleRate = 16000;
  const fullDuration = sourceBuffer.duration;
  const truncated = fullDuration > maxDurationSec;
  const effectiveDuration = Math.min(fullDuration, maxDurationSec);
  const frameCount = Math.max(1, Math.floor(effectiveDuration * targetSampleRate));

  const offlineCtx = new OfflineAudioContext(1, frameCount, targetSampleRate);
  const src = offlineCtx.createBufferSource();
  src.buffer = sourceBuffer;
  src.connect(offlineCtx.destination);
  src.start(0, 0, effectiveDuration);

  const rendered = await offlineCtx.startRendering();
  const channelData = rendered.getChannelData(0);

  const wavBytes = encodePcm16Wav(channelData, targetSampleRate);
  const audioBase64 = uint8ArrayToBase64(wavBytes);

  return {
    audioBase64,
    mimeType: 'audio/wav',
    durationSec: effectiveDuration,
    truncated,
  };
}

function encodePcm16Wav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}
