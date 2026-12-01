# 跑友即時地圖 (RUNNER-GPS) 功能與介面互動規範書

> **產出角色**：需求與選品研究員 (`researcher`)
> **檢視基準**：`index.html`、`css/style.css`、`js/app.js`、`js/security.js`、`js/components/ui-controller.js`、`js/components/map-renderer.js`、`js/components/chat-controller.js`、`js/services/firebase-service.js`、`js/services/speech-service.js`、`sw.js`
> **下游交接**：
> - `data-curator`：依本規範第 3 節產出 `mock_squad_data.json`（對齊總綱 #31）
> - `engineer`：整合本規範、`mock_squad_data.json` 與 `design_system.md` 實作優化
> - `checker`：依本規範之驗收清單與邊界條件進行真機視窗實測

---

## 1. 戶外團跑／接力／團練即時操作痛點分析

在實際戶外場景（河濱夜跑團、週末 LSD 長距離團練、大隊接力賽交棒前確認、公園間歇跑）中，**團跑隊長**與**團跑隊友**在移動狀態下的操作限制與高頻痛點如下：

| 角色與場景 | 真實操作情境 | 關鍵痛點與操作限制 | 系統設計對策 |
| :--- | :--- | :--- | :--- |
| **隊長（帶隊控場）** | 起跑前開房發 QR Code、途中確認殿後隊友是否掉隊或沒電、紅燈路口提醒全隊、移除已提前離場的幽靈成員 | 1. 剛開團時口頭報密碼易聽錯或誤設成無密碼<br>2. 邊跑邊看排行榜難以快速比較「誰配速掉最多」或「誰目前最遠」<br>3. 點完隊友想確認地圖位置時，缺乏「目前鎖定對象」回饋 | 明確密碼格式防呆與錯誤提示、排行榜支援「里程／配速／時速」即時切換、點選卡片高亮聚焦並自動回地圖、清楚區分隊長寫入權限與踢人防呆 |
| **隊友（跟跑／接力）** | 掃碼入團確認上一棒位置、抽筋或等紅燈一鍵求救、跑完半程看剛進房前 1 小時發生什麼事、單手滑手機塞口袋防誤觸 | 1. 剛掃碼進團不知道大家約在哪個補給站<br>2. 戶外強光看不清文字、打字困難，需一鍵語音喊話與耳機朗讀<br>3. 放進褲袋/臂套易誤觸退出或切換按鈕，想喚醒時行動端雙擊易失靈<br>4. 偶發快取卡舊版想重整，卻怕暱稱消失要重打 | 1 小時滾動聊天/喊話快取與進房脈絡橫幅、快捷喊話連動語音朗讀與試聽、OLED 口袋黑屏（雙擊＋觸控雙點時間窗防失靈）、清除快取智慧保留個人暱稱/頭像/軌跡色 |
| **離線 / 弱網 / 單人測試** | 地下道、山邊河濱弱網，或個人剛開房僅 1/10 在線時先行測試確認 | 1. 單人 `1/10` 在線時點全隊視野或排行榜缺乏狀態引導<br>2. Firebase 規則未部署或無 Google Maps 網路時無 Demo 模擬資料可驗證完整多人流程 | 內建 Demo/離線模擬資料載入機制（對接 `mock_squad_data.json`）、單人/空狀態明確文案、零靜默失敗回饋 |

---

## 2. 五大核心模組現況缺口、互動邏輯與邊界條件盤點

### 模組 1：地圖視角控制（我的位置、全隊視野、市區／衛星圖層、點選跑友卡片聚焦）

#### 1.1 既有程式碼現況與缺口
1. **跑友卡片缺少視覺選中（Focused）狀態**：`ui-controller.js` `refreshDashboard()` 僅對自己加橘色左框，點擊任一跑友卡片觸發 `handleFocusRunner()` 後，清單中沒有標示「目前聚焦中」的卡片狀態（如 `data-focused="true"` 與視覺標記），且若 Google Maps 在離線環境無法渲染時，使用者無從確認聚焦動作是否生效。
2. **InfoWindow 閉包讀取舊資料 Bug**：`map-renderer.js` L316–321 建立 Marker 點擊監聽時，閉包捕獲的是首次建立的 `runnerData`；後續 `updateRunner()` 更新座標、配速、里程、電量時並未刷新 `runnerObj.latestData`，導致後續點擊 Marker 或呼叫 `focusRunner()` 展開的 InfoWindow 顯示過期配速與電量。
3. **圖層切換與視角按鈕在無地圖/單人時靜默無回饋**：
   - `btn-map-roadmap` / `btn-map-satellite` 缺少 `aria-pressed` 狀態與 `currentMapType` 狀態追蹤；地圖尚未就緒時點擊按鈕不會保存偏好，也不會提供回饋。
   - `btn-fit-all` 在 `runners.size === 0` 時靜默無反應；在單人 `1/10` 時未告知使用者「目前僅 1 人在線，已定位至您的位置」。

