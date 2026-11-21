/**
 * CodeOrigin Frontend Controller (Zero-dependency ES Module).
 * Strictly avoids innerHTML on any user-supplied content (XSS-safe DOM builders).
 */

import {
  analyzeCode,
  analyzeBatch,
  compareSnippets,
  formatMarkdownReport,
  classifyVerdict,
  SAMPLE_SNIPPETS,
  LANGUAGE_META
} from './src/engine/index.js';

const HISTORY_KEY = 'codeorigin_history_v1';
const THEME_KEY = 'codeorigin_theme_v1';
const GEMINI_SESSION_KEY = 'codeorigin_gemini_key';

const DIMENSION_HELP = {
  comments:
    'Đo mật độ comment tường thuật từng bước ("Step 1", "Bước 1"), comment sách giáo khoa trùng lặp dòng code, docstring chuẩn hoá dày đặc và placeholder kiểu AI.',
  naming:
    'Đánh giá mức độ dùng từ vựng định danh khuôn mẫu của LLM (result, processedData, fetchData, userInput...) so với tên biến thực dụng/viết tắt.',
  structure:
    'Phân tích nhịp cấu trúc lặp đều ("Comment → Khối 2–6 dòng → Dòng trống"), sự đồng nhất độ dài dòng và độ sạch khoảng trắng.',
  patterns:
    'Nhận diện các mẫu phòng thủ đặc trưng AI: kiểm tra kiểu dữ liệu đầu hàm rập khuôn, thông báo lỗi lịch sự câu đầy đủ, khối try/catch mẫu và dữ liệu minh hoạ Alice/Bob.',
  entropy:
    'Tính toán Shannon Entropy và Burstiness cục bộ theo cửa sổ trượt. Mã nguồn AI thường có độ phức tạp quá mượt và ít dao động bất thường.',
  forensics:
    'Phát hiện dấu vết copy-paste từ giao diện AI: gạch ngang em-dash (—) trong comment, ký tự Unicode vô hình (Zero-Width Space), ngoặc cong và rò rỉ khung Markdown.',
  humanSignals:
    'Chỉ số đảo ngược (càng cao càng giống người thật): ghi nhận comment đời thường, mã ticket/bug, code bị comment-out, lệnh debug nhanh và dấu vết sửa tay.'
};

const IGNORE_PATH_PARTS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__', 'coverage', '.idea', '.vscode'
]);

const ALLOWED_CODE_EXTS = new Set(Object.values(LANGUAGE_META).flatMap((m) => m.exts));

// Application state
const state = {
  currentFilename: '',
  currentResult: null,
  currentDeepResult: null,
  findingsFilter: 'all',
  batchResult: null,
  batchFilesMap: new Map(),
  hasBackendApi: false,
  hasServerGeminiKey: false,
  history: []
};

// Safe DOM helper (never injects raw HTML)
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'dataset') {
      for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = dv;
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k in node && k !== 'list' && k !== 'type') {
      node[k] = v;
    } else {
      node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' || typeof child === 'number'
      ? document.createTextNode(String(child))
      : child);
  }
  return node;
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

// ==========================================================================
// Toast & Helpers
// ==========================================================================

function showToast(message, isError = false) {
  const region = $('#toast-region');
  const toast = el('div', { className: `toast${isError ? ' is-error' : ''}` }, message);
  region.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3200);
}

function colorVarForScore(score, inverted = false) {
  const aiDirected = inverted ? 100 - score : score;
  if (aiDirected >= 65) return 'var(--ai-high)';
  if (aiDirected >= 45) return 'var(--mixed)';
  return 'var(--human)';
}

function getStoredGeminiKey() {
  try {
    return sessionStorage.getItem(GEMINI_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function updateGeminiStatusUI() {
  const dot = $('#gemini-status-dot');
  const ready = Boolean(getStoredGeminiKey()) || state.hasServerGeminiKey;
  dot.classList.toggle('is-ready', ready);
}

// ==========================================================================
// Theme & Modal Dialogs
// ==========================================================================

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
  const theme = saved || (prefersLight ? 'light' : 'dark');
  document.documentElement.dataset.theme = theme;

  $('#btn-toggle-theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
  });
}

function setupDialogLightDismiss(dialog) {
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      dialog.close();
    }
  });
}

function initModals() {
  const settingsDialog = $('#settings-dialog');
  const methodDialog = $('#methodology-dialog');
  setupDialogLightDismiss(settingsDialog);
  setupDialogLightDismiss(methodDialog);

  for (const btn of $$('[data-close-dialog]')) {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeDialog);
      target?.close();
    });
  }

  $('#btn-open-settings').addEventListener('click', () => {
    $('#gemini-key-input').value = getStoredGeminiKey();
    $('#server-key-banner').classList.toggle('is-hidden', !state.hasServerGeminiKey);
    settingsDialog.showModal();
  });

  $('#btn-open-methodology').addEventListener('click', () => {
    methodDialog.showModal();
  });

  $('#btn-toggle-key-vis').addEventListener('click', () => {
    const inp = $('#gemini-key-input');
    const isPwd = inp.type === 'password';
    inp.type = isPwd ? 'text' : 'password';
    $('#btn-toggle-key-vis').textContent = isPwd ? 'Ẩn' : 'Hiện';
  });

  $('#btn-remove-key').addEventListener('click', () => {
    sessionStorage.removeItem(GEMINI_SESSION_KEY);
    $('#gemini-key-input').value = '';
    updateGeminiStatusUI();
    showToast('Đã xoá Gemini API Key khỏi phiên làm việc.');
  });

  $('#settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const key = $('#gemini-key-input').value.trim();
    if (key) {
      sessionStorage.setItem(GEMINI_SESSION_KEY, key);
      showToast('Đã lưu Gemini API Key cho phiên hiện tại.');
    } else {
      sessionStorage.removeItem(GEMINI_SESSION_KEY);
    }
    updateGeminiStatusUI();
    settingsDialog.close();
  });
}

