// @hexcasting-cn/hex-renderer/hydrate — 客户端交互激活层
// - 共享悬停/聚焦气泡（图案中英文名、栈签名、手册简介、起始方向与笔顺、图案详情/手册直链）
// - Ctrl + 右键直达站内图案详情页（/patterns?id=...），Shift + 右键直达手册原文
// - 法术块：流式 / 逐行切换、HiDPI 透明底 Zappy 电流动画开关、复制 HexParse / 笔顺
// - 分步栈推演：上一步 / 下一步 / 点击图案跳转 / 全部展开
// - 向后兼容旧版正文纯文本 iota:* 与 .iota-pattern[data-iota]
import { escapeHtml, escapeAttr, safeHref } from './escape.js';
import { DIR_NAMES, anglesFromSignature } from './patternKeys.js';
import { patternToSvg, drawZappyPattern } from './patternRender.js';
import { identifySpecialPattern } from './specialHandlers.js';
import { createHexIndex } from './resolver.js';
import {
  parseIotaString,
  extractIotaFromSnbt,
  fetchResourceSnbt,
  renderIotaHtml,
} from './iota.js';

let cachedDataPromise = null;

/** 懒加载并缓存站内 patterns.json / book-entries.json */
export function loadHexData(opts = {}) {
  if (opts.index) return Promise.resolve(opts.index);
  if (opts.patterns) {
    return Promise.resolve(createHexIndex(opts.patterns, opts.bookEntries || []));
  }
  const patternsUrl = opts.patternsUrl || '/pattern-data/patterns.json';
  const bookEntriesUrl = opts.bookEntriesUrl || '/pattern-data/book-entries.json';
  if (!cachedDataPromise) {
    cachedDataPromise = Promise.all([
      fetch(patternsUrl).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetch(bookEntriesUrl).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]).then(([patterns, bookEntries]) => createHexIndex(patterns, bookEntries));
  }
  return cachedDataPromise;
}

let sharedPopover = null;
let sharedToast = null;
let toastTimer = null;
let sharedDrawer = null;
let activeDrawerZappy = null;
let activeDrawerEscape = null;

function closePatternDrawer() {
  if (activeDrawerZappy) {
    activeDrawerZappy();
    activeDrawerZappy = null;
  }
  if (activeDrawerEscape) {
    document.removeEventListener('keydown', activeDrawerEscape);
    activeDrawerEscape = null;
  }
  if (sharedDrawer) {
    sharedDrawer.classList.remove('is-open');
    sharedDrawer.setAttribute('aria-hidden', 'true');
  }
}

function ensureDrawer() {
  if (sharedDrawer && document.body.contains(sharedDrawer)) return sharedDrawer;
  const backdrop = document.createElement('div');
  backdrop.className = 'hex-drawer-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `<aside class="hex-drawer" role="dialog" aria-modal="true" aria-label="图案详情"></aside>`;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePatternDrawer();
  });
  document.body.appendChild(backdrop);
  sharedDrawer = backdrop;
  return backdrop;
}

