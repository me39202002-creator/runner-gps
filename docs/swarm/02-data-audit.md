# 跑者 APP 規格與定價查核紀錄（2025–2026 Data Audit）

> **產出角色**：工人 2 — 數據整理員 (`data-curator`)
> **查核日期**：2026-03-31
> **對應資料檔**：[`data/running-apps-data.json`](../../data/running-apps-data.json)
> **參考匯率基準**：1 USD ≈ 32.8 TWD（實際訂閱扣款以 Apple App Store / Google Play 台灣區在地定價級距與發卡行約 1.5% 跨境手續費為準）

---

## 1. Schema 設計與防錯機制說明

為確保前端互動篩選（特別是「0 元免費」與「低預算滑桿」邊界條件）穩定無 `NaN` 與零誤導，[`data/running-apps-data.json`](../../data/running-apps-data.json) 採行以下嚴格規範：

1. **純數值價格保證**：每筆 `apps[]` 記錄的 `monthlyPriceTwd` 與 `annualPriceTwd` 皆為非負整數（`>= 0`），絕不使用 `null` 或字串，確保前端滑桿 `<input type="range">` 比較運算不會產生 `NaN`。
2. **硬體門檻明確隔離**：透過 `budgetTier` 四選一（`free_no_hw` / `free_with_hw` / `freemium` / `paid_focused`）搭配布林欄位 `hardwareRequired`，避免把「軟體免費但必須先買 NT$7,000+ 運動手錶」的 Garmin/COROS/Apple 混入純手機「真 0 元免硬體」篩選結果。
3. **可選加值透明化**：針對 **Garmin Connect+**（核心功能免費、AI 進階為選配）與 **Komoot**（單次買斷地圖包 vs 年訂閱 Premium），於 `optionalUpgrade` 物件與 `pricingNote` 雙重註明，避免單一數字誤導使用者。
4. **結構化枚舉 + 人類可讀描述**：除保留清楚的中文摘要欄位（`groupLiveTracking`, `batteryImpact`, `offlineMaps`）供比較表直接渲染外，額外提供 `groupTrackingLevel`、`batteryLevel`、`offlineMapsLevel` 枚舉代碼方便前端上色徽章與過濾。
5. **痛點雙向一致**：頂層 `painPoints[].recommendedAppIds` 與每款 App 的 `painPointsSolved[]` 採嚴格雙向對應，並以 `featuredFilter: true` 標記 6 個最高頻篩選痛點（`P0-1`, `P0-2`, `P0-3`, `P1-2`, `P1-3`, `P2-2`）。

---

## 2. 低預算與免費分布一覽（共 9 款）

| 篩選級距 | 筆數 | 命中 APP 清單 |
| :--- | :---: | :--- |
| **真 0 元免買手錶** (`free_no_hw` & `annualPriceTwd === 0`) | **2** | `runner-gps`, `nike-run-club` |
| **已有運動手錶・軟體 0 月費** (`free_with_hw` & `annualPriceTwd === 0`) | **3** | `garmin-connect` *(核心免費)*, `coros`, `apple-workout` |
| **所有 NT$0 軟體方案合計** (`annualPriceTwd === 0`) | **5** | `runner-gps`, `nike-run-club`, `garmin-connect`, `coros`, `apple-workout` |
| **有免費版可起跑（免硬體）** (`hardwareRequired === false`) | **6** | `runner-gps`, `nike-run-club`, `strava`, `runkeeper`, `adidas-running`, `komoot` |
| **年費 ≤ NT$1,500 低預算（免硬體）** | **5** | `runner-gps` (0), `nike-run-club` (0), `runkeeper` (~1,290), `strava` (1,490), `adidas-running` (~1,490) |
| **年費 > NT$1,500（免硬體）** | **1** | `komoot` Premium (~1,950；惟提供單次終身買斷 World Pack ~NT$980) |
| **極端交集邊界（0 筆結果驗證用）** | **0** | `真 0 元免買手錶` (`free_no_hw`) + `P2-2 離線地圖` → 精準回傳 0 筆，可觸發前端 Empty State |

---

