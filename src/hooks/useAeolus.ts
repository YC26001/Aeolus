import { useCallback, useEffect, useRef, useState } from 'react';
import { AeolusController, DEFAULT_PLUCK_REACH } from '../core/AeolusController';
import { WebAudioSynth } from '../core/audio/WebAudioSynth';
import { DEFAULT_SCALE_ID, findScale } from '../core/constants/scales';
import {
  DEFAULT_DEPTH_CALIBRATION,
  isValidCalibration,
  type DepthCalibration,
} from '../core/gestures/HandDepthEstimator';
import { CanvasRenderer } from '../core/renderer/CanvasRenderer';
import { CameraError, CameraSource } from '../core/vision/CameraSource';
import { MediaPipeTracker } from '../core/vision/MediaPipeTracker';
import { GesturePointerBridge } from '../ui/GesturePointerBridge';

export type AeolusStatus = 'loading-model' | 'ready' | 'starting' | 'running' | 'error';

export const VOLUME_SLIDER_ID = 'volume';
export const REACH_SLIDER_ID = 'reach';
/** 設定面板距離條讀取的 CSS 變數（0 遠 ~ 1 近）。 */
export const NEARNESS_VAR = '--nearness';

const DEFAULT_VOLUME = 0.7;
/** 食指停留多久觸發設定按鈕。 */
export const DWELL_MS = 2000;
const SLIDER_PRECISION = 100;
const roundSlider = (ratio: number): number => Math.round(ratio * SLIDER_PRECISION) / SLIDER_PRECISION;
const MODEL_LOAD_ERROR = '手部偵測模型載入失敗，請檢查網路連線後重新整理。';
const AUDIO_ERROR = '無法啟動音效，請確認瀏覽器支援 Web Audio。';

const toMessage = (error: unknown): string =>
  error instanceof CameraError ? error.message : '啟動失敗，請重新整理頁面再試一次。';

const CALIBRATION_STORAGE_KEY = 'aeolus.depthCalibration';
const CALIBRATION_NO_HAND = '沒有偵測到手，請把手放進畫面再試一次。';
const CALIBRATION_TOO_CLOSE = '最近與最遠的位置太接近，請拉開前後距離後再設定。';

/**
 * 舊版會在每次載入時把當時的預設值（10～50 公分）寫入儲存，
 * 讀到這組值代表使用者其實沒有校正過，改用目前的預設值。
 */
const LEGACY_DEFAULT_CALIBRATION: DepthCalibration = { nearSize: 1, farSize: 0.2 };

const isLegacyDefault = (c: DepthCalibration): boolean =>
  c.nearSize === LEGACY_DEFAULT_CALIBRATION.nearSize && c.farSize === LEGACY_DEFAULT_CALIBRATION.farSize;

/** 校正值只是單機便利設定：讀寫失敗（隱私模式等）時退回預設值。 */
const loadCalibration = (): DepthCalibration => {
  try {
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return DEFAULT_DEPTH_CALIBRATION;
    const parsed = JSON.parse(raw) as Partial<DepthCalibration>;
    const candidate = { nearSize: Number(parsed.nearSize), farSize: Number(parsed.farSize) };
    if (!isValidCalibration(candidate) || isLegacyDefault(candidate)) return DEFAULT_DEPTH_CALIBRATION;
    return candidate;
  } catch {
    return DEFAULT_DEPTH_CALIBRATION;
  }
};

const SILENT_SWITCH_STORAGE_KEY = 'aeolus.ignoreSilentSwitch';

/** 忽略靜音模式：預設開啟；讀取失敗時也視為開啟。 */
const loadIgnoreSilentSwitch = (): boolean => {
  try {
    return localStorage.getItem(SILENT_SWITCH_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
};

const saveIgnoreSilentSwitch = (enabled: boolean): void => {
  try {
    localStorage.setItem(SILENT_SWITCH_STORAGE_KEY, String(enabled));
  } catch {
    // 無法儲存時僅在本次使用。
  }
};

const clearSavedCalibration = (): void => {
  try {
    localStorage.removeItem(CALIBRATION_STORAGE_KEY);
  } catch {
    // 無法存取儲存時忽略。
  }
};

const saveCalibration = (calibration: DepthCalibration): void => {
  try {
    localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(calibration));
  } catch {
    // 無法儲存時僅在本次使用。
  }
};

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
  const [scaleId, setScaleId] = useState(DEFAULT_SCALE_ID);
  const [volume, setVolume] = useState(DEFAULT_VOLUME);
  const [pluckReach, setPluckReach] = useState(DEFAULT_PLUCK_REACH);
  const [calibration, setCalibration] = useState<DepthCalibration>(loadCalibration);
  const [calibrationMessage, setCalibrationMessage] = useState<string | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [isPanelOpen, setPanelOpen] = useState(false);
  const [stringCount, setStringCount] = useState(0);
  /** 鎖定時只能撥弦；預設解開，第一次使用才能建立琴弦。 */
  const [isEditLocked, setEditLocked] = useState(false);
  const [ignoreSilentSwitch, setIgnoreSilentSwitch] = useState(loadIgnoreSilentSwitch);

  // 只讀取初始值建立控制器；之後的變更由下方各自的 effect 同步。
  const initialSettings = useRef({
    scaleId,
    volume,
    showSkeleton,
    pluckReach,
    calibration,
    ignoreSilentSwitch,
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
    clearSavedCalibration();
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