// ==========================================================================
// Navigation & Subtabs
// ==========================================================================

function switchMainView(viewName) {
  for (const tab of $$('.nav-tab')) {
    const active = tab.dataset.view === viewName;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  for (const panel of $$('.view-panel')) {
    panel.classList.toggle('is-active', panel.id === `view-${viewName}`);
  }
}

function switchResultSubtab(subtabName) {
  for (const btn of $$('.subtab')) {
    const active = btn.dataset.subtab === subtabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const panel of $$('.subtab-panel')) {
    panel.classList.toggle('is-active', panel.id === `subtab-${subtabName}`);
  }
}

// ==========================================================================
// Editor Mechanics (Line Gutter, Samples, Drag & Drop, Live Scan)
// ==========================================================================

function updateEditorGutterAndStats() {
  const textarea = $('#code-input');
  const gutter = $('#editor-gutter');
  const text = textarea.value;
  const lineCount = text ? text.split('\n').length : 1;

  // Build line numbers efficiently
  const nums = [];
  for (let i = 1; i <= lineCount; i++) nums.push(i);
  gutter.textContent = nums.join('\n');
  gutter.scrollTop = textarea.scrollTop;

  $('#editor-stats').textContent = `${text ? lineCount : 0} dòng · ${text.length.toLocaleString('vi-VN')} ký tự`;
}

function setActiveFilename(name) {
  state.currentFilename = name || '';
  const chip = $('#active-filename-chip');
  if (state.currentFilename) {
    chip.textContent = state.currentFilename;
    chip.classList.remove('is-hidden');
  } else {
    chip.textContent = '';
    chip.classList.add('is-hidden');
  }
}

function loadCodeIntoEditor(code, { filename = '', language = 'auto', runNow = true } = {}) {
  $('#code-input').value = code;
  $('#lang-select').value = language;
  setActiveFilename(filename);
  updateEditorGutterAndStats();
  if (runNow) {
    runLocalAnalysis({ saveHistory: true });
  }
}

function renderSamplePills() {
  const container = $('#sample-pills');
  container.replaceChildren();
  const shortLabels = {
    'ai-python': 'AI Python',
    'ai-html': 'AI HTML',
    'human-js': 'Người viết JS',
    'mixed-ts': 'Hỗn hợp TS',
    'subtle-ai-vi': 'AI Tiếng Việt'
  };
  for (const sample of SAMPLE_SNIPPETS) {
    const pill = el(
      'button',
      {
        type: 'button',
        className: 'sample-pill',
        title: `${sample.name} — ${sample.description}`,
        onClick: () => {
          loadCodeIntoEditor(sample.code, {
            filename: sample.filename,
            language: sample.language,
            runNow: true
          });
          showToast(`Đã nạp mẫu: ${sample.name}`);
        }
      },
      shortLabels[sample.id] || sample.name
    );
    container.appendChild(pill);
  }
}

function initEditorEvents() {
  const textarea = $('#code-input');
  const gutter = $('#editor-gutter');
  const dropZone = $('#drop-zone-single');

  let debounceTimer = null;
  textarea.addEventListener('input', () => {
    updateEditorGutterAndStats();
    if ($('#live-scan-toggle').checked) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (textarea.value.trim()) runLocalAnalysis({ saveHistory: false });
      }, 260);
    }
  });

  textarea.addEventListener('scroll', () => {
    gutter.scrollTop = textarea.scrollTop;
  });

  // Tab indentation & Ctrl+Enter shortcut
  textarea.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runLocalAnalysis({ saveHistory: true });
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = `${textarea.value.slice(0, start)}  ${textarea.value.slice(end)}`;
      textarea.selectionStart = textarea.selectionEnd = start + 2;
      updateEditorGutterAndStats();
    }
  });

  $('#btn-analyze').addEventListener('click', () => runLocalAnalysis({ saveHistory: true }));
  $('#btn-deep-analyze').addEventListener('click', runDeepGeminiAnalysis);

  $('#btn-clear-code').addEventListener('click', () => {
    textarea.value = '';
    setActiveFilename('');
    state.currentResult = null;
    state.currentDeepResult = null;
    updateEditorGutterAndStats();
    $('#results-body').classList.add('is-hidden');
    $('#results-empty').classList.remove('is-hidden');
    $('#deep-card').classList.add('is-hidden');
  });

  $('#single-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    loadCodeIntoEditor(text, { filename: file.name, language: 'auto', runNow: true });
    e.target.value = '';
  });

  // Drag-and-drop single file
  for (const evName of ['dragenter', 'dragover']) {
    dropZone.addEventListener(evName, (e) => {
      e.preventDefault();
      dropZone.classList.add('is-dragover');
    });
  }
  for (const evName of ['dragleave', 'drop']) {
    dropZone.addEventListener(evName, (e) => {
      e.preventDefault();
      dropZone.classList.remove('is-dragover');
    });
  }
  dropZone.addEventListener('drop', async (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const text = await file.text();
    loadCodeIntoEditor(text, { filename: file.name, language: 'auto', runNow: true });
  });
}

