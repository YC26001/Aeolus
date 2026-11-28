import type { IVideoSource } from '../interfaces/IVideoSource';

const IDEAL_WIDTH = 1280;
const IDEAL_HEIGHT = 720;

export type CameraErrorCode = 'permission-denied' | 'not-found' | 'in-use' | 'insecure' | 'unknown';

export class CameraError extends Error {
  constructor(
    readonly code: CameraErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CameraError';
  }
}

const toCameraError = (error: unknown): CameraError => {
  const name = error instanceof DOMException ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new CameraError('permission-denied', '鏡頭權限被拒絕，請在瀏覽器設定中允許使用相機後重新整理。');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new CameraError('not-found', '找不到可用的前鏡頭，請確認裝置已連接攝影機。');
    case 'NotReadableError':
    case 'AbortError':
      return new CameraError('in-use', '鏡頭正被其他應用程式使用中，請關閉後再試一次。');
    default:
      return new CameraError('unknown', '無法啟動鏡頭，請重新整理頁面再試一次。');
  }
};

/** 前鏡頭串流的開啟與釋放。 */
export class CameraSource implements IVideoSource {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;

  async start(video: HTMLVideoElement): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new CameraError('insecure', '此瀏覽器不支援鏡頭存取，或頁面未透過 HTTPS 開啟。');
    }
    this.stop();

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // 只給 ideal，不寫死寬高：手機會依方向自動回傳直向或橫向解析度。
        video: {
          facingMode: 'user',
          width: { ideal: IDEAL_WIDTH },
          height: { ideal: IDEAL_HEIGHT },
        },
      });
    } catch (error) {
      throw toCameraError(error);
    }

    this.video = video;
    video.srcObject = this.stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
  }

  stop(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
  }
}
