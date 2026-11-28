import { HandLandmark } from '../constants/landmarks';
import type { NormalizedPoint, Size, TrackedHand } from '../types';

/**
 * 遠近校正：分別記錄手在「最近」與「最遠」位置時的手掌大小
 * （以視訊短邊正規化的長度）。最近的手掌一定比較大。
 */
export interface DepthCalibration {
  readonly nearSize: number;
  readonly farSize: number;
}

/**
 * 預設校正，約對應 10 公分～70 公分。
 * 依一般前鏡頭視角估算：手掌大小 × 距離(cm) ≈ 10。
 */
const PALM_SIZE_TIMES_CM = 10;
const DEFAULT_NEAR_CM = 10;
const DEFAULT_FAR_CM = 70;
export const DEFAULT_DEPTH_CALIBRATION: DepthCalibration = {
  nearSize: PALM_SIZE_TIMES_CM / DEFAULT_NEAR_CM,
  farSize: PALM_SIZE_TIMES_CM / DEFAULT_FAR_CM,
};

/** 近點手掌至少要比遠點大這個倍數，校正才有意義。 */
export const MIN_CALIBRATION_RATIO = 1.15;

export interface HandDepthConfig {
  /** 指數平滑係數（0~1，越大越即時）。 */
  readonly smoothing: number;
  /** 門檻遲滯寬度（遠近度單位），避免在臨界距離忽響忽不響。 */
  readonly hysteresis: number;
}

export const DEFAULT_HAND_DEPTH: HandDepthConfig = {
  smoothing: 0.35,
  hysteresis: 0.04,
};

/** 用來衡量手掌大小的骨段：手腕到三個指根，取最長者以降低手掌傾斜造成的縮短。 */
const PALM_BONES = [
  [HandLandmark.WRIST, HandLandmark.INDEX_FINGER_MCP],
  [HandLandmark.WRIST, HandLandmark.MIDDLE_FINGER_MCP],
  [HandLandmark.WRIST, HandLandmark.PINKY_MCP],
] as const;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export const isValidCalibration = (c: DepthCalibration): boolean =>
  c.farSize > 0 && c.nearSize >= c.farSize * MIN_CALIBRATION_RATIO;

/**
 * 以手掌在影像中的大小估算手與鏡頭的遠近（單鏡頭無真實深度）。
 *
 * 手掌大小與距離成反比，因此以 1/size 作為「相對距離」，再線性對應到
 * 校正的近點～遠點：遠近度 1 = 近點，0 = 遠點。這讓距離條的移動
 * 與實際前後移動的距離成正比，不會擠在某一端。
 */
export class HandDepthEstimator {
  private readonly sizes = new Map<string, number>();
  private readonly withinRange = new Map<string, boolean>();
  private calibration: DepthCalibration = DEFAULT_DEPTH_CALIBRATION;

  constructor(private readonly config: HandDepthConfig = DEFAULT_HAND_DEPTH) {}

  setCalibration(calibration: DepthCalibration): void {
    if (isValidCalibration(calibration)) this.calibration = calibration;
  }

  update(hands: readonly TrackedHand[], video: Size): void {
    const seen = new Set<string>();
    for (const hand of hands) {
      const raw = this.palmSize(hand.landmarks, video);
      if (raw === null) continue;
      seen.add(hand.id);
      const previous = this.sizes.get(hand.id);
      this.sizes.set(
        hand.id,
        previous === undefined ? raw : previous + (raw - previous) * this.config.smoothing,
      );
    }
    for (const id of [...this.sizes.keys()]) {
      if (!seen.has(id)) {
        this.sizes.delete(id);
        this.withinRange.delete(id);
      }
    }
  }

  /** 平滑後的手掌大小（供校正擷取）。 */
  sizeOf(handId: string): number | null {
    return this.sizes.get(handId) ?? null;
  }

  /** 遠近度 0（遠點或更遠）~ 1（近點或更近）。 */
  nearnessOf(handId: string): number | null {
    const size = this.sizes.get(handId);
    if (size === undefined || size <= 0) return null;
    const farDistance = 1 / this.calibration.farSize;
    const nearDistance = 1 / this.calibration.nearSize;
    return clamp01((farDistance - 1 / size) / (farDistance - nearDistance));
  }

  /** 遠近度是否達到門檻（含遲滯）。minNearness ≤ 0 時永遠成立。 */
  isWithin(handId: string, minNearness: number): boolean {
    if (minNearness <= 0) return true;
    const value = this.nearnessOf(handId) ?? 0;
    const was = this.withinRange.get(handId) ?? false;
    const half = this.config.hysteresis / 2;
    const isWithin = was ? value >= minNearness - half : value >= minNearness + half;
    this.withinRange.set(handId, isWithin);
    return isWithin;
  }

  reset(): void {
    this.sizes.clear();
    this.withinRange.clear();
  }

  /** 以視訊像素計算骨段長度後除以短邊，讓橫向／直向影像的結果一致。 */
  private palmSize(landmarks: readonly NormalizedPoint[], video: Size): number | null {
    const shortSide = Math.max(Math.min(video.width, video.height), 1);
    let longest = 0;
    for (const [from, to] of PALM_BONES) {
      const a = landmarks[from];
      const b = landmarks[to];
      if (!a || !b) return null;
      longest = Math.max(longest, Math.hypot((a.x - b.x) * video.width, (a.y - b.y) * video.height));
    }
    return longest / shortSide;
  }
}
