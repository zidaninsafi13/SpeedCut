import type { EditorProject } from '../types/project';

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const seconds = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrtContent(project: EditorProject): string {
  const sorted = [...project.captions.segments].sort((a, b) => a.startSec - b.startSec);
  if (sorted.length === 0) {
    return '';
  }

  return sorted
    .map((seg, idx) => {
      return [
        String(idx + 1),
        `${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}`,
        seg.text.trim(),
      ].join('\n');
    })
    .join('\n\n') + '\n';
}

export function serializeProjectJson(project: EditorProject): string {
  return JSON.stringify(project, null, 2);
}

export function parseProjectJson(raw: string): EditorProject {
  const parsed = JSON.parse(raw) as Partial<EditorProject>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.mainTrack) || !parsed.captions) {
    throw new Error('Struktur file project.json tidak valid.');
  }
  return parsed as EditorProject;
}