// ==========================================================================
// Analysis Execution & Rendering
// ==========================================================================

function runLocalAnalysis({ saveHistory = true } = {}) {
  const code = $('#code-input').value;
  if (!code.trim()) {
    showToast('Vui lòng nhập hoặc dán đoạn mã nguồn cần kiểm tra.', true);
    return null;
  }

  const result = analyzeCode(code, {
    filename: state.currentFilename,
    language: $('#lang-select').value
  });

  if (result.empty) {
    showToast(result.error, true);
    return null;
  }

  state.currentResult = result;
  state.currentDeepResult = null;
  $('#deep-card').classList.add('is-hidden');
  renderResults(result);

  if (saveHistory) {
    pushHistoryEntry(code, result);
  }
  return result;
}

async function runDirectBrowserGeminiAnalysis(code, localResult, apiKey) {
  const model = 'gemini-3.8-flash';
  const truncatedCode = code.length > 24000 ? `${code.slice(0, 24000)}\n// ... [truncated]` : code;

  const systemInstruction = [
    'Bạn là chuyên gia pháp y mã nguồn (Software Forensics Expert) chuyên phân biệt mã nguồn do AI (ChatGPT, Claude, Gemini, Copilot) sinh ra và mã nguồn do lập trình viên con người tự viết.',
    'Hãy đánh giá khách quan, thận trọng, tránh khẳng định quá mức với đoạn code ngắn hoặc code chuẩn theo linter/Prettier.',
    'Trả lời hoàn toàn bằng tiếng Việt theo đúng JSON schema được yêu cầu.'
  ].join(' ');

  const prompt = [
    `Phân tích đoạn mã ${localResult.language.label} sau đây để ước lượng xác suất do AI tạo ra (0 đến 100).`,
    `Kết quả sơ bộ từ bộ máy phân tích cục bộ: ${localResult.aiProbability}% AI (Độ tin cậy: ${localResult.confidence.label}).`,
    `Hãy độc lập kiểm tra: (1) tính nguyên bản trong logic & thuật toán, (2) văn phong comment & đặt tên, (3) cấu trúc xử lý lỗi & edge cases, (4) dấu hiệu chỉnh sửa thực chiến của con người.`,
    '',
    '```' + localResult.language.id,
    truncatedCode,
    '```'
  ].join('\n');

  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'Api-Revision': '2026-05-20'
    },
    body: JSON.stringify({
      model,
      store: false,
      system_instruction: systemInstruction,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            ai_probability: { type: 'integer' },
            confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
            summary: { type: 'string' },
            signals: { type: 'array', items: { type: 'string' } },
            human_indicators: { type: 'array', items: { type: 'string' } }
          },
          required: ['ai_probability', 'confidence', 'summary', 'signals', 'human_indicators']
        }
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    let msg = `Gemini API trả về lỗi HTTP ${response.status}.`;
    try {
      const parsedErr = JSON.parse(errText);
      if (parsedErr?.error?.message) msg = parsedErr.error.message;
    } catch {
      // keep default error message
    }
    throw new Error(msg);
  }

  const interaction = await response.json();
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const textParts = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item?.type === 'text' && typeof item.text === 'string') textParts.push(item.text);
      }
    }
  }
  const rawOutput = textParts.join('').trim() || interaction.output_text || '';
  if (!rawOutput) throw new Error('Gemini API không trả về nội dung phân tích.');

  const parsed = JSON.parse(rawOutput);
  const aiProb = Math.max(0, Math.min(100, Math.round(Number(parsed.ai_probability) || 50)));
  const ensembleProbability = Math.round(localResult.aiProbability * 0.45 + aiProb * 0.55);

  return {
    model,
    aiProbability: aiProb,
    confidence: parsed.confidence || 'medium',
    summary: parsed.summary || '',
    signals: Array.isArray(parsed.signals) ? parsed.signals.slice(0, 8) : [],
    humanIndicators: Array.isArray(parsed.human_indicators) ? parsed.human_indicators.slice(0, 6) : [],
    ensembleProbability,
    ensembleVerdict: classifyVerdict(ensembleProbability)
  };
}