function openPatternDrawer(meta, patternUrlBase) {
  if (sharedPopover) sharedPopover.classList.remove('is-open');
  closePatternDrawer();

  const backdrop = ensureDrawer();
  const panel = backdrop.querySelector('.hex-drawer');
  if (!panel) return;

  const angles = anglesFromSignature(meta.sig || '') ?? [];
  const title = meta.special || meta.nameZh || meta.nameEn || '未知图案';
  const subTitle = [meta.nameEn && meta.nameEn !== title ? meta.nameEn : '', meta.reg && meta.reg !== 'hexcasting:number' && meta.reg !== 'hexcasting:mask' ? meta.reg : ''].filter(Boolean).join(' · ');
  const { svg } = patternToSvg(meta.sd, angles, { size: 22, grid: true, greatSpell: meta.isGreat });
  const detailHref = meta.reg && meta.reg !== 'hexcasting:number' && meta.reg !== 'hexcasting:mask'
    ? buildPatternDetailUrl(meta.reg, patternUrlBase)
    : '';
  const bookHref = safeHref(meta.bookUrl);
  const sigWrapped = `<${meta.dirName},${meta.sig}>`;
  const portableIota = `iota:pattern{${meta.dirName},${meta.sig}}`;

  panel.innerHTML =
    `<div class="hex-drawer-head">` +
      `<div style="min-width:0">` +
        `<div class="hex-drawer-title">${escapeHtml(title)}</div>` +
        (subTitle ? `<div class="hex-drawer-sub">${escapeHtml(subTitle)}</div>` : '') +
      `</div>` +
      `<button type="button" class="hex-drawer-close" data-drawer-close="1" aria-label="关闭">×</button>` +
    `</div>` +
    `<div class="hex-drawer-body">` +
      `<div class="hex-drawer-preview">` +
        `<div class="hex-drawer-canvas-wrap">${svg}<canvas class="hex-drawer-zappy" hidden aria-hidden="true"></canvas></div>` +
        `<button type="button" class="hex-block-btn" data-drawer-zappy="1">动态电流</button>` +
      `</div>` +
      `<div class="hex-drawer-badges">` +
        (meta.mod ? `<span class="hex-pop-mod">${escapeHtml(meta.mod)}</span>` : '') +
        (meta.isGreat ? `<span class="hex-pop-mod">卓越法术</span>` : '') +
      `</div>` +
      `<div class="hex-drawer-meta-grid">` +
        (meta.args ? `<div class="hex-drawer-kv"><span class="hex-drawer-k">栈变化</span><code class="hex-drawer-v">${escapeHtml(meta.args)}</code></div>` : '') +
        `<div class="hex-drawer-kv"><span class="hex-drawer-k">起始方向</span><code class="hex-drawer-v">${escapeHtml(meta.dirName)}</code></div>` +
        `<div class="hex-drawer-kv"><span class="hex-drawer-k">笔顺签名</span><code class="hex-drawer-v">${escapeHtml(meta.sig || '∅')}</code></div>` +
      `</div>` +
      (meta.desc
        ? `<div class="hex-drawer-desc-box"><div class="hex-drawer-k">手册说明</div><div class="hex-drawer-desc">${escapeHtml(meta.desc)}</div></div>`
        : `<div class="hex-drawer-desc-empty">暂无手册正文说明。</div>`) +
      `<div class="hex-drawer-actions">` +
        `<button type="button" class="hex-drawer-btn" data-drawer-copy="${escapeAttr(sigWrapped)}">复制笔顺</button>` +
        `<button type="button" class="hex-drawer-btn" data-drawer-copy="${escapeAttr(portableIota)}">复制便携 Iota</button>` +
        (detailHref ? `<a class="hex-drawer-btn is-primary" href="${escapeAttr(detailHref)}" target="_blank" rel="noopener noreferrer">在新标签页打开图案检索 ↗</a>` : '') +
        (bookHref ? `<a class="hex-drawer-btn" href="${escapeAttr(bookHref)}" target="_blank" rel="noopener noreferrer">打开 hexdoc 手册 ↗</a>` : '') +
      `</div>` +
    `</div>`;

  panel.querySelector('[data-drawer-close]')?.addEventListener('click', closePatternDrawer);
  panel.querySelectorAll('[data-drawer-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.drawerCopy || '');
        showToast('已复制到剪贴板');
      } catch {
        showToast('复制失败');
      }
    });
  });

  const zappyBtn = panel.querySelector('[data-drawer-zappy]');
  const canvas = panel.querySelector('.hex-drawer-zappy');
  const svgEl = panel.querySelector('.hex-drawer-canvas-wrap svg');
  let zappyRaf = 0;
  let zappyOn = false;

  const stopZappy = () => {
    zappyOn = false;
    if (zappyRaf) cancelAnimationFrame(zappyRaf);
    zappyRaf = 0;
    if (canvas) canvas.hidden = true;
    if (svgEl) svgEl.style.display = '';
    zappyBtn?.classList.remove('is-active');
  };
  activeDrawerZappy = stopZappy;

  zappyBtn?.addEventListener('click', () => {
    if (zappyOn) {
      stopZappy();
      return;
    }
    if (!canvas) return;
    zappyOn = true;
    canvas.hidden = false;
    if (svgEl) svgEl.style.display = 'none';
    zappyBtn.classList.add('is-active');
    const tick = (ts) => {
      if (!zappyOn) return;
      drawZappyPattern(canvas, meta.sd, angles, ts, { size: 22, greatSpell: meta.isGreat, transparent: false });
      zappyRaf = requestAnimationFrame(tick);
    };
    zappyRaf = requestAnimationFrame(tick);
  });

  activeDrawerEscape = (e) => {
    if (e.key === 'Escape') closePatternDrawer();
  };
  document.addEventListener('keydown', activeDrawerEscape);

  backdrop.setAttribute('aria-hidden', 'false');
  backdrop.classList.add('is-open');
}

