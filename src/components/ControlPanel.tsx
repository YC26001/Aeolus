import { SCALES } from '../core/constants/scales';
import { NEARNESS_VAR, REACH_SLIDER_ID, VOLUME_SLIDER_ID, type AeolusSettings } from '../hooks/useAeolus';
import { GESTURE_PROGRESS_VAR } from '../ui/GesturePointerBridge';

interface ControlPanelProps {
  settings: AeolusSettings;
}

const VOLUME_STEP = 0.01;
const PERCENT = 100;
const RING_RADIUS = 25;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** 手勢懸停時的高亮（由 GesturePointerBridge 加上 data-gesture-hover）。 */
const GESTURE_HOVER = 'data-[gesture-hover]:ring-2 data-[gesture-hover]:ring-sky-300/80';

/**
 * 撥弦距離：滑桿與即時距離條使用相同方向（左近右遠）。
 * 距離條上的白點 = 目前最靠近鏡頭的手，藍色區域 = 可撥弦範圍；
 * 白點落在藍色區域內時，食指劃過琴弦才會發聲。
 * 白點位置由 hook 每幀寫入 CSS 變數，不經 React 重繪。
 */
const ReachControl = ({ settings }: ControlPanelProps) => {
  const reach = settings.pluckReach;
  const unlimited = reach >= 1;

  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-3">
        <span className="w-10 shrink-0 text-xs uppercase tracking-widest text-slate-400">距離</span>
        <span className="text-xs text-slate-500">近</span>
        <input
          type="range"
          min={0}
          max={1}
          step={VOLUME_STEP}
          value={reach}
          onChange={(event) => settings.setPluckReach(Number(event.target.value))}
          data-gesture="slider"
          data-gesture-slider={REACH_SLIDER_ID}
          className={`h-11 w-full rounded-full accent-sky-400 ${GESTURE_HOVER}`}
          aria-label="撥弦距離"
        />
        <span className="text-xs text-slate-500">遠</span>
        <span className="w-10 text-right text-xs tabular-nums text-slate-300">
          {unlimited ? '不限' : `${Math.round(reach * PERCENT)}%`}
        </span>
      </label>

      <div className="flex items-center gap-3">
        <span className="w-10 shrink-0 text-xs text-slate-500">手</span>
        <div
          ref={settings.nearnessMeterRef}
          data-empty=""
          className="group relative h-2 flex-1 rounded-full bg-white/10"
          aria-hidden="true"
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-sky-400/35"
            style={{ width: `${reach * PERCENT}%` }}
          />
          {!unlimited && (
            <div
              className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-sky-300"
              style={{ left: `${reach * PERCENT}%` }}
            />
          )}
          <div
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)] transition-opacity group-data-[empty]:opacity-0"
            style={{ left: `calc((1 - var(${NEARNESS_VAR}, 0)) * 100%)` }}
          />
        </div>
        <span className="w-10 text-right text-xs text-slate-500" />
      </div>
    </div>
  );
};

