# W14 AI 技術檢核表：FocusTerm

- **專案名稱**：FocusTerm — 大學生專注學期與知識工作台
- **檢核基準**：根目錄 `SPEC.md`、`docs/W13_最終系統規格書.md`、`app-basic-testing-mentor` v1.4.0 內部 20 項基礎標準（`A1`–`E4`）及本機真實程式碼。
- **檢核狀態說明（依 `app-basic-testing-mentor` v1.4.0 規範）**：
  - AI 於第一階段針對本機真實原始碼、設定檔與安全規則進行唯讀審閱，判定結果記為 **`靜態符合`** 或 **`靜態不符`**（依規範，靜態符合不等同於瀏覽器端實測通過；涉及個人 Google OAuth 登入與線上畫面互動之項目，待學生完成 `W14_學生操作測試檢核表` 實測回報後再產出最終驗收報告）。

---

## AI 技術檢核清單（固定 9 欄）

| 編號 | 規格與基礎標準 | 學生案例 | 技術檢核項目 | 檢核方式 | 檢核結果 | 證據 | 待辦 | 重測紀錄 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T001 | SPEC §1–§4 / W13 FR-01~FR-09 / A1, A2, A3 | S001–S018 | 必要功能與四大模組完整性盤點 | 唯讀比對規格書與前端四模組程式碼 | 靜態符合 | `index.html`、`js/app.js`（`NAV_MODULES` 註冊 `tasks`、`grades`、`notes`、`goals`）、`js/ui.js`、`js/engine.js`、`js/service.js` 均已完整實作，無缺漏必要功能 | 待學生完成 S001–S018 實測驗證 | 無 |
| T002 | SPEC §1 / W13 §1.2, §6 / C6 | S003, S004 | 前端零 Gemini API Key 暴露資安檢核 | 全站前端檔案正規表達式掃描金鑰字串 | 靜態符合 | 掃描 `index.html`、`css/main.css`、`js/*.js`，僅 `js/service.js` 第 40–48 行含公開 Firebase Web Config（`projectId: "pdff-5b936"`），完全無任何 Gemini API Key 或私密金鑰 | 無 | 無 |
| T003 | W13 FR-01 / B1, C6, D3 | S002, S003, S018 | Google 登入驗證、未登入攔截與登出記憶體清理 | 唯讀檢閱 Auth 狀態流與登出重置邏輯 | 靜態符合 | `js/service.js`（`loginWithGoogle`、`logout`、`onAuthChange`）；`js/app.js`（`ensureLoggedInOrWarn` 攔截未登入寫入；`!user` 分支完整清空四大集合、`targetScoresMap`、`pendingIngestDraft`、`isFocusMode` 與開啟彈窗） | 待學生實測 S002、S003、S018 | 無 |
| T004 | SPEC §1, §3 / W13 §5.2 / C6 | S002, S015 | Firestore 安全性規則本人讀寫隔離 | 唯讀審閱 `firestore.rules` 存取條件 | 靜態符合 | `firestore.rules` 第 4–9 行限定 `match /users/{uid}` 及其底下 `match /{document=**}` 僅在 `request.auth != null && request.auth.uid == uid` 時允許讀寫，未授權或跨帳號存取一律拒絕 | 無（規則已部署至 `pdff-5b936`） | 已修正舊版規則路徑並重新部署通過 |
| T005 | SPEC §3 / W13 §5.1 / C1, C2, C3, C4, C5 | S005, S007, S008, S010, S013, S015 | Firestore 四大集合路徑一致性與防 `undefined` 正規化 | 唯讀檢閱 `js/service.js` 所有單筆與 `writeBatch` 路徑 | 靜態符合 | `js/service.js`（`resolveAuthenticatedUid` 強制採用 `auth.currentUser.uid`；所有 CRUD 與 `commitConfirmedIngestBatch` 皆嚴格寫於 `users/{uid}/(courses\|tasks\|notes\|goals)`；`ensureFirestoreSafeData` 遞迴將 `undefined` 轉 `null`、非有限數轉 `0`） | 待學生實測 S015 按 F5 驗證雲端持久化 | 無 |
| T006 | SPEC §1, §4 / W13 §6 / C6, D3 | S004, S013 | Node.js 22 Cloud Function 規格、CORS 與 ID Token 驗證 | 唯讀檢閱 `functions/package.json` 與 `functions/index.js` | 靜態符合 | `functions/package.json`（`engines.node: "22"`）；`functions/index.js`（單支 `exports.focusTermAI`，`region: "us-central1"`、`cors: true`、`timeoutSeconds: 120`、`memory: "512MiB"`，驗證 `Authorization: Bearer` ID Token 無效回 `401`，支援 6MB PDF Base64 並從後端環境變數／Secret Manager 讀金鑰） | 待學生實測 S004、S013 線上 AI 呼叫 | Node.js 20 已升級至 22 並清理舊殘留函式 |
| T007 | SPEC §4 / W13 §6 / A2, D2, D3 | S004, S013 | Gemini 跨等級模型備援、ListModels 動態探索與錯誤回報 | 唯讀檢閱 `functions/index.js` 與前端錯誤提示 | 靜態符合 | `functions/index.js`（透過 `ListModels` 動態探索並交錯排列 `flash-lite` / `flash` / `pro` 跨等級備援鏈，遇 `503`/`429` 於 `180ms` 內立即切換下一等級模型、遇 `404` 則 `0ms` 跳過，回傳實際嘗試模型與上游狀態碼）；`js/app.js`（彈窗內建常駐紅字錯誤橫幅，成功 `200` 強制關窗跳出預覽面板） | 待學生實測 S004、S013 驗證線上回應 | 已修復單一模型池 503 擁擠卡頓並完成部署 |
| T008 | SPEC §2, §4 / W13 FR-03, FR-04 / B2, C1, D2 | S004, S005, S006 | AI 人工確認入庫閘門與 PDF 6MB／重選防呆 | 唯讀檢閱檔案驗證、預覽草稿與批次入庫邏輯 | 靜態符合 | `js/service.js`（`validatePdfFile` 限制 `.pdf` 且 `≤ 6MB`）；`js/app.js`（`aiPdfFileInput` 選檔與報錯立即重置 `value = ''` 可重選同檔；AI 回傳僅存入 `state.pendingIngestDraft`，點 `#commitConfirmBatchBtn` 才執行 `writeBatch`）；`js/ui.js`（三陣列全空時顯示提醒橫幅不白屏） | 待學生實測 S004、S005、S006 | 無 |
| T009 | SPEC §4 / W13 FR-02, FR-05, FR-06, FR-08 / A1, D1, D2 | S007, S009, S010, S011, S014 | 確定性計算引擎與極端邊界值防呆（零 AI 算數） | 唯讀檢閱 `js/engine.js` 並執行 Node.js 邊界值斷言 | 靜態符合 | `js/engine.js`（`parseDateToUtcMs` 攔截 `2026-02-31` 等非法日曆日；`evaluateTaskUrgency` 計算逾期與權重危險度；`calculateCourseGradeSimulation` 於配分 `0%`、剩餘權重 `0%`、負分或超限分數皆無 `NaN`/`Infinity`；`evaluateGoalStatus` 空里程碑回 `0%`）；`js/app.js`（完成 `linkedGoalId` 任務自動更新目標 `lastActionAt`） | 待學生實測 S007、S010、S011、S014 | 無 |
| T010 | W13 FR-09 / B1, D3 | S003, S004, S005, S008, S010, S013 | 全站非同步按鈕防連點與 `try...finally` 狀態復原 | 唯讀檢閱 `js/app.js` 所有非同步事件處理器 | 靜態符合 | `js/app.js` 中登入／登出、AI 解析（含 `stopStages()` 計時器清理）、確認入庫、AI 拆解里程碑、表單儲存、刪除、頂部提醒完成／打卡、任務與里程碑勾選皆設 `disabled = true` 並於 `finally` 恢復可點 | 無 | 無 |
| T011 | SPEC §2 / W13 FR-07, §4.1~§4.3 / B1, B3, E1 | S012, S016 | 三套主題防閃爍、全站零綠色、XSS 跳脫與 700px 專注閱讀器 | 唯讀檢閱 `index.html`、`css/main.css` 與 `js/ui.js` | 靜態符合 | `index.html`（`<head>` inline script 預讀 `focusterm_theme` 防閃爍）；`css/main.css`（`paper`/`swiss`/`midnight` 三套變數、`.form-select option` 深夜高對比、全站色碼掃描零綠色、`.reader-wrapper` `max-width: 700px`、`.reader-body` `line-height: 1.75`、`body.focus-mode` 隱藏側欄與頂部列）；`js/ui.js`（`escapeHtml` 防 XSS） | 待學生實測 S012、S016 | 無 |
| T012 | SPEC §2 / W13 §4.4 / B3, B4 | S017 | 桌機側欄收合記憶與 `< 768px` 手機抽屜 RWD | 唯讀檢閱 `css/main.css` Media Queries 與 `js/app.js` | 靜態符合 | `css/main.css`（`@media (min-width: 768px)` 側欄收合與左上「功能欄」展開鈕、`@media (max-width: 860px)` 試算單欄化、`@media (max-width: 767px)` 顯示 `#mobileTopHeader` 並將側欄轉為 `276px` 滑出抽屜與 `#sidebarBackdrop` 遮罩）；`js/app.js`（專注模式自動關閉手機抽屜） | 待學生實測 S017 驗證手機寬度操作 | 無 |
| T013 | SPEC §1 / W13 §1.2, §6 / E2, E3, E4 | S001 | GitHub Pages 相對路徑部署與 Git 版控安全備份 | 檢閱資源引用路徑、`.gitignore` 與 Git 遠端同步紀錄 | 靜態符合 | `index.html` 使用 `./css/main.css`、`./js/app.js`，`js/*.js` 均使用 `./` 相對路徑；`.gitignore` 已排除 `functions/node_modules/`、`functions/.env`、`key.txt`；程式碼與 `README.md` 已推送至 `https://github.com/chentinyou918/unique-students-assisstant`（`main` 分支） | 待學生實測 S001 確認線上 GitHub Pages 網址載入正常 | 無 |

