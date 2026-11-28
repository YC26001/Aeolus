import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base: './' 讓所有資源使用相對路徑，部署到 https://<user>.github.io/<repo>/ 也能正常載入。
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
});
