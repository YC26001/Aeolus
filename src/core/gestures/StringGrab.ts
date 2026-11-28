import type { VirtualString } from '../physics/VirtualString';
import type { Point, Size } from '../types';

export interface StringGrabConfig {
  /** 捏合點距離琴弦多近才能抓住（CSS px）。 */
  readonly grabRadius: number;
  /** 放開時手速超過此值（px/秒）視為甩出。 */
  readonly throwSpeed: number;
  /** 邊緣刪除區寬度：畫布短邊的比例。 */
  readonly edgeZoneRatio: number;
  /** 邊緣刪除區最小寬度（CSS px）。 */
  readonly minEdgeZonePx: number;
  /** 計算手速使用的時間窗（毫秒）。 */
  readonly velocityWindowMs: number;
  /** 拖出畫面刪除時，若手速太慢則以此速度（px/秒）往外飛。 */
  readonly exitSpeed: number;
}

export const DEFAULT_STRING_GRAB: StringGrabConfig = {
  grabRadius: 40,
  throwSpeed: 1600,
  edgeZoneRatio: 0.1,
  minEdgeZonePx: 48,
  velocityWindowMs: 120,
  exitSpeed: 1400,
};

interface Sample {
  readonly point: Point;
  readonly timeMs: number;
}

const ORIGIN: Point = { x: 0, y: 0 };

/**
 * 單手捏住琴弦：琴弦跟著手平移；放開時若在畫面邊緣刪除區內、
 * 或手速超過門檻（甩出），則琴弦飛出並刪除，否則彈回原位。
 */
export class StringGrab {
  private target: VirtualString | null = null;
  private owner: string | null = null;
  private origin: Point = ORIGIN;
  private samples: Sample[] = [];

  constructor(private readonly config: StringGrabConfig = DEFAULT_STRING_GRAB) {}

  get isActive(): boolean {
    return this.target !== null;
  }

  get handId(): string | null {
    return this.owner;
  }

  get string(): VirtualString | null {
    return this.target;
  }

  /** 找出捏合點附近最近、可抓取的琴弦。 */
  findGrabbable(
    strings: readonly VirtualString[],
    point: Point,
    canvas: Size,
  ): VirtualString | null {
    let best: VirtualString | null = null;
    let bestDistance = this.config.grabRadius;
    for (const string of strings) {
      if (!string.motion.isInteractive) continue;
      const distance = string.distanceTo(point, canvas);
      if (distance <= bestDistance) {
        best = string;
        bestDistance = distance;
      }
    }
    return best;
  }

  begin(string: VirtualString, handId: string, point: Point, nowMs: number): void {
    this.target = string;
    this.owner = handId;
    // 從琴弦目前位置（可能仍在彈回途中）接手，避免跳動。
    const current = string.motion.offset;
    this.origin = { x: point.x - current.x, y: point.y - current.y };
    this.samples = [{ point, timeMs: nowMs }];
    string.motion.hold(current);
  }

  move(point: Point, nowMs: number): void {
    if (!this.target) return;
    this.target.motion.hold({ x: point.x - this.origin.x, y: point.y - this.origin.y });
    this.samples.push({ point, timeMs: nowMs });
    const cutoff = nowMs - this.config.velocityWindowMs;
    while (this.samples.length > 2 && this.samples[0].timeMs < cutoff) this.samples.shift();
  }

  edgeZoneSize(canvas: Size): number {
    return Math.max(
      this.config.minEdgeZonePx,
      Math.min(canvas.width, canvas.height) * this.config.edgeZoneRatio,
    );
  }

  /** 此刻放開是否會刪除。 */
  isArmed(canvas: Size): boolean {
    return this.isInEdgeZone(canvas) || this.speed() >= this.config.throwSpeed;
  }

  /** 結束抓取，回傳是否刪除（刪除時琴弦開始飛出）。 */
  release(canvas: Size): boolean {
    const string = this.target;
    if (!string) return false;
    const armed = this.isArmed(canvas);
    if (armed) string.motion.launch(this.exitVelocity(canvas));
    else string.motion.release();
    this.reset();
    return armed;
  }

  /** 取消抓取（例如另一手也捏合要建立琴弦）：彈回原位。 */
  cancel(): void {
    this.target?.motion.release();
    this.reset();
  }

  private reset(): void {
    this.target = null;
    this.owner = null;
    this.samples = [];
  }

  private get lastPoint(): Point | null {
    return this.samples.at(-1)?.point ?? null;
  }

  private isInEdgeZone(canvas: Size): boolean {
    const p = this.lastPoint;
    if (!p) return false;
    const zone = this.edgeZoneSize(canvas);
    return p.x < zone || p.y < zone || p.x > canvas.width - zone || p.y > canvas.height - zone;
  }

  private velocity(): Point {
    const first = this.samples[0];
    const last = this.samples.at(-1);
    if (!first || !last || last.timeMs <= first.timeMs) return ORIGIN;
    const seconds = (last.timeMs - first.timeMs) / 1000;
    return { x: (last.point.x - first.point.x) / seconds, y: (last.point.y - first.point.y) / seconds };
  }

  private speed(): number {
    const v = this.velocity();
    return Math.hypot(v.x, v.y);
  }

  /** 甩出用手速；拖到邊緣但手速不足時，從畫面中心往手的方向飛出。 */
  private exitVelocity(canvas: Size): Point {
    const v = this.velocity();
    const speed = Math.hypot(v.x, v.y);
    if (speed >= this.config.exitSpeed) return v;
    const p = this.lastPoint ?? ORIGIN;
    const dx = p.x - canvas.width / 2;
    const dy = p.y - canvas.height / 2;
    const length = Math.hypot(dx, dy) || 1;
    return { x: (dx / length) * this.config.exitSpeed, y: (dy / length) * this.config.exitSpeed };
  }
}
