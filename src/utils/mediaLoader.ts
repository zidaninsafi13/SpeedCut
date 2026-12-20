import type { MediaAsset } from '../types/project';
import { createId } from './time';

export async function loadMediaFile(file: File): Promise<MediaAsset> {
  const url = URL.createObjectURL(file);

  if (file.type.startsWith('image/')) {
    const dims = await readImageDimensions(url);
    return {
      id: createId('asset'),
      name: file.name,
      type: 'image',
      url,
      durationSec: 4,
      width: dims.width,
      height: dims.height,
    };
  }

  if (file.type.startsWith('audio/')) {
    const durationSec = await readMediaDuration(url, 'audio');
    return {
      id: createId('asset'),
      name: file.name,
      type: 'audio',
      url,
      durationSec,
    };
  }

  const videoMeta = await readVideoMetadata(url);
  return {
    id: createId('asset'),
    name: file.name,
    type: 'video',
    url,
    durationSec: videoMeta.durationSec,
    width: videoMeta.width,
    height: videoMeta.height,
  };
}

function readImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Gagal memuat metadata gambar.'));
    img.src = url;
  });
}

function readMediaDuration(url: string, tag: 'audio' | 'video'): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = document.createElement(tag);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      el.removeAttribute('src');
      el.load();
      resolve(duration);
    };
    el.onerror = () => reject(new Error('Format media tidak didukung oleh browser.'));
    el.src = url;
  });
}

function readVideoMetadata(
  url: string,
): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
    };

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      cleanup();
      if (durationSec <= 0) {
        reject(new Error('Durasi video tidak valid atau file rusak.'));
        return;
      }
      resolve({ durationSec, width, height });
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Video gagal dimuat. Pastikan format MP4/WebM/MOV didukung browser.'));
    };

    video.src = url;
  });
}