async function runDeepGeminiAnalysis() {
  const code = $('#code-input').value;
  if (!code.trim()) {
    showToast('Vui lòng nhập đoạn mã nguồn trước khi phân tích chuyên sâu.', true);
    return;
  }

  const key = getStoredGeminiKey();
  if (!key && !state.hasServerGeminiKey) {
    $('#settings-dialog').showModal();
    showToast('Nhập Gemini API Key để kích hoạt phân tích chuyên sâu.');
    return;
  }

  // Always update local analysis first
  const localResult = runLocalAnalysis({ saveHistory: false });
  if (!localResult) return;

  const btn = $('#btn-deep-analyze');
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Đang hỏi Gemini 3.8...';

  try {
    let deepResult;
    if (state.hasBackendApi) {
      const headers = { 'Content-Type': 'application/json' };
      if (key) headers['x-gemini-api-key'] = key;

      const resp = await fetch('./api/deep-analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          code,
          filename: state.currentFilename,
          language: $('#lang-select').value
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Không thể chạy phân tích Gemini.');
      }
      deepResult = data.deep;
    } else {
      // Static hosting mode (e.g., GitHub Pages): call Gemini Interactions API directly from browser
      deepResult = await runDirectBrowserGeminiAnalysis(code, localResult, key);
    }

    state.currentDeepResult = deepResult;
    renderDeepResult(deepResult, localResult);
    showToast('Hoàn tất phân tích kết hợp Gemini 3.8 Flash!');
  } catch (err) {
    showToast(err.message || 'Lỗi khi kết nối Gemini API.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
}

function renderResults(result) {
  $('#results-empty').classList.add('is-hidden');
  $('#results-body').classList.remove('is-hidden');

  // Hero verdict & gauge
  const card = $('#verdict-card');
  card.dataset.tone = result.verdict.tone;

  const circumference = 2 * Math.PI * 50;
  const offset = circumference * (1 - result.aiProbability / 100);
  const gaugeFill = $('#gauge-fill');
  gaugeFill.style.stroke = colorVarForScore(result.aiProbability);
  gaugeFill.style.strokeDashoffset = String(offset);

  $('#gauge-value').textContent = `${result.aiProbability}%`;
  $('#gauge-value').style.color = colorVarForScore(result.aiProbability);

  const badge = $('#verdict-badge');
  badge.className = `badge badge-${result.verdict.tone}`;
  badge.textContent = result.verdict.badge;

  $('#confidence-badge').textContent = `Độ tin cậy: ${result.confidence.label} (${result.confidence.score})`;
  $('#language-badge').textContent = result.language.label;
  $('#elapsed-badge').textContent = `${result.elapsedMs} ms`;
  $('#verdict-title').textContent = result.verdict.label;
  $('#verdict-summary').textContent = result.summary;
  $('#style-profile').textContent = result.styleProfile;

  // Warnings
  const warnBox = $('#warnings-box');
  if (result.warnings.length > 0) {
    warnBox.replaceChildren(
      ...result.warnings.map((w) => el('div', {}, `⚠ ${w}`))
    );
    warnBox.classList.remove('is-hidden');
  } else {
    warnBox.classList.add('is-hidden');
  }

  $('#findings-count').textContent = String(result.findings.length);

  renderRadarChart(result.dimensions);
  renderDimensionBars(result.dimensions);
  renderTelemetry(result.metrics);
  renderFindings(result.findings);
  renderHeatmap(result);
}

function renderDeepResult(deep, localResult) {
  const card = $('#deep-card');
  card.classList.remove('is-hidden');

  $('#deep-ensemble-score').textContent = `Điểm kết hợp: ${deep.ensembleProbability}% AI (${deep.ensembleVerdict.shortLabel})`;
  $('#deep-subscore').textContent = `Cục bộ ${localResult.aiProbability}% · Gemini ${deep.aiProbability}%`;
  $('#deep-summary').textContent = deep.summary;

  const lists = $('#deep-lists');
  lists.replaceChildren(
    el(
      'div',
      { className: 'deep-list-box' },
      el('h4', {}, 'Dấu hiệu AI (Gemini nhận xét)'),
      deep.signals.length
        ? el('ul', {}, deep.signals.map((s) => el('li', {}, s)))
        : el('span', { className: 'muted' }, 'Không có dấu hiệu AI nổi bật.')
    ),
    el(
      'div',
      { className: 'deep-list-box' },
      el('h4', {}, 'Dấu hiệu Người viết'),
      deep.humanIndicators.length
        ? el('ul', {}, deep.humanIndicators.map((s) => el('li', {}, s)))
        : el('span', { className: 'muted' }, 'Chưa thấy dấu hiệu thủ công rõ rệt.')
    )
  );
}

/**
 * Custom crisp 7-Axis SVG Radar Chart (pure SVG DOM, zero external chart libraries).
 */
function renderRadarChart(dimensions) {
  const wrap = $('#radar-container');
  const dims = Object.values(dimensions);
  const count = dims.length;
  const cx = 150;
  const cy = 114;
  const maxR = 64;
  const ns = 'http://www.w3.org/2000/svg';

  const svgEl = (tag, attrs = {}) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };

  const svg = svgEl('svg', {
    viewBox: '0 0 300 228',
    width: '246',
    height: '198',
    style: 'max-width:100%;height:auto;overflow:visible',
    role: 'img',
    'aria-label': 'Biểu đồ radar 7 chiều phân tích'
  });

  // Concentric heptagon grid rings
  for (const level of [0.33, 0.66, 1]) {
    const pts = dims.map((_, idx) => {
      const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
      return `${(cx + Math.cos(angle) * maxR * level).toFixed(1)},${(cy + Math.sin(angle) * maxR * level).toFixed(1)}`;
    }).join(' ');
    svg.appendChild(svgEl('polygon', {
      points: pts,
      fill: 'none',
      stroke: 'var(--border-strong)',
      'stroke-width': level === 1 ? '1.2' : '0.8',
      'stroke-dasharray': level === 1 ? 'none' : '2 2'
    }));
  }

  // Axis spokes + labels
  const dataPoints = [];
  dims.forEach((dim, idx) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    const x2 = cx + Math.cos(angle) * maxR;
    const y2 = cy + Math.sin(angle) * maxR;
    svg.appendChild(svgEl('line', {
      x1: cx,
      y1: cy,
      x2: x2.toFixed(1),
      y2: y2.toFixed(1),
      stroke: 'var(--border)',
      'stroke-width': '1'
    }));

    const aiDirected = dim.inverted ? 100 - dim.score : dim.score;
    const r = Math.max(8, (aiDirected / 100) * maxR);
    dataPoints.push({
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r
    });

    const lx = cx + Math.cos(angle) * (maxR + 16);
    const ly = cy + Math.sin(angle) * (maxR + 16);
    const label = svgEl('text', {
      x: lx.toFixed(1),
      y: ly.toFixed(1),
      fill: 'var(--text-secondary)',
      'font-size': '10.5',
      'font-weight': '600',
      'text-anchor': Math.abs(Math.cos(angle)) < 0.25 ? 'middle' : Math.cos(angle) > 0 ? 'start' : 'end',
      'dominant-baseline': 'middle'
    });
    label.textContent = dim.inverted ? 'Máy móc' : dim.shortLabel;
    svg.appendChild(label);
  });

  // Data polygon
  const polyStr = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  svg.appendChild(svgEl('polygon', {
    points: polyStr,
    fill: 'color-mix(in srgb, var(--accent) 24%, transparent)',
    stroke: 'var(--accent)',
    'stroke-width': '2',
    'stroke-linejoin': 'round'
  }));

  for (const p of dataPoints) {
    svg.appendChild(svgEl('circle', {
      cx: p.x.toFixed(1),
      cy: p.y.toFixed(1),
      r: '3',
      fill: 'var(--accent)'
    }));
  }

  wrap.replaceChildren(svg);
}

