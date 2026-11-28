import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SCALES } from '../core/constants/scales';
import {
  DWELL_MS,
  NEARNESS_VAR,
  REACH_SLIDER_ID,
  VOLUME_SLIDER_ID,
  type AeolusSettings,
} from '../hooks/useAeolus';
import type { PwaUpdate, UpdateStatus } from '../pwa/usePwaUpdate';
import { GESTURE_SCROLL_ATTR } from '../ui/GesturePointerBridge';
import { DwellButton, GESTURE_HOVER } from './DwellButton';
import { HelpGuide } from './HelpGuide';

interface ControlPanelProps {
  settings: AeolusSettings;
}

const SLIDER_STEP = 0.01;
const PERCENT = 100;
const MS_PER_SECOND = 1000;

/** 大尺寸、適合手勢點擊的按鈕。 */
const BIG_BUTTON =
  'min-h-16 rounded-2xl border px-4 text-base font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ' +
  GESTURE_HOVER;

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.04] p-4 sm:p-5">
    <h2 className="text-sm tracking-widest text-slate-400">{title}</h2>
    {children}
  </section>
);

const ScaleSection = ({ settings }: ControlPanelProps) => (
  <Section title="新琴弦音階">
    <div className="grid grid-cols-3 gap-2">
      {SCALES.map((scale) => {
        const active = scale.id === settings.scaleId;
        return (
          <button
            key={scale.id}
            type="button"
            data-gesture="press"
            onClick={() => settings.setScaleId(scale.id)}
            aria-pressed={active}
            className={`${BIG_BUTTON} ${
              active
                ? 'border-sky-300/60 bg-sky-400/25 text-sky-50 shadow-[0_0_24px_-4px_rgba(56,189,248,0.8)]'
                : 'border-white/10 bg-white/5 text-slate-300'
            }`}
          >
            {scale.label}
          </button>
        );
      })}
    </div>
  </Section>
);

const VolumeSection = ({ settings }: ControlPanelProps) => (
  <Section title="音量">
    <div className="flex items-center gap-4">
      <input
        type="range"
        min={0}
        max={1}
        step={SLIDER_STEP}
        value={settings.volume}
        onChange={(event) => settings.setVolume(Number(event.target.value))}
        data-gesture="slider"
        data-gesture-slider={VOLUME_SLIDER_ID}
        className={`gesture-range h-16 w-full rounded-2xl ${GESTURE_HOVER}`}
        aria-label="主音量"
      />
      <span className="w-14 text-right text-lg tabular-nums text-slate-200">
        {Math.round(settings.volume * PERCENT)}%
      </span>
    </div>
  </Section>
);

/**
 * 撥弦距離：滑桿與即時距離條同方向（左近右遠）。
 * 距離條白點 = 最靠近鏡頭的手，藍色區域 = 可撥弦範圍。
 * 白點位置由 hook 每幀寫入 CSS 變數，不經 React 重繪。
 */
