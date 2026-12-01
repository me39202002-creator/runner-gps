# RUNNER-GPS 專業戶外運動視覺設計規範（Design System & UI Spec）

> **文件定位**：本規範由視覺設計研究員 (`designer`) 制定，供前端工程師 (`engineer`) 直接落地於 `index.html`、`css/style.css`、`js/components/ui-controller.js`、`js/components/map-renderer.js`、`js/services/battery-service.js` 與新增的「跑者 App 選品與痛點對照指南」互動模組，並作為檢查員 (`checker`) 視覺驗收之唯一基準。  
> **美學基準**：Garmin Connect / COROS / Strava / Apple Watch Ultra / Rapha / Tracksmith — **「瑞士戶外儀表板美學（Swiss Endurance Telemetry）」**。

---

## 1. 現有介面診斷：AI 模板味盤點（Visual Audit）

經檢視 `index.html`、`css/style.css`、`js/components/ui-controller.js`、`js/components/map-renderer.js` 與 `js/services/battery-service.js`，現行介面存在以下五大「廉價 AI 模板味」與戶外實用性問題：

| 問題類型 | 現行檔案與具體實例 | 戶外跑步場景痛點 |
| :--- | :--- | :--- |
| **1. 廉價青紫/深藍霓虹配色** | `index.html` 的 `navy-950 (#070C18)` ~ `navy-750 (#18263E)` 搭配高飽和青綠 `teal-400 (#05D5A4)`；`#btn-quick-shout` 使用 `bg-gradient-to-r from-teal-400 to-emerald-400`；`css/style.css` 的 `@keyframes neon-pulse` 與 `.runner-shout-bubble` 的 `0 0 16px rgba(5,213,164,0.4)` 發光陰影；`map-renderer.js` 的 SVG `feDropShadow` 霓虹光暈。 | 呈現典型「AI 生成暗黑 SaaS 儀表板」既視感；深藍偏冷底色在陽光下反差低於純石墨/炭黑；發光陰影在強光戶外幾乎不可見且顯得雜亂。 |
| **2. 滿版裝飾性 Emoji 濫用** | 全站超過 30 處 UI 控件直接塞入系統 Emoji：`🔒 ✏️ 🌙 ⚙️ 👑 ⚡ ⏱️ 🔋 🪫 🚪 👥 💬 🚩 🏆 💡 💾 🔑 🏷️ 🔢 🏃 🧹 🗑️ 🔊 🔇 ▶️ 🛑 🥤 ⚠️ 🔄 🆘 🚀 ☀️ 🟢 🔴`（散落於 `index.html`、`ui-controller.js`、`map-renderer.js`、`battery-service.js`）。 | iOS / Android / Windows 渲染風格不一、粗細不齊，缺乏專業運動儀表的精準感與視覺秩序。 |
| **3. 彩虹色票與資訊層級失控** | 三大統計卡標題分用 `rose` / `emerald` / `sky`；快捷喊話 6 顆按鈕同時出現 `teal / amber / sky / rose / indigo / rose-600` 六種霓虹色框；同畫面並存 5 種以上高飽和裝飾色。 | 所有元素都在「搶視線」，導致跑者在移動中無法在 0.5 秒內分辨真正的主操作與緊急警示（如 SOS 抽筋求助）。 |
| **4. 過度玻璃擬態與陰影堆疊** | 地圖浮動膠囊與彈窗大量套用 `backdrop-blur-md` + `shadow-2xl` / `shadow-xl`，卻缺少明確的 1px 結構邊框與純色高對比底板。 | 戶外強光下毛玻璃背景會被地圖紋理干擾降低可讀性；在手機端持續合成 `backdrop-filter` 額外耗電。 |
| **5. 數據排版缺乏等寬對齊與階層** | 配速、速度、里程、電量雖加了 `font-mono`，但未強制啟用 `font-variant-numeric: tabular-nums`；字級大多擠在 `10px~12px`，缺乏「主數據大字 + 微型大寫標籤」的儀表板層級；雙層頂部列在手機直屏佔用約 125px 高度。 | GPS 每秒刷新數值時，數字寬度跳動（jitter）造成閱讀疲勞；小字在邊跑邊看時辨識困難。 |

---

## 2. 品牌視覺策略與禁止清單（Design Philosophy & Anti-Patterns）

### 2.1 專業運動視覺語彙（4 大支柱）
1. **霧面炭黑基底（Matte Graphite & OLED Contrast）**：向 Apple Watch Ultra、COROS、Rapha 看齊，採用中性無偏色的霧面炭灰與深石墨底（`#0B0C0E` / `#141619` / `#1C1F24`），以「明度階梯 + 1px 銳利髮絲邊框」區分層級，取代厚重陰影與深藍 SaaS 底色。
2. **單一高辨識機能訊號色（Single Signal Accent）**：借鏡 Apple Watch Ultra Action Button 與 Strava，以單一 **安全競技橘（Signal Orange `#FF5E1A`）** 作為全站唯一主行動與核心焦點色（配深炭字 `#0B0C0E`，WCAG 對比度達 **6.35:1**，強光下極易辨識）。其餘功能色彩嚴格收斂為語意狀態色（綠=定位啟動/安全、琥珀=隊長/警示、紅=緊急求助/低電量/關閉）。
3. **瑞士儀表板等寬排版（Swiss Telemetry Typography）**：所有即時數據（配速、時速、里程、電量、人數、價格）全面啟用 `font-variant-numeric: tabular-nums`，搭配「高對比粗體大數字 + 寬字距微型標籤（`10px–11px`, `letter-spacing: 0.06em`）」。
4. **統一線寬 SVG 圖示系統（Unified Stroke SVG Sprite）**：以一致 `1.75px` 線寬、圓角端點的精簡線形 SVG 取代所有 UI Emoji，透過 `<svg><defs><symbol>` 集中定義並搭配安全 DOM `createElementNS` 呼叫，同時兼顧視覺一致性與 100% XSS 防護。

### 2.2 明確禁止清單（Anti-Patterns — `checker` 強制檢核項）

