import type { Point, Size } from '../types';

export interface StringDraftConfig {
  /** 琴弦長度 / 該方向可容納的最長長度 低於此比例時，放開不建立琴弦。 */
  readonly minLengthRatio: number;
  /** 達到此比例即視為最長（對應音階最低音）。 */
  readonly maxLengthRatio: number;
}

/**
 * 沿著 a→b 方向、穿過畫布的最長線段長度。
 * 單位方向 (ux, uy) 下，水平最多 width/|ux|、垂直最多 height/|uy|，取較小者：
 * 水平線 = 畫布寬、垂直線 = 畫布高、對角線 = 畫布對角線。
 * 以此為分母，直向手機橫拉或桌機直拉都能涵蓋完整音域。
 */
const spanAlongDirection = (a: Point, b: Point, canvas: Size): number => {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return Math.max(canvas.width, canvas.height, 1);
  const ux = Math.abs(b.x - a.x) / length;
  const uy = Math.abs(b.y - a.y) / length;
  const horizontalLimit = ux > 0 ? canvas.width / ux : Number.POSITIVE_INFINITY;
  const verticalLimit = uy > 0 ? canvas.height / uy : Number.POSITIVE_INFINITY;
  return Math.max(Math.min(horizontalLimit, verticalLimit), 1);
};

export const DEFAULT_STRING_DRAFT: StringDraftConfig = {
  minLengthRatio: 0.12,
  maxLengthRatio: 0.75,
};

export interface DraftSnapshot {
  readonly a: Point;
  readonly b: Point;
  readonly valid: boolean;
  /** 0~1，長度在可用範圍內的位置（0 最短、1 最長）。 */
  readonly lengthRatio: number;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * 雙手捏合拉弦的「草稿」：握持期間追蹤兩端點與長度，
 * 放開時交出最後的端點，由控制器決定是否建立琴弦。
 */
export class StringDraft {
  private a: Point | null = null;
  private b: Point | null = null;
  private lengthRatio = 0;
  private valid = false;

  constructor(private readonly config: StringDraftConfig = DEFAULT_STRING_DRAFT) {}

  get isActive(): boolean {
    return this.a !== null && this.b !== null;
  }

  update(a: Point, b: Point, canvas: Size): void {
    this.a = a;
    this.b = b;
    const ratio = Math.hypot(b.x - a.x, b.y - a.y) / spanAlongDirection(a, b, canvas);
    const { minLengthRatio, maxLengthRatio } = this.config;
    this.valid = ratio >= minLengthRatio;
    this.lengthRatio = clamp01((ratio - minLengthRatio) / (maxLengthRatio - minLengthRatio));
  }

  /** 結束握持並回傳最後狀態。 */
  release(): DraftSnapshot | null {
    const result = this.snapshot();
    this.reset();
    return result;
  }

  snapshot(): DraftSnapshot | null {
    if (!this.a || !this.b) return null;
    return { a: this.a, b: this.b, valid: this.valid, lengthRatio: this.lengthRatio };
  }

  reset(): void {
    this.a = null;
    this.b = null;
    this.valid = false;
    this.lengthRatio = 0;
  }
}
