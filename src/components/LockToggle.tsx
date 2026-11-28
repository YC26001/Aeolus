import { DwellButton } from './DwellButton';

/** 鎖頭切換需停留的時間（毫秒）。 */
export const LOCK_DWELL_MS = 1500;

interface LockToggleProps {
  locked: boolean;
  onToggle: () => void;
  /** 設定開啟時隱藏，避免與設定標題重疊、也不接受手勢。 */
  hidden: boolean;
}

const LockIcon = ({ locked }: { locked: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    className="h-7 w-7"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="5" y="11" width="14" height="10" rx="2" />
    {/* 鎖起：鎖環扣住；解開：鎖環右側抬起 */}
    <path d={locked ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.75-1.4'} />
    <circle cx="12" cy="16" r="1.3" fill="currentColor" stroke="none" />
  </svg>
);

/**
 * 左上角鎖頭：游標吸附後停留 1.5 秒切換（也可直接點擊）。
 * 鎖起時只能撥弦；解開時才能建立、移動、刪除琴弦。
 */
export const LockToggle = ({ locked, onToggle, hidden }: LockToggleProps) => (
  <DwellButton
    dwellMs={LOCK_DWELL_MS}
    label={locked ? '解開鎖定（可建立、移動、刪除琴弦）' : '鎖定琴弦（只能撥弦）'}
    pressed={locked}
    onActivate={onToggle}
    gestureEnabled={!hidden}
    ringColor={locked ? 'rgb(252 211 77)' : 'rgb(125 211 252)'}
    className={`top-[max(1rem,env(safe-area-inset-top))] left-4 z-30 sm:left-8 ${
      locked
        ? 'border-amber-300/50 bg-amber-400/15 text-amber-100 shadow-[0_0_24px_-4px_rgba(251,191,36,0.7)]'
        : 'border-white/15 bg-slate-950/60 text-sky-100 shadow-[0_0_24px_-4px_rgba(56,189,248,0.6)]'
    } ${hidden ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
  >
    <LockIcon locked={locked} />
  </DwellButton>
);