- **嚴禁廉價霓虹漸層**：禁止使用任何 `from-teal-* to-emerald-*`、`from-cyan-* to-purple-*`、`bg-gradient-to-r` 裝飾性按鈕或發光邊框漸層。所有主要按鈕一律使用實色高對比填充。
- **嚴禁發光陰影與霓虹動畫**：禁止 `shadow-teal-*`、`0 0 16px rgba(...)` 光暈、`feDropShadow` 彩色發光濾鏡、以及 `neon-pulse` 霓虹擴散動畫（GPS 狀態點僅允許克制的實心圓點微弱不透明度呼吸 `opacity 1 -> 0.45`）。
- **嚴禁滿版裝飾性 Emoji**：所有導覽列、按鈕、標籤、標題、表單 Label、電量徽章、Toast、喊話選項、App 選品指南卡片，**一律禁止使用裝飾性 Emoji**（全數改用第 4 節定義之統一線形 SVG Icon）。
  - *唯一例外*：跑友個人地圖頭像選擇器（`#nickname-avatar-selector`、`#settings-avatar-selector` 的 `data-avatar` 選項）保留既有頭像字元以相容既有 `localStorage` 資料，但其外框、標題與周圍 UI 控制項禁止出現裝飾 Emoji。
- **嚴禁濫用高模糊玻璃擬態**：地圖 HUD 控制鈕與主卡片禁止使用半透明重度 `backdrop-blur-md`；改採高不透明度霧面深色底（`rgba(17, 19, 23, 0.94)`）搭配明確 `1px solid #303642` 邊框。
- **嚴禁彩虹色按鈕群組**：同一組非警示按鈕（如快捷喊話、統計指標、篩選標籤）不得每顆配不同裝飾色；非緊急選項統一使用中性石墨表面，僅「緊急/警示/選中」賦予對應語意色。
- **嚴禁未消毒 `innerHTML`**：所有動態渲染（含新增 App 指南卡片與 SVG 圖示）必須遵循 `js/security.js` 的 `createSafeElement` / `textContent` / `createElementNS`。

---

## 3. Design Tokens（CSS Variables 完整定義）

請於 `css/style.css` 的 `:root` 直接實作以下 Token，並同步更新 `index.html` 的 Tailwind `tailwind.config` 擴充色票與 `<meta name="theme-color" content="#0B0C0E">`。

```css
:root {
  /* === 1. 底色層級 (Matte Graphite / Obsidian Hierarchy) === */
  --bg-canvas: #0B0C0E;          /* 頁面最底層畫布 (深炭黑) */
  --bg-surface: #141619;         /* 頂部列、主面板、彈窗表面 */
  --bg-elevated: #1C1F24;        /* 內部子卡片、輸入框、指標方塊 */
  --bg-interactive: #23272F;     /* 互動按鈕預設底色 */
  --bg-interactive-hover: #2C313B;/* Hover 態表面 */
  --bg-hud: rgba(17, 19, 23, 0.94);/* 地圖懸浮控件高不透明霧面底 */
  --bg-pocket: #000000;          /* 口袋省電黑屏 (OLED 純黑關閉像素) */
  --bg-scrim: rgba(6, 7, 9, 0.82);/* 彈窗遮罩 */

  /* === 2. 邊框層級 (Crisp Hairline Borders) === */
  --border-subtle: #262A32;      /* 預設 1px 結構分隔線 */
  --border-strong: #363C47;      /* 懸浮控制項、輸入框、強調外框 */
  --border-focus: #FF5E1A;       /* 表單 Focus 與選中焦點邊框 */

  /* === 3. 文字層級 (Sunlight High-Contrast Text) === */
  --text-primary: #F5F6F8;       /* 主標題、主數據 (對比度 >16:1) */
  --text-secondary: #A4ABB8;     /* 說明文字、次要資訊 (對比度 >7.5:1) */
  --text-muted: #707887;         /* 微型標籤、次要提示 (對比度 >4.6:1) */
  --text-on-accent: #0B0C0E;     /* 主強調色按鈕上的深炭黑高對比字 (6.35:1) */

  /* === 4. 單一機能強調色 (Action Signal Orange) === */
  --accent-primary: #FF5E1A;
  --accent-primary-hover: #E85212;
  --accent-primary-soft: rgba(255, 94, 26, 0.14);
  --accent-primary-border: rgba(255, 94, 26, 0.45);
  --accent-primary-text: #FF7A40;/* 深底上的強調文字 (對比度 6.9:1) */

  /* === 5. 嚴格語意狀態色 (Semantic Status Only) === */
  --status-ok: #22C55E;          /* GPS 運作中 / 關屏定位開啟 / 電量充足 / NT$0免費 */
  --status-ok-soft: rgba(34, 197, 94, 0.14);
  --status-ok-border: rgba(34, 197, 94, 0.38);

  --status-warn: #F59E0B;        /* 隊長標記 / 節奏跑 / 電量 21~50% / 密碼鎖定 */
  --status-warn-soft: rgba(245, 158, 11, 0.14);
  --status-warn-border: rgba(245, 158, 11, 0.38);

  --status-danger: #EF4444;      /* SOS 抽筋求助 / 低電量 <=20% / 關屏定位關閉 / 退出清除 */
  --status-danger-soft: rgba(239, 68, 68, 0.15);
  --status-danger-border: rgba(239, 68, 68, 0.45);

  /* === 6. 圓角規範 (Restrained Industrial Radius) === */
  --radius-xs: 4px;              /* 微型狀態徽章 */
  --radius-sm: 8px;              /* 篩選標籤、小型按鈕 */
  --radius-md: 10px;             /* 標準按鈕、輸入框 */
  --radius-lg: 14px;             /* 主卡片、地圖容器、排行榜項 */
  --radius-xl: 18px;             /* 彈窗與抽屜容器 */
  --radius-pill: 9999px;         /* 膠囊標籤與 Switch */

  /* === 7. 字體族與字級階層 (Typography & Telemetry) === */
  --font-sans: "Inter", "Noto Sans TC", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-mono: "JetBrains Mono", "SF Mono", ui-monospace, "Roboto Mono", Menlo, monospace;

  --text-xs: 0.6875rem;          /* 11px: 微型欄位標籤 */
  --text-sm: 0.8125rem;          /* 13px: 卡片內文、按鈕 */
  --text-base: 0.9375rem;        /* 15px: 區塊標題 */
  --text-lg: 1.125rem;           /* 18px: 彈窗/指南主標 */
  --text-metric-md: 1.125rem;    /* 18px: 次要儀表數字 */
  --text-metric-lg: 1.5rem;      /* 24px: 主要 KPI 數字 */

  /* === 8. 間距與觸控安全基準 === */
  --touch-min: 40px;             /* 戶外移動最小觸控高度 */
  --shadow-elevated: 0 8px 24px rgba(0, 0, 0, 0.48); /* 僅用於彈窗/浮動條，禁止發光色 */
}
```

