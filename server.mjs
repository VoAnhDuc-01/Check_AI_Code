/**
 * CodeOrigin Local Web Server & API (Zero-dependency Node.js ESM).
 * Serves static UI from /public, shared detection engine from /src/engine,
 * and REST API endpoints including optional Gemini 3.8 Flash Deep Analysis.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeCode, analyzeBatch, compareSnippets, classifyVerdict } from './src/engine/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STATIC_ROOT_DIR = __dirname;
const ENGINE_DIR = path.join(__dirname, 'src', 'engine');
const ALLOWED_ROOT_STATIC = new Set(['index.html', 'styles.css', 'app.js', '404.html']);
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3456);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Payload quá lớn (vượt giới hạn cho phép).');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('JSON đầu vào không hợp lệ.');
    err.status = 400;
    throw err;
  }
}

async function serveStaticFile(res, baseDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.resolve(baseDir, safePath);
  if (!fullPath.startsWith(path.resolve(baseDir))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(fullPath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': content.length,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'SAMEORIGIN',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

/**
 * Calls the Gemini Interactions API (gemini-3.8-flash) with store: false
 * and structured JSON output for semantic second-opinion review.
 */
async function runGeminiDeepAnalysis(code, localResult, apiKey) {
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

  const payload = {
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
          signals: {
            type: 'array',
            items: { type: 'string' }
          },
          human_indicators: {
            type: 'array',
            items: { type: 'string' }
          }
        },
        required: ['ai_probability', 'confidence', 'summary', 'signals', 'human_indicators']
      }
    }
  };

  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'Api-Revision': '2026-05-20'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    let msg = `Gemini API trả về lỗi HTTP ${response.status}.`;
    try {
      const parsedErr = JSON.parse(errText);
      if (parsedErr?.error?.message) msg = parsedErr.error.message;
    } catch {
      // Keep default message
    }
    const err = new Error(msg);
    err.status = response.status === 401 || response.status === 403 ? 401 : 502;
    throw err;
  }

  const interaction = await response.json();
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const textParts = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item?.type === 'text' && typeof item.text === 'string') {
          textParts.push(item.text);
        }
      }
    }
  }
  const rawOutput = textParts.join('').trim() || interaction.output_text || '';
  if (!rawOutput) {
    throw new Error('Gemini API không trả về nội dung phân tích.');
  }

  let parsed;
  try {
    parsed = JSON.parse(rawOutput);
  } catch {
    throw new Error('Không thể phân tích phản hồi JSON từ Gemini API.');
  }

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

export function createAppServer() {
  return http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = parsedUrl.pathname;

      // Health endpoint
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          name: 'CodeOrigin AI Code Detector',
          version: '1.0.0',
          hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY)
        });
      }

      // Single analysis endpoint
      if (req.method === 'POST' && pathname === '/api/analyze') {
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const result = analyzeCode(body.code || '', {
          filename: body.filename || '',
          language: body.language || 'auto'
        });
        return sendJson(res, result.empty ? 400 : 200, result);
      }

      // Batch analysis endpoint
      if (req.method === 'POST' && pathname === '/api/batch') {
        const body = await readJsonBody(req, 10 * 1024 * 1024);
        if (!Array.isArray(body.files) || body.files.length === 0) {
          return sendJson(res, 400, { error: 'Danh sách tệp rỗng.' });
        }
        return sendJson(res, 200, analyzeBatch(body.files.slice(0, 200)));
      }

      // Compare endpoint
      if (req.method === 'POST' && pathname === '/api/compare') {
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        const result = compareSnippets(
          body.codeA || '',
          body.codeB || '',
          { filename: body.filenameA || '' },
          { filename: body.filenameB || '' }
        );
        return sendJson(res, result.error ? 400 : 200, result);
      }

      // Optional Gemini Deep Analysis endpoint
      if (req.method === 'POST' && pathname === '/api/deep-analyze') {
        const body = await readJsonBody(req, 1 * 1024 * 1024);
        const apiKey = (req.headers['x-gemini-api-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
        if (!apiKey) {
          return sendJson(res, 400, {
            error: 'Chưa có Gemini API Key. Hãy nhập API key trong Cài đặt hoặc biến môi trường GEMINI_API_KEY.'
          });
        }
        const localResult = analyzeCode(body.code || '', {
          filename: body.filename || '',
          language: body.language || 'auto'
        });
        if (localResult.empty) {
          return sendJson(res, 400, { error: localResult.error });
        }
        const deep = await runGeminiDeepAnalysis(body.code || '', localResult, apiKey);
        return sendJson(res, 200, { local: localResult, deep });
      }

      // Serve shared ES module engine directly to frontend
      if (req.method === 'GET' && pathname.startsWith('/src/engine/')) {
        const rel = pathname.slice('/src/engine/'.length);
        return serveStaticFile(res, ENGINE_DIR, rel);
      }

      // Serve allowlisted static root assets only (never expose server.mjs, package.json, tests, etc.)
      if (req.method === 'GET') {
        const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
        if (!ALLOWED_ROOT_STATIC.has(rel)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
        return serveStaticFile(res, STATIC_ROOT_DIR, rel);
      }

      return sendJson(res, 405, { error: 'Method Not Allowed' });
    } catch (err) {
      const status = err?.status || 500;
      return sendJson(res, status, { error: err?.message || 'Lỗi máy chủ nội bộ.' });
    }
  });
}

// Start server when run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`\n  CodeOrigin AI Code Detector đang chạy tại: http://${HOST}:${PORT}`);
    console.log(`  Chế độ cục bộ: Sẵn sàng (100% offline, bảo mật riêng tư)`);
    console.log(
      `  Gemini Deep Analysis: ${process.env.GEMINI_API_KEY ? 'Đã kích hoạt qua GEMINI_API_KEY' : 'Tuỳ chọn (nhập key trong mục Cài đặt trên web)'}\n`
    );
  });
}
