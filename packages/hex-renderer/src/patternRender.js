// @hexcasting-cn/hex-renderer — 统一图案渲染核心
// 1. renderPatternGlyphSvg / renderPatternGlyphMetrics: 教程页无黑底、统一真实网格比例、主题响应 CSS 变量渐变 SVG
// 2. patternToSvg: /patterns 检索页经典 HexTools 石板卡片 SVG
// 3. drawZappyPattern: HiDPI Canvas2D Zappy 电流动画（同时支持透明教程底与石板底）
import { createNoise3D } from 'simplex-noise';
import { patternPoints } from './patternKeys.js';

const SQRT3 = Math.sqrt(3);
let svgUid = 0;

export const coordToPx = (q, r, size) => [
  size * (SQRT3 * q + (SQRT3 / 2) * r),
  size * 1.5 * r,
];

/** 找出重复访问的格点索引（对应 HexTools findDupIndices） */
export function findDupIndices(pts) {
  const seen = new Map();
  const dups = new Set();
  for (let i = 0; i < pts.length; i++) {
    const key = `${pts[i][0]},${pts[i][1]}`;
    const prev = seen.get(key);
    if (prev !== undefined) {
      dups.add(i);
      dups.add(prev);
    } else {
      seen.set(key, i);
    }
  }
  return dups;
}

/** 在重复经过的顶点处沿线段方向收短进出端点，保持六边形网格几何不畸变 */
export function buildReadableSegments(px, dupIndices, trimRatio = 0.14) {
  const segs = [];
  for (let i = 0; i < px.length - 1; i++) {
    const [x1, y1] = px[i];
    const [x2, y2] = px[i + 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const tStart = dupIndices.has(i) && i > 0 ? trimRatio : 0;
    const tEnd = dupIndices.has(i + 1) && i + 1 < px.length - 1 ? trimRatio : 0;
    segs.push({
      x1: x1 + dx * tStart,
      y1: y1 + dy * tStart,
      x2: x2 - dx * tEnd,
      y2: y2 - dy * tEnd,
      index: i,
    });
  }
  return segs;
}

function screenChannel(c) {
  return (c + 1) / 2;
}

function lerpColor(t, tail, head) {
  return [
    tail[0] + (head[0] - tail[0]) * t,
    tail[1] + (head[1] - tail[1]) * t,
    tail[2] + (head[2] - tail[2]) * t,
  ];
}

function rgbStr([r, g, b]) {
  return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
}

function rgbaStr([r, g, b], a) {
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
}

// 经典 Hex 石板配色（用于 /patterns 卡片和默认石板模式）
const SLATE_PALETTE = {
  tail: [0.38, 0.85, 0.98],
  head: [0.92, 0.50, 0.96],
  great: [0.85, 0.62, 1.0],
  bg: '#121626',
  dot: 'rgba(164, 184, 224, 0.24)',
  dotVertex: 'rgba(226, 236, 255, 0.72)',
};

// 透明教程底亮/暗配色（仅 Canvas2D Zappy 使用；SVG 走 CSS color-mix 变量实时响应主题）
const LIGHT_TUTORIAL_PALETTE = {
  tail: [0.06, 0.44, 0.76],
  head: [0.68, 0.14, 0.56],
  great: [0.49, 0.23, 0.93],
  dot: 'rgba(109, 40, 217, 0.65)',
  start: '#be185d',
};

const DARK_TUTORIAL_PALETTE = {
  tail: [0.38, 0.85, 0.98],
  head: [0.92, 0.50, 0.96],
  great: [0.85, 0.62, 1.0],
  dot: 'rgba(233, 213, 255, 0.78)',
  start: '#38bdf8',
};

function computeBounds(px, size, padScale = 1.15) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of px) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const pad = size * padScale;
  const w = Math.max(size * 2.2, maxX - minX + pad * 2);
  const h = Math.max(size * 2.2, maxY - minY + pad * 2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return { w, h, cx, cy, minX, maxX, minY, maxY };
}