#### 1.2 目標互動邏輯與介面規範
- **我的位置 (`#btn-recenter-self`)**：
  - 確保切回地圖視圖，將鏡頭平滑移至自己座標（Zoom 17）並標記 `focusedRunnerId = selfRunner.id`。
  - 若尚無 `latestSelfCoords`，顯示 Warning Toast「尚未取得 GPS 座標，定位連線中」。
- **全隊視野 (`#btn-fit-all`)**：
  - 計算所有具備有效座標（`Number.isFinite(lat) && Number.isFinite(lng)`）之在線跑友邊界並 `fitBounds(bounds, 50)`，同時清除單一跑友聚焦高亮。
  - 若僅 1 位在線（`1 / 10`），平滑定位至該員（Zoom 16）並提示「目前僅 1 位跑友在線，已置中顯示」；若 0 位有效座標，提示「尚無可顯示的跑友座標」。
- **市區 / 衛星圖層 (`#btn-map-roadmap` / `#btn-map-satellite`)**：
  - 切換時同步更新按鈕 Active 樣式與 `aria-pressed="true" | "false"`、記錄 `currentMapType`（`roadmap` / `satellite`），呼叫 `mapRenderer.setMapType()` 並顯示簡短確認 Toast（例：「已切換至衛星圖層」）。
  - 即使地圖於離線/無 API Key 降級狀態，仍須切換 `data-map-type` 與 UI 選中態（無 Console 報錯），待地圖就緒後自動套用。
- **點選跑友卡片聚焦 (`handleFocusRunner`)**：
  - 記錄 `uiController.focusedRunnerId = runnerId` 並立即更新卡片選中視覺（例如邊框強化＋「聚焦中」微標章），同時若在聊天室分頁則自動切回地圖。
  - `map-renderer.js` 每次 `updateRunner()` 同步儲存 `runnerObj.latestData = runnerData`；`focusRunner()` 與 Marker 點擊皆以 `runnerObj.latestData` 重建安全 DOM InfoWindow，再執行 `panTo` + Zoom 17 + Marker 短暫彈跳動畫（1.4s）＋捲動至地圖＋Toast「已聚焦『{暱稱}』位置」。

#### 1.3 邊界條件清單
- 單人 `1/10` 在線點選自己卡片或「全隊視野」：正常聚焦不崩潰。
- 點選離線隊友（`isOnline: false`）：仍可聚焦其最後回報座標，並在 Toast 標註「最後已知位置（已離線）」。
- 跑友缺少 `lat/lng`：阻擋 `NaN` 傳入 `LatLng`，顯示 Warning Toast「『{暱稱}』尚未回傳定位座標」。
- 離線 / Google Maps API 未載入：不拋出 `ReferenceError: google is not defined`，所有視角按鈕與卡片聚焦狀態均安全運作並有明確提示。

---

### 模組 2：小隊房間管理（隊伍名稱、房號、入隊密碼、QR Code / 邀請連結、權限區分、主動退出）

#### 2.1 既有程式碼現況與缺口
1. **隊長設定非法密碼時靜默清空**：`app.js` L751 若隊長在 `#input-captain-team-pwd` 輸入 1–3 位字元（如 `123`）或含特殊符號，`sanitizeRoomPassword()` 回傳 `null`，程式未警告即直接將房間改為「無密碼公開」！
2. **切換至受密碼保護的新房號未處理 `WRONG_PASSWORD`**：`handleSaveCaptainSettings()` L775 變更房號呼叫 `verifyAndJoinRoom()` 後，未檢查 `joinRes.success`，若目標房間需要密碼會靜默失敗並錯誤顯示「小隊設定已更新生效」。
3. **密碼驗證彈窗體驗與可測性不足**：`openPasswordModal()` 未支援按 `Enter` 直接確認送出；未對空輸入給予即時提示；缺乏離線/Demo 房間的密碼驗證路徑（無法在無 Firebase 連線時測試「輸入錯誤密碼顯示明確錯誤提示」）。
4. **權限更新與剪貼簿容錯缺口**：
   - `handleSaveCustomNickname()` (L719) 與 `handleSaveCaptainSettings()` (L804) 呼叫 `upsertRunner` / `refreshDashboard` 時漏傳 `captainId` 與 `onShoutRunner`，造成剛儲存設定後排行榜「喊話」鈕與隊長標記暫時消失。
   - `btn-copy-room` (L326) 直接呼叫 `navigator.clipboard.writeText()` 無 `try/catch` 與降級方案。

