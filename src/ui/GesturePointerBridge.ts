import type { HandCursor, Point } from '../core/types';
import { GestureScroller } from './GestureScroller';

/**
 * 介面元素以 data 屬性宣告可用的手勢：
 *   data-gesture="dwell"   游標吸附後停留觸發（只接受停留，不接受捏合）
 *   data-gesture="press"   選單開啟時，捏合 = 點擊
 *   data-gesture="slider"  選單開啟時，捏住後左右拖動；需搭配 data-gesture-slider="<id>"
 *   data-gesture-snap="false"  不參與吸附，只在沒有吸附目標時作為後備
 *   data-gesture-scroll    選單開啟時，兩指併攏可捲動的容器
 */
export const GESTURE_ATTR = 'data-gesture';
export const GESTURE_SLIDER_ATTR = 'data-gesture-slider';
export const GESTURE_SNAP_ATTR = 'data-gesture-snap';
export const GESTURE_SCROLL_ATTR = 'data-gesture-scroll';
/** 停留目標可自訂停留時間（毫秒），未指定時使用 options.dwellMs。 */
export const GESTURE_DWELL_MS_ATTR = 'data-gesture-dwell-ms';
/** 游標懸停時加在元素上的屬性（供 CSS 顯示高亮）。 */
export const GESTURE_HOVER_ATTR = 'data-gesture-hover';
/** 停留進度（0~1）以 CSS 變數寫在元素上，供進度環使用。 */
export const GESTURE_PROGRESS_VAR = '--gesture-progress';

type GestureKind = 'dwell' | 'press' | 'slider';
type CursorState = 'free' | 'snapped' | 'pressed' | 'scrolling';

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
/**
 * 吸附時游標被拉向目標的最大比例（0 = 不拉，1 = 貼到目標中心）。
 * 手指越靠近目標拉得越緊，往外移時游標也跟著往外，看得出快要脫離。
 */
const MAGNET_PULL = 0.6;
/** 游標顯示位置每幀向目標位置靠近的比例，讓吸附與脫離時平滑過渡。 */
const DISPLAY_EASING = 0.45;
const MS_PER_SECOND = 1000;
/** 避免分頁切回時 dt 過大造成慣性或自動捲動暴衝。 */
const MAX_DT_SECONDS = 0.1;
const SCROLL_ARROW_MIN_OPACITY = 0.55;

interface Target {
  readonly element: HTMLElement;
  readonly rect: DOMRect;
  readonly kind: GestureKind;
}

interface HandState {
  /** 外層只負責定位（translate），縮放等樣式放在內層，避免縮放連帶改變位置。 */
  readonly cursorElement: HTMLDivElement;
  readonly arrowElement: HTMLElement;
  snapped: Target | null;
  dragging: HTMLElement | null;
  wasPinching: boolean;
  /** 目前顯示位置（視窗座標），每幀平滑靠近目標位置。 */
  display: Point | null;
  /** 捏合期間凍結的顯示位置。 */
  frozen: Point | null;
}

interface DwellState {
  readonly element: HTMLElement;
  readonly startMs: number;
  fired: boolean;
}

/** 與演奏畫面一致的紅色食指游標；吸附時加白色外環，捏合時原地縮小變亮。 */
const CURSOR_CLASS = 'group pointer-events-none absolute top-0 left-0';
const CURSOR_DOT_CLASS =
  'absolute -top-[9px] -left-[9px] h-[18px] w-[18px] rounded-full bg-rose-500 shadow-[0_0_24px_rgba(244,63,94,0.9)] transition-[scale,background-color] duration-100 ' +
  'group-data-[state=snapped]:ring-2 group-data-[state=snapped]:ring-white/80 ' +
  'group-data-[state=pressed]:scale-75 group-data-[state=pressed]:bg-rose-300 group-data-[state=pressed]:ring-2 group-data-[state=pressed]:ring-white ' +
  'group-data-[state=scrolling]:hidden';
const CURSOR_ARROW_CLASS =
  'absolute -top-5 -left-3 hidden h-10 w-6 text-sky-200 drop-shadow-[0_0_8px_rgba(56,189,248,0.9)] group-data-[state=scrolling]:block';
const SCROLL_ARROWS_SVG =
  '<svg viewBox="0 0 24 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M5 13l7-8 7 8"/><path d="M5 27l7 8 7-8"/><circle cx="12" cy="20" r="2.5" fill="currentColor" stroke="none"/></svg>';
