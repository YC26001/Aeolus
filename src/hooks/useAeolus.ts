import { useCallback, useEffect, useRef, useState } from 'react';
import { AeolusController } from '../core/AeolusController';
import { WebAudioSynth } from '../core/audio/WebAudioSynth';
import { DEFAULT_SCALE_ID, findScale } from '../core/constants/scales';
import { CanvasRenderer } from '../core/renderer/CanvasRenderer';
import { CameraError, CameraSource } from '../core/vision/CameraSource';
import { MediaPipeTracker } from '../core/vision/MediaPipeTracker';

export type AeolusStatus = 'loading-model' | 'ready' | 'starting' | 'running' | 'error';

const DEFAULT_VOLUME = 0.7;
const MODEL_LOAD_ERROR = '手部偵測模型載入失敗，請檢查網路連線後重新整理。';
const AUDIO_ERROR = '無法啟動音效，請確認瀏覽器支援 Web Audio。';

const toMessage = (error: unknown): string =>
  error instanceof CameraError ? error.message : '啟動失敗，請重新整理頁面再試一次。';

/**
 * React 與 AeolusController 的橋接層。
 * 控制器存在 useRef 中；React state 只保存低頻 UI 狀態。
 */
export const useAeolus = () => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controllerRef = useRef<AeolusController | null>(null);
  const modelFailedRef = useRef(false);

  const [status, setStatus] = useState<AeolusStatus>('loading-model');
  const [error, setError] = useState<string | null>(null);
  const [scaleId, setScaleId] = useState(DEFAULT_SCALE_ID);
  const [volume, setVolume] = useState(DEFAULT_VOLUME);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [isPanelOpen, setPanelOpen] = useState(false);
  const [stringCount, setStringCount] = useState(0);

  // 只讀取初始值建立控制器；之後的變更由下方各自的 effect 同步。
  const initialSettings = useRef({ scaleId, volume, showSkeleton });

  // 建立控制器、預載模型、監聽尺寸變化；卸載時完整釋放資源。
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const settings = initialSettings.current;
    const controller = new AeolusController(
      {
        tracker: new MediaPipeTracker(),
        audio: new WebAudioSynth(),
        renderer: new CanvasRenderer(canvas),
        camera: new CameraSource(),
      },
      findScale(settings.scaleId),
      { onStringCountChange: setStringCount },
    );
    controller.setVolume(settings.volume);
    controller.setShowSkeleton(settings.showSkeleton);
    controllerRef.current = controller;

    let active = true;

    const handleResize = () => {
      const rect = stage.getBoundingClientRect();
      controller.resize({ width: rect.width, height: rect.height }, window.devicePixelRatio || 1);
    };
    handleResize();

    const observer = new ResizeObserver(handleResize);
    observer.observe(stage);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);

    setStatus('loading-model');
    controller
      .initialize()
      .then(() => active && setStatus('ready'))
      .catch(() => {
        if (!active) return;
        modelFailedRef.current = true;
        setError(MODEL_LOAD_ERROR);
        setStatus('error');
      });

    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setScale(findScale(scaleId));
  }, [scaleId]);

  useEffect(() => {
    controllerRef.current?.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    controllerRef.current?.setShowSkeleton(showSkeleton);
  }, [showSkeleton]);

  /** 必須直接綁定在 onClick：音效解鎖需在同步事件內完成。 */
  const start = useCallback(() => {
    // 模型載入失敗時無法演奏，重新整理以重新下載模型。
    if (modelFailedRef.current) {
      window.location.reload();
      return;
    }
    const controller = controllerRef.current;
    const video = videoRef.current;
    if (!controller || !video) return;

    try {
      controller.unlockAudio();
    } catch {
      setError(AUDIO_ERROR);
      setStatus('error');
      return;
    }

    setError(null);
    setStatus('starting');
    controller
      .start(video)
      .then(() => setStatus('running'))
      .catch((err: unknown) => {
        setError(toMessage(err));
        setStatus('error');
      });
  }, []);

  const clearStrings = useCallback(() => controllerRef.current?.clearStrings(), []);

  return {
    refs: { stageRef, canvasRef, videoRef },
    status,
    error,
    start,
    stringCount,
    settings: {
      stringCount,
      clearStrings,
      scaleId,
      setScaleId,
      volume,
      setVolume,
      showSkeleton,
      setShowSkeleton,
      isPanelOpen,
      setPanelOpen,
    },
  };
};

export type AeolusSettings = ReturnType<typeof useAeolus>['settings'];
