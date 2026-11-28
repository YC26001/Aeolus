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

/** 渲染單根琴弦（任意角度線段）所需的唯讀快照。 */
export interface StringVisual {
  readonly a: Point;
  readonly b: Point;
  /** 垂直於琴弦方向的位移（CSS px）。 */
  readonly displacement: number;
  /** 撥弦位置（0~1，沿 a→b），作為貝茲曲線控制點位置。 */
  readonly pluckRatio: number;
  /** 目前震動能量（0~1），用於發光強度。 */
  readonly energy: number;
  /** 0~1，音高在音階中的相對位置，用於顏色。 */
  readonly pitch: number;
  readonly label: string;
}

/** 雙手捏合拉弦中、尚未放開的預覽。 */
export interface DraftVisual {
  readonly a: Point;
  readonly b: Point;
  /** 長度是否足以在放開時建立琴弦。 */
  readonly valid: boolean;
  readonly pitch: number;
  readonly label: string;
}

export interface Scene {
  readonly video: HTMLVideoElement | null;
  readonly hands: readonly ProjectedHand[];
  readonly strings: readonly StringVisual[];
  readonly draft: DraftVisual | null;
  readonly showSkeleton: boolean;
}
