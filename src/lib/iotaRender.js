// 统一收口至 @hexcasting-cn/hex-renderer，保留全部原有导出以兼容 IotaDemo 与 IotaPattern
export {
  decodeA85,
  parseNbt,
  patternPoints,
  patternToSvg,
  renderPatternGlyphSvg,
  parsePortable,
  parseIotaExpression,
  parseIotaString,
  extractIota,
  extractIotaFromSnbt,
  fetchResourceSnbt,
  renderIotaHtml,
} from '@hexcasting-cn/hex-renderer';

export { hydrateHexContent as autoRenderIotas } from '@hexcasting-cn/hex-renderer/hydrate';

import {
  parseIotaString,
  extractIotaFromSnbt,
  fetchResourceSnbt,
  renderIotaHtml,
} from '@hexcasting-cn/hex-renderer';

/** 兼容旧版 renderIotaSpan(span) 接口 */
export async function renderIotaSpan(span) {
  const value = span.dataset.iota;
  const size = Math.min(14, parseInt(span.dataset.size || '11', 10) || 11);
  if (!value || !value.startsWith('iota:')) {
    span.className = 'hex-token-missing';
    span.textContent = value || '';
    return;
  }
  const parsed = parseIotaString(value);
  if (parsed.kind === 'resource') {
    try {
      const snbt = await fetchResourceSnbt(parsed.raw);
      const kind = extractIotaFromSnbt(snbt);
      span.className = 'hex-iota-legacy';
      span.innerHTML = renderIotaHtml(kind, { pxPerStep: size });
    } catch {
      span.className = 'hex-token-missing';
      span.textContent = value;
    }
  } else if (parsed.kind === 'error') {
    span.className = 'hex-token-missing';
    span.textContent = value;
  } else {
    span.className = 'hex-iota-legacy';
    span.innerHTML = renderIotaHtml(parsed, { pxPerStep: size });
  }
}
