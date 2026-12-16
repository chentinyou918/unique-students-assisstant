/**
 * js/service.js
 * FocusTerm 資料與 AI 存取服務層（Firebase Auth + Cloud Firestore 四集合 CRUD + 單支 Cloud Function focusTermAI）
 *
 * 資安紅線：
 * 1. FIREBASE_CONFIG 為既有 pdff-5b936 專案公開識別設定，嚴禁在前端寫入任何 Gemini API Key。
 * 2. 所有 AI 推論統一攜帶 Firebase Auth ID Token 呼叫後端 Cloud Function `focusTermAI`。
 */

import {
  initializeApp,
  getApps,
  getApp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';

import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

import { getTodayDateStr } from './engine.js';

/* ==========================================================================
   0. Firebase Web Config（保留既有 pdff-5b936 設定值）與 Cloud Function 端點
   ========================================================================== */

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDFCZk76kJI_YixhqUljmplQtK_WD2U4wg",
  authDomain: "pdff-5b936.firebaseapp.com",
  projectId: "pdff-5b936",
  storageBucket: "pdff-5b936.firebasestorage.app",
  messagingSenderId: "113668879827",
  appId: "1:113668879827:web:704ceaea28f8e50b8b6b26",
  measurementId: "G-N7YJ6ZYVWL"
};

export const FUNCTION_URL = 'https://us-central1-pdff-5b936.cloudfunctions.net/focusTermAI';

export const MAX_PDF_SIZE_BYTES = 6 * 1024 * 1024; // 6 MB

/* ==========================================================================
   Firebase 實例初始化
   ========================================================================== */

let firebaseApp = null;
let firebaseAuth = null;
let firestoreDb = null;

function getFirebaseInstances() {
  if (!firebaseApp) {
    firebaseApp = getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
    firebaseAuth = getAuth(firebaseApp);
    firestoreDb = getFirestore(firebaseApp);
  }
  return {
    app: firebaseApp,
    auth: firebaseAuth,
    db: firestoreDb
  };
}

async function waitForAuthReady(auth) {
  if (auth && typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
}

function mapFirebaseUser(fbUser) {
  if (!fbUser) return null;
  return {
    uid: fbUser.uid,
    displayName: fbUser.displayName || fbUser.email || 'Google 使用者',
    email: fbUser.email || '',
    photoURL: fbUser.photoURL || ''
  };
}

// 預先初始化以加速頁面重整登入態還原
try {
  getFirebaseInstances();
} catch (err) {
  console.warn('[FocusTerm] Firebase 初始化警示:', err);
}

/* ==========================================================================
   1. Firebase Authentication（Google 登入／登出／狀態監聽）
   ========================================================================== */

export function onAuthChange(cb) {
  const { auth } = getFirebaseInstances();
  return onAuthStateChanged(auth, async (fbUser) => {
    if (fbUser) {
      try {
        await fbUser.getIdToken();
      } catch (tokenErr) {
        console.warn('[FocusTerm] 取得 ID Token 警示:', tokenErr);
      }
    }
    cb(mapFirebaseUser(fbUser));
  });
}

export async function loginWithGoogle() {
  const { auth } = getFirebaseInstances();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const credential = await signInWithPopup(auth, provider);
    return mapFirebaseUser(credential.user);
  } catch (err) {
    throw new Error(translateAuthError(err));
  }
}

export async function logout() {
  const { auth } = getFirebaseInstances();
  await signOut(auth);
}

function translateAuthError(err) {
  const code = String(err?.code || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return '已取消 Google 登入視窗。';
  }
  if (code === 'auth/popup-blocked') {
    return '瀏覽器攔截了登入彈跳視窗，請允許本網站開啟彈跳視窗後重試。';
  }
  if (code === 'auth/unauthorized-domain') {
    return '目前網域尚未加入 Firebase Authentication 授權清單，請至 Firebase Console 新增此網域。';
  }
  if (code === 'auth/network-request-failed') {
    return '網路連線異常，無法完成 Google 登入。';
  }
  return err?.message || 'Google 登入失敗，請稍後再試。';
}

