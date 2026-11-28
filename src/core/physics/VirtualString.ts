import type { Note } from '../constants/scales';
import type { NormalizedPoint, Point, Size, StringVisual } from '../types';

/** 琴弦物理參數。可由外部注入以調整手感。 */
export interface StringPhysicsConfig {
  /** 振幅指數衰減速率（1/秒）。 */
  readonly damping: number;
  /** 視覺震動角頻率（rad/秒）。 */
  readonly angularFrequency: number;
  /** 最大位移（CSS px）。 */
  readonly maxAmplitude: number;
  /** 將手指速度（px/秒）換算為振幅（px）的係數。 */
  readonly speedToAmplitude: number;
  /** 達到最大力度的手指速度（px/秒）。 */
  readonly fullVelocitySpeed: number;
  /** 同一根弦兩次觸發的最小間隔（毫秒），避免抖動重複觸發。 */
  readonly retriggerCooldownMs: number;
}

export const DEFAULT_STRING_PHYSICS: StringPhysicsConfig = {
  damping: 3.2,
  angularFrequency: 38,
  maxAmplitude: 28,
  speedToAmplitude: 0.02,
  fullVelocitySpeed: 1800,
  retriggerCooldownMs: 90,
};

const MIN_AMPLITUDE = 0.05;
const MS_PER_SECOND = 1000;
const MIN_PLUCK_AMPLITUDE_RATIO = 0.25;
const CENTER_RATIO = 0.5;

export interface PluckEvent {
  readonly note: Note;
  /** 0~1 */
  readonly velocity: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** 2D 外積 (b - a) × (p - a)，正負號代表 p 在線段 ab 的哪一側。 */
const cross = (a: Point, b: Point, p: Point): number =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

/**
 * 單根虛擬琴弦：任意角度的線段。端點以「畫布寬高比例」儲存（不寫死像素），
 * 畫布縮放或旋轉後仍落在相對位置。負責穿越判定與阻尼震動計算。
 */
export class VirtualString {
  private amplitude = 0;
  private phase = 0;
  private direction = 1;
  private pluckRatio = CENTER_RATIO;
  /** 在此時間之前忽略撥弦（冷卻／剛建立時的保護）。 */
  private ignoreUntilMs = Number.NEGATIVE_INFINITY;

  constructor(
    readonly note: Note,
    /** 端點 A（0~1，相對於畫布寬高）。 */
    private readonly start: NormalizedPoint,
    /** 端點 B（0~1，相對於畫布寬高）。 */
    private readonly end: NormalizedPoint,
    /** 0~1，音高在音階中的相對位置。 */
    private readonly pitch: number,
    private readonly physics: StringPhysicsConfig = DEFAULT_STRING_PHYSICS,
  ) {}

  getEndpoints(canvas: Size): { a: Point; b: Point } {
    return {
      a: { x: this.start.x * canvas.width, y: this.start.y * canvas.height },
      b: { x: this.end.x * canvas.width, y: this.end.y * canvas.height },
    };
  }

  /** 直接激發震動（例如建立琴弦當下），並在 guardMs 內忽略撥弦。 */
  excite(velocity: number, nowMs: number, guardMs: number): void {
    this.amplitude = this.physics.maxAmplitude * clamp(velocity, MIN_PLUCK_AMPLITUDE_RATIO, 1);
    this.phase = 0;
    this.direction = 1;
    this.pluckRatio = CENTER_RATIO;
    this.ignoreUntilMs = nowMs + guardMs;
  }

  /**
   * 判斷指尖從 previous 移到 current 的軌跡是否穿越此弦（線段相交）。
   * 以兩組外積正負號判定，因此快速揮動跳過弦也能偵測到。
   */
  tryPluck(
    previous: Point,
    current: Point,
    canvas: Size,
    elapsedMs: number,
    nowMs: number,
  ): PluckEvent | null {
    if (nowMs < this.ignoreUntilMs) return null;
    const { a, b } = this.getEndpoints(canvas);

    const sideBefore = cross(a, b, previous);
    const sideAfter = cross(a, b, current);
    if (sideBefore === 0 || sideBefore > 0 === sideAfter > 0) return null;

    const endA = cross(previous, current, a);
    const endB = cross(previous, current, b);
    if (endA > 0 === endB > 0) return null;

    this.ignoreUntilMs = nowMs + this.physics.retriggerCooldownMs;

    const seconds = Math.max(elapsedMs, 1) / MS_PER_SECOND;
    const speed = Math.hypot(current.x - previous.x, current.y - previous.y) / seconds;

    this.amplitude = clamp(
      speed * this.physics.speedToAmplitude,
      this.physics.maxAmplitude * MIN_PLUCK_AMPLITUDE_RATIO,
      this.physics.maxAmplitude,
    );
    this.direction = Math.sign(sideAfter) || 1;
    this.phase = 0;
    // 交點在 a→b 上的參數 t：外積對 t 線性，解 endA + t(endB - endA) = 0。
    this.pluckRatio = clamp(endA / (endA - endB), 0, 1);

    return {
      note: this.note,
      velocity: clamp(speed / this.physics.fullVelocitySpeed, 0, 1),
    };
  }

  /** 推進物理狀態（dt 為秒）。 */
  update(dtSeconds: number): void {
    if (this.amplitude === 0) return;
    this.amplitude *= Math.exp(-this.physics.damping * dtSeconds);
    this.phase += this.physics.angularFrequency * dtSeconds;
    if (this.amplitude < MIN_AMPLITUDE) this.amplitude = 0;
  }

  get displacement(): number {
    // 以 cos 起始，使撥弦瞬間位移最大且朝手指移動方向。
    return this.direction * this.amplitude * Math.cos(this.phase);
  }

  toVisual(canvas: Size): StringVisual {
    return {
      ...this.getEndpoints(canvas),
      displacement: this.displacement,
      pluckRatio: this.pluckRatio,
      energy: this.amplitude / this.physics.maxAmplitude,
      pitch: this.pitch,
      label: this.note.name,
    };
  }
}
