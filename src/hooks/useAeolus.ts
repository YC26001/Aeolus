import { useCallback, useEffect, useRef, useState } from 'react';
import { AeolusController } from '../core/AeolusController';
import { WebAudioSynth } from '../core/audio/WebAudioSynth';
import { findScale } from '../core/constants/scales';
import {
  DEFAULT_DEPTH_CALIBRATION,
  isValidCalibration,
  type DepthCalibration,
} from '../core/gestures/HandDepthEstimator';
import { CanvasRenderer } from '../core/renderer/CanvasRenderer';
import { CameraError, CameraSource } from '../core/vision/CameraSource';
import { MediaPipeTracker } from '../core/vision/MediaPipeTracker';
import {
  clearCalibration,
  loadCalibration,
  loadIgnoreSilentSwitch,
  loadSettings,
  loadStrings,
  saveCalibration,
  saveIgnoreSilentSwitch,
  saveSettings,
  saveStrings,
} from '../storage/persistence';
import { GesturePointerBridge } from '../ui/GesturePointerBridge';

export type AeolusStatus = 'loading-model' | 'ready' | 'starting' | 'running' | 'error';

export const VOLUME_SLIDER_ID = 'volume';
export const REACH_SLIDER_ID = 'reach';
/** 設定面板距離條讀取的 CSS 變數（0 遠 ~ 1 近）。 */
export const NEARNESS_VAR = '--nearness';

/** 食指停留多久觸發設定按鈕。 */
export const DWELL_MS = 2000;
const SETTINGS_SAVE_DELAY_MS = 300;
const SLIDER_PRECISION = 100;
const roundSlider = (ratio: number): number => Math.round(ratio * SLIDER_PRECISION) / SLIDER_PRECISION;
const MODEL_LOAD_ERROR = '手部偵測模型載入失敗，請檢查網路連線後重新整理。';
const AUDIO_ERROR = '無法啟動音效，請確認瀏覽器支援 Web Audio。';

const toMessage = (error: unknown): string =>
  error instanceof CameraError ? error.message : '啟動失敗，請重新整理頁面再試一次。';

const CALIBRATION_NO_HAND = '沒有偵測到手，請把手放進畫面再試一次。';
const CALIBRATION_TOO_CLOSE = '最近與最遠的位置太接近，請拉開前後距離後再設定。';

/**
 * React 與 AeolusController 的橋接層。
 * 控制器與手勢介面橋接器存在 useRef 中；React state 只保存低頻 UI 狀態。
 */
