// @hexcasting-cn/book-scraper — HTML 网页书兜底解析（图案锚点 + 非图案章节）

function cleanText(s) {
  return String(s ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePatternAnchor(anchor) {
  let raw = anchor;
  try { raw = decodeURIComponent(anchor); } catch { /* 保持原文 */ }
  const at = raw.indexOf('@');
  if (at >= 0) {
    const entryId = raw.slice(0, at);
    const category = entryId.startsWith('patterns/')
      ? entryId.slice('patterns/'.length)
      : (entryId.split('/')[0] || '');
    const after = raw.slice(at + 1);
    const colon = after.indexOf(':');
    if (colon < 0) return null;
    const ns = after.slice(0, colon);
    const id = after.slice(colon + 1);
    if (!ns || !id) return null;
    return { category, ns, id, entryId, anchor: `${ns}:${id}` };
  }
  const parts = raw.split('/');
  if (parts.length < 3) return null;
  return { category: parts[1], ns: null, id: parts.slice(2).join('/'), entryId: `patterns/${parts[1]}`, anchor: parts.slice(2).join('/') };
}

function extractTitle(slice) {
  const m = slice.match(/class="pattern-title"[^>]*>([\s\S]*?)<\/h4>/);
  if (m) return cleanText(m[1]);
  const m2 = slice.match(/class="entry-title[^"]*"[^>]*>([\s\S]*?)<\/h3>/);
  return m2 ? cleanText(m2[1]) : '';
}

function extractText(slice) {
  const paras = [];
  const pRe = /<p[^>]*>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = pRe.exec(slice)) !== null) {
    const t = cleanText(m[1]);
    if (!t) continue;
    if (/渲染方式|配色|浏览器不支持|不支持的浏览器|可视化/.test(t)) continue;
    if (t.length < 2) continue;
    paras.push(t);
  }
  return paras.join('\n');
}

export function extractPatternEntries(html, known) {
  const regs = known?.regs ?? new Set();
  const ids = known?.ids ?? new Set();
  const out = new Map();
  const anchorRe = /<div\b[^>]*\bid="((?:patterns\/[^"]+|[^"]+@[^"]+))"[^>]*>/g;
  const anchors = [];
  let m;
  while ((m = anchorRe.exec(html)) !== null) {
    anchors.push({ anchor: m[1], index: m.index });
  }
  for (let i = 0; i < anchors.length; i++) {
    const { anchor, index } = anchors[i];
    const end = i + 1 < anchors.length ? anchors[i + 1].index : html.length;
    const slice = html.slice(index, end);

    const parsed = parsePatternAnchor(anchor);
    if (!parsed) continue;
    const isKnown = parsed.ns ? regs.has(`${parsed.ns}:${parsed.id}`) : ids.has(parsed.id);
    if (!isKnown) continue;

    const title = extractTitle(slice);
    const text = extractText(slice);
    const entry = {
      key: parsed.ns ? `${parsed.ns}:${parsed.id}` : parsed.id,
      ns: parsed.ns,
      id: parsed.id,
      category: parsed.category,
      entryId: parsed.entryId,
      anchor: parsed.anchor,
      title,
      text,
    };
    const prev = out.get(entry.key);
    if (prev && (prev.text?.length || 0) >= (text?.length || 0) && (prev.title || !title)) continue;
    out.set(entry.key, entry);
  }
  return out;
}

/** 从 hexdoc 网页书 HTML 兜底提取非图案章节条目（兼容 class/id 属性任意顺序） */
export function extractGeneralEntriesFromHtml(html, modid, pkg) {
  const out = [];
  const divRe = /<div\b[^>]*>/gi;
  const hits = [];
  let m;
  while ((m = divRe.exec(html)) !== null) {
    const tag = m[0];
    if (!/\bclass="[^"]*\bentry\b[^"]*"/i.test(tag)) continue;
    const idMatch = tag.match(/\bid="([^"@#]+)"/i);
    if (!idMatch) continue;
    hits.push({ entryId: idMatch[1], index: m.index });
  }
  for (let i = 0; i < hits.length; i++) {
    const { entryId, index } = hits[i];
    if (entryId.includes('@')) continue;
    const end = i + 1 < hits.length ? hits[i + 1].index : Math.min(html.length, index + 6000);
    const slice = html.slice(index, end);
    const title = extractTitle(slice);
    const text = extractText(slice);
    if (!title && !text) continue;
    const cat = entryId.includes('/') ? entryId.split('/')[0] : '';
    out.push({
      entryId,
      modid,
      pkg,
      category: cat,
      isPatternEntry: entryId.startsWith('patterns/') || slice.includes('class="pattern-title"'),
      title,
      excerpt: text.slice(0, 360),
    });
  }
  return out;
}
