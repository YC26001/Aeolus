import { HAND_CONNECTIONS, INDEX_FINGER_TIP } from '../constants/landmarks';
import type { IRenderer } from '../interfaces/IRenderer';
import type {
  DeleteZoneVisual,
  DraftVisual,
  NormalizedPoint,
  Point,
  ProjectedHand,
  Scene,
  SceneHand,
  Size,
  StringVisual,
} from '../types';

/**
 * 模擬 CSS `object-fit: cover` 的變換參數。
 * 視訊以 scale 等比放大到「完全覆蓋」畫布，超出部分以 offset 置中裁切。
 */
export interface CoverTransform {
  readonly scale: number;
  readonly drawWidth: number;
  readonly drawHeight: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/**
 * cover 數學：
 *   scale      = max(canvasW / videoW, canvasH / videoH)
 *   drawW,H    = videoW,H * scale            （至少一邊 ≥ 畫布，另一邊剛好等於）
 *   offsetX,Y  = (canvasW,H - drawW,H) / 2   （≤ 0，代表被裁掉的一半）
 *
 * 直向手機（例如畫布 390x844、視訊 720x1280 或 1280x720）與橫向桌機都適用，
 * 因為一律取能覆蓋兩個方向的較大縮放倍率。
 */
export const computeCoverTransform = (canvas: Size, video: Size): CoverTransform => {
  if (video.width <= 0 || video.height <= 0) {
    return { scale: 1, drawWidth: canvas.width, drawHeight: canvas.height, offsetX: 0, offsetY: 0 };
  }
  const scale = Math.max(canvas.width / video.width, canvas.height / video.height);
  const drawWidth = video.width * scale;
  const drawHeight = video.height * scale;
  return {
    scale,
    drawWidth,
    drawHeight,
    offsetX: (canvas.width - drawWidth) / 2,
    offsetY: (canvas.height - drawHeight) / 2,
  };
};

/**
 * 標準化座標 → 畫布座標（含水平鏡像）。
 *   未鏡像：x = offsetX + nx * drawW
 *   鏡像後：x' = canvasW - x
 * 因為 cover 置中裁切左右對稱，鏡像後的 offset 與原本相同，故直接以 canvasW 反轉即可。
 */
export const projectNormalizedPoint = (
  point: NormalizedPoint,
  canvas: Size,
  transform: CoverTransform,
  mirrored: boolean,
): Point => {
  const x = transform.offsetX + point.x * transform.drawWidth;
  const y = transform.offsetY + point.y * transform.drawHeight;
  return { x: mirrored ? canvas.width - x : x, y };
};

const THEME = {
  background: '#05070d',
  videoDimming: 'rgba(5, 7, 13, 0.45)',
  label: 'rgba(240, 249, 255, 0.98)',
  labelBackground: 'rgba(5, 7, 13, 0.7)',
  draftInvalid: 'rgba(148, 163, 184, 0.6)',
  skeletonLine: 'rgba(167, 139, 250, 0.85)',
  skeletonJoint: 'rgba(237, 233, 254, 0.95)',
  fingertip: '#f43f5e',
  fingertipGlow: 'rgba(244, 63, 94, 0.9)',
  pinchCursor: 'rgba(125, 211, 252, 0.95)',
  outOfRangeCursor: 'rgba(148, 163, 184, 0.85)',
  heldString: 'rgba(240, 249, 255, 1)',
  doomedString: 'rgba(251, 113, 133, 1)',
  deleteZone: '251, 113, 133',
} as const;

const HELD_EXTRA_WIDTH = 2;
const HELD_GLOW = 30;
const DELETE_ZONE_ALPHA_IDLE = 0.18;
const DELETE_ZONE_ALPHA_ARMED = 0.5;

/** 琴弦顏色依音高由天藍（低音）漸變到桃紅（高音）。 */
const HUE_LOW = 199;
const HUE_HIGH = 322;
const IDLE_ALPHA = 0.75;

const STRING_WIDTH = 2;
const STRING_ACTIVE_EXTRA_WIDTH = 1.5;
const STRING_GLOW_BASE = 6;
const STRING_GLOW_ACTIVE = 22;
const ANCHOR_RADIUS = 3.5;
/** 二次貝茲曲線中點位移為控制點偏移的一半，因此乘 2 讓峰值接近物理位移。 */
const BEZIER_PEAK_COMPENSATION = 2;
const LABEL_FONT_FAMILY = 'ui-sans-serif, system-ui, sans-serif';
const STRING_LABEL_SIZE = 17;
const DRAFT_LABEL_SIZE = 26;
const LABEL_PADDING_X = 10;
const LABEL_PADDING_Y = 6;
/** 標籤中心距離琴弦的距離（加上標籤半高）。 */
const LABEL_GAP = 12;

const DRAFT_LINE_WIDTH = 2;
const DRAFT_DASH = [10, 8];
const DRAFT_GLOW = 16;
const DRAFT_ANCHOR_RADIUS = 8;

const SKELETON_LINE_WIDTH = 2.5;
const JOINT_RADIUS = 3;
const FINGERTIP_RADIUS = 9;
const FINGERTIP_GLOW = 24;
const PINCH_CURSOR_RADIUS = 12;
const CURSOR_LINE_WIDTH = 3;
const FULL_CIRCLE = Math.PI * 2;

const pitchColor = (pitch: number, alpha: number): string => {
  const hue = HUE_LOW + (HUE_HIGH - HUE_LOW) * pitch;
  return `hsla(${hue.toFixed(0)}, 95%, 68%, ${alpha.toFixed(3)})`;
};

/** 線段 a→b 的單位法向量。 */
const unitNormal = (a: Point, b: Point): Point => {
  const length = Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1);
  return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
};

