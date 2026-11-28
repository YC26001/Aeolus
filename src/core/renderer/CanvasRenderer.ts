import { HAND_CONNECTIONS, INDEX_FINGER_TIP } from '../constants/landmarks';
import type { IRenderer } from '../interfaces/IRenderer';
import type {
  NormalizedPoint,
  PinchStringVisual,
  Point,
  ProjectedHand,
  Scene,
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
  stringIdle: 'rgba(148, 197, 255, 0.55)',
  stringActive: 'rgba(125, 211, 252, 1)',
  stringGlow: 'rgba(56, 189, 248, 0.9)',
  label: 'rgba(186, 230, 253, 0.7)',
  skeletonLine: 'rgba(167, 139, 250, 0.85)',
  skeletonJoint: 'rgba(237, 233, 254, 0.95)',
  fingertip: '#f43f5e',
  fingertipGlow: 'rgba(244, 63, 94, 0.9)',
} as const;

const STRING_WIDTH = 1.5;
const STRING_ACTIVE_EXTRA_WIDTH = 1.5;
const STRING_GLOW_BASE = 4;
const STRING_GLOW_ACTIVE = 22;
/** 二次貝茲曲線中點位移為控制點偏移的一半，因此乘 2 讓峰值等於物理位移。 */
const BEZIER_PEAK_COMPENSATION = 2;
const LABEL_FONT = '500 11px ui-sans-serif, system-ui, sans-serif';
const LABEL_BOTTOM_MARGIN = 14;
const SKELETON_LINE_WIDTH = 2.5;
const JOINT_RADIUS = 3;
const FINGERTIP_RADIUS = 9;
const FINGERTIP_GLOW = 24;
const FULL_CIRCLE = Math.PI * 2;

/** 拉弦顏色依張力由天藍（低音）漸變到桃紅（高音）。 */
const PINCH_HUE_LOW = 199;
const PINCH_HUE_HIGH = 322;
const PINCH_LINE_WIDTH = 3;
const PINCH_GLOW = 28;
const PINCH_ANCHOR_RADIUS = 7;
const PINCH_LABEL_FONT = '600 13px ui-sans-serif, system-ui, sans-serif';
const PINCH_LABEL_OFFSET = 22;

const pinchColor = (tension: number, alpha: number): string => {
  const hue = PINCH_HUE_LOW + (PINCH_HUE_HIGH - PINCH_HUE_LOW) * tension;
  return `hsla(${hue.toFixed(0)}, 95%, 68%, ${alpha.toFixed(3)})`;
};

/** 只負責繪製：cover 裁切、鏡像、琴弦、骨架。 */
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

    for (const string of scene.strings) this.drawString(string);
    if (scene.pinchString) this.drawPinchString(scene.pinchString);

    for (const hand of scene.hands) {
      if (scene.showSkeleton) this.drawSkeleton(hand);
      this.drawFingertip(hand);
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

  private drawString(string: StringVisual): void {
    const { ctx } = this;
    const { height } = this.size;
    const energy = Math.min(1, string.energy);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = STRING_WIDTH + STRING_ACTIVE_EXTRA_WIDTH * energy;
    ctx.strokeStyle = energy > 0 ? THEME.stringActive : THEME.stringIdle;
    ctx.shadowColor = THEME.stringGlow;
    ctx.shadowBlur = STRING_GLOW_BASE + STRING_GLOW_ACTIVE * energy;

    ctx.beginPath();
    ctx.moveTo(string.x, 0);
    ctx.quadraticCurveTo(
      string.x + string.displacement * BEZIER_PEAK_COMPENSATION,
      string.pluckRatio * height,
      string.x,
      height,
    );
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = THEME.label;
    ctx.font = LABEL_FONT;
    ctx.textAlign = 'center';
    ctx.fillText(string.label, string.x, height - LABEL_BOTTOM_MARGIN);
    ctx.restore();
  }

  /**
   * 以二次貝茲曲線繪製兩捏合點之間的琴弦，
   * 控制點 = 中點 + 法向量 × 位移，產生垂直於弦方向的震動。
   */
  private drawPinchString(pinch: PinchStringVisual): void {
    const { ctx } = this;
    const { a, b, tension } = pinch;
    const alpha = Math.min(1, pinch.energy);
    const length = Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1);
    const normalX = -(b.y - a.y) / length;
    const normalY = (b.x - a.x) / length;
    const offset = pinch.displacement * BEZIER_PEAK_COMPENSATION;
    const mid: Point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = PINCH_LINE_WIDTH;
    ctx.strokeStyle = pinchColor(tension, alpha);
    ctx.shadowColor = pinchColor(tension, alpha);
    ctx.shadowBlur = PINCH_GLOW * alpha;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(mid.x + normalX * offset, mid.y + normalY * offset, b.x, b.y);
    ctx.stroke();

    if (pinch.held) {
      ctx.fillStyle = pinchColor(tension, 1);
      for (const anchor of [a, b]) {
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, PINCH_ANCHOR_RADIUS, 0, FULL_CIRCLE);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = THEME.label;
      ctx.font = PINCH_LABEL_FONT;
      ctx.textAlign = 'center';
      ctx.fillText(pinch.label, mid.x, mid.y - PINCH_LABEL_OFFSET);
    }
    ctx.restore();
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

  private drawFingertip(hand: ProjectedHand): void {
    const tip = hand.points[INDEX_FINGER_TIP];
    if (!tip) return;
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = THEME.fingertip;
    ctx.shadowColor = THEME.fingertipGlow;
    ctx.shadowBlur = FINGERTIP_GLOW;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, FINGERTIP_RADIUS, 0, FULL_CIRCLE);
    ctx.fill();
    ctx.restore();
  }
}
