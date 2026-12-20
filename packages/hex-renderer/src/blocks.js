// @hexcasting-cn/hex-renderer — 行内图案/手册引用与代码块（hex / hexstack / hextrace）HTML 生成
import { escapeHtml, escapeAttr, safeHref } from './escape.js';
import { DIR_NAMES, signatureChars } from './patternKeys.js';
import { renderPatternGlyphSvg } from './patternRender.js';
import { parseIotaExpression, parseIotaString, renderIotaHtml } from './iota.js';

/** 渲染纯字形图案标签（无黑底、无圆角矩形外框、无行内名称） */
export function renderPatternGlyphHtml(resolved, opts = {}) {
  if (!resolved) {
    return `<span class="hex-token-missing" title="未找到对应图案">${escapeHtml(opts.raw ?? '?')}</span>`;
  }
  const pxPerStep = opts.pxPerStep ?? 11;
  const startDir = ((resolved.startDir % 6) + 6) % 6;
  const angles = Array.isArray(resolved.angles) ? resolved.angles : [];
  const sig = resolved.sig ?? signatureChars(angles);
  const svg = renderPatternGlyphSvg(startDir, angles, {
    pxPerStep,
    greatSpell: Boolean(resolved.greatSpell),
    compact: Boolean(opts.compact),
  });

  const attrs = [
    'class="hex-glyph"',
    'tabindex="0"',
    'data-hex-glyph="1"',
    `data-start-dir="${startDir}"`,
    `data-angles="${escapeAttr(sig)}"`,
  ];
  if (resolved.reg) attrs.push(`data-reg="${escapeAttr(resolved.reg)}"`);
  if (resolved.nameZh) attrs.push(`data-name-zh="${escapeAttr(resolved.nameZh)}"`);
  if (resolved.nameEn) attrs.push(`data-name-en="${escapeAttr(resolved.nameEn)}"`);
  if (resolved.args) attrs.push(`data-args="${escapeAttr(resolved.args)}"`);
  if (resolved.mod) attrs.push(`data-mod="${escapeAttr(resolved.mod)}"`);
  if (resolved.bookUrl) attrs.push(`data-book-url="${escapeAttr(resolved.bookUrl)}"`);
  if (resolved.special) attrs.push(`data-special="${escapeAttr(resolved.special)}"`);
  if (resolved.greatSpell) attrs.push('data-great="1"');

  const label = resolved.nameZh || resolved.nameEn || `${DIR_NAMES[startDir]}, ${sig}`;
  attrs.push(`aria-label="${escapeAttr(label)}"`);

  return `<span ${attrs.join(' ')}>${svg}</span>`;
}

/** 渲染 :book[ns:entry_id|可选显示名] 手册章节直链 */
export function renderBookRefHtml(entry, customLabel = '', rawKey = '') {
  if (!entry) {
    return `<span class="hex-token-missing" title="未找到对应手册章节">${escapeHtml(customLabel || rawKey)}</span>`;
  }
  const label = customLabel || entry.titleZh || entry.titleEn || entry.entryId || entry.id;
  const href = safeHref(entry.bookUrl);
  const attrs = [
    'class="hex-book-ref"',
    `data-hex-book="${escapeAttr(entry.id)}"`,
    `data-title-zh="${escapeAttr(entry.titleZh || '')}"`,
    `data-title-en="${escapeAttr(entry.titleEn || '')}"`,
    `data-mod="${escapeAttr(entry.mod || '')}"`,
    `data-cat="${escapeAttr(entry.categoryName?.zh_cn || entry.categoryName?.en_us || entry.category || '')}"`,
    `data-excerpt="${escapeAttr((entry.excerptZh || entry.excerptEn || '').slice(0, 260))}"`,
  ];
  if (href) {
    attrs.push(`href="${escapeAttr(href)}"`, 'target="_blank"', 'rel="noopener noreferrer"');
    return `<a ${attrs.join(' ')}><span class="hex-book-icon" aria-hidden="true">§</span>${escapeHtml(label)}</a>`;
  }
  return `<span ${attrs.join(' ')}><span class="hex-book-icon" aria-hidden="true">§</span>${escapeHtml(label)}</span>`;
}

