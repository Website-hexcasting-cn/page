// @hexcasting-cn/book-scraper — 三层全量手册与图案抓取管线
// Layer 1: wheel/JAR 内原始 Patchouli JSON（图案页 + 非图案手册条目）+ METADATA/hexdoc.toml
// Layer 2: sitemap.json 真实版本化 URL 映射（生成精确 bookUrl / entryId / anchor）
// Layer 3: HexBug-data 签名/多语言合并与 HTML 网页书兜底
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pinyin } from 'pinyin-pro';
import { canonicalKey } from '@hexcasting-cn/hex-renderer';
import { parseZip } from './zipReader.js';
import { parseJsonLoose, flattenLangObject } from './jsonLoose.js';
import { cleanPatchouliText, extractWheelMetadata, extractPatchouliBook } from './patchouliParser.js';
import {
  CUSTOM_BOOK_ROOTS,
  pickLatestKey,
  resolveBookInfo,
  resolveBookBase,
  pickPreferredLangUrl,
  buildPatternBookUrl,
  buildEntryBookUrl,
} from './urlResolver.js';
import { extractPatternEntries, extractGeneralEntriesFromHtml } from './htmlFallback.js';

export const SCRAPER_SCHEMA_VERSION = 3;
export const USER_AGENT = 'hexcasting-cn-scraper/2.0';
export const PYPI_JSON_URL = (pkg) => `https://pypi.org/pypi/${pkg}/json`;

export const EXTRA_PACKAGES = [
  'hexdoc-miehex-revolution',
  'hexdoc-abadoned-greatwork',
  'hexdoc-almightly-staff',
  'hexdoc-miehex',
];

export const DIRECT_WHEEL_URLS = {
  'hexdoc-complexhex': 'https://github.com/kineticneticat/ComplexHex/raw/51cf2bbac7183cd6b4be360f205bd20d99d56952/docs/v/latest/0.1.x/dist/hexdoc_complexhex-0.1.6.1.0.dev0-py3-none-any.whl',
  'hexdoc-efhexs': 'https://github.com/miyucomics/efhexs/raw/4c3503aac60e7c0ab4b21b1aafddbb00a0ccfcb4/docs/v/latest/main/dist/hexdoc_efhexs-1.0.0.1.0.0-py3-none-any.whl',
  'hexdoc-ephemera': 'https://github.com/beholderface/Ephemera/raw/74e80eddd991059785eede8435981716480b69ae/docs/v/latest/1.20.1/dist/hexdoc_ephemera-0.3.0.1.0.dev0-py3-none-any.whl',
  'hexdoc-hextended': 'https://github.com/abilliontrillionstars/hextended-staves/raw/0e6e0a61b7f4d3e79761b216cfebc1141e19b30b/docs/v/latest/main/dist/hexdoc_hextended-2.0.1.1.0.dev0-py3-none-any.whl',
  'hexdoc-hexxyskies': 'https://github.com/TechTastic/HexxySkies/raw/8ff07da666f74a334264c449a42e4e237cc3da7a/docs/v/latest/master/dist/hexdoc_hexxyskies-2.0.2.2.0.dev0-py3-none-any.whl',
  'hexdoc-overevaluate': 'https://github.com/miyucomics/overevaluate/raw/6c92a93c51fd966cf3709468f0a126c746ae85ba/docs/v/latest/main/dist/hexdoc_overevaluate-1.0.0.1.0.0-py3-none-any.whl',
  'hexdoc-scryglass': 'https://github.com/miyucomics/scryglass/raw/2b414d0ba9e9c0770c8b13bb01a67398630a4690/docs/v/latest/main/dist/hexdoc_scryglass-1.0.0.1.0.0-py3-none-any.whl',
};

const BOOK_LANGS = ['zh_cn', 'en_us'];
const DIR_INDEX = { NORTH_EAST: 0, EAST: 1, SOUTH_EAST: 2, SOUTH_WEST: 3, WEST: 4, NORTH_WEST: 5 };
const CHAR_INDEX = { w: 0, e: 1, d: 2, s: 3, a: 4, q: 5 };
const TEXT_DECODER = new TextDecoder();

