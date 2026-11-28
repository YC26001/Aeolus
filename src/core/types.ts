/** 共用的幾何與場景型別。 */

/** MediaPipe 回傳的標準化座標（0~1，相對於原始視訊幀）。 */
export interface NormalizedPoint {
  readonly x: number;
  readonly y: number;
}

/** 畫布上的 CSS 像素座標。 */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface TrackedHand {
  /** 用於跨幀追蹤同一隻手的穩定鍵值（例如 handedness 標籤）。 */
  readonly id: string;
  readonly landmarks: readonly NormalizedPoint[];
}

/** 已轉換到畫布座標的手。 */
export interface ProjectedHand {
  readonly id: string;
  readonly points: readonly Point[];
}

/** 渲染單根琴弦所需的唯讀快照。 */
export interface StringVisual {
  readonly x: number;
  readonly displacement: number;
  /** 撥弦位置（0~1，沿琴弦高度），作為貝茲曲線控制點的 y。 */
  readonly pluckRatio: number;
  /** 目前震動能量（0~1），用於發光強度。 */
  readonly energy: number;
  readonly label: string;
}

/** 雙手捏合拉出的琴弦。 */
export interface PinchStringVisual {
  readonly a: Point;
  readonly b: Point;
  /** 垂直於琴弦方向的位移（CSS px）。 */
  readonly displacement: number;
  readonly energy: number;
  /** 0~1，用於顏色由冷轉暖。 */
  readonly tension: number;
  readonly held: boolean;
  readonly label: string;
}

export interface Scene {
  readonly video: HTMLVideoElement | null;
  readonly hands: readonly ProjectedHand[];
  readonly strings: readonly StringVisual[];
  readonly pinchString: PinchStringVisual | null;
  readonly showSkeleton: boolean;
}
