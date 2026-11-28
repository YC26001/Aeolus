import { HandLandmark } from '../constants/landmarks';
import type { Point, ProjectedHand } from '../types';

export interface PinchConfig {
  /** 拇指–食指距離 / 手掌尺寸 低於此值時進入捏合。 */
  readonly enterRatio: number;
  /** 高於此值時離開捏合（遲滯，避免邊界抖動）。 */
  readonly exitRatio: number;
}

export const DEFAULT_PINCH_CONFIG: PinchConfig = {
  enterRatio: 0.35,
  exitRatio: 0.5,
};

export interface PinchState {
  readonly isPinching: boolean;
  /** 拇指尖與食指尖的中點（畫布座標）。 */
  readonly point: Point;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * 捏合手勢偵測。以「手腕到中指根部」的距離作為手掌尺寸做正規化，
 * 讓手靠近或遠離鏡頭時判定門檻一致。
 */
export class PinchDetector {
  private readonly pinching = new Map<string, boolean>();

  constructor(private readonly config: PinchConfig = DEFAULT_PINCH_CONFIG) {}

  update(hands: readonly ProjectedHand[]): ReadonlyMap<string, PinchState> {
    const result = new Map<string, PinchState>();

    for (const hand of hands) {
      const thumb = hand.points[HandLandmark.THUMB_TIP];
      const index = hand.points[HandLandmark.INDEX_FINGER_TIP];
      const wrist = hand.points[HandLandmark.WRIST];
      const middleMcp = hand.points[HandLandmark.MIDDLE_FINGER_MCP];
      if (!thumb || !index || !wrist || !middleMcp) continue;

      const palmSize = Math.max(distance(wrist, middleMcp), 1);
      const ratio = distance(thumb, index) / palmSize;
      const wasPinching = this.pinching.get(hand.id) ?? false;
      const isPinching = wasPinching ? ratio < this.config.exitRatio : ratio < this.config.enterRatio;

      this.pinching.set(hand.id, isPinching);
      result.set(hand.id, { isPinching, point: midpoint(thumb, index) });
    }

    for (const id of this.pinching.keys()) {
      if (!result.has(id)) this.pinching.delete(id);
    }
    return result;
  }

  reset(): void {
    this.pinching.clear();
  }
}