#### 2.2 目標互動邏輯與介面規範
- **隊伍名稱與房號（如 `RUN-888`）**：
  - 隊伍名稱：1–25 字，去除控制字元，留空回退 `'跑友即時小隊'`。
  - 房號格式：`^[a-zA-Z0-9_-]{3,32}$`（不符格式立即阻擋並顯示 Error Toast「小隊代碼格式不符（需 3–32 位英數字、- 或 _）」）。
  - URL 參數防 XSS：讀取 `?room=` 與 `?pwd=` 均經 `getSafeURLParam()` + `validateAndSanitizeRoomId()` 嚴格過濾，惡意字串（如 `?room=<script>alert(1)</script>`）自動捨棄並回退合法房號。
- **入隊密碼設定與驗證 (`#password-modal`)**：
  - **設定端（隊長）**：若密碼輸入框非空但未通過 `/^[a-zA-Z0-9]{4,12}$/`，**禁止靜默清空**，立即阻擋儲存並顯示明確錯誤提示「入隊密碼須為 4–12 位英數字，或留空設為公開」；點擊「設為免密碼公開」才清空。
  - **驗證端（入隊者）**：
    - 支援按鈕點擊與 `Enter` 鍵送出；空白送出顯示「請輸入 4–12 位入隊密碼」。
    - 密碼錯誤時於 `#pwd-error-msg` 顯示明確紅字錯誤（「密碼錯誤，請重新確認小隊密碼」）、保留輸入框聚焦並選取文字以利重試，絕不關閉彈窗；密碼正確才解鎖並關閉彈窗。
    - Demo / 離線模式亦須對接 `mock_squad_data.json` 內建的受保護房間密碼案例（如房號含密碼設定），讓測試與離線展示能真實觸發「錯誤密碼提示 → 正確密碼解鎖」完整流程。
- **QR Code 與邀請連結 (`#invite-modal`)**：
  - 同步顯示小隊名稱、房號代碼、密碼狀態（公開或實際密碼）與可掃描 QR Code；複製連結與複製房號皆須使用 `try/catch` + `document.execCommand('copy')` 或 Toast 顯示備援，避免非 HTTPS 環境拋錯。
- **隊長與隊友權限區分**：
  - **隊長 (`isCaptain === true`)**：頂部與儀表板顯示「隊長 / 你是隊長」徽章；綜合設定彈窗內「小隊房間設定」可編輯名稱/代碼/密碼並儲存；排行榜他隊成員卡片顯示「移出」鈕；主動退出時若房內尚有在線隊友，自動傳承隊長給最早加入者。
  - **隊友 (`isCaptain === false`)**：顯示「隊友」徽章；綜合設定彈窗內房間名稱/代碼/密碼欄位 `disabled` 唯讀、隱藏「儲存小隊設定」與「清空密碼」鈕、顯示「隊友唯讀」徽章與提示條，並自動聚焦「我的跑友名片」；排行榜不顯示「移出」鈕，亦不可越權呼叫 `handleSaveCaptainSettings` 或 `handleKickRunner`。
- **主動退出小隊（頂部 `#btn-header-leave-team` / 底部 `#btn-leave-team` / 設定內 `#btn-settings-leave-team`）**：
  - 確認後停止 GPS 追蹤與背景保活、離開房間、清除隊友快取與地圖標記、重置 URL 參數。
  - 呼叫 `generateRandomRoomCode()` 產生全新 `AAA-000` 格式房號（且確保與舊房號不同）、重置 `roomName = '跑友即時小隊'`、`hasRoomPassword = false`、更新自己為新房隊長、附加至聊天室新房號、並開啟設定彈窗與顯示新房號 Toast。