/** 渲染 :iota[...] 行内表达 */
export function renderInlineIotaHtml(rawExpr, index = null, opts = {}) {
  const expr = String(rawExpr ?? '').trim();
  const parsed = expr.startsWith('iota:')
    ? parseIotaString(expr, index)
    : (parseIotaExpression(expr, index) ?? { kind: 'unknown', label: expr });
  return renderIotaHtml(parsed, { pxPerStep: opts.pxPerStep ?? 11, index });
}

function splitInlineComment(line) {
  let inQuote = null;
  let esc = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuote) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inQuote) inQuote = null;
      continue;
    }
    if (c === '"' || c === "'") { inQuote = c; continue; }
    if (c === '/' && line[i + 1] === '/') {
      return { body: line.slice(0, i).trim(), comment: line.slice(i + 2).trim() };
    }
    if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return { body: line.slice(0, i).trim(), comment: line.slice(i + 1).trim() };
    }
  }
  return { body: line.trim(), comment: '' };
}

function hexParseTokenOf(token) {
  if (token.type === 'open') return '{';
  if (token.type === 'close') return '}';
  if (token.type === 'escape') return '\\';
  const r = token.resolved;
  if (!r) return token.raw;
  if (r.special) return r.nameEn || r.special;
  return r.nameEn || r.nameZh || r.reg || `<${DIR_NAMES[r.startDir]},${r.sig}>`;
}

/** 解析 ```hex / ```hexpattern 围栏代码块内容 */
export function parseSpellBlock(code, index = null) {
  const lines = String(code ?? '').replace(/\r\n/g, '\n').split('\n');
  const tokens = [];
  let depth = 0;
  for (const rawLine of lines) {
    const { body, comment } = splitInlineComment(rawLine);
    if (!body && !comment) continue;
    if (!body && comment) {
      tokens.push({ type: 'comment', comment, depth });
      continue;
    }
    if (body === '{' || body === 'Introspection' || body === '内省') {
      const resolved = index?.resolvePattern('hexcasting:open_paren') ?? null;
      tokens.push({ type: 'open', raw: body, resolved, comment, depth });
      depth++;
      continue;
    }
    if (body === '}' || body === 'Retrospection' || body === '反思') {
      depth = Math.max(0, depth - 1);
      const resolved = index?.resolvePattern('hexcasting:close_paren') ?? null;
      tokens.push({ type: 'close', raw: body, resolved, comment, depth });
      continue;
    }
    if (body === '\\' || body === 'Consideration' || body === '考量') {
      const resolved = index?.resolvePattern('hexcasting:escape') ?? null;
      tokens.push({ type: 'escape', raw: body, resolved, comment, depth });
      continue;
    }
    const resolved = index?.resolvePattern(body) ?? null;
    tokens.push({ type: 'pattern', raw: body, resolved, comment, depth });
  }
  return tokens;
}

