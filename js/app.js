/**
 * js/app.js
 * FocusTerm 應用程式主控制器：模組註冊表（NAV_MODULES）、全域狀態管理與事件綁定
 */

import {
  onAuthChange,
  loginWithGoogle,
  logout,
  loadAllWorkspaceData,
  saveCourse,
  deleteCourse,
  saveTask,
  deleteTask,
  saveNote,
  deleteNote,
  saveGoal,
  deleteGoal,
  commitConfirmedIngestBatch,
  analyzeStudyMaterialWithAI,
  breakdownGoalWithAI,
  validatePdfFile,
  readPdfAsBase64
} from './service.js';

import {
  getTodayDateStr,
  resolveTopSmartAlert
} from './engine.js';

import {
  escapeHtml,
  showToast,
  renderSidebarNav,
  renderAuthSection,
  renderTopAlertBar,
  renderAiLoadingBanner,
  renderAiConfirmPanel,
  renderTasksModule,
  renderGradesModule,
  updateGradeSimulationInPlace,
  renderNotesModule,
  renderGoalsModule
} from './ui.js';

/* ==========================================================================
   1. 模組化功能註冊表（NAV_MODULES，方便未來擴充新頁面）
   ========================================================================== */

export const NAV_MODULES = [
  { id: 'tasks', label: '任務排程', icon: 'tasks' },
  { id: 'grades', label: '成績試算', icon: 'grades' },
  { id: 'notes', label: '知識儲存庫', icon: 'notes' },
  { id: 'goals', label: '長期目標', icon: 'goals' }
];

const STORAGE_KEYS = {
  SIDEBAR_COLLAPSED: 'focusterm_sidebar_collapsed',
  TOPBAR_COLLAPSED: 'focusterm_topbar_collapsed',
  THEME: 'focusterm_theme'
};

const VALID_THEMES = ['paper', 'swiss', 'midnight'];

function safeGetStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 忽略無痕或儲存限制
  }
}

function clampFinite(val, min, max, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

function loadSavedTheme() {
  const saved = safeGetStorage(STORAGE_KEYS.THEME);
  return VALID_THEMES.includes(saved) ? saved : 'paper';
}

/* ==========================================================================
   2. 全域應用程式狀態
   ========================================================================== */

const state = {
  user: null,
  isLoadingData: false,

  // Firestore 四大集合
  courses: [],
  tasks: [],
  notes: [],
  goals: [],

  // 導覽與版面狀態
  theme: loadSavedTheme(),
  activeModule: 'tasks',
  isSidebarCollapsed: safeGetStorage(STORAGE_KEYS.SIDEBAR_COLLAPSED) === '1',
  isTopAlertCollapsed: safeGetStorage(STORAGE_KEYS.TOPBAR_COLLAPSED) === '1',
  topAlertForcedMode: 'auto', // 'auto' | 'task' | 'goal'
  isFocusMode: false,

  // 各模組視圖局部篩選狀態
  taskFilterTab: 'active',
  taskCourseFilter: 'all',

  selectedCourseId: '',
  targetScoresMap: {}, // { [courseId]: number }
  isGradeDirty: false,

  activeNoteId: null,
  noteSearchQuery: '',
  noteCourseFilter: 'all',
  noteTagFilter: 'all',

  // AI 投遞視窗與待確認入庫草稿
  modalSelectedPdfFile: null,
  pendingIngestDraft: null
};

/* ==========================================================================
   3. 一鍵測試範例產生器（依據今日日期自動推算真實近期截止日）
   ========================================================================== */

function offsetDateStr(daysFromToday) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return getTodayDateStr(d);
}

function buildSyllabusSampleText() {
  const examDate = offsetDateStr(3);
  const hwDate = offsetDateStr(8);
  const projectDate = offsetDateStr(21);
  return [
    '【課程公告】資料結構與演算法（Data Structures & Algorithms）學期評量與近期重要時程',
    '',
    '一、學期成績配分規則（總計 100%）：',
    '- 平時程式作業（Programming Assignments）：30%',
    '- 期中紙筆測驗（Midterm Exam）：35%',
    '- 期末專題與口頭發表（Final Project）：35%',
    '',
    '二、近期重要考試與作業截止提醒：',
    `1. 期中紙筆測驗：定於 ${examDate} 舉行（佔總成績 35%）。考試範圍涵蓋 Linked List、Stack/Queue、Binary Search Tree 與 AVL Tree 旋轉平衡操作，不可攜帶電子計算機，可帶一張 A4 手寫大抄。`,
    `2. 程式作業三（Heap 與 Priority Queue 排程實作）：請於 ${hwDate} 23:59 前上傳原始碼與時間複雜度分析 PDF 至課程平台（佔總成績 10%）。`,
    `3. 期末專題初版架構提案與系統展示：截止日 ${projectDate}（佔總成績 35%）。`,
    '',
    '三、本週核心複習觀念（AVL Tree 平衡因子）：',
    'AVL Tree 為高度平衡二元搜尋樹，任一節點左右子樹高度差絕對值不超過 1。當插入或刪除導致平衡因子達 +2 或 -2 時，需依路徑型態執行 LL、RR、LR 或 RL 四種旋轉操作，使搜尋、插入與刪除之最壞時間複雜度皆維持在 O(log n)。'
  ].join('\n');
}

function buildLectureNotesSampleText() {
  const quizDate = offsetDateStr(5);
  return [
    '【作業系統 Operating Systems 第九週上課筆記】虛擬記憶體與分頁替換演算法（Virtual Memory & Page Replacement）',
    '',
    `※ 課堂提醒：下週隨堂小考定於 ${quizDate}（佔總成績 5%），考 Page Fault 次數計算與 LRU / Optimal 比較。`,
    '',
    '## 1. Demand Paging（需求分頁）核心機制',
    '- 程式執行時不必將全部頁面載入實體記憶體（Physical RAM），僅在真正存取某頁時才載入。',
    '- Page Table 中透過 Valid-Invalid Bit 標記該頁是否已在實體頁框中。',
    '- 當 CPU 存取到標記為 Invalid 的頁面時會觸發 Page Fault Trap，由 OS 從磁碟 Swap 區讀入空閒 Frame 並更新 Page Table。',
    '- 有效存取時間公式：EAT = (1 - p) × 記憶體存取時間 + p × Page Fault 處理時間（p 為 Page Fault Rate，即使 p 極小也會顯著拖慢效能）。',
    '',
    '## 2. 常見 Page Replacement 演算法比較',
    '- FIFO（先進先出）：實作最簡單，但會出現著名的 Belady’s Anomaly（分配更多實體頁框時，Page Fault 次數反而增加）。',
    '- Optimal（最佳替換）：替換「未來最長時間不會被用到」的頁面，保證最低 Page Fault 率，但因無法預知未來，僅作為理論基準。',
    '- LRU（Least Recently Used，最近最少使用）：替換「過去最久未被存取」的頁面，屬於 Stack Algorithm，不會發生 Belady’s Anomaly，實務上常以 Reference Bit / Second-Chance（Clock 演算法）近似實作。',
    '',
    '## 3. Thrashing（系統顛簸）成因與解法',
    '- 當多個行程的 Working Set 總和大於實體可用頁框時，系統不斷發生 Page Fault 導致 CPU 使用率暴跌。',
    '- 解法：採用 Working-Set Model 或 Page-Fault Frequency (PFF) 控制多工度（Degree of Multiprogramming），必要時暫停部分行程。'
  ].join('\n');
}

/* ==========================================================================
   4. 畫面統一重繪協調器
   ========================================================================== */

function renderAll() {
  applyLayoutClasses();

  const badgeCounts = {
    tasks: state.tasks.filter((t) => !t.completed).length,
    grades: state.courses.length,
    notes: state.notes.length,
    goals: state.goals.length
  };

  renderSidebarNav(
    document.getElementById('sidebarNav'),
    NAV_MODULES,
    state.activeModule,
    badgeCounts
  );

  renderAuthSection(document.getElementById('authSection'), state.user);

  const alertInfo = resolveTopSmartAlert({
    tasks: state.tasks,
    goals: state.goals,
    forcedMode: state.topAlertForcedMode,
    todayStr: getTodayDateStr()
  });

  renderTopAlertBar(document.getElementById('topAlertBar'), {
    alertInfo,
    isCollapsed: state.isTopAlertCollapsed,
    isLoggedIn: Boolean(state.user)
  });

  renderAiConfirmPanel(
    document.getElementById('aiConfirmSection'),
    state.pendingIngestDraft,
    state.courses,
    state.goals
  );

  renderActiveModule();
}

