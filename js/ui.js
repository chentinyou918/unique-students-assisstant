/**
 * js/ui.js
 * FocusTerm 畫面渲染層：四模組視圖、頂部智慧提醒列、AI 辨識確認入庫面板、零干擾專注閱讀器與彈窗表單
 */

import {
  getTodayDateStr,
  sortTasksByDanger,
  sortGoalsByStagnation,
  calculateCourseGradeSimulation
} from './engine.js';

/* ==========================================================================
   HTML 跳脫與輕量排版安全格式化
   ========================================================================== */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 將純文字筆記安全轉換為易讀的單欄閱讀排版（支援標題、條列清單、粗體、行內程式碼與段落）
 */
function formatReadableNoteContent(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const htmlParts = [];
  let inList = false;

  const closeListIfNeeded = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  const formatInline = (text) => {
    let safe = escapeHtml(text);
    safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/`([^`]+)`/g, '<code>$1</code>');
    return safe;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeListIfNeeded();
      continue;
    }

    if (/^###\s+(.+)/.test(trimmed)) {
      closeListIfNeeded();
      htmlParts.push(`<h4>${formatInline(trimmed.replace(/^###\s+/, ''))}</h4>`);
      continue;
    }

    if (/^#{1,2}\s+(.+)/.test(trimmed)) {
      closeListIfNeeded();
      htmlParts.push(`<h3>${formatInline(trimmed.replace(/^#{1,2}\s+/, ''))}</h3>`);
      continue;
    }

    if (/^[-*•]\s+(.+)/.test(trimmed) || /^\d+[.)、]\s+(.+)/.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      const itemText = trimmed
        .replace(/^[-*•]\s+/, '')
        .replace(/^\d+[.)、]\s+/, '');
      htmlParts.push(`<li>${formatInline(itemText)}</li>`);
      continue;
    }

    closeListIfNeeded();
    htmlParts.push(`<p>${formatInline(trimmed)}</p>`);
  }

  closeListIfNeeded();

  if (htmlParts.length === 0) {
    return '<p class="alert-submeta">（尚無詳細內文，可點擊右上角「編輯筆記」補充內容。）</p>';
  }
  return htmlParts.join('');
}

/* ==========================================================================
   Toast 非阻塞提示訊息
   ========================================================================== */

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const el = document.createElement('div');
  const typeClass =
    type === 'success'
      ? 'is-success'
      : type === 'error'
        ? 'is-error'
        : type === 'warning'
          ? 'is-warning'
          : '';
  el.className = `toast-item ${typeClass}`.trim();
  el.textContent = String(message || '');
  container.appendChild(el);

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 200ms ease';
    setTimeout(() => el.remove(), 220);
  }, 3600);
}

/* ==========================================================================
   左側導覽列（NAV_MODULES）與底部 Google 登入區
   ========================================================================== */

const MODULE_ICONS = {
  tasks: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg>`,
  grades: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  notes: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  goals: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>`
};

export function renderSidebarNav(container, navModules, activeModuleId, badgeCounts = {}) {
  if (!container) return;
  container.innerHTML = navModules
    .map((mod) => {
      const isActive = mod.id === activeModuleId;
      const count = badgeCounts[mod.id] ?? 0;
      const iconSvg = MODULE_ICONS[mod.icon] || MODULE_ICONS.notes;
      return `
        <button
          type="button"
          class="nav-item-btn ${isActive ? 'is-active' : ''}"
          data-nav-module="${escapeHtml(mod.id)}"
          aria-current="${isActive ? 'page' : 'false'}"
        >
          <span class="nav-item-left">
            <span class="nav-item-icon" aria-hidden="true">${iconSvg}</span>
            <span>${escapeHtml(mod.label)}</span>
          </span>
          <span class="nav-item-badge">${Number(count) || 0}</span>
        </button>
      `;
    })
    .join('');
}

export function renderAuthSection(container, user) {
  if (!container) return;

  if (!user) {
    container.innerHTML = `
      <button type="button" id="googleLoginBtn" class="btn btn-outline btn-block">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M21.35 11.1H12v2.9h5.35c-.25 1.4-1.05 2.58-2.25 3.38v2.8h3.64c2.13-1.96 3.36-4.85 3.36-8.28 0-.56-.05-1.1-.15-1.6zM12 22c2.97 0 5.46-.98 7.28-2.66l-3.64-2.8c-.99.66-2.26 1.06-3.64 1.06-2.8 0-5.17-1.89-6.02-4.43H2.22v2.88A9.99 9.99 0 0 0 12 22zM5.98 13.17a6.03 6.03 0 0 1 0-3.84V6.45H2.22a9.99 9.99 0 0 0 0 9.1l3.76-2.38zM12 5.98c1.62 0 3.07.56 4.21 1.65l3.15-3.15C17.45 2.69 14.97 1.7 12 1.7A9.99 9.99 0 0 0 2.22 6.45l3.76 2.88c.85-2.54 3.22-4.35 6.02-4.35z"/>
        </svg>
        <span>Google 帳號登入</span>
      </button>
    `;
    return;
  }

  const initial = String(user.displayName || 'U').trim().charAt(0).toUpperCase();
  const avatarHtml = user.photoURL
    ? `<img src="${escapeHtml(user.photoURL)}" alt="" class="auth-avatar" referrerpolicy="no-referrer" />`
    : `<div class="auth-avatar">${escapeHtml(initial)}</div>`;

  container.innerHTML = `
    <div class="auth-user-row">
      <div class="auth-user-info">
        ${avatarHtml}
        <div class="auth-meta">
          <div class="auth-name" title="${escapeHtml(user.displayName)}">${escapeHtml(user.displayName)}</div>
          <div class="auth-email" title="${escapeHtml(user.email)}">${escapeHtml(user.email)}</div>
        </div>
      </div>
      <button type="button" id="logoutBtn" class="btn btn-ghost btn-sm" title="登出帳號">登出</button>
    </div>
  `;
}

/* ==========================================================================
   頂部可收合智慧提醒列（SPEC 2.1）
   ========================================================================== */

