/**
 * Calibrated Multi-Signal Scorer, Confidence Estimator & Verdict Synthesizer.
 * Uses evidence-weighted aggregation + convergence calibration + Bayesian short-sample shrinkage
 * so short or clean uncommented code doesn't produce overconfident false positives.
 */

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

const DIMENSION_WEIGHTS = {
  comments: 0.28,
  patterns: 0.20,
  structure: 0.16,
  naming: 0.15,
  entropy: 0.11,
  forensics: 0.24,
  humanSignals: 0.24
};

export function classifyVerdict(aiProbability) {
  if (aiProbability >= 83) {
    return {
      code: 'strongly_ai',
      label: 'Rất có khả năng là Code AI',
      shortLabel: 'Code AI (Rất cao)',
      tone: 'ai-high',
      badge: 'AI Rất cao'
    };
  }
  if (aiProbability >= 65) {
    return {
      code: 'likely_ai',
      label: 'Khả năng cao là Code AI',
      shortLabel: 'Thiên về AI',
      tone: 'ai',
      badge: 'Nghi ngờ AI'
    };
  }
  if (aiProbability >= 45) {
    return {
      code: 'mixed',
      label: 'Hỗn hợp / Có hỗ trợ AI (Copilot, Cursor...)',
      shortLabel: 'Hỗn hợp / Không rõ',
      tone: 'mixed',
      badge: 'Hỗn hợp'
    };
  }
  if (aiProbability >= 25) {
    return {
      code: 'mostly_human',
      label: 'Thiên về Code Người viết',
      shortLabel: 'Thiên về Người',
      tone: 'human',
      badge: 'Thiên về Người'
    };
  }
  return {
    code: 'likely_human',
    label: 'Rất có khả năng là Code Người viết',
    shortLabel: 'Code Người (Rất cao)',
    tone: 'human-high',
    badge: 'Người viết'
  };
}