/** 渲染 ```hex / ```hexpattern 代码块：无黑底、统一真实网格比例连续流式排列 + 逐行缩进视图 + 可选 Zappy 电流动画 */
export function renderSpellBlockHtml(code, index = null, opts = {}) {
  const pxPerStep = opts.pxPerStep ?? 14;
  const tokens = parseSpellBlock(code, index);
  const patternTokens = tokens.filter((t) => t.type !== 'comment');

  const hexParseText = patternTokens.map(hexParseTokenOf).join('\n');
  const sigText = patternTokens
    .filter((t) => t.resolved)
    .map((t) => `<${DIR_NAMES[t.resolved.startDir]},${t.resolved.sig}>`)
    .join('\n');

  const flowItems = patternTokens.map((t) => {
    const indentCls = t.type === 'open' ? ' hex-flow-delim-open' : t.type === 'close' ? ' hex-flow-delim-close' : '';
    if (t.resolved) {
      return `<span class="hex-flow-item${indentCls}">${renderPatternGlyphHtml(t.resolved, { pxPerStep })}</span>`;
    }
    return `<span class="hex-flow-item hex-token-missing">${escapeHtml(t.raw)}</span>`;
  }).join('');

  const lineItems = tokens.map((t) => {
    const pad = t.depth * 18;
    if (t.type === 'comment') {
      return `<div class="hex-line-row hex-line-comment" style="padding-left:${pad}px">// ${escapeHtml(t.comment)}</div>`;
    }
    const glyphHtml = t.resolved
      ? renderPatternGlyphHtml(t.resolved, { pxPerStep: Math.max(10, pxPerStep - 2) })
      : `<span class="hex-token-missing">${escapeHtml(t.raw)}</span>`;
    const nameLabel = t.resolved?.nameZh || t.resolved?.nameEn || t.raw;
    const argsHtml = t.resolved?.args ? `<span class="hex-line-args">${escapeHtml(t.resolved.args)}</span>` : '';
    const commentHtml = t.comment ? `<span class="hex-line-note">// ${escapeHtml(t.comment)}</span>` : '';
    return `<div class="hex-line-row" style="padding-left:${pad}px">${glyphHtml}<span class="hex-line-name">${escapeHtml(nameLabel)}</span>${argsHtml}${commentHtml}</div>`;
  }).join('');

  return (
    `<div class="hex-spell-block" data-hex-spell="1" data-mode="flow" data-zappy="0" ` +
    `data-px-step="${pxPerStep}" data-hexparse="${escapeAttr(hexParseText)}" data-signatures="${escapeAttr(sigText)}">` +
      `<div class="hex-block-bar">` +
        `<div class="hex-block-tabs" role="group" aria-label="法术显示模式">` +
          `<button type="button" class="hex-block-btn is-active" data-spell-mode="flow">流式</button>` +
          `<button type="button" class="hex-block-btn" data-spell-mode="lines">逐行</button>` +
          `<button type="button" class="hex-block-btn" data-spell-zappy="1" title="切换动态电流效果">电流</button>` +
        `</div>` +
        `<div class="hex-block-actions">` +
          `<button type="button" class="hex-block-btn" data-copy-kind="hexparse">复制 HexParse</button>` +
          `<button type="button" class="hex-block-btn" data-copy-kind="signatures">复制笔顺</button>` +
        `</div>` +
      `</div>` +
      `<div class="hex-spell-flow">${flowItems}</div>` +
      `<div class="hex-spell-lines" hidden>${lineItems}</div>` +
    `</div>`
  );
}

function parseStackLines(lines, index = null) {
  const rows = [];
  let ravenmind = null;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const { body, comment } = splitInlineComment(trimmed);
    if (!body) continue;

    const rm = body.match(/^(?:ravenmind|渡鸦之思)\s*[:：]\s*(.+)$/i);
    if (rm) {
      ravenmind = { expr: rm[1].trim(), comment };
      continue;
    }

    let diff = '';
    let expr = body;
    if (/^[+-]\s+/.test(body)) {
      diff = body[0];
      expr = body.slice(1).trim();
    } else if (/^[+-](?=[^0-9.])/.test(body)) {
      diff = body[0];
      expr = body.slice(1).trim();
    }

    const iota = expr.startsWith('iota:')
      ? parseIotaString(expr, index)
      : (parseIotaExpression(expr, index) ?? (index?.resolvePattern(expr) ? { kind: 'pattern', ...index.resolvePattern(expr) } : { kind: 'unknown', label: expr }));

    rows.push({ diff, expr, comment, iota });
  }
  return { rows, ravenmind };
}