const ReachSection = ({ settings }: ControlPanelProps) => {
  const reach = settings.pluckReach;
  const unlimited = reach >= 1;

  return (
    <Section title="撥弦距離">
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-500">近</span>
        <input
          type="range"
          min={0}
          max={1}
          step={SLIDER_STEP}
          value={reach}
          onChange={(event) => settings.setPluckReach(Number(event.target.value))}
          data-gesture="slider"
          data-gesture-slider={REACH_SLIDER_ID}
          className={`gesture-range h-16 w-full rounded-2xl ${GESTURE_HOVER}`}
          aria-label="撥弦距離"
        />
        <span className="text-sm text-slate-500">遠</span>
        <span className="w-14 text-right text-lg tabular-nums text-slate-200">
          {unlimited ? '不限' : `${Math.round(reach * PERCENT)}%`}
        </span>
      </div>

      <div
        ref={settings.nearnessMeterRef}
        data-empty=""
        className="group relative mx-1 h-3 rounded-full bg-white/10"
        aria-hidden="true"
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-sky-400/35"
          style={{ width: `${reach * PERCENT}%` }}
        />
        {!unlimited && (
          <div
            className="absolute -inset-y-1.5 w-1 -translate-x-1/2 rounded-full bg-sky-300"
            style={{ left: `${reach * PERCENT}%` }}
          />
        )}
        <div
          className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.8)] transition-opacity group-data-[empty]:opacity-0"
          style={{ left: `calc((1 - var(${NEARNESS_VAR}, 0)) * 100%)` }}
        />
      </div>
      <p className="text-xs text-slate-500">
        白點是目前的手，落在藍色範圍內才會撥響。
        {settings.isCalibrated ? '已使用你的校正。' : '目前為預設範圍（約 10～70 公分）。'}
      </p>

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          data-gesture="press"
          onClick={settings.calibrateNear}
          className={`${BIG_BUTTON} border-white/10 bg-white/5 text-slate-200`}
        >
          設為最近
        </button>
        <button
          type="button"
          data-gesture="press"
          onClick={settings.calibrateFar}
          className={`${BIG_BUTTON} border-white/10 bg-white/5 text-slate-200`}
        >
          設為最遠
        </button>
        <button
          type="button"
          data-gesture="press"
          onClick={settings.resetCalibration}
          className={`${BIG_BUTTON} border-white/10 bg-white/5 text-slate-400`}
        >
          重設
        </button>
      </div>
      <p className="min-h-4 text-xs text-sky-200/80" aria-live="polite">
        {settings.calibrationMessage ?? '把手放在想要的位置，再用同一隻手捏合按鈕。'}
      </p>
    </Section>
  );
};

const DisplaySection = ({ settings }: ControlPanelProps) => (
  <Section title="畫面與琴弦">
    <div className="grid grid-cols-2 gap-2">
      <button
        type="button"
        role="switch"
        data-gesture="press"
        aria-checked={settings.showSkeleton}
        onClick={() => settings.setShowSkeleton(!settings.showSkeleton)}
        className={`${BIG_BUTTON} ${
          settings.showSkeleton
            ? 'border-violet-300/50 bg-violet-400/25 text-violet-50 shadow-[0_0_20px_-4px_rgba(167,139,250,0.8)]'
            : 'border-white/10 bg-white/5 text-slate-300'
        }`}
      >
        骨架：{settings.showSkeleton ? '顯示' : '隱藏'}
      </button>
      <button
        type="button"
        data-gesture="press"
        onClick={settings.clearStrings}
        disabled={settings.stringCount === 0}
        className={`${BIG_BUTTON} border-rose-300/30 bg-rose-400/10 text-rose-100`}
      >
        清除全部琴弦（{settings.stringCount}）
      </button>
    </div>
  </Section>
);

const UPDATE_STATUS_TEXT: Record<UpdateStatus, string> = {
  unsupported: '此環境不支援更新檢查（開發模式或瀏覽器不支援）。',
  idle: '',
  checking: '正在檢查更新…',
  downloading: '發現新版本，正在下載…',
  'up-to-date': '已是最新版本。',
  available: '新版本已下載完成，可以套用。',
  applying: '正在套用更新…',
  error: '檢查更新失敗，請確認網路連線。',
};

const SystemSection = ({ settings, pwa }: ControlPanelProps & { pwa: PwaUpdate }) => {
  const { status } = pwa;
  const canApply = status === 'available';
  const busy = status === 'checking' || status === 'applying';
  const latest = pwa.latestVersion && pwa.latestVersion !== pwa.currentVersion ? pwa.latestVersion : null;

  return (
    <Section title="系統">
      <button
        type="button"
        role="switch"
        data-gesture="press"
        aria-checked={settings.ignoreSilentSwitch}
        onClick={() => settings.setIgnoreSilentSwitch(!settings.ignoreSilentSwitch)}
        className={`${BIG_BUTTON} ${
          settings.ignoreSilentSwitch
            ? 'border-sky-300/50 bg-sky-400/20 text-sky-50'
            : 'border-white/10 bg-white/5 text-slate-300'
        }`}
      >
        忽略靜音模式：{settings.ignoreSilentSwitch ? '開' : '關'}
      </button>
      <p className="text-xs text-slate-500">
        開啟時 iPhone 切到靜音也會發聲（需 iOS 16.4 以上），但會暫停或壓低其他 App 的音樂。
      </p>

      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p className="text-base text-slate-200">
            目前版本 <span className="tabular-nums">v{pwa.currentVersion}</span>
          </p>
          {latest && (
            <p className="text-sm text-sky-200">
              最新版本 <span className="tabular-nums">v{latest}</span>
            </p>
          )}
        </div>
        <button
          type="button"
          data-gesture="press"
          onClick={canApply ? pwa.applyUpdate : () => void pwa.checkForUpdate()}
          disabled={status === 'unsupported' || busy}
          className={`${BIG_BUTTON} min-w-36 ${
            canApply
              ? 'border-emerald-300/50 bg-emerald-400/20 text-emerald-50 shadow-[0_0_20px_-4px_rgba(52,211,153,0.8)]'
              : 'border-white/10 bg-white/5 text-slate-200'
          }`}
        >
          {canApply ? '套用更新' : '檢查更新'}
        </button>
      </div>
      <p className="min-h-4 text-xs text-slate-400" aria-live="polite">
        {UPDATE_STATUS_TEXT[status]}
      </p>
    </Section>
  );
};

