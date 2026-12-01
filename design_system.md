# RUNNER-GPS 戶外運動與單手操作設計系統規範（Design System v2）

> **文件定位**：本規範由視覺設計研究員 (`designer`) 針對既有「跑友即時地圖 | Runner GPS Live Tracker」實地盤點後制定，聚焦**戶外強光可讀性**、**手機單手拇指操作熱區（`375×812` 窄螢幕基準）**與**核心即時狀態零歧義回饋**，供前端工程師 (`engineer`) 整合實作並作為檢查員 (`checker`) 視覺與互動驗收依據。  
> **美學延續**：瑞士戶外儀表板美學（Swiss Endurance Telemetry）— 霧面炭黑階層 + 單一安全競技橘（`#FF5E1A`）+ 統一 `1.85px` 線形 SVG + 等寬數字排版（`tabular-nums`）。

---

## 1. 現行畫面盤點與優化清單（Mobile Ergonomics & Contrast Audit）

經逐行檢視現行 `index.html`、`css/style.css`、`js/components/ui-controller.js` 與 `js/components/chat-controller.js`，現有架構已成功去除廉價霓虹漸層與裝飾性 Emoji，但在**手機單手跑步實戰**與**新功能擴充（總綱 #31）**上仍有以下 8 項關鍵細節必須優化：

| 編號 | 現行問題與位置 | 戶外單手操作風險 | 本規範優化方案 |
| :--- | :--- | :--- | :--- |
| **A1** | **手機端按鈕熱區偏小**<br>行動導航列按鈕 `h-9 w-9` (`36px`)；手機分頁切換列 `h-8` (`32px`)；地圖「市區/衛星」切換 `py-1` (`~26px`)；聊天快捷回覆 `py-1.5` (`~28px`)；彈窗關閉鈕 `p-1` (`~24px`)。 | 跑步晃動與手汗狀態下，低於 `40px` 的觸控目標誤觸率激增，單手大拇指難以一次命中。 | 全面導入分級熱區標準：主操作/地圖 HUD/手機頁籤 **≥ 40px (`h-10`)**，次要晶片/關閉鈕 **≥ 36px (`h-9`)**，相鄰危險鈕間距 **≥ 8px**。 |
| **A2** | **375px 窄螢幕地圖底部左右碰撞風險**<br>`index.html` L511–535：左下「跑友喊話 + 聊天室（含未讀徽章）」寬約 `233px`，右下「我的位置 / 全隊視野」寬約 `102px`，在 `375px` 螢幕（地圖內寬 `355px`）接近零間距甚至重疊。 | 未讀數出現兩位數（如 `12`）時，左下聊天室鈕可能貼齊或遮擋右下視野鍵。 | `< 640px` 行動端：左下顯示簡潔標籤 `喊話` + `聊天`（保留完整 `aria-label`，`sm:` 展開為 `跑友喊話` / `聊天室`），保證在 `375px` 寬度下左右兩側留白 **≥ 56px** 且高度統一 `40px`。 |
| **A3** | **戶外陽光下微型標籤與紅字對比度不足**<br>現行 `--text-muted: #707887` 在 `#1C1F24` 上對比度僅 `3.82:1`；`#EF4444` 錯誤/退出文字在 `#1C1F24` 上僅 `4.15:1`（未達 WCAG AA `4.5:1`）。 | 正午陽光或偏光太陽眼鏡下，欄位標題（配速/里程）、字數計數與密碼錯誤提示容易灰糊看不清。 | 升級 `--text-muted` 至 **`#8B94A5`**（對比度 `5.35:1`）；升級深底紅色文字 `--status-danger-text` 至 **`#F87171`**（對比度 `6.1:1`），實色紅按鈕採 `#DC2626` 配 `#FFFFFF`（`4.83:1`）。 |
| **A4** | **排行榜缺少「配速 / 時速 / 里程」切換控件**<br>`index.html` L618 僅有靜態文字 `配速 / 里程`，`ui-controller.js` 亦寫死僅依里程排序。 | 團練時隊長無法快速切換查看「誰目前配速最快」、「誰累積里程最高」或「即時時速」。 | 於排行榜標題列加入高辨識 3 段式排序切換器（`里程` / `配速` / `時速`），切換時自動高亮跑友卡片中對應主指標。 |
| **A5** | **點選跑友卡片聚焦缺乏持久視覺回饋**<br>`ui-controller.js` L586 點擊卡片僅平移地圖，卡片本身無「已聚焦」狀態，離線/Demo 狀態下更難感知點擊是否生效。 | 跑者點選隊友卡片後不確定地圖正鎖定哪位隊友。 | 新增卡片 `.is-focused` 聚焦態（安全橘外框 + 微型 `聚焦中` 十字準星標章）並同步於地圖或 Toast 回報聚焦目標。 |
| **A6** | **口袋黑屏缺少「單擊提示」防呆回饋**<br>`index.html` L1052 僅有靜態文字，若在口袋外輕觸一下螢幕，使用者無從得知需要「連點兩下」。 | 單擊無回饋讓跑者誤以為當機；全螢幕閃白又違背 OLED 省電與夜跑護眼原則。 | 設計 OLED 雙階段防誤觸回饋：待機全黑超低亮度鎖頭 + 單擊時僅喚醒提示膠囊輕微亮橘顯示「再點一下喚醒」（800ms 自動回歸暗態）。 |
| **A7** | **遙測條次要按鈕與「退出」過近**<br>`index.html` L458「管理小隊」與「退出」緊鄰，手機換行時可能誤觸退出。 | 跑步中想點「管理小隊」卻誤觸「退出隊伍」。 | 拉開按鈕間距至 `gap-2.5`，統一高度 `h-8`~`h-9`，「退出」採明確紅框區隔且觸發確認防呆。 |
| **A8** | **聊天室喊話緊急程度未分層 & 空輸入無邊框回饋**<br>`chat-controller.js` 所有喊話皆同為橘色，且空送出僅彈 Toast，輸入框無視覺警示。 | SOS 抽筋求助與一般加油在聊天串中缺乏緊急區分；空輸入回饋不夠直覺。 | 聊天串喊話支援緊急分級色條（一般橘 / 路況琥珀 / SOS 紅）；空訊息送出時對輸入框施以 1.2s `#F87171` 邊框提示與輕微震動回饋。 |

