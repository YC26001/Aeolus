import type { Note } from '../constants/scales';
import type { StringVisual } from '../types';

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
const MIN_PLUCK_RATIO = 0.05;
const MAX_PLUCK_RATIO = 0.95;

export interface PluckEvent {
  readonly note: Note;
  /** 0~1 */
  readonly velocity: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * 單根虛擬琴弦：以「畫布寬度百分比」定位（不寫死像素），
 * 負責手指穿越判定與阻尼震動計算。
 */
export class VirtualString {
  private amplitude = 0;
  private phase = 0;
  private direction = 1;
  private pluckRatio = 0.5;
  private lastTriggerMs = Number.NEGATIVE_INFINITY;

  constructor(
    readonly note: Note,
    /** 0~1，琴弦在畫布寬度上的相對位置。 */
    readonly xRatio: number,
    private readonly physics: StringPhysicsConfig = DEFAULT_STRING_PHYSICS,
  ) {}

  getX(canvasWidth: number): number {
    return this.xRatio * canvasWidth;
  }

  /**
   * 判斷指尖在兩幀之間是否左右穿越此弦。
   * 以線段兩端點相對於弦的位置正負號判定，因此快速揮動跳過弦也能偵測到。
   */
  tryPluck(
    previousX: number,
    currentX: number,
    currentY: number,
    canvas: { width: number; height: number },
    elapsedMs: number,
    nowMs: number,
  ): PluckEvent | null {
    const stringX = this.getX(canvas.width);
    const before = previousX - stringX;
    const after = currentX - stringX;
    const crossed = before !== 0 && (before < 0) !== (after < 0);
    if (!crossed) return null;
    if (nowMs - this.lastTriggerMs < this.physics.retriggerCooldownMs) return null;
    this.lastTriggerMs = nowMs;

    const seconds = Math.max(elapsedMs, 1) / MS_PER_SECOND;
    const speed = Math.abs(currentX - previousX) / seconds;

    this.amplitude = clamp(
      speed * this.physics.speedToAmplitude,
      this.physics.maxAmplitude * MIN_PLUCK_AMPLITUDE_RATIO,
      this.physics.maxAmplitude,
    );
    this.direction = Math.sign(after) || 1;
    this.phase = 0;
    this.pluckRatio = clamp(
      currentY / Math.max(canvas.height, 1),
      MIN_PLUCK_RATIO,
      MAX_PLUCK_RATIO,
    );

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

  toVisual(canvasWidth: number): StringVisual {
    return {
      x: this.getX(canvasWidth),
      displacement: this.displacement,
      pluckRatio: this.pluckRatio,
      energy: this.amplitude / this.physics.maxAmplitude,
      label: this.note.name,
    };
  }
}
