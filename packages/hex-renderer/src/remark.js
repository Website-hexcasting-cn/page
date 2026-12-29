// @hexcasting-cn/hex-renderer/remark — Astro / unified Remark 插件
// 支持：
//   - 围栏代码块: ```hex / ```hexpattern / ```hexstack / ```hextrace
//   - 行内指令: :pat[...], :iota[...], :book[...]
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHexIndex } from './resolver.js';
import { escapeAttr } from './escape.js';
import {
  renderSpellBlockHtml,
  renderStackBlockHtml,
  renderTraceBlockHtml,
  tokenizeInlineDirectives,
  renderDirectiveHtml,
  parseBilibiliRef,
  renderBilibiliEmbedHtml,
  escapeRawIframes,
  parseImageAltWidth,
} from './blocks.js';

function safeImgSrc(url) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('/') || s.startsWith('./') || s.startsWith('../')) return s;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return s;
  return '';
}

const SPELL_LANGS = new Set(['hex', 'hexpattern']);
const SKIP_INLINE_PARENTS = new Set(['code', 'inlineCode', 'html', 'link', 'linkReference', 'definition']);

const indexCache = new Map();

function loadIndexFromPaths(patternsPath, bookEntriesPath) {
  const pKey = `${patternsPath || ''}|${bookEntriesPath || ''}`;
  if (indexCache.has(pKey)) return indexCache.get(pKey);

  let patterns = [];
  let bookEntries = [];
  try {
    if (patternsPath && existsSync(patternsPath)) {
      patterns = JSON.parse(readFileSync(patternsPath, 'utf8'));
    }
  } catch (e) {
    console.warn('[hex-renderer/remark] 读取 patterns.json 失败:', e?.message ?? e);
  }
  try {
    if (bookEntriesPath && existsSync(bookEntriesPath)) {
      bookEntries = JSON.parse(readFileSync(bookEntriesPath, 'utf8'));
    }
  } catch (e) {
    console.warn('[hex-renderer/remark] 读取 book-entries.json 失败:', e?.message ?? e);
  }
  const index = createHexIndex(patterns, bookEntries);
  indexCache.set(pKey, index);
  return index;
}

function transformChildren(node, index, opts) {
  if (!node || !Array.isArray(node.children)) return;
  const skipInline = SKIP_INLINE_PARENTS.has(node.type);
  const nextChildren = [];

  for (const child of node.children) {
    if (child.type === 'code') {
      const lang = String(child.lang || '').trim().toLowerCase();
      if (SPELL_LANGS.has(lang)) {
        nextChildren.push({
          type: 'html',
          value: renderSpellBlockHtml(child.value || '', index, opts),
        });
        continue;
      }
      if (lang === 'hexstack') {
        nextChildren.push({
          type: 'html',
          value: renderStackBlockHtml(child.value || '', index, opts),
        });
        continue;
      }
      if (lang === 'hextrace') {
        nextChildren.push({
          type: 'html',
          value: renderTraceBlockHtml(child.value || '', index, opts),
        });
        continue;
      }
      nextChildren.push(child);
      continue;
    }

    // 阻止任意原始 <iframe> HTML 节点
    if (child.type === 'html' && typeof child.value === 'string' && /<iframe\b/i.test(child.value)) {
      nextChildren.push({ type: 'text', value: escapeRawIframes(child.value) });
      continue;
    }

    // 解析 Markdown 图片安全宽度语法 ![说明|60%](...) / ![说明|md](...)
    if (child.type === 'image' && typeof child.alt === 'string') {
      const parsedImg = parseImageAltWidth(child.alt);
      if (parsedImg.width) {
        const src = safeImgSrc(child.url);
        if (src) {
          const titleAttr = child.title ? ` title="${escapeAttr(child.title)}"` : '';
          nextChildren.push({
            type: 'html',
            value: `<img src="${escapeAttr(src)}" alt="${escapeAttr(parsedImg.alt)}"${titleAttr} style="max-width: ${parsedImg.width};" data-hex-width="${escapeAttr(parsedImg.width)}" loading="lazy" />`,
          });
          continue;
        }
      }
      nextChildren.push(child);
      continue;
    }

    // 独立成段的 Bilibili 链接（纯文本或自动链接）转为安全白名单嵌入
    if (child.type === 'paragraph' && Array.isArray(child.children) && child.children.length === 1) {
      const only = child.children[0];
      const rawUrl = only.type === 'link'
        ? only.url
        : (only.type === 'text' ? String(only.value || '').trim() : '');
      if (/^https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\/BV[0-9A-Za-z]{10}/i.test(rawUrl)
        || /^https?:\/\/player\.bilibili\.com\/player\.html\?/i.test(rawUrl)) {
        const parsedBili = parseBilibiliRef(rawUrl);
        if (parsedBili) {
          nextChildren.push({ type: 'html', value: renderBilibiliEmbedHtml(parsedBili) });
          continue;
        }
      }
    }

    if (child.type === 'text' && !skipInline && typeof child.value === 'string') {
      if (child.value.includes(':pat[') || child.value.includes(':iota[') || child.value.includes(':book[') || child.value.includes(':bilibili[') || child.value.includes(':bili[')) {
        const parts = tokenizeInlineDirectives(child.value);
        if (parts.some((p) => p.type !== 'text')) {
          for (const p of parts) {
            if (p.type === 'text') {
              nextChildren.push({ type: 'text', value: p.value });
            } else {
              nextChildren.push({
                type: 'html',
                value: renderDirectiveHtml(p.type, p.value, index, { pxPerStep: opts.inlinePxPerStep ?? 11 }),
              });
            }
          }
          continue;
        }
      }
      nextChildren.push(child);
      continue;
    }

    transformChildren(child, index, opts);
    nextChildren.push(child);
  }

  node.children = nextChildren;
}

/**
 * Astro / unified remark 插件：编译期将 Hex 教程语法转换为同构 HTML。
 * @param {{ patternsPath?: string, bookEntriesPath?: string, index?: any, pxPerStep?: number, inlinePxPerStep?: number }} options
 */
export function remarkHexTutorials(options = {}) {
  const cwd = typeof process !== 'undefined' ? process.cwd() : '';
  const patternsPath = options.patternsPath ? resolve(cwd, options.patternsPath) : '';
  const bookEntriesPath = options.bookEntriesPath ? resolve(cwd, options.bookEntriesPath) : '';
  const pxPerStep = options.pxPerStep ?? 14;
  const inlinePxPerStep = options.inlinePxPerStep ?? 11;

  return (tree) => {
    const index = options.index || loadIndexFromPaths(patternsPath, bookEntriesPath);
    transformChildren(tree, index, { pxPerStep, inlinePxPerStep });
  };
}

export function clearRemarkIndexCache() {
  indexCache.clear();
}

export default remarkHexTutorials;
