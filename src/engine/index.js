/**
 * Unified entry point for the CodeOrigin AI Code Detection Engine.
 * Works identically in Browser (ES Module), Node.js Server, and CLI.
 */

import { detectLanguage, lexCode, LANGUAGE_META } from './language.js';
import { extractSignals } from './signals.js';
import { computeScore, classifyVerdict } from './scorer.js';
export { SAMPLE_SNIPPETS } from './samples.js';
export { LANGUAGE_META, classifyVerdict };

export function analyzeCode(code, options = {}) {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const source = typeof code === 'string' ? code : '';
  const filename = options.filename || '';
  const forcedLanguage = options.language || 'auto';

  if (!source.trim()) {
    return {
      empty: true,
      error: 'Vui lòng nhập hoặc tải lên mã nguồn cần kiểm tra.'
    };
  }

  const language = detectLanguage(source, filename, forcedLanguage);
  const lines = lexCode(source, language.id);
  const signals = extractSignals(source, lines, language);
  const scoring = computeScore(signals, language);

  const elapsedMs = Number(
    ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start).toFixed(2)
  );

  return {
    empty: false,
    filename: filename || null,
    language,
    elapsedMs,
    analyzedAt: new Date().toISOString(),
    ...scoring,
    metrics: signals.metrics,
    dimensions: signals.dimensions,
    findings: signals.findings,
    lineAttributions: signals.lineAttributions,
    rawLines: lines.map((l) => l.raw)
  };
}

export function analyzeBatch(files) {
  const results = [];
  for (const file of files) {
    if (!file || typeof file.content !== 'string' || !file.content.trim()) continue;
    const analysis = analyzeCode(file.content, {
      filename: file.name || file.path || 'untitled',
      language: file.language || 'auto'
    });
    if (!analysis.empty) {
      results.push({
        name: file.name || file.path || 'untitled',
        size: file.content.length,
        analysis
      });
    }
  }

  results.sort((a, b) => b.analysis.aiProbability - a.analysis.aiProbability);

  const totalFiles = results.length;
  const totalCodeLines = results.reduce((s, r) => s + r.analysis.metrics.codeLines, 0);
  const weightedAi = totalCodeLines > 0
    ? Math.round(
        results.reduce(
          (s, r) => s + r.analysis.aiProbability * Math.max(1, r.analysis.metrics.codeLines),
          0
        ) / totalCodeLines
      )
    : 0;

  const flaggedAiCount = results.filter((r) => r.analysis.aiProbability >= 65).length;
  const mixedCount = results.filter(
    (r) => r.analysis.aiProbability >= 45 && r.analysis.aiProbability < 65
  ).length;
  const humanCount = results.filter((r) => r.analysis.aiProbability < 45).length;

  return {
    totalFiles,
    totalCodeLines,
    weightedAiProbability: weightedAi,
    overallVerdict: classifyVerdict(weightedAi),
    counts: {
      ai: flaggedAiCount,
      mixed: mixedCount,
      human: humanCount
    },
    files: results
  };
}

