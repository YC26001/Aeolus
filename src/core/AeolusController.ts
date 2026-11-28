import { INDEX_FINGER_TIP } from './constants/landmarks';
import type { Scale } from './constants/scales';
import type { IAudioEngine } from './interfaces/IAudioEngine';
import type { IHandTracker } from './interfaces/IHandTracker';
import type { IRenderer } from './interfaces/IRenderer';
import type { IVideoSource } from './interfaces/IVideoSource';
import { DEFAULT_STRING_PHYSICS, VirtualString, type StringPhysicsConfig } from './physics/VirtualString';
import type { Point, ProjectedHand, Size, StringVisual } from './types';

export interface AeolusDependencies {
  readonly tracker: IHandTracker;
  readonly audio: IAudioEngine;
  readonly renderer: IRenderer;
  readonly camera: IVideoSource;
}

export interface AeolusOptions {
  readonly physics?: StringPhysicsConfig;
  /** 琴弦區域左右留白比例（0~0.5）。 */
  readonly horizontalPadding?: number;
}

const DEFAULT_HORIZONTAL_PADDING = 0.08;
const MS_PER_SECOND = 1000;
/** 避免分頁切回時 dt 過大使物理爆衝。 */
const MAX_FRAME_DELTA_MS = 100;

/**
 * 主控制器：協調 tracker / physics / audio / renderer。
 * 只依賴抽象介面（DIP），所有高頻狀態都留在此類別內，不進入 React state。
 */
export class AeolusController {
  private strings: VirtualString[] = [];
  private readonly previousTips = new Map<string, Point>();
  private hands: ProjectedHand[] = [];
  private video: HTMLVideoElement | null = null;
  private frameId: number | null = null;
  private lastFrameMs: number | null = null;
  private showSkeleton = true;
  private disposed = false;
  private readonly physics: StringPhysicsConfig;
  private readonly horizontalPadding: number;

  constructor(
    private readonly deps: AeolusDependencies,
    scale: Scale,
    options: AeolusOptions = {},
  ) {
    this.physics = options.physics ?? DEFAULT_STRING_PHYSICS;
    this.horizontalPadding = options.horizontalPadding ?? DEFAULT_HORIZONTAL_PADDING;
    this.setScale(scale);
  }

  /** 預先載入手部模型。 */
  initialize(): Promise<void> {
    return this.deps.tracker.initialize();
  }

  /** 必須在點擊事件的同步堆疊中呼叫。 */
  unlockAudio(): void {
    this.deps.audio.unlock();
  }

  async start(video: HTMLVideoElement): Promise<void> {
    await this.deps.camera.start(video);
    if (this.disposed) {
      this.deps.camera.stop();
      return;
    }
    this.video = video;
    this.startLoop();
  }

  stop(): void {
    this.stopLoop();
    this.deps.camera.stop();
    this.video = null;
    this.hands = [];
    this.previousTips.clear();
  }

  /** 依音階重建琴弦，X 位置以百分比等距分布。 */
  setScale(scale: Scale): void {
    const count = scale.notes.length;
    const usable = 1 - this.horizontalPadding * 2;
    const step = count > 1 ? usable / (count - 1) : 0;
    this.strings = scale.notes.map((note, index) => {
      const xRatio = count > 1 ? this.horizontalPadding + step * index : 0.5;
      return new VirtualString(note, xRatio, this.physics);
    });
  }

  setVolume(volume: number): void {
    this.deps.audio.setVolume(volume);
  }

  setShowSkeleton(show: boolean): void {
    this.showSkeleton = show;
  }

  resize(viewport: Size, devicePixelRatio: number): void {
    this.deps.renderer.resize(viewport, devicePixelRatio);
    // 尺寸改變後上一幀座標已失效，避免誤觸發。
    this.previousTips.clear();
    this.renderFrame();
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.deps.tracker.dispose();
    this.deps.audio.dispose();
    this.deps.renderer.dispose();
  }

  private startLoop(): void {
    this.stopLoop();
    this.lastFrameMs = null;
    this.frameId = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
  }

  private readonly tick = (nowMs: number): void => {
    const elapsedMs = Math.min(
      this.lastFrameMs === null ? 0 : nowMs - this.lastFrameMs,
      MAX_FRAME_DELTA_MS,
    );
    this.lastFrameMs = nowMs;

    this.updateHands(nowMs);
    this.detectPlucks(elapsedMs, nowMs);
    const dtSeconds = elapsedMs / MS_PER_SECOND;
    for (const string of this.strings) string.update(dtSeconds);
    this.renderFrame();

    this.frameId = requestAnimationFrame(this.tick);
  };

  private updateHands(nowMs: number): void {
    const video = this.video;
    if (!video || video.videoWidth === 0) {
      this.hands = [];
      return;
    }
    const videoSize: Size = { width: video.videoWidth, height: video.videoHeight };
    const tracked = this.deps.tracker.detect(video, nowMs);
    this.hands = tracked.map((hand) => ({
      id: hand.id,
      points: hand.landmarks.map((p) => this.deps.renderer.project(p, videoSize)),
    }));
  }

  private detectPlucks(elapsedMs: number, nowMs: number): void {
    const canvas = this.deps.renderer.viewport;
    const seen = new Set<string>();

    for (const hand of this.hands) {
      const tip = hand.points[INDEX_FINGER_TIP];
      if (!tip) continue;
      seen.add(hand.id);

      const previous = this.previousTips.get(hand.id);
      if (previous && elapsedMs > 0) {
        for (const string of this.strings) {
          const event = string.tryPluck(previous.x, tip.x, tip.y, canvas, elapsedMs, nowMs);
          if (event) {
            this.deps.audio.pluck({ frequency: event.note.frequency, velocity: event.velocity });
          }
        }
      }
      this.previousTips.set(hand.id, tip);
    }

    // 手離開畫面後清除，重新進入時不會因瞬移而誤觸。
    for (const id of this.previousTips.keys()) {
      if (!seen.has(id)) this.previousTips.delete(id);
    }
  }

  private renderFrame(): void {
    const width = this.deps.renderer.viewport.width;
    const strings: StringVisual[] = this.strings.map((s) => s.toVisual(width));
    this.deps.renderer.render({
      video: this.video,
      hands: this.hands,
      strings,
      showSkeleton: this.showSkeleton,
    });
  }
}