---

## 2. 嚴格設計邊界（Anti-Patterns — 禁止清單）

為維持專業戶外運動儀表質感（對標 Garmin / COROS / Apple Watch Ultra / Rapha），全站嚴格遵守以下禁止規則：

1. **嚴禁廉價霓虹漸層**：禁止任何青綠/紫粉漸層按鈕（如 `from-teal-* to-emerald-*`、`from-cyan-* to-purple-*`）或發光外框。
2. **嚴禁彩色發光陰影與高耗電毛玻璃**：禁止 `shadow-teal-*`、`0 0 16px rgba(...)` 光暈、`neon-pulse`、`feDropShadow` 彩色發光濾鏡，以及在手機地圖 HUD 上使用 `backdrop-blur-md`（改用高不透明霧面實底 `rgba(17,19,23,0.95)` + `1px` 銳利邊框）。
3. **嚴禁裝飾性 Emoji 與彩虹按鈕群**：除跑友個人地圖頭像選擇器（`data-avatar`）外，全站所有 UI 控制項、徽章、提示與列表一律使用 `<svg id="icon-sprite">` 統一 `1.85px` 線形 SVG；禁止同組非警示按鈕各配不同彩虹色。
4. **嚴禁 `innerHTML` 動態拼接**：所有動態渲染（跑友卡、聊天氣泡、排序指標、Toast、SVG）一律採用 `createSafeElement`、`textContent`、`createSvgIcon`（`createElementNS`）。

---

## 3. 升級版 Design Tokens（高對比陽光修正）

