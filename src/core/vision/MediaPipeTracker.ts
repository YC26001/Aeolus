import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { IHandTracker } from '../interfaces/IHandTracker';
import type { TrackedHand } from '../types';

/** 必須與 package.json 中安裝的 @mediapipe/tasks-vision 版本一致。 */
const MEDIAPIPE_VERSION = '1.2.3';
const WASM_BASE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const MAX_HANDS = 2;
const MIN_DETECTION_CONFIDENCE = 0.5;
const MIN_PRESENCE_CONFIDENCE = 0.5;
const MIN_TRACKING_CONFIDENCE = 0.5;
const HAVE_CURRENT_DATA = 2;

/** 只負責：初始化模型、讀取影像幀、回傳標準化手部座標。 */
export class MediaPipeTracker implements IHandTracker {
  private landmarker: HandLandmarker | null = null;
  private lastVideoTime = -1;
  private lastResult: readonly TrackedHand[] = [];
  private disposed = false;

  get isReady(): boolean {
    return this.landmarker !== null;
  }

  async initialize(): Promise<void> {
    if (this.landmarker) return;
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE_URL);
    const landmarker = await this.createLandmarker(fileset);
    if (this.disposed) {
      landmarker.close();
      return;
    }
    this.landmarker = landmarker;
  }

  detect(source: HTMLVideoElement, timestampMs: number): readonly TrackedHand[] {
    if (!this.landmarker || source.readyState < HAVE_CURRENT_DATA) return [];
    // 同一個視訊幀不重複推論，直接沿用上次結果。
    if (source.currentTime === this.lastVideoTime) return this.lastResult;
    this.lastVideoTime = source.currentTime;

    const result = this.landmarker.detectForVideo(source, timestampMs);
    const usedIds = new Set<string>();
    this.lastResult = result.landmarks.map((landmarks, index) => {
      // 模型偶爾會把兩隻手判成同一側，重複時加上索引確保 id 唯一。
      const label = result.handedness[index]?.[0]?.categoryName ?? 'hand';
      const id = usedIds.has(label) ? `${label}-${index}` : label;
      usedIds.add(id);
      return { id, landmarks: landmarks.map(({ x, y }) => ({ x, y })) };
    });
    return this.lastResult;
  }

  dispose(): void {
    this.disposed = true;
    this.landmarker?.close();
    this.landmarker = null;
    this.lastResult = [];
  }

  /** 優先使用 GPU，若裝置不支援則退回 CPU。 */
  private async createLandmarker(
    fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
  ): Promise<HandLandmarker> {
    const create = (delegate: 'GPU' | 'CPU') =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: MAX_HANDS,
        minHandDetectionConfidence: MIN_DETECTION_CONFIDENCE,
        minHandPresenceConfidence: MIN_PRESENCE_CONFIDENCE,
        minTrackingConfidence: MIN_TRACKING_CONFIDENCE,
      });
    try {
      return await create('GPU');
    } catch {
      return create('CPU');
    }
  }
}
