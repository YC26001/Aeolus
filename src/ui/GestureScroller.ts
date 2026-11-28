/**
 * 手勢捲動（拖曳 + 超過門檻自動捲動）：
 *
 * - 拖曳：手上下移動多少，內容就跟著捲多少（手往上 → 內容往上）。
 * - 自動捲動：手離起點超過「畫面高度 × autoThresholdRatio」後，額外以速度持續捲動；
 *   超出越多越快（在 autoRampRatio 的距離內由 0 線性加速到最高速），退回門檻內即停止。
 *   速度從 0 連續增加，所以進出門檻都不會突然跳動。
 * - 放開：只有拖曳的速度保留為慣性並逐漸減速；自動捲動立即停止，避免捲過頭。
 *
 * 捲動位置以浮點數累計，避免瀏覽器把每幀不到 1px 的位移捨去。
 */
export interface GestureScrollConfig {
  /** 自動捲動門檻：離起點的距離 / 畫面高度。 */
  readonly autoThresholdRatio: number;
  /** 從門檻加速到最高速所需的額外距離 / 畫面高度。 */
  readonly autoRampRatio: number;
  /** 自動捲動最高速：每秒捲動的畫面高度倍數。 */
  readonly autoMaxSpeedRatio: number;
  /** 慣性的指數減速率（1/秒）。 */
  readonly inertiaDecay: number;
  /** 拖曳速度的平滑係數（0~1）。 */
  readonly velocitySmoothing: number;
  /** 慣性速度低於此值（px/秒）即停止。 */
  readonly minInertiaSpeed: number;
}

export const DEFAULT_GESTURE_SCROLL: GestureScrollConfig = {
  autoThresholdRatio: 0.2,
  autoRampRatio: 0.25,
  autoMaxSpeedRatio: 1.5,
  inertiaDecay: 4,
  velocitySmoothing: 0.3,
  minInertiaSpeed: 20,
};

interface ActiveScroll {
  readonly container: HTMLElement;
  readonly anchorY: number;
  lastY: number;
  position: number;
  dragVelocity: number;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const maxScroll = (container: HTMLElement): number =>
  Math.max(0, container.scrollHeight - container.clientHeight);

export class GestureScroller {
  private active: ActiveScroll | null = null;
  private inertia: { container: HTMLElement; position: number; velocity: number } | null = null;
  /** 0~1，目前自動捲動的強度（供畫面提示）。 */
  private autoIntensity = 0;

  constructor(private readonly config: GestureScrollConfig = DEFAULT_GESTURE_SCROLL) {}

  get isActive(): boolean {
    return this.active !== null;
  }

  get intensity(): number {
    return this.autoIntensity;
  }

  /** 起點（視窗座標 y），自動捲動中才有意義。 */
  get anchorY(): number | null {
    return this.active?.anchorY ?? null;
  }

  begin(container: HTMLElement, fingerY: number): void {
    this.inertia = null;
    this.autoIntensity = 0;
    this.active = {
      container,
      anchorY: fingerY,
      lastY: fingerY,
      position: container.scrollTop,
      dragVelocity: 0,
    };
  }

  /** 每幀更新：fingerY 為視窗座標，viewportHeight 為畫面高度，dt 為秒。 */
  move(fingerY: number, viewportHeight: number, dtSeconds: number): void {
    const s = this.active;
    if (!s) return;

    // 拖曳：手往上（dy < 0）→ 內容往上（scrollTop 增加）。
    const drag = -(fingerY - s.lastY);
    s.lastY = fingerY;
    if (dtSeconds > 0) {
      const instant = drag / dtSeconds;
      s.dragVelocity += (instant - s.dragVelocity) * this.config.velocitySmoothing;
    }

    const offset = fingerY - s.anchorY;
    const threshold = viewportHeight * this.config.autoThresholdRatio;
    const ramp = Math.max(viewportHeight * this.config.autoRampRatio, 1);
    this.autoIntensity = clamp((Math.abs(offset) - threshold) / ramp, 0, 1);
    const autoSpeed = this.autoIntensity * this.config.autoMaxSpeedRatio * viewportHeight;
    const auto = -Math.sign(offset) * autoSpeed * dtSeconds;

    s.position = clamp(s.position + drag + auto, 0, maxScroll(s.container));
    s.container.scrollTop = s.position;
  }

  /** 結束手勢：只把拖曳速度轉為慣性。 */
  end(): void {
    const s = this.active;
    this.active = null;
    this.autoIntensity = 0;
    if (s && Math.abs(s.dragVelocity) >= this.config.minInertiaSpeed) {
      this.inertia = { container: s.container, position: s.position, velocity: s.dragVelocity };
    }
  }

  /** 每幀推進慣性（手勢進行中不作用）。 */
  tick(dtSeconds: number): void {
    const inertia = this.inertia;
    if (!inertia || this.active || dtSeconds <= 0) return;
    const limit = maxScroll(inertia.container);
    inertia.position = clamp(inertia.position + inertia.velocity * dtSeconds, 0, limit);
    inertia.container.scrollTop = inertia.position;
    inertia.velocity *= Math.exp(-this.config.inertiaDecay * dtSeconds);
    const hitEdge = inertia.position <= 0 || inertia.position >= limit;
    if (hitEdge || Math.abs(inertia.velocity) < this.config.minInertiaSpeed) this.inertia = null;
  }

  cancel(): void {
    this.active = null;
    this.inertia = null;
    this.autoIntensity = 0;
  }
}
