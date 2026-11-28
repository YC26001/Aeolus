# Aeolus — 手勢偵測虛擬風弦琴

用前鏡頭追蹤手部骨架，以手勢在空中建立並演奏虛擬琴弦。純前端，影像只在本機處理。

## 操作方式

| 動作 | 手勢 |
| --- | --- |
| 建立 | 雙手捏合（拇指＋食指），拉開後放開；越長音越低 |
| 撥奏 | 食指劃過琴弦 |
| 移動 | 單手捏住琴弦拖動 |
| 刪除 | 食指、中指、無名指併攏，小指彎起，劃過琴弦 |
| 鎖定 | 手停在左上角鎖頭 1.5 秒；鎖起時只能撥奏 |
| 設定 | 手停在右上角按鈕 2 秒開關；設定中捏合即點擊 |
| 捲動 | 設定中食指與中指併攏，上下移動 |

## 功能特色

- **三種音階**：C 大調五聲、C 自然大調、日本都節音階。
- **撥弦距離**：依手與鏡頭的遠近限制何時發聲，可依自己的裝置校正。
- **手勢操作的設定頁**：全畫面大按鈕，游標會吸附到按鈕上。
- **iOS 靜音模式**：靜音開關打開時仍可發聲（可在設定關閉）。
- **PWA**：可加入主畫面、離線使用，並在設定中檢查與套用更新。
- **自動保存**：琴弦與設定保存在這台裝置，下次開啟時還原。
- **操作說明**：設定中可開啟完整的手勢教學。

使用需求：需要前鏡頭，且須透過 HTTPS 開啟（瀏覽器只允許安全來源存取鏡頭）。

## 技術

React · TypeScript · Vite · Tailwind CSS · MediaPipe HandLandmarker · Web Audio API · Canvas 2D · vite-plugin-pwa

## 架構

```text
src/core/         純 TypeScript 核心，所有每幀變動的狀態都在這裡，不進 React state
├── interfaces/   抽象介面（音訊、手部追蹤、繪製、影像來源），控制器只依賴介面
├── constants/    手部節點與音階定義
├── audio/        Web Audio 撥弦音合成
├── vision/       MediaPipe 手部追蹤與鏡頭
├── gestures/     手勢判定（捏合、三指、兩指、遠近）與游標濾波
├── physics/      琴弦的位置、碰撞與震動
├── renderer/     Canvas 繪製
└── AeolusController.ts  協調各模組的主控制器
src/ui/           把手勢游標轉成介面操作（吸附、停留、點擊、捲動）
src/hooks/        React 與控制器的橋接
src/pwa/          PWA 更新
src/storage/      琴弦與設定的本機保存（localStorage）
src/components/   React 介面元件
```

### 座標對齊

視訊以 `scale = max(canvasW / videoW, canvasH / videoH)` 等比放大並置中裁切（cover），
MediaPipe 的 0~1 座標經相同的 `scale` 與 `offset` 轉換，再以 `canvasW - x` 鏡像，
因此直向手機與橫向桌機上，骨架都會貼合畫面中的手。

## 開發

```bash
npm install
npm run dev      # 本機開發（localhost 可直接使用鏡頭）
npm run build    # 型別檢查 + 正式建置到 dist/
```

## 版本

版本號取自 `package.json`，發布新版前先升版號：

```bash
npm version patch --no-git-tag-version   # 修正
npm version minor --no-git-tag-version   # 新功能
```

## 部署

推送到 `main` 後，由 `.github/workflows/deploy.yml` 建置並發佈到 GitHub Pages
（Repository Settings → Pages → Source 選 **GitHub Actions**）。
