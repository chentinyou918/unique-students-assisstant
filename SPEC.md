# 專案規格鎖定檔：FocusTerm（大學生專注學期與知識工作台）

## 1. 技術紅線（嚴格遵守）
- 前端：純原生 HTML5、CSS3、ES Modules JavaScript，直接部署於 GitHub Pages（嚴禁 React、Vue、Vite、Webpack、TypeScript 或任何需 npm build 的前端工具）。
- 後端：沿用現有 Firebase 專案（`pdff-5b936`），使用 Firebase Authentication（Google 登入）、Cloud Firestore、Firebase Cloud Functions（Node.js 20）。
- 資安：嚴禁在任何前端檔案寫死 Gemini API Key；所有 AI 呼叫統一經由單支 Cloud Function 驗證使用者 Firebase ID Token 後呼叫 Gemini API。
- 檔案職責分離：
  - `index.html`：主骨架（頂部智慧提醒列、左側可收合功能欄＋AI 投遞區、中間主工作與閱讀區）
  - `css/main.css`：整體排版、可收合側欄動畫、專注模式（Focus Mode）、卡片與 RWD（桌機與手機）
  - `js/service.js`：Firebase Auth、Firestore 四集合 CRUD、單支 Cloud Function 呼叫層
  - `js/engine.js`：純確定性計算引擎（緊急危險度排序、成績加權與期末反推、長期目標進度與停滯天數）
  - `js/ui.js`：四模組畫面渲染、AI 辨識確認面板、零干擾閱讀器
  - `js/app.js`：模組註冊表（`NAV_MODULES`）、全域狀態與事件綁定
  - `firestore.rules`：僅允許已登入使用者讀寫自己的 `users/{uid}/{document=**}`
  - `functions/index.js` 與 `functions/package.json`：單支 HTTPS Cloud Function `focusTermAI`

## 2. 版面配置與互動規格
1. **頂部智慧提醒列（可收合）**
   - 優先顯示危險度最高的未完成任務（由 `engine.js` 依剩餘天數與佔分權重計算，顯示倒數天數、科目與佔比）。
   - 若未來 3 天內無緊急任務（或點擊切換鈕），顯示「停滯最久的長期目標＋下一步動作」，可一鍵打卡推進或跳轉。
2. **左側可收合功能欄（模組化可擴充）**
   - 頂部附收合鈕（桌機收起後於左上角留展開鈕並記憶於 `localStorage`；寬度 < 768px 改為抽屜式選單）。
   - 透過 `NAV_MODULES` 陣列註冊 4 個功能頁，方便未來擴充：**任務排程**、**成績試算**、**知識儲存庫**、**長期目標**。
   - 側欄底部固定精巧 **AI 投遞箱**：支援直接拖曳 PDF（限制 6 MB 內），點擊則開啟輕量視窗可選擇 PDF、貼上純文字（課綱／公告／筆記），並附 **2 顆一鍵範例按鈕**（課綱公告範例、上課筆記範例）方便無檔案時立即測試。
   - 底部附 Google 登入／登出與帳號資訊。
3. **中間主工作與專注閱讀區**
   - 切換對應功能模組；AI 解析完成後先於中間顯示「AI 辨識確認面板」。
   - 點開任何知識筆記進入單欄寬留白閱讀視圖，右上角提供**「專注模式」**開關——開啟後同時隱藏左側欄與頂部提醒列，畫面只保留閱讀內容。

## 3. Firestore 扁平資料結構（皆位於 `users/{uid}/` 下）
- `courses/{courseId}`：`{ name, credits, gradingRules: [{ id, label, weight, score }] }`（`score` 未考時為 `null`）
- `tasks/{taskId}`：`{ title, courseName, dueDate: "YYYY-MM-DD", type: "exam"|"assignment"|"other", weightPercent, completed, linkedGoalId, note }`
- `notes/{noteId}`：`{ title, courseName, tags: [], summary, content, updatedAt }`
- `goals/{goalId}`：`{ title, targetDate: "YYYY-MM-DD", lastActionAt: "YYYY-MM-DD", milestones: [{ id, text, done }] }`

## 4. AI × 確定性程式分工
- **單支 Cloud Function `focusTermAI` 支援兩種模式：**
  1. `mode: "ingest"`：接收 `pdfBase64`（可選，以 Gemini 原生 `inlineData` 讀取 `application/pdf`）、`text`（可選）、`todayDate`、`existingCourses`、`existingGoals`，強制回傳 JSON：`{ courseName, tasks[], gradingRules[], knowledgeCards[], suggestedGoalId }`。優先歸類至現有科目，並僅於使用者於確認面板檢查、修改並點「確認入庫」後才寫入 Firestore。
  2. `mode: "breakdown_goal"`：接收使用者輸入的長期目標與目標日，拆解出 4～6 個具體可勾選里程碑 JSON，先呈現於確認表單供修改後再儲存。
- **確定性計算（`js/engine.js`，嚴禁交由 AI 算數）：**
  - 任務緊急度：即時計算剩餘天數，並依剩餘天數與 `weightPercent` 排序標示危急等級。
  - 成績試算：即時檢查該科配分總和是否等於 100%、計算目前累積加權分數，並提供目標總分滑桿（如 60 分及格 / 85 分衝 A）即時反推「剩餘未考項目平均至少需拿幾分」。
  - 目標追蹤：即時計算里程碑完成百分比與距 `lastActionAt` 的停滯天數；勾選里程碑或完成關聯任務時自動更新 `lastActionAt`。