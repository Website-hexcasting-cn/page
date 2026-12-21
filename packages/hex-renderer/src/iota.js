// @hexcasting-cn/hex-renderer — Iota 解析（Ascii85/NBT/SNBT/便携语法/:iota[...]）与游戏内 HUD 渲染
import { inflate } from 'pako';
import { escapeHtml, escapeAttr } from './escape.js';
import { DIR_NAMES, CHAR_TO_ANGLE, signatureChars } from './patternKeys.js';
import { renderPatternGlyphSvg } from './patternRender.js';
import { identifySpecialPattern } from './specialHandlers.js';

const A85_BASE = 33;

export function decodeA85(str) {
  const out = [];
  const chars = [];
  for (const ch of str) {
    if (ch === 'z') {
      out.push(0, 0, 0, 0);
    } else {
      const v = ch.charCodeAt(0) - A85_BASE;
      if (v < 0 || v > 84) continue;
      chars.push(v);
      if (chars.length === 5) {
        const num = chars.reduce((acc, c) => acc * 85 + c, 0);
        out.push((num >>> 24) & 0xff, (num >>> 16) & 0xff, (num >>> 8) & 0xff, num & 0xff);
        chars.length = 0;
      }
    }
  }
  if (chars.length > 1) {
    const origLen = chars.length;
    while (chars.length < 5) chars.push(84);
    const num = chars.reduce((acc, c) => acc * 85 + c, 0);
    const n = origLen - 1;
    const bytes = [(num >>> 24) & 0xff, (num >>> 16) & 0xff, (num >>> 8) & 0xff, num & 0xff];
    for (let i = 0; i < n; i++) out.push(bytes[i]);
  }
  return new Uint8Array(out);
}

export function parseNbt(bytes) {
  const buf = bytes instanceof DataView
    ? bytes
    : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 0;
  const dec = new TextDecoder();
  const readByte = () => buf.getInt8(off++);
  const readShort = () => { const v = buf.getInt16(off); off += 2; return v; };
  const readInt = () => { const v = buf.getInt32(off); off += 4; return v; };
  const readLong = () => { const v = buf.getBigInt64(off); off += 8; return v; };
  const readFloat = () => { const v = buf.getFloat32(off); off += 4; return v; };
  const readDouble = () => { const v = buf.getFloat64(off); off += 8; return v; };
  const readString = () => {
    const len = readShort();
    const s = dec.decode(new Uint8Array(buf.buffer, buf.byteOffset + off, len));
    off += len;
    return s;
  };
  const readTag = (type) => {
    switch (type) {
      case 1: return readByte();
      case 2: return readShort();
      case 3: return readInt();
      case 4: return readLong();
      case 5: return readFloat();
      case 6: return readDouble();
      case 7: {
        const len = readInt();
        const arr = [];
        for (let i = 0; i < len; i++) arr.push(readByte());
        return arr;
      }
      case 8: return readString();
      case 9: {
        const etype = readByte();
        const len = readInt();
        const list = [];
        for (let i = 0; i < len; i++) list.push(readTag(etype));
        return list;
      }
      case 10: {
        const obj = {};
        let t;
        while ((t = readByte()) !== 0) {
          const name = readString();
          obj[name] = readTag(t);
        }
        return obj;
      }
      case 11: {
        const len = readInt();
        const arr = [];
        for (let i = 0; i < len; i++) arr.push(readInt());
        return arr;
      }
      case 12: {
        const len = readInt();
        const arr = [];
        for (let i = 0; i < len; i++) arr.push(readLong());
        return arr;
      }
      default:
        throw new Error('不支持的 NBT 类型 ' + type);
    }
  };
  const rootType = readByte();
  if (rootType !== 10) throw new Error('根标签不是 Compound');
  readString();
  return readTag(10);
}

const BRACE_PREFIX_RE = /^(?:pattern|vec:)$/i;

function findMatchingBrace(s, start) {
  let depth = 0;
  let inQuote = null;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inQuote) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inQuote) inQuote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inQuote = c;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 按 HexParse 语义分割顶层元素（空格/Tab/换行/逗号/分号分隔，()/{}/\ 与 [] 边界自动切分，保留 :pat[] / pattern{} / vec:{} 整体） */