/**
 * 渲染透明底、统一真实网格比例、主题实时响应的 HexTools 风格纯字形 SVG（含尺寸信息）。
 * - 使用 CSS color-mix(in srgb, var(--hex-pat-tail) P%, var(--hex-pat-head)) 实时响应亮/暗主题切换
 * - 无黑色背景、无圆角矩形外框、无行内文字名称
 */
export function renderPatternGlyphMetrics(startDir, angles, opts = {}) {
  const pxPerStep = opts.pxPerStep ?? 12;
  const greatSpell = Boolean(opts.greatSpell);
  const pts = patternPoints(startDir, angles);
  const dup = findDupIndices(pts);
  const px = pts.map(([q, r]) => coordToPx(q, r, pxPerStep));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of px) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const pad = Math.max(3, pxPerStep * 0.42);
  const w = Math.max(maxX - minX + pad * 2, pxPerStep * 0.95);
  const h = Math.max(maxY - minY + pad * 2, pxPerStep * 0.95);
  const vb = `${(minX - pad).toFixed(1)} ${(minY - pad).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;

  const segs = buildReadableSegments(px, dup, greatSpell ? 0.08 : 0.14);
  const denom = Math.max(1, segs.length - 1);
  const sw = Math.max(1.5, pxPerStep * 0.155);
  const glowSw = sw * 2.25;

  const segStroke = (index) => {
    if (greatSpell) return 'var(--hex-pat-great)';
    const t = segs.length <= 1 ? 0.5 : index / denom;
    const tailPct = Math.round((1 - t) * 100);
    return `color-mix(in srgb, var(--hex-pat-tail) ${tailPct}%, var(--hex-pat-head))`;
  };

  const glowLines = segs
    .map(
      (s) =>
        `<line x1="${s.x1.toFixed(1)}" y1="${s.y1.toFixed(1)}" x2="${s.x2.toFixed(1)}" y2="${s.y2.toFixed(1)}" ` +
        `stroke="${segStroke(s.index)}" stroke-width="${glowSw.toFixed(2)}" stroke-linecap="round" opacity="var(--hex-pat-glow-opacity)"/>`,
    )
    .join('');

  const coreLines = segs
    .map(
      (s) =>
        `<line x1="${s.x1.toFixed(1)}" y1="${s.y1.toFixed(1)}" x2="${s.x2.toFixed(1)}" y2="${s.y2.toFixed(1)}" ` +
        `stroke="${segStroke(s.index)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round"/>`,
    )
    .join('');

  // 较大字号且非卓越法术时绘制精巧走向箭头
  let chevrons = '';
  if (pxPerStep >= 13 && !greatSpell && segs.length <= 28 && !opts.compact) {
    const arrowLen = sw * 1.15;
    chevrons = segs
      .map((s) => {
        const mx = (s.x1 + s.x2) / 2;
        const my = (s.y1 + s.y2) / 2;
        const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
        const a1 = ang + Math.PI * 0.78;
        const a2 = ang - Math.PI * 0.78;
        const p1x = mx + Math.cos(a1) * arrowLen;
        const p1y = my + Math.sin(a1) * arrowLen;
        const p2x = mx + Math.cos(a2) * arrowLen;
        const p2y = my + Math.sin(a2) * arrowLen;
        return `<polyline points="${p1x.toFixed(1)},${p1y.toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="none" stroke="var(--hex-pat-chevron, #ffffff)" stroke-width="${(sw * 0.38).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.72"/>`;
      })
      .join('');
  }

  // 去重后的顶点圆点
  const seenVert = new Set();
  const dotR = Math.max(0.95, pxPerStep * 0.085);
  const dots = [];
  for (let i = 0; i < px.length; i++) {
    const k = `${pts[i][0]},${pts[i][1]}`;
    if (seenVert.has(k)) continue;
    seenVert.add(k);
    dots.push(`<circle cx="${px[i][0].toFixed(1)}" cy="${px[i][1].toFixed(1)}" r="${dotR.toFixed(2)}" fill="var(--hex-pat-dot)" opacity="0.82"/>`);
  }

  // 起点标识（卓越法术隐藏起点以防剧透笔顺）
  let startMarker = '';
  if (!greatSpell && px.length > 0) {
    const [sx, sy] = px[0];
    const startR = Math.max(1.85, pxPerStep * 0.165);
    startMarker =
      `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${(startR * 1.48).toFixed(2)}" fill="var(--hex-pat-start)" opacity="0.22"/>` +
      `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${startR.toFixed(2)}" fill="var(--hex-pat-start)"/>`;
  }

  const svg =
    `<svg class="hex-glyph-svg" width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="${vb}" ` +
    `xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `${glowLines}${coreLines}${chevrons}${dots.join('')}${startMarker}</svg>`;

  return { svg, width: w, height: h };
}

/** 渲染透明底纯字形 SVG 字符串（向后兼容 PR #5 签名） */
export function renderPatternGlyphSvg(startDir, angles, opts = {}) {
  return renderPatternGlyphMetrics(startDir, angles, opts).svg;
}

/**
 * 渲染经典 HexTools 风格石板卡片 SVG（用于 /patterns 检索页面）
 */
export function patternToSvg(startDir, angles, opts = {}) {
  const size = opts.size ?? 18;
  const showGrid = opts.grid ?? true;
  const greatSpell = Boolean(opts.greatSpell);
  const compact = Boolean(opts.compact);

  const pts = patternPoints(startDir, angles);
  const dup = findDupIndices(pts);
  const px = pts.map(([q, r]) => coordToPx(q, r, size));
  const { w, h, cx, cy } = computeBounds(px, size);
  const toLocal = ([x, y]) => [x - cx + w / 2, y - cy + h / 2];

  const span = Math.max(w, h);
  const baseStroke = Math.max(size * 0.14, span * (compact ? 0.038 : 0.022));
  const glowW = baseStroke * 2.35;
  const coreW = baseStroke * 0.92;

  const rawSegs = buildReadableSegments(px, dup, greatSpell ? 0.08 : 0.14);
  const segCount = Math.max(1, rawSegs.length - 1);
  const segs = rawSegs.map((s) => {
    const [x1, y1] = toLocal([s.x1, s.y1]);
    const [x2, y2] = toLocal([s.x2, s.y2]);
    const t = rawSegs.length <= 1 ? 0.5 : s.index / segCount;
    const color = greatSpell ? SLATE_PALETTE.great : lerpColor(t, SLATE_PALETTE.tail, SLATE_PALETTE.head);
    return { x1, y1, x2, y2, color };
  });

  const uid = `hg${++svgUid}`;
  const patW = size * SQRT3;
  const patH = size * 1.5;
  const dotR = Math.max(0.75, coreW * 0.28);
  const gridPat = showGrid
    ? `<defs><pattern id="${uid}" width="${patW.toFixed(2)}" height="${patH.toFixed(2)}" patternUnits="userSpaceOnUse">` +
      `<circle cx="0" cy="0" r="${dotR.toFixed(2)}" fill="${SLATE_PALETTE.dot}"/>` +
      `<circle cx="${(patW / 2).toFixed(2)}" cy="${(patH / 2).toFixed(2)}" r="${dotR.toFixed(2)}" fill="${SLATE_PALETTE.dot}"/>` +
      `</pattern></defs><rect width="100%" height="100%" fill="url(#${uid})"/>`
    : '';

  const glowLines = segs
    .map(
      (s) =>
        `<line x1="${s.x1.toFixed(2)}" y1="${s.y1.toFixed(2)}" x2="${s.x2.toFixed(2)}" y2="${s.y2.toFixed(2)}" ` +
        `stroke="${rgbStr(s.color.map(screenChannel))}" stroke-width="${glowW.toFixed(2)}" stroke-linecap="round" opacity="0.34"/>`,
    )
    .join('');

  const coreLines = segs
    .map(
      (s) =>
        `<line x1="${s.x1.toFixed(2)}" y1="${s.y1.toFixed(2)}" x2="${s.x2.toFixed(2)}" y2="${s.y2.toFixed(2)}" ` +
        `stroke="${rgbStr(s.color)}" stroke-width="${coreW.toFixed(2)}" stroke-linecap="round"/>`,
    )
    .join('');

  let chevrons = '';
  if (!compact && !greatSpell && segs.length <= 36) {
    const arrowLen = coreW * 1.35;
    chevrons = segs
      .map((s) => {
        const mx = (s.x1 + s.x2) / 2;
        const my = (s.y1 + s.y2) / 2;
        const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
        const a1 = ang + Math.PI * 0.78;
        const a2 = ang - Math.PI * 0.78;
        const p1x = mx + Math.cos(a1) * arrowLen;
        const p1y = my + Math.sin(a1) * arrowLen;
        const p2x = mx + Math.cos(a2) * arrowLen;
        const p2y = my + Math.sin(a2) * arrowLen;
        return `<polyline points="${p1x.toFixed(1)},${p1y.toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="none" stroke="#ffffff" stroke-width="${(coreW * 0.42).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.72"/>`;
      })
      .join('');
  }

  const seenVert = new Set();
  const nodeDots = [];
  for (let i = 0; i < px.length; i++) {
    const k = `${pts[i][0]},${pts[i][1]}`;
    if (seenVert.has(k)) continue;
    seenVert.add(k);
    const [lx, ly] = toLocal(px[i]);
    const r = coreW * 0.46;
    nodeDots.push(`<circle cx="${lx.toFixed(2)}" cy="${ly.toFixed(2)}" r="${r.toFixed(2)}" fill="${SLATE_PALETTE.dotVertex}"/>`);
  }

  let startMarker = '';
  if (!greatSpell && px.length > 0) {
    const [sx, sy] = toLocal(px[0]);
    const sr = coreW * 0.95;
    startMarker =
      `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${(sr * 1.45).toFixed(2)}" fill="${rgbStr(SLATE_PALETTE.tail)}" opacity="0.28"/>` +
      `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${sr.toFixed(2)}" fill="${SLATE_PALETTE.bg}" stroke="${rgbStr(SLATE_PALETTE.tail)}" stroke-width="${(coreW * 0.55).toFixed(2)}"/>`;
  }

  const svg =
    `<svg width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">` +
    `<rect width="100%" height="100%" fill="${SLATE_PALETTE.bg}" rx="6"/>` +
    gridPat +
    glowLines +
    coreLines +
    chevrons +
    nodeDots.join('') +
    startMarker +
    `</svg>`;

  return { svg, width: w, height: h };
}

