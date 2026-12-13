// HexTools 风格图案渲染器（SVG + HiDPI Canvas2D Zappy 动画）
// 参考 object-Object/HexTools (@hextools/renderer renderLib.ts)
import { createNoise3D } from 'simplex-noise';
import { patternPoints } from './iotaRender.js';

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

/**
 * 对应 HexTools daisyChain / readabilityOffset：
 * 在重复经过的顶点处沿线段方向收短进出端点，保持六边形网格几何不畸变。
 */
function buildReadableSegments(px, dupIndices, trimRatio = 0.14) {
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

// 经典 Hex 石板配色：青蓝起笔 -> 薰衣草紫 -> 霓虹粉收笔
const PALETTE = {
  tail: [0.38, 0.85, 0.98],
  head: [0.92, 0.50, 0.96],
  great: [0.85, 0.62, 1.0],
  bg: '#121626',
  dot: 'rgba(164, 184, 224, 0.24)',
  dotVertex: 'rgba(226, 236, 255, 0.72)',
};

function computeBounds(px, size) {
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
  const pad = size * 1.15;
  const w = Math.max(size * 2.6, maxX - minX + pad * 2);
  const h = Math.max(size * 2.6, maxY - minY + pad * 2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return { w, h, cx, cy, minX, maxX, minY, maxY };
}

/**
 * 渲染高质量 HexTools 风格 SVG
 * @param {number} startDir
 * @param {number[]} angles
 * @param {{ size?: number, grid?: boolean, greatSpell?: boolean, compact?: boolean }} opts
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

  // 按最大边长归一化线宽，避免 40-80 段卓越法术在缩略图里塌缩成细丝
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
    const color = greatSpell ? PALETTE.great : lerpColor(t, PALETTE.tail, PALETTE.head);
    return { x1, y1, x2, y2, color };
  });

  const uid = `hg${++svgUid}`;
  const patW = size * SQRT3;
  const patH = size * 1.5;
  const dotR = Math.max(0.75, coreW * 0.28);
  const gridPat = showGrid
    ? `<defs><pattern id="${uid}" width="${patW.toFixed(2)}" height="${patH.toFixed(2)}" patternUnits="userSpaceOnUse">` +
      `<circle cx="0" cy="0" r="${dotR.toFixed(2)}" fill="${PALETTE.dot}"/>` +
      `<circle cx="${(patW / 2).toFixed(2)}" cy="${(patH / 2).toFixed(2)}" r="${dotR.toFixed(2)}" fill="${PALETTE.dot}"/>` +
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

  // 非紧凑模式且非卓越法术时绘制精巧的走向小箭头（每段中点）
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

  // 节点圆点（去重渲染）
  const seenVert = new Set();
  const nodeDots = [];
  for (let i = 0; i < px.length; i++) {
    const k = `${pts[i][0]},${pts[i][1]}`;
    if (seenVert.has(k)) continue;
    seenVert.add(k);
    const [lx, ly] = toLocal(px[i]);
    const r = coreW * 0.46;
    nodeDots.push(`<circle cx="${lx.toFixed(2)}" cy="${ly.toFixed(2)}" r="${r.toFixed(2)}" fill="${PALETTE.dotVertex}"/>`);
  }

  // 起点标识：外环 + 亮芯（卓越法术隐藏起点以防剧透笔顺）
  let startMarker = '';
  if (!greatSpell && px.length > 0) {
    const [sx, sy] = toLocal(px[0]);
    const sr = coreW * 0.95;
    startMarker =
      `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${(sr * 1.45).toFixed(2)}" fill="${rgbStr(PALETTE.tail)}" opacity="0.28"/>` +
      `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${sr.toFixed(2)}" fill="${PALETTE.bg}" stroke="${rgbStr(PALETTE.tail)}" stroke-width="${(coreW * 0.55).toFixed(2)}"/>`;
  }

  const svg =
    `<svg width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">` +
    `<rect width="100%" height="100%" fill="${PALETTE.bg}" rx="6"/>` +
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

/** HiDPI Canvas2D Zappy 电流动画（带网格点、双层光晕与起点标识） */
export function drawZappyPattern(canvas, startDir, angles, timestamp, opts = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const size = opts.size ?? 24;
  const greatSpell = Boolean(opts.greatSpell);
  const pts = patternPoints(startDir, angles);
  const dup = findDupIndices(pts);
  const px = pts.map(([q, r]) => coordToPx(q, r, size));
  const { w, h, cx, cy } = computeBounds(px, size);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.min(340, Math.max(180, Math.ceil(w)));
  const scale = cssW / w;
  const cssH = Math.ceil(h * scale);

  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
  }

  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, w, h);

  // 绘制背景六边形点阵
  const toLocal = ([x, y]) => [x - cx + w / 2, y - cy + h / 2];
  const radius = Math.min(18, Math.ceil(Math.max(w, h) / size));
  ctx.fillStyle = PALETTE.dot;
  for (let dq = -radius; dq <= radius; dq++) {
    for (let dr = -radius; dr <= radius; dr++) {
      const [gx, gy] = toLocal(coordToPx(dq, dr, size));
      if (gx < -4 || gx > w + 4 || gy < -4 || gy > h + 4) continue;
      ctx.beginPath();
      ctx.arc(gx, gy, Math.max(1, size * 0.055), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const rawSegs = buildReadableSegments(px, dup, greatSpell ? 0.08 : 0.14);
  const zSeed = timestamp / 900;
  const span = Math.max(w, h);
  const baseStroke = Math.max(size * 0.13, span * 0.02);
  const hops = 7;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const segTotal = Math.max(1, rawSegs.length - 1);
  for (const s of rawSegs) {
    const t = rawSegs.length <= 1 ? 0.5 : s.index / segTotal;
    const col = greatSpell ? PALETTE.great : lerpColor(t, PALETTE.tail, PALETTE.head);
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
      const amp = size * 0.14 * envelope;
      poly.push([bx + n1 * amp, by + n2 * amp]);
    }
    poly.push([x2, y2]);

    // 外层光晕
    ctx.strokeStyle = rgbaStr(col.map(screenChannel), 0.34);
    ctx.lineWidth = baseStroke * 2.4;
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k][0], poly[k][1]);
    ctx.stroke();

    // 内层亮芯
    ctx.strokeStyle = rgbStr(col);
    ctx.lineWidth = baseStroke * 0.9;
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k][0], poly[k][1]);
    ctx.stroke();
  }

  if (!greatSpell && px.length > 0) {
    const [sx, sy] = toLocal(px[0]);
    const sr = baseStroke * 0.95;
    ctx.fillStyle = PALETTE.bg;
    ctx.strokeStyle = rgbStr(PALETTE.tail);
    ctx.lineWidth = baseStroke * 0.55;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
