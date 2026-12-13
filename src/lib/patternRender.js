// HexTools 风格图案 SVG / Zappy 动画（对标 @hextools/renderer）
import { createNoise3D } from 'simplex-noise';
import { patternPoints } from './iotaRender.js';

const SQRT3 = Math.sqrt(3);
const coordToPx = (q, r, size) => [size * (SQRT3 * q + SQRT3 / 2 * r), size * 1.5 * r];

export function findDupIndices(pts) {
  const dedup = new Map();
  const found = new Set();
  for (let i = 0; i < pts.length; i++) {
    const key = `${pts[i][0]},${pts[i][1]}`;
    const prev = dedup.get(key);
    if (prev !== undefined) {
      found.add(i);
      found.add(prev);
    } else {
      dedup.set(key, i);
    }
  }
  return found;
}

/** 自交点沿切线内缩，提升重叠段可读性 */
export function readabilityPoints(px, dupIndices, offset = 0.22) {
  if (!dupIndices?.size) return px;
  const out = px.map((p) => [...p]);
  for (const i of dupIndices) {
    if (i <= 0 || i >= px.length - 1) continue;
    const prev = px[i - 1];
    const next = px[i + 1];
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    out[i][0] += (tx / len) * offset * 8;
    out[i][1] += (ty / len) * offset * 8;
  }
  return out;
}

function screenChannel(c) {
  return (c + 1) / 2;
}

function lerpColors(t, tail, head) {
  return [
    tail[0] + (head[0] - tail[0]) * t,
    tail[1] + (head[1] - tail[1]) * t,
    tail[2] + (head[2] - tail[2]) * t,
  ];
}

/**
 * @param {number} startDir
 * @param {number[]} angles
 * @param {{ size?: number, grid?: boolean, theme?: 'slate'|'light' }} opts
 */
export function patternToSvg(startDir, angles, opts = {}) {
  const size = opts.size ?? 14;
  const theme = opts.theme ?? 'slate';
  const showGrid = opts.grid ?? true;
  const tail = theme === 'slate' ? [0.25, 0.65, 1] : [0.45, 0.55, 0.95];
  const head = theme === 'slate' ? [0.95, 0.55, 0.85] : [0.55, 0.35, 0.75];
  const bg = theme === 'slate' ? '#1a2332' : '#ffffff';
  const dotColor = theme === 'slate' ? 'rgba(120,150,180,0.35)' : '#c8b7dc';

  const pts = patternPoints(startDir, angles);
  const dup = findDupIndices(pts);
  let px = pts.map(([q, r]) => coordToPx(q, r, size));
  px = readabilityPoints(px, dup);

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
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const pad = size * 1.35;
  const w = maxX - minX + pad * 2;
  const h = maxY - minY + pad * 2;
  const normStroke = Math.max(2.2, Math.min(5.5, Math.min(w, h) * 0.08));
  const glowW = normStroke * 2.2;
  const coreW = normStroke * 0.85;

  const toLocal = ([x, y]) => [x - cx + w / 2, y - cy + h / 2];

  const segments = [];
  for (let i = 0; i < px.length - 1; i++) {
    const [x1, y1] = toLocal(px[i]);
    const [x2, y2] = toLocal(px[i + 1]);
    const t = i / Math.max(1, px.length - 2);
    segments.push({ x1, y1, x2, y2, color: lerpColors(t, tail, head) });
  }

  const gridPat = showGrid
    ? `<defs><pattern id="hexgrid" width="${size * SQRT3}" height="${size * 1.5}" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="0.9" fill="${dotColor}"/><circle cx="${(size * SQRT3) / 2}" cy="${size * 0.75}" r="0.9" fill="${dotColor}"/></pattern></defs><rect width="100%" height="100%" fill="url(#hexgrid)"/>`
  : '';

  const glow = segments.map((s) => {
    const [r, g, b] = s.color.map(screenChannel);
    return `<line x1="${s.x1.toFixed(2)}" y1="${s.y1.toFixed(2)}" x2="${s.x2.toFixed(2)}" y2="${s.y2.toFixed(2)}" stroke="rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})" stroke-width="${glowW}" stroke-linecap="round" opacity="0.45"/>`;
  }).join('');

  const core = segments.map((s) => {
    const [r, g, b] = s.color;
    return `<line x1="${s.x1.toFixed(2)}" y1="${s.y1.toFixed(2)}" x2="${s.x2.toFixed(2)}" y2="${s.y2.toFixed(2)}" stroke="rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})" stroke-width="${coreW}" stroke-linecap="round"/>`;
  }).join('');

  const [sx, sy] = toLocal(px[0]);
  const startMarker = `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${coreW * 0.9}" fill="rgb(${Math.round(head[0] * 255)},${Math.round(head[1] * 255)},${Math.round(head[2] * 255)})" stroke="#fff" stroke-width="0.8"/>`;

  const nodeDots = px.slice(0, -1).map(([x, y], i) => {
    if (dup.has(i) && i !== 0) return '';
    const [lx, ly] = toLocal([x, y]);
    const c = lerpColors(i / Math.max(1, px.length - 2), tail, head);
    return `<circle cx="${lx.toFixed(2)}" cy="${ly.toFixed(2)}" r="${coreW * 0.55}" fill="rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})"/>`;
  }).join('');

  return {
    svg: `<svg viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" xmlns="http://www.w3.org/2000/svg" role="img">` +
      `<rect width="100%" height="100%" fill="${bg}" rx="4"/>` +
      gridPat +
      glow +
      core +
      nodeDots +
      startMarker +
      `</svg>`,
    width: w,
    height: h,
  };
}

