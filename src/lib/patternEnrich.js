import { canonicalKey } from './patternKeys.js';

export const PATTERN_SCHEMA_VERSION = 2;

/** 构建期 enrich（含拼音）；浏览器实时刷新仅补 canonicalKey */
export function enrichPattern(p, { pinyinFn } = {}) {
  const out = { ...p };
  if (!out.canonicalKey) {
    out.canonicalKey = canonicalKey(out.startDir, out.angles);
  }
  if (pinyinFn && out.names?.zh_cn && !out.pinyin) {
    const zh = out.names.zh_cn;
    out.pinyin = pinyinFn(zh, { toneType: 'none', type: 'array' }).join(' ');
    out.pinyinInitials = pinyinFn(zh, { pattern: 'first', toneType: 'none' }).replace(/\s/g, '').toLowerCase();
  }
  if (out.pinyin === undefined) out.pinyin = '';
  if (out.pinyinInitials === undefined) out.pinyinInitials = '';
  return out;
}