function renderStackRowsHtml(parsed, index = null, opts = {}) {
  const pxPerStep = opts.pxPerStep ?? 10;
  if (!parsed.rows.length) {
    return `<div class="hex-stack-empty">（空栈）</div>`;
  }
  const rowsHtml = parsed.rows.map((r, i) => {
    const diffCls = r.diff === '+' ? ' is-add' : r.diff === '-' ? ' is-del' : '';
    const diffBadge = r.diff === '+'
      ? `<span class="hex-stack-diff is-add" aria-label="入栈">+</span>`
      : r.diff === '-'
        ? `<span class="hex-stack-diff is-del" aria-label="出栈">−</span>`
        : `<span class="hex-stack-diff"></span>`;
    const valHtml = renderIotaHtml(r.iota, { pxPerStep, index });
    const noteHtml = r.comment ? `<span class="hex-stack-note">${escapeHtml(r.comment)}</span>` : '';
    return (
      `<div class="hex-stack-row${diffCls}">` +
        `<span class="hex-stack-idx" title="栈深索引（0 = 栈顶）">${i}</span>` +
        diffBadge +
        `<div class="hex-stack-val">${valHtml}</div>` +
        noteHtml +
      `</div>`
    );
  }).join('');

  let rmHtml = '';
  if (parsed.ravenmind) {
    const rmIota = parsed.ravenmind.expr.startsWith('iota:')
      ? parseIotaString(parsed.ravenmind.expr, index)
      : (parseIotaExpression(parsed.ravenmind.expr, index) ?? { kind: 'unknown', label: parsed.ravenmind.expr });
    rmHtml = (
      `<div class="hex-stack-ravenmind">` +
        `<span class="hex-stack-rm-label">渡鸦之思</span>` +
        `<div class="hex-stack-val">${renderIotaHtml(rmIota, { pxPerStep, index })}</div>` +
      `</div>`
    );
  }
  return rowsHtml + rmHtml;
}

/** 渲染 ```hexstack 静态栈快照（栈顶在上，索引 0） */
export function renderStackBlockHtml(code, index = null, opts = {}) {
  const lines = String(code ?? '').replace(/\r\n/g, '\n').split('\n');
  const parsed = parseStackLines(lines, index);
  return (
    `<div class="hex-stack-block" data-hex-stack="1">` +
      `<div class="hex-stack-head"><span>思维栈</span><span class="hex-stack-hint">栈顶 ↑ · 索引 0</span></div>` +
      renderStackRowsHtml(parsed, index, opts) +
    `</div>`
  );
}

