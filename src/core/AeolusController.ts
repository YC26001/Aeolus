import { INDEX_FINGER_TIP } from './constants/landmarks';
import type { Note, Scale } from './constants/scales';
import { HandDepthEstimator } from './gestures/HandDepthEstimator';
import { PinchDetector, type PinchState } from './gestures/PinchDetector';
import { StringDraft, type DraftSnapshot } from './gestures/StringDraft';
import { StringGrab } from './gestures/StringGrab';
import type { IAudioEngine } from './interfaces/IAudioEngine';
import type { IHandTracker } from './interfaces/IHandTracker';
import type { IRenderer } from './interfaces/IRenderer';
import type { IVideoSource } from './interfaces/IVideoSource';
import { DEFAULT_STRING_PHYSICS, VirtualString, type StringPhysicsConfig } from './physics/VirtualString';
import type {
  DeleteZoneVisual,
  DraftVisual,
  HandCursor,
  InteractionMode,
  Point,
  ProjectedHand,
  SceneHand,
  Size,
  StringHighlight,
} from './types';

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
  /**
   * 每幀輸出手勢游標（高頻）。接收端不可寫入 React state，
   * 應直接操作 DOM（例如 GesturePointerBridge）。
   */
  readonly onCursors?: (cursors: readonly HandCursor[], nowMs: number) => void;
  /**
   * 每幀輸出最靠近鏡頭那隻手的遠近度（0 遠 ~ 1 近，無手為 null）。高頻，
   * 接收端應直接寫入 DOM（例如設定面板的距離條）。
   */
  readonly onNearness?: (nearness: number | null) => void;
}

const DEFAULT_MAX_STRINGS = 12;
/** 撥弦距離預設值（0 只有很近才撥 ~ 1 不限制）。 */
export const DEFAULT_PLUCK_REACH = 1;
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
 * 演奏模式（play）：
 *   雙手捏合拉開放開 → 建立琴弦；食指劃過 → 撥奏；
 *   單手捏住琴弦 → 抓取，甩出或拖到畫面邊緣放開 → 刪除。
 * 選單模式（menu，設定面板開啟）：
 *   不操作琴弦，手勢只透過 onCursors 操作介面。
 */
export class AeolusController {
  private strings: VirtualString[] = [];
  private scale: Scale;
  private mode: InteractionMode = 'play';
  private readonly previousTips = new Map<string, Point>();
  private readonly pinchDetector = new PinchDetector();
  private readonly depthEstimator = new HandDepthEstimator();
  private pluckReach = DEFAULT_PLUCK_REACH;
  private readonly draft = new StringDraft();
  private readonly grab = new StringGrab();
  private readonly pinchingLastFrame = new Set<string>();
  private draftLostSinceMs: number | null = null;
  private grabLostSinceMs: number | null = null;
  private hands: SceneHand[] = [];
  private video: HTMLVideoElement | null = null;
  private frameId: number | null = null;
  private lastFrameMs: number | null = null;
  private showSkeleton = true;
  private disposed = false;
  private readonly physics: StringPhysicsConfig;
  private readonly maxStrings: number;
  private readonly onStringCountChange?: (count: number) => void;
  private readonly onCursors?: (cursors: readonly HandCursor[], nowMs: number) => void;
  private readonly onNearness?: (nearness: number | null) => void;

  constructor(
    private readonly deps: AeolusDependencies,
    scale: Scale,
    options: AeolusOptions = {},
  ) {
    this.scale = scale;
    this.physics = options.physics ?? DEFAULT_STRING_PHYSICS;
    this.maxStrings = options.maxStrings ?? DEFAULT_MAX_STRINGS;
    this.onStringCountChange = options.onStringCountChange;
    this.onCursors = options.onCursors;
    this.onNearness = options.onNearness;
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
    this.pinchDetector.reset();
    this.depthEstimator.reset();
    this.resetPlayState();
  }

  /**
   * 撥弦距離：0 = 手要很靠近鏡頭才會撥響，1 = 不限制。
   * 換算為遠近度門檻 1 - reach。
   */
  setPluckReach(reach: number): void {
    this.pluckReach = Math.min(1, Math.max(0, reach));
  }

  setInteractionMode(mode: InteractionMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.resetPlayState();
  }

  /** 影響之後新建立的琴弦；已存在的琴弦保留原本音高。 */
  setScale(scale: Scale): void {
    this.scale = scale;
  }

