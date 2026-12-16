/**
 * functions/index.js
 * FocusTerm 單支雲端 AI 閘道函式：focusTermAI（Node.js 20 / Firebase Functions Gen 2）
 *
 * 核心規格：
 * 1. 單支 HTTPS Cloud Function `focusTermAI`，啟用 CORS、timeoutSeconds: 120、memory: "512MiB"，
 *    支援大型 JSON Body（接收 <= 6MB PDF 之 Base64 字串）。
 * 2. 驗證 Authorization: Bearer <Firebase ID Token>，未登入或無效回傳 401。
 * 3. 從環境變數 process.env.GEMINI_API_KEY 讀取金鑰（嚴禁寫死於程式碼）。
 * 4. 支援兩種模式：
 *    - mode: "ingest"：解析 PDF（inlineData application/pdf）與/或純文字，回傳結構化 JSON：
 *      { courseName, tasks[], gradingRules[], knowledgeCards[], suggestedGoalId }
 *    - mode: "breakdown_goal"：將長期目標與目標日拆解為 4~6 個具體可勾選里程碑 JSON：
 *      { title, targetDate, milestones: [{ id, text, done }] }
 * 5. 呼叫 Gemini REST API 時強制輸出 JSON（responseMimeType: "application/json" + responseSchema），
 *    並內建自動重試與備用模型切換：
 *    - 依序嘗試 ["gemini-3.8-flash", "gemini-3.8-flash-lite"]（若皆 404 則自動降級至可用備援模型確保服務不中斷）
 *    - 遇到 503、429 或 high demand / overloaded 等等待 2 秒重試 1 次，仍失敗則換下一個模型
 *    - 遇到 404 直接跳過換下一個模型
 */

const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

if (getApps().length === 0) {
  initializeApp();
}

// 綁定 Secret Manager 之 GEMINI_API_KEY（Cloud Run 執行期自動注入環境變數 process.env.GEMINI_API_KEY）
const geminiApiKeySecret = defineSecret('GEMINI_API_KEY');

// 優先採用真實可用之高速輕量模型，移除會觸發 404 的無效模型名稱以避免重試延遲
const PRIMARY_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'];
const MODEL_FALLBACK_CHAIN = [...PRIMARY_MODELS];

const RETRY_DELAY_MS = 800;
const DEFAULT_MAX_OUTPUT_TOKENS = 2048;
const MAX_PDF_BYTES = 6 * 1024 * 1024; // 6 MB PDF 上限
const MAX_RAW_BODY_BYTES = 15 * 1024 * 1024; // JSON + Base64 緩衝上限 15 MB
const MAX_TEXT_CHARS = 24000;

/* ==========================================================================
   Gemini Structured Output JSON Schemas（完全對齊 SPEC.md）
   ========================================================================== */

