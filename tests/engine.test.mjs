import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCode,
  analyzeBatch,
  compareSnippets,
  formatMarkdownReport,
  SAMPLE_SNIPPETS
} from '../src/engine/index.js';
import { detectLanguage, lexCode } from '../src/engine/language.js';
import { createAppServer } from '../server.mjs';

describe('Language detection & Lexer', () => {
  it('detects languages from filename and syntax heuristics', () => {
    assert.equal(detectLanguage('const x = 1;', 'app.ts').id, 'typescript');
    assert.equal(detectLanguage('def hello():\n    return True').id, 'python');
    assert.equal(detectLanguage('package main\nfunc main() { fmt.Println("hi") }').id, 'go');
    assert.equal(detectLanguage('#include <iostream>\nint main() { std::cout << 1; }').id, 'cpp');
  });

  it('does not confuse URLs inside strings with line comments', () => {
    const code = `const url = "https://example.com/api"; // real comment\nconst a = 'http://foo//bar';`;
    const lines = lexCode(code, 'javascript');
    assert.equal(lines[0].comments.length, 1);
    assert.equal(lines[0].comments[0].text, '// real comment');
    assert.equal(lines[1].comments.length, 0);
  });
});

describe('AI Code Detection Engine calibration', () => {
  it('detects classic AI Python code with high probability and confidence', () => {
    const aiSample = SAMPLE_SNIPPETS.find((s) => s.id === 'ai-python');
    const res = analyzeCode(aiSample.code, { filename: aiSample.filename });
    assert.equal(res.empty, false);
    assert.ok(res.aiProbability >= 75, `Expected >= 75%, got ${res.aiProbability}%`);
    assert.equal(res.confidence.level, 'high');
    assert.ok(res.findings.some((f) => f.id === 'narrator-comments'));
  });

  it('recognizes authentic human JS code with low AI probability', () => {
    const humanSample = SAMPLE_SNIPPETS.find((s) => s.id === 'human-js');
    const res = analyzeCode(humanSample.code, { filename: humanSample.filename });
    assert.ok(res.aiProbability <= 30, `Expected <= 30%, got ${res.aiProbability}%`);
    assert.ok(res.findings.some((f) => f.polarity === 'human'));
  });

  it('classifies mixed Copilot-style TS code in the uncertain/middle or human-leaning zone', () => {
    const mixedSample = SAMPLE_SNIPPETS.find((s) => s.id === 'mixed-ts');
    const res = analyzeCode(mixedSample.code, { filename: mixedSample.filename });
    assert.ok(res.aiProbability >= 20 && res.aiProbability <= 65, `Got ${res.aiProbability}%`);
  });

  it('catches Vietnamese AI comments and hidden em-dash / placeholder forensics', () => {
    const viAi = SAMPLE_SNIPPETS.find((s) => s.id === 'subtle-ai-vi');
    const res = analyzeCode(viAi.code, { filename: viAi.filename });
    assert.ok(res.aiProbability >= 80, `Expected >= 80%, got ${res.aiProbability}%`);
    assert.ok(res.findings.some((f) => f.id === 'em-dash-comments'));
    assert.ok(res.findings.some((f) => f.id === 'ai-placeholders'));
  });

  it('avoids false positive alarm on clean uncommented algorithmic human code', () => {
    const cleanHuman = [
      'export function binarySearch(arr, target) {',
      '  let lo = 0;',
      '  let hi = arr.length - 1;',
      '  while (lo <= hi) {',
      '    const mid = (lo + hi) >>> 1;',
      '    if (arr[mid] === target) return mid;',
      '    if (arr[mid] < target) lo = mid + 1;',
      '    else hi = mid - 1;',
      '  }',
      '  return -1;',
      '}'
    ].join('\n');
    const res = analyzeCode(cleanHuman, { filename: 'bsearch.js' });
    assert.ok(res.aiProbability <= 45, `Clean uncommented code falsely flagged: ${res.aiProbability}%`);
  });

  it('detects subtle AI code even without comments via defensive & naming signals', () => {
    const subtleAi = [
      'export async function fetchData(userInput) {',
      '  if (!userInput || typeof userInput !== "string") {',
      '    throw new Error("Invalid input provided");',
      '  }',
      '  try {',
      '    const response = await fetch("/api/users/" + encodeURIComponent(userInput));',
      '    if (!response.ok) {',
      '      throw new Error("Failed to fetch data");',
      '    }',
      '    const responseData = await response.json();',
      '    const processedData = {',
      '      name: responseData.name || "John Doe",',
      '      email: responseData.email || "john@example.com"',
      '    };',
      '    return processedData;',
      '  } catch (error) {',
      '    console.error("An unexpected error occurred:", error);',
      '    throw error;',
      '  }',
      '}'
    ].join('\n');
    const res = analyzeCode(subtleAi, { filename: 'fetchData.js' });
    assert.ok(res.aiProbability >= 55, `Expected subtle AI >= 55%, got ${res.aiProbability}%`);
  });

  it('flags zero-width Unicode characters and warns on short & minified inputs', () => {
    const withZws = 'const x = 1;\u200B\n// Step 1: Initialize value\nreturn x;';
    const resZws = analyzeCode(withZws);
    assert.ok(resZws.findings.some((f) => f.id === 'invisible-unicode'));
    assert.ok(resZws.warnings.length >= 1);

    const minified = 'function a(b){return b.map(function(x){return x*2}).filter(function(x){return x>3})}var r=a([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30]);console.log(r.join(",")+r.reverse().join(",")+r.slice(0,10).join(",")+r.length);';
    const resMin = analyzeCode(minified);
    assert.equal(resMin.metrics.isMinified, true);
    assert.equal(resMin.confidence.level, 'low');
  });

  it('catches AI-generated HTML landing pages and distinguishes real hand-coded HTML', () => {
    const aiHtmlSample = SAMPLE_SNIPPETS.find((s) => s.id === 'ai-html');
    const aiRes = analyzeCode(aiHtmlSample.code, { filename: aiHtmlSample.filename });
    assert.equal(aiRes.language.id, 'html');
    assert.ok(aiRes.aiProbability >= 78, `Expected AI HTML >= 78%, got ${aiRes.aiProbability}%`);
    assert.ok(aiRes.findings.some((f) => f.id === 'html-section-comments'));
    assert.ok(aiRes.findings.some((f) => f.id === 'html-ai-css-signature'));

    const humanHtml = [
      '<!DOCTYPE html>',
      '<html lang="vi">',
      '<head>',
      '  <meta charset="utf-8">',
      '  <title>Kho hang noi bo</title>',
      '  <link rel="stylesheet" href="./css/kho-v2.css">',
      '</head>',
      '<body>',
      '  <!-- fix tam layout tren man 1366px (BUG-219) -->',
      '  <div class="khung-chinh" style="margin-top:13px">',
      '    <img src="./assets/logo-cty.png" alt="logo">',
      '    <!-- <div class="old-banner">Khuyen mai thang 5</div> -->',
      '    <table class=\'bang-sp\'>',
      '      {% for sp in danh_sach_sp %}',
      '      <tr><td>{{ sp.ma }}</td><td>{{ sp.ten }}</td></tr>',
      '      {% endfor %}',
      '    </table>',
      '  </div>',
      '  <script src="./js/nhap-kho.js"></script>',
      '</body>',
      '</html>'
    ].join('\n');
    const humanRes = analyzeCode(humanHtml, { filename: 'kho.html' });
    assert.equal(humanRes.language.id, 'html');
    assert.ok(humanRes.aiProbability <= 30, `Expected human HTML <= 30%, got ${humanRes.aiProbability}%`);
  });

  it('supports batch scanning, comparison, and markdown reporting', () => {
    const batch = analyzeBatch(
      SAMPLE_SNIPPETS.map((s) => ({ name: s.filename, content: s.code }))
    );
    assert.equal(batch.totalFiles, SAMPLE_SNIPPETS.length);
    assert.ok(batch.files[0].analysis.aiProbability >= batch.files.at(-1).analysis.aiProbability);

    const cmp = compareSnippets(SAMPLE_SNIPPETS[1].code, SAMPLE_SNIPPETS[0].code);
    assert.ok(cmp.deltaAi > 40);
    assert.ok(cmp.styleDistance > 15);

    const md = formatMarkdownReport(cmp.b);
    assert.ok(md.includes('Báo cáo kiểm tra mã nguồn AI'));
  });
});

