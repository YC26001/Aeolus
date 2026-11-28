export interface IVideoSource {
  /** 開啟攝影機並綁定到 video 元素，播放後才 resolve。 */
  start(video: HTMLVideoElement): Promise<void>;
  stop(): void;
}
