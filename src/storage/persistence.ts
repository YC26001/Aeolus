import { DEFAULT_SCALE_ID, SCALES } from '../core/constants/scales';
import {
  DEFAULT_DEPTH_CALIBRATION,
  isValidCalibration,
  type DepthCalibration,
} from '../core/gestures/HandDepthEstimator';
import type { SavedString } from '../core/types';

/**
 * 本機保存（localStorage）：琴弦與設定只存在這台裝置的這個瀏覽器（或主畫面 App）中。
 * 所有讀寫都包在 try/catch：無痕模式或儲存被封鎖時照常運作，只是不會保存。
 * 讀到格式不符或損壞的資料一律退回預設值，不會讓 App 開不起來。
 */

const KEYS = {
  settings: 'aeolus.settings.v1',
  strings: 'aeolus.strings.v1',
  calibration: 'aeolus.depthCalibration',
  ignoreSilentSwitch: 'aeolus.ignoreSilentSwitch',
} as const;

const readJson = (key: string): unknown => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
};

const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 無法儲存時僅在本次使用。
  }
};

const remove = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch {
    // 無法存取儲存時忽略。
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const finiteOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

// ── 設定 ────────────────────────────────────────────────

export interface StoredSettings {
  readonly scaleId: string;
  readonly volume: number;
  readonly showSkeleton: boolean;
  readonly pluckReach: number;
  readonly editLocked: boolean;
}

export const DEFAULT_SETTINGS: StoredSettings = {
  scaleId: DEFAULT_SCALE_ID,
  volume: 0.7,
  showSkeleton: false,
  pluckReach: 1,
  editLocked: false,
};

/** 逐欄驗證：單一欄位損壞只影響該欄位，其餘照常還原。 */
export const loadSettings = (): StoredSettings => {
  const data = readJson(KEYS.settings);
  if (!isRecord(data)) return DEFAULT_SETTINGS;
  const scaleId =
    typeof data.scaleId === 'string' && SCALES.some((s) => s.id === data.scaleId)
      ? data.scaleId
      : DEFAULT_SETTINGS.scaleId;
  return {
    scaleId,
    volume: clamp01(finiteOr(data.volume, DEFAULT_SETTINGS.volume)),
    showSkeleton: typeof data.showSkeleton === 'boolean' ? data.showSkeleton : DEFAULT_SETTINGS.showSkeleton,
    pluckReach: clamp01(finiteOr(data.pluckReach, DEFAULT_SETTINGS.pluckReach)),
    editLocked: typeof data.editLocked === 'boolean' ? data.editLocked : DEFAULT_SETTINGS.editLocked,
  };
};

export const saveSettings = (settings: StoredSettings): void => writeJson(KEYS.settings, settings);

// ── 琴弦 ────────────────────────────────────────────────

/** 端點比例允許稍微超出畫面（拖到邊緣的琴弦），超出太多視為損壞。 */
const MIN_RATIO = -0.5;
const MAX_RATIO = 1.5;

const isRatio = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= MIN_RATIO && value <= MAX_RATIO;

const toPoint = (value: unknown) =>
  isRecord(value) && isRatio(value.x) && isRatio(value.y) ? { x: value.x, y: value.y } : null;

const toSavedString = (value: unknown): SavedString | null => {
  if (!isRecord(value) || !isRecord(value.note)) return null;
  const { name, frequency } = value.note;
  const start = toPoint(value.start);
  const end = toPoint(value.end);
  if (typeof name !== 'string' || typeof frequency !== 'number' || !(frequency > 0)) return null;
  if (!start || !end) return null;
  return { note: { name, frequency }, start, end, pitch: clamp01(finiteOr(value.pitch, 0)) };
};

/** 損壞的單條琴弦會被略過，其餘照常還原。 */
export const loadStrings = (): SavedString[] => {
  const data = readJson(KEYS.strings);
  if (!Array.isArray(data)) return [];
  return data.map(toSavedString).filter((s): s is SavedString => s !== null);
};

export const saveStrings = (strings: readonly SavedString[]): void => writeJson(KEYS.strings, strings);

// ── 遠近校正 ────────────────────────────────────────────

/**
 * 舊版會在每次載入時把當時的預設值（10～50 公分）寫入儲存，
 * 讀到這組值代表使用者其實沒有校正過，改用目前的預設值。
 */
const LEGACY_DEFAULT_CALIBRATION: DepthCalibration = { nearSize: 1, farSize: 0.2 };

export const loadCalibration = (): DepthCalibration => {
  const data = readJson(KEYS.calibration);
  if (!isRecord(data)) return DEFAULT_DEPTH_CALIBRATION;
  const candidate = { nearSize: Number(data.nearSize), farSize: Number(data.farSize) };
  const isLegacy =
    candidate.nearSize === LEGACY_DEFAULT_CALIBRATION.nearSize &&
    candidate.farSize === LEGACY_DEFAULT_CALIBRATION.farSize;
  return isValidCalibration(candidate) && !isLegacy ? candidate : DEFAULT_DEPTH_CALIBRATION;
};

/** 只在使用者實際校正時保存；重設時清除，讓之後的預設值調整能套用。 */
export const saveCalibration = (calibration: DepthCalibration): void =>
  writeJson(KEYS.calibration, calibration);

export const clearCalibration = (): void => remove(KEYS.calibration);

// ── 忽略靜音模式 ────────────────────────────────────────

/** 預設開啟；讀取失敗時也視為開啟。 */
export const loadIgnoreSilentSwitch = (): boolean => readJson(KEYS.ignoreSilentSwitch) !== false;

export const saveIgnoreSilentSwitch = (enabled: boolean): void =>
  writeJson(KEYS.ignoreSilentSwitch, enabled);
