import { Bell } from 'lucide-react';
import type { MotionComponentType, MotionOverlay } from '../types/project';

export interface MotionPresetMeta {
  type: MotionComponentType;
  label: string;
  description: string;
  defaultDurationSec: number;
  defaultTitle: string;
  defaultSubtitle: string;
  defaultPosition: 'top' | 'center' | 'bottom';
}

export const MOTION_PRESETS: MotionPresetMeta[] = [
  {
    type: 'notification-banner',
    label: 'Notifikasi Pop-up',
    description: 'Banner pesan masuk bergaya mobile di atas layar.',
    defaultDurationSec: 2.8,
    defaultTitle: 'Pesan Baru',
    defaultSubtitle: 'Ini alasan kenapa edit cepat itu penting.',
    defaultPosition: 'top',
  },
  {
    type: 'typing-text',
    label: 'Typing Text',
    description: 'Teks muncul huruf demi huruf dengan kursor.',
    defaultDurationSec: 3.0,
    defaultTitle: 'Fakta penting #1',
    defaultSubtitle: 'Potong jeda diam sebelum mulai edit manual.',
    defaultPosition: 'center',
  },
  {
    type: 'keyword-callout',
    label: 'Keyword Callout',
    description: 'Sorotan kata kunci besar untuk penekanan poin.',
    defaultDurationSec: 2.2,
    defaultTitle: 'HEMAT 80% WAKTU',
    defaultSubtitle: 'PRE-EDIT OTOMATIS',
    defaultPosition: 'center',
  },
  {
    type: 'lower-third',
    label: 'Lower Third',
    description: 'Label nama atau topik minimalis di kiri bawah.',
    defaultDurationSec: 3.2,
    defaultTitle: 'SpeedCut AI',
    defaultSubtitle: 'Ringan & 100% di Browser',
    defaultPosition: 'bottom',
  },
];