function showDimensionPopover(dim, triggerBtn) {
  const pop = $('#dim-popover');
  $('#dim-popover-title').textContent = dim.label;
  $('#dim-popover-body').textContent = DIMENSION_HELP[dim.id] || '';
  if (typeof pop.showPopover === 'function') {
    const rect = triggerBtn.getBoundingClientRect();
    pop.style.left = `${Math.min(window.innerWidth - 316, Math.max(12, rect.left - 20))}px`;
    pop.style.top = `${Math.min(window.innerHeight - 140, rect.bottom + 8)}px`;
    pop.showPopover();
  } else {
    showToast(`${dim.label}: ${DIMENSION_HELP[dim.id] || ''}`);
  }
}

function renderDimensionBars(dimensions) {
  const list = $('#dimensions-list');
  list.replaceChildren();

  for (const dim of Object.values(dimensions)) {
    const color = colorVarForScore(dim.score, dim.inverted);
    const infoBtn = el(
      'button',
      {
        type: 'button',
        className: 'dim-info-btn',
        ariaLabel: `Giải thích ${dim.label}`,
        onClick: (e) => showDimensionPopover(dim, e.currentTarget)
      },
      'i'
    );

    const scoreText = dim.inverted ? `${dim.score}/100 (Người)` : `${dim.score}/100`;

    const row = el(
      'div',
      { className: 'dim-row' },
      el(
        'div',
        { className: 'dim-row-head' },
        el('span', { className: 'dim-label-wrap' }, dim.label, infoBtn),
        el('span', { className: 'dim-score-val', style: `color:${color}` }, scoreText)
      ),
      el(
        'div',
        { className: 'dim-track' },
        el('div', {
          className: 'dim-fill',
          style: `width:${dim.score}%;background:${color}`
        })
      )
    );
    list.appendChild(row);
  }
}

function renderTelemetry(m) {
  const grid = $('#telemetry-grid');
  const items = [
    ['Dòng code (LOC)', String(m.codeLines)],
    ['Tỷ lệ comment', `${m.commentRatio}%`],
    ['Số token', String(m.tokenCount)],
    ['Shannon Entropy', String(m.charEntropy)],
    ['Burstiness', String(m.entropyBurstiness)],
    ['Lặp 3-gram Token', `${m.tokenRepetition}%`]
  ];
  grid.replaceChildren(
    ...items.map(([label, val]) =>
      el(
        'div',
        { className: 'telemetry-item' },
        el('span', { className: 'telemetry-label' }, label),
        el('span', { className: 'telemetry-val' }, val)
      )
    )
  );
}

function renderFindings(findings) {
  const list = $('#findings-list');
  const filtered = state.findingsFilter === 'all'
    ? findings
    : findings.filter((f) => f.polarity === state.findingsFilter);

  if (filtered.length === 0) {
    list.replaceChildren(
      el(
        'div',
        { className: 'finding-card is-human' },
        el('div', { className: 'finding-title' }, 'Không có mục bằng chứng nào trong bộ lọc này'),
        el('p', { className: 'finding-detail' }, 'Thử chọn bộ lọc "Tất cả" hoặc dán đoạn mã dài hơn để thu thập thêm tín hiệu.')
      )
    );
    return;
  }

  list.replaceChildren(
    ...filtered.map((f) => {
      const isHuman = f.polarity === 'human';
      const badgeClass = isHuman ? 'badge badge-human' : f.severity === 'high' ? 'badge badge-ai-high' : 'badge badge-mixed';
      const badgeLabel = isHuman ? 'Dấu hiệu Người' : f.severity === 'high' ? 'Dấu hiệu AI mạnh' : 'Dấu hiệu AI';

      const lineChips = f.lines.length
        ? el(
            'div',
            { className: 'finding-lines' },
            f.lines.slice(0, 10).map((ln) =>
              el(
                'button',
                {
                  type: 'button',
                  className: 'line-jump-chip',
                  onClick: () => jumpToHeatmapLine(ln)
                },
                `Dòng ${ln}`
              )
            )
          )
        : null;

      return el(
        'article',
        { className: `finding-card${isHuman ? ' is-human' : ''}` },
        el(
          'div',
          { className: 'finding-head' },
          el('span', { className: 'finding-title' }, f.title),
          el('span', { className: badgeClass }, badgeLabel)
        ),
        el('p', { className: 'finding-detail' }, f.detail),
        lineChips
      );
    })
  );
}

