import type { Point } from '../types';

/** 2D 外積 (b - a) × (p - a)，正負號代表 p 在有向線段 a→b 的哪一側。 */
export const cross = (a: Point, b: Point, p: Point): number =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

/** 點 p 到線段 a→b 的最短距離。 */
export const distanceToSegment = (p: Point, a: Point, b: Point): number => {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lengthSq = abx * abx + aby * aby;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lengthSq));
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
};

export interface SegmentCrossing {
  /** 移動後位於琴弦哪一側（+1 / -1），用於震動方向。 */
  readonly side: number;
  /** 交點在 a→b 上的參數（0~1）。 */
  readonly t: number;
}

/**
 * 判斷移動軌跡 p→q 是否穿越線段 a→b。
 * 兩組外積異號即相交，因此快速移動跳過線段也能偵測到。
 */
export const segmentCrossing = (a: Point, b: Point, p: Point, q: Point): SegmentCrossing | null => {
  const sideBefore = cross(a, b, p);
  const sideAfter = cross(a, b, q);
  if (sideBefore === 0 || sideBefore > 0 === sideAfter > 0) return null;

  const endA = cross(p, q, a);
  const endB = cross(p, q, b);
  if (endA > 0 === endB > 0) return null;

  // 外積對 t 線性：解 endA + t(endB - endA) = 0。
  return { side: Math.sign(sideAfter) || 1, t: endA / (endA - endB) };
};