#### 2.3 邊界條件清單
- 隊長輸入非法密碼（如 `12`、`!@#$`）：阻擋儲存並報錯，不得靜默設為公開。
- 密碼彈窗輸入空字串或錯誤密碼：顯示明確 `#pwd-error-msg` 錯誤訊息，不進入房間。
- 隊友嘗試觸發儲存房間設定或移出他人：邏輯層二次驗證阻擋並彈 Warning Toast。
- 連續主動退出兩次：每次皆產生合法 `^[A-Z]{3}-\d{3}$` 且不同於前次的新房號。
- 惡意 URL `?room=<script>alert(1)</script>`：完全過濾，DOM 零 XSS、無 Console 報錯。

---

### 模組 3：跑友名片與狀態（暱稱本機保留、地圖頭像、軌跡色彩、配速／時速／里程排行榜切換）

#### 3.1 既有程式碼現況與缺口
1. **排行榜缺少「配速／時速／里程」排序切換功能（關鍵缺口）**：目前 `index.html` L618 僅有靜態文字 `配速 / 里程`，`ui-controller.js` L445 寫死自己置頂並僅按 `totalDistanceMeters` 排序，完全無法切換配速、時速或里程排行。
2. **頭像／色彩草稿未隔離（取消即汙染 Bug）**：`app.js` L275/288/431/442 在點擊頭像或色票當下直接覆寫 `this.selfRunner.avatar` 與 `this.selfRunner.color`，若使用者未點儲存直接按 `✕` 關閉彈窗，記憶體狀態已遭汙染並於下次 GPS 上報同步出去。
3. **單人 `1/10` 與離線多跑友展示缺口**：缺少載入 `mock_squad_data.json` 模擬多跑友與切換單人邊界的能力；排行榜未標註當前排序主指標高亮。

#### 3.2 目標互動邏輯與介面規範
- **個人跑友名片（暱稱彈窗 `#nickname-modal` & 設定彈窗內「我的跑友名片」）**：
  - 支援自訂暱稱（1–20 字，`sanitizeRunnerName` 防 XSS 與控制字元，空白回退預設名）、10 組地圖代表頭像、5 組高對比軌跡色彩（`#FF5E1A`, `#22C55E`, `#F59E0B`, `#38BDF8`, `#F43F5E`）。
  - **草稿隔離**：開啟彈窗時複製暫存 `draftAvatar` / `draftColor`，點選僅更新預覽樣式；僅在點擊「儲存」時正式更新 `this.selfRunner`、寫入 `localStorage`（`runner_gps_saved_nickname` / `runner_gps_saved_avatar` / `runner_gps_saved_color`）、同步頂部狀態條、地圖 Marker 軌跡色、排行榜與聊天室發送者名片。
  - **本機永久保留**：重新整理、切換房號、主動退出或清除快取後，再次開啟皆直接套用已儲存之暱稱／頭像／軌跡色。
- **配速／時速／里程排行榜切換（新增分段切換控制）**：
  - 於排行榜標題列提供 3 段式排序切換器（`role="group"` + `aria-pressed`）：
    1. **里程 (`distance`)**（預設）：依 `totalDistanceMeters` 由大到小（km 降冪）。
    2. **配速 (`pace`)**：依有效跑步配速由**快到慢**（即每公里秒數由小到大，等效於有效 `speed >= 0.5 m/s` 由高到低）；靜止或離線者（顯示 `--'--"`）**一律排至有效運動者之後**。
    3. **時速 (`speed`)**：依即時時速（`speed * 3.6` km/h）由高到低（降冪）；靜止或離線者置底。
  - 切換排序模式時：
    - 立即重排卡片並更新名次編號（`01`, `02`, ...），同時於每張卡片右側以強調色（`#FF7A40`）突顯**當前排序主指標**（例：選里程時里程放大高亮，選配速時配速高亮，選時速時時速高亮），其餘兩項保留輔助顯示。
    - 保留原本的「我 (`isSelf`)」橘色左條與 `(我)` 徽章，並確保不漏傳 `captainId`、`onFocusRunner`、`onKickRunner`、`onShoutRunner`。