const PanelControls = ({ settings }: ControlPanelProps) => (
  <div className="flex flex-col gap-5">
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-xs uppercase tracking-widest text-slate-400">新琴弦音階</legend>
      <div className="grid grid-cols-3 gap-1 rounded-full border border-white/10 bg-white/5 p-1">
        {SCALES.map((scale) => {
          const active = scale.id === settings.scaleId;
          return (
            <button
              key={scale.id}
              type="button"
              data-gesture="press"
              onClick={() => settings.setScaleId(scale.id)}
              aria-pressed={active}
              className={`min-h-11 rounded-full px-3 text-sm whitespace-nowrap transition ${GESTURE_HOVER} ${
                active
                  ? 'bg-sky-400/20 text-sky-100 shadow-[0_0_16px_-2px_rgba(56,189,248,0.7)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {scale.label}
            </button>
          );
        })}
      </div>
    </fieldset>

    <label className="flex items-center gap-3">
      <span className="w-10 shrink-0 text-xs uppercase tracking-widest text-slate-400">音量</span>
      <input
        type="range"
        min={0}
        max={1}
        step={VOLUME_STEP}
        value={settings.volume}
        onChange={(event) => settings.setVolume(Number(event.target.value))}
        data-gesture="slider"
        data-gesture-slider={VOLUME_SLIDER_ID}
        className={`h-11 w-full rounded-full accent-sky-400 ${GESTURE_HOVER}`}
        aria-label="主音量"
      />
      <span className="w-10 text-right text-xs tabular-nums text-slate-300">
        {Math.round(settings.volume * PERCENT)}%
      </span>
    </label>

    <ReachControl settings={settings} />

    <div className="flex items-center justify-between gap-3">
      <div className="flex min-h-11 items-center gap-3">
        <span className="text-xs uppercase tracking-widest text-slate-400">顯示骨架</span>
        <button
          type="button"
          role="switch"
          data-gesture="press"
          aria-checked={settings.showSkeleton}
          aria-label="顯示骨架"
          onClick={() => settings.setShowSkeleton(!settings.showSkeleton)}
          className={`relative h-8 w-14 rounded-full border transition ${GESTURE_HOVER} ${
            settings.showSkeleton
              ? 'border-violet-300/50 bg-violet-400/30 shadow-[0_0_14px_-2px_rgba(167,139,250,0.8)]'
              : 'border-white/15 bg-white/5'
          }`}
        >
          <span
            className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-white transition-all ${
              settings.showSkeleton ? 'left-7' : 'left-1'
            }`}
          />
        </button>
      </div>

      <button
        type="button"
        data-gesture="press"
        onClick={settings.clearStrings}
        disabled={settings.stringCount === 0}
        className={`min-h-11 rounded-full border border-rose-300/30 bg-rose-400/10 px-4 text-sm whitespace-nowrap text-rose-100 transition hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-transparent disabled:text-slate-500 ${GESTURE_HOVER}`}
      >
        清除全部琴弦（{settings.stringCount}）
      </button>
    </div>

    <p className="text-center text-xs leading-relaxed text-slate-500">
      捏合即點擊，捏住音量條可拖動，捏合空白處關閉
    </p>
  </div>
);

const GearIcon = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
    <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </svg>
);

/** 停留進度環：stroke-dashoffset 直接讀取 bridge 寫入的 CSS 變數，不經 React 重繪。 */
const DwellRing = () => (
  <svg viewBox="0 0 56 56" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
    <circle
      cx="28"
      cy="28"
      r={RING_RADIUS}
      fill="none"
      stroke="rgb(125 211 252)"
      strokeWidth={3}
      strokeLinecap="round"
      style={{
        strokeDasharray: RING_CIRCUMFERENCE,
        strokeDashoffset: `calc(${RING_CIRCUMFERENCE}px * (1 - var(${GESTURE_PROGRESS_VAR}, 0)))`,
      }}
    />
  </svg>
);

/**
 * 控制面板（手機與桌機一致）：
 * 右下角設定按鈕（點擊或食指停留 2 秒開關），展開為半透明面板。
 * 手機為貼底抽屜，桌機為置中浮動卡片。
 */
export const ControlPanel = ({ settings }: ControlPanelProps) => {
  const { isPanelOpen, setPanelOpen } = settings;

  return (
    <>
      <div
        data-gesture={isPanelOpen ? 'press' : undefined}
        data-gesture-snap="false"
        className={`absolute inset-0 z-30 bg-black/30 transition-opacity ${
          isPanelOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={() => setPanelOpen(false)}
        aria-hidden="true"
      />

      <section
        aria-label="演奏設定"
        aria-hidden={!isPanelOpen}
        className={`absolute inset-x-0 bottom-0 z-30 rounded-t-3xl border-t border-white/10 bg-slate-950/80 px-5 pt-3 pb-[max(5.5rem,calc(env(safe-area-inset-bottom)+5rem))] backdrop-blur-xl transition-all duration-300 ease-out md:inset-x-auto md:bottom-8 md:left-1/2 md:w-[34rem] md:-translate-x-1/2 md:rounded-3xl md:border md:px-7 md:pt-5 md:pb-6 md:shadow-[0_8px_40px_-8px_rgba(56,189,248,0.35)] ${
          isPanelOpen
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-[calc(100%+2rem)] opacity-0'
        }`}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20 md:hidden" />
        <PanelControls settings={settings} />
      </section>

      {/* 設定按鈕：56x56（大於 44x44 最小觸控尺寸），支援食指停留觸發 */}
      <button
        type="button"
        data-gesture="dwell"
        onClick={() => setPanelOpen(!isPanelOpen)}
        aria-label={isPanelOpen ? '關閉設定' : '開啟設定'}
        aria-expanded={isPanelOpen}
        className={`absolute right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-slate-950/60 text-sky-100 shadow-[0_0_24px_-4px_rgba(56,189,248,0.6)] backdrop-blur-xl transition active:scale-95 md:right-8 md:bottom-8 md:h-16 md:w-16 ${GESTURE_HOVER}`}
      >
        <DwellRing />
        <GearIcon />
      </button>
    </>
  );
};
