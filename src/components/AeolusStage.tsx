import type { RefObject } from 'react';
import type { AeolusStatus } from '../hooks/useAeolus';

interface AeolusStageProps {
  stageRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  status: AeolusStatus;
  error: string | null;
  onStart: () => void;
}

const STATUS_TEXT: Record<AeolusStatus, string> = {
  'loading-model': '正在載入手部偵測模型…',
  ready: '模型已就緒',
  starting: '正在開啟前鏡頭…',
  running: '',
  error: '',
};

/** 全螢幕舞台：隱藏的 <video> 作為影像來源，<canvas> 負責所有繪製。 */
export const AeolusStage = ({
  stageRef,
  canvasRef,
  videoRef,
  status,
  error,
  onStart,
}: AeolusStageProps) => {
  const isBusy = status === 'loading-model' || status === 'starting';
  const canStart = status === 'ready' || (status === 'error' && error !== null);
  const showOverlay = status !== 'running';

  return (
    <div ref={stageRef} className="absolute inset-0 overflow-hidden">
      {/* 不使用 display:none，iOS Safari 才會持續解碼影格。 */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="pointer-events-none absolute h-px w-px opacity-0"
        aria-hidden="true"
      />
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full touch-none" />

      {showOverlay && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#05070d]/70 px-6 backdrop-blur-sm">
          <div className="flex w-full max-w-sm flex-col items-center text-center">
            <h1 className="bg-gradient-to-b from-white to-sky-300 bg-clip-text text-5xl font-light tracking-[0.3em] text-transparent drop-shadow-[0_0_24px_rgba(56,189,248,0.45)] sm:text-6xl">
              AEOLUS
            </h1>
            <p className="mt-3 text-sm tracking-wide text-slate-400">
              手勢偵測虛擬風弦琴
            </p>
            <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-left text-xs text-slate-400">
              <dt className="text-slate-300">建立</dt>
              <dd>雙手捏合，拉開後放開</dd>
              <dt className="text-slate-300">撥奏</dt>
              <dd>食指劃過琴弦，越長音越低；可在設定限制距離</dd>
              <dt className="text-slate-300">移動</dt>
              <dd>單手捏住琴弦拖動後放開</dd>
              <dt className="text-slate-300">刪除</dt>
              <dd>食指、中指、無名指併攏，小指彎起，劃過琴弦</dd>
              <dt className="text-slate-300">鎖定</dt>
              <dd>手停在左上角鎖頭 1.5 秒切換，鎖起時只能撥弦</dd>
              <dt className="text-slate-300">設定</dt>
              <dd>手停在右上角按鈕 2 秒開啟或關閉，設定中捏合即點擊</dd>
            </dl>

            <div className="mt-10 min-h-12 w-full" aria-live="polite">
              {error ? (
                <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                  {error}
                </p>
              ) : (
                <p className="flex items-center justify-center gap-2 text-sm text-slate-300">
                  {isBusy && (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-300/30 border-t-sky-300" />
                  )}
                  {STATUS_TEXT[status]}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onStart}
              disabled={!canStart}
              className="mt-6 min-h-12 w-full rounded-full border border-sky-300/40 bg-sky-400/15 px-8 text-base font-medium tracking-wider text-sky-100 shadow-[0_0_32px_-4px_rgba(56,189,248,0.6)] transition hover:bg-sky-400/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:border-slate-600/40 disabled:bg-slate-700/20 disabled:text-slate-500 disabled:shadow-none"
            >
              {status === 'error' ? '重新嘗試' : '開始演奏'}
            </button>
            <p className="mt-4 text-xs text-slate-500">需要前鏡頭權限，影像只在你的裝置上處理。</p>
          </div>
        </div>
      )}
    </div>
  );
};
