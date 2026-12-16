/**
 * js/engine.js
 * FocusTerm 純確定性計算引擎（嚴禁交由 AI 算數）
 *
 * 負責：
 * 1. 日期與倒數天數精準計算（以本地日曆日對齊 YYYY-MM-DD，不受時區偏移影響）
 * 2. 任務緊急危險度評分與排序（依剩餘天數與 weightPercent 綜合計算）
 * 3. 頂部智慧提醒列決策（優先顯示危險度最高任務；若未來 3 天內無緊急任務或手動切換，顯示停滯最久長期目標＋下一步動作）
 * 4. 成績加權試算、配分總和 100% 檢核與目標分數滑桿即時反推「剩餘未考項目平均至少需拿幾分」
 * 5. 長期目標完成百分比與距 lastActionAt 停滯天數計算
 */

const MS_PER_DAY = 86400000;

/* ==========================================================================
   1. 日期輔助函式
   ========================================================================== */

/**
 * 取得本地時區的今日 YYYY-MM-DD 字串
 * @param {Date} [now]
 * @returns {string}
 */
export function getTodayDateStr(now = new Date()) {
  const safeDate = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const year = safeDate.getFullYear();
  const month = String(safeDate.getMonth() + 1).padStart(2, '0');
  const day = String(safeDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 將 YYYY-MM-DD 轉為 UTC 午夜毫秒數，格式不符或不存在之日曆日（如 02-31）回傳 null
 * @param {string} dateStr
 * @returns {number|null}
 */
export function parseDateToUtcMs(dateStr) {
  const clean = String(dateStr || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const utcMs = Date.UTC(y, m - 1, d);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return utcMs;
}

/**
 * 計算兩個 YYYY-MM-DD 之間相差的天數（toDate - fromDate）
 * @param {string} fromDateStr
 * @param {string} toDateStr
 * @returns {number|null}
 */
export function calcDaysBetween(fromDateStr, toDateStr) {
  const fromMs = parseDateToUtcMs(fromDateStr);
  const toMs = parseDateToUtcMs(toDateStr);
  if (fromMs === null || toMs === null) return null;
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/* ==========================================================================
   2. 任務緊急危險度計算與排序
   ========================================================================== */

/**
 * 評估單筆任務之剩餘天數、危險度分數與危急等級
 * @param {object} task
 * @param {string} [todayStr]
 */
export function evaluateTaskUrgency(task, todayStr = getTodayDateStr()) {
  const completed = Boolean(task?.completed);
  const weightPercent = clampNumber(task?.weightPercent, 0, 100, 0);
  const daysRemaining = calcDaysBetween(todayStr, task?.dueDate);

  const typeBonus =
    task?.type === 'exam' ? 12 : task?.type === 'assignment' ? 6 : 3;
  const effectiveWeight = weightPercent + typeBonus;

  if (completed) {
    return {
      daysRemaining,
      countdownText: formatCountdownText(daysRemaining, true),
      dangerScore: -1000 + (daysRemaining ?? 0),
      urgencyLevel: 'done',
      urgencyLabel: '已完成',
      isUrgentWithin3Days: false
    };
  }

  let dangerScore = 0;
  let urgencyLevel = 'normal';
  let urgencyLabel = '排程穩定';

  if (daysRemaining === null) {
    dangerScore = round2(effectiveWeight * 0.8);
    urgencyLevel = weightPercent >= 25 ? 'warning' : 'normal';
    urgencyLabel = weightPercent >= 25 ? '高佔比待定日' : '未定日期';
  } else if (daysRemaining < 0) {
    // 已逾期：最高優先警示
    dangerScore = round2(1200 + Math.min(Math.abs(daysRemaining), 30) * 12 + effectiveWeight * 3.5);
    urgencyLevel = 'critical';
    urgencyLabel = `已逾期 ${Math.abs(daysRemaining)} 天`;
  } else if (daysRemaining === 0) {
    dangerScore = round2(1050 + effectiveWeight * 3.5);
    urgencyLevel = 'critical';
    urgencyLabel = '今天截止';
  } else if (daysRemaining <= 3) {
    dangerScore = round2(700 + (4 - daysRemaining) * 80 + effectiveWeight * 3);
    urgencyLevel = 'critical';
    urgencyLabel = `極危急 · 剩 ${daysRemaining} 天`;
  } else if (daysRemaining <= 7) {
    dangerScore = round2(360 + (8 - daysRemaining) * 40 + effectiveWeight * 2.4);
    urgencyLevel = weightPercent >= 20 ? 'critical' : 'warning';
    urgencyLabel = weightPercent >= 20 ? `高權重 · 剩 ${daysRemaining} 天` : `近一週 · 剩 ${daysRemaining} 天`;
  } else if (daysRemaining <= 14) {
    dangerScore = round2(160 + (15 - daysRemaining) * 14 + effectiveWeight * 2);
    urgencyLevel = weightPercent >= 30 ? 'warning' : 'normal';
    urgencyLabel = `剩 ${daysRemaining} 天`;
  } else {
    dangerScore = round2(Math.max(15, 130 - daysRemaining * 2) + effectiveWeight * 1.6);
    urgencyLevel = 'normal';
    urgencyLabel = `剩 ${daysRemaining} 天`;
  }

  const isUrgentWithin3Days = daysRemaining !== null && daysRemaining <= 3;

  return {
    daysRemaining,
    countdownText: formatCountdownText(daysRemaining, false),
    dangerScore,
    urgencyLevel,
    urgencyLabel,
    isUrgentWithin3Days
  };
}

function formatCountdownText(daysRemaining, completed) {
  if (completed) return '已完成';
  if (daysRemaining === null) return '未設定日期';
  if (daysRemaining < 0) return `已逾期 ${Math.abs(daysRemaining)} 天`;
  if (daysRemaining === 0) return '今天到期';
  return `倒數 ${daysRemaining} 天`;
}

/**
 * 將任務清單依危險度由高到低排序（未完成在前，已完成在後），並附加 _eval 計算結果
 * @param {Array<object>} tasks
 * @param {string} [todayStr]
 */
export function sortTasksByDanger(tasks = [], todayStr = getTodayDateStr()) {
  return [...tasks]
    .map((task) => ({
      ...task,
      _eval: evaluateTaskUrgency(task, todayStr)
    }))
    .sort((a, b) => {
      if (Boolean(a.completed) !== Boolean(b.completed)) {
        return a.completed ? 1 : -1;
      }
      return b._eval.dangerScore - a._eval.dangerScore;
    });
}

/* ==========================================================================
   3. 長期目標進度與停滯天數計算
   ========================================================================== */

/**
 * 計算單筆長期目標之完成百分比、停滯天數與下一步里程碑
 * @param {object} goal
 * @param {string} [todayStr]
 */
export function evaluateGoalStatus(goal, todayStr = getTodayDateStr()) {
  const milestones = Array.isArray(goal?.milestones) ? goal.milestones : [];
  const totalCount = milestones.length;
  const doneCount = milestones.filter((m) => Boolean(m?.done)).length;
  const progressPercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const isCompleted = totalCount > 0 && doneCount === totalCount;

  const rawStagnant = calcDaysBetween(goal?.lastActionAt, todayStr);
  const stagnantDays = rawStagnant === null ? 0 : Math.max(0, rawStagnant);
  const daysUntilTarget = calcDaysBetween(todayStr, goal?.targetDate);
  const nextMilestone = milestones.find((m) => !m?.done) || null;

  let statusLevel = 'active';
  let stagnantLabel = stagnantDays === 0 ? '今日已推進' : `${stagnantDays} 天前推進`;

  if (isCompleted) {
    statusLevel = 'completed';
    stagnantLabel = '目標已達成';
  } else if (stagnantDays >= 7) {
    statusLevel = 'stagnant_high';
    stagnantLabel = `已停滯 ${stagnantDays} 天`;
  } else if (stagnantDays >= 3) {
    statusLevel = 'stagnant_medium';
    stagnantLabel = `停滯 ${stagnantDays} 天`;
  }

  return {
    totalCount,
    doneCount,
    progressPercent,
    isCompleted,
    stagnantDays,
    stagnantLabel,
    statusLevel,
    daysUntilTarget,
    nextMilestone
  };
}

/**
 * 將長期目標依「未完成優先、停滯天數由久到近」排序，並附加 _eval
 * @param {Array<object>} goals
 * @param {string} [todayStr]
 */
export function sortGoalsByStagnation(goals = [], todayStr = getTodayDateStr()) {
  return [...goals]
    .map((goal) => ({
      ...goal,
      _eval: evaluateGoalStatus(goal, todayStr)
    }))
    .sort((a, b) => {
      if (a._eval.isCompleted !== b._eval.isCompleted) {
        return a._eval.isCompleted ? 1 : -1;
      }
      if (b._eval.stagnantDays !== a._eval.stagnantDays) {
        return b._eval.stagnantDays - a._eval.stagnantDays;
      }
      const aTarget = a._eval.daysUntilTarget ?? 9999;
      const bTarget = b._eval.daysUntilTarget ?? 9999;
      return aTarget - bTarget;
    });
}

/* ==========================================================================
   4. 頂部智慧提醒列決策邏輯（SPEC 2.1）
   ========================================================================== */

/**
 * 決策頂部智慧提醒列顯示內容：
 * - 優先檢查是否有未來 3 天內（含逾期）的緊急未完成任務
 * - 若未來 3 天內無緊急任務（或使用者點擊切換鈕強制看目標），顯示停滯最久的未完成長期目標＋下一步動作
 * @param {{ tasks: Array, goals: Array, forcedMode?: 'auto'|'task'|'goal', todayStr?: string }} params
 */
export function resolveTopSmartAlert({
  tasks = [],
  goals = [],
  forcedMode = 'auto',
  todayStr = getTodayDateStr()
}) {
  const rankedTasks = sortTasksByDanger(tasks, todayStr).filter((t) => !t.completed);
  const topTask = rankedTasks[0] || null;
  const hasUrgentTaskIn3Days = Boolean(topTask && topTask._eval.isUrgentWithin3Days);

  const rankedGoals = sortGoalsByStagnation(goals, todayStr).filter((g) => !g._eval.isCompleted);
  const mostStagnantGoal = rankedGoals[0] || null;

  const canSwitch = Boolean(topTask && mostStagnantGoal);

  let activeMode = 'empty';
  if (forcedMode === 'task' && topTask) {
    activeMode = 'task';
  } else if (forcedMode === 'goal' && mostStagnantGoal) {
    activeMode = 'goal';
  } else {
    // auto 模式：3 天內有緊急任務優先顯示任務；否則若有未完成長期目標顯示停滯最久目標；再否則若有一般未完成任務仍顯示最高危險度任務
    if (hasUrgentTaskIn3Days && topTask) {
      activeMode = 'task';
    } else if (mostStagnantGoal) {
      activeMode = 'goal';
    } else if (topTask) {
      activeMode = 'task';
    } else {
      activeMode = 'empty';
    }
  }

  return {
    activeMode,
    canSwitch,
    hasUrgentTaskIn3Days,
    topTask,
    mostStagnantGoal
  };
}

/* ==========================================================================
   5. 成績加權試算與目標總分反推（SPEC 4）
   ========================================================================== */

/**
 * 計算單一科目之配分檢核、目前累積加權分與目標分數反推結果
 * @param {object} course `{ name, credits, gradingRules: [{ id, label, weight, score }] }`
 * @param {number} [targetScore=80] 目標學期總分（0~100）
 */
export function calculateCourseGradeSimulation(course, targetScore = 80) {
  const rules = Array.isArray(course?.gradingRules) ? course.gradingRules : [];
  const safeTarget = clampNumber(targetScore, 0, 100, 80);

  let totalWeight = 0;
  let completedWeight = 0;
  let remainingWeight = 0;
  let accumulatedScore = 0;

  for (const rule of rules) {
    const weight = clampNumber(rule?.weight, 0, 100, 0);
    totalWeight += weight;

    const hasTakenScore =
      rule?.score !== null &&
      rule?.score !== undefined &&
      String(rule.score).trim() !== '' &&
      Number.isFinite(Number(rule.score));

    if (hasTakenScore) {
      const score = clampNumber(Number(rule.score), 0, 100, 0);
      completedWeight += weight;
      accumulatedScore += score * (weight / 100);
    } else {
      remainingWeight += weight;
    }
  }

  totalWeight = round2(totalWeight);
  completedWeight = round2(completedWeight);
  remainingWeight = round2(remainingWeight);
  accumulatedScore = round2(accumulatedScore);

  const weightDiff = round2(100 - totalWeight);
  const isWeight100 = Math.abs(weightDiff) < 0.01;

  let weightStatusText = '配分總和 100% ✓';
  if (!isWeight100) {
    weightStatusText =
      weightDiff > 0
        ? `目前配分總和 ${totalWeight}%（尚差 ${weightDiff}% 滿 100%）`
        : `目前配分總和 ${totalWeight}%（超出 ${Math.abs(weightDiff)}%）`;
  }

  const currentCompletedAvg =
    completedWeight > 0 ? round1(accumulatedScore / (completedWeight / 100)) : null;

  const maxPossibleScore = round1(accumulatedScore + remainingWeight);
  const neededWeightedPoints = round2(safeTarget - accumulatedScore);

  let reverseStatus = 'achievable'; // 'guaranteed' | 'achievable' | 'challenging' | 'impossible' | 'final_done'
  let requiredRemainingAvg = null;
  let reverseMessage = '';

  if (rules.length === 0) {
    reverseStatus = 'challenging';
    reverseMessage = '請先新增至少一筆配分項目（例如：期中考 30%、期末考 40%、作業 30%）。';
  } else if (totalWeight <= 0) {
    reverseStatus = 'challenging';
    reverseMessage = '目前配分總和為 0%，請先設定大於 0% 的配分佔比後再進行成績試算與反推。';
  } else if (remainingWeight <= 0) {
    reverseStatus = accumulatedScore >= safeTarget ? 'achievable' : 'impossible';
    reverseMessage =
      accumulatedScore >= safeTarget
        ? `所有項目皆已登錄分數！最終加權總分為 ${round1(accumulatedScore)} 分，已達目標 ${safeTarget} 分。`
        : `所有項目皆已登錄分數，最終加權總分為 ${round1(accumulatedScore)} 分（未達目標 ${safeTarget} 分）。`;
  } else {
    requiredRemainingAvg = round1(neededWeightedPoints / (remainingWeight / 100));

    if (requiredRemainingAvg <= 0) {
      reverseStatus = 'achievable';
      requiredRemainingAvg = 0;
      reverseMessage = `目前已穩拿 ${round1(accumulatedScore)} 分，提前達成 ${safeTarget} 分目標！剩餘未考項目（佔 ${remainingWeight}%）即使 0 分也過關。`;
    } else if (requiredRemainingAvg > 100) {
      reverseStatus = 'impossible';
      reverseMessage = `若要達到 ${safeTarget} 分，剩餘未考項目（佔 ${remainingWeight}%）平均需拿 ${requiredRemainingAvg} 分（即使全拿滿分最高為 ${maxPossibleScore} 分，建議下修目標分數）。`;
    } else if (requiredRemainingAvg >= 85) {
      reverseStatus = 'challenging';
      reverseMessage = `若要達到目標 ${safeTarget} 分，剩餘未考項目（佔 ${remainingWeight}%）平均至少需拿 ${requiredRemainingAvg} 分（具挑戰性，需重點衝刺！）。`;
    } else {
      reverseStatus = 'achievable';
      reverseMessage = `若要達到目標 ${safeTarget} 分，剩餘未考項目（佔 ${remainingWeight}%）平均至少需拿 ${requiredRemainingAvg} 分。`;
    }
  }

  return {
    totalWeight,
    completedWeight,
    remainingWeight,
    accumulatedScore: round1(accumulatedScore),
    currentCompletedAvg,
    maxPossibleScore,
    isWeight100,
    weightDiff,
    weightStatusText,
    targetScore: safeTarget,
    requiredRemainingAvg,
    reverseStatus,
    reverseMessage
  };
}

/* ==========================================================================
   數值工具
   ========================================================================== */

function clampNumber(val, min, max, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

function round1(num) {
  return Math.round(num * 10) / 10;
}

function round2(num) {
  return Math.round(num * 100) / 100;
}