export function splitTopLevel(s) {
  const out = [];
  let depth = 0;
  let inQuote = null;
  let esc = false;
  let cur = '';
  const flush = () => {
    const t = cur.trim();
    if (t) out.push(t);
    cur = '';
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuote) {
      cur += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inQuote) {
        inQuote = null;
        if (depth === 0) flush();
      }
      continue;
    }
    if (c === '"' || c === "'") {
      if (depth === 0) flush();
      inQuote = c;
      cur += c;
      continue;
    }
    // HexParse 行注释 // 与块注释 /* ... */
    if (depth === 0 && c === '/' && i + 1 < s.length) {
      const nxt = s[i + 1];
      if (nxt === '/') {
        flush();
        const nl = s.indexOf('\n', i + 2);
        if (nl === -1) break;
        i = nl;
        continue;
      }
      if (nxt === '*') {
        flush();
        const end = s.indexOf('*/', i + 2);
        if (end === -1) break;
        i = end + 1;
        continue;
      }
    }
    if (c === '[') {
      if (depth === 0 && cur.trim().toLowerCase() !== ':pat') {
        flush();
      }
      depth++;
      cur += c;
      continue;
    }
    if (c === ']') {
      cur += c;
      if (depth > 0) {
        depth--;
        if (depth === 0) flush();
      } else {
        flush();
      }
      continue;
    }
    if (depth === 0) {
      if (c === ',' || c === '，' || c === ';' || c === ' ' || c === '\t' || c === '\r' || c === '\n') {
        flush();
        continue;
      }
      if (c === '{') {
        const buf = cur.trim();
        if (buf && BRACE_PREFIX_RE.test(buf)) {
          const end = findMatchingBrace(s, i);
          if (end !== -1) {
            cur += s.slice(i, end + 1);
            flush();
            i = end;
            continue;
          }
        }
        flush();
        out.push('{');
        continue;
      }
      if (c === '}') {
        flush();
        out.push('}');
        continue;
      }
      if (c === '(') {
        flush();
        out.push('(');
        continue;
      }
      if (c === ')') {
        flush();
        out.push(')');
        continue;
      }
      if (c === '\\') {
        flush();
        out.push('\\');
        continue;
      }
    }
    cur += c;
  }
  flush();
  return out;
}

/** SNBT 专用顶层逗号切分（保留 key: value 中的空格与嵌套 {}/[]） */
function splitSnbtTopLevel(s) {
  const out = [];
  let depth = 0;
  let inQuote = null;
  let esc = false;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuote) {
      cur += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inQuote) inQuote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inQuote = c;
      cur += c;
      continue;
    }
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === ',' && depth === 0) {
      const t = cur.trim();
      if (t) out.push(t);
      cur = '';
      continue;
    }
    cur += c;
  }
  const t = cur.trim();
  if (t) out.push(t);
  return out;
}

