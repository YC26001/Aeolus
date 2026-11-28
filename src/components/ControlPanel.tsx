import { SCALES } from '../core/constants/scales';
import type { AeolusSettings } from '../hooks/useAeolus';

interface ControlPanelProps {
  settings: AeolusSettings;
}

const VOLUME_STEP = 0.01;
const PERCENT = 100;

const PanelControls = ({ settings }: ControlPanelProps) => (
  <div className="flex flex-col gap-5 md:flex-row md:items-center md:gap-8">
    <fieldset className="flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
      <legend className="mb-2 text-xs uppercase tracking-widest text-slate-400 md:sr-only">音階</legend>
      <div className="grid grid-cols-3 gap-1 rounded-full border border-white/10 bg-white/5 p-1">
        {SCALES.map((scale) => {
          const active = scale.id === settings.scaleId;
          return (
            <button
              key={scale.id}
              type="button"
              onClick={() => settings.setScaleId(scale.id)}
              aria-pressed={active}
              className={`min-h-11 rounded-full px-3 text-sm whitespace-nowrap transition ${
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
        className="h-11 w-full accent-sky-400 md:w-36"
        aria-label="主音量"
      />
      <span className="w-10 text-right text-xs tabular-nums text-slate-300">
        {Math.round(settings.volume * PERCENT)}%
      </span>
    </label>

    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
      <span className="text-xs uppercase tracking-widest text-slate-400">顯示骨架</span>
      <button
        type="button"
        role="switch"
        aria-checked={settings.showSkeleton}
        onClick={() => settings.setShowSkeleton(!settings.showSkeleton)}
        className={`relative h-7 w-12 rounded-full border transition ${
          settings.showSkeleton
            ? 'border-violet-300/50 bg-violet-400/30 shadow-[0_0_14px_-2px_rgba(167,139,250,0.8)]'
            : 'border-white/15 bg-white/5'
        }`}
      >
        <span
          className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-white transition-all ${
            settings.showSkeleton ? 'left-6' : 'left-1'
          }`}
        />
      </button>
    </label>

    <button
      type="button"
      onClick={settings.clearStrings}
      disabled={settings.stringCount === 0}
      className="min-h-11 rounded-full border border-rose-300/30 bg-rose-400/10 px-4 text-sm whitespace-nowrap text-rose-100 transition hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-transparent disabled:text-slate-500"
    >
      清除琴弦（{settings.stringCount}）
    </button>
  </div>
);

const GearIcon = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
    <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </svg>
);

/**
 * RWD 控制面板：
 * - 桌機（md 以上）：底部置中的浮動列。
 * - 手機：右下角浮動設定鈕，展開為半透明底部抽屜。
 */
export const ControlPanel = ({ settings }: ControlPanelProps) => {
  const { isPanelOpen, setPanelOpen } = settings;

  return (
    <>
      {/* 桌機浮動列 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-6 z-20 hidden justify-center md:flex">
        <div className="pointer-events-auto rounded-full border border-white/10 bg-slate-950/60 px-6 py-2 shadow-[0_8px_40px_-8px_rgba(56,189,248,0.35)] backdrop-blur-xl">
          <PanelControls settings={settings} />
        </div>
      </div>

      {/* 手機設定按鈕（56x56，大於 44x44 最小觸控尺寸） */}
      <button
        type="button"
        onClick={() => setPanelOpen(!isPanelOpen)}
        aria-label={isPanelOpen ? '關閉設定' : '開啟設定'}
        aria-expanded={isPanelOpen}
        className="absolute right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-slate-950/60 text-sky-100 shadow-[0_0_24px_-4px_rgba(56,189,248,0.6)] backdrop-blur-xl transition active:scale-95 md:hidden"
      >
        <GearIcon />
      </button>

      {/* 手機底部抽屜 */}
      <div
        className={`absolute inset-0 z-30 bg-black/30 transition-opacity md:hidden ${
          isPanelOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={() => setPanelOpen(false)}
        aria-hidden="true"
      />
      <section
        aria-label="演奏設定"
        className={`absolute inset-x-0 bottom-0 z-30 rounded-t-3xl border-t border-white/10 bg-slate-950/75 px-5 pt-3 pb-[max(5.5rem,calc(env(safe-area-inset-bottom)+5rem))] backdrop-blur-xl transition-transform duration-300 ease-out md:hidden ${
          isPanelOpen ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
        <PanelControls settings={settings} />
      </section>
    </>
  );
};
