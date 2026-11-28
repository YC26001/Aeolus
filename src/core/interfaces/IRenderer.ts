import type { NormalizedPoint, Point, Scene, Size } from '../types';

export interface IRenderer {
  /** 依容器 CSS 尺寸與裝置像素比調整畫布。 */
  resize(viewport: Size, devicePixelRatio: number): void;
  readonly viewport: Size;
  /**
   * 將 MediaPipe 標準化座標轉換為畫布座標，使用與繪製視訊相同的
   * cover 縮放、偏移與鏡像參數，確保骨架貼合畫面中的手。
   */
  project(point: NormalizedPoint, videoSize: Size): Point;
  render(scene: Scene): void;
  dispose(): void;
}
