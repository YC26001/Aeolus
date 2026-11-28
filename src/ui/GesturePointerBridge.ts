import type { HandCursor, Point } from '../core/types';

/**
 * 介面元素以 data 屬性宣告可用的手勢：
 *   data-gesture="dwell"   食指停留觸發（也接受選單開啟時的捏合點擊）
 *   data-gesture="press"   選單開啟時，捏合 = 點擊
 *   data-gesture="slider"  選單開啟時，捏住後左右拖動；需搭配 data-gesture-slider="<id>"
 */
export const GESTURE_ATTR = 'data-gesture';
export const GESTURE_SLIDER_ATTR = 'data-gesture-slider';
/** 游標懸停時加在元素上的屬性（供 CSS 顯示高亮）。 */
export const GESTURE_HOVER_ATTR = 'data-gesture-hover';
/** 停留進度（0~1）以 CSS 變數寫在元素上，供進度環使用。 */
export const GESTURE_PROGRESS_VAR = '--gesture-progress';

type GestureKind = 'dwell' | 'press' | 'slider';

export interface GesturePointerOptions {
  readonly dwellMs: number;
  readonly onSlide: (sliderId: string, ratio: number) => void;
}

interface DwellState {
  readonly element: HTMLElement;
  readonly startMs: number;
  fired: boolean;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * 把手勢游標（畫布座標）轉成介面操作：停留觸發、捏合點擊、捏住拖動滑桿。
 * 每幀被呼叫，所有回饋（高亮、進度環）都直接寫入 DOM，不經過 React state；
 * 只有真正的「點擊」會透過 element.click() 進入 React 事件流程。
 */
export class GesturePointerBridge {
  private menuOpen = false;
  private dwell: DwellState | null = null;
  private hovered = new Set<HTMLElement>();
  private readonly wasPinching = new Map<string, boolean>();
  private readonly sliderDrags = new Map<string, HTMLElement>();

  constructor(
    private readonly stage: HTMLElement,
    private readonly options: GesturePointerOptions,
  ) {}

  /** 選單關閉時只允許停留觸發，避免拉弦的捏合誤點到介面。 */
  setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    this.sliderDrags.clear();
  }

  update(cursors: readonly HandCursor[], nowMs: number): void {
    const stageRect = this.stage.getBoundingClientRect();
    const nextHovered = new Set<HTMLElement>();
    const seen = new Set<string>();
    let dwellCandidate: HTMLElement | null = null;

    for (const cursor of cursors) {
      seen.add(cursor.handId);
      const pinchStarted = cursor.isPinching && !(this.wasPinching.get(cursor.handId) ?? false);
      this.wasPinching.set(cursor.handId, cursor.isPinching);

      const dragging = this.sliderDrags.get(cursor.handId);
      if (dragging) {
        if (cursor.isPinching) {
          this.slide(dragging, stageRect, cursor.point);
          nextHovered.add(dragging);
          continue;
        }
        this.sliderDrags.delete(cursor.handId);
      }

      const target = this.hitTest(stageRect, cursor.point);
      if (!target) continue;
      const kind = target.getAttribute(GESTURE_ATTR) as GestureKind;

      if (kind === 'dwell' && !cursor.isPinching) {
        dwellCandidate ??= target;
        nextHovered.add(target);
      }
      if (!this.menuOpen) continue;

      nextHovered.add(target);
      if (!pinchStarted) continue;
      if (kind === 'slider') {
        this.sliderDrags.set(cursor.handId, target);
        this.slide(target, stageRect, cursor.point);
      } else {
        target.click();
      }
    }

    for (const id of [...this.wasPinching.keys()]) {
      if (!seen.has(id)) {
        this.wasPinching.delete(id);
        this.sliderDrags.delete(id);
      }
    }

    this.updateDwell(dwellCandidate, nowMs);
    this.applyHover(nextHovered);
  }

  dispose(): void {
    this.updateDwell(null, 0);
    this.applyHover(new Set());
    this.wasPinching.clear();
    this.sliderDrags.clear();
  }

  /** 畫布座標 → 視窗座標 → 最上層、可互動且宣告了手勢的元素。 */
  private hitTest(stageRect: DOMRect, point: Point): HTMLElement | null {
    const element = document.elementFromPoint(stageRect.left + point.x, stageRect.top + point.y);
    const target = element?.closest<HTMLElement>(`[${GESTURE_ATTR}]`) ?? null;
    if (!target || target.matches(':disabled')) return null;
    return target;
  }

  private slide(slider: HTMLElement, stageRect: DOMRect, point: Point): void {
    const id = slider.getAttribute(GESTURE_SLIDER_ATTR);
    if (!id) return;
    const rect = slider.getBoundingClientRect();
    const ratio = clamp01((stageRect.left + point.x - rect.left) / Math.max(rect.width, 1));
    this.options.onSlide(id, ratio);
  }

  /** 停留計時：換目標或離開就重來；觸發一次後須先離開才會再次計時。 */
  private updateDwell(candidate: HTMLElement | null, nowMs: number): void {
    if (this.dwell && this.dwell.element !== candidate) {
      this.dwell.element.style.removeProperty(GESTURE_PROGRESS_VAR);
      this.dwell = null;
    }
    if (!candidate) return;

    this.dwell ??= { element: candidate, startMs: nowMs, fired: false };
    if (this.dwell.fired) return;

    const progress = clamp01((nowMs - this.dwell.startMs) / this.options.dwellMs);
    candidate.style.setProperty(GESTURE_PROGRESS_VAR, progress.toFixed(3));
    if (progress >= 1) {
      this.dwell.fired = true;
      candidate.style.removeProperty(GESTURE_PROGRESS_VAR);
      candidate.click();
    }
  }

  private applyHover(next: Set<HTMLElement>): void {
    for (const element of this.hovered) {
      if (!next.has(element)) element.removeAttribute(GESTURE_HOVER_ATTR);
    }
    for (const element of next) element.setAttribute(GESTURE_HOVER_ATTR, '');
    this.hovered = next;
  }
}