const ANCHOR_LINE_CLASS =
  'pointer-events-none absolute top-0 left-0 hidden h-0.5 w-full bg-sky-300/50 shadow-[0_0_10px_rgba(56,189,248,0.8)]';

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
 * 把手勢游標（畫布座標）轉成介面操作：吸附、停留觸發、捏合點擊、捏住拖動滑桿、
 * 兩指併攏捲動，並在最上層顯示游標（不會被設定面板蓋住）。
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
  private readonly scroller = new GestureScroller();
  private scrollingHandId: string | null = null;
  private readonly anchorLine: HTMLDivElement;
  private lastUpdateMs: number | null = null;

  constructor(
    private readonly stage: HTMLElement,
    /** 覆蓋全畫面、位於最上層且 pointer-events: none 的游標圖層。 */
    private readonly cursorLayer: HTMLElement,
    private readonly options: GesturePointerOptions,
  ) {
    this.snapRadius = options.snapRadius ?? DEFAULT_SNAP_RADIUS;
    this.releaseRadius = options.releaseRadius ?? DEFAULT_RELEASE_RADIUS;
    this.anchorLine = document.createElement('div');
    this.anchorLine.className = ANCHOR_LINE_CLASS;
    cursorLayer.appendChild(this.anchorLine);
  }

  /** 選單關閉時只允許停留觸發，避免拉弦的捏合誤點到介面。 */
  setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    this.scroller.cancel();
    this.scrollingHandId = null;
    for (const hand of this.hands.values()) {
      hand.dragging = null;
      hand.snapped = null;
      hand.frozen = null;
    }
  }

  update(cursors: readonly HandCursor[], nowMs: number): void {
    const dt =
      this.lastUpdateMs === null ? 0 : clamp((nowMs - this.lastUpdateMs) / MS_PER_SECOND, 0, MAX_DT_SECONDS);
    this.lastUpdateMs = nowMs;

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

      // 兩指併攏捲動中：不吸附、不點擊。
      if (this.menuOpen && cursor.isScrolling && this.updateScroll(hand, cursor.handId, finger, layerRect, dt)) {
        this.placeCursor(hand, finger, layerRect, 'scrolling', true);
        continue;
      }
      if (this.scrollingHandId === cursor.handId) this.endScroll();

      // 拖動滑桿中：y 鎖在滑桿上，x 跟手指走。
      if (hand.dragging) {
        if (cursor.isPinching) {
          const rect = hand.dragging.getBoundingClientRect();
          this.slide(hand.dragging, rect, finger.x);
          nextHovered.add(hand.dragging);
          const display = { x: clamp(finger.x, rect.left, rect.right), y: rectCenter(rect).y };
          this.placeCursor(hand, display, layerRect, 'pressed', this.menuOpen);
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

      // 停留目標（設定開關、鎖頭）只接受停留觸發，捏合不會誤觸。
      if (this.menuOpen && target && pinchStarted) {
        if (kind === 'slider') {
          hand.dragging = target;
          this.slide(target, target.getBoundingClientRect(), finger.x);
        } else if (kind === 'press') {
          target.click();
        }
      }

      const live = snapped ? this.magnetPoint(snapped, finger) : finger;
      // 捏下去時把游標凍結在當下顯示的位置，捏合期間不隨指尖移動。
      if (cursor.isPinching && !hand.dragging) hand.frozen ??= hand.display ?? live;
      else hand.frozen = null;
      const display = hand.frozen ?? live;

      const state: CursorState = cursor.isPinching ? 'pressed' : snapped ? 'snapped' : 'free';
      // 演奏畫面由畫布繪製食指紅點（吸附時以按鈕外框與進度環提示），這裡只在設定開啟時顯示。
      this.placeCursor(hand, display, layerRect, state, this.menuOpen);
    }

    for (const [id, hand] of this.hands) {
      if (seen.has(id)) continue;
      if (this.scrollingHandId === id) this.endScroll();
      hand.cursorElement.remove();
      this.hands.delete(id);
    }

    this.scroller.tick(dt);
    this.updateAnchorLine(layerRect);
    this.updateDwell(dwellCandidate, nowMs);
    this.applyHover(nextHovered);
  }

  dispose(): void {
    this.updateDwell(null, 0);
    this.applyHover(new Set());
    this.scroller.cancel();
    for (const hand of this.hands.values()) hand.cursorElement.remove();
    this.hands.clear();
    this.anchorLine.remove();
  }

  /** 開始或延續捲動；找不到可捲動容器時回傳 false（改走一般游標流程）。 */
  private updateScroll(hand: HandState, handId: string, finger: Point, layerRect: DOMRect, dt: number): boolean {
    if (this.scrollingHandId !== handId) {
      const container = document.querySelector<HTMLElement>(`[${GESTURE_SCROLL_ATTR}]`);
      if (!container) return false;
      this.scroller.begin(container, finger.y);
      this.scrollingHandId = handId;
      hand.snapped = null;
      hand.dragging = null;
      hand.frozen = null;
    } else {
      this.scroller.move(finger.y, layerRect.height, dt);
    }
    const opacity = SCROLL_ARROW_MIN_OPACITY + (1 - SCROLL_ARROW_MIN_OPACITY) * this.scroller.intensity;
    hand.arrowElement.style.opacity = opacity.toFixed(2);
    return true;
  }

  private endScroll(): void {
    this.scroller.end();
    this.scrollingHandId = null;
  }

  /** 自動捲動時在起點顯示一條線：手回到這條線附近就停止自動捲動。 */
  private updateAnchorLine(layerRect: DOMRect): void {
    const anchorY = this.scroller.anchorY;
    const show = anchorY !== null && this.scroller.intensity > 0;
    this.anchorLine.hidden = false;
    this.anchorLine.style.display = show ? 'block' : 'none';
    if (show) this.anchorLine.style.transform = `translate3d(0, ${anchorY - layerRect.top}px, 0)`;
  }

  private getHand(id: string): HandState {
    let hand = this.hands.get(id);
    if (!hand) {
      const cursorElement = document.createElement('div');
      cursorElement.className = CURSOR_CLASS;
      cursorElement.hidden = true;
      const dot = document.createElement('div');
      dot.className = CURSOR_DOT_CLASS;
      const arrowElement = document.createElement('div');
      arrowElement.className = CURSOR_ARROW_CLASS;
      arrowElement.innerHTML = SCROLL_ARROWS_SVG;
      cursorElement.append(dot, arrowElement);
      this.cursorLayer.appendChild(cursorElement);
      hand = {
        cursorElement,
        arrowElement,
        snapped: null,
        dragging: null,
        wasPinching: false,
        display: null,
        frozen: null,
      };
      this.hands.set(id, hand);
    }
    return hand;
  }

  /**
   * 目前可吸附的目標：宣告了手勢、未停用、可見且位於最上層（未被遮住）。
   * 選單關閉時只有停留目標（設定按鈕、鎖頭）可吸附。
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

  /** 目標上的吸附點：按鈕取中心，滑桿則 x 跟手指、y 取中線。 */
  private snapPoint(target: Target, finger: Point): Point {
    const center = rectCenter(target.rect);
    if (target.kind !== 'slider') return center;
    return { x: clamp(finger.x, target.rect.left, target.rect.right), y: center.y };
  }

  /**
   * 磁吸顯示位置：從手指往吸附點拉 MAGNET_PULL × 強度，
   * 強度在目標內為 1，往外到 releaseRadius 線性降為 0。
   */
  private magnetPoint(target: Target, finger: Point): Point {
    const anchor = this.snapPoint(target, finger);
    const strength = 1 - clamp(distanceToRect(finger, target.rect) / this.releaseRadius, 0, 1);
    const pull = MAGNET_PULL * strength;
    return { x: finger.x + (anchor.x - finger.x) * pull, y: finger.y + (anchor.y - finger.y) * pull };
  }

  /** 沒有吸附目標時的後備：手指正下方宣告了手勢的元素。 */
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
    if (!visible) {
      hand.display = null;
      return;
    }
    const previous = hand.display ?? clientPoint;
    const shown = {
      x: previous.x + (clientPoint.x - previous.x) * DISPLAY_EASING,
      y: previous.y + (clientPoint.y - previous.y) * DISPLAY_EASING,
    };
    hand.display = shown;
    el.dataset.state = state;
    el.style.transform = `translate3d(${shown.x - layerRect.left}px, ${shown.y - layerRect.top}px, 0)`;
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
