import type { Point } from '../types';

/**
 * One Euro Filter（Casiez et al., 2012）：依移動速度調整截止頻率的低通濾波。
 * 慢速時強力平滑（去抖），快速時降低平滑（低延遲），適合手勢游標。
 */
export interface OneEuroConfig {
  /** 靜止時的最低截止頻率（Hz），越低越穩、越黏。 */
  readonly minCutoff: number;
  /** 速度係數，越高則快速移動時延遲越小。 */
  readonly beta: number;
  /** 速度估計本身的截止頻率（Hz）。 */
  readonly derivativeCutoff: number;
}

export const DEFAULT_ONE_EURO: OneEuroConfig = {
  minCutoff: 1.2,
  beta: 0.015,
  derivativeCutoff: 1,
};

const MS_PER_SECOND = 1000;

const smoothingFactor = (cutoffHz: number, dtSeconds: number): number => {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSeconds);
};

class OneEuroScalar {
  private value: number | null = null;
  private derivative = 0;

  constructor(private readonly config: OneEuroConfig) {}

  filter(raw: number, dtSeconds: number): number {
    if (this.value === null || dtSeconds <= 0) {
      this.value = raw;
      return raw;
    }
    const rawDerivative = (raw - this.value) / dtSeconds;
    const aD = smoothingFactor(this.config.derivativeCutoff, dtSeconds);
    this.derivative += aD * (rawDerivative - this.derivative);

    const cutoff = this.config.minCutoff + this.config.beta * Math.abs(this.derivative);
    const a = smoothingFactor(cutoff, dtSeconds);
    this.value += a * (raw - this.value);
    return this.value;
  }
}

/** 二維點的 One Euro 濾波。 */
export class OneEuroPointFilter {
  private readonly x: OneEuroScalar;
  private readonly y: OneEuroScalar;
  private lastMs: number | null = null;

  constructor(config: OneEuroConfig = DEFAULT_ONE_EURO) {
    this.x = new OneEuroScalar(config);
    this.y = new OneEuroScalar(config);
  }

  filter(point: Point, nowMs: number): Point {
    const dt = this.lastMs === null ? 0 : (nowMs - this.lastMs) / MS_PER_SECOND;
    this.lastMs = nowMs;
    return { x: this.x.filter(point.x, dt), y: this.y.filter(point.y, dt) };
  }
}

/** 依手的 id 維護各自的濾波器；手離開畫面後丟棄，重新入鏡不會從舊位置滑過來。 */
export class HandPointSmoother {
  private readonly filters = new Map<string, OneEuroPointFilter>();

  constructor(private readonly config: OneEuroConfig = DEFAULT_ONE_EURO) {}

  smooth(handId: string, point: Point, nowMs: number): Point {
    let filter = this.filters.get(handId);
    if (!filter) {
      filter = new OneEuroPointFilter(this.config);
      this.filters.set(handId, filter);
    }
    return filter.filter(point, nowMs);
  }

  retain(handIds: ReadonlySet<string>): void {
    for (const id of this.filters.keys()) {
      if (!handIds.has(id)) this.filters.delete(id);
    }
  }

  reset(): void {
    this.filters.clear();
  }
}
