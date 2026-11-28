import type { Note } from '../constants/scales';
import type { NormalizedPoint, Point, SavedString, Size, StringHighlight, StringVisual } from '../types';
import { distanceToSegment, segmentCrossing } from './geometry';
import { StringMotion } from './StringMotion';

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
  /** 被抓取時的整體平移、彈回與飛出。 */
  readonly motion = new StringMotion();

  constructor(
    readonly note: Note,
    /** 端點 A（0~1，相對於畫布寬高）。移動琴弦時會更新。 */
    private start: NormalizedPoint,
    /** 端點 B（0~1，相對於畫布寬高）。 */
    private end: NormalizedPoint,
    /** 0~1，音高在音階中的相對位置。 */
    private readonly pitch: number,
    private readonly physics: StringPhysicsConfig = DEFAULT_STRING_PHYSICS,
  ) {}

  static fromSaved(saved: SavedString, physics: StringPhysicsConfig = DEFAULT_STRING_PHYSICS): VirtualString {
    return new VirtualString(saved.note, saved.start, saved.end, saved.pitch, physics);
  }

  /** 可保存的資料（不含抓取中尚未放開的平移）。 */
  toSaved(): SavedString {
    return {
      note: { name: this.note.name, frequency: this.note.frequency },
      start: this.start,
      end: this.end,
      pitch: this.pitch,
    };
  }

  /** 目前端點（含抓取／飛出造成的平移）。 */
  getEndpoints(canvas: Size): { a: Point; b: Point } {
    const { x: dx, y: dy } = this.motion.offset;
    return {
      a: { x: this.start.x * canvas.width + dx, y: this.start.y * canvas.height + dy },
      b: { x: this.end.x * canvas.width + dx, y: this.end.y * canvas.height + dy },
    };
  }

  /** 把目前的平移併入端點（轉回畫布比例），琴弦就此停在新位置。 */
  commitOffset(canvas: Size): void {
    const { x: dx, y: dy } = this.motion.offset;
    const rx = dx / Math.max(canvas.width, 1);
    const ry = dy / Math.max(canvas.height, 1);
    this.start = { x: this.start.x + rx, y: this.start.y + ry };
    this.end = { x: this.end.x + rx, y: this.end.y + ry };
    this.motion.settle();
  }

  distanceTo(point: Point, canvas: Size): number {
    const { a, b } = this.getEndpoints(canvas);
    return distanceToSegment(point, a, b);
  }

  /** 直接激發震動（例如建立琴弦當下），並在 guardMs 內忽略撥弦。 */
  excite(velocity: number, nowMs: number, guardMs: number): void {
    this.amplitude = this.physics.maxAmplitude * clamp(velocity, MIN_PLUCK_AMPLITUDE_RATIO, 1);
    this.phase = 0;
    this.direction = 1;
    this.pluckRatio = CENTER_RATIO;
    this.ignoreUntilMs = nowMs + guardMs;
  }

  /** 軌跡 previous→current 是否穿越此弦（不改變狀態，用於刪除判定）。 */
  isCrossedBy(previous: Point, current: Point, canvas: Size): boolean {
    if (!this.motion.isInteractive) return false;
    const { a, b } = this.getEndpoints(canvas);
    return segmentCrossing(a, b, previous, current) !== null;
  }

  /** 判斷指尖從 previous 移到 current 的軌跡是否穿越此弦，穿越則激發震動。 */
  tryPluck(
    previous: Point,
    current: Point,
    canvas: Size,
    elapsedMs: number,
    nowMs: number,
  ): PluckEvent | null {
    if (!this.motion.isInteractive || nowMs < this.ignoreUntilMs) return null;
    const { a, b } = this.getEndpoints(canvas);
    const crossing = segmentCrossing(a, b, previous, current);
    if (!crossing) return null;

    this.ignoreUntilMs = nowMs + this.physics.retriggerCooldownMs;

    const seconds = Math.max(elapsedMs, 1) / MS_PER_SECOND;
    const speed = Math.hypot(current.x - previous.x, current.y - previous.y) / seconds;

    this.amplitude = clamp(
      speed * this.physics.speedToAmplitude,
      this.physics.maxAmplitude * MIN_PLUCK_AMPLITUDE_RATIO,
      this.physics.maxAmplitude,
    );
    this.direction = crossing.side;
    this.phase = 0;
    this.pluckRatio = clamp(crossing.t, 0, 1);

    return {
      note: this.note,
      velocity: clamp(speed / this.physics.fullVelocitySpeed, 0, 1),
    };
  }

  /** 推進物理狀態（dt 為秒）。 */
  update(dtSeconds: number): void {
    this.motion.update(dtSeconds);
    if (this.amplitude === 0) return;
    this.amplitude *= Math.exp(-this.physics.damping * dtSeconds);
    this.phase += this.physics.angularFrequency * dtSeconds;
    if (this.amplitude < MIN_AMPLITUDE) this.amplitude = 0;
  }

  get displacement(): number {
    // 以 cos 起始，使撥弦瞬間位移最大且朝手指移動方向。
    return this.direction * this.amplitude * Math.cos(this.phase);
  }

  toVisual(canvas: Size, highlight: StringHighlight = 'none'): StringVisual {
    return {
      ...this.getEndpoints(canvas),
      displacement: this.displacement,
      pluckRatio: this.pluckRatio,
      energy: this.amplitude / this.physics.maxAmplitude,
      pitch: this.pitch,
      label: this.note.name,
      opacity: this.motion.opacity,
      highlight,
    };
  }
}