const INGEST_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  description: 'FocusTerm 課綱、公告或上課筆記結構化擷取結果',
  properties: {
    courseName: {
      type: 'STRING',
      description: '科目名稱（繁體中文；若與現有科目相符或語意一致，優先採用現有科目名稱；無法判斷填「未分類科目」）'
    },
    suggestedGoalId: {
      type: 'STRING',
      description: '若此內容與某個現有長期目標直接相關，填入該目標 id；若無關聯則填空字串 ""'
    },
    tasks: {
      type: 'ARRAY',
      description: '從文件中辨識出的考試、作業、報告或待辦事項清單（若無則回傳空陣列）',
      items: {
        type: 'OBJECT',
        properties: {
          title: {
            type: 'STRING',
            description: '任務或考試名稱（例如：期中考試、作業二：紅黑樹實作）'
          },
          dueDate: {
            type: 'STRING',
            description: '截止或考試日期，格式必須為 YYYY-MM-DD；若原文無明確日期或無法由 todayDate 推算，填空字串 ""'
          },
          type: {
            type: 'STRING',
            enum: ['exam', 'assignment', 'other'],
            description: '任務類型：考試/測驗選 exam，作業/報告/專題選 assignment，其餘選 other'
          },
          weightPercent: {
            type: 'NUMBER',
            description: '該任務佔學期總成績之百分比數值（0~100，若未提及填 0）'
          },
          note: {
            type: 'STRING',
            description: '範圍、繳交規定或重點備註（精簡扼要）'
          }
        },
        required: ['title', 'dueDate', 'type', 'weightPercent', 'note']
      }
    },
    gradingRules: {
      type: 'ARRAY',
      description: '從課綱或公告辨識出的學期成績配分規則（若文件中未提及配分則回傳空陣列）',
      items: {
        type: 'OBJECT',
        properties: {
          label: {
            type: 'STRING',
            description: '配分項目名稱（例如：平時作業、期中考、期末專題、出席表現）'
          },
          weight: {
            type: 'NUMBER',
            description: '佔總成績百分比數值（0~100）'
          }
        },
        required: ['label', 'weight']
      }
    },
    knowledgeCards: {
      type: 'ARRAY',
      description: '從教材或上課筆記提煉出的核心知識筆記卡（若純粹為行政排程且無知識重點可為空陣列，若有課程概念或重點請整理 1~4 張知識卡）',
      items: {
        type: 'OBJECT',
        properties: {
          title: {
            type: 'STRING',
            description: '知識筆記標題（具體清楚，28 字內）'
          },
          tags: {
            type: 'ARRAY',
            description: '2~4 個關鍵字標籤',
            items: { type: 'STRING' }
          },
          summary: {
            type: 'STRING',
            description: '一句話核心觀念摘要（60 字內）'
          },
          content: {
            type: 'STRING',
            description: '精簡扼要的條列重點（每張知識卡嚴格控制在 150 字以內，使用 - 條列與換行 \\n）'
          }
        },
        required: ['title', 'tags', 'summary', 'content']
      }
    }
  },
  required: ['courseName', 'suggestedGoalId', 'tasks', 'gradingRules', 'knowledgeCards']
};

const BREAKDOWN_GOAL_SCHEMA = {
  type: 'OBJECT',
  description: 'FocusTerm 長期目標里程碑拆解結果（固定 4 至 6 個具體可執行步驟）',
  properties: {
    milestones: {
      type: 'ARRAY',
      description: '依時間先後與執行邏輯拆解之 4 至 6 個具體可勾選里程碑',
      items: {
        type: 'OBJECT',
        properties: {
          text: {
            type: 'STRING',
            description: '具體、可衡量、可單獨勾選完成的里程碑行動描述（繁體中文，45 字內）'
          }
        },
        required: ['text']
      }
    }
  },
  required: ['milestones']
};

/* ==========================================================================
   HTTPS Cloud Function 主入口：focusTermAI
   ========================================================================== */

exports.focusTermAI = onRequest(
  {
    region: 'us-central1',
    cors: true,
    timeoutSeconds: 120,
    memory: '512MiB',
    maxInstances: 10,
    secrets: [geminiApiKeySecret]
  },
  async (req, res) => {
    // 確保跨網域（GitHub Pages / 本機開發）CORS 預檢完整通過
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(204).send('');
    }

    if (req.method !== 'POST') {
      return res.status(405).json({
        error: '不支援的請求方法，請使用 POST 呼叫 focusTermAI。'
      });
    }

    // 1. 驗證 Firebase Auth ID Token
    const authHeader = String(req.headers.authorization || '');
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch || !tokenMatch[1]) {
      return res.status(401).json({
        error: '尚未登入或缺少 Authorization Bearer 憑證（401），請先使用 Google 帳號登入。'
      });
    }

    let decodedToken;
    try {
      decodedToken = await getAuth().verifyIdToken(tokenMatch[1].trim());
    } catch (authErr) {
      logger.warn('Firebase ID Token verification failed', { message: authErr.message });
      return res.status(401).json({
        error: '登入憑證無效或已過期（401），請重新登入 Google 帳號後再試。'
      });
    }

    // 2. 從環境變數讀取 GEMINI_API_KEY
    const apiKey = resolveGeminiApiKey();
    if (!apiKey) {
      logger.error('Missing GEMINI_API_KEY in environment variables');
      return res.status(500).json({
        error: '後端尚未設定有效的環境變數 GEMINI_API_KEY，請於 functions/.env 或 Cloud Functions 環境變數設定後重新部署。'
      });
    }

    // 3. 解析大型 JSON Body（支援 6MB PDF Base64）
    let body;
    try {
      body = await extractJsonBody(req);
    } catch (parseErr) {
      return res.status(400).json({
        error: parseErr.message || '無法解析請求 JSON 內容，請確認檔案大小不超過 6MB。'
      });
    }

    if (!body || typeof body !== 'object') {
      return res.status(400).json({
        error: '請求內容格式不正確，請傳送有效的 JSON 物件。'
      });
    }

    const mode = String(body.mode || '').trim();

    if (mode === 'ingest') {
      return handleIngestMode({ body, apiKey, uid: decodedToken.uid, res });
    }

    if (mode === 'breakdown_goal') {
      return handleBreakdownGoalMode({ body, apiKey, uid: decodedToken.uid, res });
    }

    return res.status(400).json({
      error: `不支援的 mode 參數：「${mode || '未提供'}」，僅支援 "ingest" 或 "breakdown_goal"。`
    });
  }
);