---

## 內部 20 項基礎標準（`A1`–`E4`）覆蓋追溯索引

| 基礎標準區間 | 覆蓋之學生操作案例 | 覆蓋之 AI 技術檢核編號 | 目前靜態檢閱結論 |
| :--- | :--- | :--- | :--- |
| **A1 – A3**（規格對齊與功能完整） | S001–S018 | T001, T007, T009 | 靜態符合（無缺漏必要功能） |
| **B1 – B4**（按鈕、表單、切頁、手機版） | S003–S010, S012, S013, S016–S018 | T003, T008, T010, T011, T012 | 靜態符合（待瀏覽器與手機寬度實測） |
| **C1 – C6**（新增、查詢、修改、刪除、重整留存、權限） | S002, S003, S005, S007, S008, S010, S013–S015, S018 | T002, T003, T004, T005, T006, T008 | 靜態符合（Firestore 規則與 `users/{uid}` 隔離已驗證） |
| **D1 – D3**（空白提示、錯誤處理、失敗不誤報成功） | S002, S006, S007, S011 | T003, T006, T007, T008, T009, T010 | 靜態符合（含 `try...finally` 與極端值防呆） |
| **E1 – E4**（自主完成、展示網址、核心流程、穩定備份） | S001, S003–S005, S010, S012, S013, S015 | T001, T011, T013 | 靜態符合（已備份推送至 GitHub `main`） |
