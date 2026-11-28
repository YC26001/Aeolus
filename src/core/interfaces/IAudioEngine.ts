export interface PluckOptions {
  readonly frequency: number;
  /** 撥弦力度（0~1）。 */
  readonly velocity: number;
}

export interface IAudioEngine {
  /**
   * 建立並解鎖音訊環境。必須在使用者手勢（click / touchend）的
   * 同步呼叫堆疊中執行，才能通過 iOS Safari 的自動播放限制。
   */
  unlock(): void;
  pluck(options: PluckOptions): void;
  /** 主音量（0~1）。 */
  setVolume(volume: number): void;
  dispose(): void;
}