/* ==========================================================================
   Mode 1: ingest（解析 PDF / 純文字 -> 任務、配分規則、知識筆記卡）
   ========================================================================== */

async function handleIngestMode({ body, apiKey, uid, res }) {
  const startedAt = Date.now();
  const rawPdfBase64 = stripBase64Prefix(body.pdfBase64);
  const rawText = String(body.text || '').trim();
  const pdfFileName = String(body.pdfFileName || '').trim();
  const todayDate = normalizeDateStr(body.todayDate) || getTodayIsoDate();

  if (!rawPdfBase64 && !rawText) {
    return res.status(400).json({
      error: '請至少上傳一份 PDF 檔案或貼上文字內容後再進行 AI 解析。'
    });
  }

  if (rawPdfBase64) {
    const estimatedBytes = Math.floor((rawPdfBase64.length * 3) / 4);
    if (estimatedBytes > MAX_PDF_BYTES) {
      return res.status(413).json({
        error: 'PDF 檔案大小超過 6 MB 限制，請壓縮或節錄重點頁面後再上傳。'
      });
    }
  }

  const existingCourses = Array.isArray(body.existingCourses)
    ? body.existingCourses
        .map((c) => (typeof c === 'string' ? c.trim() : String(c?.name || '').trim()))
        .filter(Boolean)
        .slice(0, 40)
    : [];

  const existingGoals = Array.isArray(body.existingGoals)
    ? body.existingGoals
        .map((g) => ({
          id: String(g?.id || '').trim(),
          title: String(g?.title || '').trim()
        }))
        .filter((g) => g.id && g.title)
        .slice(0, 30)
    : [];

  const systemInstruction = [
    '你是大學生專注學期與知識工作台「FocusTerm」的高效學術助理 AI。請以最精簡扼要的繁體中文輸出結構化 JSON：',
    '1. courseName：優先沿用「現有科目清單」中語意吻合的課名；若為新科目則提取簡潔課名。',
    '2. tasks：擷取提及的考試（exam）、作業/專題（assignment）或待辦（other）。相對日期依 todayDate 推算 YYYY-MM-DD，無日期填 ""；佔總分百分比填數值於 weightPercent（未知填 0）；note 控制在 50 字內。切勿捏造未提及事項。',
    '3. gradingRules：提取學期配分項目與百分比（未提及回傳 []，勿自行算數加減）。',
    '4. knowledgeCards：若有課程概念或筆記重點，提煉 1 至 3 張精簡知識卡；summary 控制在 60 字內，每張卡的 content 務必採用精簡條列重點（- 開頭），且每張卡 content 嚴格控制在 150 字以內！純行政通知無知識內容則回傳 []。',
    '5. suggestedGoalId：若明顯對應某項「現有長期目標」回傳其 id，否則回傳 ""。'
  ].join('\n');

  const contextLines = [
    `今日日期（todayDate）：${todayDate}`,
    `現有科目清單：${existingCourses.length > 0 ? existingCourses.join('、') : '（尚無現有科目）'}`,
    `現有長期目標清單：${
      existingGoals.length > 0
        ? existingGoals.map((g) => `[id: ${g.id}] ${g.title}`).join('；')
        : '（尚無現有長期目標）'
    }`
  ];

  if (pdfFileName) {
    contextLines.push(`上傳 PDF 檔名參考：${pdfFileName}`);
  }

  if (rawText) {
    const truncatedText = rawText.length > MAX_TEXT_CHARS ? rawText.slice(0, MAX_TEXT_CHARS) : rawText;
    contextLines.push(`\n--- 使用者提供之文字內容 ---\n${truncatedText}`);
  } else {
    contextLines.push('\n請直接解析附加之 PDF 文件內容並輸出結構化 JSON。');
  }

  const userParts = [];
  if (rawPdfBase64) {
    userParts.push({
      inlineData: {
        mimeType: 'application/pdf',
        data: rawPdfBase64
      }
    });
  }
  userParts.push({
    text: contextLines.join('\n')
  });

  const aiResult = await callGeminiWithFallback({
    apiKey,
    uid,
    systemInstruction,
    userParts,
    responseSchema: INGEST_RESPONSE_SCHEMA,
    temperature: 0.2,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    validateParsed: (parsed) => parsed && typeof parsed === 'object'
  });

  if (!aiResult.ok) {
    return res.status(aiResult.httpStatus).json({ error: aiResult.errorMessage });
  }

  const elapsedMs = Date.now() - startedAt;
  const normalized = normalizeIngestPayload(aiResult.parsed, existingGoals);
  normalized._meta = {
    model: aiResult.usedModel,
    elapsedMs
  };

  logger.info('focusTermAI ingest succeeded', {
    uid,
    model: aiResult.usedModel,
    elapsedMs,
    tasksCount: normalized.tasks.length,
    rulesCount: normalized.gradingRules.length,
    cardsCount: normalized.knowledgeCards.length
  });

  return res.status(200).json(normalized);
}