延續現行 `css/style.css` 變數命名，針對**戶外陽光 AA/AAA 對比度**做以下精準校準（僅列出需微調與新增之 Token，其餘底色與圓角維持不變）：

```css
:root {
  /* === 底色層級（維持霧面炭黑 OLED 階梯） === */
  --bg-canvas: #0B0C0E;
  --bg-surface: #141619;
  --bg-elevated: #1C1F24;
  --bg-elevated-active: #22262E;   /* 新增：跑友卡片已聚焦底色 */
  --bg-interactive: #23272F;
  --bg-interactive-hover: #2C313B;
  --bg-hud: rgba(17, 19, 23, 0.95);
  --bg-pocket: #000000;            /* OLED 純黑省電 */

  /* === 邊框層級 === */
  --border-subtle: #262A32;
  --border-strong: #383F4B;        /* 略提亮增強強光下邊界感 */
  --border-focus: #FF5E1A;

  /* === 文字層級（全面通過 WCAG AA/AAA 戶外可讀檢核） === */
  --text-primary: #F5F6F8;         /* >16:1 on #0B0C0E */
  --text-secondary: #B0B7C3;       /* 8.1:1 on #141619 */
  --text-muted: #8B94A5;           /* 升級！5.35:1 on #1C1F24 (原 #707887 僅 3.82:1) */
  --text-on-accent: #0B0C0E;       /* 6.35:1 on #FF5E1A */

  /* === 單一機能強調色（安全競技橘） === */
  --accent-primary: #FF5E1A;
  --accent-primary-hover: #E85212;
  --accent-primary-soft: rgba(255, 94, 26, 0.14);
  --accent-primary-border: rgba(255, 94, 26, 0.50);
  --accent-primary-text: #FF7A40;  /* 6.15:1 on #1C1F24 */

  /* === 嚴格語意狀態色 === */
  --status-ok: #22C55E;
  --status-ok-text: #4ADE80;       /* 深底高可讀綠字 7.9:1 */
  --status-warn: #F59E0B;
  --status-warn-text: #FBBF24;     /* 深底高可讀琥珀字 9.5:1 */
  --status-danger: #EF4444;
  --status-danger-solid: #DC2626;  /* 實心紅鈕底色 (配白字 4.83:1) */
  --status-danger-text: #F87171;   /* 升級！深底高可讀紅字 6.1:1 */

  /* === 單手觸控熱區基準 === */
  --touch-primary: 44px;           /* 關鍵主操作（邀請/喊話/送出/儲存） */
  --touch-standard: 40px;          /* 標準按鈕、分頁、地圖視野鍵 */
  --touch-compact: 36px;           /* 次要晶片、關閉鈕、卡片動作鍵 */
}
```

### 3.1 等寬數字與微型標籤規範
- 所有跳動數據（`1 / 10`、配速 `5'52"`、時速 `10.2 km/h`、里程 `12.4 km`、電量 `85%`、字數 `0 / 200`、未讀數、時間 `14:32`、房號 `RUN-888`）**一律套用 `.telemetry-num`**（`font-variant-numeric: tabular-nums`）。
- `.telemetry-label` 改採 `color: var(--text-muted)`（`#8B94A5`），確保 `10px–11px` 大寫/緊湊標籤在陽光下不失焦。

---

## 4. 手機單手操作熱區與版面空間規範（`375×812` 基準）

### 4.1 拇指自然弧線區（Thumb-Zone Layout）
針對單手握持手機（右手或左手大拇指操作）之跑步情境，將版面劃分為三個清楚區帶：
1. **頂部確認區（Glance Zone — 頂部導航 + 遙測條）**：
   - 保持緊湊不超過 `132px`（含手機雙頁籤），呈現最關鍵的身份、房號、關屏狀態與即時配速/電量。
   - **手機右側快速鈕**：`#btn-top-invite-mobile`、`#btn-toggle-wakelock-mobile`、`#btn-pocket-mode-mobile`、`#btn-top-settings-mobile` 高度全面升級為 **`h-10`（40px）**，圖示鈕寬度 `w-10`（40px）。
   - **手機雙模式頁籤（`即時地圖` / `聊天室`）**：高度升級為 **`h-10`（40px）**，圓角 `8px`，等寬 2 欄，點擊瞬間明確切換 `aria-pressed` 與底色。
