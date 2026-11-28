import { HandLandmark } from '../constants/landmarks';
import type { Point, ProjectedHand } from '../types';

export interface ThreeFingerConfig {
  /** 指尖到手腕距離 / 第二關節到手腕距離 高於此值視為伸直。 */
  readonly extendedRatio: number;
  /** 相鄰指尖距離 / 手掌尺寸 低於此值進入「併攏」。 */
  readonly enterGapRatio: number;
  /** 高於此值離開「併攏」（遲滯）。 */
  readonly exitGapRatio: number;
  /**
   * 小指指尖到手腕距離 / 小指第二關節到手腕距離 低於此值視為彎曲。
   * 要求小指彎曲，避免手掌自然攤平時誤判為刪除手勢。
   */
  readonly pinkyFoldedRatio: number;
}

export const DEFAULT_THREE_FINGER_CONFIG: ThreeFingerConfig = {
  extendedRatio: 1.1,
  enterGapRatio: 0.3,
  exitGapRatio: 0.42,
  pinkyFoldedRatio: 1.05,
};

export interface ThreeFingerState {
  readonly isActive: boolean;
  /** 中指指尖：三指的中心，作為刪除軌跡點。 */
  readonly point: Point;
}

const FINGERS = [
  { tip: HandLandmark.INDEX_FINGER_TIP, pip: HandLandmark.INDEX_FINGER_PIP },
  { tip: HandLandmark.MIDDLE_FINGER_TIP, pip: HandLandmark.MIDDLE_FINGER_PIP },
  { tip: HandLandmark.RING_FINGER_TIP, pip: HandLandmark.RING_FINGER_PIP },
] as const;

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * 偵測「食指、中指、無名指伸直併攏，小指彎曲」的手勢（刪除琴弦用）。
 * 以手掌尺寸正規化，並以遲滯避免邊界抖動。
 */
export class ThreeFingerDetector {
  private readonly active = new Map<string, boolean>();

  constructor(private readonly config: ThreeFingerConfig = DEFAULT_THREE_FINGER_CONFIG) {}

  update(hands: readonly ProjectedHand[]): ReadonlyMap<string, ThreeFingerState> {
    const result = new Map<string, ThreeFingerState>();

    for (const hand of hands) {
      const wrist = hand.points[HandLandmark.WRIST];
      const middleMcp = hand.points[HandLandmark.MIDDLE_FINGER_MCP];
      const pinkyTip = hand.points[HandLandmark.PINKY_TIP];
      const pinkyPip = hand.points[HandLandmark.PINKY_PIP];
      const fingers = FINGERS.map(({ tip, pip }) => ({ tip: hand.points[tip], pip: hand.points[pip] }));
      if (!wrist || !middleMcp || !pinkyTip || !pinkyPip || fingers.some((f) => !f.tip || !f.pip)) {
        continue;
      }

      const palmSize = Math.max(distance(wrist, middleMcp), 1);
      const allExtended = fingers.every(
        (f) => distance(wrist, f.tip) > distance(wrist, f.pip) * this.config.extendedRatio,
      );
      const pinkyFolded =
        distance(wrist, pinkyTip) < distance(wrist, pinkyPip) * this.config.pinkyFoldedRatio;
      const maxGap =
        Math.max(distance(fingers[0].tip, fingers[1].tip), distance(fingers[1].tip, fingers[2].tip)) /
        palmSize;

      const wasActive = this.active.get(hand.id) ?? false;
      const threshold = wasActive ? this.config.exitGapRatio : this.config.enterGapRatio;
      const isActive = allExtended && pinkyFolded && maxGap < threshold;

      this.active.set(hand.id, isActive);
      result.set(hand.id, { isActive, point: fingers[1].tip });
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