function ensureToast() {
  if (sharedToast && document.body.contains(sharedToast)) return sharedToast;
  const el = document.createElement('div');
  el.className = 'hex-toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  document.body.appendChild(el);
  sharedToast = el;
  return el;
}

function showToast(msg) {
  const el = ensureToast();
  el.textContent = msg;
  el.classList.add('is-open');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-open'), 1900);
}

function ensurePopover() {
  if (sharedPopover && document.body.contains(sharedPopover)) return sharedPopover;
  const el = document.createElement('div');
  el.className = 'hex-popover';
  el.setAttribute('role', 'tooltip');
  document.body.appendChild(el);
  sharedPopover = el;
  return el;
}

function positionPopover(pop, anchor) {
  const rect = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth || 300;
  const ph = pop.offsetHeight || 160;
  const margin = 12;
  let left = rect.left + rect.width / 2 - pw / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - pw - margin));
  let top = rect.bottom + 8;
  if (top + ph > window.innerHeight - margin && rect.top - ph - 8 > margin) {
    top = rect.top - ph - 8;
  }
  top = Math.max(margin, Math.min(top, window.innerHeight - ph - margin));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function buildPatternDetailUrl(reg, patternUrlBase) {
  const base = patternUrlBase || '/patterns';
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}id=${encodeURIComponent(reg)}`;
}

function getGlyphMeta(el, index) {
  const sd = Number(el.dataset.startDir ?? 0);
  const sig = (el.dataset.angles || '').toLowerCase();
  const angles = anglesFromSignature(sig) ?? [];
  let reg = el.dataset.reg || '';
  let nameZh = el.dataset.nameZh || '';
  let nameEn = el.dataset.nameEn || '';
  let args = el.dataset.args || '';
  let mod = el.dataset.mod || '';
  let bookUrl = el.dataset.bookUrl || '';
  let special = el.dataset.special || '';
  let desc = '';

  if (index) {
    const rec = (reg && index.resolvePattern(reg))
      || (typeof index.bySignature === 'function' ? index.bySignature(angles) : null);
    if (rec) {
      reg = reg || rec.reg;
      nameZh = nameZh || rec.nameZh;
      nameEn = nameEn || rec.nameEn;
      args = args || rec.args;
      mod = mod || rec.mod;
      bookUrl = bookUrl || rec.bookUrl;
      desc = rec.descZh || rec.descEn || '';
    }
  }
  if (!nameZh && !nameEn) {
    const sp = identifySpecialPattern(angles);
    if (sp) {
      special = special || (sp.kind === 'number' ? `${sp.titleZh}: ${sp.display}` : `${sp.titleZh}: ${sp.mask}`);
      nameZh = sp.titleZh;
      nameEn = sp.kind === 'number' ? `${sp.titleEn}: ${sp.display}` : `${sp.titleEn}: ${sp.mask}`;
      mod = mod || 'hexcasting';
    }
  }
  const dirName = DIR_NAMES[((sd % 6) + 6) % 6] || 'NORTH_EAST';
  return {
    sd,
    sig,
    dirName,
    reg,
    nameZh,
    nameEn,
    args,
    mod,
    bookUrl,
    special,
    desc,
    isGreat: el.dataset.great === '1',
  };
}

/** Zappy 透明电流动画管理器（IntersectionObserver 离屏暂停 + 主题实时跟随 + 完整清理） */
function createZappyManager() {
  const activeBlocks = new Map(); // blockEl -> { raf, canvases: [{ canvas, el, sd, angles, great }], visible }

  const stopBlock = (block) => {
    const state = activeBlocks.get(block);
    if (!state) return;
    if (state.raf) cancelAnimationFrame(state.raf);
    state.io?.disconnect();
    for (const item of state.items) {
      item.canvas.remove();
      item.svg?.removeAttribute('hidden');
    }
    activeBlocks.delete(block);
    block.dataset.zappy = '0';
    block.querySelector('[data-spell-zappy]')?.classList.remove('is-active');
  };

  const startBlock = (block) => {
    if (activeBlocks.has(block)) return;
    const pxPerStep = Number(block.dataset.pxStep || 14);
    const items = [];
    block.querySelectorAll('.hex-spell-flow .hex-glyph, .hex-spell-lines .hex-glyph').forEach((el) => {
      const svg = el.querySelector('svg');
      if (!svg) return;
      const sd = Number(el.dataset.startDir ?? 0);
      const angles = anglesFromSignature(el.dataset.angles || '') ?? [];
      const great = el.dataset.great === '1';
      const inLines = Boolean(el.closest('.hex-spell-lines'));
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      svg.setAttribute('hidden', '');
      el.appendChild(canvas);
      items.push({ canvas, svg, sd, angles, great, step: inLines ? Math.max(10, pxPerStep - 2) : pxPerStep });
    });
    if (!items.length) return;

    const state = { items, raf: 0, visible: true, io: null };
    if (typeof IntersectionObserver !== 'undefined') {
      state.io = new IntersectionObserver((entries) => {
        state.visible = entries.some((e) => e.isIntersecting);
      });
      state.io.observe(block);
    }

    const tick = (ts) => {
      if (!activeBlocks.has(block)) return;
      if (state.visible) {
        const dark = document.documentElement.classList.contains('dark');
        for (const it of state.items) {
          if (it.canvas.offsetParent === null) continue;
          drawZappyPattern(it.canvas, it.sd, it.angles, ts, {
            transparent: true,
            dark,
            pxPerStep: it.step,
            greatSpell: it.great,
          });
        }
      }
      state.raf = requestAnimationFrame(tick);
    };

    activeBlocks.set(block, state);
    block.dataset.zappy = '1';
    block.querySelector('[data-spell-zappy]')?.classList.add('is-active');
    state.raf = requestAnimationFrame(tick);
  };

  return {
    toggle(block) {
      if (activeBlocks.has(block)) stopBlock(block);
      else startBlock(block);
    },
    destroy() {
      for (const block of [...activeBlocks.keys()]) stopBlock(block);
    },
  };
}

/** 升级旧版正文里的纯文本 `iota:*` 与 `.iota-pattern[data-iota]` */
function upgradeLegacyIotas(root, getIndex, isOwned) {
  const replaceSpan = async (span) => {
    const value = span.dataset.iota;
    const size = Math.min(13, parseInt(span.dataset.size || '11', 10) || 11);
    if (!value || !value.startsWith('iota:')) return;
    const parsed = parseIotaString(value, getIndex());
    if (parsed.kind === 'resource') {
      try {
        const snbt = await fetchResourceSnbt(parsed.raw);
        const extracted = extractIotaFromSnbt(snbt);
        span.className = 'hex-iota-legacy';
        span.innerHTML = renderIotaHtml(extracted, { pxPerStep: size, index: getIndex() });
      } catch {
        span.className = 'hex-token-missing';
        span.textContent = value;
      }
    } else if (parsed.kind === 'error') {
      span.className = 'hex-token-missing';
      span.textContent = value;
    } else {
      span.className = 'hex-iota-legacy';
      span.innerHTML = renderIotaHtml(parsed, { pxPerStep: size, index: getIndex() });
    }
  };

  root.querySelectorAll('.iota-pattern[data-iota]').forEach((el) => {
    if (!isOwned(el) || el.dataset.hexUpgraded) return;
    el.dataset.hexUpgraded = '1';
    replaceSpan(el);
  });

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (!p || !isOwned(p) || p.closest('script,style,pre,code,textarea,input,svg,.cm-editor,.hex-spell-block')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !node.nodeValue.includes('iota:')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const node of nodes) {
    const text = node.nodeValue;
    const re = /iota:[!-~]+/g;
    let m;
    let last = 0;
    const frag = document.createDocumentFragment();
    const pending = [];
    let changed = false;
    while ((m = re.exec(text)) !== null) {
      const value = m[0];
      frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const span = document.createElement('span');
      span.className = 'iota-pattern';
      span.dataset.iota = value;
      span.dataset.size = '11';
      span.textContent = '…';
      frag.appendChild(span);
      pending.push(span);
      last = m.index + value.length;
      changed = true;
    }
    if (changed) {
      frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode?.replaceChild(frag, node);
      pending.forEach((s) => replaceSpan(s));
    }
  }
}

/**
 * 激活容器内所有 Hex 教程交互组件，返回 cleanup() 供 SPA / React 预览销毁。
 */
export function hydrateHexContent(root = document.body, opts = {}) {
  if (!root || typeof window === 'undefined') return () => {};
  const isElementRoot = root.nodeType === 1 && 'dataset' in root;
  if (isElementRoot) {
    root.dataset.hexHydratedRoot = '1';
  }
  const isOwned = (el) => {
    if (!el || !root.contains(el)) return false;
    const closest = el.closest?.('[data-hex-hydrated-root]');
    return !closest || closest === root;
  };
  const patternUrlBase = opts.patternUrlBase || '/patterns';
  let currentIndex = opts.index || null;
  let disposed = false;

  const zappy = createZappyManager();
  const pop = ensurePopover();
  let hideTimer = null;
  let activeAnchor = null;
  let activeMeta = null;

  const clearHide = () => {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  };
  const scheduleHide = () => {
    clearHide();
    hideTimer = setTimeout(() => {
      pop.classList.remove('is-open');
      activeAnchor = null;
    }, 160);
  };

  const showGlyphPopover = (el) => {
    clearHide();
    activeAnchor = el;
    const meta = getGlyphMeta(el, currentIndex);
    activeMeta = meta;
    const title = meta.special || meta.nameZh || meta.nameEn || '未知图案';
    const subParts = [];
    if (meta.nameEn && meta.nameEn !== title) subParts.push(meta.nameEn);
    if (meta.reg && meta.reg !== 'hexcasting:number' && meta.reg !== 'hexcasting:mask') subParts.push(meta.reg);
    if (meta.isGreat) subParts.push('卓越法术');

    const sigLine = meta.args
      ? `${meta.args}  ·  ${meta.dirName}, ${meta.sig || '∅'}`
      : `${meta.dirName}, ${meta.sig || '∅'}`;

    const detailHref = meta.reg && meta.reg !== 'hexcasting:number' && meta.reg !== 'hexcasting:mask'
      ? buildPatternDetailUrl(meta.reg, patternUrlBase)
      : '';
    const bookHref = safeHref(meta.bookUrl);

    pop.innerHTML =
      `<div class="hex-pop-head">` +
        `<div class="hex-pop-title">${escapeHtml(title)}</div>` +
        (meta.mod ? `<span class="hex-pop-mod">${escapeHtml(meta.mod)}</span>` : '') +
      `</div>` +
      (subParts.length ? `<div class="hex-pop-sub">${escapeHtml(subParts.join(' · '))}</div>` : '') +
      `<div class="hex-pop-sig">${escapeHtml(sigLine)}</div>` +
      (meta.desc ? `<div class="hex-pop-desc">${escapeHtml(meta.desc)}</div>` : '') +
      `<div class="hex-pop-actions">` +
        `<button type="button" class="hex-pop-link" data-pop-detail="1">图案详情</button>` +
        (detailHref ? `<a class="hex-pop-link" href="${escapeAttr(detailHref)}" target="_blank" rel="noopener noreferrer">新标签页 ↗</a>` : '') +
        (bookHref ? `<a class="hex-pop-link" href="${escapeAttr(bookHref)}" target="_blank" rel="noopener noreferrer">手册原文 ↗</a>` : '') +
        `<button type="button" class="hex-pop-link" data-pop-copy="${escapeAttr(`<${meta.dirName},${meta.sig}>`)}">复制笔顺</button>` +
      `</div>` +
      `<div class="hex-pop-hint">Ctrl+右键 新标签页详情 · Shift+右键 手册原文</div>`;

    positionPopover(pop, el);
    pop.classList.add('is-open');
  };

  const showBookPopover = (el) => {
    clearHide();
    activeAnchor = el;
    const id = el.dataset.hexBook || '';
    const entry = currentIndex?.resolveBookEntry(id) ?? null;
    const title = el.dataset.titleZh || entry?.titleZh || el.dataset.titleEn || entry?.titleEn || id;
    const sub = [el.dataset.titleEn || entry?.titleEn, el.dataset.cat || entry?.category].filter(Boolean).join(' · ');
    const mod = el.dataset.mod || entry?.mod || '';
    const excerpt = el.dataset.excerpt || entry?.excerptZh || entry?.excerptEn || '';
    const href = safeHref(el.getAttribute('href') || entry?.bookUrl || '');

    pop.innerHTML =
      `<div class="hex-pop-head">` +
        `<div class="hex-pop-title">${escapeHtml(title)}</div>` +
        (mod ? `<span class="hex-pop-mod">${escapeHtml(mod)}</span>` : '') +
      `</div>` +
      (sub ? `<div class="hex-pop-sub">${escapeHtml(sub)}</div>` : '') +
      (excerpt ? `<div class="hex-pop-desc">${escapeHtml(excerpt)}</div>` : '') +
      `<div class="hex-pop-actions">` +
        (href ? `<a class="hex-pop-link" href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">打开手册原文 ↗</a>` : '') +
        `<span class="hex-pop-hint" style="margin:0">${escapeHtml(id)}</span>` +
      `</div>`;

    positionPopover(pop, el);
    pop.classList.add('is-open');
  };

  const onPointerOver = (e) => {
    const glyph = e.target.closest?.('.hex-glyph');
    if (glyph && isOwned(glyph)) {
      showGlyphPopover(glyph);
      return;
    }
    const book = e.target.closest?.('.hex-book-ref');
    if (book && isOwned(book)) {
      showBookPopover(book);
    }
  };

  const onPointerOut = (e) => {
    const from = e.target.closest?.('.hex-glyph, .hex-book-ref');
    if (!from || !isOwned(from)) return;
    const to = e.relatedTarget;
    if (to && (from.contains(to) || pop.contains(to))) return;
    scheduleHide();
  };

  const onFocusIn = (e) => {
    const glyph = e.target.closest?.('.hex-glyph');
    if (glyph && isOwned(glyph)) showGlyphPopover(glyph);
    const book = e.target.closest?.('.hex-book-ref');
    if (book && isOwned(book)) showBookPopover(book);
  };

  const onFocusOut = (e) => {
    if (!isOwned(e.target)) return;
    if (e.relatedTarget && pop.contains(e.relatedTarget)) return;
    scheduleHide();
  };

  const onPopEnter = () => clearHide();
  const onPopLeave = () => scheduleHide();
  const onPopClick = async (e) => {
    const detailBtn = e.target.closest?.('[data-pop-detail]');
    if (detailBtn) {
      if (activeMeta) openPatternDrawer(activeMeta, patternUrlBase);
      return;
    }
    const copyBtn = e.target.closest?.('[data-pop-copy]');
    if (!copyBtn) return;
    try {
      await navigator.clipboard.writeText(copyBtn.dataset.popCopy || '');
      showToast('已复制图案笔顺');
    } catch {
      showToast('复制失败');
    }
  };

  const onContextMenu = (e) => {
    const glyph = e.target.closest?.('.hex-glyph');
    if (!glyph || !isOwned(glyph)) return;
    if (!e.ctrlKey && !e.shiftKey) return;
    const meta = getGlyphMeta(glyph, currentIndex);
    if (e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      if (meta.reg && meta.reg !== 'hexcasting:number' && meta.reg !== 'hexcasting:mask') {
        window.open(buildPatternDetailUrl(meta.reg, patternUrlBase), '_blank', 'noopener,noreferrer');
      } else {
        showToast('未收录站内详情页，已保留笔顺悬停提示');
      }
    } else if (e.shiftKey) {
      e.preventDefault();
      const href = safeHref(meta.bookUrl);
      if (href) {
        window.open(href, '_blank', 'noopener,noreferrer');
      } else {
        showToast('该图案暂无外部手册直链');
      }
    }
  };

  const updateTrace = (block, nextStep, expanded) => {
    const total = Number(block.dataset.total || 1);
    const step = Math.max(0, Math.min(total - 1, nextStep));
    block.dataset.current = String(step);
    block.dataset.expanded = expanded ? '1' : '0';

    block.querySelectorAll('[data-trace-step]').forEach((btn) => {
      const idx = Number(btn.dataset.traceStep);
      btn.classList.toggle('is-active', expanded || idx === step);
    });
    block.querySelectorAll('[data-trace-panel]').forEach((panel) => {
      const idx = Number(panel.dataset.tracePanel);
      panel.hidden = !expanded && idx !== step;
    });
    const counter = block.querySelector('.hex-trace-counter');
    if (counter) counter.textContent = expanded ? `全部 ${total} 步` : `${step + 1} / ${total}`;
    const prevBtn = block.querySelector('[data-trace-prev]');
    const nextBtn = block.querySelector('[data-trace-next]');
    const expBtn = block.querySelector('[data-trace-expand]');
    if (prevBtn) prevBtn.disabled = expanded || step <= 0;
    if (nextBtn) nextBtn.disabled = expanded || step >= total - 1;
    if (expBtn) {
      expBtn.classList.toggle('is-active', expanded);
      expBtn.textContent = expanded ? '单步查看' : '全部展开';
    }
  };

  const onClick = async (e) => {
    // 1. 法术块模式切换
    const modeBtn = e.target.closest?.('[data-spell-mode]');
    if (modeBtn && isOwned(modeBtn)) {
      const block = modeBtn.closest('.hex-spell-block');
      if (!block) return;
      const mode = modeBtn.dataset.spellMode;
      block.dataset.mode = mode;
      block.querySelectorAll('[data-spell-mode]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.spellMode === mode);
      });
      const flow = block.querySelector('.hex-spell-flow');
      const lines = block.querySelector('.hex-spell-lines');
      if (flow) flow.hidden = mode !== 'flow';
      if (lines) lines.hidden = mode !== 'lines';
      return;
    }

    // 2. Zappy 电流动画开关
    const zappyBtn = e.target.closest?.('[data-spell-zappy]');
    if (zappyBtn && isOwned(zappyBtn)) {
      const block = zappyBtn.closest('.hex-spell-block');
      if (block) zappy.toggle(block);
      return;
    }

    // 3. 复制 HexParse / 笔顺
    const copyBtn = e.target.closest?.('[data-copy-kind]');
    if (copyBtn && isOwned(copyBtn)) {
      const block = copyBtn.closest('.hex-spell-block');
      if (!block) return;
      const kind = copyBtn.dataset.copyKind;
      const text = kind === 'hexparse' ? block.dataset.hexparse : block.dataset.signatures;
      try {
        await navigator.clipboard.writeText(text || '');
        const orig = copyBtn.textContent;
        copyBtn.textContent = '已复制 ✓';
        setTimeout(() => { copyBtn.textContent = orig; }, 1400);
      } catch {
        showToast('复制失败，请检查浏览器剪贴板权限');
      }
      return;
    }

    // 4. 分步推演交互
    const traceStepBtn = e.target.closest?.('[data-trace-step]');
    if (traceStepBtn && isOwned(traceStepBtn)) {
      const block = traceStepBtn.closest('.hex-trace-block');
      if (block) updateTrace(block, Number(traceStepBtn.dataset.traceStep), false);
      return;
    }
    const tracePrev = e.target.closest?.('[data-trace-prev]');
    if (tracePrev && isOwned(tracePrev)) {
      const block = tracePrev.closest('.hex-trace-block');
      if (block) updateTrace(block, Number(block.dataset.current || 0) - 1, false);
      return;
    }
    const traceNext = e.target.closest?.('[data-trace-next]');
    if (traceNext && isOwned(traceNext)) {
      const block = traceNext.closest('.hex-trace-block');
      if (block) updateTrace(block, Number(block.dataset.current || 0) + 1, false);
      return;
    }
    const traceExp = e.target.closest?.('[data-trace-expand]');
    if (traceExp && isOwned(traceExp)) {
      const block = traceExp.closest('.hex-trace-block');
      if (block) updateTrace(block, Number(block.dataset.current || 0), block.dataset.expanded !== '1');
    }
  };

  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointerout', onPointerOut);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);
  root.addEventListener('contextmenu', onContextMenu);
  root.addEventListener('click', onClick);
  pop.addEventListener('pointerenter', onPopEnter);
  pop.addEventListener('pointerleave', onPopLeave);
  pop.addEventListener('click', onPopClick);

  const onScroll = () => {
    if (activeAnchor && pop.classList.contains('is-open')) {
      positionPopover(pop, activeAnchor);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });

  // 先用同步状态升级旧版 iota:*，数据就绪后再刷新一次补齐注册名反查
  upgradeLegacyIotas(root, () => currentIndex, isOwned);
  if (!currentIndex && root.querySelector('.hex-glyph, .hex-book-ref, .iota-pattern[data-iota]')) {
    loadHexData(opts).then((idx) => {
      if (disposed) return;
      currentIndex = idx;
      // 补齐已渲染字形的 data-reg 等元信息，无需重绘 SVG
      root.querySelectorAll('.hex-glyph').forEach((el) => {
        if (!isOwned(el) || el.dataset.reg) return;
        const angles = anglesFromSignature(el.dataset.angles || '') ?? [];
        const rec = typeof idx.bySignature === 'function' ? idx.bySignature(angles) : null;
        if (rec) {
          el.dataset.reg = rec.reg;
          if (!el.dataset.nameZh && rec.nameZh) el.dataset.nameZh = rec.nameZh;
          if (!el.dataset.nameEn && rec.nameEn) el.dataset.nameEn = rec.nameEn;
          if (!el.dataset.args && rec.args) el.dataset.args = rec.args;
          if (!el.dataset.mod && rec.mod) el.dataset.mod = rec.mod;
          if (!el.dataset.bookUrl && rec.bookUrl) el.dataset.bookUrl = rec.bookUrl;
          if (rec.greatSpell && !el.dataset.great) el.dataset.great = '1';
          const label = el.dataset.nameZh || el.dataset.nameEn;
          if (label) el.setAttribute('aria-label', label);
        }
      });
    });
  }

  return () => {
    disposed = true;
    clearHide();
    zappy.destroy();
    root.removeEventListener('pointerover', onPointerOver);
    root.removeEventListener('pointerout', onPointerOut);
    root.removeEventListener('focusin', onFocusIn);
    root.removeEventListener('focusout', onFocusOut);
    root.removeEventListener('contextmenu', onContextMenu);
    root.removeEventListener('click', onClick);
    pop.removeEventListener('pointerenter', onPopEnter);
    pop.removeEventListener('pointerleave', onPopLeave);
    pop.removeEventListener('click', onPopClick);
    window.removeEventListener('scroll', onScroll);
    pop.classList.remove('is-open');
    if (isElementRoot) {
      delete root.dataset.hexHydratedRoot;
    }
  };
}

export default hydrateHexContent;
