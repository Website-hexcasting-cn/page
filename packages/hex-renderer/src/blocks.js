// @hexcasting-cn/hex-renderer — 行内图案/手册引用与代码块（hex / hexstack / hextrace）HTML 生成
import { escapeHtml, escapeAttr, safeHref } from './escape.js';
import { DIR_NAMES, dirIndexFromName, signatureChars } from './patternKeys.js';
import { renderPatternGlyphSvg } from './patternRender.js';
import { encodeNumberLiteral, decodeNumberLiteral, decodeBookkeeperMask } from './specialHandlers.js';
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
  let braceDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuote) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inQuote) inQuote = null;
      continue;
    }
    if (c === '"' || c === "'") { inQuote = c; continue; }
    if (c === '{') { braceDepth++; continue; }
    if (c === '}') { if (braceDepth > 0) braceDepth--; continue; }
    if (c === '[') { bracketDepth++; continue; }
    if (c === ']') { if (bracketDepth > 0) bracketDepth--; continue; }
    if (braceDepth === 0 && bracketDepth === 0) {
      if (c === '/' && line[i + 1] === '/') {
        return { body: line.slice(0, i).trim(), comment: line.slice(i + 2).trim() };
      }
      if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
        return { body: line.slice(0, i).trim(), comment: line.slice(i + 1).trim() };
      }
    }
  }
  return { body: line.trim(), comment: '' };
}

const SPELL_DELIM_WORDS = new Set([
  '{', '}', '(', ')', '\\',
  'introspection', 'retrospection', 'consideration',
  '内省', '反思', '考察', '考量',
]);

const IOTA_UNAMBIGUOUS_RE = /^(?:true|false|null|garbage|乱码|jump|continuation|跳转|self|myself)$/i;
const BARE_NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function isExplicitDirSig(text) {
  const m = String(text ?? '').trim().match(/^([A-Za-z_]+)\s*[,\s]\s*([wasdqe]*)$/i);
  return Boolean(m && dirIndexFromName(m[1]) >= 0);
}