const noise3d = createNoise3D();

/** Canvas2D Zappy 电流动画 */
export function drawZappyPattern(canvas, startDir, angles, timestamp, opts = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = opts.size ?? 18;
  const pts = patternPoints(startDir, angles);
  const dup = findDupIndices(pts);
  let px = pts.map(([q, r]) => coordToPx(q, r, size));
  px = readabilityPoints(px, dup, 0.18);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of px) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const pad = size * 1.4;
  const w = maxX - minX + pad * 2;
  const h = maxY - minY + pad * 2;
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  ctx.fillStyle = '#1a2332';
  ctx.fillRect(0, 0, w, h);

  const zSeed = timestamp / 50;
  const zappy = [];
  zappy.push(px[0]);
  for (let i = 0; i < px.length - 1; i++) {
    const [x1, y1] = px[i];
    const [x2, y2] = px[i + 1];
    const hops = 8;
    for (let j = 1; j <= hops; j++) {
      const p = j / (hops + 1);
      let x = x1 + (x2 - x1) * p;
      let y = y1 + (y2 - y1) * p;
      const theta = noise3d(i + p - zSeed * 0.1, 1337, 0) * Math.PI * 2;
      const r = noise3d(i + p - zSeed * 0.1, 69420, 1) * size * 0.35;
      x += Math.cos(theta) * r;
      y += Math.sin(theta) * r;
      zappy.push([x, y]);
    }
    zappy.push(px[i + 1]);
  }

  const toLocal = ([x, y]) => [x - cx + w / 2, y - cy + h / 2];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < zappy.length - 1; i++) {
    const t = i / Math.max(1, zappy.length - 2);
    const col = lerpColors(t, [0.25, 0.65, 1], [0.95, 0.55, 0.85]);
    const [x1, y1] = toLocal(zappy[i]);
    const [x2, y2] = toLocal(zappy[i + 1]);
    ctx.strokeStyle = `rgba(${Math.round(col[0] * 255)},${Math.round(col[1] * 255)},${Math.round(col[2] * 255)},0.35)`;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = `rgb(${Math.round(col[0] * 255)},${Math.round(col[1] * 255)},${Math.round(col[2] * 255)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
}