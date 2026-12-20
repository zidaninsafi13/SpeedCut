import { getProjectDuration } from '../store/useEditorStore';
import type { EditorProject } from '../types/project';
import { getCanvasResolution, sanitizeFilename } from './download';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toFrames(sec: number, fps: number): number {
  return Math.max(0, Math.round(sec * fps));
}

function makePathUrl(fileName: string): string {
  const safe = encodeURIComponent(fileName).replace(/%20/g, '%20');
  return `file://localhost/${safe}`;
}

/**
 * Generates a Final Cut Pro 7 XML (xmeml v4) sequence compatible with
 * Adobe Premiere Pro and DaVinci Resolve.
 */
export function generatePremiereXml(project: EditorProject): string {
  const fps = Math.max(1, Math.round(project.fps || 30));
  const { width, height } = getCanvasResolution(project.aspectRatio);
  const totalFrames = Math.max(fps, toFrames(getProjectDuration(project), fps));
  const seqName = escapeXml(project.name || 'SpeedCut Sequence');

  const fileIdsDefined = new Set<string>();

  const buildFileNode = (assetId: string, name: string, durationSec: number, isAudioOnly = false) => {
    const fileId = `file-${escapeXml(assetId)}`;
    if (fileIdsDefined.has(fileId)) {
      return `<file id="${fileId}"/>`;
    }
    fileIdsDefined.add(fileId);
    const durFrames = Math.max(1, toFrames(durationSec, fps));
    const mediaXml = isAudioOnly
      ? `<media><audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio></media>`
      : `<media><video><samplecharacteristics><rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate><width>${width}</width><height>${height}</height></samplecharacteristics></video><audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio></media>`;

    return [
      `<file id="${fileId}">`,
      `  <name>${escapeXml(name)}</name>`,
      `  <pathurl>${escapeXml(makePathUrl(name))}</pathurl>`,
      `  <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`,
      `  <duration>${durFrames}</duration>`,
      `  ${mediaXml}`,
      `</file>`,
    ].join('\n');
  };

  const mainClipsXml = project.mainTrack
    .map((clip, idx) => {
      const asset = project.assets.find((a) => a.id === clip.assetId);
      const assetName = asset?.name || `main_video_${idx + 1}.mp4`;
      const assetDur = asset?.durationSec || clip.sourceEndSec;
      const start = toFrames(clip.timelineStartSec, fps);
      const end = Math.max(start + 1, toFrames(clip.timelineEndSec, fps));
      const inFrame = toFrames(clip.sourceStartSec, fps);
      const outFrame = Math.max(inFrame + 1, toFrames(clip.sourceEndSec, fps));
      const scalePct = Math.round((clip.scale || 1) * 100);

      const scaleFilter =
        scalePct !== 100
          ? `<filter>
              <effect>
                <name>Basic Motion</name>
                <effectid>basic</effectid>
                <effectcategory>motion</effectcategory>
                <effecttype>motion</effecttype>
                <mediatype>video</mediatype>
                <parameter authoringApp="PremierePro">
                  <parameterid>scale</parameterid>
                  <name>Scale</name>
                  <value>${scalePct}</value>
                </parameter>
              </effect>
            </filter>`
          : '';

      return `
        <clipitem id="main-clip-${idx + 1}">
          <name>${escapeXml(assetName)}</name>
          <enabled>TRUE</enabled>
          <duration>${Math.max(1, toFrames(assetDur, fps))}</duration>
          <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
          <start>${start}</start>
          <end>${end}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          ${buildFileNode(clip.assetId, assetName, assetDur)}
          ${scaleFilter}
        </clipitem>`;
    })
    .join('\n');

  const brollClipsXml = project.brollTrack
    .map((b, idx) => {
      const asset = b.assetId ? project.assets.find((a) => a.id === b.assetId) : undefined;
      const assetName = asset?.name || `BROLL_${sanitizeFilename(b.keyword)}.mp4`;
      const durSec = Math.max(0.2, b.timelineEndSec - b.timelineStartSec);
      const start = toFrames(b.timelineStartSec, fps);
      const end = Math.max(start + 1, toFrames(b.timelineEndSec, fps));
      return `
        <clipitem id="broll-clip-${idx + 1}">
          <name>${escapeXml(b.keyword || assetName)}</name>
          <enabled>TRUE</enabled>
          <duration>${Math.max(1, toFrames(asset?.durationSec || durSec, fps))}</duration>
          <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
          <start>${start}</start>
          <end>${end}</end>
          <in>0</in>
          <out>${Math.max(1, end - start)}</out>
          ${buildFileNode(asset?.id || `broll-${b.id}`, assetName, asset?.durationSec || durSec)}
        </clipitem>`;
    })
    .join('\n');

  const sfxClipsXml = project.sfxTrack
    .map((fx, idx) => {
      const asset = fx.customAssetId
        ? project.assets.find((a) => a.id === fx.customAssetId)
        : undefined;
      const name = asset?.name || `sfx_${fx.kind}.wav`;
      const start = toFrames(fx.timelineStartSec, fps);
      const end = Math.max(start + 1, toFrames(fx.timelineStartSec + fx.durationSec, fps));
      return `
        <clipitem id="sfx-clip-${idx + 1}">
          <name>${escapeXml(fx.label || name)}</name>
          <enabled>TRUE</enabled>
          <duration>${Math.max(1, end - start)}</duration>
          <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
          <start>${start}</start>
          <end>${end}</end>
          <in>0</in>
          <out>${Math.max(1, end - start)}</out>
          ${buildFileNode(asset?.id || `sfx-${fx.kind}`, name, fx.durationSec, true)}
        </clipitem>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="speedcut-seq-1">
    <name>${seqName}</name>
    <duration>${totalFrames}</duration>
    <rate>
      <timebase>${fps}</timebase>
      <ntsc>FALSE</ntsc>
    </rate>
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <width>${width}</width>
            <height>${height}</height>
            <pixelaspectratio>square</pixelaspectratio>
          </samplecharacteristics>
        </format>
        <track>
          ${mainClipsXml}
        </track>
        <track>
          ${brollClipsXml}
        </track>
      </video>
      <audio>
        <track>
          ${sfxClipsXml}
        </track>
      </audio>
    </media>
  </sequence>
</xmeml>
`;
}
