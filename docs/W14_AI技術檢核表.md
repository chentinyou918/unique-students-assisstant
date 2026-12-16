# W14 AI 技術檢核表：FocusTerm

- **專案名稱**：FocusTerm — 大學生專注學期與知識工作台
- **檢核基準**：根目錄 `SPEC.md`、`docs/W13_最終系統規格書.md`、`app-basic-testing-mentor` v1.4.0 內部 20 項基礎標準（`A1`–`E4`）及本機真實程式碼逐行核對。
- **檢核狀態說明（依 `app-basic-testing-mentor` v1.4.0 規範）**：
  - AI 針對本機真實原始碼、設定檔與安全規則進行唯讀審閱與語法檢查，判定結果記為 **`靜態符合`** 或 **`靜態不符`**（靜態符合不等同於瀏覽器線上端到端通過；涉及雲端 AI 線上回應之 `S004`、`S013` 目前處於「修復後待複測」狀態）。

---

## AI 技術檢核清單（固定 9 欄）

| 編號 | 規格與基礎標準 | 學生案例 | 技術檢核項目 | 檢核方式 | 檢核結果 | 證據 | 待辦 | 重測紀錄 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T001 | SPEC §1–§4 / W13 FR-01~FR-09 / A1, A2, A3 | S001–S018 | 必要功能與四大模組完整性盤點 | 逐行核對 `index.html`、`js/app.js`、`js/ui.js`、`js/engine.js`、`js/service.js` | 靜態符合 | `js/app.js` 宣告 `NAV_MODULES`（`tasks`、`grades`、`notes`、`goals`）；`js/ui.js` 實作 `renderTasksModule`、`renderGradesModule`、`renderNotesModule`、`renderGoalsModule`、`renderTopAlertBar`、`renderAiConfirmPanel`，四大模組與確定性引擎均已實作。 | 待學生完成 `S004`、`S013` 線上複測 | 無 |
| T002 | SPEC §1 / W13 §1.2, §6 / C6 | S003, S004 | 前端零 Gemini API Key 暴露資安檢核 | 掃描 `index.html`、`css/main.css`、`js/*.js` 及 `.gitignore` | 靜態符合 | `js/service.js` 僅含公開 Firebase Web Config（`FIREBASE_CONFIG`，`projectId: "pdff-5b936"`）與 `FUNCTION_URL`；全前端零 Gemini API Key；`.gitignore` 已排除 `functions/node_modules/`、`functions/.env`、`functions/.env.*`、`key.txt`、`*.key`。 | 無 | 無 |
| T003 | W13 FR-01 / B1, C6, D3 | S002, S003, S018 | Google 登入驗證、未登入攔截與登出記憶體清理 | 檢閱 `js/service.js` Auth 函式與 `js/app.js` `!user` 狀態重置 | 靜態符合 | `js/service.js` 實作 `onAuthChange`、`loginWithGoogle`、`logout`、`translateAuthError`；`js/app.js` 以 `ensureLoggedInOrWarn()` 攔截未登入寫入，並於登出清空四大集合、`pendingIngestDraft`、`targetScoresMap`、`isFocusMode` 與開啟彈窗。 | 觀察到 Chrome Google 登入彈窗之 COOP 警告（屬非阻斷性瀏覽器行為） | 無 |
| T004 | SPEC §1, §3 / W13 §5.2 / C6 | S002, S015 | Firestore 安全性規則本人讀寫隔離 | 核對 `firestore.rules` 並確認已部署至 `pdff-5b936` | 靜態符合 | `firestore.rules` 第 3–9 行規定 `match /users/{uid}` 與 `match /{document=**}` 僅於 `request.auth != null && request.auth.uid == uid` 時允許 `read, write`，確保跨帳號與未登入存取皆遭拒絕。 | 無（規則已部署至 `pdff-5b936`） | 初測遇權限不足，已覆寫規則支援子集合並部署成功 |
| T005 | SPEC §3 / W13 §5.1 / C1–C5 | S005, S007, S008, S010, S013, S015 | Firestore 四大集合路徑一致性與防 `undefined` 正規化 | 逐行核對 `js/service.js` 所有 CRUD 與 `writeBatch` | 靜態符合 | `js/service.js` 使用 `resolveAuthenticatedUid()` 強制驗證並採用 `auth.currentUser.uid`、`executeWriteWithTokenRetry()` 遇權限異常重刷 Token；`commitConfirmedIngestBatch()` 與所有 CRUD 皆寫入 `users/{uid}/(courses\|tasks\|notes\|goals)`；`ensureFirestoreSafeData()` 與 `sanitizeCourseDoc`/`TaskDoc`/`NoteDoc`/`GoalDoc` 清理 `undefined`、`NaN` 與 `Infinity`。 | 完整串接 S004→S005 待 S004 複測同步驗證 | 初測曾因缺失防呆與舊規則導致重整遺失，已修復並驗證 `S005`/`S015` 通過 |
| T006 | SPEC §1, §4 / W13 §6 / C6, D3 | S004, S013 | Node.js 22 Cloud Function 規格、CORS 與 ID Token 驗證 | 檢閱 `functions/package.json`、`functions/index.js` 與 `firebase functions:list` | 靜態符合 | `functions/package.json` 設定 `engines.node: "22"`；`functions/index.js` 匯出單支 `focusTermAI`（`region: 'us-central1'`、`cors: true`、`timeoutSeconds: 120`、`memory: '512MiB'`、`secrets: [geminiApiKeySecret]`），驗證 `Authorization: Bearer` ID Token，無效回 `401`，支援 `ingest` 與 `breakdown_goal`。 | 待重新部署最新 `functions/index.js`（45s 逾時與註解同步）並完成 `S004`/`S013` 線上複測 | 已從 Node 20 升級至 Node 22 並刪除舊殘留 `generateDeck` 函式 |
| T007 | SPEC §4 / W13 §6 / A2, D2, D3 | S004, S013 | Gemini 跨等級模型備援、`ListModels` 動態探索與錯誤回報 | 檢閱 `functions/index.js`、`js/service.js`、`js/app.js` 與 Cloud Function 日誌 | 靜態符合 | `functions/index.js` 使用 `STATIC_FALLBACK_MODELS` 搭配 `resolveMultiTierModelChain()`（呼叫 `ListModels` 交錯排列 `flash-lite`/`flash`/`pro`），`callGeminiWithFallback()` 遇 `503`/`429` 以 `FAST_FAILOVER_DELAY_MS = 180` 切換、`404` 清快取即跳過，`PER_MODEL_TIMEOUT_MS = 45000`，`invokeSingleGeminiCall()` 使用標準 `generationConfig`（`DEFAULT_MAX_OUTPUT_TOKENS = 2048`、`DEFAULT_TEMPERATURE = 0.3`，移除 `thinkingConfig`）；`js/service.js` `invokeFocusTermFunction` 網路失敗附加 `httpStatus = 503`；`js/app.js` 於 `#aiModalErrorBanner` / `#gmAiErrorBanner` 顯示常駐紅字錯誤。 | 待部署並由學生複測 `S004`、`S013` 線上結果 | 初測遭遇找不到 `gemini-2.0-flash` 等模型與高峰 503（日誌顯示部分成功耗時 33.6s–56.2s），已調升單模型逾時至 `45000ms` 並確保強制開啟與捲動預覽區 |
| T008 | SPEC §2, §4 / W13 FR-03, FR-04 / B2, C1, D2 | S004, S005, S006 | AI 人工確認入庫閘門與 PDF 6MB／重選防呆 | 檢閱 `js/service.js`、`js/app.js` 與 `js/ui.js` | 靜態符合 | `js/service.js` `validatePdfFile()` 限制副檔名／MIME 為 PDF 且上限 `MAX_PDF_SIZE_BYTES = 6MB`；`js/app.js` 選檔失敗即清空 `aiPdfFileInput.value = ''`，`executeAiIngest()` 將 AI 回傳清洗為 `state.pendingIngestDraft` 而不直接寫庫，並以 `requestAnimationFrame` 展開及捲動 `#aiConfirmSection`；`js/ui.js` `renderAiConfirmPanel()` 在三陣列全空時仍可安全顯示提示不白屏。 | 待與 `S004` 一併線上複測 | 已強化成功 `200` 關閉彈窗與自動捲動預覽區邏輯 |
| T009 | SPEC §4 / W13 FR-02, FR-05, FR-06, FR-08 / A1, D1, D2 | S007, S009, S010, S011, S014 | 確定性計算引擎與極端邊界值防呆（零 AI 算數） | 逐行核對 `js/engine.js` 數學與日期函式 | 靜態符合 | `js/engine.js` 實作 `getTodayDateStr`、`parseDateToUtcMs`（阻擋無效日期如 `02-31`）、`calcDaysBetween`、`evaluateTaskUrgency`、`evaluateGoalStatus`（空里程碑回傳 `0%`、`lastActionAt` 缺漏不出現 `NaN`）、`resolveTopSmartAlert`、`calculateCourseGradeSimulation`（配分 `0%`、剩餘權重 `0%`、負分或超限分數皆安全不出現 `NaN`/`Infinity`）。 | 無 | 無 |
| T010 | W13 FR-09 / B1, D3 | S003, S004, S005, S008, S010, S013 | 全站非同步按鈕防連點與 `try...finally` 狀態復原 | 檢閱 `js/app.js` 所有非同步點擊處理器 | 靜態符合 | `js/app.js` 中 `executeAiIngest`（含 `startStagedProgress` 與 `finally` 呼叫 `stopStages()` 並恢復 `triggerBtn.disabled = false`）、`#gmAiBreakdownBtn`（`finally` 呼叫 `stopGoalStages()` 並恢復 `aiBtn.disabled = false`）、批次入庫、手動儲存與刪除皆使用 `try...finally` 解除停用狀態。 | 無 | 無 |
| T011 | SPEC §2 / W13 FR-07, §4.1~§4.3 / B1, B3, E1 | S012, S016 | 三套主題防閃爍、全站零綠色、XSS 跳脫與 700px 專注閱讀器 | 檢閱 `index.html`、`css/main.css` 與 `js/ui.js` | 靜態符合 | `index.html` `<head>` 內嵌同步腳本預讀 `localStorage.getItem('focusterm_theme')`；`css/main.css` 定義 `paper` / `swiss` / `midnight` 三套變數與語意色（珊瑚紅 `#DC2626`、琥珀橘 `#D97706`、靛藍 `#3B5BDB`），全站零綠色，`.reader-wrapper` 最大寬度 `700px`、`.reader-body` 行高 `1.75`；`js/ui.js` 使用 `escapeHtml()` 跳脫動態字串並以 `formatReadableNoteContent()` 排版。 | 無 | 已修正深夜模式表單下拉選單文字對比度 |
| T012 | SPEC §2 / W13 §4.4 / B3, B4 | S017 | 桌機側欄收合記憶與 `< 768px` 手機抽屜 RWD | 檢閱 `index.html`、`css/main.css` 與 `js/app.js` | 靜態符合 | `index.html` 設有 `#desktopSidebarExpandBtn`、`#sidebarBackdrop`、`#appSidebar`；`css/main.css` 於 `< 768px` 切換手機頂部欄與左側滑出抽屜並於 `860px` 單欄化成績試算；`js/app.js` 記憶收合狀態並於專注模式自動關閉手機抽屜與隱藏側欄。 | 無 | 無 |
| T013 | SPEC §1 / W13 §1.2, §6 / E2, E3, E4 | S001 | GitHub Pages 相對路徑部署與 Git 版控安全備份 | 檢閱 `index.html`、`js/*.js` 引用路徑、`.gitignore` 與遠端倉庫 | 靜態符合 | 全站均使用 `./` 相對路徑（`./css/main.css`、`./js/app.js`、`./service.js`、`./engine.js`、`./ui.js`）；`.gitignore` 排除敏感與依賴目錄；程式碼與 `README.md` 同步於 `https://github.com/chentinyou918/unique-students-assisstant.git`。 | 完成本次修正後需執行 `git push` 更新遠端 | 無 |

