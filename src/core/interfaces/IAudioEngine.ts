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
  /**
   * 是否忽略裝置的靜音開關（iOS）。不支援的平台可忽略此設定。
   * 開啟時可能暫停或壓低其他 App 正在播放的音樂。
   */
  setIgnoreSilentSwitch(enabled: boolean): void;
  dispose(): void;
}
