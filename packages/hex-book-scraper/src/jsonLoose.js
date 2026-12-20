// @hexcasting-cn/book-scraper — 宽松 JSON/JSON5 解析与嵌套语言表展平工具

export function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let inStr = null;
  let esc = false;
  while (i < n) {
    const c = src[i];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inStr) inStr = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'") { inStr = c; out += c; i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i = Math.min(i + 2, n);
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

export function parseJsonLoose(src) {
  const cleaned = stripComments(src).replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(cleaned);
}

/** 递归展平 *.flatten.json5 中的嵌套对象（键用 '.' 连接） */
export function flattenLangObject(obj, prefix = '', out = {}) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? (k === '' ? prefix : `${prefix}.${k}`) : k;
    if (typeof v === 'string') {
      out[key] = v;
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenLangObject(v, key, out);
    }
  }
  return out;
}