export function renderTopAlertBar(container, { alertInfo, isCollapsed, isLoggedIn }) {
  if (!container) return;
  container.classList.toggle('is-collapsed', Boolean(isCollapsed));

  if (isCollapsed) {
    let brief = '智慧提醒已收合';
    if (alertInfo.activeMode === 'task' && alertInfo.topTask) {
      brief = `${alertInfo.topTask._eval.urgencyLabel}：${alertInfo.topTask.title}`;
    } else if (alertInfo.activeMode === 'goal' && alertInfo.mostStagnantGoal) {
      brief = `目標提醒：${alertInfo.mostStagnantGoal.title}（${alertInfo.mostStagnantGoal._eval.stagnantLabel}）`;
    }

    container.innerHTML = `
      <div class="alert-inner">
        <div class="alert-main">
          <span class="alert-submeta">🔔 ${escapeHtml(brief)}</span>
        </div>
        <div class="alert-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-alert-action="toggle-collapse">
            展開提醒列 ▾
          </button>
        </div>
      </div>
    `;
    return;
  }

  if (alertInfo.activeMode === 'task' && alertInfo.topTask) {
    const task = alertInfo.topTask;
    const ev = task._eval;
    const pillClass = ev.urgencyLevel === 'critical' ? 'is-critical' : 'is-warning';
    const weightText = task.weightPercent > 0 ? ` · 佔總成績 ${task.weightPercent}%` : '';

    container.innerHTML = `
      <div class="alert-inner">
        <div class="alert-main tabular-nums">
          <span class="alert-pill ${pillClass}">🔥 ${escapeHtml(ev.urgencyLabel)}</span>
          <span class="alert-headline">${escapeHtml(task.title)}</span>
          <span class="alert-submeta">
            科目：${escapeHtml(task.courseName)}${escapeHtml(weightText)}${task.dueDate ? ` · 截止 ${escapeHtml(task.dueDate)}` : ''}
          </span>
        </div>
        <div class="alert-actions">
          <button type="button" class="btn btn-soft btn-sm" data-alert-action="complete-top-task" data-task-id="${escapeHtml(task.id)}">
            ✓ 標記完成
          </button>
          <button type="button" class="btn btn-ghost btn-sm" data-alert-action="jump-tasks">
            前往排程
          </button>
          ${
            alertInfo.canSwitch
              ? `<button type="button" class="btn btn-ghost btn-sm" data-alert-action="switch-mode" title="切換顯示長期目標">⇄ 看長期目標</button>`
              : ''
          }
          <button type="button" class="icon-btn" data-alert-action="toggle-collapse" title="收合提醒列" aria-label="收合提醒列">▴</button>
        </div>
      </div>
    `;
    return;
  }

  if (alertInfo.activeMode === 'goal' && alertInfo.mostStagnantGoal) {
    const goal = alertInfo.mostStagnantGoal;
    const ev = goal._eval;
    const nextStepText = ev.nextMilestone
      ? `下一步：${ev.nextMilestone.text}`
      : '可新增下一步具體里程碑';
    const goalPillClass = ev.stagnantDays > 0 ? 'is-warning' : 'is-calm';

    container.innerHTML = `
      <div class="alert-inner">
        <div class="alert-main tabular-nums">
          <span class="alert-pill ${goalPillClass}">🎯 ${escapeHtml(ev.stagnantLabel)}</span>
          <span class="alert-headline">${escapeHtml(goal.title)}</span>
          <span class="alert-submeta">${escapeHtml(nextStepText)}（進度 ${ev.progressPercent}%）</span>
        </div>
        <div class="alert-actions">
          <button type="button" class="btn btn-soft btn-sm" data-alert-action="checkin-goal" data-goal-id="${escapeHtml(goal.id)}">
            ⚡ 一鍵打卡推進
          </button>
          <button type="button" class="btn btn-ghost btn-sm" data-alert-action="jump-goals">
            前往目標
          </button>
          ${
            alertInfo.canSwitch
              ? `<button type="button" class="btn btn-ghost btn-sm" data-alert-action="switch-mode" title="切換顯示待辦任務">⇄ 看待辦任務</button>`
              : ''
          }
          <button type="button" class="icon-btn" data-alert-action="toggle-collapse" title="收合提醒列" aria-label="收合提醒列">▴</button>
        </div>
      </div>
    `;
    return;
  }

  // 空狀態或尚未登入
  container.innerHTML = `
    <div class="alert-inner">
      <div class="alert-main">
        <span class="alert-pill is-calm">✨ 學期節奏穩定</span>
        <span class="alert-submeta">
          ${
            isLoggedIn
              ? '未來 3 天內無緊急考試作業，可點擊左下「AI 智慧投遞箱」匯入課綱或上課筆記。'
              : '請先於左下角登入 Google 帳號，即可啟用 AI 課綱解析與個人雲端學期同步。'
          }
        </span>
      </div>
      <div class="alert-actions">
        <button type="button" class="btn btn-soft btn-sm" data-alert-action="open-ai-modal">
          ✨ 開啟 AI 投遞箱
        </button>
        <button type="button" class="icon-btn" data-alert-action="toggle-collapse" title="收合提醒列" aria-label="收合提醒列">▴</button>
      </div>
    </div>
  `;
}

/* ==========================================================================
   AI 解析期間分階段進度卡片與辨識確認入庫面板
   ========================================================================== */

export function renderAiLoadingBanner(container, stageIndex = 0, stageLabel = '上傳資料中…') {
  if (!container) return;
  const steps = ['上傳資料中…', 'AI 正在拆解結構…', '整理確認卡片…'];
  container.hidden = false;
  container.innerHTML = `
    <div class="surface-card" style="border-color:var(--accent-border);background:var(--accent-soft);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span class="badge badge-accent">⏳ AI 運作中</span>
          <strong style="font-size:14.5px;color:var(--text-primary);">${escapeHtml(stageLabel)}</strong>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;">
          ${steps
            .map((step, idx) => {
              const isCurrent = idx === stageIndex;
              const isPassed = idx < stageIndex;
              const badgeCls = isCurrent
                ? 'badge-accent'
                : isPassed
                  ? 'badge-success'
                  : 'badge-completed';
              const prefix = isPassed ? '✓ ' : `${idx + 1}. `;
              return `<span class="badge ${badgeCls}">${escapeHtml(prefix + step)}</span>`;
            })
            .join('<span style="color:var(--text-faint);">→</span>')}
        </div>
      </div>
    </div>
  `;
}

