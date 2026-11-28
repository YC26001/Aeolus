# Aeolus — 手勢偵測虛擬風弦琴

用前鏡頭追蹤手部骨架，以手勢演奏虛擬琴弦。純前端，影像只在本機處理。

- **撥奏**：食指左右劃過直立琴弦發聲。
- **拉弦**：雙手各自捏合（拇指＋食指）拉出一條琴弦並持續發聲；拉得越長張力越大、音越高，鬆手時回彈並撥出一聲。

**技術**：React + TypeScript + Vite · Tailwind CSS · MediaPipe HandLandmarker · Web Audio API · Canvas 2D

## 開發

```bash
npm install
npm run dev      # 本機開發（localhost 可直接使用鏡頭）
npm run build    # 型別檢查 + 正式建置到 dist/
```

手機實機測試需透過 HTTPS 開啟（瀏覽器只允許安全來源存取鏡頭）。

## 架構

```text
src/core/            純 TypeScript，所有 60fps 狀態都在這裡（不進 React state）
├── interfaces/      IAudioEngine / IToneEngine / IHandTracker / IRenderer / IVideoSource
├── constants/       手部節點常數、音階頻率表
├── audio/           WebAudioSynth：撥弦音（三角波＋指數衰減）與拉弦持續音（鋸齒波＋顫音滑音）
├── vision/          MediaPipeTracker、CameraSource
├── gestures/        PinchDetector：以手掌尺寸正規化的捏合判定（含遲滯）
├── physics/         VirtualString（直立弦）、PinchString（雙手拉弦：長度→張力→音高）
├── renderer/        CanvasRenderer：object-fit cover 換算、鏡像、骨架、貝茲琴弦
└── AeolusController 依賴注入協調各模組
src/hooks/useAeolus  以 useRef 持有控制器，只把低頻 UI 狀態放進 useState
src/components/      AeolusStage（舞台 + 啟動遮罩）、ControlPanel（桌機浮動列 / 手機抽屜）
```

### 座標對齊

視訊以 `scale = max(canvasW / videoW, canvasH / videoH)` 等比放大並置中裁切（cover），
MediaPipe 的 0~1 座標經相同的 `scale` 與 `offset` 轉換，再以 `canvasW - x` 鏡像，
因此直向手機與橫向桌機上，骨架都會貼合畫面中的手。

## 部署

推送到 `main` 後由 `.github/workflows/deploy.yml` 建置並發佈到 GitHub Pages
（Repository Settings → Pages → Source 選 **GitHub Actions**）。