### 3.1 瑞士儀表板等寬數據基礎類別（必須加入 `css/style.css`）

```css
/* 所有數字指標 (配速 / 時速 / 距離 / 電量 / 人數 / 價格 / 房號) 必套用 */
.telemetry-num {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum" 1, "zero" 1;
  letter-spacing: -0.02em;
}

/* 儀表板微型標籤 (Garmin / COROS 風格) */
.telemetry-label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--text-muted);
  line-height: 1.2;
}
```

### 3.2 跑友軌跡辨識色票（取代含紫色霓虹之舊色票）
於 `#nickname-color-selector` 與 `#settings-color-selector` 的 `data-color` 更新為 5 組戶外高辨識運動軌跡色：
1. `#FF5E1A`（Signal Orange — 預設主色）
2. `#22C55E`（Track Green）
3. `#F59E0B`（Race Amber）
4. `#38BDF8`（Alpine Blue）
5. `#F43F5E`（Crimson Red）

### 3.3 Google Maps 霧面石墨深色地圖樣式（同步更新 `js/components/map-renderer.js`）
將 `DARK_MAP_STYLES` 由舊版深藍 (`#131E32` / `#24344D`) 調整為中性炭灰地形圖，讓 `#FF5E1A` 與軌跡線條清晰凸顯：
- `geometry`: `#141619`
- `labels.text.stroke`: `#0B0C0E`、`labels.text.fill`: `#8A92A0`
- `road` geometry: `#242830`、stroke: `#181B20`
- `road.highway` geometry: `#323844`
- `water` geometry: `#0C0E12`、labels fill: `#64748B`
- `park / poi.park` geometry: `#171F1B`（微弱森林灰綠，保留河濱與公園跑道辨識度）

---

## 4. 統一線形 SVG 圖示系統（取代全站裝飾性 Emoji）

### 4.1 實作策略（零 `innerHTML`、100% XSS 安全）
1. 在 `index.html` 的 `<body>` 開頭置入一個隱藏的 `<svg id="icon-sprite" class="hidden" aria-hidden="true">` 集中定義 `<symbol id="ic-*" viewBox="0 0 24 24">`。
2. 所有圖示統一規格：`fill="none"`、`stroke="currentColor"`、`stroke-width="1.85"`、`stroke-linecap="round"`、`stroke-linejoin="round"`。
3. 在 JS 動態渲染（`ui-controller.js`、`map-renderer.js`、`battery-service.js` 與新增指南模組）中，封裝一個安全工廠函式 `createSvgIcon(symbolId, className = 'w-4 h-4')`，使用 `document.createElementNS('http://www.w3.org/2000/svg', 'svg')` 與 `<use href="#ic-...">`，**完全避免拼接 HTML 字串**。

### 4.2 舊 Emoji 對照替換清單

| 舊 Emoji | 出現位置 | 新 SVG Symbol ID | 建議尺寸與色票 |
| :--- | :--- | :--- | :--- |
| `🔒` | 房間密碼鎖、口袋黑屏、密碼彈窗、隊友唯讀提示 | `#ic-lock` | `w-3.5 h-3.5`（口袋黑屏 `w-10 h-10`），`--status-warn` 或 `--text-muted` |
| `✏️` | 修改房名、自訂暱稱按鈕與彈窗 | `#ic-edit` | `w-3.5 h-3.5`，`currentColor` |
| `🌙` | 關屏背景定位開關與設定區塊 | `#ic-moon-gps`（或 `#ic-shield-gps`） | `w-3.5 h-3.5`，跟隨開關狀態綠/紅 |
| `⚙️` | 頂部設定鈕、隊長設定鈕、設定彈窗頭 | `#ic-settings` | `w-4 h-4`，`--text-secondary` |
| `👑` / `🏃` | 隊長/隊友角色徽章、排行榜角色 | `#ic-captain`（星章/盾牌）/ `#ic-runner` | `w-3 h-3`，隊長 `--status-warn`、隊友 `--text-secondary` |
| `⚡` / `⏱️` | 動態條配速/時速、在線人數、持續分享 | `#ic-pace` / `#ic-gauge` / `#ic-activity` | `w-3.5 h-3.5`，`--text-muted` 或 `--accent-primary-text` |
| `🔋` / `🪫` / `⚡`(充電) | 本機與隊友電量標籤（`battery-service.js`） | `#ic-battery` / `#ic-battery-low` / `#ic-battery-charge` | `w-3.5 h-3.5`，高綠/中琥珀/低紅 |
| `🚪` | 退出隊伍按鈕 | `#ic-logout` | `w-3.5 h-3.5`，`--status-danger` |
| `👥` | 地圖在線人數、邀請標題 | `#ic-users` | `w-3.5 h-3.5`，`--text-secondary` |
| `💬` | 跑友喊話按鈕、喊話彈窗、卡片喊話鈕 | `#ic-megaphone` 或 `#ic-message` | `w-4 h-4`，`currentColor` |
| `🚩` / `🏆` | 團隊里程、里程排行榜標題 | `#ic-flag` / `#ic-trophy` | `w-4 h-4`，`--text-muted` / `--accent-primary-text` |
| `💾` / `🔑` / `🧹` / `🗑️` | 儲存鈕、入隊密碼、清除快取 | `#ic-check` / `#ic-key` / `#ic-trash` | `w-4 h-4`，`currentColor` |
| `🔊` / `🔇` / `▶️` | 語音朗讀狀態、試聽按鈕 | `#ic-volume-on` / `#ic-volume-off` / `#ic-play` | `w-3.5 h-3.5`，`currentColor` |
| `🏃‍♂️ 🛑 🥤 ⚠️ 🔄 🆘` | 6 大快捷喊話片語 | `#ic-bolt` / `#ic-hand-stop` / `#ic-droplet` / `#ic-alert-triangle` / `#ic-refresh` / `#ic-sos` | `w-4 h-4`，一般用 `--text-secondary`，路況用 `--status-warn`，SOS 用 `--status-danger` |
| `🚀` | 發送自訂喊話 | `#ic-send` | `w-3.5 h-3.5`，`--text-on-accent` |
| （新增）指南相關 | 指南入口、搜尋、篩選、比較、重設、資訊 | `#ic-compass` / `#ic-search` / `#ic-sliders` / `#ic-columns` / `#ic-rotate-ccw` / `#ic-x` | `w-4 h-4`，`currentColor` |