const regNameOf = (p) => (p.ns ? `${p.ns}:${p.id}` : p.id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchOpts = (timeoutMs = 45_000) => ({
  headers: { 'User-Agent': USER_AGENT },
  signal: AbortSignal.timeout(timeoutMs),
});

function versionFromWheelUrl(url) {
  const m = String(url).match(/-([0-9][^/-]*)-py\d/i);
  return m ? m[1] : 'direct';
}

function toStartDir(p) {
  if (typeof p.startdir === 'string') return DIR_INDEX[p.startdir.toUpperCase()] ?? 0;
  const v = p.start_dir ?? p.startDir ?? 0;
  return typeof v === 'number' ? ((v % 6) + 6) % 6 : 0;
}

function toAngles(p) {
  if (Array.isArray(p.angles)) return p.angles.map((a) => ((Number(a) % 6) + 6) % 6);
  if (typeof p.signature === 'string') {
    return [...p.signature].map((c) => CHAR_INDEX[c.toLowerCase()]).filter((v) => v !== undefined);
  }
  return [];
}

function findPatternsEntry(zip, modpostfix) {
  const prefix = `hexdoc_${modpostfix}/`;
  let fallback = null;
  for (const name of zip.keys()) {
    if (!name.endsWith('.patterns.hexdoc.json')) continue;
    if (name.startsWith(prefix)) return name;
    if (!fallback) fallback = name;
  }
  return fallback;
}

function loadLangFiles(zip) {
  const langs = {};
  const flatten = {};
  for (const [name, data] of zip) {
    const m = name.match(/assets\/([^/]+)\/lang\/([^/]+)\.json5?$/);
    if (!m) continue;
    const base = m[2].replace(/\.json5?$/, '');
    const isFlatten = base.endsWith('.flatten');
    const lang = isFlatten ? base.slice(0, -'.flatten'.length) : base;
    if (!lang) continue;
    let parsed;
    try {
      parsed = parseJsonLoose(TEXT_DECODER.decode(data));
    } catch {
      continue;
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const flat = isFlatten ? flattenLangObject(parsed) : parsed;
      if (isFlatten) flatten[lang] = Object.assign(flatten[lang] || {}, flat);
      else langs[lang] = Object.assign(langs[lang] || {}, flat);
    }
  }
  for (const [lang, table] of Object.entries(flatten)) {
    if (!langs[lang]) langs[lang] = table;
    else {
      for (const [k, v] of Object.entries(table)) {
        if (!(k in langs[lang])) langs[lang][k] = v;
      }
    }
  }
  return langs;
}

function resolveName(pattern, langs) {
  const names = {};
  const keys = [];
  if (pattern.rawId) {
    keys.push(`hexcasting.action.${pattern.rawId}`);
    keys.push(`hexcasting.action.book.${pattern.rawId}`);
  }
  keys.push(`hexcasting.action.${pattern.id}`);
  keys.push(`hexcasting.action.book.${pattern.id}`);
  if (typeof pattern.display_name === 'string') keys.push(pattern.display_name);
  for (const [lang, table] of Object.entries(langs)) {
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(table, key)) {
        const v = table[key];
        if (typeof v === 'string' && v) {
          names[lang] = v;
          break;
        }
      }
    }
  }
  return names;
}

function pickWheelFile(files) {
  const wheels = (files || []).filter((f) => f.packagetype === 'bdist_wheel' && !f.yanked);
  wheels.sort((a, b) => {
    const prefer = (f) => (String(f.filename || '').includes('py3-none-any') ? 1 : 0);
    if (prefer(a) !== prefer(b)) return prefer(b) - prefer(a);
    return String(b.upload_time_iso_8601 || '').localeCompare(String(a.upload_time_iso_8601 || ''));
  });
  return wheels[0] ?? null;
}

function listWheelReleases(info) {
  const rows = [];
  for (const [version, files] of Object.entries(info.releases || {})) {
    const wheel = pickWheelFile(files);
    if (!wheel?.url) continue;
    rows.push({ version, url: wheel.url, uploaded: wheel.upload_time_iso_8601 || wheel.upload_time || '' });
  }
  rows.sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
  return rows;
}

async function fetchPyPIJson(pkg) {
  const res = await fetch(PYPI_JSON_URL(pkg), fetchOpts());
  if (!res.ok) throw new Error(`HTTP ${res.status} ${pkg}`);
  return res.json();
}