- **Demo / 模擬隊友資料對接（對齊 `mock_squad_data.json`）**：
  - 支援在離線／Demo 檢視時讀取 `mock_squad_data.json` 載入多跑友場景（例如透過 URL `?demo=squad` / `?demo=solo` 或設定內/開發測試切換），讓隊長、隊友、測試員皆可在無實體多機時完整體驗與驗證多跑友排行、聚焦、喊話與單人 `1/10` 邊界。

#### 3.3 邊界條件清單
- **配速排序邊界**：`speed = 0`、`null`、`undefined` 或 `< 0.5 m/s`（顯示 `--'--"`）絕不可因數值為 `0` 或 `NaN` 排到第 1 名，必須統一排於所有有效配速之後。
- **單人 `1/10` 在線邊界**：在線數顯示 `1 / 10`，三大數據卡正常計算（不顯示 `NaN`），排行榜顯示自己卡片，並於下方呈現精簡引導提示「目前 1 人在線，邀請跑友即可即時比對配速與位置」。
- **零人空清單邊界**：顯示「尚未有跑友加入小隊」，團隊里程顯示 `0.0 km`。
- **取消編輯名片**：更改頭像/色彩後直接關閉彈窗（不按儲存），原頭像與色彩保持不變。
- **暱稱空白與超長輸入**：純空白回退預設名；超過 20 字自動截斷為 20 字；含 `<script>` 字串以 `textContent` 安全呈現純文字。

---

### 模組 4：喊話與通知（一鍵快捷喊話、自訂文字、近 1 小時紀錄快取、自動語音朗讀開關）

#### 4.1 既有程式碼現況與缺口
1. **長度上限與字數回饋不一致**：快捷喊話 `#input-custom-shout` `maxlength="30"`，但後端 `sendQuickShout` 允許 50 字、聊天室 `#chat-input` 允許 200 字；快捷喊話彈窗無即時字數提示，測試超長輸入時缺乏明確邊界呈現。
2. **指定單一隊友喊話視覺不明確**：從排行榜點選某位隊友「喊話」按鈕開啟彈窗時，僅改了輸入框 `placeholder`，標題列未標示「對象：對 {隊友名} 喊話」或提供切回「對全隊喊話」，易讓跑者誤喊錯人。
3. **聊天室分頁缺少語音朗讀同步開關**：自動語音朗讀開關目前僅存在於「快捷喊話彈窗」內；若使用者停留在「聊天室」分頁，無法一鍵查看或切換語音朗讀狀態。

#### 4.2 目標互動邏輯與介面規範
- **一鍵快捷喊話 (`#quick-shout-modal`)**：
  - 提供 6 大情境片語按鈕（加油衝刺、等我一下、補給站見、注意路況、準備折返、抽筋求助 SOS），點擊即刻：解鎖音訊 → 廣播喊話 → 顯示地圖氣泡 → 同步寫入近 1 小時聊天室動態（確定性 ID `shout_{id}` 零重複）→ 震動與 Toast 確認 → 關閉彈窗。
  - 若為指定隊友喊話，彈窗頂部明確顯示對象標籤（例：`喊話對象：阿豪` + 一鍵切回全隊），送出訊息自動帶上 `@阿豪` 脈絡（可選）。
- **自訂文字喊話與聊天室輸入**：
  - **快捷喊話自訂輸入 (`#input-custom-shout`)**：上限統一為 **50 字**（同步 `maxlength="50"` 與即時字數計數 `0 / 50`），支援 `Enter` 送出。
  - **聊天室訊息輸入 (`#chat-input`)**：上限 **200 字**（即時字數 `0 / 200`，達 180 字轉琥珀色警示），支援 `Enter`（非 IME 組字中）送出與 4 組快捷回覆晶片。
  - **空喊話／純空白阻擋**：`.trim()` 後為空字串時，阻擋送出、不寫入紀錄、不觸發語音與網路請求，並顯示 Warning Toast（「請輸入喊話內容」/「請先輸入訊息內容再送出」），維持輸入框聚焦。
- **近 1 小時紀錄快取 (`chat-controller.js`)**：
  - 保留 `CHAT_WINDOW_MS = 3,600,000 ms`（60 分鐘）滾動視窗，每 60 秒自動修剪過期訊息，並依房號隔離持久化至 `localStorage`（`runner_gps_chat_v1_{roomId}`）。
  - 剛入房若存在過去 1 小時隊伍紀錄，顯示脈絡橫幅（可關閉）；提供「全部 / 喊話動態」篩選切換；位於地圖頁收到他隊新訊息時累加未讀徽章（桌機分頁、手機分頁、地圖按鈕三處同步），切入聊天室立即歸零並捲動至底部。