> **註**：`ui-controller.js` 中 `showToast(...)` 訊息字串也需移除前綴 Emoji（`🌙`、`☀️`、`🔴`、`🟢`），改由 Toast 左側 3px 語意狀態條 + 統一 SVG icon 表達狀態。

---

## 5. 核心地圖 HUD 與現有面板改造規範

> **DOM 相容原則**：所有既有 `id`（如 `#btn-header-room-pill`、`#btn-top-invite`、`#btn-toggle-wakelock`、`#btn-quick-shout`、`#leaderboard-container`、`#btn-test-speech`、`#captain-settings-modal` 等）必須完整保留，確保 `js/app.js` 與 `js/components/ui-controller.js` 的事件綁定零回歸。

### 5.1 頂部精簡導航列 (`<header>`)
- **容器**：`bg-[#141619] border-b border-[#262A32]`，高度精簡（桌機 `56px`、手機緊湊雙區排版避免撐高）。
- **左側品牌與房間識別**：
  - 品牌標誌：`w-8 h-8 rounded-[8px] bg-[#FF5E1A] text-[#0B0C0E]` 內置銳利 GPS 脈衝/折線 SVG（取代舊版發光圓圈）。
  - 標題：`跑友即時地圖`（`font-bold text-sm sm:text-[15px] tracking-tight text-[#F5F6F8]`）。
  - 小隊膠囊（`#btn-header-room-pill`）：`bg-[#1C1F24] hover:bg-[#23272F] border border-[#303642] rounded-full px-2.5 py-1`，內含 6px 實心綠點（`#22C55E`）+ 房名房號（`telemetry-num`）+ `#ic-lock`（加密時顯示）+ `#ic-edit`。
  - 隱藏過度冗餘的說明標籤或精簡為小字 `3m 離線自動退`。
- **中央／次要模式切換（整合新增指南模組入口）**：
  - 在導航列放入一組「瑞士儀表分段切換器（Segmented View Switcher）」：
    - **`即時地圖`**（`#nav-tab-map`，預設啟用：`bg-[#23272F] text-[#F5F6F8] border border-[#363C47]`，前綴 6px 綠點）
    - **`App 選品指南`**（`#nav-tab-guide`，未啟用：`text-[#A4ABB8] hover:text-[#F5F6F8]`，啟用：`bg-[#FF5E1A] text-[#0B0C0E] font-bold`，前綴 `#ic-compass`）
  - 手機端置於頂部列下方一列極簡 `36px` 等寬雙頁籤列，或作為頂部顯眼入口鈕，確保單手拇指一鍵切換，且 **切換至指南時地圖實例僅隱藏（`hidden`）不銷毀**，背景 GPS 追蹤與 WakeLock 持續運行。
- **右側機能操作群組**：
  - **邀請跑友**（`#btn-top-invite` / `#btn-top-invite-mobile`）：唯一主按鈕 `bg-[#FF5E1A] hover:bg-[#E85212] text-[#0B0C0E] font-bold rounded-[10px]`，**零發光陰影**。
  - **關屏定位開關**（`#btn-toggle-wakelock` / `#btn-toggle-wakelock-mobile`）：保留使用者既定「啟動綠色 `#22C55E` / 關閉紅色 `#EF4444`」之 `.runner-switch-track` 滑動開關，外框改為霧面 `#1C1F24` + 對應語意細框（去除 `bg-emerald-950/70` 混濁綠底與 `🌙` Emoji，改用 `#ic-moon-gps`）。
  - **口袋黑屏**（`#btn-pocket-mode`）與 **設定**（`#btn-top-settings`）：統一樣式 `bg-[#1C1F24] hover:bg-[#252930] border border-[#2E3440] text-[#E2E6ED] rounded-[10px]`，純 SVG 圖示。

### 5.2 跑者即時數據遙測條 (`<section>`)
將現有雜亂的彩色文字條升級為 **「瑞士水平遙測條（Telemetry Bar）」**：
- 背景 `#101216`，下邊框 `1px solid #262A32`。
- **左側身份區**：角色徽章（隊長：`bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/35`；隊友：`bg-[#23272F] text-[#A4ABB8] border-[#363C47]`）+ 跑友頭像 + 暱稱 + 極簡 `#btn-edit-my-nickname`（`#ic-edit` + `暱稱`，取代高飽和青綠按鈕）。
- **核心數據列（3 個等寬數據格，以 `1px` 垂直髮絲線 `#262A32` 分隔）**：
  - `配速`（`telemetry-label`）+ `#strip-pace`（`telemetry-num text-sm font-bold text-[#FF7A40]`）
  - `時速`（`telemetry-label`）+ `#strip-speed`（`telemetry-num text-sm font-bold text-[#F5F6F8]`）
  - `電量`：`#strip-battery-badge`（`telemetry-num` + SVG 電池圖示 + 狀態色）
  - 運動階段 `#strip-running-phase`：低調中性膠囊（小色點 + 文字），**修正舊版 `ui-controller.js` 固定寫死 `border-amber-500/30` 的 Bug**，讓邊框跟隨階段語意。