export const useAeolus = () => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cursorLayerRef = useRef<HTMLDivElement>(null);
  /** 設定面板中的即時距離條；每幀直接寫入 CSS 變數，不經 React state。 */
  const nearnessMeterRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AeolusController | null>(null);
  const bridgeRef = useRef<GesturePointerBridge | null>(null);
  const modelFailedRef = useRef(false);

  const [status, setStatus] = useState<AeolusStatus>('loading-model');
  const [error, setError] = useState<string | null>(null);
  // 上次保存的設定（只在第一次渲染時讀取）。
  const [stored] = useState(loadSettings);
  const [scaleId, setScaleId] = useState(stored.scaleId);
  const [volume, setVolume] = useState(stored.volume);
  const [pluckReach, setPluckReach] = useState(stored.pluckReach);
  const [calibration, setCalibration] = useState<DepthCalibration>(loadCalibration);
  const [calibrationMessage, setCalibrationMessage] = useState<string | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(stored.showSkeleton);
  const [isPanelOpen, setPanelOpen] = useState(false);
  const [stringCount, setStringCount] = useState(0);
  /** 鎖定時只能撥弦；第一次使用預設解開，之後沿用上次的狀態。 */
  const [isEditLocked, setEditLocked] = useState(stored.editLocked);
  const [ignoreSilentSwitch, setIgnoreSilentSwitch] = useState(loadIgnoreSilentSwitch);

  // 只讀取初始值建立控制器；之後的變更由下方各自的 effect 同步。
  const initialSettings = useRef({
    scaleId,
    volume,
    showSkeleton,
    pluckReach,
    calibration,
    ignoreSilentSwitch,
    isEditLocked,
  });

  // 建立控制器、預載模型、監聽尺寸變化；卸載時完整釋放資源。
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const cursorLayer = cursorLayerRef.current;
    if (!stage || !canvas || !cursorLayer) return;

    const bridge = new GesturePointerBridge(stage, cursorLayer, {
      dwellMs: DWELL_MS,
      onSlide: (id, ratio) => {
        if (id === VOLUME_SLIDER_ID) setVolume(roundSlider(ratio));
        if (id === REACH_SLIDER_ID) setPluckReach(roundSlider(ratio));
      },
    });
    bridgeRef.current = bridge;

    const settings = initialSettings.current;
    const controller = new AeolusController(
      {
        tracker: new MediaPipeTracker(),
        audio: new WebAudioSynth(),
        renderer: new CanvasRenderer(canvas),
        camera: new CameraSource(),
      },
      findScale(settings.scaleId),
      {
        onStringCountChange: setStringCount,
        onStringsChange: saveStrings,
        onCursors: (cursors, nowMs) => bridge.update(cursors, nowMs),
        onNearness: (nearness) => {
          const meter = nearnessMeterRef.current;
          if (!meter) return;
          meter.style.setProperty(NEARNESS_VAR, (nearness ?? 0).toFixed(3));
          meter.toggleAttribute('data-empty', nearness === null);
        },
      },
    );
    controller.setVolume(settings.volume);
    controller.setPluckReach(settings.pluckReach);
    controller.setDepthCalibration(settings.calibration);
    controller.setIgnoreSilentSwitch(settings.ignoreSilentSwitch);
    controller.setShowSkeleton(settings.showSkeleton);
    controller.setEditLocked(settings.isEditLocked);
    // 還原上次的琴弦（端點為畫面比例，換方向或裝置時等比縮放）。
    controller.importStrings(loadStrings());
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
      bridge.dispose();
      controllerRef.current = null;
      bridgeRef.current = null;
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

  useEffect(() => {
    controllerRef.current?.setPluckReach(pluckReach);
  }, [pluckReach]);

  useEffect(() => {
    controllerRef.current?.setDepthCalibration(calibration);
  }, [calibration]);

  useEffect(() => {
    controllerRef.current?.setEditLocked(isEditLocked);
  }, [isEditLocked]);

  useEffect(() => {
    controllerRef.current?.setIgnoreSilentSwitch(ignoreSilentSwitch);
    saveIgnoreSilentSwitch(ignoreSilentSwitch);
  }, [ignoreSilentSwitch]);

  // 設定變動後保存；拖動滑桿時數值連續變化，停止 0.3 秒後才寫入一次。
  useEffect(() => {
    const timer = window.setTimeout(
      () => saveSettings({ scaleId, volume, showSkeleton, pluckReach, editLocked: isEditLocked }),
      SETTINGS_SAVE_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [scaleId, volume, showSkeleton, pluckReach, isEditLocked]);

  const toggleEditLock = useCallback(() => setEditLocked((locked) => !locked), []);

  /** 以目前手的位置設定近點或遠點；結果不合理時保留原值並提示。 */
  const calibrate = useCallback(
    (which: 'near' | 'far') => {
      const size = controllerRef.current?.captureDepthSample() ?? null;
      if (size === null) {
        setCalibrationMessage(CALIBRATION_NO_HAND);
        return;
      }
      const next =
        which === 'near' ? { ...calibration, nearSize: size } : { ...calibration, farSize: size };
      if (!isValidCalibration(next)) {
        setCalibrationMessage(CALIBRATION_TOO_CLOSE);
        return;
      }
      setCalibration(next);
      saveCalibration(next);
      setCalibrationMessage(which === 'near' ? '已設定最近位置。' : '已設定最遠位置。');
    },
    [calibration],
  );

  const calibrateNear = useCallback(() => calibrate('near'), [calibrate]);
  const calibrateFar = useCallback(() => calibrate('far'), [calibrate]);
  const resetCalibration = useCallback(() => {
    setCalibration(DEFAULT_DEPTH_CALIBRATION);
    clearCalibration();
    setCalibrationMessage('已恢復預設（約 10～70 公分）。');
  }, []);

  // 設定開啟時：不建立／撥奏／刪除琴弦，捏合改為點擊介面。
  useEffect(() => {
    controllerRef.current?.setInteractionMode(isPanelOpen ? 'menu' : 'play');
    bridgeRef.current?.setMenuOpen(isPanelOpen);
  }, [isPanelOpen]);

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
    refs: { stageRef, canvasRef, videoRef, cursorLayerRef },
    status,
    error,
    start,
    stringCount,
    isEditLocked,
    toggleEditLock,
    settings: {
      stringCount,
      clearStrings,
      scaleId,
      setScaleId,
      volume,
      setVolume,
      pluckReach,
      setPluckReach,
      nearnessMeterRef,
      ignoreSilentSwitch,
      setIgnoreSilentSwitch,
      calibrateNear,
      calibrateFar,
      resetCalibration,
      calibrationMessage,
      isCalibrated:
        calibration.nearSize !== DEFAULT_DEPTH_CALIBRATION.nearSize ||
        calibration.farSize !== DEFAULT_DEPTH_CALIBRATION.farSize,
      showSkeleton,
      setShowSkeleton,
      isPanelOpen,
      setPanelOpen,
    },
  };
};

export type AeolusSettings = ReturnType<typeof useAeolus>['settings'];