describe('HTTP Server & REST API', () => {
  it('serves UI and API endpoints cleanly while blocking path traversal', async () => {
    const server = createAppServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const health = await fetch(`${base}/api/health`).then((r) => r.json());
      assert.equal(health.ok, true);

      const htmlResp = await fetch(`${base}/`);
      assert.equal(htmlResp.status, 200);
      const html = await htmlResp.text();
      assert.ok(html.includes('CodeOrigin'));
      assert.ok(html.includes('./styles.css'), 'Uses relative CSS path for GitHub Pages compatibility');
      assert.ok(html.includes('./app.js'), 'Uses relative JS path for GitHub Pages compatibility');

      const engineResp = await fetch(`${base}/src/engine/index.js`);
      assert.equal(engineResp.status, 200);
      assert.ok((engineResp.headers.get('content-type') || '').includes('javascript'));

      const analyzeResp = await fetch(`${base}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'demo.py',
          code: SAMPLE_SNIPPETS[0].code
        })
      });
      assert.equal(analyzeResp.status, 200);
      const data = await analyzeResp.json();
      assert.ok(data.aiProbability >= 75);

      const travResp = await fetch(`${base}/../package.json`);
      assert.ok(travResp.status === 403 || travResp.status === 404);

      const serverLeakResp = await fetch(`${base}/server.mjs`);
      assert.equal(serverLeakResp.status, 404);

      const pkgLeakResp = await fetch(`${base}/package.json`);
      assert.equal(pkgLeakResp.status, 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