/* ==========================================================================
   2. Cloud Firestore 四大集合讀取與 CRUD（皆位於 users/{uid}/ 下）
      - courses/{courseId}
      - tasks/{taskId}
      - notes/{noteId}
      - goals/{goalId}
   ========================================================================== */

async function fetchCollectionDocsWithRetry(uid, subcollectionName) {
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  const colRef = collection(db, 'users', authedUid, subcollectionName);
  try {
    return await getDocs(colRef);
  } catch (err) {
    if (String(err?.code || '') === 'permission-denied' && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await new Promise((r) => setTimeout(r, 250));
      return await getDocs(colRef);
    }
    throw err;
  }
}

async function resolveAuthenticatedUid(auth, passedUid) {
  await waitForAuthReady(auth);
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.uid) {
    requireUid('');
  }
  if (passedUid && String(passedUid).trim() && String(passedUid).trim() !== currentUser.uid) {
    console.warn('[FocusTerm] 傳入 uid 與 auth.currentUser.uid 不一致，自動採用 auth.currentUser.uid');
  }
  return currentUser.uid;
}

async function executeWriteWithTokenRetry(auth, writeFn) {
  try {
    return await writeFn();
  } catch (err) {
    if (String(err?.code || '') === 'permission-denied' && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await new Promise((r) => setTimeout(r, 250));
      return await writeFn();
    }
    throw err;
  }
}

/**
 * 一次平行載入該使用者的四個集合資料
 * @param {string} uid
 */