- **右側管理與退出**：`管理小隊 (N人)` + 精簡 `退出` 按鈕（`text-[#EF4444] border-[#EF4444]/35 bg-[#EF4444]/10`，改用 `#ic-logout`）。

### 5.3 地圖容器與懸浮 HUD 工具列
- **地圖框**：`h-[48vh] sm:h-[54vh] min-h-[320px] rounded-[14px] border border-[#262A32] bg-[#141619]`（移除 `rounded-3xl` 與 `shadow-2xl`）。
- **左上狀態膠囊**：霧面深底 `bg-[#111317]/94 border border-[#303642] rounded-[8px] px-2.5 py-1`：
  - Row 1：實心 `#22C55E` 脈動點（僅 opacity 呼吸，不使用 `animate-ping` 過度閃爍）+ `待機追蹤中`。
  - Row 2：`#ic-users` + `在線` + `#map-runner-ratio`（`telemetry-num font-bold text-[#F5F6F8]`）。
- **右上圖資切換（市區 / 衛星）**：Segmented Control（`bg-[#111317]/94 border border-[#303642] p-0.5 rounded-[10px]`）。選中態使用 `bg-[#F5F6F8] text-[#0B0C0E] font-bold`（強光下最高反差），未選中為 `text-[#A4ABB8]`。
- **左下核心操作：跑友喊話 (`#btn-quick-shout`)**：
  - 實色安全橘 `bg-[#FF5E1A] hover:bg-[#E85212] text-[#0B0C0E] font-extrabold px-4 h-10 rounded-[10px] border border-[#FF7A40]/50` + `#ic-megaphone` SVG。**徹底移除青綠漸層與青色發光陰影**。
- **右下視野控制鍵 (`#btn-recenter-self`, `#btn-fit-all`)**：
  - 高度統一 `h-9`（36px~40px），`bg-[#111317]/94 hover:bg-[#1C1F24] border border-[#363C47] text-[#F5F6F8] rounded-[10px]`，圖示與文字統一高對比白/灰（不再用青色配天藍）。
- **地圖 Marker 與語音氣泡 (`map-renderer.js` & `css/style.css`)**：
  - Marker SVG：移除 `<filter id="glow">` 彩色發光；改用純淨深炭外框 `#141619` + 2.5px 銳利跑友色框（自身預設 `#FF5E1A`）+ 內圈 `#1C1F24`，清晰銳利。
  - `.runner-shout-bubble`：背景 `#141619`，邊框 `1.5px solid #FF5E1A`，陰影 `0 6px 18px rgba(0,0,0,0.55)`（移除 `0 0 16px rgba(5,213,164,0.4)` 與 `backdrop-filter`），箭頭同色 `#FF5E1A`。

### 5.4 跑友小隊管理與排行榜面板 (`#team-dashboard-section`)
- **卡片外框**：`bg-[#141619] border border-[#262A32] rounded-[14px] p-4 sm:p-5`（移除 `shadow-2xl`）。
- **標題列與邀請按鈕**：
  - 隊長頭像框改為霧面 `#1C1F24` + `#ic-captain` SVG；房號複製鈕（`#btn-copy-room`）採 `telemetry-num text-[#F5F6F8] bg-[#1C1F24] border-[#303642]`。
  - 面板內邀請大按鈕（`#btn-invite-modal`）：改為 **次要強化樣式**（`bg-[#1C1F24] hover:bg-[#252930] border border-[#FF5E1A]/60 text-[#FF7A40] font-bold h-11 rounded-[10px]`），避免與頂部與地圖上的實色橘主鈕過度重複。
- **三大數據 KPI 方塊（團隊里程 / 持續分享 / 在線人數）**：
  - `bg-[#1C1F24] border border-[#262A32] rounded-[10px] p-3 text-left`（左對齊比置中更具瑞士專業儀表感）。
  - 上行：`telemetry-label` + 13px 統一灰階 SVG（`#ic-flag` / `#ic-activity` / `#ic-users`）— **取消原本紅/綠/藍三色彩虹標題**。
  - 下行：`telemetry-num text-lg sm:text-[22px] font-extrabold text-[#F5F6F8]`（在線分子 `#stat-online-num` 使用 `#22C55E` 呈現活耀狀態）。
- **排行榜跑友卡片（`ui-controller.js` 動態渲染）**：
  - 本人卡片：`bg-[#1C1F24] border border-[#FF5E1A]/55 border-l-[3px] border-l-[#FF5E1A] rounded-[12px]`（明確左邊指示條取代青色陰影）。
  - 隊友在線卡片：`bg-[#181B20] border border-[#262A32] hover:border-[#363C47] rounded-[12px]`；離線降不透明度至 `opacity-50`。
  - 數據排版：序號補零風格或等寬對齊、右側配速採 `telemetry-num text-[15px] font-bold text-[#FF7A40]`、里程採 `telemetry-num text-xs text-[#A4ABB8]`。
  - 隊友列操作鈕：`喊話`（中性霧面 `#23272F` + `#ic-megaphone`）、`移出`（微弱危險紅 `#EF4444`）。

### 5.5 彈窗與快捷喊話面板（Modals）
- **統一彈窗容器**：遮罩 `bg-[#060709]/82`（不強制 `backdrop-blur-md` 減輕重繪），面板 `bg-[#141619] border border-[#303642] rounded-[18px] shadow-[0_8px_24px_rgba(0,0,0,0.48)]`。
- **輸入框標準樣式**：`bg-[#0E1013] border border-[#303642] focus:border-[#FF5E1A] text-[#F5F6F8] rounded-[10px] px-3 py-2.5 text-sm`。
- **快捷喊話彈窗（`#quick-shout-modal`）關鍵視覺重整**：
  - 語音列：保留 `#btn-test-speech`（「試聽」+ `#ic-play`）與 `#btn-toggle-tts`（開啟使用 `#22C55E` 狀態底、靜音使用中性灰）。
  - **6 大快捷片語按鈕去彩虹化**：
    - 一般 4 項（`加油衝刺`、`等我一下`、`補給站見`、`準備折返`）：統一高對比霧面炭灰卡 `bg-[#1C1F24] hover:bg-[#252930] border border-[#303642] text-[#F5F6F8] h-11 rounded-[10px]`，配清晰線形 SVG 圖示。
    - 警示 1 項（`注意路況`）：`bg-[#F59E0B]/12 hover:bg-[#F59E0B]/20 border border-[#F59E0B]/45 text-[#FBBF24]` + `#ic-alert-triangle`。
    - 緊急求助 1 項（`抽筋求助`）：`bg-[#EF4444]/16 hover:bg-[#EF4444]/25 border border-[#EF4444]/65 text-[#FCA5A5] font-extrabold` + `#ic-sos`。
  - 發送按鈕（`#btn-send-custom-shout`）：實色安全橘 `bg-[#FF5E1A] text-[#0B0C0E]` + `#ic-send`。