export function renderAiConfirmPanel(container, draft, existingCourses = [], existingGoals = []) {
  if (!container) return;

  if (!draft) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }

  container.hidden = false;

  const courseOptionsHtml = existingCourses
    .map((c) => `<option value="${escapeHtml(c.name)}"></option>`)
    .join('');

  const goalOptionsHtml = [
    `<option value="">（不關聯長期目標）</option>`,
    ...existingGoals.map(
      (g) =>
        `<option value="${escapeHtml(g.id)}" ${
          draft.linkedGoalId === g.id ? 'selected' : ''
        }>🎯 ${escapeHtml(g.title)}</option>`
    )
  ].join('');

  const checkedRulesWeight = (draft.gradingRules || [])
    .filter((r) => r._checked !== false)
    .reduce((sum, r) => sum + (Number(r.weight) || 0), 0);
  const roundedRulesWeight = Math.round(checkedRulesWeight * 10) / 10;

  const checkedTasksCount = (draft.tasks || []).filter((t) => t._checked !== false).length;
  const checkedRulesCount = draft.importGradingRules
    ? (draft.gradingRules || []).filter((r) => r._checked !== false).length
    : 0;
  const checkedCardsCount = (draft.knowledgeCards || []).filter((k) => k._checked !== false).length;
  const isAllEmpty =
    (draft.tasks || []).length === 0 &&
    (draft.gradingRules || []).length === 0 &&
    (draft.knowledgeCards || []).length === 0;

  container.innerHTML = `
    <div class="ai-confirm-panel">
      <div class="ai-confirm-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="badge badge-accent">✨ AI 解析預覽（尚未寫入資料庫）</span>
          </div>
          <h2 style="margin:6px 0 2px;font-size:18px;">請檢查、微調並勾選要入庫的學期資料</h2>
          <p class="page-subtitle">確認無誤後點擊下方「確認入庫」，系統才會批次寫入您的 Cloud Firestore。</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-confirm-action="discard">
          ✕ 捨棄此次結果
        </button>
      </div>

      <div class="ai-confirm-body">
        ${
          isAllEmpty
            ? `<div class="reverse-result-banner is-challenging" style="margin-top:0;">
                ⚠️ 此次提供的內容未偵測到明確的任務排程、配分規則或知識重點。您可在下方手動補登項目後入庫，或點擊右上「捨棄此次結果」重新提供更完整的內容。
              </div>`
            : ''
        }
        <!-- 歸屬科目與長期目標關聯 -->
        <div class="form-row">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="confirmCourseNameInput">歸屬科目名稱（可選擇現有科目或輸入新課名）</label>
            <input
              type="text"
              id="confirmCourseNameInput"
              class="form-input"
              list="confirmCourseDatalist"
              value="${escapeHtml(draft.courseName)}"
              placeholder="例如：資料結構與演算法"
            />
            <datalist id="confirmCourseDatalist">${courseOptionsHtml}</datalist>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="confirmGoalSelect">關聯長期目標（選填，完成任務時自動更新推進日）</label>
            <select id="confirmGoalSelect" class="form-select">
              ${goalOptionsHtml}
            </select>
          </div>
        </div>

        <!-- 區塊 1：任務與考試清單 -->
        <div class="confirm-block">
          <div class="confirm-block-header">
            <div class="confirm-block-title">
              <span>📅 辨識出的考試／作業／待辦事項</span>
              <span class="badge badge-neutral">${checkedTasksCount} / ${(draft.tasks || []).length} 項已勾選</span>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-confirm-action="add-task-row">
              + 手動補一列任務
            </button>
          </div>

          ${
            (draft.tasks || []).length === 0
              ? `<p class="alert-submeta" style="margin:0;">此次內容未偵測到明確考試或作業時程，亦可點擊右上按鈕手動補登。</p>`
              : (draft.tasks || [])
                  .map(
                    (t, idx) => `
                    <div class="confirm-item-row" data-confirm-task-idx="${idx}">
                      <input
                        type="checkbox"
                        class="task-checkbox"
                        data-confirm-field="task-checked"
                        data-idx="${idx}"
                        ${t._checked !== false ? 'checked' : ''}
                      />
                      <div class="confirm-item-fields">
                        <div class="confirm-task-grid">
                          <input
                            type="text"
                            class="form-input"
                            data-confirm-field="task-title"
                            data-idx="${idx}"
                            value="${escapeHtml(t.title)}"
                            placeholder="任務或考試名稱"
                          />
                          <select class="form-select" data-confirm-field="task-type" data-idx="${idx}">
                            <option value="exam" ${t.type === 'exam' ? 'selected' : ''}>考試測驗</option>
                            <option value="assignment" ${t.type === 'assignment' ? 'selected' : ''}>作業專題</option>
                            <option value="other" ${t.type === 'other' ? 'selected' : ''}>其他待辦</option>
                          </select>
                          <input
                            type="date"
                            class="form-input"
                            data-confirm-field="task-dueDate"
                            data-idx="${idx}"
                            value="${escapeHtml(t.dueDate)}"
                          />
                          <input
                            type="number"
                            class="form-input"
                            data-confirm-field="task-weight"
                            data-idx="${idx}"
                            min="0"
                            max="100"
                            step="0.5"
                            value="${Number(t.weightPercent) || 0}"
                            placeholder="佔分 %"
                            title="佔學期總分百分比"
                          />
                        </div>
                        <input
                          type="text"
                          class="form-input"
                          data-confirm-field="task-note"
                          data-idx="${idx}"
                          value="${escapeHtml(t.note || '')}"
                          placeholder="範圍或補充說明（選填）"
                        />
                      </div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>

        <!-- 區塊 2：學期配分規則 -->
        <div class="confirm-block">
          <div class="confirm-block-header">
            <label class="confirm-block-title" style="cursor:pointer;">
              <input
                type="checkbox"
                id="confirmImportRulesToggle"
                class="task-checkbox"
                style="margin-top:0;"
                ${draft.importGradingRules ? 'checked' : ''}
              />
              <span>📊 匯入／更新此科目學期配分規則</span>
              <span class="badge ${Math.abs(roundedRulesWeight - 100) < 0.01 ? 'badge-success' : 'badge-warning'} tabular-nums">
                已勾選小計 ${roundedRulesWeight}%
              </span>
            </label>
            <button type="button" class="btn btn-outline btn-sm" data-confirm-action="add-rule-row">
              + 新增配分項目
            </button>
          </div>

          ${
            (draft.gradingRules || []).length === 0
              ? `<p class="alert-submeta" style="margin:0;">此次內容未提及學期成績配分比例。</p>`
              : (draft.gradingRules || [])
                  .map(
                    (r, idx) => `
                    <div class="confirm-item-row" data-confirm-rule-idx="${idx}">
                      <input
                        type="checkbox"
                        class="task-checkbox"
                        data-confirm-field="rule-checked"
                        data-idx="${idx}"
                        ${r._checked !== false ? 'checked' : ''}
                      />
                      <div class="confirm-item-fields">
                        <div class="confirm-rule-grid">
                          <input
                            type="text"
                            class="form-input"
                            data-confirm-field="rule-label"
                            data-idx="${idx}"
                            value="${escapeHtml(r.label)}"
                            placeholder="配分項目（如：期中考）"
                          />
                          <input
                            type="number"
                            class="form-input"
                            data-confirm-field="rule-weight"
                            data-idx="${idx}"
                            min="0"
                            max="100"
                            step="0.5"
                            value="${Number(r.weight) || 0}"
                            placeholder="佔比 %"
                          />
                        </div>
                      </div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>

        <!-- 區塊 3：知識筆記卡 -->
        <div class="confirm-block">
          <div class="confirm-block-header">
            <div class="confirm-block-title">
              <span>📚 提煉出的知識筆記卡</span>
              <span class="badge badge-neutral">${checkedCardsCount} / ${(draft.knowledgeCards || []).length} 張已勾選</span>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-confirm-action="add-card-row">
              + 新增知識卡
            </button>
          </div>

          ${
            (draft.knowledgeCards || []).length === 0
              ? `<p class="alert-submeta" style="margin:0;">此次內容無課程概念筆記卡。</p>`
              : (draft.knowledgeCards || [])
                  .map(
                    (card, idx) => `
                    <div class="confirm-item-row" data-confirm-card-idx="${idx}">
                      <input
                        type="checkbox"
                        class="task-checkbox"
                        data-confirm-field="card-checked"
                        data-idx="${idx}"
                        ${card._checked !== false ? 'checked' : ''}
                      />
                      <div class="confirm-item-fields">
                        <div class="form-row">
                          <input
                            type="text"
                            class="form-input"
                            data-confirm-field="card-title"
                            data-idx="${idx}"
                            value="${escapeHtml(card.title)}"
                            placeholder="知識卡標題"
                          />
                          <input
                            type="text"
                            class="form-input"
                            data-confirm-field="card-tags"
                            data-idx="${idx}"
                            value="${escapeHtml(Array.isArray(card.tags) ? card.tags.join(', ') : card.tags || '')}"
                            placeholder="標籤（以逗號分隔）"
                          />
                        </div>
                        <input
                          type="text"
                          class="form-input"
                          data-confirm-field="card-summary"
                          data-idx="${idx}"
                          value="${escapeHtml(card.summary || '')}"
                          placeholder="一句話核心摘要"
                        />
                        <textarea
                          class="form-textarea"
                          rows="4"
                          data-confirm-field="card-content"
                          data-idx="${idx}"
                          placeholder="詳細重點整理內文"
                        >${escapeHtml(card.content || '')}</textarea>
                      </div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>
      </div>

      <div class="ai-confirm-footer">
        <span id="confirmSummaryCountText" class="alert-submeta tabular-nums">
          即將入庫：${checkedTasksCount} 項任務 · ${checkedRulesCount} 項配分規則 · ${checkedCardsCount} 張知識筆記卡
        </span>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn btn-ghost" data-confirm-action="discard">取消</button>
          <button type="button" id="commitConfirmBatchBtn" class="btn btn-primary" data-confirm-action="commit">
            ✓ 確認入庫（批次寫入）
          </button>
        </div>
      </div>
    </div>
  `;
}

/* ==========================================================================
   模組 1：任務排程視圖（Tasks）
   ========================================================================== */

export function renderTasksModule(
  container,
  { tasks = [], courses = [], goals = [], filterTab = 'active', courseFilter = 'all', isLoggedIn }
) {
  if (!container) return;

  const todayStr = getTodayDateStr();
  const rankedTasks = sortTasksByDanger(tasks, todayStr);
  const goalMap = new Map(goals.map((g) => [g.id, g.title]));

  // 蒐集所有出現過的科目
  const courseSet = new Set(courses.map((c) => c.name));
  for (const t of tasks) {
    if (t.courseName) courseSet.add(t.courseName);
  }
  const allCourseNames = [...courseSet].sort((a, b) => a.localeCompare(b, 'zh-Hant'));

  const filteredTasks = rankedTasks.filter((t) => {
    if (courseFilter !== 'all' && t.courseName !== courseFilter) return false;
    if (filterTab === 'active') return !t.completed;
    if (filterTab === 'urgent') {
      return !t.completed && (t._eval.urgencyLevel === 'critical' || (t._eval.daysRemaining !== null && t._eval.daysRemaining <= 7));
    }
    if (filterTab === 'completed') return Boolean(t.completed);
    return true;
  });

  const typeLabelMap = {
    exam: '考試測驗',
    assignment: '作業專題',
    other: '待辦事項'
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">任務排程</h1>
        <p class="page-subtitle">由確定性引擎依「剩餘天數 × 學期佔分權重」自動排序危急優先級。</p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn btn-soft" data-task-action="open-ai">✨ AI 匯入課綱公告</button>
        <button type="button" class="btn btn-primary" data-task-action="new">+ 新增任務</button>
      </div>
    </div>

    <div class="toolbar-row">
      <div class="segmented-tabs" role="tablist">
        <button type="button" class="tab-pill ${filterTab === 'active' ? 'is-active' : ''}" data-task-filter="active">
          待完成 (${rankedTasks.filter((t) => !t.completed).length})
        </button>
        <button type="button" class="tab-pill ${filterTab === 'urgent' ? 'is-active' : ''}" data-task-filter="urgent">
          近 7 天危急 (${rankedTasks.filter((t) => !t.completed && (t._eval.urgencyLevel === 'critical' || (t._eval.daysRemaining !== null && t._eval.daysRemaining <= 7))).length})
        </button>
        <button type="button" class="tab-pill ${filterTab === 'completed' ? 'is-active' : ''}" data-task-filter="completed">
          已完成 (${rankedTasks.filter((t) => t.completed).length})
        </button>
        <button type="button" class="tab-pill ${filterTab === 'all' ? 'is-active' : ''}" data-task-filter="all">
          全部 (${rankedTasks.length})
        </button>
      </div>

      <div>
        <select id="taskCourseFilterSelect" class="form-select" style="min-width:170px;padding:6px 10px;font-size:13px;">
          <option value="all">所有科目</option>
          ${allCourseNames
            .map(
              (name) =>
                `<option value="${escapeHtml(name)}" ${courseFilter === name ? 'selected' : ''}>${escapeHtml(name)}</option>`
            )
            .join('')}
        </select>
      </div>
    </div>

    ${
      filteredTasks.length === 0
        ? `
          <div class="empty-state">
            <div class="empty-state-icon">📅</div>
            <h3 class="empty-state-title">目前此篩選條件下沒有任務</h3>
            <p class="empty-state-desc">
              ${
                isLoggedIn
                  ? '您可以手動新增考試與作業，或點擊左下角「AI 智慧投遞箱」拖曳課綱 PDF／試用一鍵範例自動建立排程。'
                  : '請先點擊左下角「Google 帳號登入」，即可建立或透過 AI 匯入學期任務排程。'
              }
            </p>
            <button type="button" class="btn btn-primary" data-task-action="new">+ 手動新增第一筆任務</button>
          </div>
        `
        : `
          <div class="task-list tabular-nums">
            ${filteredTasks
              .map((task) => {
                const ev = task._eval;
                const cardClass = task.completed
                  ? 'is-completed'
                  : ev.urgencyLevel === 'critical'
                    ? 'is-critical'
                    : ev.urgencyLevel === 'warning'
                      ? 'is-warning'
                      : '';

                const urgencyBadgeClass = task.completed
                  ? 'badge-completed'
                  : ev.urgencyLevel === 'critical'
                    ? 'badge-critical'
                    : ev.urgencyLevel === 'warning'
                      ? 'badge-warning'
                      : 'badge-neutral';

                const linkedGoalTitle = task.linkedGoalId ? goalMap.get(task.linkedGoalId) : '';

                return `
                  <article class="task-card ${cardClass}">
                    <div class="task-left">
                      <input
                        type="checkbox"
                        class="task-checkbox"
                        data-task-action="toggle"
                        data-task-id="${escapeHtml(task.id)}"
                        ${task.completed ? 'checked' : ''}
                        aria-label="切換完成狀態"
                      />
                      <div class="task-content">
                        <div class="task-title-row">
                          <span class="badge ${urgencyBadgeClass}">${escapeHtml(ev.urgencyLabel)}</span>
                          <span class="task-title">${escapeHtml(task.title)}</span>
                          ${
                            task.weightPercent > 0
                              ? `<span class="badge badge-accent">佔總分 ${task.weightPercent}%</span>`
                              : ''
                          }
                        </div>
                        <div class="task-meta-row">
                          <span class="badge badge-neutral">${escapeHtml(task.courseName)}</span>
                          <span>類型：${escapeHtml(typeLabelMap[task.type] || '待辦')}</span>
                          <span>截止日：${escapeHtml(task.dueDate || '未設定')}</span>
                          ${
                            linkedGoalTitle
                              ? `<span class="badge badge-accent" title="完成此任務將自動推進關聯目標">🎯 ${escapeHtml(linkedGoalTitle)}</span>`
                              : ''
                          }
                        </div>
                        ${task.note ? `<p class="task-note">${escapeHtml(task.note)}</p>` : ''}
                      </div>
                    </div>
                    <div class="task-actions">
                      <button type="button" class="btn btn-ghost btn-sm" data-task-action="edit" data-task-id="${escapeHtml(task.id)}">編輯</button>
                      <button type="button" class="btn btn-danger-ghost btn-sm" data-task-action="delete" data-task-id="${escapeHtml(task.id)}">刪除</button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
    }
  `;
}

/* ==========================================================================
   模組 2：成績試算視圖（Grades - 支援手動增刪科目與配分、即時分數與目標滑桿反推）
   ========================================================================== */

export function renderGradesModule(
  container,
  { courses = [], selectedCourseId = '', targetScoresMap = {}, isDirty = false, isLoggedIn }
) {
  if (!container) return;

  const activeCourse =
    courses.find((c) => c.id === selectedCourseId) || courses[0] || null;

  if (!activeCourse) {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">成績試算與期末反推</h1>
          <p class="page-subtitle">即時檢核配分總和 100%、計算目前累積加權分數，並透過目標分數滑桿反推剩餘項目所需平均分數。</p>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn btn-primary" data-grade-action="new-course">+ 新增科目</button>
        </div>
      </div>

      <div class="empty-state">
        <div class="empty-state-icon">📊</div>
        <h3 class="empty-state-title">尚未建立任何科目配分表</h3>
        <p class="empty-state-desc">
          ${
            isLoggedIn
              ? '點擊「+ 新增科目」手動建立配分規則，或透過左下「AI 智慧投遞箱」丟入課綱自動提取配分。'
              : '請先於左下角登入 Google 帳號，即可新增並保存各科成績配分試算表。'
          }
        </p>
        <button type="button" class="btn btn-primary" data-grade-action="new-course">+ 新增第一個科目</button>
      </div>
    `;
    return;
  }

  const targetScore = targetScoresMap[activeCourse.id] ?? 80;
  const sim = calculateCourseGradeSimulation(activeCourse, targetScore);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">成績試算與期末反推</h1>
        <p class="page-subtitle">輸入已考項目分數並拖動目標總分滑桿，由確定性引擎即時反推剩餘未考項目所需平均分。</p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn btn-primary" data-grade-action="new-course">+ 新增科目</button>
      </div>
    </div>

    <div class="grades-layout">
      <!-- 左側科目切換清單 -->
      <div class="course-tab-list" id="gradeCourseTabs">
        ${courses
          .map((c) => {
            const cSim = calculateCourseGradeSimulation(c, targetScoresMap[c.id] ?? 80);
            const isAct = c.id === activeCourse.id;
            return `
              <button
                type="button"
                class="course-tab-btn ${isAct ? 'is-active' : ''}"
                data-grade-action="select-course"
                data-course-id="${escapeHtml(c.id)}"
              >
                <span class="course-tab-name">${escapeHtml(c.name)}</span>
                <span class="course-tab-meta tabular-nums" data-course-tab-meta="${escapeHtml(c.id)}">
                  ${c.credits} 學分 · 累積 ${cSim.accumulatedScore} 分 ${cSim.isWeight100 ? '✓' : `(${cSim.totalWeight}%)`}
                </span>
              </button>
            `;
          })
          .join('')}
      </div>

      <!-- 右側試算主面板 -->
      <div class="grade-simulator-grid">
        <!-- 科目基本資料與儲存列 -->
        <div class="surface-card">
          <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div style="display:flex;gap:12px;flex:1;min-width:240px;flex-wrap:wrap;">
              <div style="flex:2;min-width:170px;">
                <label class="form-label" for="gradeCourseNameInput">科目名稱</label>
                <input
                  type="text"
                  id="gradeCourseNameInput"
                  class="form-input"
                  value="${escapeHtml(activeCourse.name)}"
                  data-grade-input="course-name"
                />
              </div>
              <div style="width:110px;">
                <label class="form-label" for="gradeCourseCreditsInput">學分數</label>
                <input
                  type="number"
                  id="gradeCourseCreditsInput"
                  class="form-input"
                  min="0"
                  max="20"
                  step="1"
                  value="${Number(activeCourse.credits) || 0}"
                  data-grade-input="course-credits"
                />
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button
                type="button"
                id="saveCourseBtn"
                class="btn btn-primary"
                data-grade-action="save-course"
              >
                ${isDirty ? '💾 儲存變更 *' : '💾 儲存配分與成績'}
              </button>
              <button
                type="button"
                class="btn btn-danger-ghost btn-sm"
                data-grade-action="delete-course"
                data-course-id="${escapeHtml(activeCourse.id)}"
              >
                刪除科目
              </button>
            </div>
          </div>

          <!-- 即時統計三格儀表 -->
          <div class="grade-stats-row" style="margin-top:18px;">
            <div class="stat-box">
              <div class="stat-label">配分總和檢核</div>
              <div id="simTotalWeightVal" class="stat-value">${sim.totalWeight}%</div>
              <div id="simWeightBadgeWrap" class="stat-hint">
                <span class="badge ${sim.isWeight100 ? 'badge-success' : 'badge-warning'}">${escapeHtml(sim.weightStatusText)}</span>
              </div>
            </div>
            <div class="stat-box">
              <div class="stat-label">目前累積實拿加權分</div>
              <div id="simAccumulatedVal" class="stat-value">${sim.accumulatedScore} 分</div>
              <div id="simCompletedHint" class="stat-hint">
                已考佔比 ${sim.completedWeight}%${sim.currentCompletedAvg !== null ? `（已考平均 ${sim.currentCompletedAvg} 分）` : ''}
              </div>
            </div>
            <div class="stat-box">
              <div class="stat-label">理論最高可達總分</div>
              <div id="simMaxPossibleVal" class="stat-value">${sim.maxPossibleScore} 分</div>
              <div id="simRemainingHint" class="stat-hint">剩餘未考佔比 ${sim.remainingWeight}%</div>
            </div>
          </div>

          <!-- 目標總分滑桿與反推結果 -->
          <div class="target-slider-box" style="margin-top:16px;">
            <div class="slider-header">
              <div>
                <span style="font-size:14px;font-weight:700;">🎯 目標學期總分反推器</span>
                <span id="simTargetBadge" class="badge badge-accent tabular-nums" style="margin-left:8px;font-size:13px;">
                  目標：${sim.targetScore} 分
                </span>
              </div>
              <div class="preset-pills">
                ${[
                  { score: 60, label: '60 及格' },
                  { score: 70, label: '70 穩過' },
                  { score: 80, label: '80 優良' },
                  { score: 85, label: '85 衝 A' },
                  { score: 90, label: '90 頂標' }
                ]
                  .map(
                    (p) => `
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      data-grade-action="preset-target"
                      data-target-val="${p.score}"
                    >
                      ${p.label}
                    </button>
                  `
                  )
                  .join('')}
              </div>
            </div>

            <input
              type="range"
              id="gradeTargetSlider"
              class="target-range-input"
              min="0"
              max="100"
              step="1"
              value="${sim.targetScore}"
              aria-label="目標學期總分滑桿"
            />

            <div
              id="simReverseBanner"
              class="reverse-result-banner is-${sim.reverseStatus} tabular-nums"
            >
              ${escapeHtml(sim.reverseMessage)}
            </div>
          </div>

          <!-- 配分項目與分數輸入表 -->
          <div style="margin-top:20px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <span style="font-size:14px;font-weight:700;">配分項目與已考分數（未考請留空）</span>
              <button type="button" class="btn btn-soft btn-sm" data-grade-action="add-rule">
                + 新增配分項目
              </button>
            </div>

            <div class="grading-rules-table">
              <div class="grading-rule-header">
                <span>配分項目名稱</span>
                <span>配分佔比 (%)</span>
                <span>已考分數 (0-100)</span>
                <span>操作</span>
              </div>
              ${(activeCourse.gradingRules || [])
                .map(
                  (rule, idx) => `
                  <div class="grading-rule-row" data-rule-idx="${idx}">
                    <input
                      type="text"
                      class="form-input"
                      data-grade-rule-field="label"
                      data-idx="${idx}"
                      value="${escapeHtml(rule.label)}"
                      placeholder="例如：期中考"
                    />
                    <input
                      type="number"
                      class="form-input tabular-nums"
                      data-grade-rule-field="weight"
                      data-idx="${idx}"
                      min="0"
                      max="100"
                      step="0.5"
                      value="${Number(rule.weight) || 0}"
                      placeholder="佔比 %"
                    />
                    <input
                      type="number"
                      class="form-input tabular-nums"
                      data-grade-rule-field="score"
                      data-idx="${idx}"
                      min="0"
                      max="100"
                      step="0.5"
                      value="${rule.score !== null && rule.score !== undefined ? rule.score : ''}"
                      placeholder="未考留空"
                    />
                    <button
                      type="button"
                      class="icon-btn"
                      data-grade-action="remove-rule"
                      data-idx="${idx}"
                      title="刪除此配分項目"
                      aria-label="刪除此配分項目"
                    >
                      ✕
                    </button>
                  </div>
                `
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * 在使用者輸入分數或拉動目標滑桿時，原地即時更新試算數值與反推橫幅，不重繪輸入框以保留游標焦點
 */
export function updateGradeSimulationInPlace(course, targetScore, isDirty = true) {
  if (!course) return;
  const sim = calculateCourseGradeSimulation(course, targetScore);

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  setText('simTotalWeightVal', `${sim.totalWeight}%`);
  setText('simAccumulatedVal', `${sim.accumulatedScore} 分`);
  setText(
    'simCompletedHint',
    `已考佔比 ${sim.completedWeight}%${sim.currentCompletedAvg !== null ? `（已考平均 ${sim.currentCompletedAvg} 分）` : ''}`
  );
  setText('simMaxPossibleVal', `${sim.maxPossibleScore} 分`);
  setText('simRemainingHint', `剩餘未考佔比 ${sim.remainingWeight}%`);
  setText('simTargetBadge', `目標：${sim.targetScore} 分`);

  const slider = document.getElementById('gradeTargetSlider');
  if (slider && Number(slider.value) !== sim.targetScore) {
    slider.value = String(sim.targetScore);
  }

  const badgeWrap = document.getElementById('simWeightBadgeWrap');
  if (badgeWrap) {
    badgeWrap.innerHTML = `<span class="badge ${sim.isWeight100 ? 'badge-success' : 'badge-warning'}">${escapeHtml(sim.weightStatusText)}</span>`;
  }

  const banner = document.getElementById('simReverseBanner');
  if (banner) {
    banner.className = `reverse-result-banner is-${sim.reverseStatus} tabular-nums`;
    banner.textContent = sim.reverseMessage;
  }

  const tabMeta = course.id
    ? document.querySelector(`[data-course-tab-meta="${CSS.escape(String(course.id))}"]`)
    : null;
  if (tabMeta) {
    tabMeta.textContent = `${course.credits} 學分 · 累積 ${sim.accumulatedScore} 分 ${sim.isWeight100 ? '✓' : `(${sim.totalWeight}%)`}`;
  }

  const saveBtn = document.getElementById('saveCourseBtn');
  if (saveBtn && !saveBtn.disabled) {
    saveBtn.textContent = isDirty ? '💾 儲存變更 *' : '💾 儲存配分與成績';
  }
}

/* ==========================================================================
   模組 3：知識儲存庫（Notes）與零干擾專注閱讀器
   ========================================================================== */

export function renderNotesModule(
  container,
  {
    notes = [],
    courses = [],
    activeNoteId = null,
    isFocusMode = false,
    searchQuery = '',
    courseFilter = 'all',
    tagFilter = 'all',
    isLoggedIn
  }
) {
  if (!container) return;

  // 若點開了某篇筆記，渲染「單欄寬留白閱讀視圖」與右上角「專注模式」開關
  if (activeNoteId) {
    const note = notes.find((n) => n.id === activeNoteId);
    if (note) {
      const updatedDate = note.updatedAt ? String(note.updatedAt).slice(0, 10) : '';
      container.innerHTML = `
        <article class="reader-wrapper">
          <div class="reader-topbar">
            <button type="button" class="btn btn-ghost btn-sm" data-note-action="back-to-list">
              ← 返回知識儲存庫
            </button>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" data-note-action="edit" data-note-id="${escapeHtml(note.id)}">
                編輯筆記
              </button>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-note-action="delete" data-note-id="${escapeHtml(note.id)}">
                刪除
              </button>
              <button
                type="button"
                class="btn ${isFocusMode ? 'btn-primary' : 'btn-soft'} btn-sm"
                data-note-action="toggle-focus-mode"
                title="一鍵隱藏左側功能欄與頂部智慧提醒列"
              >
                ${isFocusMode ? '✕ 退出專注模式 (Esc)' : '🧘 開啟專注模式'}
              </button>
            </div>
          </div>

          <header>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <span class="badge badge-accent">${escapeHtml(note.courseName)}</span>
              ${updatedDate ? `<span class="alert-submeta tabular-nums">最後更新：${escapeHtml(updatedDate)}</span>` : ''}
            </div>
            <h1 class="reader-title">${escapeHtml(note.title)}</h1>
            ${
              Array.isArray(note.tags) && note.tags.length > 0
                ? `<div class="tag-list">${note.tags.map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}</div>`
                : ''
            }
          </header>

          ${
            note.summary
              ? `<div class="reader-summary-callout"><strong>核心摘要：</strong>${escapeHtml(note.summary)}</div>`
              : ''
          }

          <div class="reader-body">
            ${formatReadableNoteContent(note.content)}
          </div>
        </article>
      `;
      return;
    }
  }

  // 知識儲存庫列表視圖
  const courseSet = new Set(courses.map((c) => c.name));
  const tagSet = new Set();
  for (const n of notes) {
    if (n.courseName) courseSet.add(n.courseName);
    for (const tag of n.tags || []) {
      if (tag) tagSet.add(tag);
    }
  }
  const allCourses = [...courseSet].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const allTags = [...tagSet].slice(0, 18);

  const q = String(searchQuery || '').trim().toLowerCase();
  const filteredNotes = notes.filter((n) => {
    if (courseFilter !== 'all' && n.courseName !== courseFilter) return false;
    if (tagFilter !== 'all' && !(n.tags || []).includes(tagFilter)) return false;
    if (!q) return true;
    const haystack = `${n.title} ${n.courseName} ${n.summary} ${n.content} ${(n.tags || []).join(' ')}`.toLowerCase();
    return haystack.includes(q);
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">知識儲存庫</h1>
        <p class="page-subtitle">點擊任一知識卡進入單欄寬留白閱讀器，並可開啟「專注模式」隱藏側欄與提醒列零干擾複習。</p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn btn-soft" data-note-action="open-ai">✨ AI 提煉講義筆記</button>
        <button type="button" class="btn btn-primary" data-note-action="new">+ 新增筆記</button>
      </div>
    </div>

    <div class="toolbar-row">
      <div style="flex:1;min-width:220px;max-width:400px;">
        <input
          type="search"
          id="noteSearchInput"
          class="form-input"
          value="${escapeHtml(searchQuery)}"
          placeholder="🔍 搜尋筆記標題、核心摘要、內文或標籤..."
        />
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <select id="noteCourseFilterSelect" class="form-select" style="width:auto;min-width:155px;">
          <option value="all">所有科目</option>
          ${allCourses
            .map(
              (c) =>
                `<option value="${escapeHtml(c)}" ${courseFilter === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
            )
            .join('')}
        </select>
        ${
          allTags.length > 0
            ? `
              <select id="noteTagFilterSelect" class="form-select" style="width:auto;min-width:140px;">
                <option value="all">所有標籤</option>
                ${allTags
                  .map(
                    (tag) =>
                      `<option value="${escapeHtml(tag)}" ${tagFilter === tag ? 'selected' : ''}>#${escapeHtml(tag)}</option>`
                  )
                  .join('')}
              </select>
            `
            : ''
        }
      </div>
    </div>

    ${
      filteredNotes.length === 0
        ? `
          <div class="empty-state">
            <div class="empty-state-icon">📚</div>
            <h3 class="empty-state-title">${notes.length === 0 ? '知識儲存庫尚無筆記' : '找不到符合搜尋條件的筆記'}</h3>
            <p class="empty-state-desc">
              ${
                isLoggedIn
                  ? '可點擊左下「AI 智慧投遞箱」貼上上課筆記或拖曳講義 PDF 自動生成結構化知識卡，或手動建立筆記。'
                  : '請先於左下角登入 Google 帳號，即可建立與閱讀您的學期知識筆記庫。'
              }
            </p>
            <button type="button" class="btn btn-primary" data-note-action="new">+ 新增第一篇知識筆記</button>
          </div>
        `
        : `
          <div class="notes-grid">
            ${filteredNotes
              .map((note) => {
                const dateStr = note.updatedAt ? String(note.updatedAt).slice(0, 10) : '';
                const previewText = note.summary || String(note.content || '').slice(0, 110);
                return `
                  <article class="note-card" data-note-action="open-reader" data-note-id="${escapeHtml(note.id)}">
                    <div>
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                        <span class="badge badge-accent">${escapeHtml(note.courseName)}</span>
                        <span class="alert-submeta tabular-nums" style="font-size:11.5px;">${escapeHtml(dateStr)}</span>
                      </div>
                      <h3 class="note-card-title">${escapeHtml(note.title)}</h3>
                      <p class="note-card-summary">${escapeHtml(previewText)}</p>
                    </div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;">
                      <div class="tag-list">
                        ${(note.tags || [])
                          .slice(0, 3)
                          .map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`)
                          .join('')}
                      </div>
                      <span style="font-size:12px;font-weight:600;color:var(--accent);white-space:nowrap;">閱讀 →</span>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
    }
  `;
}

/* ==========================================================================
   模組 4：長期目標視圖（Goals - 支援手動新增、AI 拆解里程碑與即時停滯天數）
   ========================================================================== */

export function renderGoalsModule(container, { goals = [], tasks = [], isLoggedIn }) {
  if (!container) return;

  const todayStr = getTodayDateStr();
  const rankedGoals = sortGoalsByStagnation(goals, todayStr);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">長期目標與里程碑</h1>
        <p class="page-subtitle">即時計算完成度與距上次行動的停滯天數；支援「AI 拆解里程碑」將大目標化為可勾選步驟。</p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn btn-primary" data-goal-action="new">
          ✨ + 新增長期目標（支援 AI 拆解）
        </button>
      </div>
    </div>

    ${
      rankedGoals.length === 0
        ? `
          <div class="empty-state">
            <div class="empty-state-icon">🎯</div>
            <h3 class="empty-state-title">尚未設定學期或跨學期長期目標</h3>
            <p class="empty-state-desc">
              ${
                isLoggedIn
                  ? '例如「準備多益 850 分」、「完成資工專題初版系統」或「推甄作品集整理」，AI 可自動幫您拆解為 4～6 個具體里程碑！'
                  : '請先於左下角登入 Google 帳號，即可建立長期目標並使用 AI 自動拆解里程碑。'
              }
            </p>
            <button type="button" class="btn btn-primary" data-goal-action="new">✨ 建立第一個長期目標</button>
          </div>
        `
        : `
          <div class="goals-grid">
            ${rankedGoals
              .map((goal) => {
                const ev = goal._eval;
                const linkedTasksCount = tasks.filter((t) => t.linkedGoalId === goal.id).length;

                const stagBadgeClass =
                  ev.statusLevel === 'completed'
                    ? 'badge-completed'
                    : ev.statusLevel === 'stagnant_high' || ev.statusLevel === 'stagnant_medium'
                      ? 'badge-warning'
                      : 'badge-success';

                const targetCountdownText =
                  ev.daysUntilTarget === null
                    ? '未設定目標日'
                    : ev.daysUntilTarget < 0
                      ? `目標日 ${goal.targetDate}（已過 ${Math.abs(ev.daysUntilTarget)} 天）`
                      : ev.daysUntilTarget === 0
                        ? `目標日 ${goal.targetDate}（就是今天）`
                        : `目標日 ${goal.targetDate}（剩餘 ${ev.daysUntilTarget} 天）`;

                return `
                  <article class="surface-card goal-card ${ev.isCompleted ? 'is-completed' : ''} tabular-nums">
                    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
                      <div>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                          <span class="badge ${stagBadgeClass}">${escapeHtml(ev.stagnantLabel)}</span>
                          ${
                            linkedTasksCount > 0
                              ? `<span class="badge badge-neutral">關聯 ${linkedTasksCount} 項任務</span>`
                              : ''
                          }
                        </div>
                        <h3 class="goal-title-text" style="margin:0;font-size:17px;font-weight:700;">${escapeHtml(goal.title)}</h3>
                        <div class="alert-submeta" style="margin-top:3px;font-size:12px;">
                          ${escapeHtml(targetCountdownText)} · 上次推進：${escapeHtml(goal.lastActionAt || '—')}
                        </div>
                      </div>
                      <div style="display:flex;gap:4px;">
                        <button type="button" class="btn btn-ghost btn-sm" data-goal-action="edit" data-goal-id="${escapeHtml(goal.id)}">編輯</button>
                        <button type="button" class="btn btn-danger-ghost btn-sm" data-goal-action="delete" data-goal-id="${escapeHtml(goal.id)}">刪除</button>
                      </div>
                    </div>

                    <!-- 進度條 -->
                    <div>
                      <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:600;margin-bottom:5px;">
                        <span>里程碑完成進度（${ev.doneCount} / ${ev.totalCount}）</span>
                        <span>${ev.progressPercent}%</span>
                      </div>
                      <div class="goal-progress-track">
                        <div
                          class="goal-progress-fill ${ev.isCompleted ? 'is-complete' : ''}"
                          style="width:${ev.progressPercent}%;"
                        ></div>
                      </div>
                    </div>

                    <!-- 里程碑勾選清單 -->
                    <div class="milestone-list">
                      ${
                        (goal.milestones || []).length === 0
                          ? `<div class="alert-submeta">尚無里程碑，可於下方新增或點「編輯」使用 AI 拆解。</div>`
                          : (goal.milestones || [])
                              .map(
                                (ms) => `
                                <label class="milestone-item ${ms.done ? 'is-done' : ''}" style="cursor:pointer;">
                                  <input
                                    type="checkbox"
                                    class="task-checkbox"
                                    style="margin-top:2px;"
                                    data-goal-action="toggle-milestone"
                                    data-goal-id="${escapeHtml(goal.id)}"
                                    data-ms-id="${escapeHtml(ms.id)}"
                                    ${ms.done ? 'checked' : ''}
                                  />
                                  <span style="flex:1;">${escapeHtml(ms.text)}</span>
                                </label>
                              `
                              )
                              .join('')
                      }
                    </div>

                    <!-- 快速新增單步里程碑與打卡列 -->
                    <div class="inline-add-milestone">
                      <input
                        type="text"
                        class="form-input"
                        style="padding:6px 10px;font-size:13px;"
                        placeholder="新增具體下一步里程碑..."
                        data-goal-quick-input="${escapeHtml(goal.id)}"
                      />
                      <button
                        type="button"
                        class="btn btn-outline btn-sm"
                        data-goal-action="quick-add-ms"
                        data-goal-id="${escapeHtml(goal.id)}"
                      >
                        新增
                      </button>
                      <button
                        type="button"
                        class="btn btn-soft btn-sm"
                        data-goal-action="checkin"
                        data-goal-id="${escapeHtml(goal.id)}"
                        title="更新今日推進紀錄並勾選下一項未完成里程碑"
                      >
                        ⚡ 打卡推進
                      </button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
    }
  `;
}