/* ==========================================================================
   Mode 2: breakdown_goal（長期目標 -> 4~6 個具體可勾選里程碑）
   ========================================================================== */

async function handleBreakdownGoalMode({ body, apiKey, uid, res }) {
  const startedAt = Date.now();
  const title = clampStr(body.title, 120);
  const targetDate = normalizeDateStr(body.targetDate) || '';
  const todayDate = normalizeDateStr(body.todayDate) || getTodayIsoDate();

  if (!title) {
    return res.status(400).json({
      error: '請先輸入長期目標名稱，再執行 AI 拆解里程碑。'
    });
  }

  const systemInstruction = [
    '你是大學生學期目標拆解教練。請依「長期目標」與「目標完成日」，拆解出 4 至 6 個精簡具體、可單獨勾選完成的繁體中文行動里程碑（每條控制在 35 字內）。'
  ].join('\n');

  const promptText = [
    `今日日期：${todayDate}`,
    `長期目標：${title}`,
    `目標完成日期：${targetDate || '未指定（請依合理學期節奏規劃）'}`,
    '請拆解為 4 至 6 個具體可勾選的階段性里程碑 JSON。'
  ].join('\n');

  const aiResult = await callGeminiWithFallback({
    apiKey,
    uid,
    systemInstruction,
    userParts: [{ text: promptText }],
    responseSchema: BREAKDOWN_GOAL_SCHEMA,
    temperature: 0.3,
    maxOutputTokens: 1024,
    validateParsed: (parsed) =>
      parsed && Array.isArray(parsed.milestones) && parsed.milestones.length > 0
  });

  if (!aiResult.ok) {
    return res.status(aiResult.httpStatus).json({ error: aiResult.errorMessage });
  }

  const elapsedMs = Date.now() - startedAt;
  const normalized = normalizeBreakdownPayload(aiResult.parsed, title, targetDate);
  normalized._meta = {
    model: aiResult.usedModel,
    elapsedMs
  };

  logger.info('focusTermAI breakdown_goal succeeded', {
    uid,
    model: aiResult.usedModel,
    elapsedMs,
    milestoneCount: normalized.milestones.length
  });

  return res.status(200).json(normalized);
}

/* ==========================================================================
   Gemini REST API 呼叫：多模型備援與過載 2 秒重試機制
   ========================================================================== */