- **設定彈窗（`#captain-settings-modal`）**：
  - 小隊設定、個人名片、關屏定位、退出小隊四區塊統一使用 `bg-[#1C1F24] border border-[#262A32] rounded-[12px]`（移除原本青色/黃色四處發亮邊框）；僅隊長權限徽章保留 `#F59E0B`、清除快取危險區保留 `#EF4444` 左側或細框警示。
- **口袋黑屏（`#pocket-black-screen`）**：純黑 `#000000`，中央極簡低亮度 `#525866` `#ic-lock` SVG + `telemetry-num` 提示，節省 OLED 電力。

---

## 6. 新增互動模組 UI 規範：「跑者 App 選品與痛點對照指南」

本模組旨在協助跑者依據**真實預算（含 0 元完全免費）**與**跑步核心痛點**快速篩選並比較主流跑者 App（資料來源：`data/running-apps-data.json`），同時自然凸顯本專案 `RUNNER-GPS` 在「0 元零門檻團跑即時定位 + 語音喊話」的差異化定位。

### 6.1 與即時地圖的無干擾整合架構
- **切換機制（不中斷 GPS）**：
  - 主容器 `<main>` 內分為兩個平行區塊：
    1. `#view-live-map`（包含現有地圖卡片 + `#team-dashboard-section`）
    2. `#view-app-guide`（預設 `hidden`，點擊頂部 **`App 選品指南`** 頁籤即時展開）
  - **背景連線不中斷**：切換至 `#view-app-guide` 時，嚴禁卸載或重設 Google Maps / Firebase / WakeLock。
  - **置頂微型定位狀態條（Guide Mode Live Bar）**：當使用者位於 `#view-app-guide` 時，頂部保留一條精簡 `40px` 狀態條，顯示即時綠點、`目前仍在即時追蹤中 · 配速 5'52"`（同步 `#strip-pace` 數值），右側附一鍵 **`返回地圖`** 按鈕，消除跑者「切換頁面會不會斷線」的焦慮。

### 6.2 模組版面結構與元件細部規範

```text
┌──────────────────────────────────────────────────────────────────────┐
│ [Live Mini Bar] ● 團跑即時追蹤運行中 · 5'52" /km        [ ← 返回地圖 ] │
├──────────────────────────────────────────────────────────────────────┤
│ RUNNER APP MATRIX · 2025-2026                     更新日期: 2026-xx  │
│ 跑者 App 選品與痛點對照指南                         符合條件 9 / 9 款 │
├──────────────────────────────────────────────────────────────────────┤
│ [ 篩選控制面板 #141619 ]                                              │
│  ┌──────────────────────────────┐  ┌──────────────────────────────┐ │
│  │ 🔍 搜尋 App 名稱、功能或限制... │  │ 每月預算上限： NT$ 0 (完全免費)│ │
│  └──────────────────────────────┘  │ [●─────────────────────────] │ │
│                                    │ [0元免費] [≤100] [≤200] [不限]│ │
│  依跑步痛點篩選 (可複選)                                  [重設全部] │
│  [團跑走散定位] [高昂訂閱費] [背景GPS耗電] [戶外強光難讀] [語音互動]... │
├──────────────────────────────────────────────────────────────────────┤
│ [ App 規格對比卡片網格: Mobile 1欄 / Tablet 2欄 / Desktop 3欄 ]       │
│  ┌────────────────────┐ ┌────────────────────┐ ┌──────────────────┐ │
│  │ ★ 本系統 · 免費團跑 │ │ Strava             │ │ Nike Run Club    │ │
│  │ RUNNER-GPS   NT$ 0 │ │          NT$ xxx/月│ │            NT$ 0 │ │
│  │ 4格核心規格矩陣     │ │ 4格核心規格矩陣     │ │ 4格核心規格矩陣   │ │
│  │ 痛點標籤 / 限制說明 │ │ 痛點標籤 / 限制說明 │ │ 痛點標籤 / 限制   │ │
│  │ [✓ 已加入比較] [地圖]│ │ [+ 加入比較]       │ │ [+ 加入比較]      │ │
│  └────────────────────┘ └────────────────────┘ └──────────────────┘ │
└──────────────────────────────────────────────────────────────────────┘
      ┌──────────────────────────────────────────────────────────┐
      │ [浮動比較列] 已選 2 / 4 款：[RUNNER-GPS ×] [Strava ×]     │
      │                                     [清空] [ 並排比較 → ] │
      └──────────────────────────────────────────────────────────┘
```

### 6.3 預算篩選器規範（含 0 元免費與低預算邊界條件）
1. **即時預算讀數**：
   - `value === 0`：顯示 **`NT$ 0（僅完全免費）`**，文字套用 `--status-ok` (`#22C55E`) 與 `telemetry-num` 粗體。
   - `0 < value < max`：顯示 **`NT$ {value} / 月以下`**（`telemetry-num text-[#FF7A40]`），含 `0 元免費 App` 一併納入。
   - `value === max`（不限）：顯示 **`不限預算（全部顯示）`**（`text-[#F5F6F8]`）。
