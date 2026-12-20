import type { CaptionPresetId, CaptionSegment } from '../types/project';
import { isWordActive } from '../presets/captions';

export function CaptionOverlay({
  segments,
  preset,
  accentColor,
  fontSizePx,
  yPositionPercent,
  currentTimeSec,
  containerWidth,
}: {
  segments: CaptionSegment[];
  preset: CaptionPresetId;
  accentColor: string;
  fontSizePx: number;
  yPositionPercent: number;
  currentTimeSec: number;
  containerWidth: number;
}) {
  const activeSeg = segments.find(
    (s) => currentTimeSec >= s.startSec && currentTimeSec < s.endSec,
  );
  if (!activeSeg) return null;

  // Scale font smoothly relative to preview container width so 9:16 & 16:9 feel proportional
  const scaledSize = Math.max(12, Math.round(fontSizePx * (containerWidth / 420)));
  const words =
    activeSeg.words.length > 0
      ? activeSeg.words
      : activeSeg.text
          .split(/\s+/)
          .filter(Boolean)
          .map((word) => ({
            word,
            startSec: activeSeg.startSec,
            endSec: activeSeg.endSec,
          }));

  const wrapperStyle: React.CSSProperties = {
    top: `${yPositionPercent}%`,
    transform: 'translateY(-50%)',
  };

  if (preset === 'viral-pop') {
    return (
      <div
        style={wrapperStyle}
        className="absolute inset-x-[6%] pointer-events-none flex justify-center z-20"
      >
        <p
          style={{ fontSize: `${scaledSize}px` }}
          className="text-center font-extrabold uppercase leading-[1.12] tracking-tight flex flex-wrap justify-center gap-x-[0.26em] gap-y-[0.06em] sc-anim-zoom-in"
        >
          {words.map((w, idx) => {
            const active = isWordActive(w, currentTimeSec);
            return (
              <span
                key={`${activeSeg.id}_${idx}`}
                style={{
                  color: active ? accentColor : '#FFFFFF',
                  transform: active ? 'scale(1.14)' : 'scale(1)',
                }}
                className="inline-block sc-text-stroke transition-transform duration-100 ease-out"
              >
                {w.word}
              </span>
            );
          })}
        </p>
      </div>
    );
  }

  if (preset === 'magazine-serif') {
    return (
      <div
        style={wrapperStyle}
        className="absolute inset-x-[8%] pointer-events-none flex justify-center z-20"
      >
        <p
          style={{ fontSize: `${Math.round(scaledSize * 0.9)}px` }}
          className="font-editorial text-center leading-[1.28] px-4 py-2 rounded-md bg-black/50 backdrop-blur-[2px] sc-anim-fade"
        >
          {words.map((w, idx) => {
            const active = isWordActive(w, currentTimeSec);
            return (
              <span
                key={`${activeSeg.id}_${idx}`}
                style={{ color: active ? accentColor : 'rgba(255,255,255,0.92)' }}
                className="inline-block mr-[0.28em] last:mr-0 italic transition-colors duration-150"
              >
                {w.word}
              </span>
            );
          })}
        </p>
      </div>
    );
  }

  if (preset === 'minimal-clean') {
    return (
      <div
        style={wrapperStyle}
        className="absolute inset-x-[8%] pointer-events-none flex justify-center z-20"
      >
        <p
          style={{
            fontSize: `${Math.round(scaledSize * 0.8)}px`,
            textShadow: '0 2px 10px rgba(0,0,0,0.85)',
          }}
          className="text-center font-semibold leading-[1.25] tracking-[-0.01em] sc-anim-fade"
        >
          {words.map((w, idx) => {
            const active = isWordActive(w, currentTimeSec);
            return (
              <span
                key={`${activeSeg.id}_${idx}`}
                style={{ color: active ? accentColor : '#F8FAFC' }}
                className="inline-block mr-[0.26em] last:mr-0 transition-colors duration-100"
              >
                {w.word}
              </span>
            );
          })}
        </p>
      </div>
    );
  }

  if (preset === 'neon-glow') {
    return (
      <div
        style={wrapperStyle}
        className="absolute inset-x-[6%] pointer-events-none flex justify-center z-20"
      >
        <p
          style={{ fontSize: `${Math.round(scaledSize * 0.94)}px` }}
          className="text-center font-extrabold uppercase tracking-wide leading-[1.15] flex flex-wrap justify-center gap-x-[0.28em] sc-anim-fade"
        >
          {words.map((w, idx) => {
            const active = isWordActive(w, currentTimeSec);
            return (
              <span
                key={`${activeSeg.id}_${idx}`}
                style={{
                  color: active ? '#FFFFFF' : 'rgba(255,255,255,0.72)',
                  textShadow: active
                    ? `0 0 8px ${accentColor}, 0 0 18px ${accentColor}, 0 2px 6px rgba(0,0,0,0.85)`
                    : '0 2px 6px rgba(0,0,0,0.8)',
                  transform: active ? 'scale(1.08)' : 'scale(1)',
                }}
                className="inline-block transition-all duration-100"
              >
                {w.word}
              </span>
            );
          })}
        </p>
      </div>
    );
  }

  // box-highlight
  return (
    <div
      style={wrapperStyle}
      className="absolute inset-x-[6%] pointer-events-none flex justify-center z-20"
    >
      <p
        style={{ fontSize: `${Math.round(scaledSize * 0.86)}px` }}
        className="text-center font-bold leading-[1.32] flex flex-wrap justify-center items-center gap-x-[0.18em] gap-y-[0.14em] sc-anim-fade"
      >
        {words.map((w, idx) => {
          const active = isWordActive(w, currentTimeSec);
          return (
            <span
              key={`${activeSeg.id}_${idx}`}
              style={{
                backgroundColor: active ? accentColor : 'rgba(11, 13, 16, 0.72)',
                color: active ? '#0B0D10' : '#F8FAFC',
              }}
              className="inline-block px-[0.28em] py-[0.06em] rounded-[4px] transition-colors duration-100"
            >
              {w.word}
            </span>
          );
        })}
      </p>
    </div>
  );
}
