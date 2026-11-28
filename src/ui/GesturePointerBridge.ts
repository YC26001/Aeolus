import type { HandCursor, Point } from '../core/types';

/**
 * 介面元素以 data 屬性宣告可用的手勢：
 *   data-gesture="dwell"   游標吸附後停留觸發（只接受停留，不接受捏合）
 *   data-gesture="press"   選單開啟時，捏合 = 點擊
 *   data-gesture="slider"  選單開啟時，捏住後左右拖動；需搭配 data-gesture-slider="<id>"
 *   data-gesture-snap="false"  不參與吸附（例如全螢幕背景），只在沒有吸附目標時作為後備
 */
export const GESTURE_ATTR = 'data-gesture';
export const GESTURE_SLIDER_ATTR = 'data-gesture-slider';
export const GESTURE_SNAP_ATTR = 'data-gesture-snap';
/** 停留目標可自訂停留時間（毫秒），未指定時使用 options.dwellMs。 */
export const GESTURE_DWELL_MS_ATTR = 'data-gesture-dwell-ms';
/** 游標懸停時加在元素上的屬性（供 CSS 顯示高亮）。 */
export const GESTURE_HOVER_ATTR = 'data-gesture-hover';
/** 停留進度（0~1）以 CSS 變數寫在元素上，供進度環使用。 */
export const GESTURE_PROGRESS_VAR = '--gesture-progress';

type GestureKind = 'dwell' | 'press' | 'slider';
type CursorState = 'free' | 'snapped' | 'pressed';

export interface GesturePointerOptions {
  readonly dwellMs: number;
  readonly onSlide: (sliderId: string, ratio: number) => void;
  /** 游標距離目標邊緣多近就吸附（CSS px）。 */
  readonly snapRadius?: number;
  /** 已吸附時，離開目標邊緣多遠才解除（大於 snapRadius，形成黏滯）。 */
  readonly releaseRadius?: number;
}

const DEFAULT_SNAP_RADIUS = 48;
const DEFAULT_RELEASE_RADIUS = 96;

interface Target {
  readonly element: HTMLElement;
  readonly rect: DOMRect;
  readonly kind: GestureKind;
}

interface HandState {
  readonly cursorElement: HTMLDivElement;
  snapped: Target | null;
  dragging: HTMLElement | null;
  wasPinching: boolean;
}

interface DwellState {
  readonly element: HTMLElement;
  readonly startMs: number;
  fired: boolean;
}

const CURSOR_CLASS =
  'pointer-events-none absolute top-0 left-0 -mt-3.5 -ml-3.5 h-7 w-7 rounded-full border-2 border-sky-200 bg-sky-300/25 shadow-[0_0_18px_rgba(125,211,252,0.9)] ' +
  'data-[state=snapped]:border-sky-100 data-[state=snapped]:bg-sky-300/45 data-[state=snapped]:transition-transform data-[state=snapped]:duration-75 ' +
  'data-[state=pressed]:scale-75 data-[state=pressed]:bg-sky-200';

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 點到矩形的距離（在矩形內為 0）。 */
const distanceToRect = (p: Point, rect: DOMRect): number => {
  const dx = Math.max(rect.left - p.x, 0, p.x - rect.right);
  const dy = Math.max(rect.top - p.y, 0, p.y - rect.bottom);
  return Math.hypot(dx, dy);
};

const rectCenter = (rect: DOMRect): Point => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2,
});

/**
 * 把手勢游標（畫布座標）轉成介面操作：吸附、停留觸發、捏合點擊、捏住拖動滑桿，
 * 並在最上層顯示游標（不會被設定面板蓋住）。
 * 每幀被呼叫，所有回饋都直接寫入 DOM，不經過 React state；
 * 只有真正的「點擊」會透過 element.click() 進入 React 事件流程。
 */
export class GesturePointerBridge {
  private menuOpen = false;
  private dwell: DwellState | null = null;
  private hovered = new Set<HTMLElement>();
  private readonly hands = new Map<string, HandState>();
  private readonly snapRadius: number;
  private readonly releaseRadius: number;

  constructor(
    private readonly stage: HTMLElement,
    /** 覆蓋全畫面、位於最上層且 pointer-events: none 的游標圖層。 */
    private readonly cursorLayer: HTMLElement,
    private readonly options: GesturePointerOptions,
  ) {
    this.snapRadius = options.snapRadius ?? DEFAULT_SNAP_RADIUS;
    this.releaseRadius = options.releaseRadius ?? DEFAULT_RELEASE_RADIUS;
  }

