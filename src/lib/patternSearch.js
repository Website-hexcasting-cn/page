// 图案检索引擎：MiniSearch 相关性打分 + 中文子串/多词 AND + 拼音/签名/画板匹配
import MiniSearch from 'minisearch';
import {
  canonicalKey,
  canonicalKeyFromPoints,
  matchBoardAgainstPattern,
  parseSignatureQuery,
  rotatedEdgeSets,
  signatureChars,
  signatureWrapped,
} from './patternKeys.js';

const regName = (p) => (p.ns ? `${p.ns}:${p.id}` : p.id);

function descBlob(p) {
  if (!p.desc) return '';
  return Object.values(p.desc)
    .map((d) => `${d?.title || ''} ${d?.text || ''}`)
    .join(' ');
}

function argsBlob(p) {
  if (!p.args) return '';
  return typeof p.args === 'string' ? p.args : JSON.stringify(p.args);
}

/**
 * 构建检索上下文（MiniSearch + 预计算小写字段、模组计数与规范形状哈希表）
 */
export function buildPatternIndex(patterns) {
  const byCanon = new Map();
  const modCounts = new Map();
  const metaList = patterns.map((p, index) => {
    const reg = regName(p).toLowerCase();
    const shortId = (p.id || '').toLowerCase();
    const names = Object.values(p.names || {}).join(' ').toLowerCase();
    const pinyin = (p.pinyin || '').toLowerCase();
    const pinyinInitials = (p.pinyinInitials || '').toLowerCase();
    const sig = signatureChars(p.angles);
    const sigWrap = signatureWrapped(p.startDir, p.angles).toLowerCase();
    const descAll = descBlob(p).toLowerCase();
    const args = argsBlob(p).toLowerCase();
    const mod = (p.modid || '').toLowerCase();
    const cat = (p.category || '').toLowerCase();
    const ckey = p.canonicalKey || canonicalKey(p.startDir, p.angles);
    if (ckey) {
      const list = byCanon.get(ckey);
      if (list) list.push(index);
      else byCanon.set(ckey, [index]);
    }
    if (p.modid) modCounts.set(p.modid, (modCounts.get(p.modid) || 0) + 1);
    return {
      index,
      reg,
      shortId,
      names,
      pinyin,
      pinyinInitials,
      sig,
      sigWrap,
      descAll,
      args,
      mod,
      cat,
      ckey,
      edgeSets: null, // 惰性构建，首次画板子图匹配时生成
    };
  });

  const mini = new MiniSearch({
    fields: ['reg', 'shortId', 'names', 'pinyin', 'pinyinInitials', 'sig', 'sigWrap', 'descAll', 'cat', 'args', 'mod'],
    storeFields: ['index'],
    searchOptions: {
      prefix: true,
      fuzzy: 0.18,
      boost: { reg: 4, shortId: 4, names: 3, pinyin: 2.5, pinyinInitials: 2.5, sig: 3, descAll: 1 },
    },
  });
  mini.addAll(
    metaList.map((m) => ({
      id: m.index,
      index: m.index,
      reg: m.reg,
      shortId: m.shortId,
      names: m.names,
      pinyin: m.pinyin,
      pinyinInitials: m.pinyinInitials,
      sig: m.sig,
      sigWrap: m.sigWrap,
      descAll: m.descAll,
      cat: m.cat,
      args: m.args,
      mod: m.mod,
    })),
  );

  return { mini, metaList, patterns, byCanon, modCounts };
}

function scoreToken(m, token) {
  let s = 0;
  if (m.shortId === token || m.reg === token || m.sig === token) s += 120;
  else if (m.names.includes(token)) s += m.names.startsWith(token) ? 90 : 70;
  if (m.shortId.includes(token) || m.reg.includes(token)) s += 60;
  if (m.pinyinInitials && m.pinyinInitials.includes(token)) s += 55;
  if (m.pinyin && m.pinyin.includes(token)) s += 45;
  if (m.sig && m.sig.includes(token)) s += 40;
  if (m.mod.includes(token)) s += 30;
  if (m.cat && m.cat.includes(token)) s += 25;
  if (m.args && m.args.includes(token)) s += 25;
  if (m.descAll && m.descAll.includes(token)) s += 15;
  return s;
}

function passFilters(p, m, filters) {
  if (filters.mod && p.modid !== filters.mod) return false;
  if (filters.perWorld === true && !p.is_per_world) return false;
  if (filters.perWorld === false && p.is_per_world) return false;
  if (filters.hasDesc === true && !p.desc) return false;
  if (filters.hasDesc === false && p.desc) return false;
  if (filters.argsIn && !m.args.includes(filters.argsIn.toLowerCase())) return false;
  return true;
}

