# Aeolus — 手勢偵測虛擬風弦琴

用前鏡頭追蹤手部骨架，以手勢演奏虛擬琴弦。純前端，影像只在本機處理。

- **建立琴弦**：畫面一開始沒有琴弦。雙手各自捏合（拇指＋食指）並拉開會顯示預覽，放開後琴弦就固定在該位置（任意角度）。長度對應目前音階的音符，越長越低；長度以「該方向能拉到的最長距離」為基準，直向手機橫拉也能涵蓋完整音域。
- **撥奏**：食指劃過任一琴弦發聲。最多 12 條。
- **撥弦距離**：以手掌在畫面中的大小估算手與鏡頭的遠近，可在設定用滑桿限制「多近才會撥響」，太遠時游標變成灰色空心圈、劃過不發聲。設定中的距離條即時顯示目前手的位置，方便校正。
- **刪除**：單手捏住琴弦（琴弦會跟著手移動），甩出或拖到畫面邊緣的紅色區域後放開即刪除；在中間放開則彈回原位。
- **設定**：食指停在右下角設定按鈕上 2 秒開啟（也可直接點擊）。設定開啟時不會建立／撥奏琴弦，捏合即點擊、捏住音量條可拖動、捏合空白處關閉；游標靠近按鈕會自動吸附，捏合期間鎖定目標。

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
├── interfaces/      IAudioEngine / IHandTracker / IRenderer / IVideoSource
├── constants/       手部節點常數、音階頻率表
├── audio/           WebAudioSynth：三角波 + 泛音 + 指數衰減撥弦音
├── vision/          MediaPipeTracker、CameraSource
├── gestures/        PinchDetector（以手掌尺寸正規化，含遲滯）、HandDepthEstimator（手掌大小→遠近度，平滑＋遲滯）、StringDraft（拉弦預覽）、StringGrab（單手抓弦、甩出／拖出刪除）
├── physics/         VirtualString（比例座標線段、阻尼震動）、StringMotion（平移／彈回／飛出淡出）、geometry（線段相交、點到線段距離）
├── renderer/        CanvasRenderer：object-fit cover 換算、鏡像、骨架、貝茲琴弦
└── AeolusController 依賴注入協調各模組
src/ui/              GesturePointerBridge：手勢游標 → DOM（停留觸發、捏合點擊、拖動滑桿），直接寫 DOM 不經 React state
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