- **自動語音朗讀開關與試聽 (`speech-service.js`)**：
  - 支援持久化狀態（`localStorage['runner_gps_tts_enabled']`，預設開啟）。
  - 點擊切換時即時同步快捷喊話彈窗與聊天室頂部狀態顯示（開啟綠／靜音灰 + `ic-volume-on` / `ic-volume-off`），並顯示 Toast。
  - 「試聽」按鈕呼叫 `speechService.primeAudio()` + `speechService.speak(...)`，即使在靜音或無麥克風/無語音包環境亦不拋出未捕獲錯誤（靜音時提示「目前為靜音狀態，請先開啟自動語音朗讀」或仍允許試聽並明確告知）。

#### 4.3 邊界條件清單
- 空字串 / 純空白（`"   "`）送出：兩處輸入框皆阻擋並彈出明確 Warning Toast，不增加訊息筆數。
- 超長文字輸入（>50 字於快捷喊話、>200 字於聊天室）：前端輸入限制＋邏輯層 `sanitizeMessageText` 雙重截斷，不破版（`break-words`）且不報錯。
- 超過 1 小時訊息（如 61 分鐘前）：載入 `localStorage` 或 `mock_squad_data.json` 時自動過濾，不顯示於列表且不計入近 1 小時則數。
- 喊話與聊天室雙軌去重：同一筆喊話只會出現 1 則，不可因本機樂觀寫入 + Firebase 回推產生雙胞胎訊息。
- XSS 測試字串（如 `<img src=x onerror=alert(1)>`）：以 `textContent` 安全渲染為純文字。

---

### 模組 5：戶外防誤觸與快取（關屏背景定位、口袋黑屏防誤觸、清除快取保留暱稱）

#### 5.1 既有程式碼現況與缺口
1. **口袋黑屏手機端雙擊喚醒易失靈**：`app.js` L483 僅綁定 `dblclick`，在 iOS Safari / Android 觸控螢幕上常延遲或失敗；且進入黑屏時未鎖定 `body` 滾動，也未在「第 1 下輕觸」給予微亮文字提示，跑者易誤以為當機。
2. **關屏背景定位開關競態（Race Condition）**：
   - `ui-controller.js` `init()` 與 `app.js` `startTracking()` 重複啟動且各自改狀態；
   - `toggleWakeLock()` 未對非同步 `requestWakeLock()` 與 `backgroundTrackingService.start()` 做序號/互斥鎖保護，快速連點開關可能讓先前的 Promise 晚回寫而導致 UI 狀態翻轉錯亂；
   - 重新開啟時未確保將 `onLocationPulse` 回呼傳入 `backgroundTrackingService.start()`。
3. **清除快取重整後缺少明確還原提示**：`clearAppCacheAndCookies()` 雖已正確備份並還原 `runner_gps_saved_nickname` / `avatar` / `color`，但重整回到頁面後沒有顯示「快取已清除，已保留您的暱稱『xxx』」確認訊息，使用者（與測試驗證）不易直觀感知暱稱已保留。

#### 5.2 目標互動邏輯與介面規範
- **關屏背景定位開關（桌機 `#btn-toggle-wakelock` / 手機 `#btn-toggle-wakelock-mobile` / 設定 `#btn-settings-toggle-wakelock`）**：
  - 建立單一狀態源與遞增序號 `wakelockOpSeq`：每次點擊先遞增序號並立即切換 `isWakelockActive` 與三處 UI（綠色啟動 / 紅色關閉 + `aria-pressed`），非同步操作回傳時若 `seq !== this.wakelockOpSeq` 則直接放棄舊結果，徹底消除連點競態。
  - 統一由單一啟動回呼注入 GPS 脈衝函式（`onLocationPulse`），避免重複啟動。
  - 若瀏覽器不支援 WakeLock API 或遭權限拒絕，仍維持背景保活狀態明確回報而不拋出 Console Error。