---

## 非阻斷性觀察事項

1. **Firebase Cloud Functions 舊測試函式歷史說明**：專案初期部署測試階段，Firebase 專案內曾同時保留舊專案殘留函式 `generateDeck (us-central1)`（當時選擇保留而不刪除，不影響 `focusTermAI` 運作）；後續進行函式清理後，目前 `firebase functions:list` 僅存單支 `focusTermAI (v2, https, us-central1, 512MiB, nodejs22)`。
2. **Google 登入彈窗瀏覽器 COOP Console 警告**：於瀏覽器點擊 Google 登入開啟 OAuth 彈窗時，Chrome Console 可能輸出 `Cross-Origin-Opener-Policy policy would block the window.closed call` 警告訊息；此為 Chrome 跨來源隔離機制與 Firebase `signInWithPopup` 互動時的正常現象，不阻斷使用者完成登入授權與取得 ID Token。

---

## 內部 20 項基礎標準（`A1`–`E4`）覆蓋追溯索引

| 基礎標準區間 | 覆蓋之學生操作案例 | 覆蓋之 AI 技術檢核編號 | 目前靜態檢閱與實測狀態 |
| :--- | :--- | :--- | :--- |
| **A1 – A3**（規格對齊與功能完整） | S001–S018 | T001, T007, T009 | 靜態符合；核心 AI 操作 `S004`、`S013` 為「修復後待複測」 |
| **B1 – B4**（按鈕、表單、切頁、手機版） | S003–S010, S012, S013, S016–S018 | T003, T008, T010, T011, T012 | 靜態符合；非 AI 操作已通過，`S004`、`S013` 待複測 |
| **C1 – C6**（新增、查詢、修改、刪除、重整留存、權限） | S002, S003, S005, S007, S008, S010, S013–S015, S018 | T002, T003, T004, T005, T006, T008 | 靜態符合；Firestore 規則與持久化已於 `S005`/`S015` 實測通過 |
| **D1 – D3**（空白提示、錯誤處理、失敗不誤報成功） | S002, S006, S007, S011 | T003, T006, T007, T008, T009, T010 | 靜態符合；極端值與紅字錯誤橫幅已就緒，AI 503 處理待複測 |
| **E1 – E4**（自主完成、展示網址、核心流程、穩定備份） | S001, S003–S005, S010, S012, S013, S015 | T001, T011, T013 | 靜態符合；`S004`、`S013` 完成複測前整體暫判 `NOT_READY` |