function renderHeatmap(result) {
  const box = $('#heatmap-code-box');
  const onlyFlagged = $('#heatmap-only-flagged').checked;
  const inspector = $('#line-inspector-bar');
  inspector.textContent = 'Di chuột hoặc bấm vào một dòng có đánh dấu màu để xem lý do chi tiết.';
  box.replaceChildren();

  let renderedCount = 0;
  for (let i = 0; i < result.rawLines.length; i++) {
    const attr = result.lineAttributions[i];
    const hasReason = attr.reasons.length > 0;
    if (onlyFlagged && !hasReason) continue;
    renderedCount++;

    const lineEl = el(
      'div',
      {
        className: `hm-line level-${attr.level}${hasReason ? ' has-reason' : ''}`,
        dataset: { line: String(attr.lineNumber) },
        onMouseenter: () => {
          if (hasReason) showLineReasons(attr, inspector);
        },
        onClick: () => {
          showLineReasons(attr, inspector);
        }
      },
      el('span', { className: 'hm-num' }, String(attr.lineNumber)),
      el('span', { className: 'hm-text' }, result.rawLines[i] || ' ')
    );
    box.appendChild(lineEl);
  }

  if (renderedCount === 0) {
    box.appendChild(
      el('div', { style: 'padding:16px;color:var(--text-muted)' }, 'Không có dòng nào bị đánh dấu riêng lẻ.')
    );
  }
}

function showLineReasons(attr, inspectorEl) {
  if (!attr.reasons.length) {
    inspectorEl.textContent = `Dòng ${attr.lineNumber}: Không có tín hiệu AI hay người viết đáng chú ý.`;
    return;
  }
  inspectorEl.replaceChildren(
    el('strong', {}, `Dòng ${attr.lineNumber}: `),
    ...attr.reasons.flatMap((r, idx) => [
      idx > 0 ? ' · ' : '',
      el(
        'span',
        { style: `color:${r.polarity === 'ai' ? 'var(--ai-high)' : 'var(--human)'}` },
        `${r.polarity === 'ai' ? '[AI]' : '[Người]'} ${r.text}`
      )
    ])
  );
}

function jumpToHeatmapLine(lineNumber) {
  switchResultSubtab('heatmap');
  if ($('#heatmap-only-flagged').checked) {
    $('#heatmap-only-flagged').checked = false;
    if (state.currentResult) renderHeatmap(state.currentResult);
  }
  const target = $(`#heatmap-code-box .hm-line[data-line="${lineNumber}"]`);
  if (!target) return;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.remove('is-flash');
  void target.offsetWidth;
  target.classList.add('is-flash');
  const attr = state.currentResult?.lineAttributions?.[lineNumber - 1];
  if (attr) showLineReasons(attr, $('#line-inspector-bar'));
  setTimeout(() => target.classList.remove('is-flash'), 1600);
}

// ==========================================================================
// Batch / Project Scanner
// ==========================================================================

async function processBatchFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;

  const validFiles = [];
  state.batchFilesMap.clear();

  for (const file of files) {
    const relPath = file.webkitRelativePath || file.name;
    const parts = relPath.split(/[\\/]/);
    if (parts.some((p) => IGNORE_PATH_PARTS.has(p))) continue;
    if (file.size === 0 || file.size > 512 * 1024) continue;

    const dot = file.name.lastIndexOf('.');
    const ext = dot !== -1 ? file.name.slice(dot).toLowerCase() : '';
    if (files.length > 3 && ext && !ALLOWED_CODE_EXTS.has(ext)) continue;

    const content = await file.text();
    if (content.includes('\u0000')) continue; // skip binary
    validFiles.push({ name: relPath, content });
    state.batchFilesMap.set(relPath, content);
    if (validFiles.length >= 200) break;
  }

  if (validFiles.length === 0) {
    showToast('Không tìm thấy tệp mã nguồn văn bản hợp lệ.', true);
    return;
  }

  const batch = analyzeBatch(validFiles);
  state.batchResult = batch;
  renderBatchResults(batch);
  showToast(`Đã quét xong ${batch.totalFiles} tệp mã nguồn.`);
}