2. **中段地圖主操作區（Primary Field — 佔 46vh~54vh，最低 320px）**：
   - **上方左右為低頻觀察/切換**（GPS 狀態 + 在線人數 `1 / 10`；市區/衛星切換）。
   - **下方左右為高頻拇指熱區**（左下：`喊話` + `聊天`；右下：`我的位置` + `全隊視野`）。
3. **下方深度互動區（Squad Dashboard / Chat Feed）**：
   - 排行榜與聊天室底部輸入列置於拇指最舒適的下緣，所有輸入欄與送出按鈕統一 `h-11`（44px）或 `h-10`（40px）。

### 4.2 `375px` 窄螢幕地圖 HUD 防重疊精算配置

```text
┌─────────────────────────────────────────────┐  ← 地圖內寬 355px (375 - 20px)
│ [● 待機追蹤中]               [ 市區 | 衛星 ] │  ← 上緣 top-2.5，高度 36px
│ [👥 在線 1 / 10]                            │
│                                             │
│                 Google Map                  │
│          (霧面炭灰地形 + 跑友標記)            │
│                                             │
│                              [⌖ 我的位置]   │  ← 右下垂直堆疊 gap-2，h-10
│ [📣 喊話] [💬 聊天 3]        [👥 全隊視野]   │  ← 左下 ~168px / 右下 ~98px
└─────────────────────────────────────────────┘     水平安全淨空 ≥ 65px！
```

- **左下控制組**：
  - `#btn-quick-shout`：`h-10 px-3 sm:px-4` 實色安全橘 `#FF5E1A` + `#0B0C0E` 粗體字，手機端文字 `喊話`（`sm:inline` 展開為 `跑友喊話`，或透過 `<span class="hidden sm:inline">跑友</span>喊話` 保持語意完整）。
  - `#btn-open-chat-tab`：`h-10 px-3` 霧面實底 `#111317/95` + `#383F4B` 邊框，內含 `#ic-message-square`（`#FF7A40`）+ `聊天`（`sm:` 展開 `聊天室`）+ 未讀圓章 `#badge-map-chat-unread`。
- **右下控制組**：
  - `#btn-recenter-self`（`我的位置`）與 `#btn-fit-all`（`全隊視野`）：高度統一 **`h-10`（40px）**，`px-2.5 sm:px-3`，垂直間距 `gap-2`（8px），避免邊跑邊點「我的位置」時誤觸「全隊視野」。

---

## 5. 六大核心狀態與元件視覺規範（總綱 #31 全覆蓋）

### 5.1 在線人數指示（含 `1 / 10` 單人邊界狀態）
- **雙點同步顯示**：
  1. 地圖左上膠囊：`在線` + `#map-runner-ratio`（`telemetry-num font-bold text-[#F5F6F8]`，例如 `1 / 10`）。
  2. 儀表板 KPI 方塊：上行 `#ic-users` + `在線人數`（`telemetry-label`），下行大字 `#stat-online-num`（`#4ADE80`）+ `/ 10`（`#8B94A5`）。
- **單人 `1 / 10` 邊界視覺規範**：
  - 當在線人數為 `1` 時，維持穩健的 `1 / 10` 顯示，不出現 `NaN` 或空白。
  - 排行榜下方自動呈現一條精簡單人引導條（`#leaderboard-solo-hint`，僅 1 人時顯示）：霧面虛線框 `border-dashed border-[#383F4B] bg-[#141619] rounded-[10px] px-3 py-2.5`，顯示 `#ic-user-plus` + 「目前隊伍僅有 1 人在線，點擊上方『邀請跑友』分享 QR Code 即可同圖開跑」，讓單人狀態看起來刻意且完整。