async function fetchBuffer(url) {
  const res = await fetch(url, fetchOpts(60_000));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.arrayBuffer();
}

async function fetchText(url) {
  const res = await fetch(url, fetchOpts(90_000));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

async function mapPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** 从单个 wheel 提取：图案 + METADATA bookUrl + 原始 Patchouli 条目与图案页说明 */
export function extractPackageFromWheel(bytes, pkg) {
  const postfix = pkg.slice('hexdoc-'.length);
  const modpostfix = postfix.replace(/-/g, '_');
  const zip = parseZip(bytes);
  const patternsEntry = findPatternsEntry(zip, modpostfix);
  if (!patternsEntry) throw new Error(`patterns.hexdoc.json not found in ${pkg}`);

  const patternsData = JSON.parse(TEXT_DECODER.decode(zip.get(patternsEntry)));
  const rawPatterns = patternsData.patterns || [];
  const langs = loadLangFiles(zip);
  const wheelMeta = extractWheelMetadata(zip);
  const patchouli = extractPatchouliBook(zip, langs, pkg, modpostfix, BOOK_LANGS);

  const patterns = rawPatterns
    .map((p) => {
      const rawId = String(p.id ?? '');
      const nsMatch = rawId.match(/^([a-z0-9_]+):/);
      const ns = nsMatch ? nsMatch[1] : null;
      const id = rawId.replace(/^[a-z0-9_]+:/i, '');
      const row = {
        id,
        ns,
        modid: modpostfix,
        pkg,
        startDir: toStartDir(p),
        angles: toAngles(p),
        names: resolveName({ id, rawId, display_name: p.display_name }, langs),
        is_per_world: Boolean(p.is_per_world),
      };
      if (p.args != null) row.args = p.args;

      const pInfo = patchouli.patternInfos.get(rawId) || patchouli.patternInfos.get(id);
      if (pInfo) {
        if (pInfo.category) row.category = pInfo.category;
        if (pInfo.entryId) row.entryId = pInfo.entryId;
        if (pInfo.anchor) row.anchor = pInfo.anchor;
        if (!row.args && pInfo.args) row.args = pInfo.args;
        if (Object.keys(pInfo.desc).length > 0) row.desc = pInfo.desc;
      }
      return row;
    })
    .filter((p) => p.id);

  return {
    patterns,
    modid: modpostfix,
    wheelBookUrl: wheelMeta.bookUrl,
    bookEntries: patchouli.bookEntries,
    patchouliPatternInfos: patchouli.patternInfos,
  };
}

function enrichRecord(p) {
  const out = { ...p };
  if (!out.canonicalKey) {
    out.canonicalKey = canonicalKey(out.startDir, out.angles);
  }
  if (out.names?.zh_cn && !out.pinyin) {
    const zh = out.names.zh_cn;
    out.pinyin = pinyin(zh, { toneType: 'none', type: 'array' }).join(' ');
    out.pinyinInitials = pinyin(zh, { pattern: 'first', toneType: 'none' }).replace(/\s/g, '').toLowerCase();
  }
  if (out.pinyin === undefined) out.pinyin = '';
  if (out.pinyinInitials === undefined) out.pinyinInitials = '';
  return out;
}

async function fetchLatestPackageWheel(pkg) {
  if (DIRECT_WHEEL_URLS[pkg]) {
    const url = DIRECT_WHEEL_URLS[pkg];
    const bytes = await fetchBuffer(url);
    return { ...extractPackageFromWheel(bytes, pkg), version: versionFromWheelUrl(url) };
  }
  const info = await fetchPyPIJson(pkg);
  const releases = listWheelReleases(info);
  if (!releases.length) throw new Error(`no wheel for ${pkg}`);
  let lastErr = null;
  for (const rel of releases.slice(0, 6)) {
    try {
      const bytes = await fetchBuffer(rel.url);
      return { ...extractPackageFromWheel(bytes, pkg), version: rel.version };
    } catch (e) {
      lastErr = e;
      if (!String(e.message).includes('patterns.hexdoc.json')) throw e;
    }
  }
  throw lastErr ?? new Error(`${pkg}: 无可用图案表`);
}

/** 从真实 hexdoc 网页 HTML 提取全部锚点 ID（原始 + URL 解码）与 opId -> 精确锚点映射 */
function extractLiveAnchors(html) {
  const allIds = new Set();
  const byOpId = new Map();
  const re = /\bid="([^"]+)"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[1];
    allIds.add(raw);
    let dec = raw;
    try { dec = decodeURIComponent(raw); } catch { /* ignore */ }
    allIds.add(dec);
    const at = dec.indexOf('@');
    if (at >= 0) {
      const opId = dec.slice(at + 1).trim();
      if (opId && !byOpId.has(opId)) {
        byOpId.set(opId, dec);
      }
      const colon = opId.indexOf(':');
      if (colon >= 0) {
        const shortId = opId.slice(colon + 1);
        if (shortId && !byOpId.has(shortId)) byOpId.set(shortId, dec);
      }
    }
  }
  return { allIds, byOpId };
}

