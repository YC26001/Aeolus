import type { TrackedHand } from '../types';

export interface IHandTracker {
  /** 載入 WASM 與模型。可在使用者互動前預先呼叫。 */
  initialize(): Promise<void>;
  readonly isReady: boolean;
  /** 偵測影像幀中的手部，回傳標準化（0~1）座標。 */
  detect(source: HTMLVideoElement, timestampMs: number): readonly TrackedHand[];
  dispose(): void;
}
