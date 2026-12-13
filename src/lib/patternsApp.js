import { patternToSvg, drawZappyPattern } from './patternRender.js';
import { enrichPattern } from './patternEnrich.js';
import { getPatternPackages, fetchLatestPatternRelease } from './hexdocData.js';
import { buildPatternIndex, searchPatterns, matchByBoardCoords } from './patternSearch.js';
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
const MAX_WHEEL_BYTES = 25 * 1024 * 1024;

export function initPatternsPage(root = document) {
  const $ = (id) => root.getElementById(id);
  const searchEl = $('search');
  const clearSearchBtn = $('search-clear');
  const langEl = $('lang');
  const modEl = $('mod-filter');
  const refreshBtn = $('refresh');
  const statusText = $('status-text');
  const resultCountEl = $('result-count');
  const resultsEl = $('results');
  const detailEl = $('detail');
  const detailBody = $('detail-body');
  const filterPerWorld = $('filter-per-world');
  const filterDesc = $('filter-desc');
  const filterArgs = $('filter-args');
  const filterToggleBtn = $('filter-toggle');
  const filterBadgeEl = $('filter-badge');
  const filterDrawer = $('filter-drawer');
  const filterResetBtn = $('filter-reset');
  const boardToggleBtn = $('board-toggle');
  const boardDrawer = $('staff-drawer');
  const boardHost = $('staff-board');

  let patterns = [];
  let searchCtx = null;
  let sigCollisions = new Map();
  let meta = { updatedAt: '', packages: 0, langs: [], withDesc: 0 };
  let live = false;
  let lang = 'zh_cn';
  let selectedId = '';
  let renderMode = 'svg'; // 'svg' | 'zappy'
  let boardCoords = [];
  let boardApi = null;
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
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) =>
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

  function activeFilterCount(f = filtersFromUi()) {
    let n = 0;
    if (f.mod) n++;
    if (f.perWorld !== undefined) n++;
    if (f.hasDesc !== undefined) n++;
    if (f.argsIn) n++;
    return n;
  }

  function updateFilterBadge() {
    const n = activeFilterCount();
    if (filterBadgeEl) {
      filterBadgeEl.textContent = n > 0 ? String(n) : '';
      filterBadgeEl.hidden = n === 0;
    }
    filterToggleBtn?.classList.toggle('is-active', !filterDrawer?.hidden || n > 0);
    if (clearSearchBtn) clearSearchBtn.hidden = !searchEl.value.trim();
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
    searchCtx = buildPatternIndex(patterns);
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
      slot.innerHTML = patternToSvg(p.startDir, p.angles, {
        size: 16,
        grid: false,
        theme: 'slate',
        greatSpell: p.is_per_world,
        compact: true,
      }).svg;
      svgObserver.unobserve(slot);
    }
  }, { rootMargin: '160px' });

  function formatDateShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  function afterData(opts = {}) {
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
    if (prevMod && filterDrawer) filterDrawer.hidden = false;

    if (!opts.skipStatus) {
      const updated = formatDateShort(meta.updatedAt);
      const parts = [
        `共 ${patterns.length.toLocaleString()} 个图案`,
        `${mods.length} 个模组`,
      ];
      if (updated) parts.push(`更新于 ${updated}`);
      if (live) parts.push('已同步最新数据');
      statusText.textContent = parts.join(' · ');
    }
    rebuildIndex();
    updateFilterBadge();
    render();
    writeUrl();
  }

  async function loadStatic() {
    try {
      const [pats, m] = await Promise.all([
        fetch('/pattern-data/patterns.json').then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        }),
        fetch('/pattern-data/meta.json').then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        }),
      ]);
      patterns = pats.map((p) => enrichPattern(p));
      meta = m;
      live = false;
      rememberStatic(patterns);
      afterData();
    } catch (e) {
      statusText.textContent = `图案数据加载失败，请刷新重试（${e.message}）`;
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
      const failed = [];
      let done = 0;
      const total = deps.length;
      statusText.textContent = `正在同步最新数据（0/${total}）…`;

      const rows = await mapPool(deps, 3, async (dep) => {
        try {
          const cached = await getCachedWheel(dep);
          const { patterns: pats, version } = await fetchLatestPatternRelease(dep, async (url) => {
            if (cached?.buffer && cached.url === url) return cached.buffer;
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const buffer = await res.arrayBuffer();
            if (buffer.byteLength > MAX_WHEEL_BYTES) throw new Error('包体积超过上限');
            await putCachedWheel(dep, { url, buffer });
            return buffer;
          });
          return { dep, pats, version, error: null };
        } catch (e) {
          const prev = prevByPkg.get(dep);
          return { dep, pats: prev ?? [], version: 'cached', error: e };
        } finally {
          done++;
          statusText.textContent = `正在同步最新数据（${done}/${total}）…`;
        }
      });

      const all = [];
      for (const row of rows) {
        if (row.pats?.length) all.push(...row.pats);
        if (row.error) failed.push(row.dep);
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
      statusText.textContent = `已更新 ${all.length.toLocaleString()} 个图案（${deps.length} 个模组）` +
        (failed.length ? ` · ${failed.length} 个模组沿用本地缓存` : '');
      afterData({ skipStatus: true });
    } catch (e) {
      statusText.textContent = `更新失败，已保留当前数据（${e.message}）`;
    } finally {
      refreshBtn.disabled = false;
    }
  }

  function makeCard(p, matchKind = '') {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'p-card' + (regName(p) === selectedId ? ' is-active' : '');
    card.dataset.id = regName(p);
    const desc = bookDesc(p);
    const excerpt = desc?.text ? (desc.text.length > 68 ? desc.text.slice(0, 68) + '…' : desc.text) : '';
    const sig = signatureWrapped(p);
    const collision = sigCollisions.get(sig);
    const matchTag = matchKind === 'exact'
      ? '<span class="p-tag p-tag-exact">完全匹配</span>'
      : matchKind === 'partial'
        ? '<span class="p-tag p-tag-partial">包含笔画</span>'
        : '';
    card.innerHTML = `
      <div class="p-svg" data-lazy-svg data-pattern-id="${escapeHtml(regName(p))}"></div>
      <div class="p-info">
        <div class="p-name">${escapeHtml(displayName(p))}</div>
        <div class="p-id">${escapeHtml(regName(p))}</div>
        ${excerpt ? `<div class="p-desc">${escapeHtml(excerpt)}</div>` : ''}
        <div class="p-meta">
          ${matchTag}
          <span class="p-tag">${escapeHtml(p.modid)}</span>
          ${p.is_per_world ? '<span class="p-tag p-tag-accent">卓越</span>' : ''}
          ${p.category ? `<span class="p-tag">${escapeHtml(p.category)}</span>` : ''}
          ${collision ? `<span class="p-tag p-tag-warn" title="同签名图案：${escapeHtml(collision.join(', '))}">重名签名</span>` : ''}
        </div>
      </div>`;
    return card;
  }

  function render() {
    svgObserver.disconnect();
    updateFilterBadge();
    const q = searchEl.value.trim();
    const f = filtersFromUi();
    const hasFilter = activeFilterCount(f) > 0;
    const hasBoard = boardCoords.length >= 2;

    if (!q && !hasFilter && !hasBoard) {
      if (resultCountEl) resultCountEl.textContent = '';
      resultsEl.innerHTML = `
        <div class="result-empty">
          <p class="empty-title">输入名称、签名或打开画板开始查找</p>
          <div class="quick-chips">
            <button type="button" class="quick-chip" data-q="心灵之镜">心灵之镜</button>
            <button type="button" class="quick-chip" data-q="qaq">qaq</button>
            <button type="button" class="quick-chip" data-q="向量">向量</button>
            <button type="button" class="quick-chip" data-pw="yes">卓越法术</button>
            <button type="button" class="quick-chip" data-open-board="1">画板搜图</button>
          </div>
        </div>`;
      refreshDetail();
      return;
    }

    if (hasBoard) {
      const { exact, partial } = matchByBoardCoords(searchCtx, boardCoords, f);
      const total = exact.length + partial.length;
      if (resultCountEl) {
        resultCountEl.textContent = exact.length
          ? `完全匹配 ${exact.length} 个` + (partial.length ? `，包含此笔画 ${partial.length} 个` : '')
          : `包含此笔画 ${partial.length} 个`;
      }
      if (!total) {
        resultsEl.innerHTML = '<div class="result-empty"><p class="empty-title">当前笔画暂无匹配图案</p><p class="empty-sub">试着撤销最后一笔，或清空筛选条件。</p></div>';
        refreshDetail();
        return;
      }
      const frag = document.createDocumentFragment();
      for (const p of exact.slice(0, 60)) frag.appendChild(makeCard(p, 'exact'));
      for (const p of partial.slice(0, 140)) frag.appendChild(makeCard(p, 'partial'));
      resultsEl.innerHTML = '';
      resultsEl.appendChild(frag);
      resultsEl.querySelectorAll('[data-lazy-svg]').forEach((el) => svgObserver.observe(el));
      refreshDetail();
      return;
    }

    const matched = searchPatterns(searchCtx, q, f);
    const shown = matched.slice(0, 200);
    if (resultCountEl) {
      resultCountEl.textContent = matched.length > 200
        ? `显示前 200 个（共命中 ${matched.length.toLocaleString()} 个）`
        : `命中 ${matched.length.toLocaleString()} 个图案`;
    }
    if (!shown.length) {
      resultsEl.innerHTML = '<div class="result-empty"><p class="empty-title">没有找到匹配的图案</p><p class="empty-sub">可以换个关键词、尝试签名（如 qaq），或清空筛选条件。</p></div>';
      refreshDetail();
      return;
    }
    const frag = document.createDocumentFragment();
    for (const p of shown) frag.appendChild(makeCard(p));
    resultsEl.innerHTML = '';
    resultsEl.appendChild(frag);
    resultsEl.querySelectorAll('[data-lazy-svg]').forEach((el) => svgObserver.observe(el));
    refreshDetail();
  }

  resultsEl.addEventListener('click', (e) => {
    const chip = e.target.closest('.quick-chip');
    if (chip) {
      if (chip.dataset.q) {
        searchEl.value = chip.dataset.q;
        render();
        writeUrl();
      } else if (chip.dataset.pw) {
        if (filterPerWorld) filterPerWorld.value = chip.dataset.pw;
        if (filterDrawer) filterDrawer.hidden = false;
        render();
      } else if (chip.dataset.openBoard) {
        if (boardDrawer) boardDrawer.hidden = false;
        boardToggleBtn?.classList.add('is-active');
      }
      return;
    }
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
    detailBody.innerHTML = '<div class="detail-empty">选择左侧任意图案，查看多语言译名、手册说明与可复制签名。</div>';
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
      detailBody.innerHTML = '<div class="detail-empty">选择左侧任意图案，查看多语言译名、手册说明与可复制签名。</div>';
      cancelZappy();
      return;
    }
    const p = patterns.find((x) => regName(x) === selectedId);
    if (!p) {
      detailEl.classList.add('is-open');
      detailBody.innerHTML = '<div class="detail-empty">当前数据中未找到该图案。</div>';
      return;
    }
    detailEl.classList.add('is-open');
    fillDetail(p);
  }

  function formatArgsSummary(args) {
    if (!args) return '';
    if (typeof args === 'string') return args;
    if (Array.isArray(args)) return args.join(' → ');
    if (typeof args === 'object') {
      const inp = Array.isArray(args.in) ? args.in.join(', ') : (args.in ?? '');
      const out = Array.isArray(args.out) ? args.out.join(', ') : (args.out ?? '');
      if (inp || out) return `${inp || '∅'} → ${out || '∅'}`;
    }
    return '';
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
      ? `<span class="detail-desc-note">（${escapeHtml(langLabel(desc.lang))}）</span>` : '';
    const descBlock = desc ? `
      <div class="detail-desc"><div class="detail-desc-head">手册说明${descNote}</div>
        ${desc.title ? `<div class="detail-desc-title">${escapeHtml(desc.title)}</div>` : ''}
        ${desc.text ? `<div class="detail-desc-text">${escapeHtml(desc.text)}</div>` : '<div class="detail-desc-missing">暂无手册说明</div>'}
      </div>` : `
      <div class="detail-desc"><div class="detail-desc-head">手册说明</div>
        <div class="detail-desc-missing">暂无手册说明</div>
      </div>`;
    const copies = [
      ['复制注册名', regName(p)],
      ['复制签名', signatureWrapped(p)],
      ['便携格式', iotaPortable(p)],
    ];
    const argsText = formatArgsSummary(p.args);
    const zappy = renderMode === 'zappy';
    detailBody.innerHTML = `
      <div class="detail-preview">
        <div class="render-switch" role="tablist" aria-label="预览样式">
          <button type="button" class="render-tab ${!zappy ? 'is-active' : ''}" data-mode="svg">矢量图</button>
          <button type="button" class="render-tab ${zappy ? 'is-active' : ''}" data-mode="zappy">流光动画</button>
        </div>
        <div class="detail-svg" id="detail-svg-host">
          ${zappy ? '<canvas id="detail-zappy"></canvas>' : patternToSvg(p.startDir, p.angles, { size: 24, grid: true, theme: 'slate', greatSpell: p.is_per_world }).svg}
        </div>
      </div>
      <div class="detail-names">
        <div class="detail-title">${escapeHtml(curName)}</div>
        <div class="p-id">${escapeHtml(regName(p))}</div>
        <div class="detail-sig">${escapeHtml(signatureWrapped(p))}</div>
        <div class="p-meta">
          <span class="p-tag">${escapeHtml(p.modid)}</span>
          ${p.is_per_world ? '<span class="p-tag p-tag-accent">卓越法术</span>' : ''}
          ${p.category ? `<span class="p-tag">${escapeHtml(p.category)}</span>` : ''}
          ${argsText ? `<span class="p-tag p-tag-args">${escapeHtml(argsText)}</span>` : ''}
        </div>
        ${otherNames ? `<div class="detail-other-names">${otherNames}</div>` : ''}
      </div>
      <div class="detail-copy">
        ${copies.map(([label, value]) => `<button class="copy-btn" type="button" data-copy="${escapeHtml(value)}">${label}</button>`).join('')}
      </div>
      ${descBlock}`;

    detailBody.querySelectorAll('.render-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.mode;
        if (next && next !== renderMode) {
          renderMode = next;
          fillDetail(p);
        }
      });
    });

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
        drawZappyPattern(canvas, p.startDir, p.angles, ts, { size: 22 });
        zappyRaf = requestAnimationFrame(loop);
      };
      zappyRaf = requestAnimationFrame(loop);
    }
  }

  let debounce;
  searchEl.addEventListener('input', () => {
    if (searchEl.value.trim() && boardCoords.length) {
      boardCoords = [];
      boardApi?.clear();
    }
    clearTimeout(debounce);
    debounce = setTimeout(() => { render(); writeUrl(); }, 100);
  });
  clearSearchBtn?.addEventListener('click', () => {
    searchEl.value = '';
    searchEl.focus();
    render();
    writeUrl();
  });
  langEl.addEventListener('change', () => { lang = langEl.value; render(); writeUrl(); });
  modEl.addEventListener('change', () => { render(); writeUrl(); });
  filterPerWorld?.addEventListener('change', render);
  filterDesc?.addEventListener('change', render);
  filterArgs?.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(render, 140);
  });
  filterToggleBtn?.addEventListener('click', () => {
    if (!filterDrawer) return;
    filterDrawer.hidden = !filterDrawer.hidden;
    updateFilterBadge();
  });
  filterResetBtn?.addEventListener('click', () => {
    modEl.value = '';
    if (filterPerWorld) filterPerWorld.value = '';
    if (filterDesc) filterDesc.value = '';
    if (filterArgs) filterArgs.value = '';
    render();
    writeUrl();
  });
  boardToggleBtn?.addEventListener('click', () => {
    if (!boardDrawer) return;
    boardDrawer.hidden = !boardDrawer.hidden;
    boardToggleBtn.classList.toggle('is-active', !boardDrawer.hidden || boardCoords.length >= 2);
  });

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
    boardApi = mountStaffBoard(boardHost, {
      onChange: ({ coords }) => {
        boardCoords = coords || [];
        if (boardCoords.length >= 2) searchEl.value = '';
        boardToggleBtn?.classList.toggle('is-active', !boardDrawer?.hidden || boardCoords.length >= 2);
        render();
      },
    });
  }

  loadStatic();
}