## 3. 逐項查核證據與 2025–2026 關鍵變動備註

### 1. RUNNER-GPS（本專案）
- **查核來源**：專案原始碼（`index.html`, `js/app.js`, `js/services/*`, `HybridLocationEngine.js`）與 `docs/swarm/01-research-guide.md`。
- **實證重點**：PWA/Web 跨平台（iOS/Android 瀏覽器）、Firebase 匿名認證免註冊、QR Code 掃碼入房（預設上限 10 人）、2D Kalman 濾波與靜止死區、隊友電量讀取與低於 20% 警示、口袋黑屏防誤觸、6 大快捷 MP3 語音喊話。完全免費無訂閱、無硬體門檻。

### 2. Nike Run Club (NRC)
- **查核來源**：Nike 官方 NRC 頁面、Apple App Store、Wearable 評測與 Reddit 2025–2026 使用者回報。
- **實證重點**：
  - 維持 **100% 完全免費**，無付費牆或訂閱制，包含訓練計畫與 Guided Runs。
  - **Apple Watch 支援最完整**（可不帶手機獨立追蹤與下載語音課程）；**Wear OS 支援偏有限**（僅支援極少數語音課程，高度仰賴手機）。
  - **繁體中文現況**：App 介面完整支援繁體中文，但主打的專業教練 Guided Runs 語音課程仍以英語發音為主。

### 3. Strava
- **查核來源**：Strava 官方定價/支援文件、台灣 Apple App Store 內購資訊、Cycling Magazine / 評測彙整。
- **實證重點**：
  - **台灣區實查價格**：App Store 個人月繳 **NT$225/月**、年繳 **NT$1,490/年**；另提供家庭方案（最多 4 人）**NT$2,499/年**、Strava + Runna 聯合方案 **NT$2,790/年**。
  - **美區官方參考價**：$11.99/月、$79.99/年（Family $139.99/年、Student $39.99/年）。
  - **Strava Beacon 邊界（重要更正點）**：透過 **手機 App 內建 Record 開始紀錄** 時，**免費帳戶即可使用 Beacon** 發送即時位置連結給緊急聯絡人；唯有從相容運動手錶/車錶自動串接觸發 Beacon 才需付費訂閱。
  - **繁體中文**：官方與台灣 App Store 確認完整支援繁體中文。

### 4. Garmin Connect（含 Garmin Connect+）
- **查核來源**：Garmin 台灣官網（`garmin.com.tw`）、Mobile01 台灣實測回報、通路官方建議售價（Forerunner 55 / 165）。
- **實證重點**：
  - **核心功能維持免費**：官方承諾所有既有功能（Body Battery、VO2 Max、訓練負荷、Garmin Coach、**標準 LiveTrack**、**GroupTrack**）於購入 Garmin 手錶後仍 **100% 免費**，因此本資料集將核心軟體月/年費列為 `0`（`budgetTier: "free_with_hw"`）。
  - **Garmin Connect+（2025–2026 新增選配訂閱）**：台灣官方定價 **NT$230/月、NT$2,300/年**（美區 $6.99/月、$69.99/年，附 30 天試用），新增 Active Intelligence AI 洞察、營養追蹤、自訂網頁表現儀表板、Garmin Trails / 3D 地圖與進階 LiveTrack 簡訊自動通知。已完整記錄於 `optionalUpgrade` 與 `pricingNote`。
  - **台灣入門跑錶價位帶**：Forerunner 55 **NT$6,990**、Forerunner 165 **NT$8,990**（音樂版 NT$9,990）。

### 5. COROS（高馳）
- **查核來源**：COROS 官網（`coros.com`）、COROS Taiwan（`corostw.com`）規格與售價頁面。
- **實證重點**：
  - **0 軟體訂閱牆**：COROS App、全部 **EvoLab** 數據分析與 **COROS Training Hub** 網頁平台持續 100% 免費。
  - **台灣入門跑錶定價**：**COROS Pace 3** 台灣官方建議售價 **NT$7,990**（輕量化雙頻 GPS）。
  - **離線地圖與組隊追蹤邊界**：Pace 3 支援免費麵包屑/GPX 路線導航，完整離線等高線圖須升級至 APEX 2 / VERTIX 2 以上型號；**Group Tracking** 免費支援包含 Pace 3 在內的 COROS 裝置，可於手機藍牙背景連線時即時查看隊友位置/配速並發送安全警報（限 COROS 裝置生態）。