- **Demo / 模擬隊伍狀態標記（載入 `mock_squad_data.json` 時）**：
  - 若進入離線/模擬測試模式，於小隊儀表板標題旁顯示低調清晰的 `模擬模式` 徽章（`bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/35 rounded-[6px] px-2 py-0.5 text-[10px] font-bold`），避免與真實雲端連線混淆。

### 5.2 關屏背景定位開關（狀態明確、零競態）
- **三處同步視覺契約**（桌機頂部 `#btn-toggle-wakelock`、手機頂部 `#btn-toggle-wakelock-mobile`、設定彈窗 `#btn-settings-toggle-wakelock`）：
  - **開啟態（ON）**：
    - 滑軌 `.runner-switch-track.is-on`：`#22C55E` 實心綠，滑塊靠右。
    - 外框按鈕：`bg-[#1C1F24] border-[#22C55E]/55 text-[#4ADE80]`，`aria-pressed="true"`。
    - 文字：`關屏定位: 開`（設定內：`已啟動（綠）`）。
  - **關閉態（OFF）**：
    - 滑軌 `.runner-switch-track.is-off`：`#EF4444` 實心紅，滑塊靠左。
    - 外框按鈕：`bg-[#1C1F24] border-[#EF4444]/55 text-[#F87171]`，`aria-pressed="false"`。
    - 文字：`關屏定位: 關`（設定內：`已關閉（紅）`）。
  - **防連點競態（Transition Lock）**：切換執行期間加上 `data-busy="true"` 與微弱 `opacity-75 pointer-events-none`（約 250ms 內完成狀態收斂），確保三個位置永遠同步顯示同一狀態，不出現「開關在右但文字寫關閉」的撕裂。

### 5.3 口袋黑屏防誤觸覆蓋層（OLED 雙擊喚醒回饋）
- **結構與層級**：`z-index: 9999`，全螢幕 `fixed inset-0 bg-[#000000]`，徹底阻斷底下所有點擊與捲動（`touch-action: none`、`overscroll-behavior: none`）。
- **待機靜態視覺（極低耗電、夜間不刺眼）**：
  - 中央垂直置中：`w-11 h-11` 低亮灰鎖頭 `#ic-lock`（`#525866`）。
  - 主狀態文字：`口袋省電防誤觸中`（`text-sm font-semibold text-[#8B94A5]`）。
  - 遙測子標：`GPS BACKGROUND TRACKING · LIVE`（`telemetry-num text-[11px] text-[#525866]`）。
  - 喚醒提示膠囊（`#pocket-wake-hint`）：`mt-5 px-4 py-2 rounded-full border border-[#262A32] bg-[#0B0C0E] text-xs font-semibold text-[#A4ABB8]`，文字 **`連點兩下螢幕任意處喚醒`**。
- **單擊防呆回饋態（`.is-first-tap`）**：
  - 使用者點一下螢幕（尚未完成雙擊）時，膠囊於 800ms 內切換為 `border-[#FF5E1A] text-[#FF7A40]`，文字即時提示 **`再點一下立即喚醒`**；若超過雙擊時間窗（如 450ms~800ms）無第二次點擊則自動還原暗態，兼顧防口袋誤觸與清晰操作引導。

### 5.4 排行榜「配速 / 時速 / 里程」切換與跑友聚焦回饋
- **排序切換器（`#leaderboard-sort-bar`）**：
  - 置於 `#team-dashboard-section` 排行榜標題列右側（手機端自動換行滿寬 `grid-cols-3`，桌機端貼右緊湊排列）：
    - `#btn-sort-distance`：`里程`（預設，依總里程由高到低）
    - `#btn-sort-pace`：`配速`（依配速由快到慢，靜止 `--'--"` 排後）
    - `#btn-sort-speed`：`時速`（依即時時速 km/h 由高到低）
  - **樣式規範**：外框 `bg-[#0B0C0E] border border-[#262A32] p-0.5 rounded-[9px]`；每顆按鈕高度 `h-8 sm:h-8`（手機端 `h-9` 方便拇指點選），選中態 `bg-[#FF5E1A] text-[#0B0C0E] font-extrabold`（`aria-pressed="true"`），未選中 `text-[#B0B7C3] hover:text-[#F5F6F8]`。
