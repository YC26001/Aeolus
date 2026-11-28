import type { Point, Size } from '../types';

export interface PinchStringConfig {
  /** 琴弦長度 / 畫布長邊 的比例下限，對應張力 0。 */
  readonly minLengthRatio: number;
  /** 比例上限，對應張力 1。 */
  readonly maxLengthRatio: number;
  /** 鬆手後振幅衰減速率（1/秒）。 */
  readonly damping: number;
  /** 視覺震動角頻率（rad/秒）。 */
  readonly angularFrequency: number;
  /** 鬆手回彈的最大振幅（CSS px）。 */
  readonly releaseAmplitude: number;
  /** 握持時隨張力增加的細微顫動（CSS px）。 */
  readonly holdShimmer: number;
}

export const DEFAULT_PINCH_STRING: PinchStringConfig = {
  minLengthRatio: 0.12,
  maxLengthRatio: 0.75,
  damping: 2.6,
  angularFrequency: 46,
  releaseAmplitude: 34,
  holdShimmer: 2.5,
};

const MIN_AMPLITUDE = 0.05;
const MIN_RELEASE_RATIO = 0.4;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export interface PinchStringSnapshot {
  readonly a: Point;
  readonly b: Point;
  readonly displacement: number;
  /** 0~1，鬆手後的震動能量；握持時為 1。 */
  readonly energy: number;
  /** 0~1，由琴弦長度換算的張力。 */
  readonly tension: number;
  readonly held: boolean;
}

/**
 * 由雙手捏合點拉出的琴弦：長度決定張力（音高），
 * 鬆手後以阻尼正弦回彈並淡出。
 */
export class PinchString {
  private a: Point | null = null;
  private b: Point | null = null;
  private held = false;
  private tension = 0;
  private amplitude = 0;
  private phase = 0;

  constructor(private readonly config: PinchStringConfig = DEFAULT_PINCH_STRING) {}

  get isHeld(): boolean {
    return this.held;
  }

  get currentTension(): number {
    return this.tension;
  }

  /** 更新握持中的端點，回傳目前張力（0~1）。 */
  hold(a: Point, b: Point, viewport: Size): number {
    this.a = a;
    this.b = b;
    this.held = true;
    const longSide = Math.max(viewport.width, viewport.height, 1);
    const ratio = Math.hypot(b.x - a.x, b.y - a.y) / longSide;
    const { minLengthRatio, maxLengthRatio } = this.config;
    this.tension = clamp01((ratio - minLengthRatio) / (maxLengthRatio - minLengthRatio));
    return this.tension;
  }

  /** 鬆手：開始回彈震動，回傳鬆手當下的張力。 */
  release(): number {
    this.held = false;
    this.phase = 0;
    this.amplitude =
      this.config.releaseAmplitude * (MIN_RELEASE_RATIO + (1 - MIN_RELEASE_RATIO) * this.tension);
    return this.tension;
  }

  update(dtSeconds: number): void {
    this.phase += this.config.angularFrequency * dtSeconds;
    if (this.held || this.amplitude === 0) return;
    this.amplitude *= Math.exp(-this.config.damping * dtSeconds);
    if (this.amplitude < MIN_AMPLITUDE) {
      this.amplitude = 0;
      this.a = null;
      this.b = null;
    }
  }

  snapshot(): PinchStringSnapshot | null {
    if (!this.a || !this.b) return null;
    const amplitude = this.held ? this.config.holdShimmer * this.tension : this.amplitude;
    return {
      a: this.a,
      b: this.b,
      displacement: amplitude * Math.cos(this.phase),
      energy: this.held ? 1 : this.amplitude / this.config.releaseAmplitude,
      tension: this.tension,
      held: this.held,
    };
  }

  reset(): void {
    this.a = null;
    this.b = null;
    this.held = false;
    this.amplitude = 0;
  }
}