  clearStrings(): void {
    this.grab.cancel();
    this.strings = [];
    this.notifyStringCount();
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

  private resetPlayState(): void {
    this.previousTips.clear();
    this.pinchingLastFrame.clear();
    this.draft.reset();
    this.grab.cancel();
    this.draftLostSinceMs = null;
    this.grabLostSinceMs = null;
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

    const projected = this.detectHands(nowMs);
    const pinches = this.pinchDetector.update(projected);
    this.hands = projected.map((hand) => this.classifyHand(hand, pinches));
    this.onCursors?.(this.toCursors(this.hands), nowMs);
    this.reportNearness();

    if (this.mode === 'play') {
      this.updateGrab(nowMs);
      if (!this.grab.isActive) this.updateDraft(nowMs);
      this.detectPlucks(elapsedMs, nowMs);
    }
    this.rememberPinches();

    const dtSeconds = elapsedMs / MS_PER_SECOND;
    for (const string of this.strings) string.update(dtSeconds);
    this.removeGoneStrings();
    this.renderFrame();

    this.frameId = requestAnimationFrame(this.tick);
  };

  private detectHands(nowMs: number): ProjectedHand[] {
    const video = this.video;
    if (!video || video.videoWidth === 0) return [];
    const videoSize: Size = { width: video.videoWidth, height: video.videoHeight };
    const tracked = this.deps.tracker.detect(video, nowMs);
    this.depthEstimator.update(tracked, videoSize);
    return tracked.map((hand) => ({
      id: hand.id,
      points: hand.landmarks.map((p) => this.deps.renderer.project(p, videoSize)),
    }));
  }

  private classifyHand(hand: ProjectedHand, pinches: ReadonlyMap<string, PinchState>): SceneHand {
    const inPluckRange = this.depthEstimator.isWithin(hand.id, 1 - this.pluckReach);
    const pinch = pinches.get(hand.id);
    if (pinch?.isPinching) return { ...hand, mode: 'pinch', cursor: pinch.point, inPluckRange };
    return {
      ...hand,
      mode: 'point',
      cursor: hand.points[INDEX_FINGER_TIP] ?? { x: 0, y: 0 },
      inPluckRange,
    };
  }

  /** 回報最靠近鏡頭那隻手的遠近度，供設定面板即時顯示。 */
  private reportNearness(): void {
    if (!this.onNearness) return;
    let closest: number | null = null;
    for (const hand of this.hands) {
      const value = this.depthEstimator.nearnessOf(hand.id);
      if (value !== null && (closest === null || value > closest)) closest = value;
    }
    this.onNearness(closest);
  }

  private toCursors(hands: readonly SceneHand[]): HandCursor[] {
    return hands.map((hand) => ({
      handId: hand.id,
      point: hand.cursor,
      isPinching: hand.mode === 'pinch',
    }));
  }

  private get pinchingHands(): SceneHand[] {
    return this.hands.filter((hand) => hand.mode === 'pinch');
  }

  private rememberPinches(): void {
    this.pinchingLastFrame.clear();
    for (const hand of this.pinchingHands) this.pinchingLastFrame.add(hand.id);
  }

  /**
   * 單手捏住琴弦：
   * - 只在「剛捏下」的那一幀判定抓取，捏著移動經過琴弦不會誤抓。
   * - 抓取中另一手也捏合 → 取消抓取（彈回），交給雙手建立琴弦。
   * - 放開（超過緩衝時間）→ 依位置與手速決定刪除或彈回。
   */
  private updateGrab(nowMs: number): void {
    const pinching = this.pinchingHands;
    const canvas = this.deps.renderer.viewport;

    if (this.grab.isActive) {
      if (pinching.length >= HANDS_REQUIRED_FOR_DRAFT) {
        this.grab.cancel();
        this.grabLostSinceMs = null;
        return;
      }
      const holder = pinching.find((hand) => hand.id === this.grab.handId);
      if (holder) {
        this.grabLostSinceMs = null;
        this.grab.move(holder.cursor, nowMs);
        return;
      }
      this.grabLostSinceMs ??= nowMs;
      if (nowMs - this.grabLostSinceMs < PINCH_RELEASE_GRACE_MS) return;
      this.grabLostSinceMs = null;
      if (this.grab.release(canvas)) this.notifyStringCount();
      return;
    }

    if (pinching.length !== 1 || this.draft.isActive) return;
    const hand = pinching[0];
    if (this.pinchingLastFrame.has(hand.id)) return;
    const target = this.grab.findGrabbable(this.strings, hand.cursor, canvas);
    if (target) this.grab.begin(target, hand.id, hand.cursor, nowMs);
  }

  /** 雙手捏合 → 更新預覽；放開（超過緩衝時間）→ 建立琴弦。 */
  private updateDraft(nowMs: number): void {
    const anchors = this.pinchingHands
      .map((hand) => hand.cursor)
      .slice(0, HANDS_REQUIRED_FOR_DRAFT)
      .sort((p, q) => p.x - q.x);

    if (anchors.length === HANDS_REQUIRED_FOR_DRAFT) {
      this.draftLostSinceMs = null;
      this.draft.update(anchors[0], anchors[1], this.deps.renderer.viewport);
      return;
    }

    if (!this.draft.isActive) return;
    this.draftLostSinceMs ??= nowMs;
    if (nowMs - this.draftLostSinceMs < PINCH_RELEASE_GRACE_MS) return;
    this.draftLostSinceMs = null;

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
    const active = this.strings.filter((s) => !s.motion.isLeaving);
    if (active.length > this.maxStrings) {
      this.strings = this.strings.filter((s) => s !== active[0]);
    }
    this.notifyStringCount();
  }

  /** 長度對應到目前音階的音符：越長越低（如同真實琴弦）。 */
  private noteForLength(lengthRatio: number): NoteChoice {
    const notes = this.scale.notes;
    const lastIndex = notes.length - 1;
    const index = Math.round((1 - lengthRatio) * lastIndex);
    return { note: notes[index], pitch: lastIndex > 0 ? index / lastIndex : 0 };
  }

  /**
   * 指向模式且在撥弦距離內的手：食指軌跡穿越琴弦即撥奏。
   * 其他手會清除上一幀紀錄，重新開始時不會因瞬移誤觸。
   */
  private detectPlucks(elapsedMs: number, nowMs: number): void {
    const canvas = this.deps.renderer.viewport;
    const seen = new Set<string>();

    for (const hand of this.hands) {
      if (hand.mode !== 'point' || !hand.inPluckRange) continue;
      seen.add(hand.id);
      const previous = this.previousTips.get(hand.id);
      if (previous && elapsedMs > 0) {
        for (const string of this.strings) {
          const event = string.tryPluck(previous, hand.cursor, canvas, elapsedMs, nowMs);
          if (event) {
            this.deps.audio.pluck({ frequency: event.note.frequency, velocity: event.velocity });
          }
        }
      }
      this.previousTips.set(hand.id, hand.cursor);
    }

    for (const id of this.previousTips.keys()) {
      if (!seen.has(id)) this.previousTips.delete(id);
    }
  }

  private removeGoneStrings(): void {
    if (this.strings.some((s) => s.motion.isGone)) {
      this.strings = this.strings.filter((s) => !s.motion.isGone);
    }
  }

  /** 正在飛出的琴弦視為已刪除，不計入數量。 */
  private notifyStringCount(): void {
    this.onStringCountChange?.(this.strings.filter((s) => !s.motion.isLeaving).length);
  }

  private buildDraftVisual(): DraftVisual | null {
    const snapshot = this.draft.snapshot();
    if (!snapshot) return null;
    const { note, pitch } = this.noteForLength(snapshot.lengthRatio);
    return { a: snapshot.a, b: snapshot.b, valid: snapshot.valid, pitch, label: note.name };
  }

  private buildDeleteZone(canvas: Size): DeleteZoneVisual | null {
    if (!this.grab.isActive) return null;
    return { size: this.grab.edgeZoneSize(canvas), armed: this.grab.isArmed(canvas) };
  }

  private renderFrame(): void {
    const canvas = this.deps.renderer.viewport;
    const deleteZone = this.buildDeleteZone(canvas);
    const grabbed = this.grab.string;
    const grabbedHighlight: StringHighlight = deleteZone?.armed ? 'doomed' : 'held';

    this.deps.renderer.render({
      video: this.video,
      hands: this.hands,
      strings: this.strings.map((s) => s.toVisual(canvas, s === grabbed ? grabbedHighlight : 'none')),
      draft: this.buildDraftVisual(),
      deleteZone,
      showSkeleton: this.showSkeleton,
      showCursors: this.mode === 'play',
    });
  }
}
