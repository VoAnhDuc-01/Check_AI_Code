/**
 * 7-Dimensional Forensic Signal Extractor & Line-by-Line Attribution Engine.
 * Supports both English and Vietnamese LLM comment patterns alongside
 * language-agnostic structural, lexical, entropy, defensive, and hidden forensic signals.
 */

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((sum, x) => sum + (x - m) ** 2, 0) / arr.length);
}

function shannonEntropy(str) {
  if (!str || str.length === 0) return 0;
  const freq = Object.create(null);
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    freq[ch] = (freq[ch] || 0) + 1;
  }
  let h = 0;
  const n = str.length;
  for (const count of Object.values(freq)) {
    const p = count / n;
    h -= p * Math.log2(p);
  }
  return h;
}

/**
 * Fast LZ77-inspired token redundancy ratio (0 = completely unique, 1 = fully repetitive).
 * Measures structural & lexical predictability across normalized code tokens.
 */
function tokenRepetitionRatio(tokens) {
  if (tokens.length < 16) return 0;
  const ngramSize = 3;
  const seen = new Set();
  let repeated = 0;
  const total = tokens.length - ngramSize + 1;
  for (let i = 0; i < total; i++) {
    const gram = `${tokens[i]}\u0001${tokens[i + 1]}\u0001${tokens[i + 2]}`;
    if (seen.has(gram)) {
      repeated++;
    } else {
      seen.add(gram);
    }
  }
  return total > 0 ? repeated / total : 0;
}