function renderBatchResults(batch) {
  $('#batch-results').classList.remove('is-hidden');
  $('#btn-export-batch-csv').classList.remove('is-hidden');

  const kpiStrip = $('#batch-kpi-strip');
  kpiStrip.replaceChildren(
    el('div', { className: 'kpi-card' }, el('span', { className: 'kpi-label' }, 'Tổng số tệp'), el('span', { className: 'kpi-val' }, String(batch.totalFiles))),
    el('div', { className: 'kpi-card' }, el('span', { className: 'kpi-label' }, 'Tổng dòng code'), el('span', { className: 'kpi-val' }, batch.totalCodeLines.toLocaleString('vi-VN'))),
    el(
      'div',
      { className: 'kpi-card' },
      el('span', { className: 'kpi-label' }, 'Trung bình AI (theo LOC)'),
      el('span', { className: 'kpi-val', style: `color:${colorVarForScore(batch.weightedAiProbability)}` }, `${batch.weightedAiProbability}%`)
    ),
    el('div', { className: 'kpi-card' }, el('span', { className: 'kpi-label' }, 'Nghi AI / Hỗn hợp / Người'), el('span', { className: 'kpi-val' }, `${batch.counts.ai} / ${batch.counts.mixed} / ${batch.counts.human}`))
  );

  const tbody = $('#batch-table-body');
  tbody.replaceChildren(
    ...batch.files.map((item) => {
      const a = item.analysis;
      const col = colorVarForScore(a.aiProbability);
      return el(
        'tr',
        {},
        el('td', { style: 'font-family:var(--font-mono);font-size:12px' }, item.name),
        el('td', {}, a.language.label),
        el('td', { className: 'num' }, String(a.metrics.codeLines)),
        el(
          'td',
          {},
          el(
            'div',
            { className: 'mini-bar-cell' },
            el('div', { className: 'mini-bar-track' }, el('div', { className: 'mini-bar-fill', style: `width:${a.aiProbability}%;background:${col}` })),
            el('strong', { style: `color:${col};font-variant-numeric:tabular-nums;min-width:34px;text-align:right` }, `${a.aiProbability}%`)
          )
        ),
        el('td', {}, el('span', { className: `badge badge-${a.verdict.tone}` }, a.verdict.badge)),
        el('td', {}, a.confidence.label),
        el(
          'td',
          { className: 'num' },
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-subtle btn-xs',
              onClick: () => {
                const raw = state.batchFilesMap.get(item.name) || '';
                switchMainView('single');
                loadCodeIntoEditor(raw, { filename: item.name, language: 'auto', runNow: true });
              }
            },
            'Soi chi tiết'
          )
        )
      );
    })
  );
}

function initBatchEvents() {
  const dz = $('#batch-dropzone');
  $('#batch-files-input').addEventListener('change', (e) => {
    processBatchFiles(e.target.files);
    e.target.value = '';
  });
  $('#batch-folder-input').addEventListener('change', (e) => {
    processBatchFiles(e.target.files);
    e.target.value = '';
  });

  for (const ev of ['dragenter', 'dragover']) {
    dz.addEventListener(ev, (e) => {
      e.preventDefault();
      dz.classList.add('is-dragover');
    });
  }
  for (const ev of ['dragleave', 'drop']) {
    dz.addEventListener(ev, (e) => {
      e.preventDefault();
      dz.classList.remove('is-dragover');
    });
  }
  dz.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) {
      processBatchFiles(e.dataTransfer.files);
    }
  });

  $('#btn-export-batch-csv').addEventListener('click', () => {
    if (!state.batchResult) return;
    const rows = [
      ['File', 'Language', 'LOC', 'AI_Probability_%', 'Verdict', 'Confidence'].join(','),
      ...state.batchResult.files.map((item) => {
        const a = item.analysis;
        const safeName = `"${item.name.replace(/"/g, '""')}"`;
        return [safeName, a.language.label, a.metrics.codeLines, a.aiProbability, `"${a.verdict.badge}"`, a.confidence.label].join(',');
      })
    ];
    downloadTextFile(rows.join('\n'), 'codeorigin-batch-report.csv', 'text/csv;charset=utf-8');
  });
}

// ==========================================================================
// Compare A / B
// ==========================================================================

function initCompareEvents() {
  $('#btn-load-compare-demo').addEventListener('click', () => {
    $('#compare-code-a').value = SAMPLE_SNIPPETS[1].code; // Human JS
    $('#compare-code-b').value = SAMPLE_SNIPPETS[3].code; // AI VI JS
    runCompare();
  });

  $('#btn-run-compare').addEventListener('click', runCompare);
}

function runCompare() {
  const codeA = $('#compare-code-a').value;
  const codeB = $('#compare-code-b').value;
  const cmp = compareSnippets(codeA, codeB);
  if (cmp.error) {
    showToast(cmp.error, true);
    return;
  }

  const out = $('#compare-output');
  out.classList.remove('is-hidden');

  const deltaSign = cmp.deltaAi > 0 ? '+' : '';
  const deltaBadgeClass = cmp.deltaAi > 10 ? 'badge-ai-high' : cmp.deltaAi < -10 ? 'badge-human' : 'badge-neutral';

  out.replaceChildren(
    el(
      'div',
      { className: 'compare-summary-banner' },
      el('div', {}, el('strong', {}, 'Nhận định so sánh: '), cmp.comparisonSummary),
      el(
        'div',
        { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        el('span', { className: `badge ${deltaBadgeClass}` }, `Chênh lệch AI: ${deltaSign}${cmp.deltaAi}%`),
        el('span', { className: 'badge badge-accent' }, `Khoảng cách văn phong: ${cmp.styleDistance}/100`)
      )
    ),
    el(
      'div',
      { className: 'compare-cards' },
      renderCompareCard('Mã nguồn A', cmp.a),
      renderCompareCard('Mã nguồn B', cmp.b)
    ),
    el(
      'div',
      { className: 'compare-dim-table' },
      el('div', { className: 'card-subtitle' }, 'So sánh chi tiết 7 chiều'),
      ...cmp.dimDeltas.map((d) =>
        el(
          'div',
          { className: 'dim-row' },
          el(
            'div',
            { className: 'dim-row-head' },
            el('span', {}, d.label),
            el(
              'span',
              { className: 'dim-score-val' },
              `A: ${d.scoreA}  →  B: ${d.scoreB} (${d.delta >= 0 ? '+' : ''}${d.delta})`
            )
          ),
          el(
            'div',
            { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px' },
            el('div', { className: 'dim-track' }, el('div', { className: 'dim-fill', style: `width:${d.scoreA}%;background:${colorVarForScore(d.scoreA, d.inverted)}` })),
            el('div', { className: 'dim-track' }, el('div', { className: 'dim-fill', style: `width:${d.scoreB}%;background:${colorVarForScore(d.scoreB, d.inverted)}` }))
          )
        )
      )
    )
  );
}

function renderCompareCard(title, res) {
  return el(
    'div',
    { className: 'compare-score-card' },
    el(
      'div',
      { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px' },
      el('strong', {}, `${title} (${res.language.label})`),
      el('span', { className: `badge badge-${res.verdict.tone}` }, `${res.aiProbability}% AI · ${res.verdict.badge}`)
    ),
    el('p', { className: 'verdict-summary', style: 'margin:0' }, res.summary)
  );
}

// ==========================================================================
// Local History & Report Export
// ==========================================================================

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    state.history = raw ? JSON.parse(raw) : [];
  } catch {
    state.history = [];
  }
  renderHistory();
}

function pushHistoryEntry(code, result) {
  const preview = code.trim().split('\n')[0].slice(0, 90);
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    filename: result.filename || '(Dán trực tiếp)',
    language: result.language.label,
    languageId: result.language.id,
    aiProbability: result.aiProbability,
    verdictBadge: result.verdict.badge,
    verdictTone: result.verdict.tone,
    preview,
    code: code.slice(0, 20000),
    createdAt: new Date().toLocaleString('vi-VN')
  };
  state.history = [entry, ...state.history.filter((h) => h.code !== entry.code)].slice(0, 25);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
  } catch {
    // Ignore storage quota errors
  }
  renderHistory();
}