/** 渲染 ```hextrace 分步推演交互块 */
export function renderTraceBlockHtml(code, index = null, opts = {}) {
  const rawSteps = String(code ?? '')
    .replace(/\r\n/g, '\n')
    .split(/^\s*---+\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);

  const steps = rawSteps.map((block, idx) => {
    const lines = block.split('\n');
    let patQuery = '';
    let caption = '';
    const stackLines = [];
    let inStack = false;
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      const sm = t.match(/^step\s*[:：]\s*(.+)$/i);
      if (sm && !inStack) {
        const parts = sm[1].split('|');
        patQuery = (parts[0] || '').trim();
        caption = (parts.slice(1).join('|') || '').trim();
        continue;
      }
      if (/^stack\s*[:：]\s*$/i.test(t)) {
        inStack = true;
        continue;
      }
      const smInline = t.match(/^stack\s*[:：]\s*(.+)$/i);
      if (smInline && !inStack) {
        inStack = true;
        const inner = smInline[1].trim();
        if (inner && inner !== '[]' && inner !== 'empty') stackLines.push(inner);
        continue;
      }
      stackLines.push(line);
    }
    const resolved = patQuery ? (index?.resolvePattern(patQuery) ?? null) : null;
    const parsedStack = parseStackLines(stackLines, index);
    return {
      idx,
      patQuery,
      resolved,
      caption: caption || resolved?.nameZh || resolved?.nameEn || patQuery || `步骤 ${idx + 1}`,
      stack: parsedStack,
    };
  });

  if (!steps.length) {
    return `<div class="hex-stack-block"><div class="hex-stack-empty">（无推演步骤）</div></div>`;
  }

  const stripHtml = steps.map((s, i) => {
    const inner = s.resolved
      ? renderPatternGlyphHtml(s.resolved, { pxPerStep: 10, compact: true })
      : `<span class="hex-trace-step-num">${i + 1}</span>`;
    return (
      `<button type="button" class="hex-trace-step-btn${i === 0 ? ' is-active' : ''}" data-trace-step="${i}" title="${escapeAttr(s.caption)}">` +
        `<span class="hex-trace-step-idx">${i + 1}</span>${inner}` +
      `</button>`
    );
  }).join('');

  const panelsHtml = steps.map((s, i) => (
    `<div class="hex-trace-panel${i === 0 ? ' is-active' : ''}" data-trace-panel="${i}"${i === 0 ? '' : ' hidden'}>` +
      `<div class="hex-trace-caption">` +
        `<span class="hex-trace-badge">Step ${i + 1}</span>` +
        `<span class="hex-trace-title">${escapeHtml(s.caption)}</span>` +
        (s.resolved?.args ? `<span class="hex-line-args">${escapeHtml(s.resolved.args)}</span>` : '') +
      `</div>` +
      `<div class="hex-trace-stack">${renderStackRowsHtml(s.stack, index, { pxPerStep: opts.pxPerStep ?? 10 })}</div>` +
    `</div>`
  )).join('');

  return (
    `<div class="hex-trace-block" data-hex-trace="1" data-current="0" data-total="${steps.length}" data-expanded="0">` +
      `<div class="hex-trace-head">` +
        `<div class="hex-trace-strip">${stripHtml}</div>` +
        `<div class="hex-trace-controls">` +
          `<button type="button" class="hex-block-btn" data-trace-prev="1" disabled>上一步</button>` +
          `<span class="hex-trace-counter">1 / ${steps.length}</span>` +
          `<button type="button" class="hex-block-btn" data-trace-next="1"${steps.length <= 1 ? ' disabled' : ''}>下一步</button>` +
          `<button type="button" class="hex-block-btn" data-trace-expand="1">全部展开</button>` +
        `</div>` +
      `</div>` +
      `<div class="hex-trace-body">${panelsHtml}</div>` +
    `</div>`
  );
}

/** 扫描文本中的 :pat[...] / :iota[...] / :book[...]（支持嵌套方括号） */
export function tokenizeInlineDirectives(text) {
  const parts = [];
  const re = /:(pat|iota|book)\[/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    const start = m.index;
    const kind = m[1];
    let pos = re.lastIndex;
    let depth = 1;
    let inQuote = null;
    let esc = false;
    while (pos < text.length && depth > 0) {
      const ch = text[pos];
      if (inQuote) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === inQuote) inQuote = null;
      } else {
        if (ch === '"' || ch === "'") inQuote = ch;
        else if (ch === '[') depth++;
        else if (ch === ']') depth--;
      }
      pos++;
    }
    if (depth !== 0) {
      continue;
    }
    if (start > last) {
      parts.push({ type: 'text', value: text.slice(last, start) });
    }
    parts.push({ type: kind, value: text.slice(re.lastIndex, pos - 1) });
    last = pos;
    re.lastIndex = pos;
  }
  if (last < text.length) {
    parts.push({ type: 'text', value: text.slice(last) });
  }
  return parts;
}

/** 渲染单条行内指令 (:pat[...] / :iota[...] / :book[...]) */
export function renderDirectiveHtml(kind, value, index = null, opts = {}) {
  const raw = String(value ?? '').trim();
  if (kind === 'pat') {
    const resolved = index?.resolvePattern(raw) ?? null;
    return renderPatternGlyphHtml(resolved, { pxPerStep: opts.pxPerStep ?? 11, raw });
  }
  if (kind === 'iota') {
    return renderInlineIotaHtml(raw, index, { pxPerStep: opts.pxPerStep ?? 11 });
  }
  if (kind === 'book') {
    const pipe = raw.indexOf('|');
    const key = pipe >= 0 ? raw.slice(0, pipe).trim() : raw;
    const label = pipe >= 0 ? raw.slice(pipe + 1).trim() : '';
    const entry = index?.resolveBookEntry(key) ?? null;
    return renderBookRefHtml(entry, label, key);
  }
  return escapeHtml(raw);
}
