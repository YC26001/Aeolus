import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** 版本資訊檔：設定頁「檢查更新」時以 no-store 讀取，得知伺服器上的最新版本號。 */
const VERSION_FILE = 'version.json';

const emitVersionFile = (): Plugin => ({
  name: 'aeolus-version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: VERSION_FILE, source: JSON.stringify({ version }) });
  },
});

const MEDIAPIPE_CACHE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

// base: './' 讓所有資源使用相對路徑，部署到 https://<user>.github.io/<repo>/ 也能正常載入。
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [
    react(),
    tailwindcss(),
    emitVersionFile(),
    VitePWA({
      // 有新版時不自動重新載入，由使用者在設定中按「套用更新」，避免演奏中被打斷。
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'Aeolus 手勢風弦琴',
        short_name: 'Aeolus',
        description: '以手勢偵測演奏的虛擬風弦琴',
        lang: 'zh-Hant',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#05070d',
        theme_color: '#05070d',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        globIgnores: [VERSION_FILE],
        // 手部模型與 WASM 版本固定，第一次載入後快取，之後可離線使用。
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/@mediapipe\/tasks-vision@/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'mediapipe-wasm',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxAgeSeconds: MEDIAPIPE_CACHE_MAX_AGE_SECONDS },
            },
          },
          {
            urlPattern: /^https:\/\/storage\.googleapis\.com\/mediapipe-models\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'mediapipe-models',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxAgeSeconds: MEDIAPIPE_CACHE_MAX_AGE_SECONDS },
            },
          },
        ],
      },
    }),
  ],
});