/** 解析 :iota[...] 或列表元素内的扩展便携表达式 */
export function parseIotaExpression(rawInput, index = null) {
  const raw = String(rawInput ?? '').trim();
  if (!raw) return { kind: 'unknown', label: '' };

  // 允许嵌套 :pat[...] 作为列表元素或栈项
  if (raw.startsWith(':pat[') && raw.endsWith(']')) {
    const inner = raw.slice(5, -1).trim();
    if (index && typeof index.resolvePattern === 'function') {
      const r = index.resolvePattern(inner);
      if (r) {
        return {
          kind: 'pattern',
          startDir: r.startDir,
          angles: r.angles,
          reg: r.reg,
          nameZh: r.nameZh,
          nameEn: r.nameEn,
          args: r.args,
          mod: r.mod,
          bookUrl: r.bookUrl,
          greatSpell: r.greatSpell,
          special: r.special,
        };
      }
    }
  }

  // HexParse 元图案简写：( / { 内省， ) / } 反思， \ 考察
  if (raw === '(' || raw === '{' || raw === ')' || raw === '}' || raw === '\\') {
    const meta = (raw === '(' || raw === '{')
      ? { id: 'open_paren', startDir: 4, angles: [5, 5, 5], nameZh: '内省', nameEn: 'Introspection' }
      : (raw === ')' || raw === '}')
        ? { id: 'close_paren', startDir: 1, angles: [1, 1, 1], nameZh: '反思', nameEn: 'Retrospection' }
        : { id: 'escape', startDir: 4, angles: [5, 5, 5, 4, 0], nameZh: '考察', nameEn: 'Consideration' };
    if (index && typeof index.resolvePattern === 'function') {
      const r = index.resolvePattern(meta.id);
      if (r) {
        return {
          kind: 'pattern',
          startDir: r.startDir,
          angles: r.angles,
          reg: r.reg,
          nameZh: r.nameZh,
          nameEn: r.nameEn,
          args: r.args,
          mod: r.mod,
          bookUrl: r.bookUrl,
          greatSpell: r.greatSpell,
          special: r.special,
        };
      }
    }
    return {
      kind: 'pattern',
      startDir: meta.startDir,
      angles: meta.angles,
      reg: `hexcasting:${meta.id}`,
      nameZh: meta.nameZh,
      nameEn: meta.nameEn,
    };
  }

  // HexParse 原始笔顺图案：_<angles>（默认 EAST 起始）
  if (/^_[wedsaq]+$/i.test(raw)) {
    const sig = raw.slice(1).toLowerCase();
    return { kind: 'pattern', startDir: 1, angles: [...sig].map((c) => CHAR_TO_ANGLE[c]) };
  }

  // HexParse 簿记员之策略：mask_[-v]+（与 ConstParsers.TO_MASK 算法一致）
  if (/^mask_[-v]+$/i.test(raw)) {
    const bits = raw.slice(5).toLowerCase();
    const seq = [];
    let line = true;
    let startDir = 1; // EAST
    if (bits[0] === 'v') {
      line = false;
      seq.push('a');
      startDir = 2; // SOUTH_EAST
    }
    for (let i = 1; i < bits.length; i++) {
      if (bits[i] === '-') {
        seq.push(line ? 'w' : 'e');
        line = true;
      } else {
        seq.push(line ? 'e' : 'd', 'a');
        line = false;
      }
    }
    return { kind: 'pattern', startDir, angles: seq.map((c) => CHAR_TO_ANGLE[c]) };
  }

  // HexParse 常用别名：pop (= mask_v，簿记员之策略 v)
  if (raw.toLowerCase() === 'pop') {
    return { kind: 'pattern', startDir: 2, angles: [4] };
  }

  // HexParse 注释：comment_<text>
  if (/^comment_/i.test(raw)) {
    return { kind: 'comment', value: raw.slice(8) };
  }

  // HexParse 字符串简写：str_<text>
  if (/^str_/i.test(raw)) {
    return { kind: 'string', value: raw.slice(4) };
  }

  // HexParse 数字简写：num_<n>
  if (/^num_/i.test(raw)) {
    const v = Number(raw.slice(4));
    if (raw.length > 4 && !Number.isNaN(v)) {
      return { kind: 'double', value: v };
    }
  }

  // HexParse 类型字面量：type/item_<id>, type/block_<id>, type/entity_<id>, type/iota_<id>
  const mHpType = raw.match(/^type\/(item|block|entity|iota)_(.+)$/i);
  if (mHpType) {
    return { kind: 'iota_type', value: `${mHpType[1].toLowerCase()}:${mHpType[2]}` };
  }

  // HexParse 向量简写：vec_x_y_z（缺省轴补 0）
  if (/^vec_/i.test(raw)) {
    const frags = raw.split('_').slice(1);
    if (frags.length >= 1 && frags.length <= 3) {
      const axes = [0, 0, 0];
      let ok = true;
      for (let i = 0; i < frags.length; i++) {
        const v = Number(frags[i]);
        if (!frags[i] || Number.isNaN(v)) { ok = false; break; }
        axes[i] = v;
      }
      if (ok) return { kind: 'vec3', x: axes[0], y: axes[1], z: axes[2] };
    }
  }

  if (raw === 'self' || raw === 'myself') return { kind: 'entity', value: 'self' };
  if (raw === 'null' || raw === 'Null') return { kind: 'null' };
  if (raw === 'garbage' || raw === 'Garbage' || raw === '乱码') return { kind: 'garbage' };
  if (raw === 'true' || raw === 'True') return { kind: 'boolean', value: true };
  if (raw === 'false' || raw === 'False') return { kind: 'boolean', value: false };
  if (raw === 'jump' || raw === 'Jump' || raw === 'continuation' || raw === '跳转') {
    return { kind: 'continuation', label: 'Jump' };
  }

  let m;
  if ((m = raw.match(/^(?:jump|continuation)\s*\((.*)\)$/i))) {
    const inner = m[1].trim();
    return { kind: 'continuation', label: inner ? `Jump(${inner})` : 'Jump' };
  }

  if ((m = raw.match(/^boolean\s*\((.*)\)$/i))) {
    const inner = m[1].trim().toLowerCase();
    if (inner === 'true') return { kind: 'boolean', value: true };
    if (inner === 'false') return { kind: 'boolean', value: false };
    return null;
  }

  // 字符串："hello" 或 string("hello") / string(hello)
  if ((raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) ||
      (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2)) {
    return { kind: 'string', value: raw.slice(1, -1).replace(/\\(["'\\])/g, '$1') };
  }
  if ((m = raw.match(/^string\s*\((.*)\)$/is))) {
    let val = m[1].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    return { kind: 'string', value: val };
  }

  // 数字：double:3.14 / double(42) / 裸数字 -42, 3.14
  if (raw.startsWith('double:')) {
    const v = parseFloat(raw.slice(7));
    return Number.isNaN(v) ? null : { kind: 'double', value: v };
  }
  if ((m = raw.match(/^double\s*\((.*)\)$/i))) {
    const v = parseFloat(m[1].trim());
    return Number.isNaN(v) ? null : { kind: 'double', value: v };
  }
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    const v = parseFloat(raw);
    return Number.isNaN(v) ? null : { kind: 'double', value: v };
  }

  // 向量：vec:{x,y,z} / vec3(x,y,z) / (x, y, z)
  if ((m = raw.match(/^(?:vec:\{([^}]+)\}|vec3\s*\(([^)]+)\)|\(([^,()]+,[^,()]+,[^,()]+)\))$/i))) {
    const inner = m[1] ?? m[2] ?? m[3];
    const parts = inner.split(',').map((s) => parseFloat(s.trim()));
    if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
      return { kind: 'vec3', x: parts[0], y: parts[1], z: parts[2] };
    }
    return null;
  }

  // 实体：entity(名称) / entity:名称 / @名称
  if ((m = raw.match(/^entity\s*\((.*)\)$/is))) {
    return { kind: 'entity', value: m[1].trim() };
  }
  if (raw.startsWith('entity:') && raw.length > 7) {
    return { kind: 'entity', value: raw.slice(7).trim() };
  }
  if (raw.startsWith('@') && raw.length > 1) {
    return { kind: 'entity', value: raw.slice(1).trim() };
  }

  // 物品 / 物元：item(...) / mote(...)
  if ((m = raw.match(/^item\s*\((.*)\)$/is))) {
    return { kind: 'item', value: m[1].trim() };
  }
  if ((m = raw.match(/^mote\s*\((.*)\)$/is))) {
    return { kind: 'mote', value: m[1].trim() };
  }

  // 矩阵：matrix(...) / mat(...)
  if ((m = raw.match(/^(?:matrix|mat)\s*\((.*)\)$/is))) {
    return { kind: 'matrix', value: m[1].trim() };
  }

  // Iota 类型：type(...) / iota_type(...)
  if ((m = raw.match(/^(?:iota_type|type)\s*\((.*)\)$/is))) {
    return { kind: 'iota_type', value: m[1].trim() };
  }

  // 门径：gate(...)
  if ((m = raw.match(/^gate\s*\((.*)\)$/is))) {
    return { kind: 'gate', value: m[1].trim() };
  }

  // 图案：pattern{NORTH_EAST,qqaeaae}
  if (raw.startsWith('pattern{') && raw.endsWith('}')) {
    const inner = raw.slice(8, -1);
    const comma = inner.indexOf(',');
    if (comma > 0) {
      const dirName = inner.slice(0, comma).trim().toUpperCase();
      const sig = inner.slice(comma + 1).trim().toLowerCase();
      const startDir = DIR_NAMES.indexOf(dirName);
      if (startDir >= 0 && sig) {
        const angles = [...sig].map((c) => CHAR_TO_ANGLE[c]).filter((a) => a !== undefined);
        if (angles.length === sig.length) return { kind: 'pattern', startDir, angles };
      }
    }
    return null;
  }

  // 嵌套列表：[a, b, ...]
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const inner = raw.slice(1, -1).trim();
    if (!inner) return { kind: 'list', items: [] };
    const items = splitTopLevel(inner)
      .map((el) => {
        if (el.startsWith('iota:')) return parseIotaString(el, index);
        const p = parseIotaExpression(el, index);
        return p ?? { kind: 'unknown', label: el };
      })
      .filter((k) => k && k.kind !== 'error');
    return { kind: 'list', items };
  }

  // 裸图案名 / ID / 签名兜底（提供 index 时与 :pat[...] 保持一致）
  if (index && typeof index.resolvePattern === 'function') {
    const r = index.resolvePattern(raw);
    if (r) {
      return {
        kind: 'pattern',
        startDir: r.startDir,
        angles: r.angles,
        reg: r.reg,
        nameZh: r.nameZh,
        nameEn: r.nameEn,
        args: r.args,
        mod: r.mod,
        bookUrl: r.bookUrl,
        greatSpell: r.greatSpell,
        special: r.special,
      };
    }
  }

  return null;
}