2. **自訂 Range Slider 樣式（必須寫入 `css/style.css`）**：
   - 軌道高度 `6px`，底色 `#262A32`，已選區段填色 `#FF5E1A`（可透過 CSS variable `--slider-pct` 動態設定背景線性進度條，屬功能進度顯示而非裝飾漸層）。
   - 滑塊圓點（Thumb）：`22px × 22px`，實心 `#F5F6F8`，外框 `3px solid #FF5E1A`，觸控好拖曳、支援鍵盤方向鍵操作。
   - 刻度步進建議 `step="50"`（範圍如 `0` 到 `500` 或依 `data/running-apps-data.json` 之 `budgetTiers` 最大值自動計算，確保 `0` 與 `100` 等低預算級距可精準落點）。
3. **快速級距按鈕（Quick Budget Chips）**：
   - 提供一鍵點擊按鈕對應 `budgetTiers`（務必包含 **`0 元完全免費`**、**`NT$ 100 以下`**、**`NT$ 200 以下`**、**`NT$ 350 以下`**、**`不限預算`**）。
   - 未選中：`bg-[#1C1F24] border border-[#2E3440] text-[#A4ABB8] hover:text-[#F5F6F8]`。
   - 選中：`bg-[#FF5E1A] border-[#FF5E1A] text-[#0B0C0E] font-bold`（`0 元完全免費` 選中時可保持主橘或高對比實心綠 `#22C55E` 配深黑字 `#0B0C0E`，清晰傳達低預算篩選狀態）。

### 6.4 痛點篩選標籤與關鍵字搜尋
- **搜尋欄（`#guide-search-input`）**：
  - 左側 `#ic-search` SVG，右側有輸入文字時顯示 `#ic-x` 一鍵清除鈕。
  - 支援即時比對 App 名稱、標語、`bestFor`、`freeTierSummary`、`limitations` 與痛點名稱。
- **痛點多選標籤（Pain-Point Filter Pills）**：
  - 動態讀取 `data/running-apps-data.json` 的 `painPoints` 陣列渲染，**每顆標籤皆為 `<button type="button" aria-pressed="false|true">`**。
  - 單選/複選視覺明確：未選為霧面 `#1C1F24` + `#2E3440` 細框；選中切換為 `bg-[#FF5E1A]/15 border-[#FF5E1A] text-[#FF7A40] font-semibold` 並顯示 12px `#ic-check` SVG。
  - 標籤列附帶即時篩選邏輯說明（例如「符合任一／全部已選痛點」，建議採**交集 AND 篩選**以精準聚焦痛點，並於有篩選條件時在標題右側顯示明顯的 **`重設篩選`** 按鈕）。

### 6.5 App 規格對比卡片規範
每張卡片（`<article>`）高度結構化、留白克制（`p-4`、`gap-3`）：
1. **頂部識別與價格列**：
   - 左側：App 名稱（`text-[15px] font-bold text-[#F5F6F8]`）+ 支援平台微標籤（`iOS` / `Android` / `Web` / `Watch`，`text-[10px] px-1.5 py-0.5 rounded bg-[#1C1F24] text-[#A4ABB8] border border-[#2A2F38]`）。
   - 右側價格 Telemetry Block（`text-right`）：
     - 若完全免費（`monthlyPriceTwd === 0` 且無付費牆）：主標 **`NT$ 0`**（`telemetry-num text-base font-extrabold text-[#22C55E]`）+ 副標 `完全免費`。
     - 若為免費增值/訂閱制：主標 **`NT$ {monthlyPriceTwd}/月`**（`telemetry-num text-base font-extrabold text-[#F5F6F8]`）+ 副標 `年費 NT$ {annualPriceTwd}`（若資料為 `0` 或 `null` 則顯示免費/一次性買斷文字，嚴禁出現 `NaN` 或 `undefined`）。
2. **本專案差異化卡片（`isSelfProject === true` — RUNNER-GPS）**：
   - 外框套用 `border-[#FF5E1A]/75` 與頂部 `3px` 安全橘實色色條（`border-t-[3px] border-t-[#FF5E1A]`）。
   - 名稱上方附微型實心標章：`bg-[#FF5E1A] text-[#0B0C0E] text-[10px] font-extrabold px-2 py-0.5 rounded-[4px]`，文字 `本系統 · 零門檻即時團跑`。
   - 卡片底部除「加入比較」外，多附一顆次要動作鈕 `切換至即時地圖`（點擊直接切回 `#view-live-map`）。
3. **4 格核心規格微矩陣（`grid-cols-2 gap-1.5 bg-[#0E1013] border border-[#23272F] rounded-[10px] p-2.5`）**：
   - 格 1：`團跑定位`（`groupLiveTracking`）
   - 格 2：`語音提示`（`audioCues`）
   - 格 3：`背景省電`（`batteryImpact`）
   - 格 4：`離線地圖`（`offlineMaps`）
   - 每格採用上行 `telemetry-label` + 下行 `text-xs font-semibold text-[#E2E6ED]`，依支援度搭配極簡狀態圓點（支援 `#22C55E` / 部分或需付費 `#F59E0B` / 不支援 `#6E7685`）。
4. **痛點對照與限制摘要**：
   - 解決痛點膠囊：最多展示 3~4 個已解決痛點標籤；若該痛點正被使用者篩選中，自動加上 `border-[#FF5E1A]/60 text-[#FF7A40]` 高亮呼應。
   - 免費版與限制（2 行精簡排版）：
     - `免費版：`（`text-[#A4ABB8]`）顯示 `freeTierSummary`。
     - `注意限制：`（`text-[#707887]`）顯示 `limitations` 首要 1~2 項，保持客觀專業不浮誇。
5. **卡片底部比較鈕**：
   - 全寬按鈕（`h-9 rounded-[8px] text-xs font-bold`）：未選中為 `bg-[#1C1F24] hover:bg-[#252930] border border-[#303642] text-[#E2E6ED]`（`+ 加入並排比較`）；選中為 `bg-[#FF5E1A]/15 border border-[#FF5E1A] text-[#FF7A40]`（`#ic-check` + `已加入比較`）。