function getPositionClass(position?: 'top' | 'center' | 'bottom'): string {
  switch (position) {
    case 'top':
      return 'top-[8%]';
    case 'bottom':
      return 'bottom-[12%]';
    default:
      return 'top-1/2 -translate-y-1/2';
  }
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function NotificationBanner({
  overlay,
  localTimeSec,
  durationSec,
}: {
  overlay: MotionOverlay;
  localTimeSec: number;
  durationSec: number;
}) {
  const enter = clamp01(localTimeSec / 0.28);
  const exit = clamp01((durationSec - localTimeSec) / 0.22);
  const progress = Math.min(easeOutBack(enter), exit > 0 ? 1 : 0);
  const opacity = Math.min(enter * 1.4, exit);
  const translateY = (1 - progress) * -28;
  const accent = overlay.props.accentColor || '#F59E0B';

  return (
    <div
      style={{
        opacity: clamp01(opacity),
        transform: `translateY(${translateY}px) scale(${0.96 + clamp01(progress) * 0.04})`,
      }}
      className={`absolute inset-x-[6%] ${getPositionClass(overlay.props.position ?? 'top')} pointer-events-none flex justify-center`}
    >
      <div className="w-full max-w-[92%] rounded-xl bg-[#0F1218]/90 backdrop-blur-md border border-white/15 shadow-2xl px-3.5 py-2.5 flex items-center gap-3">
        <div
          style={{ backgroundColor: accent }}
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-[#0B0D10]"
        >
          <Bell className="w-4 h-4 stroke-[2.25]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-white truncate">
              {overlay.props.title || 'Notifikasi'}
            </p>
            <span className="text-[10px] text-white/55 shrink-0 font-mono">baru</span>
          </div>
          {overlay.props.subtitle && (
            <p className="text-[11px] text-white/80 leading-snug line-clamp-2 mt-0.5">
              {overlay.props.subtitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function TypingText({
  overlay,
  localTimeSec,
  durationSec,
}: {
  overlay: MotionOverlay;
  localTimeSec: number;
  durationSec: number;
}) {
  const title = overlay.props.title || 'Typing text...';
  const subtitle = overlay.props.subtitle || '';
  const accent = overlay.props.accentColor || '#F59E0B';

  const typeSpan = Math.min(durationSec * 0.68, Math.max(0.6, title.length * 0.055));
  const charCount = Math.min(title.length, Math.floor((localTimeSec / typeSpan) * title.length));
  const visibleTitle = title.slice(0, charCount);
  const showSubtitle = localTimeSec > typeSpan * 0.75;
  const exitOpacity = clamp01((durationSec - localTimeSec) / 0.22);

  return (
    <div
      style={{ opacity: exitOpacity }}
      className={`absolute inset-x-[6%] ${getPositionClass(overlay.props.position ?? 'center')} pointer-events-none flex justify-center`}
    >
      <div className="px-4 py-3 rounded-lg bg-[#0B0D10]/85 backdrop-blur-sm border border-white/12 shadow-xl text-center max-w-[92%]">
        <p className="font-mono font-semibold text-white text-[clamp(14px,3.6cqw,22px)] leading-tight tracking-tight">
          {visibleTitle}
          <span
            style={{ backgroundColor: accent }}
            className="inline-block w-[2px] h-[0.95em] align-middle ml-1 sc-cursor-blink"
          />
        </p>
        {subtitle && showSubtitle && (
          <p className="mt-1.5 text-[11px] text-white/80 leading-snug sc-anim-fade">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}

function KeywordCallout({
  overlay,
  localTimeSec,
  durationSec,
}: {
  overlay: MotionOverlay;
  localTimeSec: number;
  durationSec: number;
}) {
  const enter = clamp01(localTimeSec / 0.22);
  const exit = clamp01((durationSec - localTimeSec) / 0.2);
  const scale = 0.84 + easeOutBack(enter) * 0.16;
  const accent = overlay.props.accentColor || '#F59E0B';

  return (
    <div
      style={{
        opacity: clamp01(Math.min(enter * 1.5, exit)),
        transform: `scale(${scale})`,
      }}
      className={`absolute inset-x-[6%] ${getPositionClass(overlay.props.position ?? 'center')} pointer-events-none flex justify-center`}
    >
      <div className="text-center max-w-[92%] px-4 py-3 rounded-xl bg-black/65 backdrop-blur-sm border border-white/15 shadow-2xl">
        {overlay.props.subtitle && (
          <p
            style={{ color: accent }}
            className="text-[10px] font-mono font-semibold tracking-[0.14em] uppercase mb-1"
          >
            {overlay.props.subtitle}
          </p>
        )}
        <p className="text-[clamp(18px,5.2cqw,32px)] font-extrabold tracking-tight text-white leading-none sc-text-stroke">
          {overlay.props.title || 'KATA KUNCI'}
        </p>
      </div>
    </div>
  );
}

function LowerThird({
  overlay,
  localTimeSec,
  durationSec,
}: {
  overlay: MotionOverlay;
  localTimeSec: number;
  durationSec: number;
}) {
  const enter = clamp01(localTimeSec / 0.28);
  const exit = clamp01((durationSec - localTimeSec) / 0.22);
  const eased = 1 - Math.pow(1 - enter, 3);
  const translateX = (1 - eased) * -28;
  const accent = overlay.props.accentColor || '#F59E0B';

  return (
    <div
      style={{
        opacity: clamp01(Math.min(enter * 1.5, exit)),
        transform: `translateX(${translateX}px)`,
      }}
      className="absolute left-[6%] bottom-[16%] max-w-[82%] pointer-events-none"
    >
      <div className="rounded-lg bg-[#0B0D10]/88 backdrop-blur-md border border-white/15 shadow-xl px-3.5 py-2 flex items-center gap-2.5">
        <span
          style={{ backgroundColor: accent }}
          className="w-1.5 h-8 rounded-full shrink-0"
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-white leading-tight truncate">
            {overlay.props.title || 'Nama / Topik'}
          </p>
          {overlay.props.subtitle && (
            <p className="text-[11px] text-white/75 leading-tight truncate mt-0.5">
              {overlay.props.subtitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function MotionOverlayLayer({
  overlays,
  currentTimeSec,
}: {
  overlays: MotionOverlay[];
  currentTimeSec: number;
}) {
  const active = overlays.filter(
    (m) => currentTimeSec >= m.timelineStartSec && currentTimeSec < m.timelineEndSec,
  );

  if (active.length === 0) return null;

  return (
    <>
      {active.map((overlay) => {
        const localTimeSec = Math.max(0, currentTimeSec - overlay.timelineStartSec);
        const durationSec = Math.max(0.2, overlay.timelineEndSec - overlay.timelineStartSec);

        switch (overlay.type) {
          case 'notification-banner':
            return (
              <NotificationBanner
                key={overlay.id}
                overlay={overlay}
                localTimeSec={localTimeSec}
                durationSec={durationSec}
              />
            );
          case 'typing-text':
            return (
              <TypingText
                key={overlay.id}
                overlay={overlay}
                localTimeSec={localTimeSec}
                durationSec={durationSec}
              />
            );
          case 'keyword-callout':
            return (
              <KeywordCallout
                key={overlay.id}
                overlay={overlay}
                localTimeSec={localTimeSec}
                durationSec={durationSec}
              />
            );
          case 'lower-third':
            return (
              <LowerThird
                key={overlay.id}
                overlay={overlay}
                localTimeSec={localTimeSec}
                durationSec={durationSec}
              />
            );
          default:
            return null;
        }
      })}
    </>
  );
}
