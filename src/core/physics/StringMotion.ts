import type { Point } from '../types';

/**
 * 琴弦整體位移的狀態：
 *   rest       靜止於原位
 *   held       被單手捏住，跟著手移動
 *   returning  放開但移動太少，彈回原位
 *   flying     被刪除，沿劃過方向飛出並淡出
 */
export type MotionMode = 'rest' | 'held' | 'returning' | 'flying';

export interface StringMotionConfig {
  /** 彈回原位的指數速率（1/秒）。 */
  readonly returnRate: number;
  /** 飛出時每秒減少的不透明度。 */
  readonly fadeRate: number;
}

export const DEFAULT_STRING_MOTION: StringMotionConfig = {
  returnRate: 14,
  fadeRate: 2.2,
};

const REST_EPSILON_PX = 0.5;
const ORIGIN: Point = { x: 0, y: 0 };

/** 只負責琴弦的整體平移、彈回與飛出淡出（像素位移，與震動物理分離）。 */
export class StringMotion {
  private mode: MotionMode = 'rest';
  private offsetPx: Point = ORIGIN;
  private velocity: Point = ORIGIN;
  private alpha = 1;

  constructor(private readonly config: StringMotionConfig = DEFAULT_STRING_MOTION) {}

  get offset(): Point {
    return this.offsetPx;
  }

  get opacity(): number {
    return this.alpha;
  }

  get isHeld(): boolean {
    return this.mode === 'held';
  }

  /** 可被撥奏／抓取（不在手中、也不在飛出途中）。 */
  get isInteractive(): boolean {
    return this.mode === 'rest' || this.mode === 'returning';
  }

  /** 飛出且完全淡出，可從場景移除。 */
  get isGone(): boolean {
    return this.mode === 'flying' && this.alpha <= 0;
  }

  get isLeaving(): boolean {
    return this.mode === 'flying';
  }

  hold(offset: Point): void {
    this.mode = 'held';
    this.offsetPx = offset;
  }

  release(): void {
    this.mode = 'returning';
  }

  /** 位移已併入琴弦本身的位置：歸零並回到靜止。 */
  settle(): void {
    this.offsetPx = ORIGIN;
    this.mode = 'rest';
  }

  launch(velocity: Point): void {
    this.mode = 'flying';
    this.velocity = velocity;
  }

  update(dtSeconds: number): void {
    switch (this.mode) {
      case 'returning': {
        const decay = Math.exp(-this.config.returnRate * dtSeconds);
        this.offsetPx = { x: this.offsetPx.x * decay, y: this.offsetPx.y * decay };
        if (Math.hypot(this.offsetPx.x, this.offsetPx.y) < REST_EPSILON_PX) {
          this.offsetPx = ORIGIN;
          this.mode = 'rest';
        }
        break;
      }
      case 'flying':
        this.offsetPx = {
          x: this.offsetPx.x + this.velocity.x * dtSeconds,
          y: this.offsetPx.y + this.velocity.y * dtSeconds,
        };
        this.alpha = Math.max(0, this.alpha - this.config.fadeRate * dtSeconds);
        break;
      default:
        break;
    }
  }
}
