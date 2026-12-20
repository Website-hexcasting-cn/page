// @hexcasting-cn/book-scraper — 真实 hexdoc sitemap.json 解析与 URL 校验
// 严格规则：仅接受 HTTP 200 且含有效 version / markers 的 /meta/sitemap.json，绝不回退至 Modrinth 等非手册页面

export const CUSTOM_BOOK_ROOTS = {
  'hexdoc-miehex-revolution': 'https://hexbook.xm1221.cn/miehex-revolution',
  'hexdoc-abadoned-greatwork': 'https://hexbook.xm1221.cn/abadoned-greatwork',
  'hexdoc-almightly-staff': 'https://hexbook.xm1221.cn/almightly-staff',
  'hexdoc-miehex': 'https://hexbook.xm1221.cn/miehex-for-bigpackage',
};

/** sitemap 里优先 1.20 系 latest，否则 latest/main，再否则任一 latest/，最后取任意有效版本条目。 */
export function pickLatestKey(keys, sitemap = null) {
  const validKeys = keys.filter((k) => {
    if (!sitemap) return true;
    const entry = sitemap[k];
    return entry && typeof entry === 'object' && (entry.markers || entry.defaultPath);
  });
  const latest = validKeys.filter((k) => k.startsWith('latest/'));
  return latest.find((k) => /1\.20/.test(k))
    || latest.find((k) => k === 'latest/main')
    || latest[0]
    || validKeys.find((k) => /1\.20/.test(k))
    || validKeys[0]
    || null;
}

function normalizeMarkerUrl(root, rawPath, versionKey, lang) {
  const cleanRoot = root.replace(/\/+$/, '');
  if (rawPath && /^https?:\/\//i.test(rawPath)) return rawPath.replace(/\/+$/, '');
  if (rawPath && rawPath.startsWith('/')) {
    // 若站点托管在子路径（如 github.io/HexIntent 或 hexbook.xm1221.cn/miehex-revolution），确保不丢失前缀
    try {
      const u = new URL(cleanRoot);
      const basePath = u.pathname.replace(/\/+$/, '');
      if (basePath && !rawPath.startsWith(basePath + '/') && rawPath !== basePath) {
        return `${u.origin}${basePath}${rawPath}`.replace(/\/+$/, '');
      }
      return `${u.origin}${rawPath}`.replace(/\/+$/, '');
    } catch {
      return `${cleanRoot}${rawPath}`.replace(/\/+$/, '');
    }
  }
  return `${cleanRoot}/v/${versionKey}/${lang}`;
}

/**
 * 解析并实时验证一本书的 hexdoc 站点信息（含 sitemap 实际发布的语言列表）。
 * 找不到真实 /meta/sitemap.json 时返回 null（绝不误用 Modrinth / GitHub 首页）。
 */
export async function resolveBookInfo(pkg, wheelBookUrl = '', fetchOpts = {}) {
  const slug = pkg.slice('hexdoc-'.length);
  const custom = CUSTOM_BOOK_ROOTS[pkg];
  const candidates = [];
  if (custom) candidates.push(custom);
  if (wheelBookUrl && /^https?:\/\//i.test(wheelBookUrl)) {
    const clean = wheelBookUrl.replace(/\/+$/, '');
    // 跳过明显的非 hexdoc 托管域名
    if (!/modrinth\.com|curseforge\.com|github\.com\/[^/]+\/[^/]+$/i.test(clean)) {
      candidates.push(clean);
    }
  }
  if (!custom) candidates.push(`https://${slug}.hexxy.media`);

  const uniqueRoots = [...new Set(candidates.map((u) => u.replace(/\/+$/, '')))];

  for (const root of uniqueRoots) {
    try {
      const res = await fetch(`${root}/meta/sitemap.json`, fetchOpts);
      if (!res.ok) continue;
      const sitemap = await res.json();
      if (!sitemap || typeof sitemap !== 'object' || Array.isArray(sitemap)) continue;
      const versionKey = pickLatestKey(Object.keys(sitemap), sitemap);
      if (!versionKey) continue;
      const entry = sitemap[versionKey];
      const markers = entry?.markers && typeof entry.markers === 'object' ? entry.markers : {};
      const langUrls = {};
      for (const [lang, meta] of Object.entries(markers)) {
        langUrls[lang] = normalizeMarkerUrl(root, meta?.path, versionKey, lang);
      }
      const defaultLang = entry?.defaultLang || (langUrls.en_us ? 'en_us' : Object.keys(langUrls)[0] || 'en_us');
      if (!Object.keys(langUrls).length && entry?.defaultPath) {
        langUrls[defaultLang] = normalizeMarkerUrl(root, entry.defaultPath, versionKey, defaultLang);
      }
      if (!Object.keys(langUrls).length) continue;
      return {
        root,
        versionKey,
        base: `${root}/v/${versionKey}`,
        defaultLang,
        langs: Object.keys(langUrls),
        langUrls,
      };
    } catch {
      /* 尝试下一个候选站点 */
    }
  }
  return null;
}

/** 兼容旧版导出 */
export async function resolveBookBase(pkg, wheelBookUrl = '', fetchOpts = {}) {
  const info = await resolveBookInfo(pkg, wheelBookUrl, fetchOpts);
  return info ? info.base : null;
}

/** 选择实际已发布的首选语言 URL（zh_cn > en_us > defaultLang > 首个） */
export function pickPreferredLangUrl(bookInfo, preferLang = 'zh_cn') {
  if (!bookInfo?.langUrls) return null;
  if (bookInfo.langUrls[preferLang]) return { lang: preferLang, url: bookInfo.langUrls[preferLang] };
  if (bookInfo.langUrls.zh_cn) return { lang: 'zh_cn', url: bookInfo.langUrls.zh_cn };
  if (bookInfo.langUrls.en_us) return { lang: 'en_us', url: bookInfo.langUrls.en_us };
  const dl = bookInfo.defaultLang;
  if (dl && bookInfo.langUrls[dl]) return { lang: dl, url: bookInfo.langUrls[dl] };
  const first = Object.keys(bookInfo.langUrls)[0];
  return first ? { lang: first, url: bookInfo.langUrls[first] } : null;
}

export function buildPatternBookUrl(langUrl, anchorId) {
  if (!langUrl || !anchorId) return '';
  return `${langUrl.replace(/\/+$/, '')}/#${String(anchorId).replace(/^#/, '')}`;
}

export function buildEntryBookUrl(langUrl, entryId) {
  if (!langUrl || !entryId) return '';
  return `${langUrl.replace(/\/+$/, '')}/#${String(entryId).replace(/^#/, '')}`;
}