/**
 * 运行完整三层抓取管线，写出 patterns.json / book-entries.json / packages.json / meta.json
 */
export async function runScraper({ outDir, ifMissing = false, booksOnly = false, pkgFilter = null, concurrency = 5 } = {}) {
  const patternsPath = join(outDir, 'patterns.json');
  const bookEntriesPath = join(outDir, 'book-entries.json');
  const packagesPath = join(outDir, 'packages.json');
  const metaPath = join(outDir, 'meta.json');

  if (ifMissing && existsSync(patternsPath) && existsSync(bookEntriesPath)) {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    console.log(`[book-scraper] 已有数据（${meta.updatedAt}，${meta.total} 图案 / ${meta.bookEntries ?? 0} 手册条目），跳过`);
    return meta;
  }

  const prevPatterns = existsSync(patternsPath) ? JSON.parse(readFileSync(patternsPath, 'utf8')) : [];
  const prevPackages = existsSync(packagesPath) ? JSON.parse(readFileSync(packagesPath, 'utf8')) : [];
  const prevBookEntries = existsSync(bookEntriesPath) ? JSON.parse(readFileSync(bookEntriesPath, 'utf8')) : [];
  const prevByReg = new Map(prevPatterns.map((p) => [regNameOf(p), p]));

  console.log('[book-scraper] 拉取 HexBug-data 依赖清单…');
  let allDeps = [];
  if (booksOnly && prevPackages.length) {
    allDeps = [...new Set(prevPackages.map((r) => r.pkg).filter(Boolean))];
  } else {
    const mainInfo = await fetchPyPIJson('HexBug-data');
    console.log(`  HexBug-data v${mainInfo.info?.version}`);
    const hexDeps = (mainInfo.info?.requires_dist || [])
      .map((r) => r.match(/^\s*([A-Za-z0-9._-]+)/)?.[1]?.toLowerCase())
      .filter((n) => n && n.startsWith('hexdoc-'));
    allDeps = [...new Set([...hexDeps, ...EXTRA_PACKAGES, ...Object.keys(DIRECT_WHEEL_URLS)])];
  }
  const targetDeps = pkgFilter ? allDeps.filter((d) => pkgFilter.has(d)) : allDeps;
  console.log(`  待处理包数：${targetDeps.length}（并发=${concurrency}）`);

  const pkgResults = await mapPool(targetDeps, concurrency, async (pkg) => {
    try {
      const data = await fetchLatestPackageWheel(pkg);
      const bookInfo = await resolveBookInfo(pkg, data.wheelBookUrl, fetchOpts(20_000));
      const pref = bookInfo ? pickPreferredLangUrl(bookInfo, 'zh_cn') : null;
      console.log(`  ✓ ${pkg} v${data.version}: ${data.patterns.length} 图案, ${data.bookEntries.length} 条目${pref ? ` (${pref.url})` : ' (无 hexdoc sitemap)'}`);
      return { ok: true, pkg, bookInfo, ...data };
    } catch (e) {
      console.warn(`  ⚠ ${pkg} 拉取失败，保留历史记录：${e.message}`);
      return {
        ok: false,
        pkg,
        error: String(e.message),
        patterns: prevPatterns.filter((p) => p.pkg === pkg),
        bookEntries: prevBookEntries.filter((b) => b.pkg === pkg),
      };
    }
  });

  const packages = [];
  const allPatterns = [];
  const allBookEntries = [];
  const bookInfoByPkg = new Map();

  for (const res of pkgResults) {
    if (res.ok) {
      const bookBase = res.bookInfo?.base || '';
      packages.push({
        pkg: res.pkg,
        version: res.version,
        count: res.patterns.length,
        modid: res.modid,
        bookBase,
        bookLangs: res.bookInfo?.langs || [],
      });
      if (res.bookInfo) bookInfoByPkg.set(res.pkg, res.bookInfo);
      for (const p of res.patterns) {
        const reg = regNameOf(p);
        const prev = prevByReg.get(reg);
        // 优先采用本次全新解析的 Patchouli desc，仅在缺失时用清洗后的历史 desc 兜底
        if (prev?.desc) {
          if (!p.desc) p.desc = {};
          for (const [l, d] of Object.entries(prev.desc)) {
            if (!p.desc[l] || (!p.desc[l].text && d?.text)) {
              p.desc[l] = {
                title: cleanPatchouliText(d?.title || ''),
                text: cleanPatchouliText(d?.text || ''),
              };
            }
          }
          if (!Object.keys(p.desc).length) delete p.desc;
        }
        if (!p.category && prev?.category) p.category = prev.category;
        if (!p.entryId && prev?.entryId) p.entryId = prev.entryId;
        if (!p.anchor && prev?.anchor) p.anchor = prev.anchor;
        // bookUrl 一律在下方通过实时 HTML 锚点校验后写入，避免死链
        p.bookUrl = '';
        allPatterns.push(p);
      }
      for (const entry of res.bookEntries) {
        entry.bookUrl = '';
        allBookEntries.push(entry);
      }
    } else {
      const prevMeta = prevPackages.find((x) => x.pkg === res.pkg);
      packages.push(prevMeta || { pkg: res.pkg, version: 'error', count: res.patterns.length, error: res.error });
      for (const p of res.patterns) {
        if (p.desc) {
          const cleaned = {};
          for (const [l, d] of Object.entries(p.desc)) {
            cleaned[l] = {
              title: cleanPatchouliText(d?.title || ''),
              text: cleanPatchouliText(d?.text || ''),
            };
          }
          allPatterns.push({ ...p, desc: cleaned });
        } else {
          allPatterns.push(p);
        }
      }
      for (const b of res.bookEntries) {
        allBookEntries.push({
          ...b,
          titles: Object.fromEntries(Object.entries(b.titles || {}).map(([l, v]) => [l, cleanPatchouliText(v)])),
          excerpt: Object.fromEntries(Object.entries(b.excerpt || {}).map(([l, v]) => [l, cleanPatchouliText(v)])),
        });
      }
    }
  }

  // 如果指定了 --pkgs 过滤，保留其他包的已有数据
  if (pkgFilter) {
    for (const p of prevPatterns) {
      if (!pkgFilter.has(p.pkg)) allPatterns.push(p);
    }
    for (const b of prevBookEntries) {
      if (!pkgFilter.has(b.pkg)) allBookEntries.push(b);
    }
  }

  // 实时校验每个已发布 hexdoc 站点的 HTML 锚点，并复用 HTML 补全缺失说明
  const known = {
    regs: new Set(allPatterns.map(regNameOf)),
    ids: new Set(allPatterns.map((p) => p.id)),
  };
  let verifiedBookSites = 0;
  let verifiedBookUrls = 0;
  let verifiedBookEntries = 0;

  if (bookInfoByPkg.size) {
    console.log(`[book-scraper] 实时校验 ${bookInfoByPkg.size} 本 hexdoc 网页书的锚点与说明…`);
    await mapPool([...bookInfoByPkg.entries()], 6, async ([pkg, bookInfo]) => {
      const pref = pickPreferredLangUrl(bookInfo, 'zh_cn');
      if (!pref) return;
      const modid = pkg.slice('hexdoc-'.length).replace(/-/g, '_');

      let html = '';
      try {
        html = await fetchText(pref.url.endsWith('/') ? pref.url : `${pref.url}/`);
      } catch (e) {
        console.warn(`  ⚠ ${pkg} 校验页抓失败 (${pref.url}): ${e.message}`);
        return;
      }

      verifiedBookSites++;
      const { allIds, byOpId } = extractLiveAnchors(html);

      // 1. 精确校验每个图案的 bookUrl（绝不写不存在的锚点）
      for (const p of allPatterns) {
        if (p.pkg !== pkg) continue;
        const reg = regNameOf(p);
        let matchedAnchor = '';
        if (p.entryId && p.anchor && allIds.has(`${p.entryId}@${p.anchor}`)) {
          matchedAnchor = `${p.entryId}@${p.anchor}`;
        } else if (byOpId.has(reg)) {
          matchedAnchor = byOpId.get(reg);
        } else if (p.id && byOpId.has(p.id)) {
          matchedAnchor = byOpId.get(p.id);
        } else if (p.entryId && allIds.has(p.entryId)) {
          matchedAnchor = p.entryId;
        }
        if (matchedAnchor) {
          p.bookUrl = buildPatternBookUrl(pref.url, matchedAnchor);
          const at = matchedAnchor.indexOf('@');
          if (at >= 0) {
            p.entryId = matchedAnchor.slice(0, at);
            p.anchor = matchedAnchor.slice(at + 1);
          } else {
            p.entryId = matchedAnchor;
          }
          verifiedBookUrls++;
        } else {
          p.bookUrl = '';
        }
      }

      // 2. 精确校验每个手册章节条目的 bookUrl
      for (const entry of allBookEntries) {
        if (entry.pkg !== pkg) continue;
        if (entry.entryId && allIds.has(entry.entryId)) {
          entry.bookUrl = buildEntryBookUrl(pref.url, entry.entryId);
          verifiedBookEntries++;
        } else {
          entry.bookUrl = '';
        }
      }

      // 3. 复用已抓取 HTML 补全缺失的图案说明与章节（以及缺失的 en_us）
      const applyHtmlFallback = (pageHtml, lang, pageUrl) => {
        const patEntries = extractPatternEntries(pageHtml, known);
        let patHits = 0;
        for (const e of patEntries.values()) {
          const pat = e.ns
            ? allPatterns.find((p) => regNameOf(p) === `${e.ns}:${e.id}`)
            : allPatterns.find((p) => p.pkg === pkg && p.id === e.id);
          if (!pat) continue;
          if (!pat.category && e.category) pat.category = e.category;
          if (!pat.bookUrl && e.entryId && e.anchor) {
            const candidate = `${e.entryId}@${e.anchor}`;
            pat.bookUrl = buildPatternBookUrl(pageUrl, candidate);
            pat.entryId = e.entryId;
            pat.anchor = e.anchor;
            verifiedBookUrls++;
          }
          if ((e.title || e.text) && !pat.desc?.[lang]?.text) {
            if (!pat.desc) pat.desc = {};
            pat.desc[lang] = {
              title: cleanPatchouliText(e.title || pat.desc[lang]?.title || ''),
              text: cleanPatchouliText(e.text || pat.desc[lang]?.text || ''),
            };
            patHits++;
          }
        }
        const genEntries = extractGeneralEntriesFromHtml(pageHtml, modid, pkg);
        let genHits = 0;
        for (const g of genEntries) {
          const gid = `${modid}:${g.entryId}`;
          const existing = allBookEntries.find((b) => b.id === gid || (b.pkg === pkg && b.entryId === g.entryId));
          if (existing) {
            if (g.title && !existing.titles[lang]) existing.titles[lang] = g.title;
            if (g.excerpt && !existing.excerpt[lang]) existing.excerpt[lang] = g.excerpt;
            if (!existing.bookUrl && g.entryId) {
              existing.bookUrl = buildEntryBookUrl(pageUrl, g.entryId);
              verifiedBookEntries++;
            }
          } else {
            allBookEntries.push({
              id: gid,
              ns: modid,
              entryId: g.entryId,
              modid,
              pkg,
              category: g.category,
              categoryName: {},
              isPatternEntry: g.isPatternEntry,
              titles: g.title ? { [lang]: g.title } : {},
              excerpt: g.excerpt ? { [lang]: g.excerpt } : {},
              anchor: g.entryId,
              bookUrl: buildEntryBookUrl(pageUrl, g.entryId),
            });
            verifiedBookEntries++;
            genHits++;
          }
        }
        if (patHits > 0 || genHits > 0) {
          console.log(`  ✓ ${pkg} [${lang}] HTML 补缺: 图案+${patHits}, 章节+${genHits}`);
        }
      };

      applyHtmlFallback(html, pref.lang, pref.url);

      // 若首选是中文且仍有缺英文说明的图案，且站点确实发布了 en_us，再补拉一次 en_us
      if (pref.lang !== 'en_us' && bookInfo.langUrls.en_us) {
        const needsEn = allPatterns.some((p) => p.pkg === pkg && !p.desc?.en_us?.text);
        if (needsEn) {
          try {
            const enUrl = bookInfo.langUrls.en_us;
            const enHtml = await fetchText(enUrl.endsWith('/') ? enUrl : `${enUrl}/`);
            applyHtmlFallback(enHtml, 'en_us', enUrl);
          } catch { /* ignore */ }
        }
      }
      await sleep(50);
    });
  }

  // 去重 & 排序 & 补 canonicalKey / pinyin
  const dedupPats = new Map();
  for (const p of allPatterns) {
    dedupPats.set(`${p.pkg}|${regNameOf(p)}`, enrichRecord(p));
  }
  const finalPatterns = [...dedupPats.values()].sort((a, b) => a.pkg.localeCompare(b.pkg) || a.id.localeCompare(b.id));

  const dedupBooks = new Map();
  for (const b of allBookEntries) {
    if (!b.id) continue;
    const prev = dedupBooks.get(b.id);
    if (!prev) {
      dedupBooks.set(b.id, b);
    } else {
      prev.titles = { ...prev.titles, ...b.titles };
      prev.excerpt = { ...prev.excerpt, ...b.excerpt };
      if (!prev.bookUrl && b.bookUrl) prev.bookUrl = b.bookUrl;
    }
  }
  const finalBooks = [...dedupBooks.values()].sort((a, b) => a.id.localeCompare(b.id));

  const allLangs = [...new Set(finalPatterns.flatMap((p) => Object.keys(p.names || {})))].sort();
  const withDesc = finalPatterns.filter((p) => p.desc && (p.desc.zh_cn?.text || p.desc.en_us?.text || p.desc.zh_cn?.title || p.desc.en_us?.title)).length;
  const withBookUrl = finalPatterns.filter((p) => Boolean(p.bookUrl)).length;

  const meta = {
    schemaVersion: SCRAPER_SCHEMA_VERSION,
    source: 'Patchouli wheel/JAR + live-verified hexdoc sitemap/anchors + HexBug-data',
    updatedAt: new Date().toISOString(),
    total: finalPatterns.length,
    packages: packages.length,
    langs: allLangs,
    withDesc,
    withBookUrl,
    verifiedBookSites,
    verifiedBookUrls: withBookUrl,
    verifiedBookEntries: finalBooks.filter((b) => Boolean(b.bookUrl)).length,
    books: new Set(finalPatterns.filter((p) => p.bookUrl || p.desc).map((p) => p.pkg)).size,
    bookEntries: finalBooks.length,
    nonPatternBookEntries: finalBooks.filter((b) => !b.isPatternEntry).length,
    skippedPackages: [],
  };

  mkdirSync(outDir, { recursive: true });
  writeFileSync(patternsPath, JSON.stringify(finalPatterns));
  writeFileSync(bookEntriesPath, JSON.stringify(finalBooks));
  if (!booksOnly && !pkgFilter) {
    writeFileSync(packagesPath, JSON.stringify(packages, null, 2));
  }
  writeFileSync(metaPath, JSON.stringify(meta, null, 2));

  console.log(`[book-scraper] 完成：${meta.total} 图案 / ${meta.packages} 包 / ${meta.withDesc} 有手册说明 / ${meta.withBookUrl} 有手册直链 / ${meta.bookEntries} 章节条目（其中非图案 ${meta.nonPatternBookEntries}）`);
  return meta;
}

export {
  cleanPatchouliText,
  extractWheelMetadata,
  extractPatchouliBook,
  CUSTOM_BOOK_ROOTS,
  pickLatestKey,
  resolveBookInfo,
  resolveBookBase,
  pickPreferredLangUrl,
  buildPatternBookUrl,
  buildEntryBookUrl,
  extractPatternEntries,
  extractGeneralEntriesFromHtml,
};
