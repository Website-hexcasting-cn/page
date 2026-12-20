// @hexcasting-cn/hex-renderer/remark — Astro / unified Remark 插件
// 支持：
//   - 围栏代码块: ```hex / ```hexpattern / ```hexstack / ```hextrace
//   - 行内指令: :pat[...], :iota[...], :book[...]
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHexIndex } from './resolver.js';
import {
  renderSpellBlockHtml,
  renderStackBlockHtml,
  renderTraceBlockHtml,
  tokenizeInlineDirectives,
  renderDirectiveHtml,
} from './blocks.js';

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

    if (child.type === 'text' && !skipInline && typeof child.value === 'string') {
      if (child.value.includes(':pat[') || child.value.includes(':iota[') || child.value.includes(':book[')) {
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
