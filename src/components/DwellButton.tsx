import type { ReactNode } from 'react';
import { GESTURE_DWELL_MS_ATTR, GESTURE_PROGRESS_VAR } from '../ui/GesturePointerBridge';

const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** 手勢懸停時的高亮（由 GesturePointerBridge 加上 data-gesture-hover）。 */
export const GESTURE_HOVER = 'data-[gesture-hover]:ring-4 data-[gesture-hover]:ring-sky-300/80';

/** 停留進度環：stroke-dashoffset 直接讀取 bridge 寫入的 CSS 變數，不經 React 重繪。 */
const DwellRing = ({ color }: { color: string }) => (
  <svg viewBox="0 0 68 68" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
    <circle
      cx="34"
      cy="34"
      r={RING_RADIUS}
      fill="none"
      stroke={color}
      strokeWidth={4}
      strokeLinecap="round"
      style={{
        strokeDasharray: RING_CIRCUMFERENCE,
        strokeDashoffset: `calc(${RING_CIRCUMFERENCE}px * (1 - var(${GESTURE_PROGRESS_VAR}, 0)))`,
      }}
    />
  </svg>
);

interface DwellButtonProps {
  /** 游標吸附後需停留多久才觸發（毫秒）。 */
  dwellMs: number;
  label: string;
  onActivate: () => void;
  /** 位置與色彩等外觀（圓形、尺寸已內建）。 */
  className: string;
  ringColor?: string;
  /** false 時不接受手勢（例如被其他畫面覆蓋時）。 */
  gestureEnabled?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  children: ReactNode;
}

/** 68x68 的圓形按鈕：可直接點擊，或以手勢游標吸附後停留觸發，外圈顯示停留進度。 */
export const DwellButton = ({
  dwellMs,
  label,
  onActivate,
  className,
  ringColor = 'rgb(125 211 252)',
  gestureEnabled = true,
  pressed,
  expanded,
  children,
}: DwellButtonProps) => (
  <button
    type="button"
    data-gesture={gestureEnabled ? 'dwell' : undefined}
    {...{ [GESTURE_DWELL_MS_ATTR]: dwellMs }}
    onClick={onActivate}
    aria-label={label}
    aria-pressed={pressed}
    aria-expanded={expanded}
    className={`absolute flex h-[4.25rem] w-[4.25rem] items-center justify-center rounded-full border backdrop-blur-xl transition active:scale-95 ${GESTURE_HOVER} ${className}`}
  >
    <DwellRing color={ringColor} />
    {children}
  </button>
);