### 6.6 空狀態（Empty State）設計規範（極嚴格條件 / 0 筆結果）
當預算設為 `0 元` 疊加多重痛點或查無關鍵字導致結果陣列長度為 `0` 時，**絕不可留白或報錯**，必須顯示結構清晰的 Empty State 面板：
- **容器**：`bg-[#141619] border border-dashed border-[#363C47] rounded-[14px] py-12 px-6 text-center max-w-lg mx-auto my-4`。
- **視覺與文案**：
  - 36px 灰階線形 `#ic-sliders` 或 `#ic-compass` SVG（`text-[#707887] mx-auto mb-3`）。
  - 主標題：`找不到同時符合所有條件的跑者 App`（`text-base font-bold text-[#F5F6F8]`）。
  - 動態診斷提示：`目前條件：預算上限 NT$ {budget}、已選 {n} 項痛點`（若有搜尋詞一併標註），建議放寬預算上限或減少痛點條件。
- **行動按鈕（雙出口）**：
  - 主按鈕（`#btn-guide-reset-empty`）：實色安全橘 `bg-[#FF5E1A] hover:bg-[#E85212] text-[#0B0C0E] font-bold px-5 h-10 rounded-[10px]` — **`一鍵重設全部篩選`**（立即清空搜尋、痛點並將預算恢復不限，列表瞬時恢復）。
  - 次按鈕（`#btn-guide-free-only-empty`）：霧面外框鈕 `bg-[#1C1F24] hover:bg-[#252930] border border-[#363C47] text-[#E2E6ED] px-4 h-10 rounded-[10px]` — **`只看 NT$ 0 免費 App`**（快速導向所有 0 元免費方案）。

### 6.7 多款 App 並排比較系統（Floating Dock + Compare Modal）
1. **底部浮動比較列（`#guide-compare-bar`）**：
   - 當使用者勾選 ≥ 1 款 App 時於視窗底部出現（`fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-2xl bg-[#181B20] border border-[#FF5E1A]/65 rounded-[14px] p-3 shadow-[0_8px_24px_rgba(0,0,0,0.6)]`）。
   - 內容：左側顯示已選 App 膠囊（最多 4 款，每顆附 `×` 快速移除鈕）與等寬計數（`2 / 4`）；右側提供 `清空` 鈕與主按鈕 **`開始並排比較`**（選 1 款時提示「再選 1 款即可對照」或允許預覽單款完整規格，選 ≥ 2 款呈現實色 `#FF5E1A` 可點擊狀態）。
2. **並排規格比較表彈窗（`#guide-compare-modal`）**：
   - 支援桌機寬版與手機橫向滑動（`overflow-x-auto`），**第一欄維度標籤採 `sticky left-0 bg-[#141619] z-10 border-r border-[#262A32]` 固定於左側**，確保手機端左右滑動對照時不迷失欄位意義。
   - 比較維度列依序呈現：
     1. 方案與定價（`monthlyPriceTwd` / `annualPriceTwd`，`telemetry-num`）
     2. 免費版可用範圍（`freeTierSummary`）
     3. 團跑即時位置共享（`groupLiveTracking`）
     4. 語音提示與喊話（`audioCues`）
     5. 背景 GPS 與耗電表現（`batteryImpact`）
     6. 離線地圖能力（`offlineMaps`）
     7. 支援平台（`platforms`）
     8. 最適合跑者類型（`bestFor`）
     9. 主要限制（`limitations`）
   - 若比較清單含 `RUNNER-GPS`，其欄位表頭加上 `border-t-2 border-t-[#FF5E1A]` 與 `本系統` 微標籤。
   - 彈窗頂部提供 **`清空全部`** 與 **`關閉`** 按鈕。

---

## 7. 響應式斷點與工程實作檢核清單（Handoff Checklist for `@engineer`）

### 7.1 響應式斷點基準
- **手機直屏 (`< 640px`, 375px 基準測試)**：
  - 導航列高度精簡、無任何橫向溢出（`overflow-x: hidden`）。
  - App 選品指南卡片採單欄 `grid-cols-1`，痛點篩選標籤採彈性換行或單行橫向滑動；底部浮動比較列不遮擋最後一張卡片（指南底部預留 `pb-24`）。
- **平板 / 桌機 (`≥ 768px` / `≥ 1280px`)**：
  - 頂部導航列單行對齊（品牌 + 房號 + 分段頁籤 + 操作按鈕群）。
  - App 選品指南卡片採 `md:grid-cols-2 xl:grid-cols-3`，並排比較表完整展開免捲動。

### 7.2 視覺遷移必填檢查項（給 `@engineer` 與 `@checker`）
1. `index.html`：更新 Tailwind 色票設定、`theme-color` 為 `#0B0C0E`、植入隱藏 `<svg id="icon-sprite">`、全面移除 UI 裝飾性 Emoji 與青綠漸層，新增雙頁籤入口與 `#view-app-guide` 容器及 `#guide-compare-modal`。
2. `css/style.css`：導入第 3 節完整 `:root` Tokens、`.telemetry-num`、`.telemetry-label`、自訂 Range Slider 樣式、更新 `.runner-shout-bubble` 移除霓虹光暈與毛玻璃、刪除 `@keyframes neon-pulse`。
3. `js/components/ui-controller.js`：同步更新動態生成的排行榜卡片、角色徽章、運動階段、Toast、按鈕狀態類別（從 `teal-* / #131E32 / #18263E` 遷移至石墨炭黑 + `#FF5E1A` 規範），並全面改用安全 SVG Icon 取代 Emoji 字串。
4. `js/components/map-renderer.js`：更新 `DARK_MAP_STYLES` 為霧面石墨地形配色、移除 Marker SVG 的 `feDropShadow` 霓虹發光濾鏡、更新 `InfoWindow` 卡片色票與去 Emoji 化。
5. `js/services/battery-service.js`：回傳語意化的圖示鍵名（如 `iconKey: 'battery' | 'battery-low' | 'battery-charge'`）供 UI 層安全渲染對應 SVG，同時保有向後相容純文字格式化，並對齊 `--status-ok / --status-warn / --status-danger` 色票。
6. **Fetch 錯誤與降級狀態**：若 `data/running-apps-data.json` 載入失敗，指南區需顯示與 Empty State 一致風格的錯誤卡片與「重新載入」按鈕，不可拋出未捕獲例外影響地圖主功能。
