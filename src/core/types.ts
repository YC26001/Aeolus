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

/** 可保存與還原的琴弦資料（端點為畫布寬高比例，換裝置或旋轉時等比縮放）。 */
export interface SavedString {
  readonly note: { readonly name: string; readonly frequency: number };
  readonly start: NormalizedPoint;
  readonly end: NormalizedPoint;
  /** 0~1，音高在音階中的相對位置（顏色）。 */
  readonly pitch: number;
}

/** 手目前的操作模式：指向（撥弦）、捏合（建立／移動琴弦、點擊介面）、三指併攏（刪除）。 */
export type HandMode = 'point' | 'pinch' | 'erase';

/** 琴弦的強調狀態：被抓住移動中。 */
export type StringHighlight = 'none' | 'held';

/** 主畫面演奏中，或設定面板開啟（手勢只用於操作介面）。 */
export type InteractionMode = 'play' | 'menu';

export interface SceneHand extends ProjectedHand {
  readonly mode: HandMode;
  /** 依模式而定的游標位置：指尖／捏合點。 */
  readonly cursor: Point;
  /** 是否在可撥弦的距離內（太遠時劃過不發聲）。 */
  readonly inPluckRange: boolean;
}

/** 每幀輸出給介面層的手勢游標（畫布 CSS 像素座標）。 */
export interface HandCursor {
  readonly handId: string;
  readonly point: Point;
  readonly isPinching: boolean;
  /** 食指與中指併攏（設定頁捲動）。 */
  readonly isScrolling: boolean;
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
  /** 0~1，刪除時逐漸淡出。 */
  readonly opacity: number;
  readonly highlight: StringHighlight;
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
  readonly hands: readonly SceneHand[];
  readonly strings: readonly StringVisual[];
  readonly draft: DraftVisual | null;
  readonly showSkeleton: boolean;
  /** 選單模式時由介面層在最上層畫游標，畫布不重複繪製。 */
  readonly showCursors: boolean;
}
