import { getProjectDuration } from '../store/useEditorStore';
import type { AspectRatio, EditorProject, MotionOverlay } from '../types/project';

function getQuickRenderSize(ratio: AspectRatio): { width: number; height: number } {
  switch (ratio) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '1:1':
      return { width: 720, height: 720 };
    case '4:5':
      return { width: 720, height: 900 };
    case '9:16':
    default:
      return { width: 720, height: 1280 };
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawMotionOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: MotionOverlay,
  width: number,
  height: number,
  localTime: number,
) {
  const accent = overlay.props.accentColor || '#F59E0B';
  const title = overlay.props.title || '';
  const subtitle = overlay.props.subtitle || '';
  const pos = overlay.props.position || (overlay.type === 'notification-banner' ? 'top' : overlay.type === 'lower-third' ? 'bottom' : 'center');

  const centerY = pos === 'top' ? height * 0.14 : pos === 'bottom' ? height * 0.8 : height * 0.48;

  ctx.save();
  if (overlay.type === 'notification-banner') {
    const bw = width * 0.84;
    const bh = Math.max(76, height * 0.085);
    const bx = (width - bw) / 2;
    const by = centerY - bh / 2;
    drawRoundedRect(ctx, bx, by, bw, bh, 16);
    ctx.fillStyle = 'rgba(15, 18, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.stroke();

    drawRoundedRect(ctx, bx + 16, by + bh / 2 - 20, 40, 40, 10);
    ctx.fillStyle = accent;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(width * 0.028)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(title, bx + 70, by + 16, bw - 90);

    if (subtitle) {
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.font = `400 ${Math.round(width * 0.022)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(subtitle, bx + 70, by + 44, bw - 90);
    }
  } else if (overlay.type === 'typing-text') {
    const chars = Math.min(title.length, Math.max(1, Math.floor(localTime * 16)));
    const visible = title.slice(0, chars);
    ctx.font = `700 ${Math.round(width * 0.04)}px "JetBrains Mono", monospace`;
    const tw = Math.min(width * 0.84, ctx.measureText(visible).width + 52);
    const th = 72;
    drawRoundedRect(ctx, (width - tw) / 2, centerY - th / 2, tw, th, 12);
    ctx.fillStyle = 'rgba(11, 13, 16, 0.86)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(visible, width / 2, centerY);
  } else if (overlay.type === 'keyword-callout') {
    const bw = width * 0.82;
    const bh = subtitle ? 116 : 86;
    drawRoundedRect(ctx, (width - bw) / 2, centerY - bh / 2, bw, bh, 16);
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (subtitle) {
      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.round(width * 0.022)}px "JetBrains Mono", monospace`;
      ctx.fillText(subtitle.toUpperCase(), width / 2, centerY - 22, bw - 32);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(width * 0.056)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(title, width / 2, subtitle ? centerY + 14 : centerY, bw - 32);
  } else {
    // lower-third
    const bw = width * 0.68;
    const bh = 74;
    const bx = width * 0.06;
    const by = height * 0.78;
    drawRoundedRect(ctx, bx, by, bw, bh, 12);
    ctx.fillStyle = 'rgba(11, 13, 16, 0.88)';
    ctx.fill();
    drawRoundedRect(ctx, bx + 14, by + 16, 6, bh - 32, 3);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(width * 0.032)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(title, bx + 32, by + 15, bw - 48);
    if (subtitle) {
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.font = `400 ${Math.round(width * 0.022)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(subtitle, bx + 32, by + 44, bw - 48);
    }
  }
  ctx.restore();
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  currentTimeSec: number,
  width: number,
  height: number,
) {
  if (!project.captions.enabled) return;
  const seg = project.captions.segments.find(
    (s) => currentTimeSec >= s.startSec && currentTimeSec < s.endSec,
  );
  if (!seg) return;

  const fontSize = Math.max(18, Math.round(project.captions.fontSizePx * (width / 420)));
  const y = (project.captions.yPositionPercent / 100) * height;
  const accent = project.captions.accentColor || '#F59E0B';
  const preset = project.captions.preset;
  const text = preset === 'viral-pop' || preset === 'neon-glow' ? seg.text.toUpperCase() : seg.text;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font =
    preset === 'magazine-serif'
      ? `italic 700 ${fontSize}px "Playfair Display", Georgia, serif`
      : `800 ${fontSize}px "Plus Jakarta Sans", sans-serif`;

  const maxW = width * 0.86;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const lineHeight = fontSize * 1.24;
  const startY = y - ((lines.length - 1) * lineHeight) / 2;

  if (preset === 'box-highlight' || preset === 'magazine-serif') {
    const padX = 18;
    const padY = 10;
    const boxW = Math.min(maxW + padX * 2, Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2);
    const boxH = lines.length * lineHeight + padY * 2;
    drawRoundedRect(ctx, (width - boxW) / 2, y - boxH / 2, boxW, boxH, 10);
    ctx.fillStyle = preset === 'box-highlight' ? accent : 'rgba(0,0,0,0.58)';
    ctx.fill();
  }

  for (let i = 0; i < lines.length; i += 1) {
    const ly = startY + i * lineHeight;
    if (preset === 'viral-pop') {
      ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.14));
      ctx.strokeStyle = '#000000';
      ctx.strokeText(lines[i], width / 2, ly);
      ctx.fillStyle = i === 0 ? accent : '#FFFFFF';
      ctx.fillText(lines[i], width / 2, ly);
    } else if (preset === 'neon-glow') {
      ctx.shadowColor = accent;
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(lines[i], width / 2, ly);
    } else if (preset === 'box-highlight') {
      ctx.fillStyle = '#0B0D10';
      ctx.fillText(lines[i], width / 2, ly);
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(lines[i], width / 2, ly);
    }
  }
  ctx.restore();
}

function drawCoverVideoOrImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  scale = 1,
  contain = true,
) {
  if (!srcW || !srcH) return;
  const srcRatio = srcW / srcH;
  const dstRatio = canvasW / canvasH;

  let drawW = canvasW;
  let drawH = canvasH;

  if (contain) {
    if (srcRatio > dstRatio) {
      drawW = canvasW;
      drawH = canvasW / srcRatio;
    } else {
      drawH = canvasH;
      drawW = canvasH * srcRatio;
    }
  } else {
    if (srcRatio > dstRatio) {
      drawH = canvasH;
      drawW = canvasH * srcRatio;
    } else {
      drawW = canvasW;
      drawH = canvasW / srcRatio;
    }
  }

  drawW *= scale;
  drawH *= scale;
  ctx.drawImage(source, (canvasW - drawW) / 2, (canvasH - drawH) / 2, drawW, drawH);
}

/**
 * Renders the timeline to a downloadable .webm Blob using Canvas + MediaRecorder.
 * Recommended for short clips (<= 60 seconds).
 */
export async function renderQuickWebm(
  project: EditorProject,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Browser ini tidak mendukung perekaman MediaRecorder WebM.');
  }

  const totalDuration = getProjectDuration(project);
  if (totalDuration <= 0) {
    throw new Error('Timeline masih kosong. Unggah video utama terlebih dahulu.');
  }

  const { width, height } = getQuickRenderSize(project.aspectRatio);
  const fps = Math.min(30, Math.max(15, project.fps || 30));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal membuat konteks Canvas 2D.');
  }

  // Preload main video element & image B-Roll assets
  const mainVideo = document.createElement('video');
  mainVideo.muted = false;
  mainVideo.playsInline = true;
  mainVideo.preload = 'auto';

  const firstMain = project.mainTrack[0];
  const mainAsset = firstMain ? project.assets.find((a) => a.id === firstMain.assetId) : null;
  if (mainAsset) {
    mainVideo.src = mainAsset.url;
    await new Promise<void>((resolve) => {
      mainVideo.onloadedmetadata = () => resolve();
      mainVideo.onerror = () => resolve();
      window.setTimeout(resolve, 2500);
    });
  }

  const imageMap = new Map<string, HTMLImageElement>();
  for (const b of project.brollTrack) {
    if (!b.assetId) continue;
    const asset = project.assets.find((a) => a.id === b.assetId);
    if (asset?.type === 'image') {
      const img = new Image();
      img.src = asset.url;
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
      imageMap.set(asset.id, img);
    }
  }

  const stream = canvas.captureStream(fps);
  // Best-effort capture audio track from main video when supported
  const videoWithCapture = mainVideo as HTMLVideoElement & {
    captureStream?: () => MediaStream;
    mozCaptureStream?: () => MediaStream;
  };
  try {
    const mediaStream = videoWithCapture.captureStream?.() ?? videoWithCapture.mozCaptureStream?.();
    mediaStream?.getAudioTracks().forEach((track) => stream.addTrack(track));
  } catch {
    // Proceed with video-only stream cleanly
  }

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType: chosenMime,
    videoBitsPerSecond: 2_800_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const renderDone = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      mainVideo.pause();
      if (signal?.aborted) {
        reject(new Error('Render WebM dibatalkan.'));
        return;
      }
      resolve(new Blob(chunks, { type: chosenMime }));
    };
    recorder.onerror = () => reject(new Error('Terjadi kesalahan saat merekam WebM.'));
  });

  recorder.start(200);
  const startWall = performance.now();
  let lastClipId: string | null = null;

  await new Promise<void>((resolveLoop) => {
    const step = () => {
      if (signal?.aborted) {
        recorder.stop();
        resolveLoop();
        return;
      }

      const elapsedSec = (performance.now() - startWall) / 1000;
      const t = Math.min(totalDuration, elapsedSec);
      onProgress(Math.min(100, Math.round((t / totalDuration) * 100)));

      // Clear background
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);

      // Draw active main video clip
      const activeClip = project.mainTrack.find(
        (c) => t >= c.timelineStartSec && t < c.timelineEndSec,
      );
      if (activeClip && mainAsset) {
        const srcTime = activeClip.sourceStartSec + (t - activeClip.timelineStartSec);
        if (lastClipId !== activeClip.id || Math.abs(mainVideo.currentTime - srcTime) > 0.22) {
          lastClipId = activeClip.id;
          if (mainVideo.readyState >= 1) {
            try {
              mainVideo.currentTime = Math.min(mainAsset.durationSec - 0.02, srcTime);
            } catch {
              // ignore seek race
            }
          }
        }
        if (mainVideo.paused) void mainVideo.play().catch(() => {});
        if (mainVideo.readyState >= 2) {
          drawCoverVideoOrImage(
            ctx,
            mainVideo,
            mainVideo.videoWidth,
            mainVideo.videoHeight,
            width,
            height,
            activeClip.scale || 1,
            true,
          );
        }
      } else if (!mainVideo.paused) {
        mainVideo.pause();
      }

      // Draw active B-Roll overlay (image or keyword frame)
      const activeBroll = project.brollTrack.find(
        (b) => t >= b.timelineStartSec && t < b.timelineEndSec,
      );
      if (activeBroll) {
        ctx.save();
        ctx.globalAlpha = activeBroll.opacity;
        const img = activeBroll.assetId ? imageMap.get(activeBroll.assetId) : undefined;
        if (img) {
          drawCoverVideoOrImage(
            ctx,
            img,
            img.naturalWidth,
            img.naturalHeight,
            width,
            height,
            1,
            false,
          );
        } else {
          drawRoundedRect(ctx, width * 0.14, height * 0.44, width * 0.72, 82, 12);
          ctx.fillStyle = 'rgba(11, 13, 16, 0.85)';
          ctx.fill();
          ctx.fillStyle = '#2DD4BF';
          ctx.font = `700 ${Math.round(width * 0.03)}px "Plus Jakarta Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(activeBroll.keyword, width / 2, height * 0.44 + 41);
        }
        ctx.restore();
      }

      // Draw active Motion Overlays
      for (const m of project.motionTrack) {
        if (t >= m.timelineStartSec && t < m.timelineEndSec) {
          drawMotionOverlay(ctx, m, width, height, Math.max(0, t - m.timelineStartSec));
        }
      }

      // Draw active Caption
      drawCaption(ctx, project, t, width, height);

      if (elapsedSec >= totalDuration) {
        onProgress(100);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
          resolveLoop();
        }, 120);
        return;
      }

      window.setTimeout(step, Math.round(1000 / fps));
    };

    step();
  });

  return renderDone;
}
