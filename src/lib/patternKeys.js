// 图案几何键：规范无向边集（忽略起点与走向）、签名碰撞、画板匹配
import { patternPoints } from './iotaRender.js';

const HEX_DIRS = [
  [1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1],
];
const CHAR_INDEX = { w: 0, e: 1, d: 2, s: 3, a: 4, q: 5 };
const DIR_SHORT = ['ne', 'e', 'se', 'sw', 'w', 'nw'];
const DIR_NAMES = ['NORTH_EAST', 'EAST', 'SOUTH_EAST', 'SOUTH_WEST', 'WEST', 'NORTH_WEST'];

/** 轴向坐标绕原点顺时针旋转 60° × times */
export function rotateAxial(q, r, times) {
  let x = q;
  let z = r;
  let y = -x - z;
  const t = ((times % 6) + 6) % 6;
  for (let i = 0; i < t; i++) {
    const nx = -z;
    const nz = -y;
    const ny = -x;
    x = nx;
    z = nz;
    y = ny;
  }
  return [x, z];
}

function undirectedEdge(a, b) {
  const ak = `${a[0]},${a[1]}`;
  const bk = `${b[0]},${b[1]}`;
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

function edgesKey(pts) {
  if (pts.length < 2) return '';
  const edges = [];
  for (let i = 0; i < pts.length - 1; i++) edges.push(undirectedEdge(pts[i], pts[i + 1]));
  edges.sort();
  return edges.join(';');
}

function normalizePoints(pts) {
  const minQ = Math.min(...pts.map((p) => p[0]));
  const minR = Math.min(...pts.map((p) => p[1]));
  return pts.map(([q, r]) => [q - minQ, r - minR]);
}

/** 忽略起点与绘制方向的无向边集规范签名 */
export function canonicalKey(startDir, angles) {
  const pts = patternPoints(startDir, angles);
  let best = null;
  for (let rot = 0; rot < 6; rot++) {
    const rotated = pts.map(([q, r]) => rotateAxial(q, r, rot));
    for (const variant of [rotated, [...rotated].reverse()]) {
      const key = edgesKey(normalizePoints(variant));
      if (key && (best === null || key < best)) best = key;
    }
  }
  return best ?? edgesKey(normalizePoints(pts));
}

/** 画板局部笔画 → 规范键（可能未完成图案） */
export function canonicalKeyFromCoords(coords) {
  if (!coords?.length) return '';
  const pts = coords.map((c) => [c.q, c.r]);
  let best = null;
  for (let rot = 0; rot < 6; rot++) {
    const rotated = pts.map(([q, r]) => rotateAxial(q, r, rot));
    for (const variant of [rotated, [...rotated].reverse()]) {
      const key = edgesKey(normalizePoints(variant));
      if (key && (best === null || key < best)) best = key;
    }
  }
  return best ?? edgesKey(normalizePoints(pts));
}

export function signatureChars(angles) {
  return angles.map((a) => Object.keys(CHAR_INDEX).find((k) => CHAR_INDEX[k] === a) ?? '').join('');
}

export function signatureWrapped(startDir, angles) {
  const d = ((startDir % 6) + 6) % 6;
  return `{${DIR_NAMES[d]},${signatureChars(angles)}}`;
}

/** `{DIR, sig}` / 缩写 `ne qaq` 解析 → { startDir, angles } | null */
export function parseSignatureQuery(q) {
  const raw = q.trim();
  let m = raw.match(/^\{\s*([A-Za-z_]+)\s*,\s*([wasdqe]+)\s*\}$/i);
  if (m) {
    const d = DIR_NAMES.indexOf(m[1].toUpperCase());
    const angles = [...m[2].toLowerCase()].map((c) => CHAR_INDEX[c]).filter((v) => v !== undefined);
    if (d >= 0) return { startDir: d, angles };
  }
  m = raw.match(/^([a-z]{2})\s+([wasdqe]+)$/i);
  if (m) {
    const d = DIR_SHORT.indexOf(m[1].toLowerCase());
    const angles = [...m[2].toLowerCase()].map((c) => CHAR_INDEX[c]).filter((v) => v !== undefined);
    if (d >= 0) return { startDir: d, angles };
  }
  const compact = raw.replace(/\s+/g, '');
  if (/^[wasdqe]+$/.test(compact) && compact.length >= 2) {
    return { startDir: 0, angles: [...compact].map((c) => CHAR_INDEX[c]).filter((v) => v !== undefined) };
  }
  return null;
}

/** 同签名跨模组碰撞：signature → modid[] */
export function buildSignatureCollisions(patterns) {
  const map = new Map();
  for (const p of patterns) {
    const sig = signatureWrapped(p.startDir, p.angles);
    const list = map.get(sig);
    if (list) {
      if (!list.includes(p.modid)) list.push(p.modid);
    } else {
      map.set(sig, [p.modid]);
    }
  }
  const collisions = new Map();
  for (const [sig, mods] of map) {
    if (mods.length > 1) collisions.set(sig, mods);
  }
  return collisions;
}

export function tryAppendDir(startDir, angles, newDir) {
  const lines = new Set();
  let d = ((startDir % 6) + 6) % 6;
  let q = 0;
  let r = 0;
  for (const a of angles) {
    lines.add(`${q},${r},${d}`);
    const v = HEX_DIRS[d];
    q += v[0];
    r += v[1];
    const back = (d + 3) % 6;
    lines.add(`${q},${r},${back}`);
    d = (d + a) % 6;
  }
  const v = HEX_DIRS[d];
  const nq = q + v[0];
  const nr = r + v[1];
  const nd = ((newDir % 6) + 6) % 6;
  if (lines.has(`${nq},${nr},${nd}`)) return null;
  const nextAngle = (nd - d + 6) % 6;
  if (nextAngle === 3) return null;
  return { startDir, angles: [...angles, nextAngle] };
}