function renderActiveModule() {
  const container = document.getElementById('moduleContainer');
  if (!container) return;

  if (state.isLoadingData) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">⏳</div>
        <h3 class="empty-state-title">正在同步您的雲端學期工作台...</h3>
        <p class="empty-state-desc">正在從 Cloud Firestore 讀取任務、配分、知識筆記與長期目標。</p>
      </div>
    `;
    return;
  }

  const isLoggedIn = Boolean(state.user);

  if (state.activeModule === 'tasks') {
    renderTasksModule(container, {
      tasks: state.tasks,
      courses: state.courses,
      goals: state.goals,
      filterTab: state.taskFilterTab,
      courseFilter: state.taskCourseFilter,
      isLoggedIn
    });
    return;
  }

  if (state.activeModule === 'grades') {
    if (!state.selectedCourseId && state.courses.length > 0) {
      state.selectedCourseId = state.courses[0].id;
    }
    renderGradesModule(container, {
      courses: state.courses,
      selectedCourseId: state.selectedCourseId,
      targetScoresMap: state.targetScoresMap,
      isDirty: state.isGradeDirty,
      isLoggedIn
    });
    return;
  }

  if (state.activeModule === 'notes') {
    renderNotesModule(container, {
      notes: state.notes,
      courses: state.courses,
      activeNoteId: state.activeNoteId,
      isFocusMode: state.isFocusMode,
      searchQuery: state.noteSearchQuery,
      courseFilter: state.noteCourseFilter,
      tagFilter: state.noteTagFilter,
      isLoggedIn
    });
    return;
  }

  if (state.activeModule === 'goals') {
    renderGoalsModule(container, {
      goals: state.goals,
      tasks: state.tasks,
      isLoggedIn
    });
  }
}

function applyLayoutClasses() {
  document.body.classList.toggle('sidebar-collapsed', state.isSidebarCollapsed);
  document.body.classList.toggle('focus-mode', state.isFocusMode);
  syncThemeUi();
}

function applyTheme(themeId) {
  const nextTheme = VALID_THEMES.includes(themeId) ? themeId : 'paper';
  state.theme = nextTheme;
  document.documentElement.setAttribute('data-theme', nextTheme);
  safeSetStorage(STORAGE_KEYS.THEME, nextTheme);
  syncThemeUi();
}

function syncThemeUi() {
  document.documentElement.setAttribute('data-theme', state.theme);
  const buttons = document.querySelectorAll('#themeSwitcher [data-theme-select]');
  for (const btn of buttons) {
    const isAct = btn.getAttribute('data-theme-select') === state.theme;
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
  }
}

function setFocusMode(enabled) {
  state.isFocusMode = Boolean(enabled);
  if (state.isFocusMode) {
    document.body.classList.remove('mobile-drawer-open');
  }
  applyLayoutClasses();
  renderActiveModule();
}

async function switchModule(moduleId) {
  if (!NAV_MODULES.some((m) => m.id === moduleId)) return;

  // 若離開成績試算前有尚未存檔的修改且已登入，自動背景保存避免遺失
  if (state.activeModule === 'grades' && moduleId !== 'grades' && state.isGradeDirty && state.user) {
    await persistActiveCourseQuietly();
  }

  state.activeModule = moduleId;
  if (moduleId !== 'notes') {
    state.isFocusMode = false;
  }
  document.body.classList.remove('mobile-drawer-open');
  renderAll();
}

/* ==========================================================================
   5. 認證與 Firestore 資料載入流程
   ========================================================================== */

function initAuthAndDataSync() {
  onAuthChange(async (user) => {
    state.user = user;

    if (!user) {
      state.courses = [];
      state.tasks = [];
      state.notes = [];
      state.goals = [];
      state.selectedCourseId = '';
      state.targetScoresMap = {};
      state.activeNoteId = null;
      state.pendingIngestDraft = null;
      state.modalSelectedPdfFile = null;
      state.isGradeDirty = false;
      state.isFocusMode = false;
      state.isLoadingData = false;
      state.topAlertForcedMode = 'auto';
      state.taskFilterTab = 'active';
      state.taskCourseFilter = 'all';
      state.noteSearchQuery = '';
      state.noteCourseFilter = 'all';
      state.noteTagFilter = 'all';

      const aiText = document.getElementById('aiTextInput');
      if (aiText) aiText.value = '';
      updateModalPdfUi();
      closeAiIngestModal();
      closeGenericModal();
      renderAll();
      return;
    }

    state.isLoadingData = true;
    renderAll();

    try {
      const data = await loadAllWorkspaceData(user.uid);
      state.courses = data.courses;
      state.tasks = data.tasks;
      state.notes = data.notes;
      state.goals = data.goals;
      if (state.courses.length > 0 && !state.courses.some((c) => c.id === state.selectedCourseId)) {
        state.selectedCourseId = state.courses[0].id;
      }
    } catch (err) {
      showToast(err.message || '載入雲端資料失敗', 'error');
    } finally {
      state.isLoadingData = false;
      renderAll();
    }
  });
}

function ensureLoggedInOrWarn() {
  if (state.user) return true;
  showToast('請先點擊左下角「Google 帳號登入」完成驗證！', 'warning');
  return false;
}

/* ==========================================================================
   6. AI 投遞箱（PDF 拖曳 <= 6MB、輕量彈窗與確認入庫批次寫入）
   ========================================================================== */

function setAiModalErrorBanner(message = '') {
  const banner = document.getElementById('aiModalErrorBanner');
  if (!banner) return;
  const clean = String(message || '').trim();
  if (!clean) {
    banner.hidden = true;
    banner.textContent = '';
    return;
  }
  banner.textContent = `⚠️ ${clean}`;
  banner.hidden = false;
}

function openAiIngestModal(preloadedPdfFile = null, preserveError = false) {
  const modal = document.getElementById('aiIngestModal');
  if (!modal) return;

  if (!preserveError) {
    setAiModalErrorBanner('');
  }

  if (preloadedPdfFile) {
    attachPdfToModal(preloadedPdfFile);
  } else {
    updateModalPdfUi();
  }

  modal.hidden = false;
  document.body.classList.remove('mobile-drawer-open');
}

function closeAiIngestModal() {
  const modal = document.getElementById('aiIngestModal');
  if (modal) modal.hidden = true;
  setAiModalErrorBanner('');
}

function attachPdfToModal(file) {
  const fileInput = document.getElementById('aiPdfFileInput');
  try {
    validatePdfFile(file);
    state.modalSelectedPdfFile = file;
    updateModalPdfUi();
  } catch (err) {
    if (fileInput) fileInput.value = '';
    showToast(err.message, 'error');
  }
}

function updateModalPdfUi() {
  const emptyEl = document.getElementById('modalPdfEmptyState');
  const selectedEl = document.getElementById('modalPdfSelectedState');
  const nameEl = document.getElementById('selectedPdfName');
  const sizeEl = document.getElementById('selectedPdfSize');
  const fileInput = document.getElementById('aiPdfFileInput');

  if (!state.modalSelectedPdfFile) {
    if (emptyEl) emptyEl.hidden = false;
    if (selectedEl) selectedEl.hidden = true;
    if (fileInput) fileInput.value = '';
    return;
  }

  const f = state.modalSelectedPdfFile;
  const sizeText =
    f.size >= 1024 * 1024
      ? `${(f.size / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.max(1, Math.round(f.size / 1024))} KB`;

  if (emptyEl) emptyEl.hidden = true;
  if (selectedEl) selectedEl.hidden = false;
  if (nameEl) nameEl.textContent = f.name;
  if (sizeEl) sizeEl.textContent = `(${sizeText})`;
}

/**
 * 啟動分階段非同步進度提示計時器，回傳清理函式（務必於 finally 呼叫）
 */
function startStagedProgress(stages, onStageChange) {
  const timers = [];
  stages.forEach((stage, idx) => {
    if (stage.delayMs <= 0) {
      onStageChange(idx, stage.label);
    } else {
      const id = setTimeout(() => {
        onStageChange(idx, stage.label);
      }, stage.delayMs);
      timers.push(id);
    }
  });
  return () => {
    for (const id of timers) clearTimeout(id);
  };
}

/**
 * 執行 AI 內容解析（可由彈窗按鈕觸發，或左下投遞箱直接拖放 PDF 觸發）
 */
async function executeAiIngest({ pdfFile = null, text = '', triggerBtn = null }) {
  if (!ensureLoggedInOrWarn()) {
    if (pdfFile) openAiIngestModal(pdfFile);
    return;
  }

  const cleanText = String(text || '').trim();
  if (!pdfFile && !cleanText) {
    setAiModalErrorBanner('請先選擇一份 PDF 檔案或貼上文字內容！');
    showToast('請先選擇一份 PDF 檔案或貼上文字內容！', 'warning');
    return;
  }

  setAiModalErrorBanner('');

  const dropzone = document.getElementById('aiDropzone');
  const dropHint = document.getElementById('aiDropzoneHint');
  const confirmHost = document.getElementById('aiConfirmSection');
  const prevBtnLabel = triggerBtn ? triggerBtn.textContent : '';
  const previousDraft = state.pendingIngestDraft;

  if (triggerBtn) triggerBtn.disabled = true;
  if (dropzone) dropzone.classList.add('is-loading');

  const ingestStages = [
    { delayMs: 0, label: '上傳資料中…' },
    { delayMs: 850, label: 'AI 正在拆解結構…' },
    { delayMs: 2500, label: '整理確認卡片…' }
  ];

  const stopStages = startStagedProgress(ingestStages, (idx, label) => {
    const stepText = `⏳ (${idx + 1}/3) ${label}`;
    if (triggerBtn) triggerBtn.textContent = stepText;
    if (dropHint) dropHint.textContent = stepText;
    if (!triggerBtn && confirmHost) {
      renderAiLoadingBanner(confirmHost, idx, label);
    }
  });

  try {
    let pdfBase64 = '';
    let pdfFileName = '';

    if (pdfFile) {
      pdfBase64 = await readPdfAsBase64(pdfFile);
      pdfFileName = pdfFile.name;
    }

    const aiPayload = await analyzeStudyMaterialWithAI({
      pdfBase64,
      pdfFileName,
      text: cleanText,
      todayDate: getTodayDateStr(),
      existingCourses: state.courses,
      existingGoals: state.goals
    });

    // 將 AI 回傳結果放入「確認入庫面板草稿」（嚴格防呆欄位缺漏、非數字或空陣列，絕不直接寫入 Firestore）
    const validTypes = ['exam', 'assignment', 'other'];
    const safeTasks = Array.isArray(aiPayload?.tasks)
      ? aiPayload.tasks
          .filter((t) => t && typeof t === 'object')
          .map((t) => ({
            title: String(t.title ?? '').trim(),
            dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(t.dueDate ?? '').trim())
              ? String(t.dueDate).trim()
              : '',
            type: validTypes.includes(t.type) ? t.type : 'other',
            weightPercent: clampFinite(t.weightPercent, 0, 100, 0),
            note: String(t.note ?? '').trim(),
            _checked: true
          }))
      : [];

    const safeRules = Array.isArray(aiPayload?.gradingRules)
      ? aiPayload.gradingRules
          .filter((r) => r && typeof r === 'object')
          .map((r, i) => ({
            id: String(r.id || `rule_${Date.now()}_${i}`),
            label: String(r.label ?? '').trim(),
            weight: clampFinite(r.weight, 0, 100, 0),
            _checked: true
          }))
      : [];

    const safeCards = Array.isArray(aiPayload?.knowledgeCards)
      ? aiPayload.knowledgeCards
          .filter((k) => k && typeof k === 'object')
          .map((k) => ({
            title: String(k.title ?? '').trim(),
            tags: Array.isArray(k.tags)
              ? k.tags.map((tag) => String(tag ?? '').trim()).filter(Boolean)
              : [],
            summary: String(k.summary ?? '').trim(),
            content: String(k.content ?? '').trim(),
            _checked: true
          }))
      : [];

    state.pendingIngestDraft = {
      courseName: String(aiPayload?.courseName || '').trim() || '未分類科目',
      linkedGoalId: String(aiPayload?.suggestedGoalId || '').trim(),
      importGradingRules: safeRules.length > 0,
      tasks: safeTasks,
      gradingRules: safeRules,
      knowledgeCards: safeCards
    };

    // 後端回傳 200 成功：強制關閉所有彈窗並立即顯示「AI 解析預覽面板」
    state.modalSelectedPdfFile = null;
    const textInput = document.getElementById('aiTextInput');
    if (textInput) textInput.value = '';
    updateModalPdfUi();
    closeAiIngestModal();
    closeGenericModal();

    if (state.isFocusMode) {
      state.isFocusMode = false;
    }

    renderAll();

    const elapsedTag =
      typeof aiPayload?._meta?.elapsedMs === 'number'
        ? `（${(aiPayload._meta.elapsedMs / 1000).toFixed(1)} 秒）`
        : '';
    showToast(`AI 解析完成${elapsedTag}！請於確認面板檢查並點擊「確認入庫」。`, 'success');

    if (confirmHost) {
      confirmHost.hidden = false;
      requestAnimationFrame(() => {
        confirmHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  } catch (err) {
    state.pendingIngestDraft = previousDraft;
    renderAiConfirmPanel(confirmHost, state.pendingIngestDraft, state.courses, state.goals);

    const status = err?.httpStatus;
    const displayErr =
      status === 503 || status === 429
        ? err?.message?.includes('請再按一次重試')
          ? err.message
          : `AI 服務暫時忙碌 (${status})，請再按一次重試！（${err?.message || ''}）`
        : err?.message || 'AI 解析失敗，請再按一次重試。';

    // 若是從側欄直接拖放 PDF 失敗，自動開啟投遞視窗保留該 PDF 與紅字錯誤提示方便一鍵重試
    if (!triggerBtn && pdfFile) {
      openAiIngestModal(pdfFile, true);
    }
    setAiModalErrorBanner(displayErr);
    showToast(displayErr, 'error');
  } finally {
    stopStages();
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = prevBtnLabel || '✨ 開始 AI 智慧解析';
    }
    if (dropzone) dropzone.classList.remove('is-loading');
    if (dropHint) dropHint.textContent = '拖曳 PDF（≤6MB）或點擊貼上課綱／公告／筆記';
  }
}

/**
 * 確認入庫面板：將使用者檢查修改且勾選的項目批次寫入 Firestore（按鈕嚴格使用 try...finally 解除停用）
 */
async function handleCommitIngestBatch(commitBtn) {
  if (!ensureLoggedInOrWarn() || !state.pendingIngestDraft) return;

  const draft = state.pendingIngestDraft;
  const selectedTasks = (draft.tasks || [])
    .filter((t) => t._checked !== false && String(t.title || '').trim())
    .map(({ _checked, ...clean }) => clean);

  const selectedRules = draft.importGradingRules
    ? (draft.gradingRules || [])
        .filter((r) => r._checked !== false && String(r.label || '').trim())
        .map(({ _checked, ...clean }) => ({
          ...clean,
          weight: Number(clean.weight) || 0,
          score: null
        }))
    : [];

  const selectedCards = (draft.knowledgeCards || [])
    .filter((c) => c._checked !== false && (String(c.title || '').trim() || String(c.content || '').trim()))
    .map(({ _checked, ...clean }) => ({
      ...clean,
      tags: Array.isArray(clean.tags)
        ? clean.tags
        : String(clean.tags || '')
            .split(/[,，、]/)
            .map((s) => s.trim())
            .filter(Boolean)
    }));

  if (selectedTasks.length === 0 && selectedRules.length === 0 && selectedCards.length === 0) {
    showToast('請至少勾選一項要寫入資料庫的任務、配分或知識卡！', 'warning');
    return;
  }

  const originalText = commitBtn ? commitBtn.textContent : '';
  if (commitBtn) {
    commitBtn.disabled = true;
    commitBtn.textContent = '⏳ 正在批次寫入 Firestore...';
  }

  try {
    const result = await commitConfirmedIngestBatch(state.user.uid, {
      courseName: draft.courseName,
      linkedGoalId: draft.linkedGoalId,
      existingCourses: state.courses,
      importGradingRules: draft.importGradingRules && selectedRules.length > 0,
      gradingRules: selectedRules,
      tasks: selectedTasks,
      knowledgeCards: selectedCards
    });

    if (result.upsertedCourse) {
      const idx = state.courses.findIndex((c) => c.id === result.upsertedCourse.id);
      if (idx >= 0) {
        state.courses[idx] = result.upsertedCourse;
      } else {
        state.courses.push(result.upsertedCourse);
        state.courses.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
      }
      if (!state.selectedCourseId) {
        state.selectedCourseId = result.upsertedCourse.id;
      }
    }

    if (result.createdTasks.length > 0) {
      state.tasks.push(...result.createdTasks);
    }

    if (result.createdNotes.length > 0) {
      state.notes.unshift(...result.createdNotes);
    }

    state.pendingIngestDraft = null;
    renderAll();

    showToast(
      `入庫完成！已寫入 ${result.createdTasks.length} 項任務、${selectedRules.length} 項配分、${result.createdNotes.length} 張知識卡。`,
      'success'
    );
  } catch (err) {
    showToast(err.message || '批次入庫失敗，請重試。', 'error');
  } finally {
    if (commitBtn) {
      commitBtn.disabled = false;
      commitBtn.textContent = originalText || '✓ 確認入庫（批次寫入）';
    }
  }
}

/* ==========================================================================
   7. 通用表單彈窗（新增/編輯任務、科目、知識筆記、長期目標＋AI 拆解里程碑）
   ========================================================================== */

function openGenericModal({ title, subtitle = '', bodyHtml, isLarge = false }) {
  const overlay = document.getElementById('genericModal');
  const card = document.getElementById('genericModalCard');
  const titleEl = document.getElementById('genericModalTitle');
  const subEl = document.getElementById('genericModalSubtitle');
  const bodyEl = document.getElementById('genericModalBody');

  if (!overlay || !bodyEl) return;
  if (card) card.classList.toggle('modal-lg', Boolean(isLarge));
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = subtitle;
  bodyEl.innerHTML = bodyHtml;
  overlay.hidden = false;
}

function closeGenericModal() {
  const overlay = document.getElementById('genericModal');
  const bodyEl = document.getElementById('genericModalBody');
  if (overlay) overlay.hidden = true;
  if (bodyEl) bodyEl.innerHTML = '';
}

/* ---------- 任務新增 / 編輯彈窗 ---------- */

function openTaskFormModal(existingTask = null) {
  if (!ensureLoggedInOrWarn()) return;

  const task = existingTask || {
    title: '',
    courseName: state.courses[0]?.name || '',
    dueDate: offsetDateStr(7),
    type: 'assignment',
    weightPercent: 10,
    linkedGoalId: '',
    note: ''
  };

  const courseDatalist = state.courses
    .map((c) => `<option value="${escapeHtml(c.name)}"></option>`)
    .join('');

  const goalOptions = [
    `<option value="">（無關聯長期目標）</option>`,
    ...state.goals.map(
      (g) =>
        `<option value="${escapeHtml(g.id)}" ${
          task.linkedGoalId === g.id ? 'selected' : ''
        }>🎯 ${escapeHtml(g.title)}</option>`
    )
  ].join('');

  openGenericModal({
    title: existingTask ? '編輯任務排程' : '新增考試／作業任務',
    subtitle: '設定截止日期與學期佔分百分比，系統將即時計算危險度優先級。',
    bodyHtml: `
      <form id="taskModalForm">
        <div class="form-group">
          <label class="form-label" for="tmTitle">任務名稱 *</label>
          <input type="text" id="tmTitle" class="form-input" required value="${escapeHtml(task.title)}" placeholder="例如：演算法期中考、專題系統展示" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="tmCourse">科目名稱</label>
            <input type="text" id="tmCourse" class="form-input" list="tmCourseList" value="${escapeHtml(task.courseName)}" placeholder="例如：演算法" />
            <datalist id="tmCourseList">${courseDatalist}</datalist>
          </div>
          <div class="form-group">
            <label class="form-label" for="tmType">任務類型</label>
            <select id="tmType" class="form-select">
              <option value="exam" ${task.type === 'exam' ? 'selected' : ''}>考試測驗</option>
              <option value="assignment" ${task.type === 'assignment' ? 'selected' : ''}>作業專題</option>
              <option value="other" ${task.type === 'other' ? 'selected' : ''}>其他待辦</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="tmDueDate">截止／考試日期</label>
            <input type="date" id="tmDueDate" class="form-input" value="${escapeHtml(task.dueDate)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="tmWeight">佔學期總分百分比 (%)</label>
            <input type="number" id="tmWeight" class="form-input" min="0" max="100" step="0.5" value="${Number(task.weightPercent) || 0}" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="tmGoal">關聯長期目標（完成任務時自動更新目標推進日）</label>
          <select id="tmGoal" class="form-select">${goalOptions}</select>
        </div>
        <div class="form-group">
          <label class="form-label" for="tmNote">範圍與備註說明</label>
          <textarea id="tmNote" class="form-textarea" rows="3" placeholder="選填：考試範圍、繳交格式...">${escapeHtml(task.note || '')}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
          <button type="button" class="btn btn-ghost" data-close-generic="1">取消</button>
          <button type="submit" id="tmSubmitBtn" class="btn btn-primary">儲存任務</button>
        </div>
      </form>
    `
  });

  const form = document.getElementById('taskModalForm');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('tmSubmitBtn');
    const title = document.getElementById('tmTitle')?.value.trim();
    if (!title) {
      showToast('請輸入任務名稱', 'warning');
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '儲存中...';
    }

    try {
      const saved = await saveTask(state.user.uid, {
        id: existingTask?.id || '',
        title,
        courseName: document.getElementById('tmCourse')?.value.trim() || '未分類科目',
        type: document.getElementById('tmType')?.value || 'other',
        dueDate: document.getElementById('tmDueDate')?.value || '',
        weightPercent: Number(document.getElementById('tmWeight')?.value) || 0,
        linkedGoalId: document.getElementById('tmGoal')?.value || '',
        note: document.getElementById('tmNote')?.value.trim() || '',
        completed: Boolean(existingTask?.completed)
      });

      const idx = state.tasks.findIndex((t) => t.id === saved.id);
      if (idx >= 0) state.tasks[idx] = saved;
      else state.tasks.push(saved);

      closeGenericModal();
      renderAll();
      showToast(existingTask ? '已更新任務' : '已新增任務', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '儲存任務';
      }
    }
  });
}

/* ---------- 新增科目彈窗 ---------- */

function openNewCourseModal() {
  if (!ensureLoggedInOrWarn()) return;

  openGenericModal({
    title: '新增學期科目與初始配分',
    subtitle: '建立後即可於成績試算面板自由增刪配分項目、填入已考分數與拉動目標滑桿。',
    bodyHtml: `
      <form id="courseModalForm">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="cmName">科目名稱 *</label>
            <input type="text" id="cmName" class="form-input" required placeholder="例如：資料庫系統" />
          </div>
          <div class="form-group">
            <label class="form-label" for="cmCredits">學分數</label>
            <input type="number" id="cmCredits" class="form-input" min="0" max="20" step="1" value="3" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="cmTemplate">預設配分範本（建立後仍可任意增刪修改）</label>
          <select id="cmTemplate" class="form-select">
            <option value="standard">標準三段式（平時作業 30% / 期中考 30% / 期末考 40%）</option>
            <option value="project">專題導向式（平時測驗 20% / 期中考 30% / 期末專題 50%）</option>
            <option value="empty">空白配分表（自行手動新增項目）</option>
          </select>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
          <button type="button" class="btn btn-ghost" data-close-generic="1">取消</button>
          <button type="submit" id="cmSubmitBtn" class="btn btn-primary">建立科目</button>
        </div>
      </form>
    `
  });

  const form = document.getElementById('courseModalForm');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('cmSubmitBtn');
    const name = document.getElementById('cmName')?.value.trim();
    if (!name) {
      showToast('請輸入科目名稱', 'warning');
      return;
    }

    const credits = Number(document.getElementById('cmCredits')?.value) || 3;
    const tpl = document.getElementById('cmTemplate')?.value;
    const now = Date.now();
    let gradingRules = [];

    if (tpl === 'standard') {
      gradingRules = [
        { id: `r_${now}_1`, label: '平時作業', weight: 30, score: null },
        { id: `r_${now}_2`, label: '期中考', weight: 30, score: null },
        { id: `r_${now}_3`, label: '期末考', weight: 40, score: null }
      ];
    } else if (tpl === 'project') {
      gradingRules = [
        { id: `r_${now}_1`, label: '平時測驗', weight: 20, score: null },
        { id: `r_${now}_2`, label: '期中考', weight: 30, score: null },
        { id: `r_${now}_3`, label: '期末專題', weight: 50, score: null }
      ];
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '建立中...';
    }

    try {
      const saved = await saveCourse(state.user.uid, { name, credits, gradingRules });
      state.courses.push(saved);
      state.courses.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
      state.selectedCourseId = saved.id;
      state.isGradeDirty = false;
      closeGenericModal();
      renderAll();
      showToast(`已新增科目「${saved.name}」`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '建立科目';
      }
    }
  });
}

/* ---------- 知識筆記新增 / 編輯彈窗 ---------- */

function openNoteFormModal(existingNote = null) {
  if (!ensureLoggedInOrWarn()) return;

  const note = existingNote || {
    title: '',
    courseName: state.courses[0]?.name || '',
    tags: [],
    summary: '',
    content: ''
  };

  const courseDatalist = state.courses
    .map((c) => `<option value="${escapeHtml(c.name)}"></option>`)
    .join('');

  openGenericModal({
    title: existingNote ? '編輯知識筆記' : '新增知識筆記',
    subtitle: '支援分段、# 標題與 - 條列重點，儲存後可使用專注模式零干擾閱讀。',
    isLarge: true,
    bodyHtml: `
      <form id="noteModalForm">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="nmTitle">筆記標題 *</label>
            <input type="text" id="nmTitle" class="form-input" required value="${escapeHtml(note.title)}" placeholder="例如：B+ Tree 索引結構重點" />
          </div>
          <div class="form-group">
            <label class="form-label" for="nmCourse">所屬科目</label>
            <input type="text" id="nmCourse" class="form-input" list="nmCourseList" value="${escapeHtml(note.courseName)}" placeholder="例如：資料庫系統" />
            <datalist id="nmCourseList">${courseDatalist}</datalist>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="nmTags">標籤（以逗號分隔）</label>
          <input type="text" id="nmTags" class="form-input" value="${escapeHtml((note.tags || []).join(', '))}" placeholder="例如：期中考重點, 索引, 時間複雜度" />
        </div>
        <div class="form-group">
          <label class="form-label" for="nmSummary">核心觀念摘要（一至兩句話濃縮）</label>
          <input type="text" id="nmSummary" class="form-input" value="${escapeHtml(note.summary || '')}" placeholder="選填：快速複習時顯示於卡片與閱讀器頂部" />
        </div>
        <div class="form-group">
          <label class="form-label" for="nmContent">詳細筆記內容 *</label>
          <textarea id="nmContent" class="form-textarea" rows="10" required placeholder="輸入課程重點整理...">${escapeHtml(note.content || '')}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
          <button type="button" class="btn btn-ghost" data-close-generic="1">取消</button>
          <button type="submit" id="nmSubmitBtn" class="btn btn-primary">儲存筆記</button>
        </div>
      </form>
    `
  });

  const form = document.getElementById('noteModalForm');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('nmSubmitBtn');
    const title = document.getElementById('nmTitle')?.value.trim();
    const content = document.getElementById('nmContent')?.value.trim();
    if (!title || !content) {
      showToast('請填寫筆記標題與詳細內容', 'warning');
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '儲存中...';
    }

    try {
      const saved = await saveNote(state.user.uid, {
        id: existingNote?.id || '',
        title,
        courseName: document.getElementById('nmCourse')?.value.trim() || '未分類科目',
        tags: document.getElementById('nmTags')?.value || '',
        summary: document.getElementById('nmSummary')?.value.trim() || '',
        content
      });

      const idx = state.notes.findIndex((n) => n.id === saved.id);
      if (idx >= 0) state.notes[idx] = saved;
      else state.notes.unshift(saved);

      state.notes.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      state.activeNoteId = saved.id;

      closeGenericModal();
      renderAll();
      showToast(existingNote ? '已更新知識筆記' : '已建立知識筆記', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '儲存筆記';
      }
    }
  });
}

/* ---------- 長期目標新增 / 編輯彈窗（內建 AI 拆解里程碑確認表單） ---------- */

function openGoalFormModal(existingGoal = null) {
  if (!ensureLoggedInOrWarn()) return;

  let draftMilestones = existingGoal?.milestones
    ? existingGoal.milestones.map((m) => ({ ...m }))
    : [
        { id: `ms_${Date.now()}_1`, text: '', done: false }
      ];

  const defaultTargetDate = existingGoal?.targetDate || offsetDateStr(60);

  openGenericModal({
    title: existingGoal ? '編輯長期目標與里程碑' : '新增長期目標（支援 AI 拆解里程碑）',
    subtitle: '輸入目標名稱與目標日後，可點「✨ AI 拆解里程碑」自動生成 4～6 個具體步驟並自由修改後再儲存。',
    isLarge: true,
    bodyHtml: `
      <form id="goalModalForm">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="gmTitle">長期目標名稱 *</label>
            <input type="text" id="gmTitle" class="form-input" required value="${escapeHtml(existingGoal?.title || '')}" placeholder="例如：準備多益 850 分、完成畢業專題原型系統" />
          </div>
          <div class="form-group">
            <label class="form-label" for="gmTargetDate">目標達成日期</label>
            <input type="date" id="gmTargetDate" class="form-input" value="${escapeHtml(defaultTargetDate)}" />
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:6px 0 10px;">
          <span class="form-label" style="margin:0;">階段性里程碑清單（可檢查修改或增刪）</span>
          <div style="display:flex;gap:6px;">
            <button type="button" id="gmAiBreakdownBtn" class="btn btn-soft btn-sm">
              ✨ AI 拆解里程碑（4~6 步）
            </button>
            <button type="button" id="gmAddMsRowBtn" class="btn btn-outline btn-sm">
              + 手動新增一步
            </button>
          </div>
        </div>

        <div id="gmAiErrorBanner" class="reverse-result-banner is-impossible" style="margin:0 0 12px;" role="alert" hidden></div>

        <div id="gmMilestonesContainer" style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;"></div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
          <button type="button" class="btn btn-ghost" data-close-generic="1">取消</button>
          <button type="submit" id="gmSubmitBtn" class="btn btn-primary">儲存長期目標</button>
        </div>
      </form>
    `
  });

  const msContainer = document.getElementById('gmMilestonesContainer');

  const syncDomToDraftMilestones = () => {
    if (!msContainer) return;
    const rows = msContainer.querySelectorAll('[data-gm-ms-row]');
    draftMilestones = [...rows].map((row, i) => {
      const id = row.getAttribute('data-ms-id') || `ms_${Date.now()}_${i}`;
      const done = Boolean(row.querySelector('[data-gm-ms-done]')?.checked);
      const text = row.querySelector('[data-gm-ms-text]')?.value || '';
      return { id, text, done };
    });
  };

  const renderDraftMilestonesRows = () => {
    if (!msContainer) return;
    if (draftMilestones.length === 0) {
      msContainer.innerHTML = `<div class="alert-submeta">目前尚無里程碑，請點擊「✨ AI 拆解里程碑」或「+ 手動新增一步」。</div>`;
      return;
    }
    msContainer.innerHTML = draftMilestones
      .map(
        (m, idx) => `
        <div style="display:flex;align-items:center;gap:8px;" data-gm-ms-row="${idx}" data-ms-id="${escapeHtml(m.id)}">
          <input type="checkbox" class="task-checkbox" style="margin-top:0;" data-gm-ms-done ${m.done ? 'checked' : ''} title="是否已完成" />
          <input type="text" class="form-input" data-gm-ms-text value="${escapeHtml(m.text)}" placeholder="第 ${idx + 1} 步具體行動里程碑..." />
          <button type="button" class="icon-btn" data-gm-remove-idx="${idx}" title="移除此步驟">✕</button>
        </div>
      `
      )
      .join('');
  };

  renderDraftMilestonesRows();

  msContainer?.addEventListener('click', (e) => {
    const rmBtn = e.target.closest('[data-gm-remove-idx]');
    if (!rmBtn) return;
    syncDomToDraftMilestones();
    const idx = Number(rmBtn.getAttribute('data-gm-remove-idx'));
    draftMilestones.splice(idx, 1);
    renderDraftMilestonesRows();
  });

  document.getElementById('gmAddMsRowBtn')?.addEventListener('click', () => {
    syncDomToDraftMilestones();
    draftMilestones.push({
      id: `ms_${Date.now()}_${draftMilestones.length + 1}`,
      text: '',
      done: false
    });
    renderDraftMilestonesRows();
  });

  // AI 拆解里程碑按鈕（使用 try...finally 確保按鈕解除停用狀態）
  document.getElementById('gmAiBreakdownBtn')?.addEventListener('click', async (e) => {
    const aiBtn = e.currentTarget;
    const title = document.getElementById('gmTitle')?.value.trim();
    const targetDate = document.getElementById('gmTargetDate')?.value || '';

    const gmErrBanner = document.getElementById('gmAiErrorBanner');
    const setGmError = (msg) => {
      if (!gmErrBanner) return;
      if (!msg) {
        gmErrBanner.hidden = true;
        gmErrBanner.textContent = '';
      } else {
        gmErrBanner.textContent = `⚠️ ${msg}`;
        gmErrBanner.hidden = false;
      }
    };

    if (!title) {
      setGmError('請先輸入「長期目標名稱」，再執行 AI 拆解里程碑！');
      showToast('請先輸入「長期目標名稱」，再執行 AI 拆解里程碑！', 'warning');
      document.getElementById('gmTitle')?.focus();
      return;
    }

    setGmError('');
    syncDomToDraftMilestones();
    aiBtn.disabled = true;

    const stopGoalStages = startStagedProgress(
      [
        { delayMs: 0, label: '上傳目標資訊中…' },
        { delayMs: 750, label: 'AI 正在拆解結構…' },
        { delayMs: 2100, label: '整理里程碑步驟…' }
      ],
      (idx, label) => {
        aiBtn.textContent = `⏳ (${idx + 1}/3) ${label}`;
      }
    );

    try {
      const result = await breakdownGoalWithAI({
        title,
        targetDate,
        todayDate: getTodayDateStr()
      });

      const keptDone = draftMilestones.filter((m) => m.done && m.text.trim());
      const generated = (result.milestones || []).map((m, idx) => ({
        id: m.id || `ms_${Date.now()}_ai_${idx + 1}`,
        text: m.text,
        done: false
      }));

      draftMilestones = [...keptDone, ...generated];
      setGmError('');
      renderDraftMilestonesRows();
      const elapsedTag =
        typeof result?._meta?.elapsedMs === 'number'
          ? `（${(result._meta.elapsedMs / 1000).toFixed(1)} 秒）`
          : '';
      showToast(`AI 已拆解出具體里程碑${elapsedTag}！您可檢查修改後點擊「儲存長期目標」。`, 'success');
    } catch (err) {
      const status = err?.httpStatus;
      const displayErr =
        status === 503 || status === 429
          ? err?.message?.includes('請再按一次重試')
            ? err.message
            : `AI 服務暫時忙碌 (${status})，請再按一次重試！（${err?.message || ''}）`
          : err?.message || 'AI 拆解里程碑失敗，請再按一次重試。';
      setGmError(displayErr);
      showToast(displayErr, 'error');
    } finally {
      stopGoalStages();
      aiBtn.disabled = false;
      aiBtn.textContent = '✨ AI 拆解里程碑（4~6 步）';
    }
  });

  const form = document.getElementById('goalModalForm');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('gmSubmitBtn');
    const title = document.getElementById('gmTitle')?.value.trim();
    if (!title) {
      showToast('請輸入長期目標名稱', 'warning');
      return;
    }

    syncDomToDraftMilestones();
    const validMilestones = draftMilestones
      .map((m) => ({ ...m, text: m.text.trim() }))
      .filter((m) => Boolean(m.text));

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '儲存中...';
    }

    try {
      const saved = await saveGoal(state.user.uid, {
        id: existingGoal?.id || '',
        title,
        targetDate: document.getElementById('gmTargetDate')?.value || '',
        lastActionAt: existingGoal?.lastActionAt || getTodayDateStr(),
        milestones: validMilestones
      });

      const idx = state.goals.findIndex((g) => g.id === saved.id);
      if (idx >= 0) state.goals[idx] = saved;
      else state.goals.push(saved);

      closeGenericModal();
      renderAll();
      showToast(existingGoal ? '已更新長期目標' : '已建立長期目標', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '儲存長期目標';
      }
    }
  });
}

/* ==========================================================================
   8. 核心業務互動處理（任務完成連動目標、成績即時試算存檔、里程碑打卡）
   ========================================================================== */

/**
 * 切換任務完成狀態；若完成之任務有關聯長期目標（linkedGoalId），自動更新該目標之 lastActionAt 為今日
 */
async function toggleTaskCompletion(taskId) {
  if (!ensureLoggedInOrWarn()) {
    renderAll();
    return;
  }

  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const nextCompleted = !task.completed;
  const updatedTask = { ...task, completed: nextCompleted };

  try {
    const savedTask = await saveTask(state.user.uid, updatedTask);
    const idx = state.tasks.findIndex((t) => t.id === taskId);
    if (idx >= 0) state.tasks[idx] = savedTask;

    // SPEC 4：完成關聯任務時自動更新關聯長期目標 lastActionAt
    if (nextCompleted && savedTask.linkedGoalId) {
      const linkedGoal = state.goals.find((g) => g.id === savedTask.linkedGoalId);
      if (linkedGoal) {
        const todayStr = getTodayDateStr();
        const savedGoal = await saveGoal(state.user.uid, {
          ...linkedGoal,
          lastActionAt: todayStr
        });
        const gIdx = state.goals.findIndex((g) => g.id === savedGoal.id);
        if (gIdx >= 0) state.goals[gIdx] = savedGoal;
        showToast(`已完成任務並同步更新目標「${savedGoal.title}」推進紀錄！`, 'success');
      } else {
        showToast('已標記任務完成！', 'success');
      }
    }

    renderAll();
  } catch (err) {
    showToast(err.message, 'error');
    renderAll();
  }
}

/**
 * 打卡推進長期目標（更新 lastActionAt 為今日；若尚有未完成里程碑且為頂部一鍵打卡，可推進下一步或刷新停滯天數）
 */
async function checkinGoalProgress(goalId, autoCompleteNextMilestone = false) {
  if (!ensureLoggedInOrWarn()) return;
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) return;

  const todayStr = getTodayDateStr();
  let updatedMilestones = (goal.milestones || []).map((m) => ({ ...m }));

  if (autoCompleteNextMilestone) {
    const nextIdx = updatedMilestones.findIndex((m) => !m.done);
    if (nextIdx >= 0) {
      updatedMilestones[nextIdx].done = true;
    }
  }

  try {
    const saved = await saveGoal(state.user.uid, {
      ...goal,
      lastActionAt: todayStr,
      milestones: updatedMilestones
    });
    const idx = state.goals.findIndex((g) => g.id === goalId);
    if (idx >= 0) state.goals[idx] = saved;
    renderAll();
    showToast(`已推進長期目標「${saved.title}」（停滯天數歸零）！`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function persistActiveCourseQuietly() {
  if (!state.user || !state.selectedCourseId) return;
  const course = state.courses.find((c) => c.id === state.selectedCourseId);
  if (!course) return;
  try {
    const saved = await saveCourse(state.user.uid, course);
    const idx = state.courses.findIndex((c) => c.id === saved.id);
    if (idx >= 0) state.courses[idx] = saved;
    state.isGradeDirty = false;
  } catch (err) {
    console.warn('[FocusTerm] 自動儲存科目配分失敗:', err);
  }
}

/* ==========================================================================
   9. 全域事件委派綁定
   ========================================================================== */

function bindGlobalEvents() {
  // 1. 側邊欄收合與手機抽屜控制
  document.getElementById('sidebarCollapseBtn')?.addEventListener('click', () => {
    if (window.innerWidth < 768) {
      document.body.classList.remove('mobile-drawer-open');
      return;
    }
    state.isSidebarCollapsed = true;
    safeSetStorage(STORAGE_KEYS.SIDEBAR_COLLAPSED, '1');
    applyLayoutClasses();
  });

  document.getElementById('desktopSidebarExpandBtn')?.addEventListener('click', () => {
    state.isSidebarCollapsed = false;
    safeSetStorage(STORAGE_KEYS.SIDEBAR_COLLAPSED, '0');
    applyLayoutClasses();
  });

  document.getElementById('mobileMenuBtn')?.addEventListener('click', () => {
    document.body.classList.add('mobile-drawer-open');
  });

  document.getElementById('sidebarBackdrop')?.addEventListener('click', () => {
    document.body.classList.remove('mobile-drawer-open');
  });

  document.getElementById('mobileQuickAiBtn')?.addEventListener('click', () => {
    openAiIngestModal();
  });

  // 2. 側欄模組導覽點擊與三段主題切換
  document.getElementById('sidebarNav')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nav-module]');
    if (!btn) return;
    switchModule(btn.getAttribute('data-nav-module'));
  });

  document.getElementById('themeSwitcher')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-select]');
    if (!btn) return;
    const selectedTheme = btn.getAttribute('data-theme-select');
    if (selectedTheme) {
      applyTheme(selectedTheme);
    }
  });

  // 3. Google 登入與登出（按鈕使用 try...finally 解除停用並附載入提示）
  document.getElementById('authSection')?.addEventListener('click', async (e) => {
    const loginBtn = e.target.closest('#googleLoginBtn');
    if (loginBtn) {
      const labelSpan = loginBtn.querySelector('span');
      const origText = labelSpan ? labelSpan.textContent : '';
      loginBtn.disabled = true;
      if (labelSpan) labelSpan.textContent = 'Google 登入中…';
      try {
        await loginWithGoogle();
        showToast('Google 登入成功！', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        loginBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = origText || 'Google 帳號登入';
      }
      return;
    }

    const logoutBtn = e.target.closest('#logoutBtn');
    if (logoutBtn) {
      logoutBtn.disabled = true;
      logoutBtn.textContent = '登出中…';
      try {
        await logout();
        showToast('已登出帳號', 'info');
      } catch (err) {
        showToast(err.message || '登出失敗', 'error');
      } finally {
        logoutBtn.disabled = false;
        logoutBtn.textContent = '登出';
      }
    }
  });

  // 4. 左下 AI 投遞箱（點擊開窗 + 支援直接拖曳 <= 6MB PDF）
  const aiDropzone = document.getElementById('aiDropzone');
  aiDropzone?.addEventListener('click', () => openAiIngestModal());
  aiDropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openAiIngestModal();
    }
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    aiDropzone?.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      aiDropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    aiDropzone?.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      aiDropzone.classList.remove('is-dragover');
    });
  });

  aiDropzone?.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      validatePdfFile(file);
      // 直接拖放 PDF：若已登入立即啟動 AI 解析，否則開啟視窗並附檔提示登入
      executeAiIngest({ pdfFile: file, text: '' });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // 5. AI 投遞彈窗內部互動（檔案選擇、拖曳、2 顆一鍵範例按鈕、開始解析）
  document.getElementById('closeAiModalBtn')?.addEventListener('click', closeAiIngestModal);
  document.getElementById('cancelAiModalBtn')?.addEventListener('click', closeAiIngestModal);

  document.getElementById('selectPdfBtn')?.addEventListener('click', () => {
    document.getElementById('aiPdfFileInput')?.click();
  });

  document.getElementById('aiPdfFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    // 立即清空 input value，確保選到超過 6MB 或非 PDF 報錯後仍可再次重選同一檔案觸發 change
    e.target.value = '';
    if (file) attachPdfToModal(file);
  });

  document.getElementById('clearPdfBtn')?.addEventListener('click', () => {
    state.modalSelectedPdfFile = null;
    updateModalPdfUi();
  });

  const modalPdfDrop = document.getElementById('modalPdfDropArea');
  ['dragenter', 'dragover'].forEach((evt) => {
    modalPdfDrop?.addEventListener(evt, (e) => {
      e.preventDefault();
      modalPdfDrop.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    modalPdfDrop?.addEventListener(evt, (e) => {
      e.preventDefault();
      modalPdfDrop.classList.remove('is-dragover');
    });
  });
  modalPdfDrop?.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) attachPdfToModal(file);
  });

  document.getElementById('sampleSyllabusBtn')?.addEventListener('click', () => {
    const textarea = document.getElementById('aiTextInput');
    if (textarea) {
      textarea.value = buildSyllabusSampleText();
      textarea.focus();
      showToast('已帶入「課綱與期中公告範例」，可直接點擊右下開始 AI 解析！', 'info');
    }
  });

  document.getElementById('sampleNotesBtn')?.addEventListener('click', () => {
    const textarea = document.getElementById('aiTextInput');
    if (textarea) {
      textarea.value = buildLectureNotesSampleText();
      textarea.focus();
      showToast('已帶入「作業系統上課筆記範例」，可直接點擊右下開始 AI 解析！', 'info');
    }
  });

  document.getElementById('runAiIngestBtn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const text = document.getElementById('aiTextInput')?.value || '';
    executeAiIngest({
      pdfFile: state.modalSelectedPdfFile,
      text,
      triggerBtn: btn
    });
  });

  // 6. 頂部智慧提醒列互動
  document.getElementById('topAlertBar')?.addEventListener('click', async (e) => {
    const actionBtn = e.target.closest('[data-alert-action]');
    if (!actionBtn) return;
    const action = actionBtn.getAttribute('data-alert-action');

    if (action === 'toggle-collapse') {
      state.isTopAlertCollapsed = !state.isTopAlertCollapsed;
      safeSetStorage(
        STORAGE_KEYS.TOPBAR_COLLAPSED,
        state.isTopAlertCollapsed ? '1' : '0'
      );
      renderAll();
      return;
    }

    if (action === 'switch-mode') {
      const current = resolveTopSmartAlert({
        tasks: state.tasks,
        goals: state.goals,
        forcedMode: state.topAlertForcedMode
      }).activeMode;
      state.topAlertForcedMode = current === 'task' ? 'goal' : 'task';
      renderAll();
      return;
    }

    if (action === 'complete-top-task') {
      const taskId = actionBtn.getAttribute('data-task-id');
      if (!taskId) return;
      actionBtn.disabled = true;
      try {
        await toggleTaskCompletion(taskId);
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'checkin-goal') {
      const goalId = actionBtn.getAttribute('data-goal-id');
      if (!goalId) return;
      actionBtn.disabled = true;
      try {
        await checkinGoalProgress(goalId, true);
      } finally {
        actionBtn.disabled = false;
      }
      return;
    }

    if (action === 'jump-tasks') {
      switchModule('tasks');
      return;
    }

    if (action === 'jump-goals') {
      switchModule('goals');
      return;
    }

    if (action === 'open-ai-modal') {
      openAiIngestModal();
    }
  });

  // 7. AI 辨識確認入庫面板互動（即時編輯同步與批次確認入庫）
  const confirmHost = document.getElementById('aiConfirmSection');

  confirmHost?.addEventListener('input', (e) => {
    const draft = state.pendingIngestDraft;
    if (!draft) return;

    const target = e.target;
    if (target.id === 'confirmCourseNameInput') {
      draft.courseName = target.value;
      return;
    }
    if (target.id === 'confirmGoalSelect') {
      draft.linkedGoalId = target.value;
      return;
    }

    const field = target.getAttribute('data-confirm-field');
    const idx = Number(target.getAttribute('data-idx'));
    if (!field || Number.isNaN(idx)) return;

    if (field === 'task-title' && draft.tasks[idx]) draft.tasks[idx].title = target.value;
    if (field === 'task-type' && draft.tasks[idx]) draft.tasks[idx].type = target.value;
    if (field === 'task-dueDate' && draft.tasks[idx]) draft.tasks[idx].dueDate = target.value;
    if (field === 'task-weight' && draft.tasks[idx]) {
      draft.tasks[idx].weightPercent = clampFinite(target.value, 0, 100, 0);
    }
    if (field === 'task-note' && draft.tasks[idx]) draft.tasks[idx].note = target.value;

    if (field === 'rule-label' && draft.gradingRules[idx]) draft.gradingRules[idx].label = target.value;
    if (field === 'rule-weight' && draft.gradingRules[idx]) {
      draft.gradingRules[idx].weight = clampFinite(target.value, 0, 100, 0);
      refreshConfirmSummaryLabels();
    }

    if (field === 'card-title' && draft.knowledgeCards[idx]) draft.knowledgeCards[idx].title = target.value;
    if (field === 'card-tags' && draft.knowledgeCards[idx]) draft.knowledgeCards[idx].tags = target.value;
    if (field === 'card-summary' && draft.knowledgeCards[idx]) draft.knowledgeCards[idx].summary = target.value;
    if (field === 'card-content' && draft.knowledgeCards[idx]) draft.knowledgeCards[idx].content = target.value;
  });

  confirmHost?.addEventListener('change', (e) => {
    const draft = state.pendingIngestDraft;
    if (!draft) return;
    const target = e.target;

    if (target.id === 'confirmImportRulesToggle') {
      draft.importGradingRules = target.checked;
      renderAiConfirmPanel(confirmHost, draft, state.courses, state.goals);
      return;
    }

    if (target.id === 'confirmGoalSelect') {
      draft.linkedGoalId = target.value;
      return;
    }

    const field = target.getAttribute('data-confirm-field');
    const idx = Number(target.getAttribute('data-idx'));
    if (!field || Number.isNaN(idx)) return;

    if (field === 'task-checked' && draft.tasks[idx]) {
      draft.tasks[idx]._checked = target.checked;
      renderAiConfirmPanel(confirmHost, draft, state.courses, state.goals);
    } else if (field === 'rule-checked' && draft.gradingRules[idx]) {
      draft.gradingRules[idx]._checked = target.checked;
      renderAiConfirmPanel(confirmHost, draft, state.courses, state.goals);
    } else if (field === 'card-checked' && draft.knowledgeCards[idx]) {
      draft.knowledgeCards[idx]._checked = target.checked;
      renderAiConfirmPanel(confirmHost, draft, state.courses, state.goals);
    } else if (field === 'task-type' && draft.tasks[idx]) {
      draft.tasks[idx].type = target.value;
    }
  });

  confirmHost?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-confirm-action]');
    if (!btn || !state.pendingIngestDraft) return;
    const action = btn.getAttribute('data-confirm-action');

    if (action === 'discard') {
      state.pendingIngestDraft = null;
      renderAiConfirmPanel(confirmHost, null);
      showToast('已捨棄此次 AI 解析預覽結果', 'info');
      return;
    }

    if (action === 'add-task-row') {
      state.pendingIngestDraft.tasks.push({
        title: '',
        type: 'assignment',
        dueDate: offsetDateStr(7),
        weightPercent: 0,
        note: '',
        _checked: true
      });
      renderAiConfirmPanel(confirmHost, state.pendingIngestDraft, state.courses, state.goals);
      return;
    }

    if (action === 'add-rule-row') {
      state.pendingIngestDraft.importGradingRules = true;
      state.pendingIngestDraft.gradingRules.push({
        id: `rule_${Date.now()}`,
        label: '',
        weight: 20,
        _checked: true
      });
      renderAiConfirmPanel(confirmHost, state.pendingIngestDraft, state.courses, state.goals);
      return;
    }

    if (action === 'add-card-row') {
      state.pendingIngestDraft.knowledgeCards.push({
        title: '',
        tags: [],
        summary: '',
        content: '',
        _checked: true
      });
      renderAiConfirmPanel(confirmHost, state.pendingIngestDraft, state.courses, state.goals);
      return;
    }

    if (action === 'commit') {
      handleCommitIngestBatch(btn);
    }
  });

  // 8. 四大功能模組容器事件委派
  const moduleHost = document.getElementById('moduleContainer');

  moduleHost?.addEventListener('click', async (e) => {
    /* ----- Tasks 模組事件 ----- */
    const taskFilterBtn = e.target.closest('[data-task-filter]');
    if (taskFilterBtn) {
      state.taskFilterTab = taskFilterBtn.getAttribute('data-task-filter');
      renderActiveModule();
      return;
    }

    const taskActBtn = e.target.closest('[data-task-action]');
    if (taskActBtn) {
      const act = taskActBtn.getAttribute('data-task-action');
      const taskId = taskActBtn.getAttribute('data-task-id');

      if (act === 'open-ai') {
        openAiIngestModal();
        return;
      }
      if (act === 'new') {
        openTaskFormModal(null);
        return;
      }
      if (act === 'edit') {
        const found = state.tasks.find((t) => t.id === taskId);
        if (found) openTaskFormModal(found);
        return;
      }
      if (act === 'delete') {
        if (!ensureLoggedInOrWarn() || !taskId) return;
        taskActBtn.disabled = true;
        try {
          await deleteTask(state.user.uid, taskId);
          state.tasks = state.tasks.filter((t) => t.id !== taskId);
          renderAll();
          showToast('已刪除任務', 'info');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          taskActBtn.disabled = false;
        }
        return;
      }
    }

    /* ----- Grades 模組事件 ----- */
    const gradeActBtn = e.target.closest('[data-grade-action]');
    if (gradeActBtn) {
      const act = gradeActBtn.getAttribute('data-grade-action');

      if (act === 'new-course') {
        openNewCourseModal();
        return;
      }

      if (act === 'select-course') {
        const nextId = gradeActBtn.getAttribute('data-course-id');
        if (nextId && nextId !== state.selectedCourseId) {
          if (state.isGradeDirty && state.user) {
            await persistActiveCourseQuietly();
          }
          state.selectedCourseId = nextId;
          state.isGradeDirty = false;
          renderActiveModule();
        }
        return;
      }

      const activeCourse = state.courses.find((c) => c.id === state.selectedCourseId);
      if (!activeCourse) return;

      if (act === 'preset-target') {
        const val = Number(gradeActBtn.getAttribute('data-target-val')) || 80;
        state.targetScoresMap[activeCourse.id] = val;
        updateGradeSimulationInPlace(activeCourse, val, state.isGradeDirty);
        return;
      }

      if (act === 'add-rule') {
        activeCourse.gradingRules.push({
          id: `rule_${Date.now()}`,
          label: '新配分項目',
          weight: 10,
          score: null
        });
        state.isGradeDirty = true;
        renderActiveModule();
        return;
      }

      if (act === 'remove-rule') {
        const idx = Number(gradeActBtn.getAttribute('data-idx'));
        if (!Number.isNaN(idx)) {
          activeCourse.gradingRules.splice(idx, 1);
          state.isGradeDirty = true;
          renderActiveModule();
        }
        return;
      }

      if (act === 'save-course') {
        if (!ensureLoggedInOrWarn()) return;
        gradeActBtn.disabled = true;
        gradeActBtn.textContent = '⏳ 儲存中...';
        try {
          const saved = await saveCourse(state.user.uid, activeCourse);
          const idx = state.courses.findIndex((c) => c.id === saved.id);
          if (idx >= 0) state.courses[idx] = saved;
          state.isGradeDirty = false;
          renderAll();
          showToast(`已儲存「${saved.name}」的配分與成績！`, 'success');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          gradeActBtn.disabled = false;
          if (!state.isGradeDirty) {
            gradeActBtn.textContent = '💾 儲存配分與成績';
          }
        }
        return;
      }

      if (act === 'delete-course') {
        if (!ensureLoggedInOrWarn()) return;
        const courseId = gradeActBtn.getAttribute('data-course-id');
        if (!courseId) return;
        gradeActBtn.disabled = true;
        try {
          await deleteCourse(state.user.uid, courseId);
          state.courses = state.courses.filter((c) => c.id !== courseId);
          state.selectedCourseId = state.courses[0]?.id || '';
          state.isGradeDirty = false;
          renderAll();
          showToast('已刪除科目配分表', 'info');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          gradeActBtn.disabled = false;
        }
        return;
      }
    }

    /* ----- Notes 與專注閱讀器事件 ----- */
    const noteActEl = e.target.closest('[data-note-action]');
    if (noteActEl) {
      const act = noteActEl.getAttribute('data-note-action');
      const noteId = noteActEl.getAttribute('data-note-id');

      if (act === 'open-ai') {
        openAiIngestModal();
        return;
      }
      if (act === 'new') {
        openNoteFormModal(null);
        return;
      }
      if (act === 'open-reader' && noteId) {
        state.activeNoteId = noteId;
        renderActiveModule();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (act === 'back-to-list') {
        state.activeNoteId = null;
        if (state.isFocusMode) {
          state.isFocusMode = false;
          applyLayoutClasses();
        }
        renderActiveModule();
        return;
      }
      if (act === 'toggle-focus-mode') {
        setFocusMode(!state.isFocusMode);
        return;
      }
      if (act === 'edit' && noteId) {
        const found = state.notes.find((n) => n.id === noteId);
        if (found) openNoteFormModal(found);
        return;
      }
      if (act === 'delete' && noteId) {
        if (!ensureLoggedInOrWarn()) return;
        noteActEl.disabled = true;
        try {
          await deleteNote(state.user.uid, noteId);
          state.notes = state.notes.filter((n) => n.id !== noteId);
          state.activeNoteId = null;
          state.isFocusMode = false;
          renderAll();
          showToast('已刪除知識筆記', 'info');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          noteActEl.disabled = false;
        }
        return;
      }
    }

    /* ----- Goals 長期目標模組事件 ----- */
    const goalActBtn = e.target.closest('[data-goal-action]');
    if (goalActBtn && goalActBtn.tagName === 'BUTTON') {
      const act = goalActBtn.getAttribute('data-goal-action');
      const goalId = goalActBtn.getAttribute('data-goal-id');

      if (act === 'new') {
        openGoalFormModal(null);
        return;
      }
      if (act === 'edit' && goalId) {
        const found = state.goals.find((g) => g.id === goalId);
        if (found) openGoalFormModal(found);
        return;
      }
      if (act === 'checkin' && goalId) {
        goalActBtn.disabled = true;
        try {
          await checkinGoalProgress(goalId, false);
        } finally {
          goalActBtn.disabled = false;
        }
        return;
      }
      if (act === 'quick-add-ms' && goalId) {
        if (!ensureLoggedInOrWarn()) return;
        const input = document.querySelector(`[data-goal-quick-input="${CSS.escape(goalId)}"]`);
        const text = input?.value.trim();
        if (!text) {
          showToast('請輸入要新增的里程碑內容', 'warning');
          input?.focus();
          return;
        }
        const goal = state.goals.find((g) => g.id === goalId);
        if (!goal) return;

        goalActBtn.disabled = true;
        try {
          const saved = await saveGoal(state.user.uid, {
            ...goal,
            lastActionAt: getTodayDateStr(),
            milestones: [
              ...(goal.milestones || []),
              { id: `ms_${Date.now()}`, text, done: false }
            ]
          });
          const idx = state.goals.findIndex((g) => g.id === goalId);
          if (idx >= 0) state.goals[idx] = saved;
          renderAll();
          showToast('已新增里程碑並更新推進紀錄', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          goalActBtn.disabled = false;
        }
        return;
      }
      if (act === 'delete' && goalId) {
        if (!ensureLoggedInOrWarn()) return;
        goalActBtn.disabled = true;
        try {
          await deleteGoal(state.user.uid, goalId);
          state.goals = state.goals.filter((g) => g.id !== goalId);
          renderAll();
          showToast('已刪除長期目標', 'info');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          goalActBtn.disabled = false;
        }
      }
    }
  });

  // Checkbox change 與下拉選單篩選
  moduleHost?.addEventListener('change', async (e) => {
    const target = e.target;

    if (target.matches('[data-task-action="toggle"]')) {
      const taskId = target.getAttribute('data-task-id');
      if (!taskId) return;
      target.disabled = true;
      try {
        await toggleTaskCompletion(taskId);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'taskCourseFilterSelect') {
      state.taskCourseFilter = target.value;
      renderActiveModule();
      return;
    }

    if (target.id === 'noteCourseFilterSelect') {
      state.noteCourseFilter = target.value;
      renderActiveModule();
      return;
    }

    if (target.id === 'noteTagFilterSelect') {
      state.noteTagFilter = target.value;
      renderActiveModule();
      return;
    }

    // 長期目標里程碑勾選：自動更新 lastActionAt 為今日（含 disabled try...finally 防連點）
    if (target.matches('[data-goal-action="toggle-milestone"]')) {
      if (!ensureLoggedInOrWarn()) {
        renderAll();
        return;
      }
      const goalId = target.getAttribute('data-goal-id');
      const msId = target.getAttribute('data-ms-id');
      const goal = state.goals.find((g) => g.id === goalId);
      if (!goal) return;

      const nextDone = target.checked;
      const updatedMilestones = (goal.milestones || []).map((m) =>
        m.id === msId ? { ...m, done: nextDone } : m
      );

      target.disabled = true;
      try {
        const saved = await saveGoal(state.user.uid, {
          ...goal,
          lastActionAt: nextDone ? getTodayDateStr() : goal.lastActionAt,
          milestones: updatedMilestones
        });
        const idx = state.goals.findIndex((g) => g.id === goalId);
        if (idx >= 0) state.goals[idx] = saved;
        renderAll();
      } catch (err) {
        showToast(err.message, 'error');
        renderAll();
      } finally {
        target.disabled = false;
      }
    }
  });

  // 即時輸入事件（成績試算即時反推不失焦、筆記即時搜尋）
  moduleHost?.addEventListener('input', (e) => {
    const target = e.target;

    // 成績試算頁：即時滑桿與分數編輯
    if (state.activeModule === 'grades') {
      const activeCourse = state.courses.find((c) => c.id === state.selectedCourseId);
      if (!activeCourse) return;

      if (target.id === 'gradeTargetSlider') {
        const targetVal = Number(target.value) || 0;
        state.targetScoresMap[activeCourse.id] = targetVal;
        updateGradeSimulationInPlace(activeCourse, targetVal, state.isGradeDirty);
        return;
      }

      const courseInputType = target.getAttribute('data-grade-input');
      if (courseInputType === 'course-name') {
        activeCourse.name = target.value;
        state.isGradeDirty = true;
        updateGradeSimulationInPlace(
          activeCourse,
          state.targetScoresMap[activeCourse.id] ?? 80,
          true
        );
        return;
      }
      if (courseInputType === 'course-credits') {
        activeCourse.credits = clampFinite(target.value, 0, 20, 0);
        state.isGradeDirty = true;
        updateGradeSimulationInPlace(
          activeCourse,
          state.targetScoresMap[activeCourse.id] ?? 80,
          true
        );
        return;
      }

      const ruleField = target.getAttribute('data-grade-rule-field');
      if (ruleField) {
        const idx = Number(target.getAttribute('data-idx'));
        const rule = activeCourse.gradingRules?.[idx];
        if (!rule) return;

        if (ruleField === 'label') {
          rule.label = target.value;
        } else if (ruleField === 'weight') {
          rule.weight = clampFinite(target.value, 0, 100, 0);
        } else if (ruleField === 'score') {
          const rawStr = String(target.value).trim();
          const parsedScore = Number(rawStr);
          rule.score =
            rawStr === '' || !Number.isFinite(parsedScore)
              ? null
              : Math.min(Math.max(parsedScore, 0), 100);
        }

        state.isGradeDirty = true;
        updateGradeSimulationInPlace(
          activeCourse,
          state.targetScoresMap[activeCourse.id] ?? 80,
          true
        );
        return;
      }
    }

    // 知識儲存庫即時搜尋（保留搜尋框游標位置）
    if (target.id === 'noteSearchInput') {
      const cursor = target.selectionStart;
      state.noteSearchQuery = target.value;
      renderActiveModule();
      const restored = document.getElementById('noteSearchInput');
      if (restored) {
        restored.focus();
        if (typeof cursor === 'number') {
          restored.setSelectionRange(cursor, cursor);
        }
      }
    }
  });

  // 長期目標快速輸入框支援按 Enter 新增
  moduleHost?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-goal-quick-input]')) {
      e.preventDefault();
      const goalId = e.target.getAttribute('data-goal-quick-input');
      const btn = moduleHost.querySelector(
        `[data-goal-action="quick-add-ms"][data-goal-id="${CSS.escape(goalId)}"]`
      );
      btn?.click();
    }
  });

  // 9. 通用彈窗關閉與全域快捷鍵（Esc 關閉彈窗或退出專注模式）
  document.getElementById('closeGenericModalBtn')?.addEventListener('click', closeGenericModal);
  document.getElementById('genericModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'genericModal' || e.target.closest('[data-close-generic]')) {
      closeGenericModal();
    }
  });
  document.getElementById('aiIngestModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'aiIngestModal') {
      closeAiIngestModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const genericModal = document.getElementById('genericModal');
    const aiModal = document.getElementById('aiIngestModal');

    if (genericModal && !genericModal.hidden) {
      closeGenericModal();
      return;
    }
    if (aiModal && !aiModal.hidden) {
      closeAiIngestModal();
      return;
    }
    if (state.isFocusMode) {
      setFocusMode(false);
      showToast('已退出專注閱讀模式', 'info');
    }
  });
}

function refreshConfirmSummaryLabels() {
  const draft = state.pendingIngestDraft;
  if (!draft) return;

  const checkedRulesWeight = (draft.gradingRules || [])
    .filter((r) => r._checked !== false)
    .reduce((sum, r) => sum + (Number(r.weight) || 0), 0);
  const rounded = Math.round(checkedRulesWeight * 10) / 10;

  const weightBadges = document.querySelectorAll('#aiConfirmSection .confirm-block-title .tabular-nums');
  if (weightBadges[0]) {
    weightBadges[0].textContent = `已勾選小計 ${rounded}%`;
    weightBadges[0].className = `badge ${Math.abs(rounded - 100) < 0.01 ? 'badge-success' : 'badge-warning'} tabular-nums`;
  }
}

/* ==========================================================================
   10. 啟動入口
   ========================================================================== */

function bootstrap() {
  bindGlobalEvents();
  renderAll();
  initAuthAndDataSync();
}

bootstrap();