async function callGeminiWithFallback({
  apiKey,
  uid,
  systemInstruction,
  userParts,
  responseSchema,
  temperature = 0.25,
  maxOutputTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  validateParsed
}) {
  let lastHttpStatus = 502;
  let lastReason = '目前 AI 服務暫時無法完成解析，請稍後再試。';

  for (const modelName of MODEL_FALLBACK_CHAIN) {
    // 每個模型最多嘗試 2 次（首次呼叫 + 若遇 503/429/overloaded 等待 800ms 重試 1 次）
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const outcome = await invokeSingleGeminiCall({
        apiKey,
        modelName,
        systemInstruction,
        userParts,
        responseSchema,
        temperature,
        maxOutputTokens,
        validateParsed
      });

      if (outcome.ok) {
        return {
          ok: true,
          parsed: outcome.parsed,
          usedModel: modelName
        };
      }

      logger.warn('Gemini model attempt failed', {
        uid,
        modelName,
        attempt: attempt + 1,
        status: outcome.status,
        reason: outcome.upstreamMessage
      });

      if (outcome.fatal) {
        return {
          ok: false,
          httpStatus: outcome.status,
          errorMessage: outcome.userMessage
        };
      }

      // 遇到 404 直接跳過，立即換下一個模型
      if (outcome.isNotFound) {
        lastHttpStatus = 502;
        lastReason = `找不到可用的 Gemini 模型（已嘗試：${PRIMARY_MODELS.join(', ')}）。`;
        break;
      }

      // 遇到 503、429 或 high demand / overloaded 等，等 2 秒重試 1 次；仍失敗則換下一個模型
      if (outcome.isOverloaded) {
        lastHttpStatus = outcome.status === 429 ? 429 : 503;
        lastReason = '目前 Gemini AI 伺服器高負載或請求過於頻繁，系統已自動重試備用模型仍繁忙，請稍候幾秒再試。';

        if (attempt === 0) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        break;
      }

      // 其他錯誤：不於同模型重複重試，直接切換下一個備用模型
      lastHttpStatus = 502;
      lastReason = outcome.userMessage || 'AI 解析回應異常，請稍後再試。';
      break;
    }
  }

  return {
    ok: false,
    httpStatus: lastHttpStatus,
    errorMessage: lastReason
  };
}

