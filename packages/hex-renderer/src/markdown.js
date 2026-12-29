// @hexcasting-cn/hex-renderer — 浏览器端同构 Markdown 渲染器（供 /editor 实时预览与发布页 100% 一致）
import {
  renderSpellBlockHtml,
  renderStackBlockHtml,
  renderTraceBlockHtml,
  tokenizeInlineDirectives,
  renderDirectiveHtml,
  parseBilibiliRef,
  renderBilibiliEmbedHtml,
  escapeRawIframes,
  applyImageSizeAttrs,
} from './blocks.js';

function replaceOutsideCodeSpans(line, replacer) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let ticks = 0;
      while (line[i + ticks] === '`') ticks++;
      const closeIdx = line.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIdx >= 0) {
        out += line.slice(i, closeIdx + ticks);
        i = closeIdx + ticks;
        continue;
      }
      // 未闭合反引号：原样输出并前进 ticks 位，避免下方 indexOf 返回 i 本身造成死循环
      out += line.slice(i, i + ticks);
      i += ticks;
      continue;
    }
    const nextTick = line.indexOf('`', i);
    const chunk = nextTick >= 0 ? line.slice(i, nextTick) : line.slice(i);
    out += replacer(chunk);
    i = nextTick >= 0 ? nextTick : line.length;
  }
  return out;
}

/**
 * 将含 :pat[...] / :iota[...] / :book[...] 与 hex / hexstack / hextrace 代码块的 Markdown 渲染为 HTML。
 * 宿主传入 marked 实例，保持 @hexcasting-cn/hex-renderer 零重型依赖。
 */
export function renderHexMarkdown(markdown, opts = {}) {
  const { marked, index = null, pxPerStep = 14, inlinePxPerStep = 11 } = opts;
  const slots = [];
  const stash = (html) => {
    const id = `\u0000HEXSLOT_${slots.length}_\u0000`;
    slots.push(html);
    return id;
  };

  const src = String(markdown ?? '').replace(/\r\n/g, '\n');

  // 1. 提取围栏代码块（hex / hexpattern / hexstack / hextrace），保留普通围栏代码块原样
  const lines = src.split('\n');
  const processed = [];
  let inFence = false;
  let fenceMarker = '';
  let fenceLang = '';
  let fenceBuf = [];

  for (const line of lines) {
    if (!inFence) {
      const m = line.match(/^(\s*)(`{3,}|~{3,})\s*([^\s`~]*)\s*$/);
      if (m) {
        inFence = true;
        fenceMarker = m[2];
        fenceLang = (m[3] || '').toLowerCase();
        fenceBuf = [];
        if (fenceLang !== 'hex' && fenceLang !== 'hexpattern' && fenceLang !== 'hexstack' && fenceLang !== 'hextrace') {
          processed.push(line);
        }
        continue;
      }
      // 独立成行的 Bilibili 链接自动转为安全白名单嵌入
      const trimmedLine = line.trim();
      if (/^https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\/BV[0-9A-Za-z]{10}/i.test(trimmedLine)
        || /^https?:\/\/player\.bilibili\.com\/player\.html\?/i.test(trimmedLine)) {
        const parsedBili = parseBilibiliRef(trimmedLine);
        if (parsedBili) {
          processed.push('\n' + stash(renderBilibiliEmbedHtml(parsedBili)) + '\n');
          continue;
        }
      }
      // 非代码行：替换行内指令（跳过反引号行内代码）
      if (line.includes(':pat[') || line.includes(':iota[') || line.includes(':book[') || line.includes(':bilibili[') || line.includes(':bili[')) {
        const replaced = replaceOutsideCodeSpans(line, (chunk) => {
          const parts = tokenizeInlineDirectives(chunk);
          if (!parts.some((p) => p.type !== 'text')) return chunk;
          return parts.map((p) => (
            p.type === 'text'
              ? p.value
              : stash(renderDirectiveHtml(p.type, p.value, index, { pxPerStep: inlinePxPerStep }))
          )).join('');
        });
        processed.push(replaced);
      } else {
        processed.push(line);
      }
    } else {
      const closeRe = new RegExp(`^\\s*${fenceMarker[0]}{${fenceMarker.length},}\\s*$`);
      if (closeRe.test(line)) {
        const body = fenceBuf.join('\n');
        if (fenceLang === 'hex' || fenceLang === 'hexpattern') {
          processed.push('\n' + stash(renderSpellBlockHtml(body, index, { pxPerStep })) + '\n');
        } else if (fenceLang === 'hexstack') {
          processed.push('\n' + stash(renderStackBlockHtml(body, index, { pxPerStep: inlinePxPerStep })) + '\n');
        } else if (fenceLang === 'hextrace') {
          processed.push('\n' + stash(renderTraceBlockHtml(body, index, { pxPerStep: inlinePxPerStep })) + '\n');
        } else {
          processed.push(line);
        }
        inFence = false;
        fenceMarker = '';
        fenceLang = '';
        fenceBuf = [];
      } else {
        if (fenceLang === 'hex' || fenceLang === 'hexpattern' || fenceLang === 'hexstack' || fenceLang === 'hextrace') {
          fenceBuf.push(line);
        } else {
          processed.push(line);
        }
      }
    }
  }

  // 未闭合的 hex 围栏容错收尾
  if (inFence) {
    const body = fenceBuf.join('\n');
    if (fenceLang === 'hex' || fenceLang === 'hexpattern') {
      processed.push(stash(renderSpellBlockHtml(body, index, { pxPerStep })));
    } else if (fenceLang === 'hexstack') {
      processed.push(stash(renderStackBlockHtml(body, index, { pxPerStep: inlinePxPerStep })));
    } else if (fenceLang === 'hextrace') {
      processed.push(stash(renderTraceBlockHtml(body, index, { pxPerStep: inlinePxPerStep })));
    }
  }

  const md = processed.join('\n');
  let html = marked && typeof marked.parse === 'function' ? String(marked.parse(md, { async: false })) : md;

  // 兜底转义 marked 输出中的任意未转义原始 <iframe>（覆盖多行标签）；白名单 Bilibili 嵌入存放在 slots 中，将在下方安全还原
  if (/<iframe\b/i.test(html)) {
    html = escapeRawIframes(html);
  }

  // 解析安全的图片显示宽度语法 ![说明|60%](...) / ![说明|md](...)
  if (/<img\b/i.test(html)) {
    html = applyImageSizeAttrs(html);
  }

  // 还原占位符
  html = html.replace(/\u0000HEXSLOT_(\d+)_\u0000/g, (_, idxStr) => slots[Number(idxStr)] ?? '');
  return html;
}
