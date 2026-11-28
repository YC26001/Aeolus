import type { Point, Size } from '../types';

export interface StringDraftConfig {
  /** 琴弦長度 / 畫布長邊 低於此比例時，放開不建立琴弦。 */
  readonly minLengthRatio: number;
  /** 達到此比例即視為最長（對應音階最低音）。 */
  readonly maxLengthRatio: number;
}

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

  update(a: Point, b: Point, canvas: Size): DraftSnapshot {
    this.a = a;
    this.b = b;
    const longSide = Math.max(canvas.width, canvas.height, 1);
    const ratio = Math.hypot(b.x - a.x, b.y - a.y) / longSide;
    const { minLengthRatio, maxLengthRatio } = this.config;
    this.valid = ratio >= minLengthRatio;
    this.lengthRatio = clamp01((ratio - minLengthRatio) / (maxLengthRatio - minLengthRatio));
    return this.snapshot()!;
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