const noise3d = createNoise3D();

/**
 * HiDPI Canvas2D Zappy 电流动画。
 * - 默认 transparent: false（/patterns 深色石板卡片）
 * - transparent: true 时适配教程页无黑底连续法术块（统一 pxPerStep 网格比例，亮/暗主题自适应）
 */
export function drawZappyPattern(canvas, startDir, angles, timestamp, opts = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const transparent = Boolean(opts.transparent);
  const dark = Boolean(opts.dark);
  const greatSpell = Boolean(opts.greatSpell);
  const size = opts.pxPerStep ?? opts.size ?? (transparent ? 14 : 24);

  const pts = patternPoints(startDir, angles);
  const dup = findDupIndices(pts);
  const px = pts.map(([q, r]) => coordToPx(q, r, size));

  let w;
  let h;
  let cx;
  let cy;
  let minX;
  let minY;
  if (transparent) {
    minX = Infinity;
    minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of px) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const pad = Math.max(3, size * 0.42);
    w = Math.max(maxX - minX + pad * 2, size * 0.95);
    h = Math.max(maxY - minY + pad * 2, size * 0.95);
    cx = (minX + maxX) / 2;
    cy = (minY + maxY) / 2;
  } else {
    ({ w, h, cx, cy } = computeBounds(px, size));
  }

  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
  const cssW = transparent ? w : Math.min(340, Math.max(180, Math.ceil(w)));
  const scale = cssW / w;
  const cssH = transparent ? h : Math.ceil(h * scale);

  const targetW = Math.max(1, Math.round(cssW * dpr));
  const targetH = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
    canvas.style.width = `${cssW.toFixed(1)}px`;
    canvas.style.height = `${cssH.toFixed(1)}px`;
  }

  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  if (transparent) {
    ctx.clearRect(0, 0, w, h);
  } else {
    ctx.fillStyle = SLATE_PALETTE.bg;
    ctx.fillRect(0, 0, w, h);
  }

  const toLocal = ([x, y]) => [x - cx + w / 2, y - cy + h / 2];

  // 仅石板模式画背景网格点阵
  if (!transparent) {
    const radius = Math.min(18, Math.ceil(Math.max(w, h) / size));
    ctx.fillStyle = SLATE_PALETTE.dot;
    for (let dq = -radius; dq <= radius; dq++) {
      for (let dr = -radius; dr <= radius; dr++) {
        const [gx, gy] = toLocal(coordToPx(dq, dr, size));
        if (gx < -4 || gx > w + 4 || gy < -4 || gy > h + 4) continue;
        ctx.beginPath();
        ctx.arc(gx, gy, Math.max(1, size * 0.055), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const palette = transparent
    ? (dark ? DARK_TUTORIAL_PALETTE : LIGHT_TUTORIAL_PALETTE)
    : SLATE_PALETTE;
  const glowAlpha = transparent ? (dark ? 0.34 : 0.18) : 0.34;
  const rawSegs = buildReadableSegments(px, dup, greatSpell ? 0.08 : 0.14);
  const zSeed = timestamp / 900;
  const span = Math.max(w, h);
  const baseStroke = transparent
    ? Math.max(1.5, size * 0.155)
    : Math.max(size * 0.13, span * 0.02);
  const hops = transparent ? 6 : 7;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const segTotal = Math.max(1, rawSegs.length - 1);
  for (const s of rawSegs) {
    const t = rawSegs.length <= 1 ? 0.5 : s.index / segTotal;
    const col = greatSpell ? palette.great : lerpColor(t, palette.tail, palette.head);
    const [x1, y1] = toLocal([s.x1, s.y1]);
    const [x2, y2] = toLocal([s.x2, s.y2]);

    const poly = [[x1, y1]];
    for (let j = 1; j <= hops; j++) {
      const p = j / (hops + 1);
      const bx = x1 + (x2 - x1) * p;
      const by = y1 + (y2 - y1) * p;
      const envelope = Math.sin(p * Math.PI);
      const n1 = noise3d(s.index * 0.9 + p, 13.37, zSeed);
      const n2 = noise3d(s.index * 0.9 + p, 69.42, zSeed);
      const amp = size * (transparent ? 0.13 : 0.14) * envelope;
      poly.push([bx + n1 * amp, by + n2 * amp]);
    }
    poly.push([x2, y2]);

    ctx.strokeStyle = rgbaStr(transparent && !dark ? col : col.map(screenChannel), glowAlpha);
    ctx.lineWidth = baseStroke * 2.3;
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k][0], poly[k][1]);
    ctx.stroke();

    ctx.strokeStyle = rgbStr(col);
    ctx.lineWidth = transparent ? baseStroke : baseStroke * 0.9;
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k][0], poly[k][1]);
    ctx.stroke();
  }

  if (transparent) {
    const seenVert = new Set();
    const dotR = Math.max(0.95, size * 0.085);
    ctx.fillStyle = palette.dot;
    for (let i = 0; i < px.length; i++) {
      const k = `${pts[i][0]},${pts[i][1]}`;
      if (seenVert.has(k)) continue;
      seenVert.add(k);
      const [lx, ly] = toLocal(px[i]);
      ctx.beginPath();
      ctx.arc(lx, ly, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (!greatSpell && px.length > 0) {
    const [sx, sy] = toLocal(px[0]);
    if (transparent) {
      const startR = Math.max(1.85, size * 0.165);
      ctx.fillStyle = palette.start;
      ctx.beginPath();
      ctx.arc(sx, sy, startR, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const sr = baseStroke * 0.95;
      ctx.fillStyle = SLATE_PALETTE.bg;
      ctx.strokeStyle = rgbStr(SLATE_PALETTE.tail);
      ctx.lineWidth = baseStroke * 0.55;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