function renderHistory() {
  $('#history-count').textContent = String(state.history.length);
  const list = $('#history-list');
  if (!state.history.length) {
    list.replaceChildren(
      el('p', { className: 'muted', style: 'text-align:center;padding:24px 0' }, 'Chưa có lịch sử kiểm tra nào.')
    );
    return;
  }

  list.replaceChildren(
    ...state.history.map((item) =>
      el(
        'div',
        {
          className: 'history-item',
          onClick: () => {
            switchMainView('single');
            loadCodeIntoEditor(item.code, {
              filename: item.filename === '(Dán trực tiếp)' ? '' : item.filename,
              language: 'auto',
              runNow: true
            });
          }
        },
        el(
          'div',
          { style: 'min-width:0' },
          el(
            'div',
            { style: 'display:flex;align-items:center;gap:8px;margin-bottom:3px' },
            el('strong', {}, item.filename),
            el('span', { className: 'badge badge-neutral' }, item.language),
            el('span', { className: 'muted', style: 'font-size:11.5px' }, item.createdAt)
          ),
          el('div', { className: 'history-preview' }, item.preview)
        ),
        el('span', { className: `badge badge-${item.verdictTone}` }, `${item.aiProbability}% AI · ${item.verdictBadge}`)
      )
    )
  );
}

function downloadTextFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ==========================================================================
// Bootstrap
// ==========================================================================

async function checkServerHealth() {
  // On static hosts (like GitHub Pages), skip probing /api/health to keep console completely clean
  const isLocalHost =
    location.hostname === '127.0.0.1' ||
    location.hostname === 'localhost' ||
    location.hostname === '::1';
  if (!isLocalHost) return;

  try {
    const resp = await fetch('./api/health');
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok) {
        state.hasBackendApi = true;
        state.hasServerGeminiKey = Boolean(data.hasServerGeminiKey);
        updateGeminiStatusUI();
      }
    }
  } catch {
    // Pure static fallback mode works seamlessly
  }
}

function init() {
  initTheme();
  initModals();
  renderSamplePills();
  initEditorEvents();
  initBatchEvents();
  initCompareEvents();
  loadHistory();
  updateEditorGutterAndStats();
  updateGeminiStatusUI();
  checkServerHealth();

  // Main view tabs
  for (const tab of $$('.nav-tab')) {
    tab.addEventListener('click', () => switchMainView(tab.dataset.view));
  }

  // Result subtabs
  for (const sub of $$('.subtab')) {
    sub.addEventListener('click', () => switchResultSubtab(sub.dataset.subtab));
  }

  // Findings filter chips
  for (const chip of $$('.filter-chip')) {
    chip.addEventListener('click', () => {
      state.findingsFilter = chip.dataset.filter;
      for (const c of $$('.filter-chip')) c.classList.toggle('is-active', c === chip);
      if (state.currentResult) renderFindings(state.currentResult.findings);
    });
  }

  // Heatmap filter toggle
  $('#heatmap-only-flagged').addEventListener('change', () => {
    if (state.currentResult) renderHeatmap(state.currentResult);
  });

  // Export buttons
  $('#btn-copy-md').addEventListener('click', async () => {
    if (!state.currentResult) return;
    const md = formatMarkdownReport(state.currentResult, state.currentDeepResult);
    try {
      await navigator.clipboard.writeText(md);
      showToast('Đã sao chép báo cáo Markdown vào clipboard!');
    } catch {
      downloadTextFile(md, 'codeorigin-report.md', 'text/markdown;charset=utf-8');
    }
  });

  $('#btn-download-json').addEventListener('click', () => {
    if (!state.currentResult) return;
    const payload = {
      ...state.currentResult,
      deepAnalysis: state.currentDeepResult
    };
    downloadTextFile(JSON.stringify(payload, null, 2), 'codeorigin-report.json', 'application/json;charset=utf-8');
  });

  // Clear history
  $('#btn-clear-history').addEventListener('click', () => {
    state.history = [];
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
    showToast('Đã xoá lịch sử kiểm tra.');
  });
}

init();