/** 兼容旧版 parsePortable */
export function parsePortable(raw) {
  return parseIotaExpression(raw);
}

export function parseIotaString(str, index = null) {
  if (!str) return { kind: 'unknown', label: '' };
  if (!str.startsWith('iota:')) {
    const p = parseIotaExpression(str, index);
    if (p) return p;
    const parts = splitTopLevel(str);
    if (parts.length > 1) {
      return {
        kind: 'list',
        items: parts.map((el) => {
          if (el.startsWith('iota:')) return parseIotaString(el, index);
          const item = parseIotaExpression(el, index);
          return item ?? { kind: 'unknown', label: el };
        }),
      };
    }
    return { kind: 'unknown', label: str };
  }
  const raw = str.slice(5);

  const portable = parseIotaExpression(raw, index);
  if (portable) return portable;

  if (raw.includes('.json')) {
    return { kind: 'resource', raw };
  }

  try {
    const compressed = decodeA85(raw);
    const bytes = inflate(compressed);
    const nbt = parseNbt(bytes);
    return extractIota(nbt);
  } catch (e) {
    return { kind: 'error', label: `解析失败: ${e.message}` };
  }
}

/** 从 NBT（{type, data}）提取结构化 Iota */
export function extractIota(nbt) {
  if (Array.isArray(nbt)) return { kind: 'list', items: nbt.map(extractIota) };
  if (!nbt || typeof nbt !== 'object') return { kind: 'unknown', label: String(nbt ?? 'iota') };
  const type = nbt['hexcasting:type'] ?? nbt['type'];
  const data = nbt['hexcasting:data'] ?? nbt['data'] ?? {};
  switch (type) {
    case 'hexcasting:pattern': {
      const startDir = data['start_dir'] ?? data['startDir'];
      const angles = data['angles'];
      if (typeof startDir === 'number' && Array.isArray(angles)) {
        return { kind: 'pattern', startDir, angles: angles.map((a) => ((a % 6) + 6) % 6) };
      }
      return { kind: 'unknown', label: type };
    }
    case 'hexcasting:double': {
      const v = data && typeof data === 'object' ? data['x'] : data;
      return { kind: 'double', value: Number(v) };
    }
    case 'hexcasting:boolean': {
      const b = data && typeof data === 'object' ? data['x'] : data;
      return { kind: 'boolean', value: b === true || b === 1 || b === '1b' || b === 'true' };
    }
    case 'hexcasting:vec3':
      return { kind: 'vec3', x: data['x'], y: data['y'], z: data['z'] };
    case 'hexcasting:null':
      return { kind: 'null' };
    case 'hexcasting:garbage':
      return { kind: 'garbage' };
    case 'hexcasting:entity': {
      const name = (data && (data['name'] ?? data['uuid'])) ?? 'Entity';
      return { kind: 'entity', value: String(name) };
    }
    case 'hexcasting:continuation':
      return { kind: 'continuation', label: 'Jump' };
    case 'moreiotas:string': {
      const s = typeof data === 'string' ? data : (data['string'] ?? data['value'] ?? '');
      return { kind: 'string', value: String(s) };
    }
    case 'moreiotas:matrix': {
      const rows = data['rows'] ?? '?';
      const cols = data['cols'] ?? '?';
      return { kind: 'matrix', value: `${rows}×${cols}` };
    }
    case 'moreiotas:iota_type': {
      const id = typeof data === 'string' ? data : (data['iota_type'] ?? data['type'] ?? 'type');
      return { kind: 'iota_type', value: String(id).replace(/^hexcasting:/, '') };
    }
    case 'hexal:item':
    case 'hexal:mote': {
      const id = (data && (data['item'] ?? data['id'])) ?? 'item';
      const count = data && data['count'] != null ? ` ×${data['count']}` : '';
      return { kind: type === 'hexal:mote' ? 'mote' : 'item', value: `${id}${count}` };
    }
    case 'hexal:gate': {
      const idx = data && data['index'] != null ? `#${data['index']}` : 'Gate';
      return { kind: 'gate', value: idx };
    }
    case 'hexcasting:list': {
      const inner = data['hexcasting:inner'] ?? data['inner'] ?? data;
      if (!Array.isArray(inner)) return { kind: 'list', items: [] };
      return { kind: 'list', items: inner.map((it) => extractIota(it)) };
    }
    default:
      return { kind: 'unknown', label: type ?? 'iota' };
  }
}

