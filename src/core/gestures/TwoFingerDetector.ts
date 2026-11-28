import { HandLandmark } from '../constants/landmarks';
import type { Point, ProjectedHand } from '../types';

export interface TwoFingerConfig {
  /** 指尖到手腕距離 / 第二關節到手腕距離 高於此值視為伸直。 */
  readonly extendedRatio: number;
  /** 指尖到手腕距離 / 第二關節到手腕距離 低於此值視為彎曲。 */
  readonly foldedRatio: number;
  /** 食指與中指指尖距離 / 手掌尺寸 低於此值進入「併攏」。 */
  readonly enterGapRatio: number;
  /** 高於此值離開「併攏」（遲滯）。 */
  readonly exitGapRatio: number;
}

export const DEFAULT_TWO_FINGER_CONFIG: TwoFingerConfig = {
  extendedRatio: 1.1,
  foldedRatio: 1.05,
  enterGapRatio: 0.3,
  exitGapRatio: 0.42,
};

export interface TwoFingerState {
  readonly isActive: boolean;
  /** 食指與中指指尖的中點。 */
  readonly point: Point;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * 偵測「食指與中指伸直併攏，無名指與小指彎起」的手勢（設定頁捲動用）。
 * 以手掌尺寸正規化，並以遲滯避免邊界抖動。
 */
export class TwoFingerDetector {
  private readonly active = new Map<string, boolean>();

  constructor(private readonly config: TwoFingerConfig = DEFAULT_TWO_FINGER_CONFIG) {}

  update(hands: readonly ProjectedHand[]): ReadonlyMap<string, TwoFingerState> {
    const result = new Map<string, TwoFingerState>();

    for (const hand of hands) {
      const p = (index: number) => hand.points[index];
      const wrist = p(HandLandmark.WRIST);
      const middleMcp = p(HandLandmark.MIDDLE_FINGER_MCP);
      const indexTip = p(HandLandmark.INDEX_FINGER_TIP);
      const indexPip = p(HandLandmark.INDEX_FINGER_PIP);
      const middleTip = p(HandLandmark.MIDDLE_FINGER_TIP);
      const middlePip = p(HandLandmark.MIDDLE_FINGER_PIP);
      const ringTip = p(HandLandmark.RING_FINGER_TIP);
      const ringPip = p(HandLandmark.RING_FINGER_PIP);
      const pinkyTip = p(HandLandmark.PINKY_TIP);
      const pinkyPip = p(HandLandmark.PINKY_PIP);
      if (
        !wrist || !middleMcp || !indexTip || !indexPip || !middleTip ||
        !middlePip || !ringTip || !ringPip || !pinkyTip || !pinkyPip
      ) {
        continue;
      }

      const reach = (tip: Point, pip: Point) => distance(wrist, tip) / Math.max(distance(wrist, pip), 1);
      const extended =
        reach(indexTip, indexPip) > this.config.extendedRatio &&
        reach(middleTip, middlePip) > this.config.extendedRatio;
      const othersFolded =
        reach(ringTip, ringPip) < this.config.foldedRatio &&
        reach(pinkyTip, pinkyPip) < this.config.foldedRatio;

      const palmSize = Math.max(distance(wrist, middleMcp), 1);
      const gap = distance(indexTip, middleTip) / palmSize;
      const wasActive = this.active.get(hand.id) ?? false;
      const threshold = wasActive ? this.config.exitGapRatio : this.config.enterGapRatio;
      const isActive = extended && othersFolded && gap < threshold;

      this.active.set(hand.id, isActive);
      result.set(hand.id, {
        isActive,
        point: { x: (indexTip.x + middleTip.x) / 2, y: (indexTip.y + middleTip.y) / 2 },
      });
    }

    for (const id of this.active.keys()) {
      if (!result.has(id)) this.active.delete(id);
    }
    return result;
  }

  reset(): void {
    this.active.clear();
  }
}
