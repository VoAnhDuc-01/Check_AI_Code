/**
 * Language auto-detection and comment/string-aware lightweight lexer.
 * Accurately separates code, comments, and string literals across common languages
 * so downstream heuristics never confuse string contents with code or comments.
 */

export const LANGUAGE_META = {
  javascript: { label: 'JavaScript', style: 'c', exts: ['.js', '.mjs', '.cjs', '.jsx'] },
  typescript: { label: 'TypeScript', style: 'c', exts: ['.ts', '.tsx', '.mts', '.cts'] },
  python: { label: 'Python', style: 'python', exts: ['.py', '.pyw'] },
  java: { label: 'Java', style: 'c', exts: ['.java'] },
  cpp: { label: 'C / C++', style: 'c', exts: ['.c', '.h', '.cpp', '.cc', '.cxx', '.hpp'] },
  csharp: { label: 'C#', style: 'c', exts: ['.cs'] },
  go: { label: 'Go', style: 'c', exts: ['.go'] },
  rust: { label: 'Rust', style: 'c', exts: ['.rs'] },
  php: { label: 'PHP', style: 'php', exts: ['.php'] },
  sql: { label: 'SQL', style: 'sql', exts: ['.sql'] },
  html: { label: 'HTML', style: 'html', exts: ['.html', '.htm', '.xml', '.svg'] },
  css: { label: 'CSS / SCSS', style: 'c', exts: ['.css', '.scss', '.less'] },
  shell: { label: 'Shell / Bash', style: 'hash', exts: ['.sh', '.bash', '.zsh'] },
  ruby: { label: 'Ruby', style: 'hash', exts: ['.rb'] },
  kotlin: { label: 'Kotlin', style: 'c', exts: ['.kt', '.kts'] },
  swift: { label: 'Swift', style: 'c', exts: ['.swift'] },
  generic: { label: 'Tự động / Khác', style: 'c', exts: [] }
};

const EXT_TO_LANG = new Map();
for (const [lang, meta] of Object.entries(LANGUAGE_META)) {
  for (const ext of meta.exts) {
    EXT_TO_LANG.set(ext, lang);
  }
}