function findKeyColon(kv) {
  for (let i = 0; i < kv.length; i++) {
    if (kv[i] === ':') {
      const next = kv[i + 1];
      if (next === '"' || next === '{' || next === '[' || next === '-' || (next >= '0' && next <= '9')) return i;
    }
  }
  return -1;
}

function parseSnbtValue(str) {
  str = (str || '').trim();
  if (str.startsWith('{')) {
    const inner = str.slice(1, -1);
    const obj = {};
    if (inner.trim()) {
      for (const kv of splitSnbtTopLevel(inner)) {
        const ci = findKeyColon(kv);
        if (ci <= 0) continue;
        const key = kv.slice(0, ci).trim().replace(/^"|"$/g, '');
        obj[key] = parseSnbtValue(kv.slice(ci + 1));
      }
    }
    return obj;
  }
  if (str.startsWith('[')) {
    const pm = str.match(/^\[([BIL]);(.*)\]$/s);
    if (pm) {
      const body = pm[2];
      if (!body.trim()) return [];
      return body.split(',').map((p) => parseInt(p.trim(), 10)).filter((n) => !Number.isNaN(n));
    }
    const inner = str.slice(1, -1);
    const parts = splitSnbtTopLevel(inner);
    if (!parts.length || (parts.length === 1 && parts[0] === '')) return [];
    if (parts.every((p) => /^-?\d+[bB]$/.test(p))) return parts.map((p) => parseInt(p, 10));
    if (parts.every((p) => /^-?\d+[iI]$/.test(p))) return parts.map((p) => parseInt(p, 10));
    return parts.map(parseSnbtValue);
  }
  if (str.startsWith('"') && str.endsWith('"')) return str.slice(1, -1);
  if (/^-?\d+[bBsSlL]$/.test(str)) return parseInt(str.slice(0, -1), 10);
  if (/^-?\d*\.?\d+[fFdD]$/.test(str)) return parseFloat(str.slice(0, -1));
  if (/^-?\d+$/.test(str)) return parseInt(str, 10);
  if (/^-?\d*\.\d+(?:[eE][+-]?\d+)?$/.test(str) || /^-?\d+[eE][+-]?\d+$/.test(str)) return parseFloat(str);
  return str;
}