- **口袋黑屏防誤觸模式 (`#pocket-black-screen`)**：
  - 啟動：全螢幕純黑 `#000000` 覆蓋（`z-index: 9999`）、鎖定 `document.body.style.overflow = 'hidden'`、攔截底層點擊與滑動、顯示低亮度防燒屏提示（鎖頭 SVG + 「口袋省電與防誤觸中」+「連點兩下螢幕任意處喚醒」）。
  - 喚醒（雙軌相容）：
    1. 保留原生 `dblclick`（確保桌面滑鼠雙擊與自動化測試 100% 觸發）；
    2. 補強觸控雙點偵測（350–450ms 內連續兩次 `pointerup`/`touchend` 直接喚醒）；單次點擊時短暫亮起提示「再點一下螢幕喚醒」（1.2 秒後恢復低亮），防止單次口袋誤觸解鎖。
  - 喚醒後恢復 `body` 滾動並彈出「已解除口袋省電黑屏」Toast。
- **清除快取與 Cookie 並保留個人暱稱 (`#btn-clear-app-cache`)**：
  - 確認後依序執行：
    1. 備份 `runner_gps_saved_nickname`（若無則取 `selfRunner.name`）、`runner_gps_saved_avatar`、`runner_gps_saved_color`；
    2. 清除 `localStorage`、`sessionStorage`、所有同源 Cookies、CacheStorage 與註銷 Service Worker；
    3. 立即寫回備份的 3 個個人名片鍵值，並寫入一次性標記 `sessionStorage.setItem('runner_gps_just_cleared_cache', '1')`；
    4. 無快取導向重整（`?nocache=<ts>`）。
  - 重整載入完成後，若偵測到一次性標記即移除並彈出 Success Toast：「快取已清除，已保留個人暱稱『{暱稱}』」。

#### 5.3 邊界條件清單
- 1 秒內快速連點「關屏背景定位」開關 3–5 次：最終 UI 狀態（桌機、手機、設定三處）與實際 `isWakelockActive` 100% 一致，無競態翻轉。
- 口袋黑屏開啟時按單下：不解除黑屏、不穿透點擊底層地圖或按鈕，僅更新微提示；連點兩下（雙擊）立即解除並恢復滾動。
- 清除快取並重整：舊房號與舊聊天紀錄清空，但自訂暱稱、頭像與軌跡色 100% 完整保留。
- 清除快取當下點取消：不清空任何資料、不重整。

---

## 3. 給 `data-curator` 的 `mock_squad_data.json` 資料結構與邊界案例規格

請 `data-curator` 依總綱 #31 產出 `c:\Users\me392\OneDrive\桌面\RUNNER-GPS\mock_squad_data.json`（並用 `node -e "JSON.parse(...)"` 驗證合法）。為讓前端 `engineer` 與檢查員 `checker` 無縫對接上述 5 大模組，建議頂層結構與必備案例如下：

### 3.1 建議 JSON 頂層結構
```json
{
  "meta": {
    "version": "1.0.0",
    "generatedFor": "RUNNER-GPS",
    "description": "團跑即時地圖模擬小隊、聊天動態與邊界測試資料集",
    "maxSquadSize": 10,
    "chatWindowMinutes": 60
  },
  "defaultRoom": {
    "roomId": "RUN-888",
    "roomName": "大安河濱夜跑團",
    "hasPassword": false,
    "passwordHint": null,
    "captainId": "runner_captain_01",
    "mapCenter": { "lat": 25.033964, "lng": 121.564468, "zoom": 16 }
  },
  "protectedRoomCase": {
    "roomId": "SEC-520",
    "roomName": "周六全馬配速專班",
    "hasPassword": true,
    "validPassword": "RUN2026",
    "invalidPasswordSamples": ["", "123", "WRONG999", "中文密碼"],
    "expectedErrorMsg": "密碼錯誤，請重新確認小隊密碼"
  },
  "scenarios": {
    "multiRunner": {
      "label": "多跑友團跑（6 人含離線與低電量）",
      "selfRunnerId": "runner_captain_01",
      "runners": [ /* 6 筆完整跑友物件 */ ],
      "messages": [ /* 含近 1 小時 chat / shout 與 1 筆 >60 分鐘過期邊界訊息 */ ]
    },
    "soloBoundary": {
      "label": "單人 1/10 在線邊界",
      "selfRunnerId": "runner_solo_01",
      "runners": [ /* 僅 1 筆在線隊長 */ ],
      "messages": []
    }
  },
  "shoutEdgeCases": {
    "quickPresets": [ /* 對齊 6 大快捷片語 id/label/text/type */ ],
    "emptyInputs": ["", "   ", "\t\n"],
    "maxShoutLength": 50,
    "maxChatLength": 200,
    "overlongShoutSample": "...(超過 50 字測試字串)...",
    "overlongChatSample": "...(超過 200 字測試字串)...",
    "xssPayloadSamples": ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>"]
  }
}
```

