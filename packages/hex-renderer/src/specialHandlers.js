// @hexcasting-cn/hex-renderer — 特殊图案编解码（数值字面量 / 簿记员之策略）
import { signatureChars, anglesFromSignature } from './patternKeys.js';

/**
 * 解码数值之精思（aqaa... 正数 / dedd... 负数）
 * 规则：w:+1, q:+5, e:+10, a:*2, d:/2（s 非法）
 */
export function decodeNumberLiteral(anglesOrSig) {
  const sig = typeof anglesOrSig === 'string'
    ? anglesOrSig.toLowerCase().trim()
    : signatureChars(anglesOrSig);
  let sign = 0;
  if (sig.startsWith('aqaa')) sign = 1;
  else if (sig.startsWith('dedd')) sign = -1;
  else return null;

  let value = 0;
  const body = sig.slice(4);
  for (const ch of body) {
    switch (ch) {
      case 'w': value += 1; break;
      case 'q': value += 5; break;
      case 'e': value += 10; break;
      case 'a': value *= 2; break;
      case 'd': value /= 2; break;
      default: return null;
    }
  }
  value *= sign;
  if (!Number.isFinite(value)) return null;
  const formatted = Number.isInteger(value) ? String(value) : String(parseFloat(value.toFixed(6)));
  return {
    kind: 'number',
    value,
    display: formatted,
    sig,
    titleZh: '数值之精思',
    titleEn: 'Numerical Reflection',
  };
}

/**
 * 解码簿记员之策略（v 表示丢弃，- 表示保留）
 * 状态机：
 *   "" -> "-"
 *   "a" -> "v"
 *   "-" + "w" -> "-"
 *   "-" + "ea" -> "v"
 *   "v" + "e" -> "-"
 *   "v" + "da" -> "v"
 */
export function decodeBookkeeperMask(anglesOrSig) {
  const sig = typeof anglesOrSig === 'string'
    ? anglesOrSig.toLowerCase().trim()
    : signatureChars(anglesOrSig);
  if (sig === '') {
    return {
      kind: 'bookkeeper',
      mask: '-',
      sig: '',
      titleZh: '簿记员之策略',
      titleEn: "Bookkeeper's Gambit",
    };
  }
  if (sig === 'a') {
    return {
      kind: 'bookkeeper',
      mask: 'v',
      sig: 'a',
      titleZh: '簿记员之策略',
      titleEn: "Bookkeeper's Gambit",
    };
  }

  let i = 0;
  let mask = '';
  let last = '';
  if (sig[0] === 'a') {
    mask = 'v';
    last = 'v';
    i = 1;
  } else {
    mask = '-';
    last = '-';
  }

  while (i < sig.length) {
    if (last === '-') {
      if (sig[i] === 'w') {
        mask += '-';
        last = '-';
        i += 1;
      } else if (sig.slice(i, i + 2) === 'ea') {
        mask += 'v';
        last = 'v';
        i += 2;
      } else {
        return null;
      }
    } else {
      if (sig[i] === 'e') {
        mask += '-';
        last = '-';
        i += 1;
      } else if (sig.slice(i, i + 2) === 'da') {
        mask += 'v';
        last = 'v';
        i += 2;
      } else {
        return null;
      }
    }
  }

  return {
    kind: 'bookkeeper',
    mask,
    sig,
    titleZh: '簿记员之策略',
    titleEn: "Bookkeeper's Gambit",
  };
}

/** 编码整数/简单小数为数值之精思签名 */
export function encodeNumberLiteral(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || Math.abs(n) > 1_000_000) return null;
  const neg = n < 0;
  let target = Math.abs(n);
  let startDir = neg ? 0 : 2; // NORTH_EAST for negative, SOUTH_EAST for positive (standard Hex convention)
  let ops = '';

  // 整数精确最短构造（最多支持到 1_000_000）
  if (Number.isInteger(target)) {
    const rev = [];
    let cur = target;
    while (cur > 0) {
      if (cur >= 10 && cur % 2 === 0 && cur > 18) {
        rev.push('a');
        cur /= 2;
      } else if (cur >= 10) {
        rev.push('e');
        cur -= 10;
      } else if (cur >= 5) {
        rev.push('q');
        cur -= 5;
      } else {
        rev.push('w');
        cur -= 1;
      }
    }
    ops = rev.reverse().join('');
  } else {
    // 小数：反复 *2 直到接近整数（最多 8 次）
    let scale = 0;
    let scaled = target;
    while (scale < 8 && Math.abs(scaled - Math.round(scaled)) > 1e-6) {
      scaled *= 2;
      scale++;
    }
    const rounded = Math.round(scaled);
    if (rounded > 1_000_000) return null;
    const base = encodeNumberLiteral(rounded);
    if (!base) return null;
    const prefix = neg ? 'dedd' : 'aqaa';
    const body = base.sig.slice(4) + 'd'.repeat(scale);
    const sig = prefix + body;
    return { startDir, sig, angles: anglesFromSignature(sig) ?? [] };
  }

  const sig = (neg ? 'dedd' : 'aqaa') + ops;
  return { startDir, sig, angles: anglesFromSignature(sig) ?? [] };
}

/** 编码簿记员掩码（仅含 v / -，如 "v-" 或 "--v"） */
export function encodeBookkeeperMask(maskRaw) {
  const mask = String(maskRaw ?? '').trim().toLowerCase();
  if (!mask || !/^[v-]+$/.test(mask)) return null;
  let sig = '';
  let startDir = 1; // EAST
  if (mask[0] === 'v') {
    sig = 'a';
    startDir = 0; // NORTH_EAST so first edge drops into classic Bookkeeper shape
  }
  for (let i = 1; i < mask.length; i++) {
    const prev = mask[i - 1];
    const cur = mask[i];
    if (prev === '-' && cur === '-') sig += 'w';
    else if (prev === '-' && cur === 'v') sig += 'ea';
    else if (prev === 'v' && cur === '-') sig += 'e';
    else sig += 'da';
  }
  return { startDir, sig, angles: anglesFromSignature(sig) ?? [] };
}

/** 识别特殊内置可变图案（数值之精思 / 簿记员之策略） */
export function identifySpecialPattern(anglesOrSig) {
  return decodeNumberLiteral(anglesOrSig) || decodeBookkeeperMask(anglesOrSig);
}