export async function loadAllWorkspaceData(uid) {
  if (!uid) {
    return { courses: [], tasks: [], notes: [], goals: [] };
  }

  try {
    const [coursesSnap, tasksSnap, notesSnap, goalsSnap] = await Promise.all([
      fetchCollectionDocsWithRetry(uid, 'courses'),
      fetchCollectionDocsWithRetry(uid, 'tasks'),
      fetchCollectionDocsWithRetry(uid, 'notes'),
      fetchCollectionDocsWithRetry(uid, 'goals')
    ]);

    const courses = coursesSnap.docs
      .map((d) => ({ id: d.id, ...sanitizeCourseDoc(d.data()) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));

    const tasks = tasksSnap.docs.map((d) => ({
      id: d.id,
      ...sanitizeTaskDoc(d.data())
    }));

    const notes = notesSnap.docs
      .map((d) => ({ id: d.id, ...sanitizeNoteDoc(d.data()) }))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

    const goals = goalsSnap.docs.map((d) => ({
      id: d.id,
      ...sanitizeGoalDoc(d.data())
    }));

    return { courses, tasks, notes, goals };
  } catch (err) {
    console.error('[FocusTerm] loadAllWorkspaceData failed:', err);
    throw new Error(translateFirestoreError(err, '載入雲端學期資料失敗'));
  }
}

/* ---------- Courses CRUD ---------- */

export async function saveCourse(uid, course) {
  requireUid(uid);
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  const colRef = collection(db, 'users', authedUid, 'courses');
  const existingId = cleanId(course?.id);
  const docRef = existingId ? doc(db, 'users', authedUid, 'courses', existingId) : doc(colRef);
  const cleanDoc = sanitizeCourseDoc(course);

  try {
    await executeWriteWithTokenRetry(auth, () => setDoc(docRef, cleanDoc));
    return { id: docRef.id, ...cleanDoc };
  } catch (err) {
    throw new Error(translateFirestoreError(err, '儲存科目配分失敗'));
  }
}

export async function deleteCourse(uid, courseId) {
  if (!uid || !courseId) return;
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  try {
    await executeWriteWithTokenRetry(auth, () =>
      deleteDoc(doc(db, 'users', authedUid, 'courses', String(courseId)))
    );
  } catch (err) {
    throw new Error(translateFirestoreError(err, '刪除科目失敗'));
  }
}

/* ---------- Tasks CRUD ---------- */

export async function saveTask(uid, task) {
  requireUid(uid);
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  const colRef = collection(db, 'users', authedUid, 'tasks');
  const existingId = cleanId(task?.id);
  const docRef = existingId ? doc(db, 'users', authedUid, 'tasks', existingId) : doc(colRef);
  const cleanDoc = sanitizeTaskDoc(task);

  try {
    await executeWriteWithTokenRetry(auth, () => setDoc(docRef, cleanDoc));
    return { id: docRef.id, ...cleanDoc };
  } catch (err) {
    throw new Error(translateFirestoreError(err, '儲存任務失敗'));
  }
}

export async function deleteTask(uid, taskId) {
  if (!uid || !taskId) return;
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  try {
    await executeWriteWithTokenRetry(auth, () =>
      deleteDoc(doc(db, 'users', authedUid, 'tasks', String(taskId)))
    );
  } catch (err) {
    throw new Error(translateFirestoreError(err, '刪除任務失敗'));
  }
}

/* ---------- Notes CRUD ---------- */

export async function saveNote(uid, note) {
  requireUid(uid);
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  const colRef = collection(db, 'users', authedUid, 'notes');
  const existingId = cleanId(note?.id);
  const docRef = existingId ? doc(db, 'users', authedUid, 'notes', existingId) : doc(colRef);
  const cleanDoc = sanitizeNoteDoc({
    ...note,
    updatedAt: new Date().toISOString()
  });

  try {
    await executeWriteWithTokenRetry(auth, () => setDoc(docRef, cleanDoc));
    return { id: docRef.id, ...cleanDoc };
  } catch (err) {
    throw new Error(translateFirestoreError(err, '儲存知識筆記失敗'));
  }
}

export async function deleteNote(uid, noteId) {
  if (!uid || !noteId) return;
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  try {
    await executeWriteWithTokenRetry(auth, () =>
      deleteDoc(doc(db, 'users', authedUid, 'notes', String(noteId)))
    );
  } catch (err) {
    throw new Error(translateFirestoreError(err, '刪除知識筆記失敗'));
  }
}

/* ---------- Goals CRUD ---------- */

export async function saveGoal(uid, goal) {
  requireUid(uid);
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  const colRef = collection(db, 'users', authedUid, 'goals');
  const existingId = cleanId(goal?.id);
  const docRef = existingId ? doc(db, 'users', authedUid, 'goals', existingId) : doc(colRef);
  const cleanDoc = sanitizeGoalDoc(goal);

  try {
    await executeWriteWithTokenRetry(auth, () => setDoc(docRef, cleanDoc));
    return { id: docRef.id, ...cleanDoc };
  } catch (err) {
    throw new Error(translateFirestoreError(err, '儲存長期目標失敗'));
  }
}

export async function deleteGoal(uid, goalId) {
  if (!uid || !goalId) return;
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  try {
    await executeWriteWithTokenRetry(auth, () =>
      deleteDoc(doc(db, 'users', authedUid, 'goals', String(goalId)))
    );
  } catch (err) {
    throw new Error(translateFirestoreError(err, '刪除長期目標失敗'));
  }
}

/* ==========================================================================
   3. AI 辨識確認後批次寫入 Firestore（writeBatch）
   ========================================================================== */

/**
 * 將使用者於「確認入庫面板」勾選並修改後的任務、科目配分與知識筆記一次批次寫入 Firestore
 */
export async function commitConfirmedIngestBatch(
  uid,
  {
    courseName,
    linkedGoalId = '',
    existingCourses = [],
    importGradingRules = false,
    gradingRules = [],
    tasks = [],
    knowledgeCards = []
  }
) {
  requireUid(uid);
  const { auth, db } = getFirebaseInstances();
  const authedUid = await resolveAuthenticatedUid(auth, uid);

  const cleanCourseName = String(courseName || '').trim() || '未分類科目';

  const buildAndCommitBatch = async () => {
    const batch = writeBatch(db);
    let upsertedCourse = null;
    const matchedCourse = existingCourses.find(
      (c) => String(c.name || '').trim().toLowerCase() === cleanCourseName.toLowerCase()
    );

    if (importGradingRules && gradingRules.length > 0) {
      if (matchedCourse) {
        const prevScoreByLabel = new Map();
        for (const r of matchedCourse.gradingRules || []) {
          if (r.score !== null && r.score !== undefined) {
            prevScoreByLabel.set(String(r.label || '').trim().toLowerCase(), r.score);
          }
        }

        const mergedRules = gradingRules.map((r, idx) => {
          const key = String(r.label || '').trim().toLowerCase();
          const preservedScore = prevScoreByLabel.has(key) ? prevScoreByLabel.get(key) : null;
          return {
            id: r.id || `rule_${Date.now()}_${idx + 1}`,
            label: String(r.label || '').trim() || `項目 ${idx + 1}`,
            weight: clampNum(r.weight, 0, 100, 0),
            score: preservedScore
          };
        });

        const updatedCourseDoc = sanitizeCourseDoc({
          ...matchedCourse,
          name: matchedCourse.name,
          gradingRules: mergedRules
        });
        const courseRef = doc(db, 'users', authedUid, 'courses', matchedCourse.id);
        batch.set(courseRef, updatedCourseDoc);
        upsertedCourse = { id: matchedCourse.id, ...updatedCourseDoc };
      } else {
        const newCourseRef = doc(collection(db, 'users', authedUid, 'courses'));
        const newCourseDoc = sanitizeCourseDoc({
          name: cleanCourseName,
          credits: 3,
          gradingRules
        });
        batch.set(newCourseRef, newCourseDoc);
        upsertedCourse = { id: newCourseRef.id, ...newCourseDoc };
      }
    } else if (!matchedCourse && cleanCourseName !== '未分類科目' && (tasks.length > 0 || knowledgeCards.length > 0)) {
      const newCourseRef = doc(collection(db, 'users', authedUid, 'courses'));
      const newCourseDoc = sanitizeCourseDoc({
        name: cleanCourseName,
        credits: 3,
        gradingRules: []
      });
      batch.set(newCourseRef, newCourseDoc);
      upsertedCourse = { id: newCourseRef.id, ...newCourseDoc };
    }

    const createdTasks = [];
    for (const t of tasks) {
      const taskRef = doc(collection(db, 'users', authedUid, 'tasks'));
      const cleanTask = sanitizeTaskDoc({
        ...t,
        courseName: cleanCourseName,
        completed: false,
        linkedGoalId: linkedGoalId || ''
      });
      batch.set(taskRef, cleanTask);
      createdTasks.push({ id: taskRef.id, ...cleanTask });
    }

    const nowIso = new Date().toISOString();
    const createdNotes = [];
    for (const card of knowledgeCards) {
      const noteRef = doc(collection(db, 'users', authedUid, 'notes'));
      const cleanNote = sanitizeNoteDoc({
        ...card,
        courseName: cleanCourseName,
        updatedAt: nowIso
      });
      batch.set(noteRef, cleanNote);
      createdNotes.push({ id: noteRef.id, ...cleanNote });
    }

    await batch.commit();
    return {
      upsertedCourse,
      createdTasks,
      createdNotes
    };
  };

  try {
    return await executeWriteWithTokenRetry(auth, buildAndCommitBatch);
  } catch (err) {
    console.error('[FocusTerm] commitConfirmedIngestBatch failed:', err);
    throw new Error(translateFirestoreError(err, '批次寫入雲端資料庫失敗'));
  }
}

/* ==========================================================================
   4. 單支 Cloud Function 呼叫層：focusTermAI（ingest / breakdown_goal）
   ========================================================================== */

async function invokeFocusTermFunction(requestPayload) {
  const { auth } = getFirebaseInstances();
  await waitForAuthReady(auth);

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('請先點擊左下角「Google 帳號登入」完成身分驗證後，再使用 AI 智慧解析功能。');
  }

  const idToken = await currentUser.getIdToken();

  let response;
  try {
    response = await fetch(FUNCTION_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify(requestPayload)
    });
  } catch {
    const netErr = new Error(
      'AI 服務暫時忙碌或網路連線中斷 (503)，無法連線至 focusTermAI，請稍後再按一次重試。'
    );
    netErr.httpStatus = 503;
    throw netErr;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    let errMessage = data?.error || `AI 服務呼叫失敗（HTTP ${response.status}），請稍後再試。`;
    if (response.status === 401) {
      errMessage = data?.error || '登入憑證已過期（401），請重新登入 Google 帳號後再試。';
    } else if (response.status === 413) {
      errMessage = data?.error || '上傳的 PDF 超過 6 MB 限制，請選擇較小的檔案。';
    } else if (response.status === 503 || response.status === 429) {
      errMessage =
        data?.error || `AI 服務暫時忙碌 (${response.status})，請再按一次重試。`;
    }
    const err = new Error(errMessage);
    err.httpStatus = response.status;
    throw err;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('雲端 AI 回傳格式異常，請再試一次。');
  }

  return data;
}

