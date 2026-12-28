// @hexcasting-cn/hex-renderer — 图案与手册章节索引解析器（支持注册名、中英文、规范形状反查与特殊图案编解码）
import {
  canonicalKey,
  signatureChars,
  anglesFromSignature,
  dirIndexFromName,
  DIR_NAMES,
} from './patternKeys.js';
import {
  identifySpecialPattern,
  encodeNumberLiteral,
  encodeBookkeeperMask,
} from './specialHandlers.js';

function formatArgs(args) {
  if (!args) return '';
  if (typeof args === 'string') return args;
  if (Array.isArray(args)) return args.join(' → ');
  if (typeof args === 'object') {
    const inp = Array.isArray(args.in) ? args.in.join(', ') : String(args.in ?? '');
    const out = Array.isArray(args.out) ? args.out.join(', ') : String(args.out ?? '');
    if (inp || out) return `${inp || '∅'} → ${out || '∅'}`;
  }
  return '';
}

function normalizePatternRecord(p) {
  const reg = p.ns ? `${p.ns}:${p.id}` : p.id;
  const startDir = ((Number(p.startDir ?? 0) % 6) + 6) % 6;
  const angles = Array.isArray(p.angles) ? p.angles.map((a) => ((Number(a) % 6) + 6) % 6) : [];
  const nameZh = p.names?.zh_cn || p.desc?.zh_cn?.title?.replace(/\s*\([^)]*\)\s*$/, '') || '';
  const nameEn = p.names?.en_us || p.desc?.en_us?.title?.replace(/\s*\([^)]*\)\s*$/, '') || '';
  const descZh = p.desc?.zh_cn?.text || '';
  const descEn = p.desc?.en_us?.text || '';
  const args = formatArgs(p.args)
    || p.desc?.zh_cn?.title?.match(/\(([^)]*→[^)]*)\)/)?.[1]
    || p.desc?.en_us?.title?.match(/\(([^)]*→[^)]*)\)/)?.[1]
    || '';
  const ckey = p.canonicalKey || canonicalKey(startDir, angles);
  return {
    kind: 'pattern',
    reg,
    id: p.id,
    ns: p.ns || null,
    mod: p.modid || p.ns || '',
    pkg: p.pkg || '',
    startDir,
    angles,
    sig: signatureChars(angles),
    nameZh,
    nameEn,
    args,
    descZh,
    descEn,
    category: p.category || '',
    bookUrl: p.bookUrl || '',
    entryId: p.entryId || '',
    anchor: p.anchor || '',
    greatSpell: Boolean(p.is_per_world),
    canonicalKey: ckey,
    pinyin: p.pinyin || '',
    pinyinInitials: p.pinyinInitials || '',
    raw: p,
  };
}

