#!/usr/bin/env node
/**
 * CodeOrigin CLI — Scan a source file or directory for AI-generated code signals.
 * Usage:
 *   node cli.mjs <file-or-directory> [--json] [--threshold 65]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { analyzeCode, analyzeBatch, LANGUAGE_META } from './src/engine/index.js';

const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', 'out', 'coverage', '.venv', 'venv', '__pycache__', '.idea', '.vscode'
]);

const CODE_EXTS = new Set(
  Object.values(LANGUAGE_META).flatMap((m) => m.exts)
);

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m'
};

function colorForProb(p) {
  if (p >= 65) return C.red;
  if (p >= 45) return C.yellow;
  return C.green;
}

async function collectFiles(targetPath, rootDir = targetPath) {
  const stat = await fs.stat(targetPath);
  if (stat.isFile()) {
    const content = await fs.readFile(targetPath, 'utf8');
    return [{ name: path.relative(path.dirname(rootDir), targetPath) || path.basename(targetPath), content }];
  }

  const collected = [];
  const entries = await fs.readdir(targetPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      const sub = await collectFiles(path.join(targetPath, entry.name), rootDir);
      collected.push(...sub);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!CODE_EXTS.has(ext)) continue;
      const full = path.join(targetPath, entry.name);
      const st = await fs.stat(full);
      if (st.size > 512 * 1024 || st.size === 0) continue; // skip > 512KB
      const content = await fs.readFile(full, 'utf8');
      collected.push({ name: path.relative(rootDir, full), content });
    }
  }
  return collected;
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const thresholdIdx = args.indexOf('--threshold');
  const threshold = thresholdIdx !== -1 ? Number(args[thresholdIdx + 1]) || 65 : 65;
  const target = args.find((a) => !a.startsWith('--') && (thresholdIdx === -1 || a !== args[thresholdIdx + 1]));

  if (!target) {
    console.log('Cách dùng: node cli.mjs <đường-dẫn-file-hoặc-thư-mục> [--json] [--threshold 65]');
    process.exit(1);
  }

  const resolved = path.resolve(target);
  const stat = await fs.stat(resolved).catch(() => null);
  if (!stat) {
    console.error(`Không tìm thấy đường dẫn: ${resolved}`);
    process.exit(1);
  }

  if (stat.isFile()) {
    const content = await fs.readFile(resolved, 'utf8');
    const result = analyzeCode(content, { filename: path.basename(resolved) });
    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const col = colorForProb(result.aiProbability);
      console.log(`\n${C.bold}${C.cyan}CodeOrigin AI Detector${C.reset} — ${path.basename(resolved)} (${result.language.label})`);
      console.log(`Kết luận   : ${col}${C.bold}${result.aiProbability}% AI${C.reset} (${result.verdict.label}) | Độ tin cậy: ${result.confidence.label}`);
      console.log(`Tóm tắt    : ${result.summary}`);
      console.log(`Thông số   : ${result.metrics.codeLines} dòng code, ${result.metrics.commentLines} comment (${result.metrics.commentRatio}%), Burstiness ${result.metrics.entropyBurstiness}`);
      if (result.findings.length > 0) {
        console.log(`\nBằng chứng chính:`);
        for (const f of result.findings.slice(0, 6)) {
          const tag = f.polarity === 'ai' ? `${C.red}[AI]${C.reset}` : `${C.green}[Người]${C.reset}`;
          const lines = f.lines.length ? ` ${C.dim}(dòng ${f.lines.slice(0, 5).join(', ')})${C.reset}` : '';
          console.log(`  ${tag} ${f.title}${lines}`);
        }
      }
      console.log('');
    }
    process.exit(result.aiProbability >= threshold ? 2 : 0);
  }

  const files = await collectFiles(resolved, resolved);
  if (files.length === 0) {
    console.log('Không tìm thấy tệp mã nguồn hợp lệ trong thư mục này.');
    process.exit(0);
  }

  const batch = analyzeBatch(files);
  if (asJson) {
    console.log(JSON.stringify(batch, null, 2));
  } else {
    const overallCol = colorForProb(batch.weightedAiProbability);
    console.log(`\n${C.bold}${C.cyan}CodeOrigin Batch Scan${C.reset} — ${resolved}`);
    console.log(
      `Tổng quan: ${batch.totalFiles} tệp (${batch.totalCodeLines} dòng code) | Trung bình trọng số: ${overallCol}${C.bold}${batch.weightedAiProbability}% AI${C.reset} (${batch.overallVerdict.shortLabel})`
    );
    console.log(
      `Phân bổ  : ${C.red}${batch.counts.ai} Nghi AI${C.reset} · ${C.yellow}${batch.counts.mixed} Hỗn hợp${C.reset} · ${C.green}${batch.counts.human} Người viết${C.reset}\n`
    );
    for (const item of batch.files) {
      const p = item.analysis.aiProbability;
      const col = colorForProb(p);
      console.log(
        `  ${col}${String(p).padStart(3)}%${C.reset}  ${item.name.padEnd(36)}  ${C.dim}${item.analysis.language.label.padEnd(12)} ${item.analysis.metrics.codeLines} LOC  [${item.analysis.verdict.badge}]${C.reset}`
      );
    }
    console.log('');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
