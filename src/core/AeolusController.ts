import { INDEX_FINGER_TIP } from './constants/landmarks';
import type { Note, Scale } from './constants/scales';
import { HandDepthEstimator, type DepthCalibration } from './gestures/HandDepthEstimator';
import { HandPointSmoother } from './gestures/OneEuroFilter';
import { PinchDetector, type PinchState } from './gestures/PinchDetector';
import { StringDraft, type DraftSnapshot } from './gestures/StringDraft';
import { StringGrab } from './gestures/StringGrab';
import { ThreeFingerDetector, type ThreeFingerState } from './gestures/ThreeFingerDetector';
import { TwoFingerDetector, type TwoFingerState } from './gestures/TwoFingerDetector';
import type { IAudioEngine } from './interfaces/IAudioEngine';
import type { IHandTracker } from './interfaces/IHandTracker';
import type { IRenderer } from './interfaces/IRenderer';
import type { IVideoSource } from './interfaces/IVideoSource';
import { DEFAULT_STRING_PHYSICS, VirtualString, type StringPhysicsConfig } from './physics/VirtualString';
import type {
  DraftVisual,
  HandCursor,
  HandMode,
  InteractionMode,
  Point,
  ProjectedHand,
  SavedString,
  SceneHand,
  Size,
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
   * 琴弦建立、移動、刪除、清除後通知目前所有琴弦（低頻），供外部保存。
   */
  readonly onStringsChange?: (strings: readonly SavedString[]) => void;
  /**
   * 每幀輸出介面用的手勢游標（高頻、已濾波）。接收端不可寫入 React state，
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
/** 刪除時琴弦沿劃過方向飛出的速度範圍（px/秒）。 */
const ERASE_MIN_SPEED = 400;
const ERASE_MAX_SPEED = 1600;

interface NoteChoice {
  readonly note: Note;
  /** 0~1，音高在音階中的相對位置。 */
  readonly pitch: number;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/**
 * 主控制器：協調 tracker / gestures / physics / audio / renderer。
 * 只依賴抽象介面（DIP），所有高頻狀態都留在此類別內，不進入 React state。
 *
 * 演奏模式（play）：
 *   雙手捏合拉開放開 → 建立琴弦；食指劃過（距離內）→ 撥奏；
 *   單手捏住琴弦拖動 → 移動；三指併攏劃過 → 刪除。
 *   鎖定時（editLocked）只保留撥奏。
 * 選單模式（menu，設定開啟）：
 *   不操作琴弦，手勢只透過 onCursors 操作介面（游標放大移動範圍）。
 */
export class AeolusController {
  private strings: VirtualString[] = [];
  private scale: Scale;
  private mode: InteractionMode = 'play';
  /** 鎖定時只能撥弦，不能建立、移動、刪除琴弦。 */
  private editLocked = false;
  private readonly previousTips = new Map<string, Point>();
  private readonly previousErasePoints = new Map<string, { point: Point; timeMs: number }>();
  private readonly pinchDetector = new PinchDetector();
  private readonly threeFingerDetector = new ThreeFingerDetector();
  private readonly twoFingerDetector = new TwoFingerDetector();
  private readonly depthEstimator = new HandDepthEstimator();
  private readonly cursorSmoother = new HandPointSmoother();
  private pluckReach = DEFAULT_PLUCK_REACH;
  private readonly draft = new StringDraft();
  private readonly grab = new StringGrab();
  private readonly pinchingLastFrame = new Set<string>();
  private draftLostSinceMs: number | null = null;
  /** 選單模式中唯一追蹤的手。 */
  private menuHandId: string | null = null;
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
  private readonly onStringsChange?: (strings: readonly SavedString[]) => void;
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
    this.onStringsChange = options.onStringsChange;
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
    this.threeFingerDetector.reset();
    this.twoFingerDetector.reset();
    this.depthEstimator.reset();
    this.cursorSmoother.reset();
    this.resetPlayState();
  }

  setInteractionMode(mode: InteractionMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.resetPlayState();
    // 放大倍率改變，游標座標系不同，重新開始濾波避免滑動。
    this.cursorSmoother.reset();
  }

  /**
   * 鎖定琴弦：鎖起後只能撥弦；進行中的拉弦預覽與抓取會被取消（抓住的琴弦彈回原位）。
   * 三指併攏的手在鎖定時視為一般指向的手，仍可撥弦。
   */
  setEditLocked(locked: boolean): void {
    if (locked === this.editLocked) return;
    this.editLocked = locked;
    this.resetPlayState();
  }

  /** 撥弦距離：0 = 手要靠近到近點才會撥響，1 = 不限制。換算為遠近度門檻 1 - reach。 */
  setPluckReach(reach: number): void {
    this.pluckReach = clamp(reach, 0, 1);
  }

  setDepthCalibration(calibration: DepthCalibration): void {
    this.depthEstimator.setCalibration(calibration);
  }

  /**
   * 擷取目前手掌大小供校正：優先取正在捏合的手（按下校正按鈕的那隻），
   * 否則取最靠近鏡頭的手。沒有偵測到手時回傳 null。
   */
  captureDepthSample(): number | null {
    const pinching = this.hands.find((hand) => hand.mode === 'pinch');
    if (pinching) return this.depthEstimator.sizeOf(pinching.id);
    let largest: number | null = null;
    for (const hand of this.hands) {
      const size = this.depthEstimator.sizeOf(hand.id);
      if (size !== null && (largest === null || size > largest)) largest = size;
    }
    return largest;
  }

  /** 影響之後新建立的琴弦；已存在的琴弦保留原本音高。 */
  setScale(scale: Scale): void {
    this.scale = scale;
  }

  /** 目前所有琴弦的可保存資料（不含刪除中的琴弦）。 */
  exportStrings(): SavedString[] {
    return this.strings.filter((s) => !s.motion.isLeaving).map((s) => s.toSaved());
  }

  /** 還原保存的琴弦（超過上限時保留最新的幾條）。 */
  importStrings(saved: readonly SavedString[]): void {
    this.grab.cancel();
    this.strings = saved.slice(-this.maxStrings).map((s) => VirtualString.fromSaved(s, this.physics));
    this.onStringCountChange?.(this.strings.length);
    this.renderFrame();
  }

  clearStrings(): void {
    this.grab.cancel();
    this.strings = [];
    this.notifyStringsChanged();
    this.renderFrame();
  }

  setVolume(volume: number): void {
    this.deps.audio.setVolume(volume);
  }

  setIgnoreSilentSwitch(enabled: boolean): void {
    this.deps.audio.setIgnoreSilentSwitch(enabled);
  }

  setShowSkeleton(show: boolean): void {
    this.showSkeleton = show;
  }

  resize(viewport: Size, devicePixelRatio: number): void {
    this.deps.renderer.resize(viewport, devicePixelRatio);
    // 尺寸改變後上一幀座標已失效，避免誤觸發。
    this.previousTips.clear();
    this.previousErasePoints.clear();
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
    this.previousErasePoints.clear();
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
    const erasers = this.threeFingerDetector.update(projected);
    const scrollers = this.twoFingerDetector.update(projected);
    this.hands = projected.map((hand) => this.classifyHand(hand, pinches, erasers));
    this.onCursors?.(this.buildCursors(nowMs, scrollers), nowMs);
    this.reportNearness();

    if (this.mode === 'play') {
      if (!this.editLocked) {
        this.updateGrab(nowMs);
        if (!this.grab.isActive) this.updateDraft(nowMs);
        this.detectErase(nowMs);
      }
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

  /** 捏合優先於三指併攏，兩者皆否則為指向（撥弦）。 */
  private classifyHand(
    hand: ProjectedHand,
    pinches: ReadonlyMap<string, PinchState>,
    erasers: ReadonlyMap<string, ThreeFingerState>,
  ): SceneHand {
    const inPluckRange = this.depthEstimator.isWithin(hand.id, 1 - this.pluckReach);
    const pinch = pinches.get(hand.id);
    const eraser = erasers.get(hand.id);
    let mode: HandMode = 'point';
    let cursor = hand.points[INDEX_FINGER_TIP] ?? { x: 0, y: 0 };
    if (pinch?.isPinching) {
      mode = 'pinch';
      cursor = pinch.point;
    } else if (eraser?.isActive && !this.editLocked) {
      mode = 'erase';
      cursor = eraser.point;
    }
    return { ...hand, mode, cursor, inPluckRange };
  }

  /**
   * 介面游標：使用食指指尖，經 One Euro 濾波去抖；與演奏畫面的紅點位置一致（不放大）。
   * 選單模式只追蹤一隻手（先出現的那隻，離開畫面後才換手），並回報兩指併攏（捲動）。
   * 捏合時指尖的位移由介面層「捏合期間凍結游標、鎖定目標」處理。
   */
  private buildCursors(
    nowMs: number,
    scrollers: ReadonlyMap<string, TwoFingerState>,
  ): HandCursor[] {
    const inMenu = this.mode === 'menu';
    const hands = inMenu ? this.menuHands() : this.hands;
    const ids = new Set<string>();
    const cursors: HandCursor[] = [];

    for (const hand of hands) {
      const tip = hand.points[INDEX_FINGER_TIP];
      if (!tip) continue;
      ids.add(hand.id);
      const isPinching = hand.mode === 'pinch';
      cursors.push({
        handId: hand.id,
        point: this.cursorSmoother.smooth(hand.id, tip, nowMs),
        isPinching,
        isScrolling: inMenu && !isPinching && (scrollers.get(hand.id)?.isActive ?? false),
      });
    }
    this.cursorSmoother.retain(ids);
    return cursors;
  }

  /** 選單模式的主控手：沿用上一幀的手；不在畫面中時改用目前第一隻手。 */
  private menuHands(): SceneHand[] {
    const current = this.hands.find((hand) => hand.id === this.menuHandId) ?? this.hands[0];
    this.menuHandId = current?.id ?? null;
    return current ? [current] : [];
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

  private get pinchingHands(): SceneHand[] {
    return this.hands.filter((hand) => hand.mode === 'pinch');
  }

  private rememberPinches(): void {
    this.pinchingLastFrame.clear();
    for (const hand of this.pinchingHands) this.pinchingLastFrame.add(hand.id);
  }

  /**
   * 單手捏住琴弦拖動：
   * - 只在「剛捏下」的那一幀判定抓取，捏著移動經過琴弦不會誤抓。
   * - 抓取中另一手也捏合 → 取消抓取（彈回），交給雙手建立琴弦。
   * - 放開（超過緩衝時間）→ 移動超過 5px 就停在新位置，否則彈回。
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
        this.grab.move(holder.cursor);
        return;
      }
      this.grabLostSinceMs ??= nowMs;
      if (nowMs - this.grabLostSinceMs < PINCH_RELEASE_GRACE_MS) return;
      this.grabLostSinceMs = null;
      if (this.grab.release(canvas)) this.notifyStringsChanged();
      return;
    }

    if (pinching.length !== 1 || this.draft.isActive) return;
    const hand = pinching[0];
    if (this.pinchingLastFrame.has(hand.id)) return;
    const target = this.grab.findGrabbable(this.strings, hand.cursor, canvas);
    if (target) this.grab.begin(target, hand.id, hand.cursor);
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
    this.notifyStringsChanged();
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

  /** 三指併攏的手：軌跡穿越的琴弦沿劃過方向飛出並刪除。 */
  private detectErase(nowMs: number): void {
    const canvas = this.deps.renderer.viewport;
    const seen = new Set<string>();
    let erased = false;

    for (const hand of this.hands) {
      if (hand.mode !== 'erase') continue;
      seen.add(hand.id);
      const previous = this.previousErasePoints.get(hand.id);
      if (previous) {
        for (const string of this.strings) {
          if (!string.isCrossedBy(previous.point, hand.cursor, canvas)) continue;
          string.motion.launch(this.swipeVelocity(previous.point, hand.cursor, nowMs - previous.timeMs));
          erased = true;
        }
      }
      this.previousErasePoints.set(hand.id, { point: hand.cursor, timeMs: nowMs });
    }

    for (const id of this.previousErasePoints.keys()) {
      if (!seen.has(id)) this.previousErasePoints.delete(id);
    }
    if (erased) this.notifyStringsChanged();
  }

  private swipeVelocity(from: Point, to: Point, elapsedMs: number): Point {
    const seconds = Math.max(elapsedMs, 1) / MS_PER_SECOND;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const speed = clamp(length / seconds, ERASE_MIN_SPEED, ERASE_MAX_SPEED);
    return { x: (dx / length) * speed, y: (dy / length) * speed };
  }

  private removeGoneStrings(): void {
    if (this.strings.some((s) => s.motion.isGone)) {
      this.strings = this.strings.filter((s) => !s.motion.isGone);
    }
  }

  /** 正在飛出的琴弦視為已刪除，不計入數量、也不保存。 */
  private notifyStringsChanged(): void {
    const saved = this.exportStrings();
    this.onStringCountChange?.(saved.length);
    this.onStringsChange?.(saved);
  }

  private buildDraftVisual(): DraftVisual | null {
    const snapshot = this.draft.snapshot();
    if (!snapshot) return null;
    const { note, pitch } = this.noteForLength(snapshot.lengthRatio);
    return { a: snapshot.a, b: snapshot.b, valid: snapshot.valid, pitch, label: note.name };
  }

  private renderFrame(): void {
    const canvas = this.deps.renderer.viewport;
    const grabbed = this.grab.string;
    this.deps.renderer.render({
      video: this.video,
      hands: this.hands,
      strings: this.strings.map((s) => s.toVisual(canvas, s === grabbed ? 'held' : 'none')),
      draft: this.buildDraftVisual(),
      showSkeleton: this.showSkeleton,
      showCursors: this.mode === 'play',
    });
  }
}