/** 创建可同时在 Node（remark）和浏览器（hydrate / editor）使用的统一索引 */
export function createHexIndex(patterns = [], bookEntries = []) {
  const patByReg = new Map();
  const patByShort = new Map();
  const patByName = new Map();
  const patBySig = new Map();
  const patByCanon = new Map();
  const normalizedPatterns = [];

  // 优先级：原版 hexcasting > 非卓越法术 > 含中文译名
  const patternPriority = (rec) => {
    const isCore = rec.mod === 'hexcasting' || rec.ns === 'hexcasting';
    return (isCore ? 4 : 0) + (!rec.greatSpell ? 2 : 0) + (rec.nameZh ? 1 : 0);
  };
  const setPreferred = (map, key, rec) => {
    if (!key) return;
    const prev = map.get(key);
    if (!prev || patternPriority(rec) > patternPriority(prev)) {
      map.set(key, rec);
    }
  };

  for (const raw of patterns || []) {
    const rec = normalizePatternRecord(raw);
    normalizedPatterns.push(rec);
    patByReg.set(rec.reg.toLowerCase(), rec);
    setPreferred(patByShort, rec.id.toLowerCase(), rec);
    if (rec.nameZh) {
      setPreferred(patByName, rec.nameZh.trim().toLowerCase(), rec);
    }
    if (rec.nameEn) {
      setPreferred(patByName, rec.nameEn.trim().toLowerCase(), rec);
    }
    if (rec.sig) {
      setPreferred(patBySig, rec.sig, rec);
    }
    if (rec.canonicalKey) {
      setPreferred(patByCanon, rec.canonicalKey, rec);
    }
  }

  const bookById = new Map();
  const bookByShort = new Map();
  const bookByTitle = new Map();
  const normalizedBooks = [];

  for (const raw of bookEntries || []) {
    const rec = {
      id: raw.id,
      ns: raw.ns || '',
      entryId: raw.entryId || '',
      mod: raw.modid || raw.ns || '',
      pkg: raw.pkg || '',
      category: raw.category || '',
      categoryName: raw.categoryName || {},
      isPatternEntry: Boolean(raw.isPatternEntry),
      titleZh: raw.titles?.zh_cn || '',
      titleEn: raw.titles?.en_us || '',
      excerptZh: raw.excerpt?.zh_cn || '',
      excerptEn: raw.excerpt?.en_us || '',
      bookUrl: raw.bookUrl || '',
      anchor: raw.anchor || raw.entryId || '',
      raw,
    };
    normalizedBooks.push(rec);
    if (rec.id) bookById.set(rec.id.toLowerCase(), rec);
    if (rec.entryId && !bookByShort.has(rec.entryId.toLowerCase())) {
      bookByShort.set(rec.entryId.toLowerCase(), rec);
    }
    if (rec.titleZh && !bookByTitle.has(rec.titleZh.toLowerCase())) {
      bookByTitle.set(rec.titleZh.toLowerCase(), rec);
    }
    if (rec.titleEn && !bookByTitle.has(rec.titleEn.toLowerCase())) {
      bookByTitle.set(rec.titleEn.toLowerCase(), rec);
    }
  }

  function bySignature(anglesOrSig) {
    const sig = typeof anglesOrSig === 'string'
      ? anglesOrSig.trim().toLowerCase()
      : signatureChars(anglesOrSig);
    return sig ? (patBySig.get(sig) ?? null) : null;
  }

  function byCanonicalKey(startDir, angles) {
    const k = canonicalKey(startDir, angles);
    return k ? (patByCanon.get(k) ?? null) : null;
  }

  function makeRawPattern(startDir, angles) {
    const sd = ((startDir % 6) + 6) % 6;
    const normAngles = (angles || []).map((a) => ((a % 6) + 6) % 6);
    const matched = bySignature(normAngles);
    if (matched) {
      return { ...matched, startDir: sd, angles: normAngles, sig: signatureChars(normAngles) };
    }
    const sp = identifySpecialPattern(normAngles);
    return {
      kind: 'pattern',
      reg: '',
      id: '',
      ns: null,
      mod: sp ? 'hexcasting' : '',
      pkg: '',
      startDir: sd,
      angles: normAngles,
      sig: signatureChars(normAngles),
      nameZh: sp ? sp.titleZh : '',
      nameEn: sp ? (sp.kind === 'number' ? `${sp.titleEn}: ${sp.display}` : `${sp.titleEn}: ${sp.mask}`) : '',
      args: sp ? (sp.kind === 'number' ? '→ num' : '') : '',
      descZh: '',
      descEn: '',
      category: '',
      bookUrl: '',
      entryId: '',
      anchor: '',
      greatSpell: false,
      special: sp
        ? (sp.kind === 'number' ? `${sp.titleZh}: ${sp.display}` : `${sp.titleZh}: ${sp.mask}`)
        : '',
      dirName: DIR_NAMES[sd],
    };
  }

  /**
   * 统一解析图案引用字符串，支持：
   * - `hexcasting:get_caster` / `get_caster`
   * - `意识之精思` / `Mind's Reflection`
   * - `Numerical Reflection: 5` / `数值之精思: 5` / `数值之精思：5`
   * - `Bookkeeper's Gambit: v-` / `簿记员之策略: v-`
   * - `NORTH_EAST,qaq` / `NE,qaq` / `<EAST,aqaa>` / `{NORTH_EAST,qaq}` / `qaq`
   */
  function resolvePattern(query) {
    const raw = String(query ?? '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();

    // 1. 注册名 / 短 id / 中英文名精确匹配
    if (patByReg.has(lower)) return patByReg.get(lower);
    if (patByName.has(lower)) return patByName.get(lower);

    // 2. 数值之精思字面量
    let m;
    if ((m = raw.match(/^(?:numerical\s+reflection|数值之精思)\s*[:：]\s*([+-]?(?:\d+\.?\d*|\.\d+))$/i))) {
      const enc = encodeNumberLiteral(parseFloat(m[1]));
      if (enc) {
        return {
          ...makeRawPattern(enc.startDir, enc.angles),
          reg: 'hexcasting:number',
          nameZh: '数值之精思',
          nameEn: `Numerical Reflection: ${m[1]}`,
          special: `数值之精思: ${m[1]}`,
          args: '→ num',
          mod: 'hexcasting',
        };
      }
    }

    // 3. 簿记员之策略掩码
    if ((m = raw.match(/^(?:bookkeeper'?s\s+gambit|簿记员之策略)\s*[:：]\s*([v-]+)$/i))) {
      const enc = encodeBookkeeperMask(m[1]);
      if (enc) {
        return {
          ...makeRawPattern(enc.startDir, enc.angles),
          reg: 'hexcasting:mask',
          nameZh: '簿记员之策略',
          nameEn: `Bookkeeper's Gambit: ${m[1].toLowerCase()}`,
          special: `簿记员之策略: ${m[1].toLowerCase()}`,
          mod: 'hexcasting',
        };
      }
    }

    // 4. 显式方向 + 笔顺（支持 pattern{...} / 尖括号 / 花括号包裹）
    const noPrefix = raw.replace(/^pattern\s*(?=\{)/i, '');
    const unwrapped = noPrefix.replace(/^[<{]\s*|\s*[>}]$/g, '');
    if ((m = unwrapped.match(/^([A-Za-z_]+)\s*[,\s]\s*([wasdqe]*)$/i))) {
      const sd = dirIndexFromName(m[1]);
      const angles = anglesFromSignature(m[2]);
      if (sd >= 0 && angles !== null) {
        return makeRawPattern(sd, angles);
      }
    }

    // 5. 短 id（放在方向+笔顺之后，避免覆盖短名）
    if (patByShort.has(lower)) return patByShort.get(lower);

    // 6. HexParse 特殊图案简写与方言：num_<n> / pop / mask_[-v]+ / _<angles> / hermes / iris / thoth / concat / list_size
    if ((m = raw.match(/^(?:num|number)_([+-]?(?:\d+\.?\d*|\.\d+))$/i))) {
      const enc = encodeNumberLiteral(parseFloat(m[1]));
      if (enc) {
        return {
          ...makeRawPattern(enc.startDir, enc.angles),
          reg: 'hexcasting:number',
          nameZh: '数值之精思',
          nameEn: `Numerical Reflection: ${m[1]}`,
          special: `数值之精思: ${m[1]}`,
          args: '→ num',
          mod: 'hexcasting',
        };
      }
    }
    const DIALECT_REG = {
      hermes: 'hexcasting:eval',
      iris: 'hexcasting:eval/cc',
      thoth: 'hexcasting:for_each',
      concat: 'hexcasting:add',
      list_size: 'hexcasting:abs',
    };
    if (Object.prototype.hasOwnProperty.call(DIALECT_REG, lower) && patByReg.has(DIALECT_REG[lower])) {
      return patByReg.get(DIALECT_REG[lower]);
    }
    if (lower === 'pop') {
      const enc = encodeBookkeeperMask('v');
      if (enc) {
        return {
          ...makeRawPattern(enc.startDir, enc.angles),
          reg: 'hexcasting:mask',
          nameZh: '簿记员之策略',
          nameEn: "Bookkeeper's Gambit: v",
          special: '簿记员之策略: v',
          mod: 'hexcasting',
        };
      }
    }
    if (/^mask_[-v]+$/i.test(raw)) {
      const maskStr = raw.slice(5).toLowerCase();
      const enc = encodeBookkeeperMask(maskStr);
      if (enc) {
        return {
          ...makeRawPattern(enc.startDir, enc.angles),
          reg: 'hexcasting:mask',
          nameZh: '簿记员之策略',
          nameEn: `Bookkeeper's Gambit: ${maskStr}`,
          special: `簿记员之策略: ${maskStr}`,
          mod: 'hexcasting',
        };
      }
    }
    if (/^_[wasdqe]+$/i.test(raw)) {
      const angles = anglesFromSignature(raw.slice(1));
      if (angles !== null) {
        return makeRawPattern(1, angles);
      }
    }

    // 7. 纯笔顺签名（≥1 个 wasdqe 字符）
    if (/^[wasdqe]+$/i.test(raw)) {
      const angles = anglesFromSignature(raw);
      if (angles !== null) {
        return makeRawPattern(1, angles);
      }
    }

    return null;
  }

  function resolveBookEntry(query) {
    const raw = String(query ?? '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    return bookById.get(lower)
      || bookByShort.get(lower)
      || bookByTitle.get(lower)
      || null;
  }

  return {
    patterns: normalizedPatterns,
    bookEntries: normalizedBooks,
    bySignature,
    byCanonicalKey,
    resolvePattern,
    resolveBookEntry,
    makeRawPattern,
  };
}
