export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36).slice(-4);
  return `${prefix}_${stamp}${rand}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundTime(sec: number): number {
  return Math.round(sec * 1000) / 1000;
}

export function formatTimecode(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const secs = Math.floor(rem);
  const cs = Math.floor((rem - secs) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatRulerTime(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const frac = safe - Math.floor(safe);
  if (frac > 0.05) {
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${Math.round(frac * 10)}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationShort(sec: number): string {
  const safe = Math.max(0, sec);
  if (safe < 60) {
    return `${safe.toFixed(1)}s`;
  }
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toFixed(0).padStart(2, '0');
  return `${mins}m ${secs}s`;
}