- **動態主數據對應高亮**：
  - 跑友卡片右側雙行數據依目前排序動態切換焦點（`telemetry-num`）：
    - 依**里程**排序：主行大字顯示 `12.4 km`（`#FF7A40`），副行顯示 `5'20" /km · 11.3 km/h`。
    - 依**配速**排序：主行大字顯示 `5'20"`（`#FF7A40`），副行顯示 `12.4 km · 11.3 km/h`。
    - 依**時速**排序：主行大字顯示 `11.3 km/h`（`#FF7A40`），副行顯示 `5'20" · 12.4 km`。
- **卡片點擊聚焦態（`.runner-card.is-focused`）**：
  - 點擊任意跑友卡片後，該卡片套用 `bg-[#22262E] border-[#FF5E1A] ring-1 ring-[#FF5E1A]/40`，並於暱稱列右側浮出微型標章（`#ic-crosshair` + `聚焦中`，`bg-[#FF5E1A]/15 text-[#FF7A40] border-[#FF5E1A]/40 text-[10px] px-1.5 py-0.5 rounded-[4px]`）。
  - 卡片內部動作按鈕（`喊話`、`移出`）高度統一 `h-9`（36px），`e.stopPropagation()` 獨立觸控不與卡片聚焦衝突。

### 5.5 市區 / 衛星圖層切換（高反差戶外 Segmented Control）
- 容器：`bg-[#111317]/95 border border-[#383F4B] p-1 rounded-[10px] flex items-center gap-0.5`。
- 按鈕（`#btn-map-roadmap`、`#btn-map-satellite`）：高度升級至 **`h-8`（32px，含外框共 40px 熱區）**，`px-3 rounded-[7px] text-xs`。
- **選中態**：`bg-[#F5F6F8] text-[#0B0C0E] font-extrabold`（戶外強光下黑白最高反差，且附 `aria-pressed="true"`）。
- **未選中態**：`text-[#B0B7C3] hover:text-[#F5F6F8] font-semibold`（`aria-pressed="false"`）。

### 5.6 聊天室未讀徽章、喊話動態與錯誤輸入回饋
- **三處未讀徽章同步**（`#badge-chat-unread` 桌機分頁、`#badge-chat-unread-mobile` 手機分頁、`#badge-map-chat-unread` 地圖聊天鈕）：
  - `min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF5E1A] text-[#0B0C0E] telemetry-num text-[10px] font-extrabold`。
  - 超過 99 顯示 `99+`；進入聊天室即歸零並隱藏（`.hidden`）。
- **聊天室訊息緊急分級視覺**：
  - 一般聊天：霧面卡片（本人右側 `#1C1F24` + `#FF5E1A]/40` 細框；隊友左側 `#181B20` + `#262A32` 細框）。
  - 喊話動態（`type === 'shout'`）：加上明顯 `3px` 邊條與 `喊話` 微章：
    - 一般喊話（加油/等我/補給/折返）：邊條 `#FF5E1A` + 橘章。
    - 警示喊話（注意路況）：邊條 `#F59E0B` + 琥珀章。
    - 緊急求助（抽筋 SOS）：邊條 `#EF4444` + 紅章（`bg-[#DC2626] text-[#FFFFFF]`），第一時間抓住隊友目光。
- **快捷喊話彈窗與輸入驗證回饋**：
  - 6 大快捷片語維持去彩虹化（4 一般石墨 + 1 琥珀路況 + 1 緊急紅 SOS），高度升級至 **`h-11`（44px）**。
  - 空文字送出（`#chat-input` 或 `#input-custom-shout`）：除顯示明確警示 Toast，輸入框加上 `.input-error-shake`（`border-[#F87171]` + 240ms 微幅水平搖晃動畫），1.2 秒自動解除。
  - 超長字數限制：`#chat-char-count`（`0 / 200`）與 `#input-custom-shout` 字數提示於達上限 85% 轉 `#FBBF24`、達 100% 轉 `#F87171`，明確告知字數邊界。
