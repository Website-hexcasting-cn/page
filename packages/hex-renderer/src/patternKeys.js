// @hexcasting-cn/hex-renderer — 图案几何键、6 旋转规范化、签名解析与画板子图匹配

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
const DIR_SHORT_LOWER = ['ne', 'e', 'se', 'sw', 'w', 'nw'];
export const ANGLE_TO_CHAR = ['w', 'e', 'd', 's', 'a', 'q'];
export const CHAR_TO_ANGLE = { w: 0, e: 1, d: 2, s: 3, a: 4, q: 5 };

// 常见由 [wasdqe] 组成的英文词，避免被误判为纯图案签名
const COMMON_ALPHA_WORDS = new Set([
  'add', 'as', 'dad', 'dead', 'dew', 'ease', 'saw', 'sea', 'seed', 'sew',
  'swap', 'wad', 'was', 'we', 'wed', 'weed', 'wide', 'aw', 'ea', 'ed',
]);

/** 返回经过的轴向坐标 [[q,r], ...]（含起点与终点；HexMod positions() 同款：最后转向后多走一格） */
export function patternPoints(startDir, angles) {
  let d = ((startDir % 6) + 6) % 6;
  let q = 0;
  let r = 0;
  const pts = [[0, 0]];
  for (const a of angles || []) {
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

export function undirectedEdge(a, b) {
  const ak = `${a[0]},${a[1]}`;
  const bk = `${b[0]},${b[1]}`;
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

function normalizePoints(pts) {
  let minQ = Infinity;
  let minR = Infinity;
  for (const [q, r] of pts) {
    if (q < minQ) minQ = q;
    if (r < minR) minR = r;
  }
  return pts.map(([q, r]) => [q - minQ, r - minR]);
}

function edgesFromPoints(pts) {
  const set = new Set();
  for (let i = 0; i < pts.length - 1; i++) {
    set.add(undirectedEdge(pts[i], pts[i + 1]));
  }
  return [...set].sort();
}

/** 忽略起点、旋转与绘制方向的唯一规范键 */
export function canonicalKey(startDir, angles) {
  return canonicalKeyFromPoints(patternPoints(startDir, angles));
}

export function canonicalKeyFromPoints(pts) {
  if (!pts || pts.length < 2) return '';
  let best = null;
  for (let rot = 0; rot < 6; rot++) {
    const rotated = normalizePoints(pts.map(([q, r]) => rotateAxial(q, r, rot)));
    const key = edgesFromPoints(rotated).join(';');
    if (key && (best === null || key < best)) best = key;
  }
  return best ?? '';
}

export function canonicalKeyFromCoords(coords) {
  if (!coords || coords.length < 2) return '';
  return canonicalKeyFromPoints(coords.map((c) => [c.q, c.r]));
}

/** 返回图案在 6 个旋转角度下原点对齐后的边集合，用于画板局部笔画的子图匹配 */
export function rotatedEdgeSets(startDir, angles) {
  const pts = patternPoints(startDir, angles);
  if (pts.length < 2) return [];
  const sets = [];
  for (let rot = 0; rot < 6; rot++) {
    const rotated = normalizePoints(pts.map(([q, r]) => rotateAxial(q, r, rot)));
    const s = new Set();
    for (let i = 0; i < rotated.length - 1; i++) {
      s.add(undirectedEdge(rotated[i], rotated[i + 1]));
    }
    sets.push(s);
  }
  return sets;
}

/** 判断画板笔画是否为目标图案的精确匹配(2)、局部子笔画(1)或不匹配(0) */
export function matchBoardAgainstPattern(drawnPts, patternEdgeSets) {
  if (!drawnPts || drawnPts.length < 2 || !patternEdgeSets?.length) return 0;
  const normDrawn = normalizePoints(drawnPts);
  const drawnEdges = [];
  for (let i = 0; i < normDrawn.length - 1; i++) {
    drawnEdges.push(undirectedEdge(normDrawn[i], normDrawn[i + 1]));
  }
  if (!drawnEdges.length) return 0;

  let best = 0;
  for (const targetSet of patternEdgeSets) {
    if (drawnEdges.length > targetSet.size) continue;
    const anchors = new Set();
    for (const e of targetSet) {
      const [a, b] = e.split('|');
      anchors.add(a);
      anchors.add(b);
    }
    const [d0q, d0r] = normDrawn[0];
    for (const anchor of anchors) {
      const [aq, ar] = anchor.split(',').map(Number);
      const dq = aq - d0q;
      const dr = ar - d0r;
      let ok = true;
      for (let i = 0; i < normDrawn.length - 1; i++) {
        const a = [normDrawn[i][0] + dq, normDrawn[i][1] + dr];
        const b = [normDrawn[i + 1][0] + dq, normDrawn[i + 1][1] + dr];
        if (!targetSet.has(undirectedEdge(a, b))) {
          ok = false;
          break;
        }
      }
      if (ok) {
        if (drawnEdges.length === targetSet.size) return 2;
        best = 1;
      }
    }
  }
  return best;
}

export function signatureChars(angles) {
  return (angles || []).map((a) => ANGLE_TO_CHAR[((a % 6) + 6) % 6] ?? '').join('');
}

export function anglesFromSignature(sig) {
  const s = String(sig ?? '').toLowerCase().trim();
  const out = [];
  for (const ch of s) {
    const idx = CHAR_TO_ANGLE[ch];
    if (idx === undefined) return null;
    out.push(idx);
  }
  return out;
}

export function dirIndexFromName(name) {
  const s = String(name ?? '').trim().toUpperCase();
  const longIdx = DIR_NAMES.indexOf(s);
  if (longIdx >= 0) return longIdx;
  const shortIdx = DIR_SHORT.indexOf(s);
  if (shortIdx >= 0) return shortIdx;
  return -1;
}

export function signatureWrapped(startDir, angles) {
  const d = ((startDir % 6) + 6) % 6;
  return `{${DIR_NAMES[d]},${signatureChars(angles)}}`;
}

/**
 * 解析签名查询：
 * - `{NORTH_EAST, qaq}` -> { startDir: 0, angles: [...], explicitDir: true }
 * - `ne qaq` -> { startDir: 0, angles: [...], explicitDir: true }
 * - `qaq`（非英文常见词且长度 >= 2）-> { startDir: null, angles: [...], explicitDir: false }
 */
export function parseSignatureQuery(q) {
  const raw = (q || '').trim();
  let m = raw.match(/^\{\s*([A-Za-z_]+)\s*,\s*([wasdqe]*)\s*\}$/i);
  if (m) {
    const d = dirIndexFromName(m[1]);
    if (d >= 0) {
      const angles = anglesFromSignature(m[2]) ?? [];
      return { startDir: d, angles, sig: m[2].toLowerCase(), explicitDir: true };
    }
  }
  m = raw.match(/^([a-z]{1,2})\s+([wasdqe]+)$/i);
  if (m) {
    const d = DIR_SHORT_LOWER.indexOf(m[1].toLowerCase());
    if (d >= 0) {
      const angles = anglesFromSignature(m[2]) ?? [];
      return { startDir: d, angles, sig: m[2].toLowerCase(), explicitDir: true };
    }
  }
  const lower = raw.toLowerCase();
  if (/^[wasdqe]{2,}$/.test(lower) && !COMMON_ALPHA_WORDS.has(lower)) {
    const angles = anglesFromSignature(lower) ?? [];
    return { startDir: null, angles, sig: lower, explicitDir: false };
  }
  return null;
}

/** 同形图案碰撞：canonicalKey → Array<{ reg, modid, names }>（仅保留 ≥ 2 个图案的形状键） */
export function buildSignatureCollisions(patterns) {
  const map = new Map();
  for (const p of patterns) {
    const key = p.canonicalKey || canonicalKey(p.startDir, p.angles);
    if (!key) continue;
    const reg = p.ns ? `${p.ns}:${p.id}` : p.id;
    const entry = { reg, modid: p.modid, names: p.names || {} };
    const list = map.get(key);
    if (list) {
      if (!list.some((x) => x.reg === reg)) list.push(entry);
    } else {
      map.set(key, [entry]);
    }
  }
  const collisions = new Map();
  for (const [key, entries] of map) {
    if (entries.length > 1) collisions.set(key, entries);
  }
  return collisions;
}