export function extractIotaFromSnbt(snbt) {
  if (!snbt) return { kind: 'unknown', label: 'iota' };
  try {
    const obj = JSON.parse(snbt);
    if (obj && obj['hexcasting:type'] && obj['hexcasting:data'] !== undefined) {
      return extractIota(obj);
    }
  } catch { /* 非 JSON */ }
  try {
    const obj = parseSnbtValue(snbt);
    if (obj && obj['hexcasting:type']) {
      return extractIota(obj);
    }
    if (obj && Array.isArray(obj['hexcasting:data'])) {
      return { kind: 'list', items: obj['hexcasting:data'].map(extractIota) };
    }
    if (obj && Array.isArray(obj['hexcasting:inner'])) {
      return { kind: 'list', items: obj['hexcasting:inner'].map(extractIota) };
    }
  } catch { /* 解析失败 */ }
  const sd = snbt.match(/start_dir\s*:\s*(-?\d+)/i);
  const ang = snbt.match(/angles\s*:\s*\[([^\]]*)\]/i);
  const type = snbt.match(/hexcasting:type\s*:\s*"?([a-z0-9:_-]+)"?/i)?.[1] ?? 'iota';
  if (sd && ang) {
    const angles = ang[1].split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => !Number.isNaN(n));
    return { kind: 'pattern', startDir: parseInt(sd[1], 10), angles: angles.map((a) => ((a % 6) + 6) % 6) };
  }
  return { kind: 'unknown', label: type };
}

