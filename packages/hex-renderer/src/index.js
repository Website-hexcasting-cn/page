// @hexcasting-cn/hex-renderer — 统一导出入口（同构：Node / 浏览器共用）
export { escapeHtml, escapeAttr, safeHref } from './escape.js';
export {
  HEX_DIRS,
  DIR_NAMES,
  DIR_SHORT,
  ANGLE_TO_CHAR,
  CHAR_TO_ANGLE,
  patternPoints,
  rotateAxial,
  undirectedEdge,
  canonicalKey,
  canonicalKeyFromPoints,
  canonicalKeyFromCoords,
  rotatedEdgeSets,
  matchBoardAgainstPattern,
  signatureChars,
  anglesFromSignature,
  dirIndexFromName,
  signatureWrapped,
  parseSignatureQuery,
  buildSignatureCollisions,
} from './patternKeys.js';
export {
  decodeNumberLiteral,
  decodeBookkeeperMask,
  encodeNumberLiteral,
  encodeBookkeeperMask,
  identifySpecialPattern,
} from './specialHandlers.js';
export {
  coordToPx,
  findDupIndices,
  buildReadableSegments,
  renderPatternGlyphMetrics,
  renderPatternGlyphSvg,
  patternToSvg,
  drawZappyPattern,
} from './patternRender.js';
export {
  decodeA85,
  parseNbt,
  splitTopLevel,
  parseIotaExpression,
  parseStyledIota,
  parsePortable,
  parseIotaString,
  extractIota,
  extractIotaFromSnbt,
  fetchResourceSnbt,
  renderIotaHtml,
} from './iota.js';
export { createHexIndex } from './resolver.js';
export {
  renderPatternGlyphHtml,
  renderBookRefHtml,
  renderInlineIotaHtml,
  tokenizeSpellLine,
  parseSpellBlock,
  renderSpellBlockHtml,
  renderStackBlockHtml,
  renderTraceBlockHtml,
  tokenizeInlineDirectives,
  renderDirectiveHtml,
  parseBilibiliRef,
  renderBilibiliEmbedHtml,
  escapeRawIframes,
  parseImageAltWidth,
  applyImageSizeAttrs,
} from './blocks.js';
export { renderHexMarkdown } from './markdown.js';
