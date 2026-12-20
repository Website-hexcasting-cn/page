// @hexcasting-cn/book-scraper — Patchouli 原始 JSON 解析、元数据提取、多态重载合并与格式清洗

const TEXT_DECODER = new TextDecoder();

/** 清理 Patchouli 富文本宏与闭合标记（/$、$/），保留可读中文/英文段落 */
export function cleanPatchouliText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\$\(br2\)/g, '\n\n')
    .replace(/\$\(br\)/g, '\n')
    .replace(/\$\(li\d?\)/g, '\n• ')
    .replace(/\$\(l:[^)]*\)([\s\S]*?)(?:\$\(\/?l?\)|\/\$)/g, '$1')
    .replace(/\$\(k:[^)]*\)/g, '')
    .replace(/\$\(t:[^)]*\)/g, '')
    .replace(/\$\([^)]*\)/g, '')
    .replace(/\/\$|\$\//g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 从 wheel 的 *.dist-info/METADATA 与 hexdoc.toml 提取真实 book_url / homepage */
export function extractWheelMetadata(zip) {
  let homepage = '';
  let source = '';
  let bookUrl = '';

  for (const [name, data] of zip) {
    if (name.endsWith('.dist-info/METADATA')) {
      const txt = TEXT_DECODER.decode(data);
      const hp = txt.match(/^Project-URL:\s*(?:Homepage|Documentation|Web\s*Book)\s*,\s*(https?:\/\/\S+)/im)
        || txt.match(/^Home-page:\s*(https?:\/\/\S+)/im);
      if (hp && !homepage) homepage = hp[1].replace(/\/+$/, '');
      const src = txt.match(/^Project-URL:\s*(?:Source|Repository|GitHub)\s*,\s*(https?:\/\/\S+)/im);
      if (src && !source) source = src[1].replace(/\/+$/, '');
    } else if (name.endsWith('hexdoc.toml')) {
      const txt = TEXT_DECODER.decode(data);
      const bu = txt.match(/^\s*book_url\s*=\s*["'](https?:\/\/[^"']+)["']/m);
      if (bu && !bookUrl) bookUrl = bu[1].replace(/\/+$/, '');
    }
  }

  return {
    bookUrl: bookUrl || homepage || '',
    homepage,
    source,
  };
}

function lookupLang(key, primaryTable, fallbackTable) {
  if (!key || typeof key !== 'string') return '';
  if (primaryTable && Object.prototype.hasOwnProperty.call(primaryTable, key)) {
    const v = primaryTable[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  if (fallbackTable && Object.prototype.hasOwnProperty.call(fallbackTable, key)) {
    const v = fallbackTable[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  if (/^[a-z0-9_]+(?:\.[a-z0-9_/-]+){2,}$/i.test(key.trim())) return '';
  return key;
}

function truncateExcerpt(text, maxLen = 360) {
  const s = (text || '').trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen).replace(/[，。；、,;\s]+$/, '') + '…';
}

function normalizeEntryId(relPath) {
  return relPath.replace(/\.json$/i, '').replace(/\\/g, '/');
}

function normalizeCatId(catRaw) {
  if (!catRaw || typeof catRaw !== 'string') return '';
  const cleaned = catRaw.includes(':') ? catRaw.split(':').slice(1).join(':') : catRaw;
  return cleaned || catRaw;
}

function isPatternPage(page) {
  if (!page || typeof page !== 'object') return false;
  if (typeof page.op_id === 'string' && page.op_id.trim()) return true;
  const t = String(page.type || '').toLowerCase();
  return t.endsWith(':pattern') || t.endsWith(':manual_pattern') || t.endsWith(':manual_pattern_nosig');
}

// 主章节优先级（保证 abs / add 等多态图案优先归入 math 等主章而非 lists / logic / sets）
const ENTRY_PRIORITY = [
  'patterns/basics',
  'patterns/math',
  'patterns/stackmanip',
  'patterns/consts',
  'patterns/spells',
  'patterns/great_spells',
  'patterns/meta',
  'patterns/readwrite',
];

function entryPriorityScore(entryId) {
  const idx = ENTRY_PRIORITY.indexOf(entryId);
  if (idx >= 0) return idx;
  if (entryId === 'patterns/lists' || entryId === 'patterns/logic' || entryId === 'patterns/sets') return 80;
  if (entryId.startsWith('patterns/')) return 40;
  return 60;
}

/**
 * 合并同一 opId 的多个重载条目：
 * - 单重载：直接返回 `{ title, text }`
 * - 多重载：主重载决定 `title`，正文中按 `[args] text` 清晰列出全部重载
 */
function mergeOverloads(opId, rawOverloads, targetLangs) {
  const overloads = [...rawOverloads].sort(
    (a, b) => entryPriorityScore(a.entryId) - entryPriorityScore(b.entryId)
      || a.entryId.localeCompare(b.entryId),
  );
  const primary = overloads[0];
  const desc = {};

  for (const lang of targetLangs) {
    const items = [];
    const seenTexts = new Set();
    for (const ov of overloads) {
      const d = ov.desc[lang];
      if (!d) continue;
      const text = cleanPatchouliText(d.text || '');
      const title = cleanPatchouliText(d.title || '');
      const sig = `${ov.args || ''}|${text}`;
      if (!text && !title) continue;
      if (text && seenTexts.has(sig)) continue;
      if (text) seenTexts.add(sig);
      items.push({ args: ov.args || '', title, text });
    }
    if (!items.length) continue;
    const primaryTitle = items[0].title || '';
    if (items.length === 1) {
      desc[lang] = { title: primaryTitle, text: items[0].text };
    } else {
      const combinedText = items
        .map((it) => {
          if (it.args && it.text) return `[${it.args}] ${it.text}`;
          if (it.text) return it.text;
          return it.args ? `[${it.args}]` : '';
        })
        .filter(Boolean)
        .join('\n');
      desc[lang] = { title: primaryTitle, text: combinedText };
    }
  }

  return {
    opId,
    ns: primary.ns,
    entryId: primary.entryId,
    category: primary.category,
    anchor: primary.anchor,
    args: primary.args || overloads.find((o) => o.args)?.args || '',
    desc,
  };
}

/**
 * 解析 wheel / JAR 内的全部 Patchouli 书籍数据（分类、图案页、非图案手册条目）。
 */
export function extractPatchouliBook(zip, langs, pkg, modid, targetLangs = ['zh_cn', 'en_us']) {
  const patternOverloads = new Map(); // opId -> Overload[]
  const bookEntries = [];

  const categoryNameKeys = new Map();
  const entryFiles = [];

  for (const [name, raw] of zip) {
    const cm = name.match(/(?:assets|data)\/([^/]+)\/patchouli_books\/([^/]+)\/([^/]+)\/categories\/(.+\.json)$/i);
    if (cm) {
      const [, ns, , langDir, rel] = cm;
      if (langDir !== 'en_us') continue;
      try {
        const obj = JSON.parse(TEXT_DECODER.decode(raw));
        const catId = normalizeEntryId(rel);
        if (obj?.name) categoryNameKeys.set(`${ns}:${catId}`, obj.name);
      } catch { /* ignore */ }
      continue;
    }

    const em = name.match(/(?:assets|data)\/([^/]+)\/patchouli_books\/([^/]+)\/([^/]+)\/entries\/(.+\.json)$/i);
    if (em) {
      const [, ns, book, langDir, rel] = em;
      if (langDir !== 'en_us') continue;
      try {
        const obj = JSON.parse(TEXT_DECODER.decode(raw));
        entryFiles.push({ ns, book, entryId: normalizeEntryId(rel), data: obj });
      } catch { /* ignore */ }
    }
  }

  for (const ef of entryFiles) {
    const { ns, entryId, data } = ef;
    const catShort = normalizeCatId(data.category);
    const catKey = data.category?.includes(':') ? data.category : `${ns}:${catShort}`;
    const catNameKey = categoryNameKeys.get(catKey) || '';

    const titles = {};
    const categoryName = {};
    const excerpt = {};
    const pages = Array.isArray(data.pages) ? data.pages : [];
    let hasPatternPage = false;

    for (const lang of targetLangs) {
      const table = langs[lang] || {};
      const fallback = lang === 'en_us' ? {} : (langs.en_us || {});
      const t = cleanPatchouliText(lookupLang(data.name, table, lang === 'zh_cn' ? {} : fallback));
      if (t) titles[lang] = t;
      if (catNameKey) {
        const cn = cleanPatchouliText(lookupLang(catNameKey, table, lang === 'zh_cn' ? {} : fallback));
        if (cn) categoryName[lang] = cn;
      }

      const textChunks = [];
      for (const page of pages) {
        if (!page || typeof page !== 'object') continue;
        if (isPatternPage(page)) hasPatternPage = true;
        if (page.title) {
          const pt = cleanPatchouliText(lookupLang(page.title, table, {}));
          if (pt) textChunks.push(pt);
        }
        if (page.text) {
          const px = cleanPatchouliText(lookupLang(page.text, table, {}));
          if (px) textChunks.push(px);
        }
        if (textChunks.join('\n').length >= 420) break;
      }
      const joined = textChunks.join('\n').trim();
      if (joined) excerpt[lang] = truncateExcerpt(joined, 360);
    }

    bookEntries.push({
      id: `${modid || ns}:${entryId}`,
      ns,
      entryId,
      modid,
      pkg,
      category: catShort,
      categoryName,
      isPatternEntry: hasPatternPage || entryId.startsWith('patterns/'),
      titles,
      excerpt,
      anchor: entryId,
      bookUrl: '',
    });

    for (const page of pages) {
      if (!isPatternPage(page)) continue;
      const opId = String(page.op_id || '').trim();
      if (!opId) continue;
      const anchor = String(page.anchor || opId).trim();
      const inp = typeof page.input === 'string' ? page.input.trim() : '';
      const out = typeof page.output === 'string' ? page.output.trim() : '';
      const argsSummary = (inp || out) ? `${inp || '∅'} → ${out || '∅'}` : '';

      const desc = {};
      for (const lang of targetLangs) {
        const table = langs[lang] || {};
        const fallback = lang === 'en_us' ? {} : (langs.en_us || {});
        const rawText = page.text ? lookupLang(page.text, table, {}) : '';
        const text = cleanPatchouliText(rawText);
        const actionName = lookupLang(`hexcasting.action.${opId}`, table, {})
          || lookupLang(`hexcasting.action.book.${opId}`, table, {})
          || (page.header ? cleanPatchouliText(lookupLang(page.header, table, {})) : '')
          || '';
        const titleBase = actionName || (page.title ? cleanPatchouliText(lookupLang(page.title, table, fallback)) : '');
        const title = titleBase && argsSummary ? `${titleBase} (${argsSummary})` : (titleBase || argsSummary);
        if (title || text) {
          desc[lang] = { title, text };
        }
      }

      const ov = {
        opId,
        ns,
        entryId,
        category: catShort || entryId.replace(/^patterns\//, ''),
        anchor,
        args: argsSummary,
        desc,
      };
      const list = patternOverloads.get(opId);
      if (list) list.push(ov);
      else patternOverloads.set(opId, [ov]);
    }
  }

  const patternInfos = new Map();
  for (const [opId, list] of patternOverloads) {
    patternInfos.set(opId, mergeOverloads(opId, list, targetLangs));
  }

  return { patternInfos, bookEntries };
}