/**
 * 综合搜索：保留相关性排序；支持中文任意子串、多词 AND、拼音、方向缩写与等价笔画签名
 */
export function searchPatterns(ctx, query, filters = {}) {
  if (!ctx) return [];
  const { mini, metaList, patterns } = ctx;
  const q = (query || '').trim();
  const hasFilters = Boolean(
    filters.mod
    || filters.perWorld !== undefined
    || filters.hasDesc !== undefined
    || filters.argsIn,
  );
  if (!q && !hasFilters) return [];

  if (!q) {
    return patterns.filter((p, i) => passFilters(p, metaList[i], filters));
  }

  const scores = new Map();
  const addScore = (idx, val) => scores.set(idx, (scores.get(idx) || 0) + val);

  const sigQ = parseSignatureQuery(q);
  if (sigQ) {
    const queryCanon = sigQ.angles.length > 0 ? canonicalKey(sigQ.startDir ?? 0, sigQ.angles) : '';
    for (let i = 0; i < patterns.length; i++) {
      const p = patterns[i];
      const m = metaList[i];
      if (sigQ.explicitDir) {
        if (m.sig === sigQ.sig && p.startDir === sigQ.startDir) addScore(i, 300);
        else if (queryCanon && p.canonicalKey === queryCanon) addScore(i, 220);
      } else {
        if (m.sig === sigQ.sig) addScore(i, 260);
        else if (queryCanon && p.canonicalKey === queryCanon) addScore(i, 200);
        else if (m.sig.startsWith(sigQ.sig)) addScore(i, 120);
      }
    }
  }

  // 非显式 `{DIR, sig}` 查询时，始终执行多词文本 + MiniSearch 检索（确保英文词不被吞掉）
  if (!sigQ || !sigQ.explicitDir) {
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const miniHitMaps = tokens.map((tok) => {
      const map = new Map();
      for (const h of mini.search(tok)) map.set(h.index, h.score);
      return map;
    });

    for (let i = 0; i < metaList.length; i++) {
      const m = metaList[i];
      let matchedAll = true;
      let total = 0;
      for (let t = 0; t < tokens.length; t++) {
        const subScore = scoreToken(m, tokens[t]);
        const fuzzScore = miniHitMaps[t].get(i) || 0;
        if (subScore <= 0 && fuzzScore <= 0) {
          matchedAll = false;
          break;
        }
        total += subScore + fuzzScore * 8;
      }
      if (matchedAll && total > 0) addScore(i, total);
    }
  }

  const out = [];
  for (const [idx, sc] of scores) {
    const p = patterns[idx];
    if (passFilters(p, metaList[idx], filters)) {
      out.push({ p, sc });
    }
  }
  out.sort((a, b) => b.sc - a.sc || regName(a.p).localeCompare(regName(b.p)));
  return out.map((x) => x.p);
}

/**
 * 画板笔画匹配：先用 canonicalKey O(1) 锁定完全匹配，再做子笔画包容匹配
 * 返回 { exact: Pattern[], partial: Pattern[] }
 */
export function matchByBoardCoords(ctx, drawnCoords, filters = {}) {
  if (!ctx || !drawnCoords || drawnCoords.length < 2) {
    return { exact: [], partial: [] };
  }
  const { metaList, patterns, byCanon } = ctx;
  const drawnPts = drawnCoords.map((c) => [c.q, c.r]);
  const drawnCanon = canonicalKeyFromPoints(drawnPts);
  const exactIdx = new Set();
  const exact = [];
  const partial = [];

  if (drawnCanon && byCanon?.has(drawnCanon)) {
    for (const i of byCanon.get(drawnCanon)) {
      if (passFilters(patterns[i], metaList[i], filters)) {
        exact.push(patterns[i]);
        exactIdx.add(i);
      }
    }
  }

  for (let i = 0; i < patterns.length; i++) {
    if (exactIdx.has(i)) continue;
    const p = patterns[i];
    const m = metaList[i];
    if (!passFilters(p, m, filters)) continue;
    if (!m.edgeSets) m.edgeSets = rotatedEdgeSets(p.startDir, p.angles);
    const kind = matchBoardAgainstPattern(drawnPts, m.edgeSets);
    if (kind === 2) exact.push(p);
    else if (kind === 1) partial.push(p);
  }
  return { exact, partial };
}