- **入隊密碼錯誤與隊長／隊友權限區分**：
  - `#password-modal` 密碼錯誤時：`#input-verify-password` 套用 `border-[#F87171]` + `.input-error-shake`，`#pwd-error-msg` 使用 `#F87171` 高對比紅字並附 `#ic-alert-triangle` 圖示清晰呈現。
  - 隊友開啟設定彈窗時：房間名稱／代碼／密碼欄位為 `disabled` 暗沉唯讀態（`opacity-55 cursor-not-allowed bg-[#0B0C0E]`），上方唯讀提示卡採 `#F59E0B` 左邊條清晰告知「僅隊長可修改房間設定」，與可編輯的「我的跑友名片」區段形成強烈對比。

---

## 6. 新增 CSS 輔助動畫與互動狀態（供 `css/style.css` 直接採用）

```css
/* 空訊息 / 密碼錯誤短促提示動畫（無發光、低干擾） */
@keyframes input-shake {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-4px); }
  75% { transform: translateX(4px); }
}

.input-error-shake {
  border-color: var(--status-danger-text) !important;
  animation: input-shake 0.24s ease-in-out 2;
}

/* 跑友卡片已聚焦態 */
.runner-card.is-focused {
  background-color: var(--bg-elevated-active);
  border-color: var(--accent-primary);
  box-shadow: inset 3px 0 0 var(--accent-primary);
}

/* 口袋黑屏單擊防呆提示（OLED 安全，僅亮外框不閃白底） */
#pocket-wake-hint {
  transition: border-color 0.2s ease, color 0.2s ease;
}

#pocket-wake-hint.is-first-tap {
  border-color: var(--accent-primary);
  color: var(--accent-primary-text);
}
```

---

## 7. 工程實作與檢查員驗收對照清單（Handoff Checklist）

提供 `@engineer` 實作與 `@checker`（含 `375×812` 手機視窗）逐項核對：

- [ ] **對比度校準**：`--text-muted` 升級 `#8B94A5`、`--status-danger-text` 升級 `#F87171`、實心危險鈕採 `#DC2626` + 白字。
- [ ] **單手熱區達標**：行動端導航按鈕、雙模式頁籤、地圖右下視野鍵、左下喊話/聊天鍵全面 **≥ 40px**；市區/衛星按鈕容器 **≥ 40px**；聊天快捷回覆與卡片操作鈕 **≥ 36px**；快捷喊話 6 大按鈕 **44px**。
- [ ] **`375×812` 無溢出零重疊**：全頁 `scrollWidth <= clientWidth`；地圖左下（喊話 + 聊天 + 未讀徽章）與右下（我的位置 / 全隊視野）保留 **≥ 56px** 淨空。
- [ ] **核心狀態全視覺覆蓋**：
  - 在線 `1 / 10` 單人邊界正常且顯示簡潔單人邀請引導。
  - 排行榜「里程 / 配速 / 時速」3 段排序切換器可點擊，動態高亮對應主指標；點選跑友卡片呈現 `.is-focused` 焦點標章與地圖聚焦回饋。
  - 關屏背景定位三處（桌機/手機/設定）狀態與綠/紅語意 100% 同步無競態。
  - 口袋黑屏全黑阻斷誤觸，單擊顯示「再點一下立即喚醒」微橘邊框提示，連點兩下正常喚醒。
  - 聊天室未讀徽章三處同步、喊話依一般/警示/SOS 分色條、空輸入觸發 `.input-error-shake` 與提示。
- [ ] **純淨無違規**：零廉價霓虹漸層、零發光陰影、零 UI 裝飾性 Emoji、零 `innerHTML`。