  /** 選單關閉時只允許停留觸發，避免拉弦的捏合誤點到介面。 */
  setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    for (const hand of this.hands.values()) {
      hand.dragging = null;
      hand.snapped = null;
    }
  }

  update(cursors: readonly HandCursor[], nowMs: number): void {
    const stageRect = this.stage.getBoundingClientRect();
    const layerRect = this.cursorLayer.getBoundingClientRect();
    const targets = this.collectTargets();
    const nextHovered = new Set<HTMLElement>();
    const seen = new Set<string>();
    let dwellCandidate: HTMLElement | null = null;

    for (const cursor of cursors) {
      seen.add(cursor.handId);
      const hand = this.getHand(cursor.handId);
      const finger: Point = { x: stageRect.left + cursor.point.x, y: stageRect.top + cursor.point.y };
      const pinchStarted = cursor.isPinching && !hand.wasPinching;
      hand.wasPinching = cursor.isPinching;

      // 拖動滑桿中：y 鎖在滑桿上，x 跟手指走。
      if (hand.dragging) {
        if (cursor.isPinching) {
          const rect = hand.dragging.getBoundingClientRect();
          this.slide(hand.dragging, rect, finger.x);
          nextHovered.add(hand.dragging);
          const display = { x: clamp(finger.x, rect.left, rect.right), y: rectCenter(rect).y };
          this.placeCursor(hand, display, layerRect, 'pressed', true);
          continue;
        }
        hand.dragging = null;
      }

      // 捏合期間鎖定目標，捏合造成的指尖位移不會讓目標滑掉。
      if (!cursor.isPinching) hand.snapped = this.resolveSnap(hand.snapped, finger, targets);
      const snapped = hand.snapped;
      const target = snapped?.element ?? (this.menuOpen ? this.hitTest(finger) : null);
      const kind = target?.getAttribute(GESTURE_ATTR) as GestureKind | undefined;

      if (target && kind === 'dwell' && !cursor.isPinching) dwellCandidate ??= target;
      if (target && (this.menuOpen || kind === 'dwell')) nextHovered.add(target);

      // 停留目標（設定開關）只接受停留觸發，捏合不會誤關設定。
      if (this.menuOpen && target && pinchStarted) {
        if (kind === 'slider') {
          hand.dragging = target;
          this.slide(target, target.getBoundingClientRect(), finger.x);
        } else if (kind === 'press') {
          target.click();
        }
      }

      const display = snapped ? this.snapPoint(snapped, finger) : finger;
      const state: CursorState = cursor.isPinching ? 'pressed' : snapped ? 'snapped' : 'free';
      // 選單關閉時，畫布已畫出游標；只在吸附到停留目標時顯示，提示「已對準」。
      this.placeCursor(hand, display, layerRect, state, this.menuOpen || snapped !== null);
    }

    for (const [id, hand] of this.hands) {
      if (!seen.has(id)) {
        hand.cursorElement.remove();
        this.hands.delete(id);
      }
    }

    this.updateDwell(dwellCandidate, nowMs);
    this.applyHover(nextHovered);
  }

  dispose(): void {
    this.updateDwell(null, 0);
    this.applyHover(new Set());
    for (const hand of this.hands.values()) hand.cursorElement.remove();
    this.hands.clear();
  }

  private getHand(id: string): HandState {
    let hand = this.hands.get(id);
    if (!hand) {
      const cursorElement = document.createElement('div');
      cursorElement.className = CURSOR_CLASS;
      cursorElement.hidden = true;
      this.cursorLayer.appendChild(cursorElement);
      hand = { cursorElement, snapped: null, dragging: null, wasPinching: false };
      this.hands.set(id, hand);
    }
    return hand;
  }

  /**
   * 目前可吸附的目標：宣告了手勢、未停用、可見且位於最上層（未被遮住）。
   * 選單關閉時只有停留目標（設定按鈕）可吸附。
   */
  private collectTargets(): Target[] {
    const targets: Target[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(`[${GESTURE_ATTR}]`)) {
      if (element.getAttribute(GESTURE_SNAP_ATTR) === 'false' || element.matches(':disabled')) continue;
      const kind = element.getAttribute(GESTURE_ATTR) as GestureKind;
      if (!this.menuOpen && kind !== 'dwell') continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const center = rectCenter(rect);
      const top = document.elementFromPoint(center.x, center.y)?.closest(`[${GESTURE_ATTR}]`);
      if (top !== element) continue;
      targets.push({ element, rect, kind });
    }
    return targets;
  }

  /** 黏滯吸附：已吸附的目標在 releaseRadius 內保持；否則找 snapRadius 內最近的目標。 */
  private resolveSnap(current: Target | null, finger: Point, targets: readonly Target[]): Target | null {
    if (current) {
      const fresh = targets.find((t) => t.element === current.element);
      if (fresh && distanceToRect(finger, fresh.rect) <= this.releaseRadius) return fresh;
    }
    let best: Target | null = null;
    let bestDistance = this.snapRadius;
    for (const target of targets) {
      const d = distanceToRect(finger, target.rect);
      if (d <= bestDistance) {
        best = target;
        bestDistance = d;
      }
    }
    return best;
  }

  /** 吸附後的游標顯示位置：按鈕取中心，滑桿則 x 跟手指、y 取中線。 */
  private snapPoint(target: Target, finger: Point): Point {
    const center = rectCenter(target.rect);
    if (target.kind !== 'slider') return center;
    return { x: clamp(finger.x, target.rect.left, target.rect.right), y: center.y };
  }

  /** 沒有吸附目標時的後備：手指正下方宣告了手勢的元素（例如關閉選單的背景）。 */
  private hitTest(point: Point): HTMLElement | null {
    const element = document.elementFromPoint(point.x, point.y);
    const target = element?.closest<HTMLElement>(`[${GESTURE_ATTR}]`) ?? null;
    if (!target || target.matches(':disabled')) return null;
    return target;
  }

  private placeCursor(
    hand: HandState,
    clientPoint: Point,
    layerRect: DOMRect,
    state: CursorState,
    visible: boolean,
  ): void {
    const el = hand.cursorElement;
    el.hidden = !visible;
    if (!visible) return;
    el.dataset.state = state;
    el.style.transform = `translate3d(${clientPoint.x - layerRect.left}px, ${clientPoint.y - layerRect.top}px, 0)`;
  }

  private slide(slider: HTMLElement, rect: DOMRect, clientX: number): void {
    const id = slider.getAttribute(GESTURE_SLIDER_ATTR);
    if (!id) return;
    this.options.onSlide(id, clamp((clientX - rect.left) / Math.max(rect.width, 1), 0, 1));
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

    const customMs = Number(candidate.getAttribute(GESTURE_DWELL_MS_ATTR));
    const dwellMs = customMs > 0 ? customMs : this.options.dwellMs;
    const progress = clamp((nowMs - this.dwell.startMs) / dwellMs, 0, 1);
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
