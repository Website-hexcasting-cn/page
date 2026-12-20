// @hexcasting-cn/hex-renderer/staff-grid — HexTools WebGL2 施法网格核心（MIT）
export * from './math';
export * from './colors';
export * from './buffer';
export * from './shaders';
export * from './hexUtils';
export * from './hexMath';
export * from './resolvedPattern';
export * from './renderLib';
export * from './guiSpellcasting';

import type { HexCoord, HexPattern } from './hexMath';

/** 将 HexPattern 展开为轴向坐标序列（直接兼容 matchByBoardCoords / canonicalKeyFromCoords） */
export function patternToAxialCoords(
  pattern: HexPattern,
  origin: HexCoord = { q: 0, r: 0 },
): Array<{ q: number; r: number }> {
  return [...pattern.positions(origin)].map((c) => ({ q: c.q, r: c.r }));
}