### 6. Apple 體能訓練（Apple Fitness / Workout）
- **查核來源**：Apple 台灣官網（watchOS 11 / iOS 18–26 健身與地圖說明）、台灣零售通路（Apple Watch SE 售價）。
- **實證重點**：
  - **系統內建 100% 免費**（無廣告、無訂閱牆；路跑不需訂閱 Apple Fitness+）。
  - **watchOS 11+ / iOS 18+ 關鍵更新**：新增 **訓練負荷（Training Load）**、**體能訓練平安通報（Workout Check In）** 與 **Apple 地圖離線步道同步至 Apple Watch**。
  - **iPhone 獨立紀錄補充**：近期 iOS 已支援直接用 iPhone 健身 App 啟動基本室外跑步（並可搭藍牙心率帶或 AirPods Pro 3），但完整體驗仍綁定 Apple Watch 與 iOS 生態（Apple Watch SE 台灣零售約 **NT$7,900–NT$10,500**），故仍歸類於 `free_with_hw` 並在說明中透明呈現。

### 7. ASICS Runkeeper
- **查核來源**：Runkeeper 官方定價與支援文件、Apple App Store、2025–2026 評測彙整。
- **實證重點**：
  - **Runkeeper Go 定價**：官方美區 $9.99/月（部分區域至 $11.99）、$39.99/年（附 7 天試用）；台灣商店參考區間約 NT$290–350/月（取中位參考 `330`）、約 NT$1,190–1,290/年（取參考 `1290`）。
  - **即時追蹤邊界**：Live Tracking 屬於 **Runkeeper Go 付費功能**。
  - **平台與語系**：Apple Watch 支援完善（獨立紀錄 + 水鎖）；Wear OS 支援 Beta 獨立 App 與 Android Health Connect 同步；介面支援繁中，但部分進階語音提示仍為英文（列為「部分支援」）。

### 8. adidas Running（原 Runtastic）
- **查核來源**：adidas 官方頁面、台灣 App Store 語系回報（Grass Camp）、Tom's Guide / RunAndGrow / ATLO 2025–2026 評測。
- **實證重點**：
  - **定價與免費升級機制**：全球標準月費約 $9.99/月（~NT$330）、年費依區域促銷約 $30–$49.99（換算參考取中值 `1490`）；特別機制是累積免費 **adiClub** 會員等級（Level 2 / Level 4）即可免費解鎖 Premium。
  - **重要實證更正**：
    1. **Live Tracking & Live Cheering 屬於 Premium 付費限定**（非免費版）。
    2. **自動暫停（Auto-Pause）** 亦鎖定在 Premium。
    3. 官方更新已**移除繁體中文語系**（列為「無（僅英文或簡中）」）。

### 9. Komoot
- **查核來源**：Komoot 官方定價與 Wear OS 改版公告、DC Rainmaker、BikeRadar（2025 外接裝置同步政策報導）。
- **實證重點**：
  - **雙軌收費結構**：
    - **Komoot Maps（單次買斷，無年費）**：首個單區 **免費**；額外單區 $3.99（~NT$130）、區域包 Region Bundle $8.99（~NT$290）、全球包 World Pack $29.99（~NT$980）。
    - **Komoot Premium（訂閱制）**：$4.99/月（~NT$160）或 $59.99/年（~NT$1,950），解鎖 Live Tracking、3D 地圖、多日規劃、運動專屬圖層與路線天氣。
  - **2025 關鍵政策異動**：2025 年 2 月底後註冊之新用戶，若要原生同步路線至外接 GPS 裝置（如 Garmin、Wahoo）需訂閱 **Komoot Premium**（此前已買斷地圖包的舊用戶仍保留資格）。
  - **手錶支援**：Apple Watch 與全新翻新版 Wear OS 均支援獨立離線地圖與逐向導航。