/**
 * 呼叫 focusTermAI (mode: "ingest") 解析 PDF 或純文字
 */
export async function analyzeStudyMaterialWithAI({
  pdfBase64 = '',
  pdfFileName = '',
  text = '',
  todayDate = getTodayDateStr(),
  existingCourses = [],
  existingGoals = []
}) {
  if (!pdfBase64 && !String(text || '').trim()) {
    throw new Error('請先選擇一份 PDF 檔案或貼上文字內容。');
  }

  return invokeFocusTermFunction({
    mode: 'ingest',
    pdfBase64,
    pdfFileName,
    text: String(text || '').trim(),
    todayDate,
    existingCourses: existingCourses.map((c) => (typeof c === 'string' ? c : c.name)),
    existingGoals: existingGoals.map((g) => ({ id: g.id, title: g.title }))
  });
}

/**
 * 呼叫 focusTermAI (mode: "breakdown_goal") 拆解 4~6 個具體里程碑
 */
export async function breakdownGoalWithAI({
  title,
  targetDate = '',
  todayDate = getTodayDateStr()
}) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    throw new Error('請先輸入長期目標名稱，再點擊 AI 拆解里程碑。');
  }

  return invokeFocusTermFunction({
    mode: 'breakdown_goal',
    title: cleanTitle,
    targetDate,
    todayDate
  });
}