const GearIcon = () => (
  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
    <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </svg>
);

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/**
 * 設定（手機與桌機一致）：
 * - 右上角開關按鈕：游標吸附後停留即開／關（也可直接點擊）。
 * - 開啟後為全畫面、大按鈕的手勢版面；捏合即點擊、捏住滑桿拖動。
 */
export const ControlPanel = ({ settings, pwa }: ControlPanelProps & { pwa: PwaUpdate }) => {
  const { isPanelOpen, setPanelOpen } = settings;
  const dwellSeconds = DWELL_MS / MS_PER_SECOND;
  const [isHelpOpen, setHelpOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 關閉設定後，下次開啟回到設定首頁。
  useEffect(() => {
    if (!isPanelOpen) setHelpOpen(false);
  }, [isPanelOpen]);

  // 切換設定與說明時回到頂端。
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [isHelpOpen]);

  return (
    <>
      <div
        ref={scrollRef}
        role="dialog"
        aria-modal="true"
        aria-label="演奏設定"
        aria-hidden={!isPanelOpen}
        {...(isPanelOpen ? { [GESTURE_SCROLL_ATTR]: '' } : {})}
        className={`absolute inset-0 z-40 overflow-y-auto overscroll-contain bg-slate-950/90 backdrop-blur-xl transition-opacity duration-200 ${
          isPanelOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-4 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-8">
          <header className="flex min-h-[4.25rem] items-center gap-3 pr-20">
            <div className="flex-1">
              <h1 className="text-2xl font-light tracking-[0.25em] text-sky-100">
                {isHelpOpen ? '操作說明' : '設定'}
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                捏合即點擊，捏住滑桿可拖動，食指與中指併攏上下移動可捲動；停在右上角按鈕 {dwellSeconds} 秒關閉
              </p>
            </div>
            <button
              type="button"
              data-gesture="press"
              onClick={() => setHelpOpen(!isHelpOpen)}
              className={`${BIG_BUTTON} shrink-0 border-sky-300/40 bg-sky-400/15 text-sky-50`}
            >
              {isHelpOpen ? '返回設定' : '操作說明'}
            </button>
          </header>

          {isHelpOpen ? (
            <HelpGuide />
          ) : (
            <div className="grid flex-1 content-start gap-4 md:grid-cols-2 [@media(max-height:520px)]:grid-cols-2">
              <ScaleSection settings={settings} />
              <VolumeSection settings={settings} />
              <ReachSection settings={settings} />
              <DisplaySection settings={settings} />
              <SystemSection settings={settings} pwa={pwa} />
            </div>
          )}
        </div>
      </div>

      {/* 設定開關：位於設定面板之上，開與關都以停留觸發 */}
      <DwellButton
        dwellMs={DWELL_MS}
        label={isPanelOpen ? '關閉設定' : '開啟設定'}
        expanded={isPanelOpen}
        onActivate={() => setPanelOpen(!isPanelOpen)}
        className="top-[max(1rem,env(safe-area-inset-top))] right-4 z-[45] border-white/15 bg-slate-950/60 text-sky-100 shadow-[0_0_24px_-4px_rgba(56,189,248,0.6)] sm:right-8"
      >
        {isPanelOpen ? <CloseIcon /> : <GearIcon />}
      </DwellButton>
    </>
  );
};