export async function fetchResourceSnbt(raw) {
  let ns = 'hexguide';
  let path = raw;
  const ci = raw.indexOf(':');
  if (ci > 0) {
    ns = raw.slice(0, ci);
    path = raw.slice(ci + 1);
  }
  if (!path.endsWith('.json')) path += '.json';
  const url = `/${ns}/iotas/${path}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`资源不存在: ${url}`);
  const json = await res.json();
  if (json && typeof json.nbt === 'string') return json.nbt;
  return JSON.stringify(json);
}

function fmtNum(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return String(n);
  if (Number.isInteger(n)) return String(n);
  return String(parseFloat(n.toFixed(4)));
}

/** 构造纯字形 span（无黑底、无圆角边框、无行内文字名称） */
function buildGlyphSpan(iota, pxPerStep, inList, index) {
  const startDir = ((iota.startDir % 6) + 6) % 6;
  const angles = Array.isArray(iota.angles) ? iota.angles.map((a) => ((a % 6) + 6) % 6) : [];
  const sig = signatureChars(angles);

  let reg = iota.reg || '';
  let nameZh = iota.nameZh || '';
  let nameEn = iota.nameEn || '';
  let args = iota.args || '';
  let mod = iota.mod || '';
  let bookUrl = iota.bookUrl || '';
  let greatSpell = Boolean(iota.greatSpell);
  let special = iota.special || '';

  if (!reg && index && typeof index.bySignature === 'function') {
    const matched = index.bySignature(angles);
    if (matched) {
      reg = matched.reg;
      nameZh = matched.nameZh;
      nameEn = matched.nameEn;
      args = matched.args;
      mod = matched.mod;
      bookUrl = matched.bookUrl;
      greatSpell = matched.greatSpell;
    }
  }

  if (!reg && !special) {
    const sp = identifySpecialPattern(angles);
    if (sp) {
      special = sp.kind === 'number' ? `${sp.titleZh}: ${sp.display}` : `${sp.titleZh}: ${sp.mask}`;
      nameZh = nameZh || sp.titleZh;
      nameEn = nameEn || (sp.kind === 'number' ? `${sp.titleEn}: ${sp.display}` : `${sp.titleEn}: ${sp.mask}`);
    }
  }

  const svg = renderPatternGlyphSvg(startDir, angles, {
    pxPerStep: inList ? Math.max(6.5, pxPerStep * 0.72) : pxPerStep,
    greatSpell,
    compact: inList,
  });

  const attrs = [
    'class="hex-glyph"',
    'tabindex="0"',
    'data-hex-glyph="1"',
    `data-start-dir="${startDir}"`,
    `data-angles="${escapeAttr(sig)}"`,
  ];
  if (reg) attrs.push(`data-reg="${escapeAttr(reg)}"`);
  if (nameZh) attrs.push(`data-name-zh="${escapeAttr(nameZh)}"`);
  if (nameEn) attrs.push(`data-name-en="${escapeAttr(nameEn)}"`);
  if (args) attrs.push(`data-args="${escapeAttr(args)}"`);
  if (mod) attrs.push(`data-mod="${escapeAttr(mod)}"`);
  if (bookUrl) attrs.push(`data-book-url="${escapeAttr(bookUrl)}"`);
  if (special) attrs.push(`data-special="${escapeAttr(special)}"`);
  if (greatSpell) attrs.push('data-great="1"');

  const label = nameZh || nameEn || `${DIR_NAMES[startDir]}, ${sig}`;
  attrs.push(`aria-label="${escapeAttr(label)}"`);

  return `<span ${attrs.join(' ')}>${svg}</span>`;
}

/**
 * 按结构化 Iota 渲染游戏内 HUD 风格 HTML（无外框胶囊；Jump 红色、String 梅红色；列表彩虹嵌套括号）
 * 兼容旧版调用: renderIotaHtml(iota, sizeNumber, inListBool)
 */
export function renderIotaHtml(iota, sizeOrOpts = 11, inListArg = false, depthArg = 0) {
  const opts = typeof sizeOrOpts === 'object' && sizeOrOpts !== null
    ? sizeOrOpts
    : { pxPerStep: Number(sizeOrOpts) || 11, inList: Boolean(inListArg), depth: depthArg };
  const pxPerStep = opts.pxPerStep ?? 11;
  const inList = Boolean(opts.inList);
  const depth = opts.depth ?? 0;
  const index = opts.index ?? null;

  if (!iota || typeof iota !== 'object') {
    return `<span class="hex-iota-tok hex-iota-null">Null</span>`;
  }

  switch (iota.kind) {
    case 'pattern':
      return buildGlyphSpan(iota, pxPerStep, inList, index);
    case 'double':
      return `<span class="hex-iota-tok hex-iota-double">${escapeHtml(fmtNum(iota.value))}</span>`;
    case 'boolean':
      return `<span class="hex-iota-tok ${iota.value ? 'hex-iota-true' : 'hex-iota-false'}">${iota.value ? 'True' : 'False'}</span>`;
    case 'vec3':
      return `<span class="hex-iota-tok hex-iota-vec">(${escapeHtml(fmtNum(iota.x))}, ${escapeHtml(fmtNum(iota.y))}, ${escapeHtml(fmtNum(iota.z))})</span>`;
    case 'null':
      return `<span class="hex-iota-tok hex-iota-null">Null</span>`;
    case 'garbage':
      return `<span class="hex-iota-tok hex-iota-garbage" title="垃圾 Iota (Garbage)">¿§?!</span>`;
    case 'entity':
      return `<span class="hex-iota-tok hex-iota-entity" title="实体 Iota">${escapeHtml(iota.value || 'Entity')}</span>`;
    case 'continuation':
      return `<span class="hex-iota-tok hex-iota-jump" title="跳转 / 延续 (Jump / Continuation)">${escapeHtml(iota.label || 'Jump')}</span>`;
    case 'string':
      return `<span class="hex-iota-tok hex-iota-string" title="字符串 Iota">&quot;${escapeHtml(iota.value ?? '')}&quot;</span>`;
    case 'matrix':
      return `<span class="hex-iota-tok hex-iota-matrix" title="矩阵 Iota">[${escapeHtml(iota.value ?? '')}]</span>`;
    case 'iota_type':
      return `<span class="hex-iota-tok hex-iota-type" title="Iota 类型">${escapeHtml(iota.value ?? 'type')}</span>`;
    case 'item':
    case 'mote':
      return `<span class="hex-iota-tok hex-iota-item" title="${iota.kind === 'mote' ? '物元 Iota (Mote)' : '物品 Iota (Item)'}">${escapeHtml(iota.value ?? 'item')}</span>`;
    case 'gate':
      return `<span class="hex-iota-tok hex-iota-gate" title="门径 Iota (Gate)">Gate(${escapeHtml(iota.value ?? '')})</span>`;
    case 'comment':
      return `<span class="hex-iota-tok hex-iota-comment hex-iota-null" title="HexParse 注释">//${escapeHtml(iota.value ?? '')}</span>`;
    case 'list': {
      const bCls = `hex-iota-b${depth % 3}`;
      const items = iota.items || [];
      const inner = items.map((it, i) => {
        const html = renderIotaHtml(it, { pxPerStep, inList: true, depth: depth + 1, index });
        const needComma = i < items.length - 1 && (items[i].kind !== 'pattern' || items[i + 1].kind !== 'pattern');
        return html + (needComma ? `<span class="hex-iota-comma">,</span>` : '');
      }).join('');
      return `<span class="hex-iota-list"><span class="${bCls}">[</span>${inner}<span class="${bCls}">]</span></span>`;
    }
    case 'error':
      return `<span class="hex-iota-tok hex-iota-error">${escapeHtml(iota.label ?? 'error')}</span>`;
    default:
      return `<span class="hex-iota-tok hex-iota-unknown">${escapeHtml(iota.label ?? 'iota')}</span>`;
  }
}
