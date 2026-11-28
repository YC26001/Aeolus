import { HandLandmark } from '../constants/landmarks';
import type { NormalizedPoint, Size, TrackedHand } from '../types';

export interface HandDepthConfig {
  /**
   * 手掌長度（手腕→中指根部，以視訊短邊正規化）在此值以下視為最遠（遠近度 0）。
   * 一般視角鏡頭約對應 2 公尺。
   */
  readonly farPalmRatio: number;
  /** 手掌長度在此值以上視為最近（遠近度 1），約對應 35 公分。 */
  readonly nearPalmRatio: number;
  /** 指數平滑係數（0~1，越大越即時）。 */
  readonly smoothing: number;
  /** 門檻遲滯寬度（遠近度單位），避免在臨界距離忽響忽不響。 */
  readonly hysteresis: number;
}

export const DEFAULT_HAND_DEPTH: HandDepthConfig = {
  farPalmRatio: 0.06,
  nearPalmRatio: 0.35,
  smoothing: 0.3,
  hysteresis: 0.04,
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * 以手掌在影像中的大小估算手與鏡頭的遠近（單鏡頭無真實深度）。
 * 回傳「遠近度」0~1：0 = 很遠，1 = 很近。
 */
export class HandDepthEstimator {
  private readonly nearness = new Map<string, number>();
  private readonly withinRange = new Map<string, boolean>();

  constructor(private readonly config: HandDepthConfig = DEFAULT_HAND_DEPTH) {}

  update(hands: readonly TrackedHand[], video: Size): ReadonlyMap<string, number> {
    const seen = new Set<string>();
    for (const hand of hands) {
      const wrist = hand.landmarks[HandLandmark.WRIST];
      const middleMcp = hand.landmarks[HandLandmark.MIDDLE_FINGER_MCP];
      if (!wrist || !middleMcp) continue;
      seen.add(hand.id);

      const raw = this.toNearness(this.palmRatio(wrist, middleMcp, video));
      const previous = this.nearness.get(hand.id);
      const smoothed = previous === undefined ? raw : previous + (raw - previous) * this.config.smoothing;
      this.nearness.set(hand.id, smoothed);
    }
    for (const id of [...this.nearness.keys()]) {
      if (!seen.has(id)) {
        this.nearness.delete(id);
        this.withinRange.delete(id);
      }
    }
    return this.nearness;
  }

  nearnessOf(handId: string): number | null {
    return this.nearness.get(handId) ?? null;
  }

  /** 遠近度是否達到門檻（含遲滯）。minNearness ≤ 0 時永遠成立。 */
  isWithin(handId: string, minNearness: number): boolean {
    if (minNearness <= 0) return true;
    const value = this.nearness.get(handId) ?? 0;
    const was = this.withinRange.get(handId) ?? false;
    const half = this.config.hysteresis / 2;
    const isWithin = was ? value >= minNearness - half : value >= minNearness + half;
    this.withinRange.set(handId, isWithin);
    return isWithin;
  }

  reset(): void {
    this.nearness.clear();
    this.withinRange.clear();
  }

  /** 以視訊像素計算長度後除以短邊，讓橫向／直向影像的結果一致。 */
  private palmRatio(a: NormalizedPoint, b: NormalizedPoint, video: Size): number {
    const shortSide = Math.max(Math.min(video.width, video.height), 1);
    return Math.hypot((a.x - b.x) * video.width, (a.y - b.y) * video.height) / shortSide;
  }

  private toNearness(palmRatio: number): number {
    const { farPalmRatio, nearPalmRatio } = this.config;
    return clamp01((palmRatio - farPalmRatio) / (nearPalmRatio - farPalmRatio));
  }
}
