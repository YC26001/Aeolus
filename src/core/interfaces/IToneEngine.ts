/**
 * 持續音（sustain）引擎：用於雙手捏合拉弦時的連續滑音。
 * 與一次性撥弦的 IAudioEngine 分離（ISP），可由同一個實作同時提供。
 */
export interface IToneEngine {
  startTone(frequency: number): void;
  /** 平滑滑音到新頻率。 */
  setToneFrequency(frequency: number): void;
  stopTone(): void;
}