### 3.2 模擬跑友欄位必填清單（每筆 `runner`）
| 欄位 | 型別 | 說明與多樣性覆蓋要求 |
| :--- | :--- | :--- |
| `id` | `string` | 唯一識別碼（如 `runner_captain_01`） |
| `name` | `string` | 暱稱（含一般中文名、20 字滿長度邊界名） |
| `avatar` | `string` | 合法頭像清單之一（`🏃‍♂️`, `🏃‍♀️`, `⚡`, `🐆`, `🚀`, `🔥`, `👟`, `🚴`, `🐯`, `🎯`） |
| `color` | `string` | 5 組專業軌跡色之一（`#FF5E1A`, `#22C55E`, `#F59E0B`, `#38BDF8`, `#F43F5E`） |
| `isCaptain` | `boolean` | 僅一位隊長為 `true`，其餘為 `false` |
| `isOnline` | `boolean` | 至少包含在線跑友與 1 位離線隊友（`false`） |
| `lat` / `lng` | `number` | 台北大安／河濱真實座標（分散在半徑 500m 內，便於驗證全隊視野與聚焦切換） |
| `speed` | `number` | m/s（覆蓋：間歇衝刺 `>= 3.8`、節奏快跑 `2.8~3.5`、輕鬆慢跑 `1.8~2.2`、靜止等紅燈 `0` 測試配速排序置底邊界！） |
| `paceDisplay` | `string` | 對應配速參考字串（如 `4'25"`、`--'--"`） |
| `speedKmh` | `number` | 對應時速 km/h（如 `13.7`、`0.0`） |
| `totalDistanceMeters` | `number` | 刻意讓「里程第一」與「配速/時速第一」不同人，方便肉眼驗證排行榜切換排序真的有變化！ |
| `battery` | `number` | 覆蓋高電量（`88`）、中電量（`45`）、低電量警示（`14`，觸發 `<= 20%` 紅色脈衝）與充電狀態或 `null` 未知 |
| `minutesAgoUpdated` | `number` | 距離現在的分鐘數（如 `0`, `1`, `2`, 離線者 `5`） |

### 3.3 模擬近 1 小時喊話與聊天紀錄要求（`messages`）
- 使用相對偏移欄位 `minutesAgo`（整數，方便前端載入時換算成 `Date.now() - minutesAgo * 60000`，確保無論何時測試都在「近 1 小時內」不會過期！）。
- 建議包含：
  - 4–6 筆 `minutesAgo` 介於 `2 ~ 45` 分鐘的正常 `chat` 與 `shout` 訊息（覆蓋不同隊友與隊長，驗證「全部 / 喊話動態」篩選與進房 1 小時歷史橫幅）。
  - 1 筆 `minutesAgo: 68`（超過 60 分鐘）的過期邊界訊息，驗證系統載入與修剪時自動過濾掉滿 1 小時的舊紀錄。

---

## 4. 全域跨模組安全與品質紅線（給 `engineer` 與 `checker`）

1. **零 `innerHTML` 防 XSS**：所有動態渲染（跑友卡片、InfoWindow、聊天氣泡、Toast、密碼錯誤提示、快捷對象標籤）一律使用 `createSafeElement` / `textContent` / `createSvgIcon`。
2. **視覺規範一致性**：依 `designer` 的 `design_system.md`（霧面炭黑 `#0B0C0E`/`#141619` + 單一安全競技橘 `#FF5E1A` + `tabular-nums` + 統一線形 SVG），嚴禁廉價霓虹漸層與裝飾性 Emoji。
3. **手機窄螢幕 (`375×812`) 零橫向溢位**：頂部列、雙頁籤、排行榜排序切換列、聊天室輸入區與所有彈窗在 375px 寬度下不得截斷核心按鈕或出現水平捲軸。
4. **SW 快取與語法驗證**：更新 `sw.js` `STATIC_PRECACHE`（納入 `./mock_squad_data.json`）並遞增 `CACHE_NAME` 與 `index.html` `?v=` 版本號；所有 `.js` 通過 `node --check`。
