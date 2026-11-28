import { INDEX_FINGER_TIP } from './constants/landmarks';
import type { Note, Scale } from './constants/scales';
import { PinchDetector, type PinchState } from './gestures/PinchDetector';
import { StringDraft, type DraftSnapshot } from './gestures/StringDraft';
import type { IAudioEngine } from './interfaces/IAudioEngine';
import type { IHandTracker } from './interfaces/IHandTracker';
import type { IRenderer } from './interfaces/IRenderer';
import type { IVideoSource } from './interfaces/IVideoSource';
import { DEFAULT_STRING_PHYSICS, VirtualString, type StringPhysicsConfig } from './physics/VirtualString';
import type { DraftVisual, Point, ProjectedHand, Size } from './types';

export interface AeolusDependencies {
  readonly tracker: IHandTracker;
  readonly audio: IAudioEngine;
  readonly renderer: IRenderer;
  readonly camera: IVideoSource;
}

export interface AeolusOptions {
  readonly physics?: StringPhysicsConfig;
  /** 畫面上同時存在的琴弦上限，超過時移除最舊的一根。 */
  readonly maxStrings?: number;
  /** 琴弦數量變動時通知（低頻，可安全寫入 React state）。 */
  readonly onStringCountChange?: (count: number) => void;
}

const DEFAULT_MAX_STRINGS = 12;
const MS_PER_SECOND = 1000;
/** 避免分頁切回時 dt 過大使物理爆衝。 */
const MAX_FRAME_DELTA_MS = 100;
const HANDS_REQUIRED_FOR_DRAFT = 2;
/** 捏合短暫中斷（追蹤掉幀）多久內仍視為握持，避免誤判放開。 */
const PINCH_RELEASE_GRACE_MS = 90;
/** 新琴弦建立後的保護時間，避免放開的手指立刻誤撥。 */
const NEW_STRING_GUARD_MS = 350;
const CREATE_PLUCK_VELOCITY = 0.7;

interface NoteChoice {
  readonly note: Note;
  /** 0~1，音高在音階中的相對位置。 */
  readonly pitch: number;
}

/**
 * 主控制器：協調 tracker / gestures / physics / audio / renderer。
 * 只依賴抽象介面（DIP），所有高頻狀態都留在此類別內，不進入 React state。
 *
 * 互動流程：預設沒有琴弦 → 雙手捏合並拉開（顯示預覽）→ 放開後在該位置建立琴弦
 * → 以食指劃過琴弦撥奏。
 */
export class AeolusController {
  private strings: VirtualString[] = [];
  private scale: Scale;
  private readonly previousTips = new Map<string, Point>();
  private readonly pinchDetector = new PinchDetector();
  private readonly draft = new StringDraft();
  private pinchLostSinceMs: number | null = null;
  private hands: ProjectedHand[] = [];
  private video: HTMLVideoElement | null = null;
  private frameId: number | null = null;
  private lastFrameMs: number | null = null;
  private showSkeleton = true;
  private disposed = false;
  private readonly physics: StringPhysicsConfig;
  private readonly maxStrings: number;
  private readonly onStringCountChange?: (count: number) => void;

  constructor(
    private readonly deps: AeolusDependencies,
    scale: Scale,
    options: AeolusOptions = {},
  ) {
    this.scale = scale;
    this.physics = options.physics ?? DEFAULT_STRING_PHYSICS;
    this.maxStrings = options.maxStrings ?? DEFAULT_MAX_STRINGS;
    this.onStringCountChange = options.onStringCountChange;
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
    this.pinchDetector.reset();
    this.draft.reset();
    this.pinchLostSinceMs = null;
  }

  /** 影響之後新建立的琴弦；已存在的琴弦保留原本音高。 */
  setScale(scale: Scale): void {
    this.scale = scale;
  }

