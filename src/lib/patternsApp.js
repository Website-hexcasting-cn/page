import { patternToSvg, drawZappyPattern } from './patternRender.js';
import { enrichPattern } from './patternEnrich.js';
import { getPatternPackages, fetchLatestPatternRelease } from './hexdocData.js';
import { buildPatternIndex, searchPatterns, matchByCanonicalPrefix } from './patternSearch.js';
import { getCachedWheel, putCachedWheel, mapPool } from './patternCache.js';
import { buildSignatureCollisions } from './patternKeys.js';
import { mountStaffBoard } from './staffBoard.js';

const HEX_DIR_NAMES = ['NORTH_EAST', 'EAST', 'SOUTH_EAST', 'SOUTH_WEST', 'WEST', 'NORTH_WEST'];
const ANGLE_CHARS = ['w', 'e', 'd', 's', 'a', 'q'];
const LANG_LABELS = {
  en_us: 'English', zh_cn: '简体中文', zh_tw: '繁體中文', ja_jp: '日本語', ko_kr: '한국어',
  ru_ru: 'Русский', de_de: 'Deutsch', fr_fr: 'Français', es_es: 'Español',
  pl_pl: 'Polski',
};

export function initPatternsPage(root = document) {
  const $ = (id) => root.getElementById(id);
  const searchEl = $('search');
  const langEl = $('lang');
  const modEl = $('mod-filter');
  const refreshBtn = $('refresh');
  const statusText = $('status-text');
  const refreshProgress = $('refresh-progress');
  const resultsEl = $('results');
  const detailEl = $('detail');
  const detailBody = $('detail-body');
  const filterPerWorld = $('filter-per-world');
  const filterDesc = $('filter-desc');
  const filterArgs = $('filter-args');
  const boardHost = $('staff-board');
  const renderModeEl = $('render-mode');

  let patterns = [];
  let mini = null;
  let sigCollisions = new Map();
  let meta = { updatedAt: '', packages: 0, langs: [], withDesc: 0 };
  let live = false;
  let lang = 'zh_cn';
  let selectedId = '';
  let boardKey = '';
  let zappyRaf = 0;
  const descByReg = new Map();

  const initial = new URLSearchParams(location.search);
  if (initial.get('q')) searchEl.value = initial.get('q');
  if (initial.get('lang')) lang = initial.get('lang');
  selectedId = initial.get('id') ?? '';
  const initialMod = initial.get('mod') ?? '';
  let appliedInitialMod = false;

  const regName = (p) => (p.ns ? `${p.ns}:${p.id}` : p.id);
  const langLabel = (l) => LANG_LABELS[l] ?? l;
  const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const displayName = (p) =>
    p.names[lang] ?? p.names.zh_cn ?? p.names.en_us ?? Object.values(p.names)[0] ?? p.id;
  const angleChar = (a) => ANGLE_CHARS[((a % 6) + 6) % 6] ?? '';
  const dirName = (p) => HEX_DIR_NAMES[((p.startDir % 6) + 6) % 6] ?? 'NORTH_EAST';
  const signature = (p) => p.angles.map(angleChar).join('');
  const signatureWrapped = (p) => `{${dirName(p)},${signature(p)}}`;
  const iotaPortable = (p) => `iota:pattern${signatureWrapped(p)}`;

  function filtersFromUi() {
    const f = { mod: modEl.value || undefined };
    const pw = filterPerWorld?.value;
    if (pw === 'yes') f.perWorld = true;
    if (pw === 'no') f.perWorld = false;
    const hd = filterDesc?.value;
    if (hd === 'yes') f.hasDesc = true;
    if (hd === 'no') f.hasDesc = false;
    const argsQ = filterArgs?.value?.trim();
    if (argsQ) f.argsIn = argsQ;
    return f;
  }

  function bookDesc(p) {
    if (!p.desc) return null;
    const order = [lang, 'zh_cn', 'en_us', ...Object.keys(p.desc)];
    for (const l of order) {
      const d = p.desc[l];
      if (d && (d.title || d.text)) return { ...d, lang: l };
    }
    return null;
  }

  function rememberStatic(list) {
    descByReg.clear();
    for (const p of list) {
      if (p.desc || p.category) descByReg.set(regName(p), { desc: p.desc, category: p.category });
    }
  }

  function applyStaticDesc(list) {
    for (const p of list) {
      const prev = descByReg.get(regName(p));
      if (!prev) continue;
      if (prev.desc) p.desc = prev.desc;
      if (prev.category) p.category = prev.category;
    }
  }

  function rebuildIndex() {
    mini = buildPatternIndex(patterns);
    sigCollisions = buildSignatureCollisions(patterns);
  }

  let suppressUrl = false;
  function writeUrl() {
    if (suppressUrl) return;
    const u = new URL(location.href);
    const set = (k, v) => { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); };
    set('q', searchEl.value.trim());
    set('mod', modEl.value);
    set('lang', lang);
    set('id', selectedId);
    const next = u.pathname + u.search;
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }

  const svgObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const slot = entry.target;
      const id = slot.dataset.patternId;
      const p = patterns.find((x) => regName(x) === id);
      if (!p || slot.dataset.rendered === '1') continue;
      slot.dataset.rendered = '1';
      slot.innerHTML = patternToSvg(p.startDir, p.angles, { size: 14, grid: false, theme: 'light' }).svg;
      svgObserver.unobserve(slot);
    }
  }, { rootMargin: '120px' });

  function afterData(source, opts = {}) {
    const prevLang = lang;
    langEl.innerHTML = meta.langs
      .map((l) => `<option value="${l}" ${l === prevLang ? 'selected' : ''}>${langLabel(l)}</option>`)
      .join('');
    if (meta.langs.includes(lang)) langEl.value = lang;
    else { lang = meta.langs.includes('zh_cn') ? 'zh_cn' : meta.langs[0] ?? 'en_us'; langEl.value = lang; }
    const mods = [...new Set(patterns.map((p) => p.modid))].sort();
    const prevMod = appliedInitialMod ? modEl.value : initialMod;
    appliedInitialMod = true;
    modEl.innerHTML = '<option value="">全部模组</option>' + mods
      .map((m) => `<option value="${m}" ${m === prevMod ? 'selected' : ''}>${m}</option>`)
      .join('');
    const descN = patterns.filter((p) => p.desc).length;
    if (!opts.skipStatus) {
      statusText.textContent = `${source}：${patterns.length.toLocaleString()} 个图案 · ${meta.packages} 个包 · ${meta.langs.length} 种语言` +
        (descN ? ` · ${descN.toLocaleString()} 个有手册介绍` : '') +
        (meta.schemaVersion ? ` · schema v${meta.schemaVersion}` : '') +
        ` · 更新于 ${new Date(meta.updatedAt).toLocaleString('zh-CN')}` +
        (live ? '（名称与签名为实时数据，手册介绍沿用站内静态数据；刷新页面恢复）' : '');
    }
    rebuildIndex();
    render();
    writeUrl();
  }

  async function loadStatic() {
    try {
      const [pats, m] = await Promise.all([
        fetch('/pattern-data/patterns.json').then((r) => r.json()),
        fetch('/pattern-data/meta.json').then((r) => r.json()),
      ]);
      patterns = pats.map((p) => enrichPattern(p));
      meta = m;
      live = false;
      rememberStatic(patterns);
      afterData('静态数据');
    } catch (e) {
      statusText.textContent = `静态数据加载失败：${e.message}`;
    }
  }

  async function refreshFromPyPI() {
    refreshBtn.disabled = true;
    try {
      const deps = await getPatternPackages();
      const prevByPkg = new Map();
      for (const p of patterns) {
        const list = prevByPkg.get(p.pkg);
        if (list) list.push(p);
        else prevByPkg.set(p.pkg, [p]);
      }
      const warnings = [];
      let done = 0;
      const total = deps.length;
      statusText.textContent = `从 PyPI 拉取最新版：0/${total}`;
      refreshProgress.hidden = false;

      const rows = await mapPool(deps, 3, async (dep) => {
        try {
          const cached = await getCachedWheel(dep);
          const { patterns: pats, version, skipped } = await fetchLatestPatternRelease(dep, async (url) => {
            if (cached?.buffer && cached.url === url) return cached.buffer;
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
            const buffer = await res.arrayBuffer();
            await putCachedWheel(dep, { url, buffer });
            return buffer;
          });
          return { dep, pats, version, skipped, error: null };
        } catch (e) {
          const prev = prevByPkg.get(dep);
          return { dep, pats: prev ?? [], version: 'error', skipped: null, error: e };
        } finally {
          done++;
          statusText.textContent = `从 PyPI 拉取最新版：${done}/${total}`;
        }
      });

      const all = [];
      for (const row of rows) {
        if (row.error) {
          if (row.pats?.length) all.push(...row.pats);
          warnings.push(`${row.dep}: ${row.error.message}`);
        } else {
          all.push(...row.pats);
          if (row.skipped?.length) warnings.push(`${row.dep}: 最新版 ${row.skipped[0]} 的 wheel 没有图案表，改用 ${row.version}`);
        }
      }
      all.sort((a, b) => a.pkg.localeCompare(b.pkg) || a.id.localeCompare(b.id));
      applyStaticDesc(all);
      patterns = all.map((p) => enrichPattern(p));
      meta = {
        schemaVersion: meta.schemaVersion ?? 2,
        updatedAt: new Date().toISOString(),
        total: all.length,
        packages: deps.length,
        langs: [...new Set(all.flatMap((p) => Object.keys(p.names)))].sort(),
        withDesc: all.filter((p) => p.desc).length,
      };
      live = true;
      refreshProgress.hidden = true;
      statusText.innerHTML = `已从 PyPI 实时刷新：${all.length.toLocaleString()} 个图案 / ${deps.length} 个包` +
        (warnings.length ? `（${warnings.length} 个包有问题：${escapeHtml(warnings.join('；'))}）` : '');
      afterData('实时数据', { skipStatus: true });
    } catch (e) {
      statusText.textContent = `刷新失败：${e.message}`;
      refreshProgress.hidden = true;
    } finally {
      refreshBtn.disabled = false;
    }
  }

  function currentResults() {
    if (boardKey) {
      return matchByCanonicalPrefix(patterns, boardKey).slice(0, 200);
    }
    return searchPatterns(mini, patterns, searchEl.value, filtersFromUi()).slice(0, 200);
  }

  function render() {
    svgObserver.disconnect();
    const q = searchEl.value.trim();
    const f = filtersFromUi();
    const hasFilter = f.mod || f.perWorld !== undefined || f.hasDesc !== undefined || f.argsIn || boardKey;
    if (!q && !hasFilter) {
      resultsEl.innerHTML = '<div class="result-empty">输入关键词、使用筛选/画板，或选择一个模组浏览。</div>';
      refreshDetail();
      return;
    }
    const shown = currentResults();
    if (!shown.length) {
      resultsEl.innerHTML = '<div class="result-empty">没有匹配的图案。</div>';
      refreshDetail();
      return;
    }
    const frag = document.createDocumentFragment();
    for (const p of shown) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'p-card' + (regName(p) === selectedId ? ' is-active' : '');
      card.dataset.id = regName(p);
      const desc = bookDesc(p);
      const excerpt = desc?.text ? (desc.text.length > 72 ? desc.text.slice(0, 72) + '…' : desc.text) : '';
      const sig = signatureWrapped(p);
      const collision = sigCollisions.get(sig);
      card.innerHTML = `
        <div class="p-svg" data-lazy-svg data-pattern-id="${escapeHtml(regName(p))}"></div>
        <div class="p-info">
          <div class="p-name">${escapeHtml(displayName(p))}</div>
          <div class="p-id">${escapeHtml(regName(p))}</div>
          ${excerpt ? `<div class="p-desc">${escapeHtml(excerpt)}</div>` : ''}
          <div class="p-meta">
            <span class="p-tag">${escapeHtml(p.modid)}</span>
            ${p.is_per_world ? '<span class="p-tag p-tag-accent">卓越</span>' : ''}
            ${p.category ? `<span class="p-tag">${escapeHtml(p.category)}</span>` : ''}
            ${collision ? `<span class="p-tag p-tag-warn" title="同签名：${escapeHtml(collision.join(', '))}">碰撞</span>` : ''}
          </div>
        </div>`;
      frag.appendChild(card);
    }
    resultsEl.innerHTML = '';
    resultsEl.appendChild(frag);
    resultsEl.querySelectorAll('[data-lazy-svg]').forEach((el) => svgObserver.observe(el));
    refreshDetail();
  }

  resultsEl.addEventListener('click', (e) => {
    const card = e.target.closest('.p-card');
    if (!card) return;
    const p = patterns.find((x) => regName(x) === card.dataset.id);
    if (p) selectPattern(p);
  });

  function selectPattern(p) {
    selectedId = regName(p);
    for (const el of resultsEl.querySelectorAll('.p-card')) {
      el.classList.toggle('is-active', el.dataset.id === selectedId);
    }
    detailEl.classList.add('is-open');
    fillDetail(p);
    writeUrl();
  }

  function closeDetail() {
    selectedId = '';
    detailEl.classList.remove('is-open');
    for (const el of resultsEl.querySelectorAll('.is-active')) el.classList.remove('is-active');
    detailBody.innerHTML = '<div class="detail-empty">点选一个图案查看译名、手册介绍和复制格式。</div>';
    cancelZappy();
    writeUrl();
  }

  function cancelZappy() {
    if (zappyRaf) cancelAnimationFrame(zappyRaf);
    zappyRaf = 0;
  }

  function refreshDetail() {
    if (!selectedId) {
      detailEl.classList.remove('is-open');
      detailBody.innerHTML = '<div class="detail-empty">点选一个图案查看译名、手册介绍和复制格式。</div>';
      cancelZappy();
      return;
    }
    const p = patterns.find((x) => regName(x) === selectedId);
    if (!p) {
      detailEl.classList.add('is-open');
      detailBody.innerHTML = '<div class="detail-empty">链接中的图案不在当前数据里。</div>';
      return;
    }
    detailEl.classList.add('is-open');
    fillDetail(p);
  }

  function fillDetail(p) {
    cancelZappy();
    const curName = displayName(p);
    const otherNames = Object.entries(p.names)
      .filter(([, n]) => n !== curName)
      .map(([l, n]) => `<span class="detail-other-name" title="${escapeHtml(langLabel(l))}">${escapeHtml(n)}</span>`)
      .join('<span class="detail-name-sep"> · </span>');
    const desc = bookDesc(p);
    const descNote = desc && desc.lang !== lang
      ? `<span class="detail-desc-note">以下为${escapeHtml(langLabel(desc.lang))}</span>` : '';
    const descBlock = desc ? `
      <div class="detail-desc"><div class="detail-desc-head">手册介绍${descNote}</div>
        ${desc.title ? `<div class="detail-desc-title">${escapeHtml(desc.title)}</div>` : ''}
        ${desc.text ? `<div class="detail-desc-text">${escapeHtml(desc.text)}</div>` : '<div class="detail-desc-missing">暂无手册介绍</div>'}
      </div>` : `
      <div class="detail-desc"><div class="detail-desc-head">手册介绍</div>
        <div class="detail-desc-missing">暂无手册介绍</div>
      </div>`;
    const copies = [
      ['复制注册名', regName(p)],
      ['复制签名', signatureWrapped(p)],
      ['复制 iota 便携语法', iotaPortable(p)],
    ];
    const zappy = renderModeEl?.value === 'zappy';
    detailBody.innerHTML = `
      <div class="detail-head">
        <div class="detail-svg" id="detail-svg-host">
          ${zappy ? '<canvas id="detail-zappy"></canvas>' : patternToSvg(p.startDir, p.angles, { size: 22, grid: true, theme: 'slate' }).svg}
        </div>
        <div class="detail-names">
          <div class="p-name" style="font-size:1.1rem;">${escapeHtml(curName)}</div>
          <div class="p-id" style="font-size:0.9rem;">${escapeHtml(regName(p))}</div>
          <div class="p-meta">
            <span class="p-tag">${escapeHtml(p.modid)}</span>
            ${p.is_per_world ? '<span class="p-tag p-tag-accent">卓越法术</span>' : ''}
            ${p.args ? `<span class="p-tag" title="${escapeHtml(JSON.stringify(p.args))}">栈</span>` : ''}
          </div>
          ${otherNames ? `<div class="detail-other-names">${otherNames}</div>` : ''}
        </div>
      </div>
      ${descBlock}
      <div class="detail-copy">
        ${copies.map(([label, value]) => `<button class="copy-btn wa-button" type="button" data-copy="${escapeHtml(value)}">${label}</button>`).join('')}
      </div>`;
    detailBody.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copy);
          const old = btn.textContent;
          btn.textContent = '已复制 ✓';
          btn.classList.add('copied');
          setTimeout(() => { btn.textContent = old; btn.classList.remove('copied'); }, 1200);
        } catch { btn.textContent = '复制失败'; }
      });
    });
    if (zappy) {
      const canvas = detailBody.querySelector('#detail-zappy');
      const loop = (ts) => {
        drawZappyPattern(canvas, p.startDir, p.angles, ts, { size: 20 });
        zappyRaf = requestAnimationFrame(loop);
      };
      zappyRaf = requestAnimationFrame(loop);
    }
  }

  let debounce;
  searchEl.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { render(); writeUrl(); }, 120);
  });
  langEl.addEventListener('change', () => { lang = langEl.value; render(); writeUrl(); });
  modEl.addEventListener('change', () => { render(); writeUrl(); });
  filterPerWorld?.addEventListener('change', render);
  filterDesc?.addEventListener('change', render);
  filterArgs?.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(render, 160);
  });
  renderModeEl?.addEventListener('change', refreshDetail);
  refreshBtn.addEventListener('click', refreshFromPyPI);
  $('detail-close').addEventListener('click', closeDetail);
  detailEl.addEventListener('click', (e) => { if (e.target === detailEl) closeDetail(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selectedId) closeDetail(); });
  window.addEventListener('popstate', () => {
    suppressUrl = true;
    const p = new URLSearchParams(location.search);
    searchEl.value = p.get('q') ?? '';
    const nextLang = p.get('lang');
    if (nextLang && [...langEl.options].some((o) => o.value === nextLang)) {
      lang = nextLang;
      langEl.value = nextLang;
    }
    modEl.value = p.get('mod') ?? '';
    selectedId = p.get('id') ?? '';
    render();
    suppressUrl = false;
  });

  if (boardHost) {
    mountStaffBoard(boardHost, {
      onChange: ({ canonicalKey: key }) => {
        boardKey = key || '';
        if (boardKey) searchEl.value = '';
        render();
      },
    });
  }

  loadStatic();
}