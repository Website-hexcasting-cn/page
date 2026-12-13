import MiniSearch from 'minisearch';
import { parseSignatureQuery, signatureWrapped } from './patternKeys.js';

const regName = (p) => (p.ns ? `${p.ns}:${p.id}` : p.id);

function descBlob(p) {
  if (!p.desc) return '';
  return Object.entries(p.desc)
    .map(([lang, d]) => `${lang} ${d?.title || ''} ${d?.text || ''}`)
    .join(' ');
}

function argsBlob(p) {
  if (!p.args) return '';
  return typeof p.args === 'string' ? p.args : JSON.stringify(p.args);
}

export function buildPatternIndex(patterns) {
  const docs = patterns.map((p, index) => ({
    id: regName(p),
    index,
    reg: regName(p),
    shortId: p.id,
    names: Object.values(p.names || {}).join(' '),
    pinyin: p.pinyin || '',
    pinyinInitials: p.pinyinInitials || '',
    signature: signatureWrapped(p.startDir, p.angles).toLowerCase(),
    modid: p.modid,
    category: p.category || '',
    descAll: descBlob(p),
    canonicalKey: p.canonicalKey || '',
    args: argsBlob(p),
    is_per_world: p.is_per_world ? 1 : 0,
    hasDesc: p.desc ? 1 : 0,
  }));

  const mini = new MiniSearch({
    fields: ['reg', 'shortId', 'names', 'pinyin', 'pinyinInitials', 'signature', 'descAll', 'category', 'args', 'canonicalKey'],
    storeFields: ['index'],
    searchOptions: {
      prefix: true,
      fuzzy: 0.15,
      boost: { reg: 3, shortId: 3, names: 2, pinyin: 2, pinyinInitials: 2, signature: 2, descAll: 1 },
    },
  });
  mini.addAll(docs);
  return mini;
}

function tokenizeQuery(q) {
  return q
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function searchPatterns(mini, patterns, query, filters = {}) {
  const q = query.trim();
  const hasFilters = Boolean(
    filters.mod
    || filters.perWorld !== undefined
    || filters.hasDesc !== undefined
    || filters.argsIn
    || filters.argsOut,
  );
  if (!q && !hasFilters) return [];

  let pool = patterns;
  if (q) {
    const sig = parseSignatureQuery(q);
    if (sig) {
      const key = signatureWrapped(sig.startDir, sig.angles).toLowerCase();
      const hits = mini.search(key, { fields: ['signature'], prefix: false, fuzzy: 0 });
      pool = hits.map((h) => patterns[h.index]).filter(Boolean);
    } else {
      const tokens = tokenizeQuery(q);
      if (!tokens.length) return [];
      let indices = null;
      for (const token of tokens) {
        const hits = mini.search(token);
        const set = new Set(hits.map((h) => h.index));
        if (indices === null) indices = set;
        else {
          for (const i of [...indices]) {
            if (!set.has(i)) indices.delete(i);
          }
        }
      }
      pool = [...(indices ?? [])].map((i) => patterns[i]).filter(Boolean);
    }
  }

  return pool.filter((p) => {
    if (filters.mod && p.modid !== filters.mod) return false;
    if (filters.perWorld === true && !p.is_per_world) return false;
    if (filters.perWorld === false && p.is_per_world) return false;
    if (filters.hasDesc === true && !p.desc) return false;
    if (filters.hasDesc === false && p.desc) return false;
    if (filters.argsIn && !argsBlob(p).toLowerCase().includes(filters.argsIn.toLowerCase())) return false;
    if (filters.argsOut && !argsBlob(p).toLowerCase().includes(filters.argsOut.toLowerCase())) return false;
    return true;
  }).sort((a, b) => regName(a).localeCompare(regName(b)));
}

/** 画板笔画 → 前缀匹配 canonicalKey */
export function matchByCanonicalPrefix(patterns, boardKey) {
  if (!boardKey) return [];
  return patterns.filter((p) => p.canonicalKey && p.canonicalKey.startsWith(boardKey));
}