# Aeolus — 手勢偵測虛擬風弦琴

用前鏡頭追蹤手部骨架，以手勢演奏虛擬琴弦。純前端，影像只在本機處理。

- **建立琴弦**：畫面一開始沒有琴弦。雙手各自捏合（拇指＋食指）並拉開會顯示預覽，放開後琴弦就固定在該位置（任意角度）。長度對應目前音階的音符，越長越低；長度以「該方向能拉到的最長距離」為基準，直向手機橫拉也能涵蓋完整音域。
- **撥奏**：食指劃過任一琴弦發聲。最多 12 條。
- **移動**：單手捏住琴弦拖動，放開後停在新位置；移動不到 5px 視為沒有移動。
- **刪除**：食指、中指、無名指伸直併攏、小指彎起，劃過琴弦即刪除（小指彎起的條件可避免手掌攤平時誤刪）。
- **鎖定**：左上角鎖頭，游標吸附後停留 1.5 秒切換（也可直接點擊）。鎖起時只能撥弦（三指併攏的手也視為撥弦），解開才能建立、移動、刪除琴弦；預設為解開。
- **撥弦距離**：以手掌大小（手腕到三個指根取最長，降低傾斜影響）估算遠近，依 1/大小 線性對應到近點～遠點（預設約 10～70 公分）。設定中可用滑桿限制多近才會撥響，並以「設為最近／設為最遠」依自己的鏡頭與手校正；太遠時游標變成灰色空心圈、劃過不發聲。
- **設定**：右上角按鈕，游標吸附後停留 2 秒開啟或關閉（也可直接點擊）。開啟後為全畫面大按鈕版面，只追蹤一隻手：游標為食指指尖紅點（One Euro 濾波去抖，與演奏畫面位置一致），靠近按鈕時被磁吸拉近、按鈕外框亮起；捏合即點擊（捏合期間游標凍結、目標鎖定）、捏住滑桿拖動；食指與中指併攏上下移動可捲動（拖曳為主，離起點超過畫面高度 20% 時加上自動捲動，放開後拖曳保留慣性）。設定開啟時不會建立、撥奏、移動或刪除琴弦。
- **iOS 靜音模式**：以 Audio Session API 將音訊設為 playback，靜音開關打開時仍會發聲（iOS 16.4 以上）；可在設定關閉，關閉後可與其他 App 的音樂混音。
- **PWA**：可加入主畫面以 App 方式開啟；手部模型與 WASM 第一次載入後快取，可離線使用。設定中顯示目前版本號，可「檢查更新」並在下載完成後「套用更新」（不會自動重新載入打斷演奏）。

**技術**：React + TypeScript + Vite · Tailwind CSS · MediaPipe HandLandmarker · Web Audio API · Canvas 2D · vite-plugin-pwa (Workbox)

## 版本

版本號取自 `package.json`，建置時寫入程式與 `version.json`。發布新版前先升版號再推送：

```bash
npm version patch --no-git-tag-version   # 修正：1.1.0 → 1.1.1
npm version minor --no-git-tag-version   # 新功能：1.1.0 → 1.2.0
```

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
├── gestures/        PinchDetector / ThreeFingerDetector / TwoFingerDetector（以手掌尺寸正規化，含遲滯）、HandDepthEstimator（遠近度＋校正）、
│                    OneEuroFilter（游標濾波）、StringDraft（拉弦預覽）、StringGrab（單手抓弦移動）
├── physics/         VirtualString（比例座標線段、阻尼震動）、StringMotion（平移／彈回／刪除淡出）、geometry（線段相交、點到線段距離）
├── renderer/        CanvasRenderer：object-fit cover 換算、鏡像、骨架、貝茲琴弦
└── AeolusController 依賴注入協調各模組
src/ui/              GestureScroller：兩指捲動（拖曳＋自動捲動＋慣性）；GesturePointerBridge：手勢游標 → DOM（停留觸發、捏合點擊、拖動滑桿），直接寫 DOM 不經 React state
src/hooks/useAeolus  以 useRef 持有控制器，只把低頻 UI 狀態放進 useState
src/pwa/             usePwaUpdate：service worker 註冊（prompt 模式）、檢查與套用更新
src/components/      AeolusStage（舞台 + 啟動遮罩）、ControlPanel（右上角開關 + 全畫面手勢設定）、
                     LockToggle（左上角鎖頭）、DwellButton（停留觸發按鈕 + 進度環）
```

### 座標對齊

視訊以 `scale = max(canvasW / videoW, canvasH / videoH)` 等比放大並置中裁切（cover），
MediaPipe 的 0~1 座標經相同的 `scale` 與 `offset` 轉換，再以 `canvasW - x` 鏡像，
因此直向手機與橫向桌機上，骨架都會貼合畫面中的手。

## 部署

推送到 `main` 後由 `.github/workflows/deploy.yml` 建置並發佈到 GitHub Pages
（Repository Settings → Pages → Source 選 **GitHub Actions**）。