function findBalancedSpan(s, start, openCh, closeCh) {
  let depth = 0;
  let inQuote = null;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inQuote) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inQuote) inQuote = null;
      continue;
    }
    if (c === '"' || (c === "'" && !/[A-Za-z0-9]/.test(s[i - 1] || ''))) {
      inQuote = c;
      continue;
    }
    if (c === openCh) depth++;
    else if (c === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * 将 ```hex 代码块的单行主体拆分为多个图案 / Iota token（支持单行逗号/分号/空格连写及 HexParse `((())splat,rotate)`）。
 */
export function tokenizeSpellLine(body, index = null) {
  const trimmed = String(body ?? '').trim();
  if (!trimmed) return [];
  if (SPELL_DELIM_WORDS.has(trimmed.toLowerCase())) return [trimmed];
  if (index?.resolvePattern?.(trimmed)) return [trimmed];

  const rawChunks = [];
  let cur = '';
  let inQuote = null;
  let esc = false;
  const flush = () => {
    const t = cur.trim();
    if (t) rawChunks.push(t);
    cur = '';
  };

  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (inQuote) {
      cur += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inQuote) {
        inQuote = null;
        flush();
      }
      continue;
    }
    if (c === '"' || (c === "'" && !/[A-Za-z0-9]/.test(trimmed[i - 1] || ''))) {
      if (cur && !/^(?:iota:|:?prop(?:\/ro)?:|str_)$/i.test(cur.trim())) {
        flush();
      }
      inQuote = c;
      cur += c;
      continue;
    }
    if (c === ',' || c === '，' || c === ';' || c === '；') {
      flush();
      continue;
    }
    if (c === '[') {
      const prefix = cur.trim();
      const close = findBalancedSpan(trimmed, i, '[', ']');
      if (close > i) {
        if (prefix && !/^(?:iota:|:pat)$/i.test(prefix)) {
          flush();
        }
        cur += trimmed.slice(i, close + 1);
        flush();
        i = close;
        continue;
      }
    }
    if (c === '{') {
      const prefix = cur.trim();
      if (/^(?:iota:)?(?:pattern|vec:|styled|custom)$/i.test(prefix)) {
        const close = findBalancedSpan(trimmed, i, '{', '}');
        if (close > i) {
          cur += trimmed.slice(i, close + 1);
          flush();
          i = close;
          continue;
        }
      }
      if (!prefix) {
        const close = trimmed.indexOf('}', i + 1);
        if (close > i && isExplicitDirSig(trimmed.slice(i + 1, close).trim())) {
          cur += trimmed.slice(i, close + 1);
          flush();
          i = close;
          continue;
        }
      }
      flush();
      rawChunks.push('{');
      continue;
    }
    if (c === '<') {
      const close = trimmed.indexOf('>', i + 1);
      if (close > i && isExplicitDirSig(trimmed.slice(i + 1, close).trim())) {
        flush();
        rawChunks.push(trimmed.slice(i, close + 1));
        i = close;
        continue;
      }
    }
    if (c === '}' || c === '(' || c === ')' || c === '\\') {
      flush();
      rawChunks.push(c);
      continue;
    }
    cur += c;
  }
  flush();

  const out = [];
  for (const chunk of rawChunks) {
    if (
      SPELL_DELIM_WORDS.has(chunk.toLowerCase())
      || index?.resolvePattern?.(chunk)
      || chunk.startsWith('[')
      || chunk.startsWith('"')
      || chunk.startsWith("'")
      || /^iota:/i.test(chunk)
      || /^(?:styled|custom|vec:|pattern)\{/i.test(chunk)
    ) {
      out.push(chunk);
      continue;
    }
    // 兼容无索引时完整 <DIR, sig> / {DIR, sig} 保留整块
    const bare = chunk.replace(/^[<{]\s*|\s*[>}]$/g, '');
    if (isExplicitDirSig(bare)) {
      out.push(chunk);
      continue;
    }

    const words = chunk.split(/\s+/).filter(Boolean);
    let idx = 0;
    while (idx < words.length) {
      let matchedPhrase = null;
      let matchedLen = 1;
      const maxK = Math.min(4, words.length - idx);
      for (let k = maxK; k >= 2; k--) {
        const phrase = words.slice(idx, idx + k).join(' ');
        if (index?.resolvePattern?.(phrase)) {
          matchedPhrase = phrase;
          matchedLen = k;
          break;
        }
        if (k === 2 && dirIndexFromName(words[idx]) >= 0 && /^[wasdqe]+$/i.test(words[idx + 1])) {
          matchedPhrase = phrase;
          matchedLen = 2;
          break;
        }
      }
      if (matchedPhrase) {
        out.push(matchedPhrase);
        idx += matchedLen;
      } else {
        out.push(words[idx]);
        idx++;
      }
    }
  }
  return out;
}

function enrichRawPattern(pat, index = null) {
  if (!pat) return null;
  if (pat.reg) return pat;
  if (index?.makeRawPattern) {
    return index.makeRawPattern(pat.startDir ?? 1, pat.angles ?? []);
  }
  return {
    kind: 'pattern',
    reg: '',
    startDir: pat.startDir ?? 1,
    angles: pat.angles ?? [],
    sig: signatureChars(pat.angles ?? []),
    greatSpell: Boolean(pat.greatSpell),
  };
}

function resolveSpellToken(rawTok, index = null) {
  if (index?.resolvePattern) {
    const direct = index.resolvePattern(rawTok);
    if (direct) return direct;
  } else {
    let m;
    if ((m = rawTok.match(/^(?:num|number)_([+-]?(?:\d+\.?\d*|\.\d+))$/i))
      || (m = rawTok.match(/^(?:numerical\s+reflection|数值之精思)\s*[:：]\s*([+-]?(?:\d+\.?\d*|\.\d+))$/i))) {
      const enc = encodeNumberLiteral(parseFloat(m[1]));
      if (enc) {
        return {
          kind: 'pattern',
          reg: 'hexcasting:number',
          startDir: enc.startDir,
          angles: enc.angles,
          sig: enc.sig,
          nameZh: '数值之精思',
          nameEn: `Numerical Reflection: ${m[1]}`,
          special: `数值之精思: ${m[1]}`,
          args: '→ num',
          mod: 'hexcasting',
          greatSpell: false,
        };
      }
    }
  }
  return null;
}

function fmtHexNum(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return String(n);
  if (Number.isInteger(n)) return String(n);
  return String(parseFloat(n.toFixed(4)));
}

function patternToHexParse(pat, rawFallback = '', index = null) {
  if (!pat) return rawFallback;
  const r = (!pat.reg && index?.bySignature && Array.isArray(pat.angles))
    ? (index.bySignature(pat.angles) || pat)
    : pat;
  if (r.reg === 'hexcasting:number') {
    const val = decodeNumberLiteral(r.angles)?.display ?? r.special?.replace(/^.*[:：]\s*/, '').trim();
    if (val !== undefined && val !== '') return `num_${val}`;
  }
  if (r.reg === 'hexcasting:mask') {
    const mask = decodeBookkeeperMask(r.angles)?.mask ?? r.special?.replace(/^.*[:：]\s*/, '').trim();
    if (mask) return `mask_${mask}`;
  }
  if (r.reg) {
    if (r.reg.startsWith('hexcasting:')) return r.reg.slice('hexcasting:'.length);
    if (r.ns === 'hexcasting' || (!r.ns && r.id)) return r.id || r.reg;
    return r.reg;
  }
  const numDecoded = decodeNumberLiteral(r.angles);
  if (numDecoded) return `num_${numDecoded.display}`;
  const maskDecoded = decodeBookkeeperMask(r.angles);
  if (maskDecoded) return `mask_${maskDecoded.mask}`;
  const sig = r.sig || signatureChars(r.angles || []);
  if (sig) return `_${sig}`;
  return rawFallback;
}

function iotaToHexParse(iota, index = null, rawFallback = '') {
  if (!iota || typeof iota !== 'object') return rawFallback || 'null';
  switch (iota.kind) {
    case 'pattern':
      return patternToHexParse(iota, rawFallback, index);
    case 'double':
      return fmtHexNum(iota.value);
    case 'boolean':
      return iota.value ? 'true' : 'false';
    case 'null':
      return 'null';
    case 'garbage':
      return 'garbage';
    case 'vec3':
      return `vec_${fmtHexNum(iota.x)}_${fmtHexNum(iota.y)}_${fmtHexNum(iota.z)}`;
    case 'string':
      return JSON.stringify(String(iota.value ?? ''));
    case 'entity':
      return iota.value === 'self' ? 'self' : `entity_${iota.value}`;
    case 'item':
      return `item_${iota.value}`;
    case 'mote':
      return `mote_${iota.value}`;
    case 'gate':
      return iota.value ? `gate_${String(iota.value).replace(/,\s*/g, '_')}` : 'gate';
    case 'iota_type': {
      const m = String(iota.value || '').match(/^(item|block|entity|iota):(.+)$/i);
      if (m) {
        const sub = m[1].toLowerCase();
        return sub === 'iota' ? `type_${m[2]}` : `type/${sub}_${m[2]}`;
      }
      return `type_${iota.value || 'iota'}`;
    }
    case 'matrix': {
      const m = String(iota.value || '').match(/^(\d+)×(\d+)(?::\s*(.+))?$/);
      if (m) {
        const vals = m[3] ? '_' + m[3].split(/,\s*/).join('_') : '';
        return `mat_${m[1]}_${m[2]}${vals}`;
      }
      return `mat_${iota.value || ''}`;
    }
    case 'continuation': {
      const m = String(iota.label || '').match(/^Jump\((.+)\)$/i);
      return m ? `jump_${m[1]}` : 'jump';
    }
    case 'property':
      return iota.readonly ? `prop/ro_${iota.value}` : `prop_${iota.value}`;
    case 'styled': {
      const clean = String(rawFallback || '').replace(/^iota:/i, '').trim();
      return clean || `styled{${JSON.stringify(iota.value ?? '')}}`;
    }
    case 'comment':
      return `comment_${iota.value ?? ''}`;
    case 'list':
      return `[${(iota.items || []).map((it) => iotaToHexParse(it, index)).join(', ')}]`;
    default:
      return String(rawFallback || '').replace(/^iota:/i, '').trim() || String(iota.label || 'null');
  }
}

function hexParseTokenOf(token, index = null) {
  if (token.type === 'open') return '(';
  if (token.type === 'close') return ')';
  if (token.type === 'escape') return '\\';
  if (token.type === 'iota') return iotaToHexParse(token.iota, index, token.raw);
  return patternToHexParse(token.resolved, token.raw, index);
}

/** 解析 ```hex / ```hexpattern 围栏代码块内容（支持单行连写与混合 Iota 字面量） */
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
    const lineToks = tokenizeSpellLine(body, index);
    for (let i = 0; i < lineToks.length; i++) {
      const tok = lineToks[i];
      const lineComment = i === lineToks.length - 1 ? comment : '';
      if (tok === '{' || tok === '(' || tok === 'Introspection' || tok === '内省') {
        const resolved = index?.resolvePattern('hexcasting:open_paren') ?? null;
        tokens.push({ type: 'open', raw: tok, resolved, comment: lineComment, depth });
        depth++;
        continue;
      }
      if (tok === '}' || tok === ')' || tok === 'Retrospection' || tok === '反思') {
        depth = Math.max(0, depth - 1);
        const resolved = index?.resolvePattern('hexcasting:close_paren') ?? null;
        tokens.push({ type: 'close', raw: tok, resolved, comment: lineComment, depth });
        continue;
      }
      if (tok === '\\' || tok === 'Consideration' || tok === '考察' || tok === '考量') {
        const resolved = index?.resolvePattern('hexcasting:escape') ?? null;
        tokens.push({ type: 'escape', raw: tok, resolved, comment: lineComment, depth });
        continue;
      }

      // 1. 显式 iota:... 前缀
      if (/^iota:/i.test(tok)) {
        const parsed = parseIotaString('iota:' + tok.slice(5), index);
        if (parsed.kind === 'pattern') {
          tokens.push({ type: 'pattern', raw: tok, resolved: enrichRawPattern(parsed, index), comment: lineComment, depth });
          continue;
        }
        if (parsed.kind !== 'error' && parsed.kind !== 'unknown') {
          tokens.push({ type: 'iota', raw: tok, iota: parsed, comment: lineComment, depth });
          continue;
        }
      }

      // 2. 无歧义非图案 Iota 字面量（数字、列表、字符串、styled{}、vec:{}、prop:、固定常量）
      const isUnambiguousIota = (
        BARE_NUM_RE.test(tok)
        || (tok.startsWith('[') && tok.endsWith(']'))
        || ((tok.startsWith('"') && tok.endsWith('"') && tok.length >= 2))
        || ((tok.startsWith("'") && tok.endsWith("'") && tok.length >= 2))
        || /^(?:styled|custom|vec:)\{/i.test(tok)
        || /^(?:prop|property)(?:\/ro)?:/i.test(tok)
        || /^(?:double:|entity:|@)/i.test(tok)
        || IOTA_UNAMBIGUOUS_RE.test(tok)
      );
      if (isUnambiguousIota) {
        const parsed = parseIotaExpression(tok, index);
        if (parsed && parsed.kind !== 'pattern' && parsed.kind !== 'error' && parsed.kind !== 'unknown') {
          tokens.push({ type: 'iota', raw: tok, iota: parsed, comment: lineComment, depth });
          continue;
        }
      }

      // 3. 已注册图案与图案简写（优先于下划线前缀构造器，避免 entity_pos/eye、prop_fi 冲突）
      const resolved = resolveSpellToken(tok, index);
      if (resolved) {
        tokens.push({ type: 'pattern', raw: tok, resolved, comment: lineComment, depth });
        continue;
      }

      // 4. 下划线构造器（prop_ / vec_ / entity_ / mask_ / _sig 等）
      const parsedIota = parseIotaExpression(tok, index);
      if (parsedIota) {
        if (parsedIota.kind === 'pattern') {
          tokens.push({ type: 'pattern', raw: tok, resolved: enrichRawPattern(parsedIota, index), comment: lineComment, depth });
          continue;
        }
        if (parsedIota.kind !== 'error' && parsedIota.kind !== 'unknown') {
          tokens.push({ type: 'iota', raw: tok, iota: parsedIota, comment: lineComment, depth });
          continue;
        }
      }

      tokens.push({ type: 'pattern', raw: tok, resolved: null, comment: lineComment, depth });
    }
  }
  return tokens;
}

/** 渲染 ```hex / ```hexpattern 代码块：无黑底、统一真实网格比例连续流式排列 + 逐行缩进视图 + 可选 Zappy 电流动画 */
export function renderSpellBlockHtml(code, index = null, opts = {}) {
  const pxPerStep = opts.pxPerStep ?? 14;
  const tokens = parseSpellBlock(code, index);
  const patternTokens = tokens.filter((t) => t.type !== 'comment');

  const hexParseText = tokens.map((t) => {
    const indent = '  '.repeat(Math.max(0, t.depth || 0));
    if (t.type === 'comment') return `${indent}// ${t.comment}`;
    const tok = hexParseTokenOf(t, index);
    return t.comment ? `${indent}${tok} // ${t.comment}` : `${indent}${tok}`;
  }).join('\n');
  const sigText = patternTokens
    .filter((t) => t.resolved)
    .map((t) => `<${DIR_NAMES[t.resolved.startDir]},${t.resolved.sig}>`)
    .join('\n');

  const flowItems = patternTokens.map((t) => {
    if (t.type === 'iota') {
      return `<span class="hex-flow-item hex-flow-iota">${renderIotaHtml(t.iota, { pxPerStep, index })}</span>`;
    }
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
    const commentHtml = t.comment ? `<span class="hex-line-note">// ${escapeHtml(t.comment)}</span>` : '';
    if (t.type === 'iota') {
      return `<div class="hex-line-row" style="padding-left:${pad}px"><span class="hex-line-iota">${renderIotaHtml(t.iota, { pxPerStep: Math.max(10, pxPerStep - 2), index })}</span>${commentHtml}</div>`;
    }
    const glyphHtml = t.resolved
      ? renderPatternGlyphHtml(t.resolved, { pxPerStep: Math.max(10, pxPerStep - 2) })
      : `<span class="hex-token-missing">${escapeHtml(t.raw)}</span>`;
    const nameLabel = t.resolved?.nameZh || t.resolved?.nameEn || t.raw;
    const argsHtml = t.resolved?.args ? `<span class="hex-line-args">${escapeHtml(t.resolved.args)}</span>` : '';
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

/** 将任意原始 <iframe> 标签转义为纯文本，防止 XSS / 任意嵌入 */
export function escapeRawIframes(html) {
  return String(html ?? '').replace(
    /<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>|<iframe\b[^>]*\/?>/gi,
    (match) => escapeHtml(match),
  );
}

const IMAGE_WIDTH_PRESETS = {
  sm: '35%',
  md: '60%',
  lg: '80%',
  full: '100%',
};

/**
 * 安全解析 Markdown 图片 alt 中的宽度修饰语法：`![说明|60%](...)` 或 `![说明|md](...)`。
 * 仅允许 25%–100% 整数百分比或预设（sm/md/lg/full），拒绝任意 CSS / 脚本 / 越界值。
 */
export function parseImageAltWidth(rawAlt) {
  const raw = String(rawAlt ?? '');
  const pipeIdx = raw.lastIndexOf('|');
  if (pipeIdx < 0) return { alt: raw, width: null, preset: null };
  const altPart = raw.slice(0, pipeIdx).trim();
  const spec = raw.slice(pipeIdx + 1).trim().toLowerCase();
  if (!spec) return { alt: raw, width: null, preset: null };

  if (Object.prototype.hasOwnProperty.call(IMAGE_WIDTH_PRESETS, spec)) {
    return {
      alt: altPart,
      width: IMAGE_WIDTH_PRESETS[spec],
      preset: spec,
    };
  }

  const pm = spec.match(/^(\d{1,3})%$/);
  if (pm) {
    const pct = Number.parseInt(pm[1], 10);
    if (Number.isFinite(pct) && pct >= 25 && pct <= 100) {
      return {
        alt: altPart,
        width: `${pct}%`,
        preset: null,
      };
    }
  }

  return { alt: raw, width: null, preset: null };
}

/** 将 HTML 中带有合法 `alt="说明|60%"` 的 <img> 标签安全转换为带 `max-width` 样式的标签 */
export function applyImageSizeAttrs(html) {
  return String(html ?? '').replace(/<img\b([^>]*)>/gi, (full, attrs) => {
    const altMatch = attrs.match(/\balt=(["'])([\s\S]*?)\1/i);
    if (!altMatch) return full;
    const decodedAlt = altMatch[2]
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    const parsed = parseImageAltWidth(decodedAlt);
    if (!parsed.width) return full;

    let nextAttrs = attrs.replace(altMatch[0], `alt="${escapeAttr(parsed.alt)}"`);
    if (/\bstyle=/i.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(/\bstyle=(["'])([\s\S]*?)\1/i, (_, q, st) => {
        const cleaned = st.replace(/max-width\s*:[^;]+;?/gi, '').trim();
        const sep = cleaned && !cleaned.endsWith(';') ? '; ' : (cleaned ? ' ' : '');
        return `style=${q}${cleaned}${sep}max-width: ${parsed.width};${q}`;
      });
    } else {
      nextAttrs += ` style="max-width: ${parsed.width};"`;
    }
    if (!/\bdata-hex-width=/i.test(nextAttrs)) {
      nextAttrs += ` data-hex-width="${escapeAttr(parsed.width)}"`;
    }
    if (!/\bloading=/i.test(nextAttrs)) {
      nextAttrs += ' loading="lazy"';
    }
    return `<img${nextAttrs}>`;
  });
}

const BVID_RE = /^BV[0-9A-Za-z]{10}$/;

function normalizeBiliPage(rawPage) {
  if (rawPage === undefined || rawPage === null || rawPage === '') return null;
  const n = Number.parseInt(String(rawPage).trim(), 10);
  if (!Number.isFinite(n) || n < 1 || n > 999) return null;
  return n;
}

/**
 * 解析 Bilibili 视频引用（仅允许白名单 BV 号与可选分 P）：
 * - BV1xx411c7mD
 * - BV1xx411c7mD|p=2 或 BV1xx411c7mD|2
 * - https://www.bilibili.com/video/BV1xx411c7mD?p=2
 * - https://player.bilibili.com/player.html?bvid=BV1xx411c7mD&page=2
 */
export function parseBilibiliRef(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;

  const pipeIdx = raw.indexOf('|');
  const main = (pipeIdx >= 0 ? raw.slice(0, pipeIdx) : raw).trim();
  const extra = pipeIdx >= 0 ? raw.slice(pipeIdx + 1).trim() : '';

  let bvid = '';
  let page = null;

  if (BVID_RE.test(main)) {
    bvid = main;
  } else {
    try {
      const normalized = /^https?:\/\//i.test(main) ? main : `https://${main}`;
      const u = new URL(normalized);
      const host = u.hostname.toLowerCase();
      if (host === 'bilibili.com' || host === 'www.bilibili.com' || host === 'm.bilibili.com') {
        const vm = u.pathname.match(/\/video\/(BV[0-9A-Za-z]{10})(?:\/|$)/);
        if (!vm) return null;
        bvid = vm[1];
        page = normalizeBiliPage(u.searchParams.get('p') ?? u.searchParams.get('page'));
      } else if (host === 'player.bilibili.com' && u.pathname === '/player.html') {
        const qBv = (u.searchParams.get('bvid') || '').trim();
        if (!BVID_RE.test(qBv)) return null;
        bvid = qBv;
        page = normalizeBiliPage(u.searchParams.get('page') ?? u.searchParams.get('p'));
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }

  if (extra) {
    const pm = extra.match(/^(?:p|page)\s*=\s*(\d+)$/i) || extra.match(/^(\d+)$/);
    if (pm) {
      page = normalizeBiliPage(pm[1]);
    }
  }

  const params = new URLSearchParams({ bvid });
  if (page && page > 1) params.set('page', String(page));
  params.set('autoplay', '0');
  return {
    bvid,
    page,
    src: `https://player.bilibili.com/player.html?${params.toString()}`,
  };
}

/** 渲染安全的响应式 Bilibili 视频嵌入容器 */
export function renderBilibiliEmbedHtml(parsedOrInput) {
  const parsed = typeof parsedOrInput === 'object' && parsedOrInput?.bvid && parsedOrInput?.src
    ? parsedOrInput
    : parseBilibiliRef(parsedOrInput);
  if (!parsed) {
    return `<span class="hex-token-missing" title="无效的 Bilibili 视频引用">${escapeHtml(String(parsedOrInput ?? ''))}</span>`;
  }
  const title = parsed.page && parsed.page > 1
    ? `Bilibili 视频 ${parsed.bvid}（P${parsed.page}）`
    : `Bilibili 视频 ${parsed.bvid}`;
  const pageAttr = parsed.page && parsed.page > 1 ? ` data-page="${parsed.page}"` : '';
  return (
    `<div class="hex-video-embed" data-hex-bilibili="1" data-bvid="${escapeAttr(parsed.bvid)}"${pageAttr}>` +
      `<iframe src="${escapeAttr(parsed.src)}" title="${escapeAttr(title)}" ` +
      `loading="lazy" scrolling="no" frameborder="0" allowfullscreen="allowfullscreen" ` +
      `referrerpolicy="strict-origin-when-cross-origin" ` +
      `sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"></iframe>` +
    `</div>`
  );
}

/** 扫描文本中的 :pat[...] / :iota[...] / :book[...] / :bilibili[...]（支持嵌套方括号） */
export function tokenizeInlineDirectives(text) {
  const parts = [];
  const re = /:(pat|iota|book|bilibili|bili)\[/g;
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

/** 渲染单条行内指令 (:pat[...] / :iota[...] / :book[...] / :bilibili[...]) */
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
  if (kind === 'bilibili' || kind === 'bili') {
    return renderBilibiliEmbedHtml(raw);
  }
  return escapeHtml(raw);
}