/* ==========================================================================
   5. PDF 檔案驗證與 Base64 讀取輔助（嚴格限制 <= 6 MB）
   ========================================================================== */

export function validatePdfFile(file) {
  if (!file) {
    throw new Error('未選擇任何檔案。');
  }
  const name = String(file.name || '').toLowerCase();
  const isPdf = file.type === 'application/pdf' || name.endsWith('.pdf');
  if (!isPdf) {
    throw new Error('僅支援上傳 PDF 格式檔案（.pdf）。');
  }
  if (file.size > MAX_PDF_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    throw new Error(`此 PDF 大小為 ${sizeMb} MB，超過 6 MB 上限，請節錄重點頁面或改貼純文字。`);
  }
}

export function readPdfAsBase64(file) {
  validatePdfFile(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf('base64,');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 7) : result;
      resolve(base64);
    };
    reader.onerror = () => {
      reject(new Error('讀取 PDF 檔案失敗，請重試。'));
    };
    reader.readAsDataURL(file);
  });
}

/* ==========================================================================
   內部工具：SPEC.md 四大集合結構正規化
   ========================================================================== */

function requireUid(uid) {
  if (!uid) {
    throw new Error('請先點擊左下角「Google 帳號登入」後，再執行儲存或修改操作。');
  }
}

function cleanId(id) {
  return typeof id === 'string' && id.trim() ? id.trim() : '';
}

/**
 * 遞迴清理任何可能導致 Firestore 報錯的 undefined、NaN 或 Infinity 欄位值
 */