export function compareSnippets(codeA, codeB, optionsA = {}, optionsB = {}) {
  const a = analyzeCode(codeA, optionsA);
  const b = analyzeCode(codeB, optionsB);
  if (a.empty || b.empty) {
    return { error: 'Cần nhập đầy đủ mã nguồn cho cả 2 cột A và B để so sánh.' };
  }

  const deltaAi = b.aiProbability - a.aiProbability;
  const dimKeys = Object.keys(a.dimensions);
  const dimDeltas = dimKeys.map((k) => ({
    id: k,
    label: a.dimensions[k].label,
    scoreA: a.dimensions[k].score,
    scoreB: b.dimensions[k].score,
    delta: b.dimensions[k].score - a.dimensions[k].score,
    inverted: Boolean(a.dimensions[k].inverted)
  }));

  // Euclidean stylometric distance across normalized 7 dimensions (0..100)
  const sqSum = dimDeltas.reduce((sum, d) => sum + d.delta ** 2, 0);
  const styleDistance = Math.round(Math.sqrt(sqSum / dimDeltas.length));

  let comparisonSummary = '';
  if (Math.abs(deltaAi) <= 8 && styleDistance <= 12) {
    comparisonSummary = `Hai đoạn mã có phong cách rất gần nhau (chênh lệch xác suất AI chỉ ${Math.abs(deltaAi)}%, khoảng cách văn phong ${styleDistance}/100).`;
  } else if (deltaAi > 0) {
    comparisonSummary = `Đoạn B có xu hướng giống Code AI cao hơn Đoạn A là +${deltaAi}% (từ ${a.aiProbability}% → ${b.aiProbability}%), khoảng cách văn phong ${styleDistance}/100.`;
  } else {
    comparisonSummary = `Đoạn B mang tính tự nhiên (người viết) cao hơn Đoạn A (${a.aiProbability}% → ${b.aiProbability}%, giảm ${Math.abs(deltaAi)}% dấu hiệu AI), khoảng cách văn phong ${styleDistance}/100.`;
  }

  return {
    a,
    b,
    deltaAi,
    styleDistance,
    dimDeltas,
    comparisonSummary
  };
}

export function formatMarkdownReport(result, deepResult = null) {
  const lines = [
    `# Báo cáo kiểm tra mã nguồn AI — CodeOrigin`,
    ``,
    `- **Tệp:** ${result.filename || '(Đoạn mã dán trực tiếp)'}`,
    `- **Ngôn ngữ:** ${result.language.label}`,
    `- **Kết luận:** **${result.verdict.label}**`,
    `- **Xác suất Code AI:** **${result.aiProbability}%** | **Code Người viết:** **${result.humanProbability}%**`,
    `- **Độ tin cậy:** ${result.confidence.label} (${result.confidence.score}/100)`,
    `- **Hồ sơ văn phong:** ${result.styleProfile}`,
    `- **Thống kê:** ${result.metrics.codeLines} dòng code, ${result.metrics.commentLines} dòng comment (${result.metrics.commentRatio}%), ${result.metrics.tokenCount} token`,
    ``,
    `## Tóm tắt`,
    result.summary,
    ``,
    `## Điểm chi tiết theo 7 chiều phân tích`,
    `| Chiều phân tích | Điểm (0–100) | Ghi chú |`,
    `|---|---:|---|`
  ];

  for (const dim of Object.values(result.dimensions)) {
    lines.push(
      `| ${dim.label} | ${dim.score} | ${dim.inverted ? 'Càng cao càng giống người viết' : 'Càng cao càng nhiều dấu hiệu AI'} |`
    );
  }

  lines.push('', '## Bằng chứng nổi bật');
  if (result.findings.length === 0) {
    lines.push('- Không phát hiện dấu hiệu AI hay dấu hiệu ngoại lệ nổi bật nào.');
  } else {
    for (const f of result.findings) {
      const icon = f.polarity === 'ai' ? '🔴 [AI]' : '🟢 [Người]';
      const lineRef = f.lines.length ? ` (Dòng: ${f.lines.slice(0, 8).join(', ')})` : '';
      lines.push(`- ${icon} **${f.title}**${lineRef}: ${f.detail}`);
    }
  }

  if (deepResult) {
    lines.push(
      '',
      `## Đánh giá chuyên sâu bằng Gemini (${deepResult.model})`,
      `- **Xác suất AI (Gemini):** **${deepResult.aiProbability}%**`,
      `- **Điểm kết hợp (Hybrid Ensemble):** **${deepResult.ensembleProbability}%**`,
      `- **Nhận định:** ${deepResult.summary}`,
      ...(deepResult.signals || []).map((s) => `- ${s}`)
    );
  }

  lines.push('', `---`, `*Tạo bởi CodeOrigin AI Detector lúc ${result.analyzedAt}*`);
  return lines.join('\n');
}