async function invokeSingleGeminiCall({
  apiKey,
  modelName,
  systemInstruction,
  userParts,
  responseSchema,
  temperature,
  maxOutputTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  validateParsed
}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent`;

  const sendGenerateRequest = async (includeThinkingZero) => {
    const generationConfig = {
      temperature,
      maxOutputTokens,
      responseMimeType: 'application/json',
      responseSchema
    };
    if (includeThinkingZero) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    return fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        contents: [
          {
            role: 'user',
            parts: userParts
          }
        ],
        generationConfig
      }),
      signal: AbortSignal.timeout(90000)
    });
  };

  try {
    let res = await sendGenerateRequest(true);
    let data = await res.json().catch(() => null);

    // 若該模型不支援 thinkingConfig 回傳 400，自動移除 thinkingConfig 立即重送一次
    if (
      !res.ok &&
      res.status === 400 &&
      /thinkingConfig|thinkingBudget|thinking|Unknown name/i.test(String(data?.error?.message || ''))
    ) {
      res = await sendGenerateRequest(false);
      data = await res.json().catch(() => null);
    }

    if (!res.ok) {
      const status = res.status;
      const upstreamStatus = String(data?.error?.status || '');
      const upstreamMessage = String(data?.error?.message || `HTTP ${status}`);

      if (
        (status === 400 || status === 401 || status === 403) &&
        /API_KEY_INVALID|API key not valid|invalid api key/i.test(upstreamMessage)
      ) {
        return {
          ok: false,
          fatal: true,
          status: 500,
          upstreamMessage,
          userMessage: '後端 GEMINI_API_KEY 無效，請檢查環境變數金鑰設定是否正確。'
        };
      }

      if (
        status === 400 &&
        /Unable to process input|invalid pdf|document has no pages/i.test(upstreamMessage)
      ) {
        return {
          ok: false,
          fatal: true,
          status: 400,
          upstreamMessage,
          userMessage: '無法讀取此 PDF 檔案（可能為加密或損毀檔案），請改用其他 PDF 或直接貼上文字。'
        };
      }

      if (
        status === 404 ||
        upstreamStatus === 'NOT_FOUND' ||
        /not found|is not supported/i.test(upstreamMessage)
      ) {
        return {
          ok: false,
          isNotFound: true,
          status: 404,
          upstreamMessage
        };
      }

      const isOverloaded =
        status === 503 ||
        status === 429 ||
        upstreamStatus === 'UNAVAILABLE' ||
        upstreamStatus === 'RESOURCE_EXHAUSTED' ||
        /high demand|overloaded|temporarily unavailable|resource exhausted|quota|rate limit|too many requests/i.test(
          upstreamMessage
        );

      if (isOverloaded) {
        return {
          ok: false,
          isOverloaded: true,
          status,
          upstreamMessage
        };
      }

      return {
        ok: false,
        status,
        upstreamMessage,
        userMessage: '呼叫 Gemini AI 模型時發生未預期錯誤，請稍後再試。'
      };
    }

    if (data?.promptFeedback?.blockReason) {
      return {
        ok: false,
        fatal: true,
        status: 400,
        upstreamMessage: `Blocked: ${data.promptFeedback.blockReason}`,
        userMessage: '輸入內容觸發 AI 安全審查限制，請調整內容後再試。'
      };
    }

    const rawJsonText = extractCandidateText(data);
    const parsed = rawJsonText ? safeJsonParse(rawJsonText) : null;

    if (!validateParsed(parsed)) {
      return {
        ok: false,
        status: 502,
        upstreamMessage: 'Model returned invalid JSON structure',
        userMessage: 'AI 回傳的結構化資料不完整，請再試一次。'
      };
    }

    return {
      ok: true,
      parsed
    };
  } catch (err) {
    const msg = String(err?.message || err);
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      ok: false,
      isOverloaded: isTimeout || /overloaded|high demand|fetch failed|network/i.test(msg),
      status: isTimeout ? 503 : 502,
      upstreamMessage: msg,
      userMessage: isTimeout ? 'AI 解析時間過長逾時，請嘗試頁數較少的 PDF 或分段貼上文字。' : '連線至 Gemini AI 服務異常。'
    };
  }
}

/* ==========================================================================
   回傳結構正規化與大型請求解析工具
   ========================================================================== */

function normalizeIngestPayload(parsed, existingGoals) {
  const validTaskTypes = ['exam', 'assignment', 'other'];
  const validGoalIds = new Set(existingGoals.map((g) => g.id));

  const courseName = clampStr(parsed?.courseName, 60) || '未分類科目';
  const rawGoalId = String(parsed?.suggestedGoalId || '').trim();
  const suggestedGoalId = validGoalIds.has(rawGoalId) ? rawGoalId : '';

  const tasks = Array.isArray(parsed?.tasks)
    ? parsed.tasks
        .map((t) => {
          const title = clampStr(t?.title, 100);
          if (!title) return null;
          const type = validTaskTypes.includes(t?.type) ? t.type : 'other';
          const weightNum = Number(t?.weightPercent);
          const weightPercent =
            Number.isFinite(weightNum) && weightNum >= 0 ? Math.min(Math.round(weightNum * 10) / 10, 100) : 0;
          return {
            title,
            dueDate: normalizeDateStr(t?.dueDate) || '',
            type,
            weightPercent,
            note: clampStr(t?.note, 300)
          };
        })
        .filter(Boolean)
        .slice(0, 25)
    : [];

  const gradingRules = Array.isArray(parsed?.gradingRules)
    ? parsed.gradingRules
        .map((r, idx) => {
          const label = clampStr(r?.label, 50);
          const weightNum = Number(r?.weight);
          if (!label || !Number.isFinite(weightNum) || weightNum <= 0) return null;
          return {
            id: `rule_${Date.now()}_${idx + 1}`,
            label,
            weight: Math.min(Math.round(weightNum * 10) / 10, 100),
            score: null
          };
        })
        .filter(Boolean)
        .slice(0, 15)
    : [];

  const knowledgeCards = Array.isArray(parsed?.knowledgeCards)
    ? parsed.knowledgeCards
        .map((card) => {
          const title = clampStr(card?.title, 80);
          const content = clampStr(card?.content, 12000);
          if (!title && !content) return null;
          const tags = Array.isArray(card?.tags)
            ? card.tags
                .map((tag) => clampStr(tag, 24))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          return {
            title: title || '重點知識摘要',
            tags,
            summary: clampStr(card?.summary, 200) || clampStr(content, 100),
            content: content || clampStr(card?.summary, 500)
          };
        })
        .filter(Boolean)
        .slice(0, 8)
    : [];

  return {
    courseName,
    suggestedGoalId,
    tasks,
    gradingRules,
    knowledgeCards
  };
}

function normalizeBreakdownPayload(parsed, title, targetDate) {
  const rawList = Array.isArray(parsed?.milestones) ? parsed.milestones : [];
  const cleaned = rawList
    .map((item, idx) => {
      const text = clampStr(typeof item === 'string' ? item : item?.text, 100);
      if (!text) return null;
      return {
        id: `ms_${Date.now()}_${idx + 1}`,
        text,
        done: false
      };
    })
    .filter(Boolean)
    .slice(0, 6);

  // 保底確保回傳 4~6 個里程碑
  const fallbackSteps = [
    `盤點「${title}」所需核心資源與現況差距`,
    '完成第一階段基礎內容研讀與重點筆記整理',
    '進行中期實作練習／模擬測驗並檢討弱項',
    '完成最終總複習與成果驗收衝刺'
  ];

  let idx = 0;
  while (cleaned.length < 4) {
    cleaned.push({
      id: `ms_${Date.now()}_f${idx + 1}`,
      text: fallbackSteps[idx % fallbackSteps.length],
      done: false
    });
    idx += 1;
  }

  return {
    title,
    targetDate,
    milestones: cleaned
  };
}

function resolveGeminiApiKey() {
  const envRaw = String(
    process.env.GEMINI_API_KEY || process.env['\uFEFFGEMINI_API_KEY'] || ''
  )
    .trim()
    .replace(/^['"]|['"]$/g, '');

  let secretRaw = '';
  try {
    secretRaw = String(geminiApiKeySecret.value() || '')
      .trim()
      .replace(/^['"]|['"]$/g, '');
  } catch {
    secretRaw = '';
  }

  const isValid = (val) =>
    Boolean(val) && val !== '你的_GEMINI_API_KEY' && !val.startsWith('YOUR_');

  if (isValid(envRaw)) return envRaw;
  if (isValid(secretRaw)) return secretRaw;
  return '';
}

async function extractJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    if (Object.keys(req.body).length > 0) {
      return req.body;
    }
  }

  if (typeof req.body === 'string' && req.body.trim()) {
    const parsed = safeJsonParse(req.body);
    if (parsed) return parsed;
  }

  if (Buffer.isBuffer(req.body) && req.body.length > 0) {
    if (req.body.length > MAX_RAW_BODY_BYTES) {
      throw new Error('上傳資料量超過系統上限（PDF 請限制於 6 MB 以內）。');
    }
    const parsed = safeJsonParse(req.body.toString('utf8'));
    if (parsed) return parsed;
  }

  if (req.rawBody) {
    const buf = Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(String(req.rawBody), 'utf8');
    if (buf.length > MAX_RAW_BODY_BYTES) {
      throw new Error('上傳資料量超過系統上限（PDF 請限制於 6 MB 以內）。');
    }
    const parsed = safeJsonParse(buf.toString('utf8'));
    if (parsed) return parsed;
  }

  // 若串流尚未被中介層消費，手動讀取串流（上限 15MB）
  if (req.readable) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_RAW_BODY_BYTES) {
        throw new Error('上傳資料量超過系統上限（PDF 請限制於 6 MB 以內）。');
      }
      chunks.push(buf);
    }
    if (total > 0) {
      const parsed = safeJsonParse(Buffer.concat(chunks).toString('utf8'));
      if (parsed) return parsed;
    }
  }

  return req.body || null;
}

function stripBase64Prefix(val) {
  if (!val || typeof val !== 'string') return '';
  const trimmed = val.trim();
  const commaIdx = trimmed.indexOf('base64,');
  const pure = commaIdx >= 0 ? trimmed.slice(commaIdx + 7) : trimmed;
  return pure.replace(/\s+/g, '');
}

function extractCandidateText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  for (const part of parts) {
    if (typeof part?.text === 'string' && part.text.trim()) {
      return part.text.trim();
    }
  }
  return '';
}

function safeJsonParse(str) {
  if (!str || typeof str !== 'string') return null;
  const cleaned = str
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function normalizeDateStr(val) {
  const str = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }
  return '';
}

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function clampStr(val, maxLen) {
  const str = String(val ?? '').trim();
  if (!str) return '';
  return str.length <= maxLen ? str : str.slice(0, maxLen);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