  clearStrings(): void {
    this.strings = [];
    this.onStringCountChange?.(0);
    this.renderFrame();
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
    const pinches = this.pinchDetector.update(this.hands);
    this.updateDraft(pinches, nowMs);
    this.detectPlucks(pinches, elapsedMs, nowMs);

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

  /** 雙手捏合 → 更新預覽；放開（超過緩衝時間）→ 建立琴弦。 */
  private updateDraft(pinches: ReadonlyMap<string, PinchState>, nowMs: number): void {
    const anchors = [...pinches.values()]
      .filter((state) => state.isPinching)
      .map((state) => state.point)
      .slice(0, HANDS_REQUIRED_FOR_DRAFT)
      .sort((p, q) => p.x - q.x);

    if (anchors.length === HANDS_REQUIRED_FOR_DRAFT) {
      this.pinchLostSinceMs = null;
      this.draft.update(anchors[0], anchors[1], this.deps.renderer.viewport);
      return;
    }

    if (!this.draft.isActive) return;
    this.pinchLostSinceMs ??= nowMs;
    if (nowMs - this.pinchLostSinceMs < PINCH_RELEASE_GRACE_MS) return;
    this.pinchLostSinceMs = null;

    const released = this.draft.release();
    if (released?.valid) this.createString(released, nowMs);
  }

  private createString(snapshot: DraftSnapshot, nowMs: number): void {
    const canvas = this.deps.renderer.viewport;
    const toRatio = (p: Point) => ({ x: p.x / canvas.width, y: p.y / canvas.height });
    const { note, pitch } = this.noteForLength(snapshot.lengthRatio);

    const string = new VirtualString(note, toRatio(snapshot.a), toRatio(snapshot.b), pitch, this.physics);
    string.excite(CREATE_PLUCK_VELOCITY, nowMs, NEW_STRING_GUARD_MS);
    this.deps.audio.pluck({ frequency: note.frequency, velocity: CREATE_PLUCK_VELOCITY });

    this.strings.push(string);
    if (this.strings.length > this.maxStrings) this.strings.shift();
    this.onStringCountChange?.(this.strings.length);
  }

  /** 長度對應到目前音階的音符：越長越低（如同真實琴弦）。 */
  private noteForLength(lengthRatio: number): NoteChoice {
    const notes = this.scale.notes;
    const lastIndex = notes.length - 1;
    const index = Math.round((1 - lengthRatio) * lastIndex);
    return { note: notes[index], pitch: lastIndex > 0 ? index / lastIndex : 0 };
  }

  private detectPlucks(
    pinches: ReadonlyMap<string, PinchState>,
    elapsedMs: number,
    nowMs: number,
  ): void {
    const canvas = this.deps.renderer.viewport;
    const seen = new Set<string>();

    for (const hand of this.hands) {
      const tip = hand.points[INDEX_FINGER_TIP];
      // 捏合中的手專心拉弦，不撥奏。
      if (!tip || pinches.get(hand.id)?.isPinching) continue;
      seen.add(hand.id);

      const previous = this.previousTips.get(hand.id);
      if (previous && elapsedMs > 0) {
        for (const string of this.strings) {
          const event = string.tryPluck(previous, tip, canvas, elapsedMs, nowMs);
          if (event) {
            this.deps.audio.pluck({ frequency: event.note.frequency, velocity: event.velocity });
          }
        }
      }
      this.previousTips.set(hand.id, tip);
    }

    // 手離開畫面或進入捏合後清除，重新開始時不會因瞬移而誤觸。
    for (const id of this.previousTips.keys()) {
      if (!seen.has(id)) this.previousTips.delete(id);
    }
  }

  private buildDraftVisual(): DraftVisual | null {
    const snapshot = this.draft.snapshot();
    if (!snapshot) return null;
    const { note, pitch } = this.noteForLength(snapshot.lengthRatio);
    return { a: snapshot.a, b: snapshot.b, valid: snapshot.valid, pitch, label: note.name };
  }

  private renderFrame(): void {
    const canvas = this.deps.renderer.viewport;
    this.deps.renderer.render({
      video: this.video,
      hands: this.hands,
      strings: this.strings.map((s) => s.toVisual(canvas)),
      draft: this.buildDraftVisual(),
      showSkeleton: this.showSkeleton,
    });
  }
}