/** 只負責繪製：cover 裁切、鏡像、琴弦、拉弦預覽、骨架。 */
export class CanvasRenderer implements IRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private size: Size = { width: 0, height: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly mirrored = true,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) throw new Error('無法取得 Canvas 2D Context');
    this.ctx = ctx;
  }

  get viewport(): Size {
    return this.size;
  }

  resize(viewport: Size, devicePixelRatio: number): void {
    const width = Math.max(1, Math.floor(viewport.width));
    const height = Math.max(1, Math.floor(viewport.height));
    this.size = { width, height };
    this.canvas.width = Math.round(width * devicePixelRatio);
    this.canvas.height = Math.round(height * devicePixelRatio);
    // 之後所有繪製都使用 CSS 像素座標。
    this.ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  }

  project(point: NormalizedPoint, videoSize: Size): Point {
    return projectNormalizedPoint(
      point,
      this.size,
      computeCoverTransform(this.size, videoSize),
      this.mirrored,
    );
  }

  render(scene: Scene): void {
    const { ctx } = this;
    const { width, height } = this.size;

    ctx.fillStyle = THEME.background;
    ctx.fillRect(0, 0, width, height);

    if (scene.video) this.drawVideo(scene.video);
    if (scene.deleteZone) this.drawDeleteZone(scene.deleteZone);

    for (const string of scene.strings) this.drawString(string);
    if (scene.draft) this.drawDraft(scene.draft);

    for (const hand of scene.hands) {
      if (scene.showSkeleton) this.drawSkeleton(hand);
      if (scene.showCursors) this.drawCursor(hand);
    }
  }

  dispose(): void {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private drawVideo(video: HTMLVideoElement): void {
    const { ctx } = this;
    const { width, height } = this.size;
    if (video.videoWidth === 0 || video.videoHeight === 0) return;

    const t = computeCoverTransform(this.size, {
      width: video.videoWidth,
      height: video.videoHeight,
    });

    ctx.save();
    if (this.mirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, t.offsetX, t.offsetY, t.drawWidth, t.drawHeight);
    ctx.restore();

    // 壓暗視訊，讓發光琴弦更突出。
    ctx.fillStyle = THEME.videoDimming;
    ctx.fillRect(0, 0, width, height);
  }

  /**
   * 以二次貝茲曲線繪製震動中的琴弦：
   * 控制點 = 撥弦位置 + 法向量 × 位移，產生垂直於弦方向的彎曲。
   */
  private drawString(string: StringVisual): void {
    const { ctx } = this;
    const { a, b, pitch } = string;
    const energy = Math.min(1, string.energy);
    const normal = unitNormal(a, b);
    const offset = string.displacement * BEZIER_PEAK_COMPENSATION;
    const pluck: Point = {
      x: a.x + (b.x - a.x) * string.pluckRatio,
      y: a.y + (b.y - a.y) * string.pluckRatio,
    };
    const held = string.highlight !== 'none';
    const color =
      string.highlight === 'doomed'
        ? THEME.doomedString
        : string.highlight === 'held'
          ? THEME.heldString
          : pitchColor(pitch, IDLE_ALPHA + (1 - IDLE_ALPHA) * energy);

    ctx.save();
    ctx.globalAlpha = string.opacity;
    ctx.lineCap = 'round';
    ctx.lineWidth = STRING_WIDTH + STRING_ACTIVE_EXTRA_WIDTH * energy + (held ? HELD_EXTRA_WIDTH : 0);
    ctx.strokeStyle = color;
    ctx.shadowColor = held ? color : pitchColor(pitch, 1);
    ctx.shadowBlur = held ? HELD_GLOW : STRING_GLOW_BASE + STRING_GLOW_ACTIVE * energy;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(pluck.x + normal.x * offset, pluck.y + normal.y * offset, b.x, b.y);
    ctx.stroke();

    ctx.fillStyle = color;
    for (const anchor of [a, b]) {
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, ANCHOR_RADIUS, 0, FULL_CIRCLE);
      ctx.fill();
    }

    ctx.shadowBlur = 0;
    this.drawLabel(string.label, a, b, normal, STRING_LABEL_SIZE);
    ctx.restore();
  }

  /** 抓取琴弦時，四周邊緣以紅色漸層標示刪除區；放開即刪除時加深。 */
  private drawDeleteZone(zone: DeleteZoneVisual): void {
    const { ctx } = this;
    const { width, height } = this.size;
    const alpha = zone.armed ? DELETE_ZONE_ALPHA_ARMED : DELETE_ZONE_ALPHA_IDLE;
    const solid = `rgba(${THEME.deleteZone}, ${alpha})`;
    const clear = `rgba(${THEME.deleteZone}, 0)`;
    const s = zone.size;

    const edges: Array<[number, number, number, number, number, number, number, number]> = [
      // 漸層起點 → 終點, 矩形 x, y, w, h
      [0, 0, 0, s, 0, 0, width, s],
      [0, height, 0, height - s, 0, height - s, width, s],
      [0, 0, s, 0, 0, 0, s, height],
      [width, 0, width - s, 0, width - s, 0, s, height],
    ];

    ctx.save();
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of edges) {
      const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
      gradient.addColorStop(0, solid);
      gradient.addColorStop(1, clear);
      ctx.fillStyle = gradient;
      ctx.fillRect(rx, ry, rw, rh);
    }
    ctx.restore();
  }

  /** 拉弦預覽：虛線 + 捏合點 + 即將產生的音名；長度不足時呈灰色。 */
  private drawDraft(draft: DraftVisual): void {
    const { ctx } = this;
    const { a, b } = draft;
    const color = draft.valid ? pitchColor(draft.pitch, 1) : THEME.draftInvalid;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = DRAFT_LINE_WIDTH;
    ctx.setLineDash(DRAFT_DASH);
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = draft.valid ? DRAFT_GLOW : 0;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = color;
    for (const anchor of [a, b]) {
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, DRAFT_ANCHOR_RADIUS, 0, FULL_CIRCLE);
      ctx.fill();
    }

    ctx.shadowBlur = 0;
    if (draft.valid) this.drawLabel(draft.label, a, b, unitNormal(a, b), DRAFT_LABEL_SIZE);
    ctx.restore();
  }

  /** 在弦中點、沿法向量偏移處（偏向畫面上方）以半透明底色標示音名。 */
  private drawLabel(text: string, a: Point, b: Point, normal: Point, fontSize: number): void {
    const { ctx } = this;
    ctx.font = `700 ${fontSize}px ${LABEL_FONT_FAMILY}`;
    const boxWidth = ctx.measureText(text).width + LABEL_PADDING_X * 2;
    const boxHeight = fontSize + LABEL_PADDING_Y * 2;
    const side = normal.y > 0 ? -1 : 1;
    const distanceFromString = LABEL_GAP + boxHeight / 2;
    const cx = (a.x + b.x) / 2 + normal.x * distanceFromString * side;
    const cy = (a.y + b.y) / 2 + normal.y * distanceFromString * side;

    ctx.fillStyle = THEME.labelBackground;
    ctx.beginPath();
    const left = cx - boxWidth / 2;
    const top = cy - boxHeight / 2;
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(left, top, boxWidth, boxHeight, boxHeight / 2);
    } else {
      ctx.rect(left, top, boxWidth, boxHeight);
    }
    ctx.fill();

    ctx.fillStyle = THEME.label;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
  }

  private drawSkeleton(hand: ProjectedHand): void {
    const { ctx } = this;
    ctx.save();
    ctx.lineWidth = SKELETON_LINE_WIDTH;
    ctx.lineCap = 'round';
    ctx.strokeStyle = THEME.skeletonLine;
    ctx.beginPath();
    for (const [from, to] of HAND_CONNECTIONS) {
      const a = hand.points[from];
      const b = hand.points[to];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    ctx.fillStyle = THEME.skeletonJoint;
    for (const point of hand.points) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, JOINT_RADIUS, 0, FULL_CIRCLE);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 依手勢模式繪製游標：紅點（可撥弦）、灰色空心圈（太遠不撥弦）、藍環（捏合）。 */
  private drawCursor(hand: SceneHand): void {
    const { ctx } = this;
    const { cursor } = hand;
    ctx.save();
    switch (hand.mode) {
      case 'point': {
        const tip = hand.points[INDEX_FINGER_TIP] ?? cursor;
        if (!hand.inPluckRange) {
          ctx.strokeStyle = THEME.outOfRangeCursor;
          ctx.lineWidth = CURSOR_LINE_WIDTH;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, FINGERTIP_RADIUS, 0, FULL_CIRCLE);
          ctx.stroke();
          break;
        }
        ctx.fillStyle = THEME.fingertip;
        ctx.shadowColor = THEME.fingertipGlow;
        ctx.shadowBlur = FINGERTIP_GLOW;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, FINGERTIP_RADIUS, 0, FULL_CIRCLE);
        ctx.fill();
        break;
      }
      case 'pinch': {
        ctx.strokeStyle = THEME.pinchCursor;
        ctx.lineWidth = CURSOR_LINE_WIDTH;
        ctx.shadowColor = THEME.pinchCursor;
        ctx.shadowBlur = FINGERTIP_GLOW;
        ctx.beginPath();
        ctx.arc(cursor.x, cursor.y, PINCH_CURSOR_RADIUS, 0, FULL_CIRCLE);
        ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }
}