export function computeScore(signalResult, lang) {
  const { metrics, dimensions, findings } = signalResult;
  const warnings = [];

  if (metrics.isMinified) {
    warnings.push(
      'Đoạn mã có dấu hiệu bị nén (minified/bundled). Kết quả phân tích văn phong sẽ kém tin cậy trên mã đã qua trình đóng gói.'
    );
  }
  if (metrics.codeLines < 8 || metrics.tokenCount < 30) {
    warnings.push(
      `Mẫu mã nguồn khá ngắn (${metrics.codeLines} dòng code, ${metrics.tokenCount} token). Nên dán tối thiểu 15–30 dòng để độ tin cậy cao hơn.`
    );
  }
  if (metrics.totalComments === 0 && metrics.codeLines >= 15) {
    warnings.push(
      'Đoạn mã không có comment nào — bộ máy đang dựa hoàn toàn vào cấu trúc, đặt tên, mẫu phòng thủ và phân bố Entropy.'
    );
  }

  // Weighted aggregation across the 7 dimensions
  let weightedSum = 0;
  let totalWeight = 0;

  for (const [key, baseWeight] of Object.entries(DIMENSION_WEIGHTS)) {
    const dim = dimensions[key];
    if (!dim) continue;
    const effectiveWeight = baseWeight * (dim.strength ?? 0.5);
    const aiDirectedScore = dim.inverted ? 100 - dim.score : dim.score;
    weightedSum += aiDirectedScore * effectiveWeight;
    totalWeight += effectiveWeight;
  }

  let rawScore = totalWeight > 0 ? weightedSum / totalWeight : 50;

  // Converging multi-signal amplification (independent AI signals reinforcing each other)
  const aiActiveDims = ['comments', 'naming', 'structure', 'patterns', 'entropy', 'forensics']
    .filter((k) => dimensions[k].score >= 60 && dimensions[k].strength >= 0.4).length;

  const highAiFindings = findings.filter((f) => f.polarity === 'ai' && f.severity === 'high').length;
  const totalAiFindings = findings.filter((f) => f.polarity === 'ai').length;
  const totalHumanFindings = findings.filter((f) => f.polarity === 'human').length;

  if (aiActiveDims >= 3) {
    rawScore += Math.min(15, (aiActiveDims - 2) * 5.2);
  }
  if (highAiFindings >= 2) {
    rawScore += Math.min(12, highAiFindings * 4.5);
  }

  // Strong forensic smoking gun (e.g. markdown leak, invisible chars + em-dash)
  if (dimensions.forensics.score >= 75) {
    rawScore = Math.max(rawScore, 74) + (dimensions.forensics.score - 75) * 0.45;
  }

  // Strong human counter-evidence pull-down
  if (totalHumanFindings >= 2 && highAiFindings === 0) {
    rawScore -= Math.min(18, 6 + totalHumanFindings * 4.5);
  } else if (totalHumanFindings >= 1 && totalAiFindings === 0) {
    rawScore -= 12;
  }

  // Clean uncommented short-to-medium code with zero AI findings should lean human, not alarm
  if (totalAiFindings === 0 && metrics.codeLines >= 8) {
    rawScore = Math.min(rawScore, 36);
  }

  // Bayesian shrinkage toward uncertain prior (50) for very tiny snippets or minified files
  if (metrics.isMinified) {
    rawScore = 50 + (rawScore - 50) * 0.35;
  } else if (metrics.codeLines < 8 && highAiFindings === 0) {
    const factor = clamp(metrics.codeLines / 8, 0.35, 0.9);
    rawScore = 50 + (rawScore - 50) * factor;
  }

  const aiProbability = clamp(Math.round(rawScore), 1, 99);
  const humanProbability = 100 - aiProbability;
  const verdict = classifyVerdict(aiProbability);

  // Confidence estimation (0..100) based on sample volume, signal count, and polarity agreement
  const sizeFactor = clamp((metrics.codeLines - 4) / 28, 0.15, 1.0);
  const signalCount = totalAiFindings + totalHumanFindings;
  const evidenceFactor = clamp(0.3 + signalCount * 0.11, 0.3, 1.0);
  const polarityConflict = totalAiFindings > 0 && totalHumanFindings > 0
    ? Math.min(totalAiFindings, totalHumanFindings) / Math.max(totalAiFindings, totalHumanFindings)
    : 0;
  const agreementFactor = 1 - polarityConflict * 0.38;
  const extremenessFactor = clamp(Math.abs(aiProbability - 50) / 38, 0.35, 1.0);

  let confScore = (sizeFactor * 0.38 + evidenceFactor * 0.25 + agreementFactor * 0.2 + extremenessFactor * 0.17) * 100;
  if (metrics.isMinified) confScore *= 0.4;
  if (metrics.codeLines < 6) confScore *= 0.55;
  confScore = clamp(Math.round(confScore), 15, 96);

  const confidence = {
    score: confScore,
    level: confScore >= 72 ? 'high' : confScore >= 46 ? 'medium' : 'low',
    label: confScore >= 72 ? 'Cao' : confScore >= 46 ? 'Trung bình' : 'Thấp'
  };

  // Build concise, informative Vietnamese narrative summary
  const topAi = findings.filter((f) => f.polarity === 'ai').slice(0, 2);
  const topHuman = findings.filter((f) => f.polarity === 'human').slice(0, 2);

  let summary = '';
  if (aiProbability >= 65) {
    const reasons = topAi.map((f) => f.title.toLowerCase()).join('; ');
    summary = `Đoạn mã ${lang.label} này mang nhiều đặc trưng của mã nguồn do AI sinh (${aiProbability}%): ${reasons || 'cấu trúc đồng đều và văn phong chuẩn mực bất thường'}.`;
    if (topHuman.length > 0) {
      summary += ` Tuy nhiên vẫn có một vài dấu vết chỉnh sửa thủ công (${topHuman[0].title.toLowerCase()}).`;
    }
  } else if (aiProbability <= 44) {
    const reasons = topHuman.map((f) => f.title.toLowerCase()).join('; ');
    summary = `Đoạn mã ${lang.label} thể hiện nhiều dấu hiệu tự nhiên của lập trình viên (${humanProbability}% thiên về người viết)${reasons ? `: ${reasons}` : ', ít dấu hiệu mẫu khuôn của LLM'}.`;
  } else {
    summary = `Đoạn mã ${lang.label} nằm ở vùng giao thoa (${aiProbability}% AI / ${humanProbability}% Người) — thường gặp ở code người viết có dùng AI gợi ý (Copilot/Cursor) hoặc code AI đã được lập trình viên chỉnh sửa lại.`;
  }

  // Estimated AI model style hint (purely exploratory stylistic observation)
  let styleProfile = 'Không xác định';
  if (aiProbability >= 65) {
    const hasEmDash = findings.some((f) => f.id === 'em-dash-comments');
    const hasNarrator = findings.some((f) => f.id === 'narrator-comments');
    const hasDocstrings = findings.some((f) => f.id === 'formulaic-docstrings');
    const hasEmoji = findings.some((f) => f.id === 'emoji-logs');

    if (hasEmDash && hasDocstrings) {
      styleProfile = 'Văn phong chuẩn chỉnh, giàu tài liệu (tương đồng Claude / GPT-4 / Gemini)';
    } else if (hasNarrator || hasEmoji) {
      styleProfile = 'Văn phong giải thích từng bước / hướng dẫn (tương đồng ChatGPT / Gemini)';
    } else {
      styleProfile = 'Văn phong hoàn thiện tự động (tương đồng Copilot / LLM sinh code)';
    }
  } else if (aiProbability <= 40) {
    styleProfile = 'Văn phong lập trình thực chiến (Human-authored)';
  } else {
    styleProfile = 'Văn phong pha trộn (Human + AI Co-authored)';
  }

  return {
    aiProbability,
    humanProbability,
    verdict,
    confidence,
    styleProfile,
    summary,
    warnings
  };
}
