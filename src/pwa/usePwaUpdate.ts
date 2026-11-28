import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

/** 與 vite.config.ts 的版本檔名一致（建置時輸出到網站根目錄）。 */
const VERSION_URL = './version.json';

export type UpdateStatus =
  | 'unsupported' // 開發模式或瀏覽器不支援 service worker
  | 'idle'
  | 'checking'
  | 'downloading' // 伺服器有新版，service worker 正在下載
  | 'up-to-date'
  | 'available'
  | 'applying'
  | 'error';

/** 讀取伺服器上的最新版本號（不經快取）。失敗時回傳 null，不影響更新流程。 */
const fetchLatestVersion = async (): Promise<string | null> => {
  try {
    const response = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return null;
    const data = (await response.json()) as { version?: unknown };
    return typeof data.version === 'string' ? data.version : null;
  } catch {
    return null;
  }
};

const isSupported = (): boolean => import.meta.env.PROD && 'serviceWorker' in navigator;

/**
 * PWA 更新：註冊 service worker（prompt 模式，不自動重新載入），
 * 提供「檢查更新」與「套用更新」。全部是低頻 UI 狀態。
 */
export const usePwaUpdate = () => {
  const [status, setStatus] = useState<UpdateStatus>(isSupported() ? 'idle' : 'unsupported');
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const applyUpdateRef = useRef<((reload?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    if (!isSupported()) return;
    applyUpdateRef.current = registerSW({
      onRegisteredSW: (_url, registration) => {
        registrationRef.current = registration ?? null;
      },
      // 新版 service worker 已下載完成、等待啟用。
      onNeedRefresh: () => {
        setStatus('available');
        void fetchLatestVersion().then(setLatestVersion);
      },
      onRegisterError: () => setStatus('unsupported'),
    });
  }, []);

  const checkForUpdate = useCallback(async () => {
    const registration = registrationRef.current;
    if (!registration) return;
    setStatus('checking');
    try {
      const [, latest] = await Promise.all([registration.update(), fetchLatestVersion()]);
      setLatestVersion(latest);
      // 有新版時 onNeedRefresh 會把狀態改成 available；這裡處理已在等待或沒有新版的情況。
      const hasWaiting = registration.waiting !== null || registration.installing !== null;
      const isNewer = latest !== null && latest !== __APP_VERSION__;
      setStatus((current) => {
        if (current === 'available' || registration.waiting !== null) return 'available';
        if (hasWaiting || isNewer) return 'downloading';
        return 'up-to-date';
      });
    } catch {
      setStatus('error');
    }
  }, []);

  const applyUpdate = useCallback(() => {
    if (!applyUpdateRef.current) return;
    setStatus('applying');
    // 啟用新版 service worker 並重新載入頁面。
    void applyUpdateRef.current(true);
  }, []);

  return {
    currentVersion: __APP_VERSION__,
    latestVersion,
    status,
    checkForUpdate,
    applyUpdate,
  };
};

export type PwaUpdate = ReturnType<typeof usePwaUpdate>;