export function detectLanguage(code, filename = '', forcedLang = 'auto') {
  if (forcedLang && forcedLang !== 'auto' && LANGUAGE_META[forcedLang]) {
    return { id: forcedLang, label: LANGUAGE_META[forcedLang].label, method: 'manual' };
  }

  if (filename) {
    const lower = filename.toLowerCase();
    const dot = lower.lastIndexOf('.');
    if (dot !== -1) {
      const ext = lower.slice(dot);
      if (EXT_TO_LANG.has(ext)) {
        const id = EXT_TO_LANG.get(ext);
        return { id, label: LANGUAGE_META[id].label, method: 'extension' };
      }
    }
  }

  const scores = Object.create(null);
  const bump = (lang, pts) => {
    scores[lang] = (scores[lang] || 0) + pts;
  };

  const sample = code.slice(0, 12000);

  // Python signatures
  if (/^\s*def\s+\w+\s*\([^)]*\)\s*(?:->\s*[^:]+)?:/m.test(sample)) bump('python', 6);
  if (/^\s*class\s+\w+(?:\([^)]*\))?:/m.test(sample)) bump('python', 5);
  if (/^\s*(?:from\s+[\w.]+\s+import|import\s+\w+(?:\s+as\s+\w+)?)\s*$/m.test(sample)) bump('python', 4);
  if (/if\s+__name__\s*==\s*['"]__main__['"]\s*:/.test(sample)) bump('python', 8);
  if (/\b(?:elif|None|True|False)\b/.test(sample)) bump('python', 3);
  if (/^\s*#(?!!)/m.test(sample)) bump('python', 1.5);

  // TypeScript signatures
  if (/\binterface\s+[A-Z]\w*\s*(?:extends\s+[^{]+)?\{/.test(sample)) bump('typescript', 7);
  if (/\btype\s+[A-Z]\w*\s*=\s*/.test(sample)) bump('typescript', 5);
  if (/:\s*(?:string|number|boolean|unknown|never|void|Record<|Promise<|Array<)\b/.test(sample)) bump('typescript', 6);
  if (/\bas\s+(?:const|string|number|unknown|any)\b/.test(sample)) bump('typescript', 3);

  // JavaScript signatures
  if (/\b(?:const|let|var)\s+[\w{[\]]+\s*=/.test(sample)) {
    bump('javascript', 4);
    bump('typescript', 3);
  }
  if (/=>\s*\{?/.test(sample)) {
    bump('javascript', 3);
    bump('typescript', 3);
  }
  if (/\b(?:console\.(?:log|error|warn)|document\.|window\.|export\s+(?:default|const|function|async))\b/.test(sample)) {
    bump('javascript', 4);
    bump('typescript', 2.5);
  }
  if (/\b(?:async\s+function|Promise\.all|module\.exports|require\()\b/.test(sample)) {
    bump('javascript', 4);
    bump('typescript', 2);
  }

  // Java
  if (/\bpublic\s+(?:static\s+)?(?:class|interface|enum)\s+\w+/.test(sample)) bump('java', 7);
  if (/\bSystem\.out\.println\s*\(/.test(sample)) bump('java', 7);
  if (/^\s*package\s+[\w.]+;/m.test(sample)) bump('java', 5);

  // C#
  if (/\busing\s+System(?:\.\w+)*;/.test(sample)) bump('csharp', 8);
  if (/\bnamespace\s+[\w.]+/.test(sample)) bump('csharp', 5);
  if (/\bConsole\.WriteLine\s*\(/.test(sample)) bump('csharp', 7);

  // C / C++
  if (/^\s*#include\s*[<"][^>"]+[>"]/m.test(sample)) bump('cpp', 9);
  if (/\bstd::(?:cout|cin|vector|string|map|unique_ptr)\b/.test(sample)) bump('cpp', 8);
  if (/\bprintf\s*\(|\bmalloc\s*\(|\bint\s+main\s*\(/.test(sample)) bump('cpp', 5);

  // Go
  if (/^\s*package\s+\w+\s*$/m.test(sample)) bump('go', 6);
  if (/\bfunc\s+(?:\(\w+\s+\*?\w+\)\s+)?\w+\s*\(/.test(sample)) bump('go', 7);
  if (/\bfmt\.Print|\berr\s*!=\s*nil\b/.test(sample)) bump('go', 6);

  // Rust
  if (/\bfn\s+\w+\s*(?:<[^>]+>)?\s*\([^)]*\)\s*(?:->\s*[^{]+)?\{/.test(sample)) bump('rust', 7);
  if (/\blet\s+mut\s+\w+|\bprintln!\s*\(|\bimpl\s+\w+|\bpub\s+struct\b/.test(sample)) bump('rust', 8);

  // PHP
  if (/<\?php/.test(sample)) bump('php', 12);
  if (/\$\w+\s*=\s*/.test(sample) && /->\w+/.test(sample)) bump('php', 5);

  // SQL
  if (/\bSELECT\b[\s\S]{1,120}\bFROM\b/i.test(sample)) bump('sql', 8);
  if (/\b(?:CREATE\s+TABLE|INNER\s+JOIN|LEFT\s+JOIN|GROUP\s+BY|ORDER\s+BY)\b/i.test(sample)) bump('sql', 6);

  // HTML (give strong weight when full HTML document or markup structure is present,
  // even if the file embeds <style> or <script> blocks)
  if (/<!DOCTYPE\s+html>/i.test(sample)) bump('html', 25);
  if (/<html\b[^>]*>/i.test(sample)) bump('html', 14);
  if (/<head\b[^>]*>[\s\S]*<\/head>/i.test(sample) || /<body\b[^>]*>/i.test(sample)) bump('html', 12);
  if (/<(?:section|header|footer|nav|main|article|div|form|table|ul|li|h[1-6]|p|a|img|meta|link)\b[^>]*>/i.test(sample)) {
    const htmlTagCount = (sample.match(/<\/(?:div|section|header|footer|nav|main|p|a|ul|li|h[1-6]|span|form|button|table|tr|td|html|body|head)>/gi) || []).length;
    if (htmlTagCount >= 2 && !/\bexport\s+(?:default\s+)?function\b|\breturn\s*\(\s*</.test(sample)) {
      bump('html', Math.min(20, 6 + htmlTagCount * 1.5));
    }
  }
  if (/<!--[\s\S]*?-->/.test(sample)) bump('html', 6);

  // CSS
  if (/[.#]?[\w-]+\s*\{\s*[\w-]+\s*:\s*[^;{}]+;/m.test(sample) && !/\bfunction\b|\bconst\b|\bdef\b/.test(sample)) {
    bump('css', 7);
  }

  // Shell
  if (/^#!\/(?:usr\/bin\/env\s+)?(?:ba)?sh\b/m.test(sample)) bump('shell', 10);
  if (/\bfi\b|\bdone\b|\becho\s+["'$]/.test(sample)) bump('shell', 4);

  // Ruby
  if (/^\s*def\s+\w+.*\n[\s\S]*^\s*end\s*$/m.test(sample)) bump('ruby', 7);

  // Kotlin / Swift
  if (/\bfun\s+\w+\s*\(/.test(sample) && /\b(?:val|var)\s+\w+/.test(sample)) bump('kotlin', 7);
  if (/\bguard\s+let\b|\bfunc\s+\w+\([^)]*\)\s*->/.test(sample)) bump('swift', 7);

  let bestLang = 'generic';
  let bestScore = 0;
  for (const [lang, sc] of Object.entries(scores)) {
    if (sc > bestScore) {
      bestScore = sc;
      bestLang = lang;
    }
  }

  if (bestScore < 2.5) {
    bestLang = 'generic';
  }

  return {
    id: bestLang,
    label: LANGUAGE_META[bestLang].label,
    method: 'heuristic'
  };
}

/**
 * Splits source code into parsed lines containing typed segments:
 *   { lineNumber, raw, trimmed, indent, codeText, comments: [{text, kind, isDocstring}], segments }
 */
export function lexCode(code, langId = 'generic') {
  const style = LANGUAGE_META[langId]?.style || 'c';
  const rawLines = code.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  const lines = [];
  let inBlockComment = false;
  let blockEndDelim = '*/';
  let blockIsDoc = false;
  let inTripleQuote = null; // '"""' or "'''" for Python docstrings / multiline strings
  let htmlEmbeddedMode = null; // 'style' | 'script' | null when style === 'html'

  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx];
    const lineNumber = idx + 1;
    const segments = [];
    const comments = [];
    let codeChars = '';

    // Track <style> and <script> transitions for single-file HTML documents
    let effectiveStyle = style;
    if (style === 'html') {
      if (htmlEmbeddedMode === 'style' || htmlEmbeddedMode === 'script') {
        effectiveStyle = 'c';
      }
      if (/<style\b[^>]*>/i.test(raw) && !/<\/style>/i.test(raw)) {
        htmlEmbeddedMode = 'style';
      } else if (/<script\b[^>]*>/i.test(raw) && !/<\/script>/i.test(raw)) {
        htmlEmbeddedMode = 'script';
      }
      if (/<\/style>/i.test(raw) || /<\/script>/i.test(raw)) {
        htmlEmbeddedMode = null;
      }
    }

    let i = 0;
    const len = raw.length;
    let seenCodeBeforeOnLine = false;

    const pushSeg = (type, text, startCol) => {
      if (!text) return;
      segments.push({ type, text, startCol, endCol: startCol + text.length });
      if (type === 'code') {
        codeChars += text;
        if (text.trim().length > 0) seenCodeBeforeOnLine = true;
      }
    };

    while (i < len) {
      // Continuing multi-line block comment (/* ... */ or <!-- ... -->)
      if (inBlockComment) {
        const endIdx = raw.indexOf(blockEndDelim, i);
        if (endIdx === -1) {
          const text = raw.slice(i);
          pushSeg('comment', text, i);
          comments.push({ text, kind: 'block', isDocstring: blockIsDoc, inline: false });
          i = len;
        } else {
          const endPos = endIdx + blockEndDelim.length;
          const text = raw.slice(i, endPos);
          pushSeg('comment', text, i);
          comments.push({ text, kind: 'block', isDocstring: blockIsDoc, inline: false });
          inBlockComment = false;
          blockIsDoc = false;
          i = endPos;
        }
        continue;
      }

      // Continuing Python triple-quoted block (treated as docstring/comment if standalone)
      if (inTripleQuote) {
        const endIdx = raw.indexOf(inTripleQuote, i);
        if (endIdx === -1) {
          const text = raw.slice(i);
          pushSeg(blockIsDoc ? 'comment' : 'string', text, i);
          if (blockIsDoc) comments.push({ text, kind: 'docstring', isDocstring: true, inline: false });
          i = len;
        } else {
          const endPos = endIdx + 3;
          const text = raw.slice(i, endPos);
          pushSeg(blockIsDoc ? 'comment' : 'string', text, i);
          if (blockIsDoc) comments.push({ text, kind: 'docstring', isDocstring: true, inline: false });
          inTripleQuote = null;
          blockIsDoc = false;
          i = endPos;
        }
        continue;
      }

      // Start of Python triple quotes
      if (style === 'python' && (raw.startsWith('"""', i) || raw.startsWith("'''", i))) {
        const delim = raw.slice(i, i + 3);
        const isDoc = !seenCodeBeforeOnLine;
        const closeIdx = raw.indexOf(delim, i + 3);
        if (closeIdx !== -1) {
          const text = raw.slice(i, closeIdx + 3);
          pushSeg(isDoc ? 'comment' : 'string', text, i);
          if (isDoc) comments.push({ text, kind: 'docstring', isDocstring: true, inline: false });
          i = closeIdx + 3;
        } else {
          const text = raw.slice(i);
          pushSeg(isDoc ? 'comment' : 'string', text, i);
          if (isDoc) comments.push({ text, kind: 'docstring', isDocstring: true, inline: false });
          inTripleQuote = delim;
          blockIsDoc = isDoc;
          i = len;
        }
        continue;
      }

      // Start of HTML block comment
      if (effectiveStyle === 'html' && raw.startsWith('<!--', i)) {
        const closeIdx = raw.indexOf('-->', i + 4);
        if (closeIdx !== -1) {
          const text = raw.slice(i, closeIdx + 3);
          pushSeg('comment', text, i);
          comments.push({ text, kind: 'block', isDocstring: false, inline: seenCodeBeforeOnLine });
          i = closeIdx + 3;
        } else {
          const text = raw.slice(i);
          pushSeg('comment', text, i);
          comments.push({ text, kind: 'block', isDocstring: false, inline: seenCodeBeforeOnLine });
          inBlockComment = true;
          blockEndDelim = '-->';
          blockIsDoc = false;
          i = len;
        }
        continue;
      }

      // Start of C-style / SQL / PHP / embedded CSS & JS block comment /* ... */
      if ((effectiveStyle === 'c' || effectiveStyle === 'php' || effectiveStyle === 'sql') && raw.startsWith('/*', i)) {
        const isDoc = raw.startsWith('/**', i);
        const closeIdx = raw.indexOf('*/', i + 2);
        if (closeIdx !== -1) {
          const text = raw.slice(i, closeIdx + 2);
          pushSeg('comment', text, i);
          comments.push({ text, kind: 'block', isDocstring: isDoc, inline: seenCodeBeforeOnLine });
          i = closeIdx + 2;
        } else {
          const text = raw.slice(i);
          pushSeg('comment', text, i);
          comments.push({ text, kind: 'block', isDocstring: isDoc, inline: seenCodeBeforeOnLine });
          inBlockComment = true;
          blockEndDelim = '*/';
          blockIsDoc = isDoc;
          i = len;
        }
        continue;
      }

      // Single-line comments
      const isSlashComment = (effectiveStyle === 'c' || effectiveStyle === 'php') && raw.startsWith('//', i);
      const isHashComment = (effectiveStyle === 'python' || effectiveStyle === 'hash' || effectiveStyle === 'php') && raw[i] === '#';
      const isSqlComment = effectiveStyle === 'sql' && raw.startsWith('--', i);

      if (isSlashComment || isHashComment || isSqlComment) {
        const text = raw.slice(i);
        // Ignore shebang or C preprocessor lines
        if (isHashComment && i === 0 && (text.startsWith('#!') || /^#(?:include|define|ifdef|ifndef|endif|pragma)\b/.test(text))) {
          pushSeg('code', text, i);
          i = len;
          continue;
        }
        pushSeg('comment', text, i);
        comments.push({ text, kind: 'line', isDocstring: false, inline: seenCodeBeforeOnLine });
        i = len;
        continue;
      }

      // String literals ('...', "...", `...`)
      const ch = raw[i];
      if (ch === '"' || ch === "'" || (ch === '`' && (style === 'c' || style === 'hash'))) {
        const quote = ch;
        let j = i + 1;
        while (j < len) {
          if (raw[j] === '\\') {
            j += 2;
            continue;
          }
          if (raw[j] === quote) {
            j++;
            break;
          }
          j++;
        }
        pushSeg('string', raw.slice(i, j), i);
        seenCodeBeforeOnLine = true;
        i = j;
        continue;
      }

      // Regular code chunk until next interesting character
      let j = i + 1;
      while (j < len) {
        const c = raw[j];
        if (c === '"' || c === "'" || c === '`' || c === '/' || c === '#' || c === '-' || c === '<') {
          break;
        }
        j++;
      }
      pushSeg('code', raw.slice(i, j), i);
      i = j;
    }

    const indentMatch = raw.match(/^([ \t]*)/);
    const indentStr = indentMatch ? indentMatch[1] : '';
    const indentSpaces = indentStr.replace(/\t/g, '    ').length;

    lines.push({
      lineNumber,
      raw,
      trimmed: raw.trim(),
      isEmpty: raw.trim().length === 0,
      indentStr,
      indentSpaces,
      hasTabIndent: indentStr.includes('\t'),
      hasTrailingWs: /[ \t]+$/.test(raw) && raw.trim().length > 0,
      codeText: codeChars,
      codeTrimmed: codeChars.trim(),
      isCommentOnly: codeChars.trim().length === 0 && comments.length > 0,
      comments,
      segments
    });
  }

  return lines;
}