function ensureFirestoreSafeData(value) {
  if (value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (Array.isArray(value)) {
    return value.map((item) => ensureFirestoreSafeData(item));
  }
  if (value !== null && typeof value === 'object') {
    const cleanObj = {};
    for (const [k, v] of Object.entries(value)) {
      cleanObj[k] = v === undefined ? null : ensureFirestoreSafeData(v);
    }
    return cleanObj;
  }
  return value;
}

function sanitizeCourseDoc(raw) {
  const name = String(raw?.name || '').trim() || '未命名科目';
  const creditsNum = Number(raw?.credits);
  const credits = Number.isFinite(creditsNum) && creditsNum >= 0 ? Math.min(creditsNum, 20) : 3;

  const gradingRules = Array.isArray(raw?.gradingRules)
    ? raw.gradingRules.map((r, idx) => {
        const hasScore =
          r?.score !== null &&
          r?.score !== undefined &&
          String(r.score).trim() !== '' &&
          Number.isFinite(Number(r.score));
        return {
          id: cleanId(r?.id) || `rule_${Date.now()}_${idx + 1}`,
          label: String(r?.label || '').trim() || `配分項目 ${idx + 1}`,
          weight: clampNum(r?.weight, 0, 100, 0),
          score: hasScore ? clampNum(Number(r.score), 0, 100, 0) : null
        };
      })
    : [];

  return ensureFirestoreSafeData({
    name,
    credits,
    gradingRules
  });
}

function sanitizeTaskDoc(raw) {
  const validTypes = ['exam', 'assignment', 'other'];
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.dueDate || '').trim())
    ? String(raw.dueDate).trim()
    : '';

  return ensureFirestoreSafeData({
    title: String(raw?.title || '').trim() || '未命名任務',
    courseName: String(raw?.courseName || '').trim() || '未分類科目',
    dueDate,
    type: validTypes.includes(raw?.type) ? raw.type : 'other',
    weightPercent: clampNum(raw?.weightPercent, 0, 100, 0),
    completed: Boolean(raw?.completed),
    linkedGoalId: String(raw?.linkedGoalId || '').trim(),
    note: String(raw?.note || '').trim()
  });
}

function sanitizeNoteDoc(raw) {
  const tags = Array.isArray(raw?.tags)
    ? raw.tags.map((t) => String(t || '').trim()).filter(Boolean)
    : typeof raw?.tags === 'string'
      ? raw.tags
          .split(/[,，、]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

  return ensureFirestoreSafeData({
    title: String(raw?.title || '').trim() || '未命名知識筆記',
    courseName: String(raw?.courseName || '').trim() || '未分類科目',
    tags,
    summary: String(raw?.summary || '').trim(),
    content: String(raw?.content || '').trim(),
    updatedAt: parseIsoTimestamp(raw?.updatedAt)
  });
}

function sanitizeGoalDoc(raw) {
  const todayStr = getTodayDateStr();
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.targetDate || '').trim())
    ? String(raw.targetDate).trim()
    : '';
  const lastActionAt = /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.lastActionAt || '').trim())
    ? String(raw.lastActionAt).trim()
    : todayStr;

  const milestones = Array.isArray(raw?.milestones)
    ? raw.milestones
        .map((m, idx) => {
          const text = String(m?.text || '').trim();
          if (!text) return null;
          return {
            id: cleanId(m?.id) || `ms_${Date.now()}_${idx + 1}`,
            text,
            done: Boolean(m?.done)
          };
        })
        .filter(Boolean)
    : [];

  return ensureFirestoreSafeData({
    title: String(raw?.title || '').trim() || '未命名長期目標',
    targetDate,
    lastActionAt,
    milestones
  });
}

function parseIsoTimestamp(ts) {
  if (!ts) return new Date().toISOString();
  if (typeof ts.toDate === 'function') return ts.toDate().toISOString();
  if (typeof ts === 'string' && ts.trim()) return ts.trim();
  return new Date().toISOString();
}

function clampNum(val, min, max, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(Math.round(num * 10) / 10, min), max);
}

function translateFirestoreError(err, prefix) {
  const code = String(err?.code || '');
  if (code === 'permission-denied') {
    return `${prefix}：Firestore 權限不足（請確認已登入本人帳號，並已執行 firebase deploy --only firestore:rules）。`;
  }
  if (code === 'unavailable') {
    return `${prefix}：目前無法連線至 Cloud Firestore，請檢查網路狀態。`;
  }
  return err?.message ? `${prefix}：${err.message}` : `${prefix}，請稍後再試。`;
}
