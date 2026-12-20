// @hexcasting-cn/hex-renderer
// 同构图案与 Iota 渲染核心（零后端、无黑底、统一真实网格比例）
// 参考主站 src/lib/patternRender.js 的 HexTools 风格分段渐变与交叉顶点可读性收短，
// 后续阶段将进一步整合 HiDPI Canvas2D Zappy 动画与 Astro remark 插件。

export const HEX_DIRS = [
  [1, -1], // 0 NORTH_EAST
  [1, 0],  // 1 EAST
  [0, 1],  // 2 SOUTH_EAST
  [-1, 1], // 3 SOUTH_WEST
  [-1, 0], // 4 WEST
  [0, -1], // 5 NORTH_WEST
];

export const DIR_NAMES = ['NORTH_EAST', 'EAST', 'SOUTH_EAST', 'SOUTH_WEST', 'WEST', 'NORTH_WEST'];
export const DIR_SHORT = ['NE', 'E', 'SE', 'SW', 'W', 'NW'];
export const ANGLE_TO_CHAR = ['w', 'e', 'd', 's', 'a', 'q'];
export const CHAR_TO_ANGLE = { w: 0, e: 1, d: 2, s: 3, a: 4, q: 5 };

const SQRT3 = Math.sqrt(3);

export function patternPoints(startDir, angles) {
  let d = ((startDir % 6) + 6) % 6;
  let q = 0;
  let r = 0;
  const pts = [[0, 0]];
  for (const a of angles) {
    const v = HEX_DIRS[d];
    q += v[0];
    r += v[1];
    pts.push([q, r]);
    d = ((d + a) % 6 + 6) % 6;
  }
  const last = HEX_DIRS[d];
  pts.push([q + last[0], r + last[1]]);
  return pts;
}

function findDupIndices(pts) {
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

function lerpRgb(t, a, b) {
  const r = Math.round((a[0] + (b[0] - a[0]) * t) * 255);
  const g = Math.round((a[1] + (b[1] - a[1]) * t) * 255);
  const bl = Math.round((a[2] + (b[2] - a[2]) * t) * 255);
  return `rgb(${r},${g},${bl})`;
}

/**
 * 渲染透明底、统一真实网格比例的 HexTools 风格渐变 SVG。
 * - 不绘制黑色背景，不强制缩放扭曲不同大小的图案
 * - 在交叉顶点应用 readabilityOffset 收短，保留起笔到收笔方向渐变
 */
export function renderPatternGlyphSvg(startDir, angles, opts = {}) {
  const pxPerStep = opts.pxPerStep ?? 14;
  const dark = Boolean(opts.dark);
  const pts = patternPoints(startDir, angles);
  const dup = findDupIndices(pts);
  const px = pts.map(([q, r]) => [
    pxPerStep * (SQRT3 * q + (SQRT3 / 2) * r),
    pxPerStep * 1.5 * r,
  ]);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of px) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const pad = Math.max(3, pxPerStep * 0.38);
  const w = Math.max(maxX - minX + pad * 2, pxPerStep * 0.9);
  const h = Math.max(maxY - minY + pad * 2, pxPerStep * 0.9);
  const vb = `${(minX - pad).toFixed(1)} ${(minY - pad).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;

  const tail = dark ? [0.38, 0.85, 0.98] : [0.15, 0.45, 0.78];
  const head = dark ? [0.92, 0.50, 0.96] : [0.68, 0.16, 0.58];
  const segs = buildReadableSegments(px, dup, 0.14);
  const denom = Math.max(1, segs.length - 1);
  const sw = Math.max(1.5, pxPerStep * 0.14);
  const glowSw = sw * 2.15;

  const glowLines = segs
    .map((s) => {
      const t = segs.length <= 1 ? 0.5 : s.index / denom;
      return `<line x1="${s.x1.toFixed(1)}" y1="${s.y1.toFixed(1)}" x2="${s.x2.toFixed(1)}" y2="${s.y2.toFixed(1)}" stroke="${lerpRgb(t, tail, head)}" stroke-width="${glowSw.toFixed(2)}" stroke-linecap="round" opacity="${dark ? '0.28' : '0.16'}"/>`;
    })
    .join('');

  const coreLines = segs
    .map((s) => {
      const t = segs.length <= 1 ? 0.5 : s.index / denom;
      return `<line x1="${s.x1.toFixed(1)}" y1="${s.y1.toFixed(1)}" x2="${s.x2.toFixed(1)}" y2="${s.y2.toFixed(1)}" stroke="${lerpRgb(t, tail, head)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round"/>`;
    })
    .join('');

  const [sx, sy] = px[0];
  const dotR = Math.max(1.0, pxPerStep * 0.08);
  const startR = Math.max(1.9, pxPerStep * 0.16);
  const dots = px
    .slice(1)
    .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${dotR.toFixed(1)}" fill="var(--hex-pat-dot)" opacity="0.82"/>`)
    .join('');

  return `<svg width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${glowLines}${coreLines}${dots}<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${startR.toFixed(2)}" fill="var(--hex-pat-start)"/></svg>`;
}
