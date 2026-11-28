import type { VirtualString } from '../physics/VirtualString';
import type { Point, Size } from '../types';

export interface StringGrabConfig {
  /** 捏合點距離琴弦多近才能抓住（CSS px）。 */
  readonly grabRadius: number;
  /** 放開時移動距離小於此值（CSS px）視為沒有移動，琴弦彈回原位。 */
  readonly moveThreshold: number;
}

export const DEFAULT_STRING_GRAB: StringGrabConfig = {
  grabRadius: 40,
  moveThreshold: 5,
};

/**
 * 單手捏住琴弦並拖動：琴弦跟著手平移，放開後留在新位置。
 * 移動距離不到門檻時視為沒有移動（避免捏一下、手抖就讓琴弦偏移）。
 */
export class StringGrab {
  private target: VirtualString | null = null;
  private owner: string | null = null;
  /** 抓取時的手位置減去琴弦當下的位移，之後位移 = 手位置 - origin。 */
  private origin: Point = { x: 0, y: 0 };
  private startPoint: Point = { x: 0, y: 0 };
  private lastPoint: Point = { x: 0, y: 0 };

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

  begin(string: VirtualString, handId: string, point: Point): void {
    this.target = string;
    this.owner = handId;
    // 從琴弦目前位置（可能仍在彈回途中）接手，避免跳動。
    const current = string.motion.offset;
    this.origin = { x: point.x - current.x, y: point.y - current.y };
    this.startPoint = point;
    this.lastPoint = point;
    string.motion.hold(current);
  }

  move(point: Point): void {
    if (!this.target) return;
    this.lastPoint = point;
    this.target.motion.hold({ x: point.x - this.origin.x, y: point.y - this.origin.y });
  }

  /** 放開：移動超過門檻則固定在新位置（回傳 true），否則彈回（回傳 false）。 */
  release(canvas: Size): boolean {
    const string = this.target;
    if (!string) return false;
    const moved = Math.hypot(this.lastPoint.x - this.startPoint.x, this.lastPoint.y - this.startPoint.y);
    const committed = moved >= this.config.moveThreshold;
    if (committed) string.commitOffset(canvas);
    else string.motion.release();
    this.reset();
    return committed;
  }

  /** 取消抓取（例如另一手也捏合要建立琴弦）：彈回原位。 */
  cancel(): void {
    this.target?.motion.release();
    this.reset();
  }

  private reset(): void {
    this.target = null;
    this.owner = null;
  }
}