function stripCommentSyntax(text) {
  return text
    .replace(/^\s*(?:\/\/+|#+|--+|\/\*+|\*+\/?|<!--|-->|"""|''')\s*/, '')
    .replace(/\s*(?:\*\/|-->|"""|''')\s*$/, '')
    .trim();
}

// ---------- Pattern Banks (EN + VI) ----------

const STEP_NARRATOR_RE =
  /^(?:step\s*\d+|bước\s*\d+|\d+[.)]\s+(?:[A-ZÀ-Ỹ]|[a-zà-ỹ]{3,})|first(?:ly)?,|second(?:ly)?,|next,|then,|finally,|đầu tiên,|tiếp theo,|cuối cùng,)\b/i;

const TEXTBOOK_COMMENT_RE =
  /^(?:initialize|initialise|declare|define|create|check\s+if|validate|ensure|handle|handle\s+edge\s+cases?|return\s+the|calculate|compute|iterate|loop\s+through|parse|format|convert|helper\s+function|main\s+function|example\s+usage|usage\s+example|sample\s+usage|import\s+(?:required|necessary)|set\s+up|configure|perform\s+the|extract|filter|sort|update\s+the|store\s+the|print\s+the|log\s+the|display\s+the|khởi tạo|khai báo|định nghĩa|kiểm tra\s+(?:xem|nếu|điều kiện|đầu vào|tính hợp lệ)|xử lý\s+(?:lỗi|ngoại lệ|trường hợp)|trả về\s+kết quả|tính toán|duyệt qua|lặp qua|hàm\s+(?:hỗ trợ|chính|tiện ích)|ví dụ\s+sử dụng|nhập\s+(?:các\s+)?thư viện|cấu hình|thực hiện|lọc|sắp xếp|cập nhật|hiển thị\s+kết quả|in\s+ra\s+kết quả)\b/i;

const AI_PLACEHOLDER_RE =
  /(?:\b(?:TODO|FIXME)\s*:\s*(?:replace|add\s+your|implement\s+your|insert\s+your|thay thế|thêm\s+.+\s+của bạn)|your\s+(?:code|logic|api\s*key|implementation|secret|endpoint)\s+here|\.\.\.\s*(?:rest\s+of|existing\s+code|more\s+code|other\s+fields|phần còn lại)|replace\s+with\s+your\s+(?:actual|own)|example\.com|your[-_]api[-_]key|sk-[xX*]{4,}|thay\s+bằng\s+.+\s+của\s+bạn)/i;

const HUMAN_INFORMAL_COMMENT_RE =
  /(?:\b(?:wtf|hack|hacky|kludge|janky|ugh|lmao|lol|idk|todo\s*\(|fixme\s*\(|xxx|don'?t\s+touch|do\s+not\s+touch|magic\s+number|workaround|broken|gross|temp\b|quick\s*fix|hotfix|dirty|smell|weird|sucks|legacy|revert|blame)\b|(?:JIRA|PROJ|BUG|ISSUE|TICKET|PR|GH)[-_# ]?\d+|\b(?:fix\s*tạm|sửa\s*tạm|đừng\s*xóa|không\s*được\s*xóa|chỗ\s*này|tạm\s*thời\s*để|chạy\s*được\s*rồi|ảo\s*ma|lú\s*quá|chữa\s*cháy|tối\s*ưu\s*sau|check\s*lại\s*sau)\b)/i;

const COMMENTED_OUT_CODE_RE =
  /^(?:const|let|var|return|if\s*\(|for\s*\(|while\s*\(|console\.log|print\s*\(|fmt\.Print|System\.out|def\s+\w+|function\s+\w+|import\s+|from\s+\w+\s+import|[a-zA-Z_$][\w$.]*\s*\([^)]*\)\s*;?|[a-zA-Z_$][\w$.]*\s*=\s*[^=]|<\/?(?:div|section|header|footer|nav|main|article|aside|p|a|span|img|ul|li|button|form|input|script|link|style|h[1-6]|table|tr|td)\b)/i;

const HTML_SECTION_COMMENT_RE =
  /^(?:(?:start|end)\s+(?:of\s+)?)?(?:hero|nav(?:igation)?(?:\s+bar)?|header|footer|main\s+content|features?|pricing|testimonials?|about(?:\s+us)?|contact(?:\s+form)?|cta|call\s+to\s+action|sidebar|modal|cards?|gallery|faq|services?|stats?|banner|newsletter|wrapper|styles?|scripts?|phần\s+(?:đầu|thân|chân|giới thiệu|tính năng|liên hệ|bảng giá|đánh giá)|thanh\s+điều\s+hướng|chân\s+trang|tiêu\s+đề|nội\s+dung\s+chính|khu\s+vực\s+\S+)(?:\s+(?:section|area|block|container|styles?|markup|part))?$/i;

const HTML_AI_CSS_SIG_RE =
  /(?:#667eea|#764ba2|'Segoe UI',\s*Tahoma,\s*Geneva,\s*Verdana,\s*sans-serif|from-(?:indigo|blue|violet)-(?:500|600)\s+(?:via-\S+\s+)?to-(?:purple|pink|indigo)-(?:500|600|700)|transition:\s*all\s+0\.3s\s+ease)/i;

const HTML_AI_CDN_PLACEHOLDER_RE =
  /(?:via\.placeholder\.com|placehold\.co|picsum\.photos|source\.unsplash\.com|images\.unsplash\.com\/photo-|cdn\.tailwindcss\.com)/i;

const HTML_AI_COPY_RE =
  /(?:\b(?:elevate\s+your|transform\s+your|streamline\s+your|unlock\s+the\s+power|next-generation|built\s+for\s+modern|trusted\s+by\s+(?:thousands|industry|leading)|all\s+rights\s+reserved|lorem\s+ipsum|acme\s+corp|techflow|novaai|sarah\s+johnson|michael\s+chen|john\s+doe|jane\s+doe)\b|khám\s+phá\s+sức\s+mạnh|nâng\s+tầm\s+trải\s+nghiệm|giải\s+pháp\s+toàn\s+diện|tối\s+ưu\s+hóa\s+quy\s+trình|bản\s+quyền\s+thuộc\s+về)/i;

const HTML_AI_CLASSES = new Set([
  'hero', 'hero-section', 'hero-content', 'hero-title', 'hero-subtitle', 'hero-cta',
  'features', 'features-section', 'features-grid', 'feature-card', 'feature-icon',
  'cta-button', 'cta-btn', 'cta-section', 'nav-links', 'navbar', 'nav-container',
  'footer-content', 'footer-links', 'footer-section', 'section-title', 'section-subtitle',
  'pricing-grid', 'pricing-card', 'testimonial-card', 'testimonials-grid',
  'card-grid', 'card-container', 'contact-form', 'form-group', 'btn-primary', 'btn-secondary'
]);

const HTML_TEMPLATE_ENGINE_RE = /(?:\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|<%=?|<\?php|\bv-(?:for|if|model|bind)\b|\*ng(?:For|If)\b|th:(?:each|text|if)=)/;

const AI_POLITE_ERROR_RE =
  /['"`](?:An\s+unexpected\s+error\s+occurred|An\s+error\s+occurred\s+while|Failed\s+to\s+(?:fetch|load|parse|process|save|update|connect|validate|retrieve)|Invalid\s+input(?:\s+provided)?|Input\s+must\s+be\s+a|Please\s+provide\s+a\s+valid|Unable\s+to\s+(?:fetch|find|process|complete)|Successfully\s+(?:created|updated|deleted|fetched|processed|completed)|Đã\s+xảy\s+ra\s+lỗi(?:\s+khi)?|Không\s+thể\s+(?:tải|xử lý|kết nối|tìm thấy)|Dữ\s+liệu\s+đầu\s+vào\s+không\s+hợp\s+lệ|Vui\s+lòng\s+nhập\s+giá\s+trị\s+hợp\s+lệ)/i;

const DEMO_DATA_RE =
  /(?:["'](?:John\s+Doe|Jane\s+Doe|Alice|Bob|Charlie|john@example\.com|jane@example\.com|user@example\.com|apple["']\s*,\s*["']banana|Hello,?\s+World!?)["']|\bexample_data\b|\bsample_data\b|\bsampleInput\b|\bexampleInput\b|\btestCases\b)/;

const AI_GENERIC_IDENTIFIERS = new Set([
  'result', 'results', 'response', 'data', 'items', 'item', 'value', 'values',
  'input', 'output', 'current', 'target', 'source', 'payload', 'options', 'config',
  'isValid', 'is_valid', 'handleSubmit', 'handleChange', 'handleClick', 'handleError',
  'fetchData', 'fetch_data', 'processData', 'process_data', 'validateInput', 'validate_input',
  'calculateTotal', 'calculate_total', 'formatDate', 'format_date', 'filteredItems', 'filtered_items',
  'sortedItems', 'sorted_items', 'userData', 'user_data', 'errorMessage', 'error_message',
  'formattedResult', 'formatted_result', 'totalCount', 'total_count', 'maxRetries', 'max_retries',
  'defaultOptions', 'default_options', 'helperFunction', 'helper_function', 'exampleUsage',
  'processedData', 'processed_data', 'parsedData', 'parsed_data', 'responseData', 'response_data'
]);

const HUMAN_TERSE_IDENTIFIERS = new Set([
  'cfg', 'ctx', 'idx', 'buf', 'req', 'res', 'prev', 'cur', 'fn', 'cb', 'el', 'elem',
  'dt', 'ts', 'mgr', 'svc', 'repo', 'tmp', 'ret', 'ok', 'err', 'msg', 'str', 'num',
  'arr', 'obj', 'ptr', 'len', 'cnt', 'acc', 'val', 'acc', 'env', 'arg', 'args',
  'opts', 'params', 'props', 'ref', 'hdr', 'hdrs', 'pkt', 'sock', 'fd', 'pid',
  'mtx', 'wg', 'ch', 'rx', 'tx', 'src', 'dst', 'dir', 'ext', 'rel', 'abs', 'pos', 'off'
]);

const CODE_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return',
  'function', 'const', 'let', 'var', 'class', 'extends', 'new', 'this', 'super', 'import',
  'export', 'default', 'from', 'async', 'await', 'try', 'catch', 'finally', 'throw',
  'typeof', 'instanceof', 'in', 'of', 'void', 'delete', 'true', 'false', 'null', 'undefined',
  'def', 'elif', 'pass', 'lambda', 'with', 'as', 'yield', 'raise', 'except', 'None', 'True', 'False',
  'and', 'or', 'not', 'is', 'global', 'nonlocal', 'self', 'cls', 'print', 'len', 'range', 'str', 'int', 'float', 'list', 'dict', 'set', 'bool',
  'public', 'private', 'protected', 'static', 'final', 'abstract', 'interface', 'implements',
  'package', 'void', 'boolean', 'char', 'byte', 'short', 'long', 'double', 'string', 'number',
  'func', 'struct', 'type', 'map', 'chan', 'go', 'defer', 'select', 'nil', 'fmt', 'fn', 'mut', 'pub', 'impl', 'use', 'mod', 'match', 'enum', 'crate',
  'console', 'log', 'error', 'warn', 'Math', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Promise', 'JSON', 'Date', 'Error', 'Map', 'Set', 'RegExp'
]);

export function extractSignals(code, lines, lang) {
  const findings = [];
  const lineNotes = new Map(); // lineNumber -> { delta, reasons: [{text, polarity}] }

  const addLineNote = (lineNumber, delta, text, polarity) => {
    if (!lineNumber || lineNumber < 1 || lineNumber > lines.length) return;
    let entry = lineNotes.get(lineNumber);
    if (!entry) {
      entry = { delta: 0, reasons: [] };
      lineNotes.set(lineNumber, entry);
    }
    entry.delta = clamp(entry.delta + delta, -1.5, 1.5);
    if (!entry.reasons.some((r) => r.text === text)) {
      entry.reasons.push({ text, polarity });
    }
  };

  const nonEmptyLines = lines.filter((l) => !l.isEmpty);
  const codeLines = lines.filter((l) => l.codeTrimmed.length > 0);
  const commentOnlyLines = lines.filter((l) => l.isCommentOnly);
  const allComments = [];
  for (const l of lines) {
    for (const c of l.comments) {
      const cleaned = stripCommentSyntax(c.text);
      if (cleaned.length > 0) {
        allComments.push({
          lineNumber: l.lineNumber,
          raw: c.text,
          cleaned,
          kind: c.kind,
          isDocstring: c.isDocstring,
          inline: c.inline
        });
      }
    }
  }

  const totalLines = lines.length;
  const loc = codeLines.length;
  const avgLineLen = mean(nonEmptyLines.map((l) => l.raw.length));
  const maxLineLen = nonEmptyLines.reduce((m, l) => Math.max(m, l.raw.length), 0);
  const isMinified = loc > 0 && (avgLineLen > 240 || (loc <= 3 && maxLineLen > 500));

  // =========================================================================
  // DIMENSION 1: Comment & Docstring Stylometry
  // =========================================================================
  let commentScore = 40; // Neutral default when no comments exist
  let commentStrength = 0.25;

  const narratorLines = [];
  const textbookLines = [];
  const htmlSectionLines = [];
  const placeholderLines = [];
  const redundantCommentLines = [];
  const docstringTagLines = [];
  const informalHumanLines = [];
  const commentedOutCodeLines = [];
  const sectionBannerLines = [];

  for (let idx = 0; idx < allComments.length; idx++) {
    const c = allComments[idx];
    const txt = c.cleaned;

    if (AI_PLACEHOLDER_RE.test(txt)) {
      placeholderLines.push(c.lineNumber);
      addLineNote(c.lineNumber, 0.7, 'Chứa placeholder / cụm từ hướng dẫn đặc trưng của AI', 'ai');
    }

    if (STEP_NARRATOR_RE.test(txt)) {
      narratorLines.push(c.lineNumber);
      addLineNote(c.lineNumber, 0.6, 'Comment tường thuật từng bước ("Step 1 / Bước 1 / Next...") rất phổ biến ở LLM', 'ai');
    } else if (lang.id === 'html' && HTML_SECTION_COMMENT_RE.test(txt)) {
      htmlSectionLines.push(c.lineNumber);
      addLineNote(c.lineNumber, 0.52, 'Comment đánh dấu khu vực HTML (<!-- Hero Section / Features / Footer -->) rất đặc trưng của AI', 'ai');
    } else if (TEXTBOOK_COMMENT_RE.test(txt) && txt.split(/\s+/).length >= 2) {
      textbookLines.push(c.lineNumber);
      addLineNote(c.lineNumber, 0.48, 'Comment mô tả kiểu sách giáo khoa / giải thích hiển nhiên', 'ai');
    }

    if (/@(?:param|returns?|throws?|example)\b|^(?:Args|Parameters|Returns|Raises|Yields|Attributes):/i.test(txt)) {
      docstringTagLines.push(c.lineNumber);
      addLineNote(c.lineNumber, 0.22, 'Docstring chuẩn cấu trúc đầy đủ (@param/@returns hoặc Google-style)', 'ai');
    }

    if (/^[=\-*#~]{5,}.*[=\-*#~]{5,}$/.test(txt) || /^[=\-*#]{12,}$/.test(txt)) {
      sectionBannerLines.push(c.lineNumber);
      addLineNote(c.lineNumber, 0.25, 'Dải phân cách tiêu đề trang trí kiểu mẫu AI', 'ai');
    }

    if (HUMAN_INFORMAL_COMMENT_RE.test(txt)) {
      informalHumanLines.push(c.lineNumber);
      addLineNote(c.lineNumber, -0.65, 'Comment mang sắc thái tự nhiên / thực chiến của lập trình viên', 'human');
    }

    if ((c.kind === 'line' || (lang.id === 'html' && c.kind === 'block')) && !c.inline && COMMENTED_OUT_CODE_RE.test(txt) && !TEXTBOOK_COMMENT_RE.test(txt)) {
      commentedOutCodeLines.push(c.lineNumber);
      addLineNote(c.lineNumber, -0.5, 'Mã / thẻ HTML cũ bị comment-out (dấu vết chỉnh sửa của con người)', 'human');
    }

    // Check comment redundancy against the immediately following code line
    if (!c.inline && !c.isDocstring && c.lineNumber < lines.length) {
      const nextLine = lines[c.lineNumber]; // 0-indexed next line
      if (nextLine && nextLine.codeTrimmed.length > 0 && txt.length >= 8 && txt.length <= 90) {
        const cWords = txt.toLowerCase().match(/[a-z]{4,}/g) || [];
        const codeLower = nextLine.codeTrimmed.toLowerCase();
        const overlap = cWords.filter((w) => codeLower.includes(w));
        if (cWords.length >= 2 && overlap.length / cWords.length >= 0.5 && !HUMAN_INFORMAL_COMMENT_RE.test(txt)) {
          redundantCommentLines.push(c.lineNumber);
          addLineNote(c.lineNumber, 0.32, 'Comment lặp lại gần nguyên ý nghĩa của dòng code ngay bên dưới', 'ai');
        }
      }
    }
  }

  const commentDensity = loc > 0 ? commentOnlyLines.length / loc : 0;
  const proseComments = allComments.filter((c) => !c.isDocstring && c.cleaned.split(/\s+/).length >= 3);
  const capitalizedSentenceComments = proseComments.filter(
    (c) => /^[A-ZÀ-Ỹ]/.test(c.cleaned) && !COMMENTED_OUT_CODE_RE.test(c.cleaned)
  );
  const proseFormalityRatio = proseComments.length >= 3
    ? capitalizedSentenceComments.length / proseComments.length
    : 0;

  if (allComments.length > 0) {
    commentStrength = clamp(0.45 + Math.min(allComments.length, 15) * 0.04, 0.45, 1.0);
    commentScore = 36;

    if (narratorLines.length > 0) {
      const boost = Math.min(34, 14 + narratorLines.length * 7);
      commentScore += boost;
      findings.push({
        id: 'narrator-comments',
        dimension: 'comments',
        polarity: 'ai',
        severity: narratorLines.length >= 3 ? 'high' : 'medium',
        weight: boost,
        title: `Phát hiện ${narratorLines.length} comment tường thuật theo từng bước`,
        detail: `Các cụm như "Step 1", "Bước 1", "First,", "Finally," xuất hiện ở dòng ${narratorLines.slice(0, 6).join(', ')} — phong cách trình bày từng bước điển hình của ChatGPT/Claude/Gemini.`,
        lines: narratorLines
      });
    }

    if (htmlSectionLines.length >= 2) {
      const boost = Math.min(34, 12 + htmlSectionLines.length * 5.5);
      commentScore += boost;
      findings.push({
        id: 'html-section-comments',
        dimension: 'comments',
        polarity: 'ai',
        severity: htmlSectionLines.length >= 4 ? 'high' : 'medium',
        weight: boost,
        title: `Đánh dấu tuần tự ${htmlSectionLines.length} khu vực HTML kiểu AI (<!-- Hero / Features / Footer -->)`,
        detail: `AI tạo trang HTML rất thường chèn comment nhãn chuẩn hoá phía trên từng phần (Navigation, Hero Section, Features, Footer...) tại dòng ${htmlSectionLines.slice(0, 6).join(', ')}.`,
        lines: htmlSectionLines
      });
    }

    if (textbookLines.length > 0) {
      const ratio = textbookLines.length / Math.max(1, allComments.length);
      const boost = Math.min(28, textbookLines.length * 6 + ratio * 16);
      commentScore += boost;
      findings.push({
        id: 'textbook-comments',
        dimension: 'comments',
        polarity: 'ai',
        severity: textbookLines.length >= 3 ? 'high' : 'medium',
        weight: boost,
        title: `${textbookLines.length} comment giải thích kiểu sách giáo khoa`,
        detail: `Nhiều comment mô tả các thao tác cơ bản ("Initialize...", "Check if...", "Return the result", "Khởi tạo...", "Trả về kết quả") mà dev thực tế thường bỏ qua.`,
        lines: textbookLines
      });
    }

    if (placeholderLines.length > 0) {
      const boost = Math.min(35, 18 + placeholderLines.length * 9);
      commentScore += boost;
      findings.push({
        id: 'ai-placeholders',
        dimension: 'comments',
        polarity: 'ai',
        severity: 'high',
        weight: boost,
        title: `Phát hiện ${placeholderLines.length} placeholder / mẫu điền sẵn của AI`,
        detail: `Xuất hiện dấu hiệu template AI như "Replace with your actual...", "// ... existing code ...", hoặc "example.com" tại dòng ${placeholderLines.slice(0, 5).join(', ')}.`,
        lines: placeholderLines
      });
    }

    if (redundantCommentLines.length >= 2) {
      const boost = Math.min(18, redundantCommentLines.length * 4.5);
      commentScore += boost;
      findings.push({
        id: 'redundant-comments',
        dimension: 'comments',
        polarity: 'ai',
        severity: redundantCommentLines.length >= 4 ? 'medium' : 'low',
        weight: boost,
        title: `${redundantCommentLines.length} comment trùng lặp ngữ nghĩa với dòng code kế tiếp`,
        detail: `Comment diễn giải lại trực tiếp tên hàm/biến ở ngay dòng bên dưới — hiện tượng "over-explaining" phổ biến khi AI sinh code.`,
        lines: redundantCommentLines
      });
    }

    if (docstringTagLines.length >= 3 && loc < 120) {
      const boost = Math.min(16, 6 + docstringTagLines.length * 1.8);
      commentScore += boost;
      findings.push({
        id: 'formulaic-docstrings',
        dimension: 'comments',
        polarity: 'ai',
        severity: 'medium',
        weight: boost,
        title: `Docstring chuẩn mực đầy đủ trên đoạn code ngắn (${docstringTagLines.length} thẻ)`,
        detail: `Sử dụng đầy đủ @param/@returns hoặc Args:/Returns: một cách đồng bộ trên cả các hàm phụ trợ ngắn.`,
        lines: docstringTagLines
      });
    }

    if (commentDensity > 0.28 && loc >= 12 && (textbookLines.length + narratorLines.length) > 0) {
      const boost = Math.min(14, (commentDensity - 0.25) * 35);
      commentScore += boost;
      findings.push({
        id: 'high-comment-density',
        dimension: 'comments',
        polarity: 'ai',
        severity: 'low',
        weight: boost,
        title: `Mật độ comment cao bất thường (${Math.round(commentDensity * 100)}%)`,
        detail: `Tỷ lệ dòng comment trên dòng code cao hơn mức trung bình của mã nguồn thực tế (~5–15%), đặc biệt khi đi kèm văn phong giải thích.`,
        lines: commentOnlyLines.slice(0, 8).map((l) => l.lineNumber)
      });
    }

    if (proseFormalityRatio >= 0.9 && proseComments.length >= 4) {
      commentScore += 9;
    }

    if (sectionBannerLines.length >= 2) {
      commentScore += 8;
      findings.push({
        id: 'section-banners',
        dimension: 'comments',
        polarity: 'ai',
        severity: 'low',
        weight: 8,
        title: `Sử dụng ${sectionBannerLines.length} thanh phân cách tiêu đề trang trí`,
        detail: `LLM thường chèn các dải "// === ... ===" hoặc "# --- ... ---" để chia đoạn một cách đối xứng.`,
        lines: sectionBannerLines
      });
    }

    // Human counter-signals inside comments
    if (informalHumanLines.length > 0) {
      const drop = Math.min(34, 14 + informalHumanLines.length * 10);
      commentScore -= drop;
      findings.push({
        id: 'informal-human-comments',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'high',
        weight: -drop,
        title: `Phát hiện ${informalHumanLines.length} comment tự nhiên / thực chiến`,
        detail: `Xuất hiện cách diễn đạt đời thường, ghi chú workaround, mã ticket hoặc cảnh báo trực tiếp ở dòng ${informalHumanLines.slice(0, 5).join(', ')} — AI rất hiếm khi tự viết kiểu này.`,
        lines: informalHumanLines
      });
    }

    if (commentedOutCodeLines.length > 0) {
      const drop = Math.min(26, 10 + commentedOutCodeLines.length * 7);
      commentScore -= drop;
      findings.push({
        id: 'commented-out-code',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'medium',
        weight: -drop,
        title: `Có ${commentedOutCodeLines.length} dòng code cũ bị comment-out`,
        detail: `Dấu vết thử nghiệm hoặc giữ lại đoạn code cũ khi debug (dòng ${commentedOutCodeLines.slice(0, 5).join(', ')}) là chỉ báo mạnh của lập trình viên người thật.`,
        lines: commentedOutCodeLines
      });
    }
  }
  commentScore = clamp(Math.round(commentScore), 0, 100);

  // =========================================================================
  // DIMENSION 2: Naming & Lexical Uniformity
  // =========================================================================
  const identifiers = [];
  const identifierLines = new Map();
  for (const l of codeLines) {
    const matches = l.codeText.match(/\b[a-zA-Z_$][a-zA-Z0-9_$]*\b/g) || [];
    for (const id of matches) {
      if (CODE_KEYWORDS.has(id) || id.length === 1) continue;
      identifiers.push(id);
      if (!identifierLines.has(id)) identifierLines.set(id, []);
      identifierLines.get(id).push(l.lineNumber);
    }
  }

  const uniqueIds = [...new Set(identifiers)];
  const aiGenericFound = uniqueIds.filter((id) => AI_GENERIC_IDENTIFIERS.has(id));
  const humanTerseFound = uniqueIds.filter((id) => HUMAN_TERSE_IDENTIFIERS.has(id));
  const idLengths = uniqueIds.map((id) => id.length);
  const avgIdLen = mean(idLengths);
  const idLenCv = avgIdLen > 0 ? stdDev(idLengths) / avgIdLen : 0;

  let namingScore = 44;
  let namingStrength = uniqueIds.length >= 6 ? clamp(0.4 + uniqueIds.length * 0.02, 0.4, 0.9) : 0.25;

  if (uniqueIds.length >= 5) {
    const aiLexRatio = aiGenericFound.length / uniqueIds.length;
    const humanTerseRatio = humanTerseFound.length / uniqueIds.length;

    if (aiGenericFound.length >= 3 && aiLexRatio >= 0.14) {
      const boost = Math.min(28, 8 + aiGenericFound.length * 3.5 + aiLexRatio * 28);
      namingScore += boost;
      const linesHit = [...new Set(aiGenericFound.flatMap((id) => identifierLines.get(id) || []).slice(0, 12))];
      for (const ln of linesHit.slice(0, 6)) {
        addLineNote(ln, 0.18, 'Dùng nhiều định danh khuôn mẫu phổ biến của LLM', 'ai');
      }
      findings.push({
        id: 'ai-generic-naming',
        dimension: 'naming',
        polarity: 'ai',
        severity: aiGenericFound.length >= 6 ? 'high' : 'medium',
        weight: boost,
        title: `Mật độ đặt tên khuôn mẫu AI cao (${aiGenericFound.length} định danh)`,
        detail: `Các tên biến/hàm như ${aiGenericFound.slice(0, 6).map((x) => `\`${x}\``).join(', ')} nằm trong nhóm từ vựng tần suất rất cao của mô hình ngôn ngữ.`,
        lines: linesHit
      });
    }

    // Overly verbose uniform naming (LLM signature: avg length 10..18 with very low variance)
    if (uniqueIds.length >= 10 && avgIdLen >= 10.5 && idLenCv < 0.36) {
      namingScore += 14;
      findings.push({
        id: 'uniform-verbose-identifiers',
        dimension: 'naming',
        polarity: 'ai',
        severity: 'low',
        weight: 14,
        title: `Độ dài tên biến đồng đều và dài kiểu mô tả (${avgIdLen.toFixed(1)} ký tự)`,
        detail: `Biên độ biến thiên độ dài định danh thấp (CV = ${idLenCv.toFixed(2)}), phản ánh thói quen đặt tên mô tả chuẩn chỉnh đồng loạt của AI.`,
        lines: []
      });
    }

    if (humanTerseFound.length >= 2 && humanTerseRatio >= 0.08) {
      const drop = Math.min(24, 7 + humanTerseFound.length * 4.5);
      namingScore -= drop;
      const linesHit = [...new Set(humanTerseFound.flatMap((id) => identifierLines.get(id) || []).slice(0, 10))];
      for (const ln of linesHit.slice(0, 5)) {
        addLineNote(ln, -0.22, 'Tên biến viết tắt thực dụng quen thuộc của dev', 'human');
      }
      findings.push({
        id: 'human-terse-naming',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'medium',
        weight: -drop,
        title: `Sử dụng ${humanTerseFound.length} tên biến viết tắt thực dụng`,
        detail: `Các viết tắt như ${humanTerseFound.slice(0, 6).map((x) => `\`${x}\``).join(', ')} thường xuất hiện trong code người thật hơn là code sinh tự động.`,
        lines: linesHit
      });
    }

    // Check casing consistency (mixed camelCase + snake_case in non-interop code often indicates organic human edits)
    const camelIds = uniqueIds.filter((id) => /^[a-z]+[A-Z][a-zA-Z0-9]*$/.test(id));
    const snakeIds = uniqueIds.filter((id) => /^[a-z]+_[a-z0-9_]+$/.test(id));
    if (camelIds.length >= 3 && snakeIds.length >= 3 && lang.id !== 'python') {
      namingScore -= 12;
      findings.push({
        id: 'mixed-naming-style',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'low',
        weight: -12,
        title: 'Pha trộn phong cách đặt tên (camelCase & snake_case)',
        detail: `Sự không đồng nhất nhẹ giữa ${camelIds.length} biến camelCase và ${snakeIds.length} biến snake_case thường phản ánh code được sửa thủ công theo thời gian.`,
        lines: []
      });
    }
  }
  namingScore = clamp(Math.round(namingScore), 0, 100);

  // =========================================================================
  // DIMENSION 3: Structural Symmetry & Rhythm (Burstiness)
  // =========================================================================
  let structureScore = 44;
  let structureStrength = loc >= 12 ? clamp(0.45 + loc * 0.01, 0.45, 0.9) : 0.25;

  // Detect the signature "Comment -> 1..6 code lines -> Blank -> Comment" LLM cadence!
  let cadenceCycles = 0;
  const cadenceLines = [];
  for (let i = 0; i < lines.length - 3; i++) {
    if (lines[i].isCommentOnly && !COMMENTED_OUT_CODE_RE.test(stripCommentSyntax(lines[i].comments[0]?.text || ''))) {
      let codeRun = 0;
      let j = i + 1;
      while (j < lines.length && lines[j].codeTrimmed.length > 0 && !lines[j].isEmpty) {
        codeRun++;
        j++;
      }
      if (codeRun >= 1 && codeRun <= 7 && j < lines.length && lines[j].isEmpty) {
        // Check if next non-empty line is also a comment
        let k = j + 1;
        while (k < lines.length && lines[k].isEmpty) k++;
        if (k < lines.length && lines[k].isCommentOnly) {
          cadenceCycles++;
          cadenceLines.push(lines[i].lineNumber);
          addLineNote(lines[i].lineNumber, 0.35, 'Nhịp cấu trúc đều đặn "Comment → Khối ngắn → Dòng trống" đặc trưng AI', 'ai');
        }
      }
    }
  }

  if (cadenceCycles >= 2) {
    const boost = Math.min(34, 10 + cadenceCycles * 6.5);
    structureScore += boost;
    findings.push({
      id: 'comment-block-cadence',
      dimension: 'structure',
      polarity: 'ai',
      severity: cadenceCycles >= 4 ? 'high' : 'medium',
      weight: boost,
      title: `Nhịp cấu trúc "Comment → Khối code → Dòng trống" lặp lại ${cadenceCycles} chu kỳ`,
      detail: `AI có xu hướng chia hàm thành các đoạn đều nhau 2–6 dòng, mỗi đoạn mở đầu bằng 1 dòng comment giải thích và cách nhau đúng 1 dòng trống.`,
      lines: cadenceLines
    });
  }

  // Formatting & whitespace perfection check
  const trailingWsLines = lines.filter((l) => l.hasTrailingWs).map((l) => l.lineNumber);
  const codeLengths = codeLines.map((l) => l.codeTrimmed.length);
  const lineLenCv = mean(codeLengths) > 0 ? stdDev(codeLengths) / mean(codeLengths) : 0;

  // Check operator spacing sloppiness (e.g. `a=b+1` vs `a = b + 1`)
  let tightOps = 0;
  let spacedOps = 0;
  for (const l of codeLines) {
    const tight = (l.codeText.match(/[a-zA-Z0-9)\]]=(?!=)[a-zA-Z0-9(\['"]/g) || []).length;
    const spaced = (l.codeText.match(/\s=\s/g) || []).length;
    tightOps += tight;
    spacedOps += spaced;
  }

  if (trailingWsLines.length >= 2) {
    structureScore -= 14;
    findings.push({
      id: 'trailing-whitespace',
      dimension: 'humanSignals',
      polarity: 'human',
      severity: 'low',
      weight: -14,
      title: `Có ${trailingWsLines.length} dòng dư khoảng trắng cuối dòng`,
      detail: `Code do LLM sinh trực tiếp hầu như luôn sạch tuyệt đối khoảng trắng thừa; dấu vết này thường đến từ thao tác gõ tay.`,
      lines: trailingWsLines.slice(0, 6)
    });
  }

  if (tightOps >= 2 && spacedOps >= 2) {
    structureScore -= 12;
    findings.push({
      id: 'inconsistent-operator-spacing',
      dimension: 'humanSignals',
      polarity: 'human',
      severity: 'low',
      weight: -12,
      title: 'Khoảng trắng quanh toán tử không đồng nhất tuyệt đối',
      detail: `Vừa có phép gán viết sát (${tightOps}) vừa có phép gán có khoảng trắng (${spacedOps}) — dấu hiệu chỉnh sửa thủ công không qua sinh tự động.`,
      lines: []
    });
  } else if (loc >= 20 && trailingWsLines.length === 0 && tightOps === 0 && spacedOps >= 4 && lineLenCv < 0.58) {
    // Mild AI signal only (since Prettier/Black also produces clean spacing!)
    structureScore += 9;
  }

  // Long uninterrupted dense code blocks with zero comments often belong to humans (or algorithmic coding)
  if (loc >= 25 && allComments.length === 0 && lineLenCv > 0.62) {
    structureScore -= 12;
  }

  structureScore = clamp(Math.round(structureScore), 0, 100);

  // =========================================================================
  // DIMENSION 4: Defensive & Boilerplate Patterns
  // =========================================================================
  let patternScore = 38;
  let patternStrength = loc >= 10 ? 0.65 : 0.3;

  const politeErrorLines = [];
  const demoDataLines = [];
  const guardClauseLines = [];
  const tryCatchBoilerplateLines = [];
  const emojiLogLines = [];
  const debugArtifactLines = [];

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];

    if (AI_POLITE_ERROR_RE.test(l.raw)) {
      politeErrorLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.48, 'Thông báo lỗi/trạng thái câu đầy đủ chuẩn mực kiểu AI', 'ai');
    }

    if (DEMO_DATA_RE.test(l.raw)) {
      demoDataLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.42, 'Dữ liệu minh hoạ khuôn mẫu (Alice/Bob, John Doe, apple/banana, example.com)', 'ai');
    }

    // Defensive input validation guard clauses
    if (
      /if\s*\(\s*(?:![a-zA-Z_$]\w*\s*\|\|\s*typeof\s+\w+\s*!==|!Array\.isArray\(|typeof\s+\w+\s*!==\s*['"](?:string|number|object|function)['"])/.test(l.codeText) ||
      /if\s+not\s+isinstance\s*\([^)]+\)\s*:/.test(l.codeText)
    ) {
      guardClauseLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.34, 'Kiểm tra kiểu dữ liệu phòng thủ (defensive guard clause) rất hay gặp ở code AI', 'ai');
    }

    // Generic catch-and-log-and-rethrow boilerplate
    if (
      /catch\s*\(\s*(?:err|error|e)\s*\)\s*\{/.test(l.codeText) ||
      /except\s+Exception\s+as\s+e\s*:/.test(l.codeText)
    ) {
      const snippetNext = lines.slice(i, i + 4).map((x) => x.raw).join('\n');
      if (/(?:console\.error\s*\(\s*['"`](?:Error|Failed|An error)|print\s*\(\s*f?['"](?:Error|An error|Failed)|logger\.error)/i.test(snippetNext)) {
        tryCatchBoilerplateLines.push(l.lineNumber);
        addLineNote(l.lineNumber, 0.45, 'Khối try/catch hoặc try/except in lỗi khuôn mẫu của AI', 'ai');
      }
    }

    // Emoji in console/print logs
    if (/(?:console\.(?:log|warn|error|info)|print\s*\()/.test(l.codeText) && /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(l.raw)) {
      emojiLogLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.32, 'Chèn emoji (✅/❌/🚀/⚠️) trong câu lệnh log — thói quen quen thuộc của LLM', 'ai');
    }

    // Human quick debug artifacts (console.log('here'), console.log(111), print("test"), debugger;)
    if (
      /(?:console\.log|print)\s*\(\s*(?:['"`](?:here|test|asdf|aaa+|111+|ok|yo|hi|wtf|debug\d*|check|alo|vcl|dcm)['"`]|\d{1,3}\s*)\)|^\s*debugger\s*;?\s*$/i.test(l.codeText)
    ) {
      debugArtifactLines.push(l.lineNumber);
      addLineNote(l.lineNumber, -0.6, 'Câu lệnh debug nhanh mang dấu ấn gõ tay của lập trình viên', 'human');
    }
  }

  // Self-contained demo runner at bottom (e.g., if __name__ == "__main__" + example print)
  const hasPythonMainDemo = /if\s+__name__\s*==\s*['"]__main__['"]\s*:/.test(code) &&
    /(?:example|sample|demo|result|output)/i.test(code.slice(code.lastIndexOf('__main__')));
  if (hasPythonMainDemo) {
    const mainLine = lines.find((l) => l.raw.includes('__main__'))?.lineNumber;
    patternScore += 14;
    if (mainLine) addLineNote(mainLine, 0.35, 'Khối demo tự chạy cuối file (if __name__ == "__main__") với dữ liệu ví dụ', 'ai');
    findings.push({
      id: 'self-contained-demo',
      dimension: 'patterns',
      polarity: 'ai',
      severity: 'medium',
      weight: 14,
      title: 'Kèm khối chạy thử (Example Usage) tự chứa ở cuối file',
      detail: `LLM thường tự động thêm khối \`if __name__ == "__main__":\` kèm dữ liệu ví dụ để minh hoạ kết quả.`,
      lines: mainLine ? [mainLine] : []
    });
  }

  if (politeErrorLines.length > 0) {
    const boost = Math.min(26, 10 + politeErrorLines.length * 7);
    patternScore += boost;
    findings.push({
      id: 'polite-error-messages',
      dimension: 'patterns',
      polarity: 'ai',
      severity: politeErrorLines.length >= 2 ? 'high' : 'medium',
      weight: boost,
      title: `${politeErrorLines.length} thông báo lỗi văn phong "lịch sự, chuẩn câu"`,
      detail: `Chuỗi thông báo kiểu "An unexpected error occurred", "Invalid input provided", "Đã xảy ra lỗi khi..." xuất hiện tại dòng ${politeErrorLines.slice(0, 5).join(', ')}.`,
      lines: politeErrorLines
    });
  }

  if (tryCatchBoilerplateLines.length > 0) {
    const boost = Math.min(22, 10 + tryCatchBoilerplateLines.length * 6);
    patternScore += boost;
    findings.push({
      id: 'try-catch-boilerplate',
      dimension: 'patterns',
      polarity: 'ai',
      severity: 'medium',
      weight: boost,
      title: `${tryCatchBoilerplateLines.length} khối xử lý lỗi try/catch khuôn mẫu`,
      detail: `Bắt lỗi chung chung (catch error / except Exception as e) rồi in câu mô tả chuẩn hoá — mẫu bảo vệ quen thuộc của AI.`,
      lines: tryCatchBoilerplateLines
    });
  }

  if (guardClauseLines.length >= 2) {
    const boost = Math.min(18, 6 + guardClauseLines.length * 4);
    patternScore += boost;
    findings.push({
      id: 'defensive-guards',
      dimension: 'patterns',
      polarity: 'ai',
      severity: 'medium',
      weight: boost,
      title: `${guardClauseLines.length} kiểm tra đầu vào phòng thủ (Defensive Guards)`,
      detail: `Kiểm tra kiểu dữ liệu/null đầu hàm rất kỹ lưỡng ngay cả ở hàm nội bộ (dòng ${guardClauseLines.slice(0, 5).join(', ')}).`,
      lines: guardClauseLines
    });
  }

  if (demoDataLines.length > 0) {
    const boost = Math.min(20, 8 + demoDataLines.length * 6);
    patternScore += boost;
    findings.push({
      id: 'textbook-demo-data',
      dimension: 'patterns',
      polarity: 'ai',
      severity: 'medium',
      weight: boost,
      title: `Dữ liệu mẫu kinh điển của AI (${demoDataLines.length} vị trí)`,
      detail: `Xuất hiện tên/chuỗi ví dụ rất hay được LLM chọn mặc định (John Doe, Alice/Bob, apple/banana, example.com).`,
      lines: demoDataLines
    });
  }

  if (emojiLogLines.length > 0) {
    const boost = Math.min(16, 6 + emojiLogLines.length * 4);
    patternScore += boost;
    findings.push({
      id: 'emoji-logs',
      dimension: 'patterns',
      polarity: 'ai',
      severity: 'low',
      weight: boost,
      title: `Sử dụng emoji trong lệnh log (${emojiLogLines.length} dòng)`,
      detail: `AI sinh code demo hoặc script thường chèn icon ✅/❌/🚀 vào console.log hoặc print().`,
      lines: emojiLogLines
    });
  }

  if (debugArtifactLines.length > 0) {
    const drop = Math.min(24, 12 + debugArtifactLines.length * 7);
    patternScore -= drop;
    findings.push({
      id: 'human-debug-artifacts',
      dimension: 'humanSignals',
      polarity: 'human',
      severity: 'medium',
      weight: -drop,
      title: `Phát hiện ${debugArtifactLines.length} dấu vết debug thủ công`,
      detail: `Lệnh in thử nhanh như console.log("here") / print("test") / debugger cho thấy quá trình dò lỗi thực tế của con người.`,
      lines: debugArtifactLines
    });
  }

  patternScore = clamp(Math.round(patternScore), 0, 100);

  // =========================================================================
  // DIMENSION 5: Token Entropy & Local Burstiness
  // =========================================================================
  const normalizedTokens = codeLines
    .map((l) => l.codeText)
    .join('\n')
    .match(/[a-zA-Z_$][\w$]*|\d+(?:\.\d+)?|[{}()[\];,.?:+\-*/%=!<>&|]+/g) || [];

  const charEntropy = shannonEntropy(codeLines.map((l) => l.codeTrimmed).join('\n'));
  const repRatio = tokenRepetitionRatio(normalizedTokens);

  // Sliding window local entropy variance ("code burstiness")
  const windowEntropies = [];
  const winSize = 6;
  if (codeLines.length >= 12) {
    for (let i = 0; i <= codeLines.length - winSize; i += 3) {
      const chunk = codeLines.slice(i, i + winSize).map((l) => l.codeTrimmed).join('\n');
      windowEntropies.push(shannonEntropy(chunk));
    }
  }
  const entropyBurstiness = stdDev(windowEntropies);

  let entropyScore = 46;
  let entropyStrength = normalizedTokens.length >= 45 ? 0.6 : 0.25;

  if (!isMinified && normalizedTokens.length >= 40) {
    // Very low local entropy variance across windows = uniformly "smooth" AI generation
    if (windowEntropies.length >= 3 && entropyBurstiness < 0.24) {
      const boost = Math.min(24, (0.26 - entropyBurstiness) * 100);
      entropyScore += boost;
      findings.push({
        id: 'low-entropy-burstiness',
        dimension: 'entropy',
        polarity: 'ai',
        severity: entropyBurstiness < 0.16 ? 'medium' : 'low',
        weight: boost,
        title: `Độ biến thiên Entropy cục bộ thấp (Burstiness = ${entropyBurstiness.toFixed(2)})`,
        detail: `Mức độ phức tạp thông tin giữa các đoạn code quá "mượt" và đồng đều — giống đặc tính giải mã xác suất của mô hình ngôn ngữ.`,
        lines: []
      });
    } else if (windowEntropies.length >= 3 && entropyBurstiness > 0.42) {
      const drop = Math.min(20, (entropyBurstiness - 0.38) * 55);
      entropyScore -= drop;
      findings.push({
        id: 'high-entropy-burstiness',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'low',
        weight: -drop,
        title: `Độ biến thiên Entropy tự nhiên cao (Burstiness = ${entropyBurstiness.toFixed(2)})`,
        detail: `Mật độ thông tin lên xuống không đều giữa các phần logic khác nhau — đặc trưng của mã nguồn viết tay.`,
        lines: []
      });
    }

    // High n-gram predictability
    if (repRatio > 0.36 && normalizedTokens.length >= 60) {
      const boost = Math.min(18, (repRatio - 0.32) * 55);
      entropyScore += boost;
    }
  }
  entropyScore = clamp(Math.round(entropyScore), 0, 100);

  // =========================================================================
  // DIMENSION 6: Hidden Forensics & Copy-Paste Artifacts
  // =========================================================================
  let forensicsScore = 30;
  let forensicsStrength = 0.2; // Only boosts strongly when actual artifacts exist!

  const invisibleCharLines = [];
  const typographyDashLines = [];
  const smartQuoteLines = [];
  const markdownLeakLines = [];

  for (const l of lines) {
    if (/[\u200B-\u200D\uFEFF\u2060\u00A0]/.test(l.raw)) {
      invisibleCharLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.75, 'Chứa ký tự Unicode ẩn (Zero-Width / Non-Breaking Space)', 'ai');
    }

    // Em-dash (—) or En-dash (–) inside comments is a super high-precision LLM prose marker
    const commentStr = l.comments.map((c) => c.text).join(' ');
    if (commentStr && /[—–]/.test(commentStr)) {
      typographyDashLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.72, 'Sử dụng gạch ngang typography (— / –) trong comment — dấu ấn rất đặc trưng của LLM', 'ai');
    }

    if (commentStr && /[“”‘’]/.test(commentStr)) {
      smartQuoteLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.55, 'Dấu ngoặc kép/đơn cong (“ ” ‘ ’) trong comment — thường xuất phát từ copy-paste AI', 'ai');
    }

    if (/^\s*```[a-zA-Z0-9_-]*\s*$/.test(l.raw) || /^(?:Here(?:'s| is)\s+(?:the|a|an)\s+|Sure!|Certainly!|Dưới đây là\s+(?:đoạn\s+)?code)/i.test(l.trimmed)) {
      markdownLeakLines.push(l.lineNumber);
      addLineNote(l.lineNumber, 0.9, 'Dấu vết khung Markdown / câu trả lời chat của AI còn sót lại', 'ai');
    }
  }

  if (markdownLeakLines.length > 0) {
    forensicsScore += 55;
    forensicsStrength = 1.0;
    findings.push({
      id: 'chat-markdown-leak',
      dimension: 'forensics',
      polarity: 'ai',
      severity: 'high',
      weight: 55,
      title: 'Phát hiện dấu vết Markdown / lời dẫn chat của AI còn sót lại',
      detail: `Xuất hiện khối \`\`\` hoặc câu mở đầu kiểu chatbot ("Here's...", "Dưới đây là code...") ở dòng ${markdownLeakLines.slice(0, 4).join(', ')}.`,
      lines: markdownLeakLines
    });
  }

  if (typographyDashLines.length > 0) {
    const boost = Math.min(38, 18 + typographyDashLines.length * 8);
    forensicsScore += boost;
    forensicsStrength = Math.max(forensicsStrength, 0.85);
    findings.push({
      id: 'em-dash-comments',
      dimension: 'forensics',
      polarity: 'ai',
      severity: 'high',
      weight: boost,
      title: `Ký tự gạch ngang typography (— / –) trong ${typographyDashLines.length} dòng comment`,
      detail: `Lập trình viên gõ bàn phím chuẩn hầu như luôn dùng dấu \`-\` hoặc \`--\`, trong khi GPT/Claude/Gemini rất hay dùng em-dash \`—\` khi viết giải thích.`,
      lines: typographyDashLines
    });
  }

  if (invisibleCharLines.length > 0) {
    const boost = Math.min(34, 16 + invisibleCharLines.length * 6);
    forensicsScore += boost;
    forensicsStrength = Math.max(forensicsStrength, 0.8);
    findings.push({
      id: 'invisible-unicode',
      dimension: 'forensics',
      polarity: 'ai',
      severity: 'high',
      weight: boost,
      title: `Phát hiện ký tự Unicode vô hình ở ${invisibleCharLines.length} dòng`,
      detail: `Tìm thấy Zero-Width Space (U+200B/U+FEFF) hoặc Non-Breaking Space (U+00A0) — thường phát sinh khi copy từ giao diện web AI hoặc watermark ẩn.`,
      lines: invisibleCharLines
    });
  }

  if (smartQuoteLines.length > 0) {
    const boost = Math.min(22, 10 + smartQuoteLines.length * 5);
    forensicsScore += boost;
    forensicsStrength = Math.max(forensicsStrength, 0.65);
    findings.push({
      id: 'smart-quotes',
      dimension: 'forensics',
      polarity: 'ai',
      severity: 'medium',
      weight: boost,
      title: `Dấu ngoặc thông minh (“ ” ‘ ’) xuất hiện trong ${smartQuoteLines.length} dòng comment`,
      detail: `IDE lập trình dùng dấu ngoặc thẳng ASCII (\`"\`, \`'\`); dấu ngoặc cong thường xuất hiện khi sao chép từ công cụ sinh văn bản/AI.`,
      lines: smartQuoteLines
    });
  }

  forensicsScore = clamp(Math.round(forensicsScore), 0, 100);

  // =========================================================================
  // HTML / WEB MARKUP SPECIALIZED FORENSICS
  // =========================================================================
  let htmlHumanBoost = 0;
  if (lang.id === 'html') {
    const htmlCssSigLines = [];
    const htmlCdnPlaceholderLines = [];
    const htmlAiCopyLines = [];
    const htmlEmojiCardLines = [];
    const htmlAiClassesFound = new Set();
    const htmlAiClassLines = [];
    const htmlLocalAssetLines = [];
    const htmlTemplateLines = [];
    const htmlInlineHackLines = [];
    const classCounts = Object.create(null);
    let singleQuoteAttrs = 0;
    let doubleQuoteAttrs = 0;

    for (const l of lines) {
      if (HTML_AI_CSS_SIG_RE.test(l.raw)) {
        htmlCssSigLines.push(l.lineNumber);
        addLineNote(l.lineNumber, 0.52, 'Mẫu CSS/Gradient đặc trưng AI (#667eea→#764ba2, Segoe UI reset, Tailwind indigo-purple)', 'ai');
      }

      if (HTML_AI_CDN_PLACEHOLDER_RE.test(l.raw)) {
        htmlCdnPlaceholderLines.push(l.lineNumber);
        addLineNote(l.lineNumber, 0.5, 'Sử dụng ảnh giả lập / CDN mẫu (placehold.co, unsplash, Tailwind Play CDN) phổ biến ở code AI', 'ai');
      }

      if (HTML_AI_COPY_RE.test(l.raw)) {
        htmlAiCopyLines.push(l.lineNumber);
        addLineNote(l.lineNumber, 0.48, 'Nội dung chữ mẫu / câu marketing khuôn mẫu của AI trong HTML', 'ai');
      }

      // Emoji used as UI icons inside HTML elements (<h3>🚀 Fast</h3>, <div class="icon">⚡</div>)
      if (/<(?:h[1-6]|div|span|li|p|button|a)\b[^>]*>[^<]*[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(l.raw)) {
        htmlEmojiCardLines.push(l.lineNumber);
        addLineNote(l.lineNumber, 0.36, 'Dùng emoji làm icon giao diện trực tiếp trong thẻ HTML — thói quen rất hay gặp ở AI', 'ai');
      }

      // Extract class attributes
      const classMatches = l.raw.matchAll(/\bclass\s*=\s*(["'])([^"']+)\1/gi);
      for (const m of classMatches) {
        if (m[1] === "'") singleQuoteAttrs++;
        else doubleQuoteAttrs++;
        const names = m[2].trim().split(/\s+/);
        for (const cls of names) {
          classCounts[cls] = (classCounts[cls] || 0) + 1;
          if (HTML_AI_CLASSES.has(cls)) {
            htmlAiClassesFound.add(cls);
            htmlAiClassLines.push(l.lineNumber);
          }
        }
      }

      // Human HTML signals: local custom assets, template engines, inline style quick hacks
      if (/(?:src|href)\s*=\s*["'](?:\.?\/?(?:assets|img|images|static|public|css|js|media)\/[^"']+)["']/i.test(l.raw) && !HTML_AI_CDN_PLACEHOLDER_RE.test(l.raw)) {
        htmlLocalAssetLines.push(l.lineNumber);
        addLineNote(l.lineNumber, -0.35, 'Đường dẫn tài nguyên nội bộ thực tế của dự án (assets/img/css cục bộ)', 'human');
      }

      if (HTML_TEMPLATE_ENGINE_RE.test(l.raw)) {
        htmlTemplateLines.push(l.lineNumber);
        addLineNote(l.lineNumber, -0.42, 'Cú pháp template thực tế (Vue/Angular/Jinja/EJS/PHP/Blade)', 'human');
      }

      if (/\bstyle\s*=\s*["'][^"']{4,60}["']/i.test(l.raw) && !/linear-gradient/i.test(l.raw)) {
        htmlInlineHackLines.push(l.lineNumber);
      }
    }

    if (htmlCssSigLines.length > 0) {
      const boost = Math.min(28, 12 + htmlCssSigLines.length * 7);
      patternScore = clamp(patternScore + boost, 0, 100);
      patternStrength = Math.max(patternStrength, 0.85);
      findings.push({
        id: 'html-ai-css-signature',
        dimension: 'patterns',
        polarity: 'ai',
        severity: 'high',
        weight: boost,
        title: `Phát hiện ${htmlCssSigLines.length} dấu ấn CSS kinh điển của AI`,
        detail: `Xuất hiện bảng màu gradient tím-chàm (#667eea/#764ba2, indigo→purple) hoặc bộ reset font "'Segoe UI', Tahoma, Geneva, Verdana" rất hay được LLM sinh mặc định.`,
        lines: htmlCssSigLines
      });
    }

    if (htmlCdnPlaceholderLines.length > 0) {
      const boost = Math.min(24, 12 + htmlCdnPlaceholderLines.length * 6);
      forensicsScore = clamp(forensicsScore + boost, 0, 100);
      forensicsStrength = Math.max(forensicsStrength, 0.72);
      findings.push({
        id: 'html-ai-placeholder-cdn',
        dimension: 'forensics',
        polarity: 'ai',
        severity: 'medium',
        weight: boost,
        title: `Dùng URL ảnh giả lập / Play CDN (${htmlCdnPlaceholderLines.length} vị trí)`,
        detail: `Nhúng trực tiếp placehold.co, via.placeholder.com, picsum, unsplash hoặc cdn.tailwindcss.com — đặc trưng file HTML demo tự chứa do AI tạo.`,
        lines: htmlCdnPlaceholderLines
      });
    }

    if (htmlAiCopyLines.length > 0) {
      const boost = Math.min(26, 10 + htmlAiCopyLines.length * 6);
      patternScore = clamp(patternScore + boost, 0, 100);
      patternStrength = Math.max(patternStrength, 0.8);
      findings.push({
        id: 'html-ai-marketing-copy',
        dimension: 'patterns',
        polarity: 'ai',
        severity: htmlAiCopyLines.length >= 2 ? 'high' : 'medium',
        weight: boost,
        title: `Nội dung chữ mẫu / câu marketing điển hình AI (${htmlAiCopyLines.length} dòng)`,
        detail: `Các cụm như "Elevate your...", "Transform your...", "All rights reserved", "Lorem ipsum" hoặc tên mẫu trong giao diện HTML.`,
        lines: htmlAiCopyLines
      });
    }

    if (htmlEmojiCardLines.length >= 3) {
      const boost = Math.min(22, 8 + htmlEmojiCardLines.length * 3.5);
      structureScore = clamp(structureScore + boost, 0, 100);
      structureStrength = Math.max(structureStrength, 0.8);
      findings.push({
        id: 'html-emoji-icon-cards',
        dimension: 'structure',
        polarity: 'ai',
        severity: 'medium',
        weight: boost,
        title: `Sử dụng ${htmlEmojiCardLines.length} icon Emoji trực tiếp trong các thẻ HTML`,
        detail: `AI tạo giao diện nhanh thường dùng các emoji đối xứng (🚀, ⚡, 🔒, ✨, 💡) thay cho bộ icon SVG thực tế.`,
        lines: htmlEmojiCardLines
      });
    }

    if (htmlAiClassesFound.size >= 4) {
      const listClasses = [...htmlAiClassesFound];
      const boost = Math.min(26, 8 + htmlAiClassesFound.size * 3.2);
      namingScore = clamp(namingScore + boost, 0, 100);
      namingStrength = Math.max(namingStrength, 0.85);
      findings.push({
        id: 'html-generic-class-names',
        dimension: 'naming',
        polarity: 'ai',
        severity: htmlAiClassesFound.size >= 6 ? 'high' : 'medium',
        weight: boost,
        title: `Mật độ tên class HTML khuôn mẫu cao (${htmlAiClassesFound.size} class)`,
        detail: `Sử dụng hàng loạt tên class mẫu kinh điển như ${listClasses.slice(0, 6).map((c) => `.${c}`).join(', ')}.`,
        lines: [...new Set(htmlAiClassLines)].slice(0, 10)
      });
    }

    // Repeated symmetric card blocks (e.g. 3+ identical .feature-card / .pricing-card / .card)
    const repeatedCardClass = Object.entries(classCounts).find(
      ([cls, cnt]) => cnt >= 3 && /(?:card|feature|pricing|testimonial|service|step|plan)/i.test(cls)
    );
    if (repeatedCardClass && (htmlAiCopyLines.length > 0 || htmlEmojiCardLines.length >= 2 || htmlSectionLines.length >= 2)) {
      structureScore = clamp(structureScore + 14, 0, 100);
    }

    // Human HTML counter-signals
    if (htmlLocalAssetLines.length > 0) {
      const drop = Math.min(22, 10 + htmlLocalAssetLines.length * 5);
      patternScore = clamp(patternScore - drop, 0, 100);
      htmlHumanBoost += drop;
      findings.push({
        id: 'html-local-assets',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'medium',
        weight: -drop,
        title: `Liên kết ${htmlLocalAssetLines.length} tệp tài nguyên cục bộ thực tế`,
        detail: `Trỏ tới đường dẫn thực (assets/, img/, css/, js/) thay vì nhúng toàn bộ CSS/JS inline hoặc dùng ảnh placeholder online.`,
        lines: htmlLocalAssetLines
      });
    }

    if (htmlTemplateLines.length > 0) {
      const drop = Math.min(24, 12 + htmlTemplateLines.length * 5);
      patternScore = clamp(patternScore - drop, 0, 100);
      htmlHumanBoost += drop;
      findings.push({
        id: 'html-template-syntax',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'medium',
        weight: -drop,
        title: `Tích hợp cú pháp template dự án thực (${htmlTemplateLines.length} dòng)`,
        detail: `Chứa biểu thức gắn dữ liệu thực tế ({{ }}, {%%}, EJS, PHP, Vue/Angular) thay vì HTML tĩnh minh hoạ.`,
        lines: htmlTemplateLines
      });
    }

    if (singleQuoteAttrs >= 2 && doubleQuoteAttrs >= 2) {
      structureScore = clamp(structureScore - 12, 0, 100);
      htmlHumanBoost += 12;
      findings.push({
        id: 'html-mixed-quotes',
        dimension: 'humanSignals',
        polarity: 'human',
        severity: 'low',
        weight: -12,
        title: 'Pha trộn dấu ngoặc đơn và ngoặc kép trong thuộc tính HTML',
        detail: `Sự thiếu đồng nhất nhẹ giữa class='...' và class="..." thường phát sinh khi lập trình viên tự gõ và chỉnh sửa thủ công.`,
        lines: []
      });
    }

    if (htmlInlineHackLines.length >= 2) {
      htmlHumanBoost += 10;
    }
  }

  // =========================================================================
  // DIMENSION 7: Human Authenticity Index (higher = MORE human!)
  // =========================================================================
  let humanAuthenticity = 40 + Math.min(35, htmlHumanBoost);
  if (informalHumanLines.length > 0) humanAuthenticity += Math.min(32, 14 + informalHumanLines.length * 10);
  if (commentedOutCodeLines.length > 0) humanAuthenticity += Math.min(24, 10 + commentedOutCodeLines.length * 6);
  if (humanTerseFound.length >= 2) humanAuthenticity += Math.min(18, humanTerseFound.length * 4);
  if (debugArtifactLines.length > 0) humanAuthenticity += Math.min(20, 10 + debugArtifactLines.length * 6);
  if (trailingWsLines.length >= 2) humanAuthenticity += 10;
  if (tightOps >= 2 && spacedOps >= 2) humanAuthenticity += 10;
  if (entropyBurstiness > 0.42) humanAuthenticity += 10;

  // Penalize human authenticity when strong AI fingerprints pile up
  const aiFindingCount = findings.filter((f) => f.polarity === 'ai').length;
  humanAuthenticity -= Math.min(35, aiFindingCount * 6.5);
  humanAuthenticity = clamp(Math.round(humanAuthenticity), 0, 100);

  // Build sorted findings (most impactful first)
  findings.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));

  // Build per-line attribution array
  const lineAttributions = lines.map((l) => {
    const note = lineNotes.get(l.lineNumber);
    const delta = note ? note.delta : 0;
    let level = 'neutral';
    if (delta >= 0.55) level = 'ai-high';
    else if (delta >= 0.22) level = 'ai-med';
    else if (delta <= -0.35) level = 'human-high';
    else if (delta <= -0.15) level = 'human-med';

    return {
      lineNumber: l.lineNumber,
      score: Number(delta.toFixed(2)),
      level,
      reasons: note ? note.reasons : []
    };
  });

  return {
    metrics: {
      totalLines,
      nonEmptyLines: nonEmptyLines.length,
      codeLines: loc,
      commentLines: commentOnlyLines.length,
      totalComments: allComments.length,
      commentRatio: Number((commentDensity * 100).toFixed(1)),
      tokenCount: normalizedTokens.length,
      uniqueIdentifiers: uniqueIds.length,
      avgLineLength: Number(avgLineLen.toFixed(1)),
      charEntropy: Number(charEntropy.toFixed(2)),
      entropyBurstiness: Number(entropyBurstiness.toFixed(2)),
      tokenRepetition: Number((repRatio * 100).toFixed(1)),
      cadenceCycles,
      isMinified
    },
    dimensions: {
      comments: {
        id: 'comments',
        label: 'Phong cách Comment & Docstring',
        shortLabel: 'Comment',
        score: commentScore,
        strength: commentStrength
      },
      naming: {
        id: 'naming',
        label: 'Đặt tên & Từ vựng định danh',
        shortLabel: 'Đặt tên',
        score: namingScore,
        strength: namingStrength
      },
      structure: {
        id: 'structure',
        label: 'Nhịp cấu trúc & Đối xứng',
        shortLabel: 'Cấu trúc',
        score: structureScore,
        strength: structureStrength
      },
      patterns: {
        id: 'patterns',
        label: 'Mẫu phòng thủ & Boilerplate',
        shortLabel: 'Mẫu code',
        score: patternScore,
        strength: patternStrength
      },
      entropy: {
        id: 'entropy',
        label: 'Entropy & Độ đồng đều Token',
        shortLabel: 'Entropy',
        score: entropyScore,
        strength: entropyStrength
      },
      forensics: {
        id: 'forensics',
        label: 'Dấu vết ẩn & Copy-Paste',
        shortLabel: 'Dấu vết ẩn',
        score: forensicsScore,
        strength: forensicsStrength
      },
      humanSignals: {
        id: 'humanSignals',
        label: 'Chỉ số Tự nhiên (Con người)',
        shortLabel: 'Tự nhiên',
        score: humanAuthenticity,
        inverted: true, // High = Human!
        strength: clamp(0.4 + findings.filter((f) => f.polarity === 'human').length * 0.18, 0.4, 1.0)
      }
    },
    findings,
    lineAttributions
  };
}
