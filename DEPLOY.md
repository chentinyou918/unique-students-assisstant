# FocusTerm 後端部署說明（Firebase Cloud Functions - Node.js 20）

本專案沿用並綁定既有 Firebase 專案 `pdff-5b936`（見 `.firebaserc` 與 `firebase.json`）。請在專案根目錄依序執行以下步驟完成部署。

---

## 1. 登入 Firebase 並確認綁定專案

```powershell
firebase login
firebase use pdff-5b936
```
> 提醒：請確認 Firebase Console (`pdff-5b936`) 已升級為 **Blaze（隨用隨付）** 方案，並已啟用 **Authentication（Google 登入）** 與 **Cloud Firestore**。若部署於 GitHub Pages，請將你的 GitHub Pages 網域（如 `<username>.github.io`）加入 Firebase Console -> Authentication -> Settings -> Authorized domains。

---

## 2. 安裝 Cloud Functions 相依套件

```powershell
cd functions
npm install
cd ..
```

---

## 3. 設定環境變數 `GEMINI_API_KEY`

`functions/index.js` 會從環境變數讀取 `GEMINI_API_KEY`，並已透過 `defineSecret('GEMINI_API_KEY')` 自動掛載 Firebase Secret Manager 金鑰至執行環境變數：

- **雲端部署（推薦，若先前已在 `pdff-5b936` 設定過則無須重設）**：
  ```powershell
  firebase functions:secrets:set GEMINI_API_KEY
  ```
- **本機 Emulator 測試**：可建立 `functions/.env`（已被 `.gitignore` 排除）填入 `GEMINI_API_KEY=你的金鑰`。注意：若已啟用 Secret Manager，正式 `firebase deploy` 時請勿在 `functions/.env` 重複定義同名變數，以免 CLI 報變數重疊錯誤。

---

## 4. 部署 Firestore 安全規則與 Cloud Function `focusTermAI`

於專案根目錄執行：

```powershell
firebase deploy --only firestore:rules,functions
```

> 若先前曾部署舊版 `generateDeck` 函式且不再使用，可依終端機提示清理或執行 `firebase functions:delete generateDeck --region us-central1`。

---

## 5. 確認前端 `FUNCTION_URL`

1. 部署完成後，終端機會顯示 `focusTermAI(us-central1)` 的 HTTPS 端點網址。
2. `js/service.js` 頂部的 `FUNCTION_URL` 已預設為：
   `https://us-central1-pdff-5b936.cloudfunctions.net/focusTermAI`
3. 若終端機輸出為 Cloud Run 格式網址（例如 `https://focustermai-xxxx-uc.a.run.app`），兩者皆可互通，或將其更新至 `js/service.js` 頂部的 `FUNCTION_URL` 即可。
