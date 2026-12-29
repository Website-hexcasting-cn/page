export interface HexPatternRaw {
  id: string;
  ns?: string | null;
  modid?: string;
  pkg?: string;
  startDir: number;
  angles: number[];
  names?: Record<string, string>;
  is_per_world?: boolean;
  args?: unknown;
  desc?: Record<string, { title?: string; text?: string }>;
  category?: string;
  bookUrl?: string;
  entryId?: string;
  anchor?: string;
  canonicalKey?: string;
  pinyin?: string;
  pinyinInitials?: string;
}

export interface HexBookEntryRaw {
  id: string;
  ns?: string;
  entryId?: string;
  modid?: string;
  pkg?: string;
  category?: string;
  categoryName?: Record<string, string>;
  isPatternEntry?: boolean;
  titles?: Record<string, string>;
  excerpt?: Record<string, string>;
  bookUrl?: string;
  anchor?: string;
}

export interface HexPatternResolved {
  kind: 'pattern';
  reg: string;
  id: string;
  ns: string | null;
  mod: string;
  pkg: string;
  startDir: number;
  angles: number[];
  sig: string;
  nameZh: string;
  nameEn: string;
  args: string;
  descZh: string;
  descEn: string;
  category: string;
  bookUrl: string;
  entryId: string;
  anchor: string;
  greatSpell: boolean;
  special?: string;
  canonicalKey?: string;
  pinyin?: string;
  pinyinInitials?: string;
  raw?: HexPatternRaw;
}

export interface HexBookEntryResolved {
  id: string;
  ns: string;
  entryId: string;
  mod: string;
  pkg: string;
  category: string;
  categoryName: Record<string, string>;
  isPatternEntry: boolean;
  titleZh: string;
  titleEn: string;
  excerptZh: string;
  excerptEn: string;
  bookUrl: string;
  anchor: string;
  raw?: HexBookEntryRaw;
}

export interface HexIndex {
  patterns: HexPatternResolved[];
  bookEntries: HexBookEntryResolved[];
  bySignature(anglesOrSig: number[] | string): HexPatternResolved | null;
  byCanonicalKey(startDir: number, angles: number[]): HexPatternResolved | null;
  resolvePattern(query: string): HexPatternResolved | null;
  resolveBookEntry(query: string): HexBookEntryResolved | null;
  makeRawPattern(startDir: number, angles: number[]): HexPatternResolved;
}

export const HEX_DIRS: readonly [number, number][];
export const DIR_NAMES: readonly string[];
export const DIR_SHORT: readonly string[];
export const ANGLE_TO_CHAR: readonly string[];
export const CHAR_TO_ANGLE: Record<string, number>;

export function escapeHtml(str: unknown): string;
export function escapeAttr(str: unknown): string;
export function safeHref(url: unknown): string;

export function patternPoints(startDir: number, angles: number[]): [number, number][];
export function rotateAxial(q: number, r: number, times: number): [number, number];
export function undirectedEdge(a: [number, number], b: [number, number]): string;
export function canonicalKey(startDir: number, angles: number[]): string;
export function canonicalKeyFromPoints(pts: [number, number][]): string;
export function canonicalKeyFromCoords(coords: Array<{ q: number; r: number }>): string;
export function rotatedEdgeSets(startDir: number, angles: number[]): Set<string>[];
export function matchBoardAgainstPattern(drawnPts: [number, number][], patternEdgeSets: Set<string>[]): number;
export function signatureChars(angles: number[]): string;
export function anglesFromSignature(sig: string): number[] | null;
export function dirIndexFromName(name: string): number;
export function signatureWrapped(startDir: number, angles: number[]): string;
export function parseSignatureQuery(q: string): { startDir: number | null; angles: number[]; sig: string; explicitDir: boolean } | null;
export function buildSignatureCollisions(patterns: HexPatternRaw[]): Map<string, Array<{ reg: string; modid?: string; names?: Record<string, string> }>>;

export function decodeNumberLiteral(anglesOrSig: number[] | string): { kind: 'number'; value: number; display: string; sig: string; titleZh: string; titleEn: string } | null;
export function decodeBookkeeperMask(anglesOrSig: number[] | string): { kind: 'bookkeeper'; mask: string; sig: string; titleZh: string; titleEn: string } | null;
export function encodeNumberLiteral(num: number): { startDir: number; sig: string; angles: number[] } | null;
export function encodeBookkeeperMask(maskRaw: string): { startDir: number; sig: string; angles: number[] } | null;
export function identifySpecialPattern(anglesOrSig: number[] | string): ReturnType<typeof decodeNumberLiteral> | ReturnType<typeof decodeBookkeeperMask>;

export function coordToPx(q: number, r: number, size: number): [number, number];
export function findDupIndices(pts: [number, number][]): Set<number>;
export function buildReadableSegments(px: [number, number][], dupIndices: Set<number>, trimRatio?: number): Array<{ x1: number; y1: number; x2: number; y2: number; index: number }>;
export function renderPatternGlyphMetrics(startDir: number, angles: number[], opts?: { pxPerStep?: number; greatSpell?: boolean; compact?: boolean }): { svg: string; width: number; height: number };
export function renderPatternGlyphSvg(startDir: number, angles: number[], opts?: { pxPerStep?: number; greatSpell?: boolean; compact?: boolean }): string;
export function patternToSvg(startDir: number, angles: number[], opts?: { size?: number; grid?: boolean; greatSpell?: boolean; compact?: boolean }): { svg: string; width: number; height: number };
export function drawZappyPattern(canvas: HTMLCanvasElement, startDir: number, angles: number[], timestamp: number, opts?: { size?: number; pxPerStep?: number; transparent?: boolean; dark?: boolean; greatSpell?: boolean }): void;

export function decodeA85(str: string): Uint8Array;
export function parseNbt(bytes: Uint8Array | DataView): Record<string, unknown>;
export function splitTopLevel(s: string): string[];
export function parseIotaExpression(rawInput: string, index?: HexIndex | null): Record<string, unknown> | null;
export function parseStyledIota(inner: string): Record<string, unknown> | null;
export function parsePortable(raw: string): Record<string, unknown> | null;
export function parseIotaString(str: string, index?: HexIndex | null): Record<string, unknown>;
export function extractIota(nbt: unknown): Record<string, unknown>;
export function extractIotaFromSnbt(snbt: string): Record<string, unknown>;
export function fetchResourceSnbt(raw: string): Promise<string>;
export function renderIotaHtml(iota: Record<string, unknown>, sizeOrOpts?: number | { pxPerStep?: number; inList?: boolean; depth?: number; index?: HexIndex | null }, inListArg?: boolean, depthArg?: number): string;

export function createHexIndex(patterns?: HexPatternRaw[], bookEntries?: HexBookEntryRaw[]): HexIndex;

export function renderPatternGlyphHtml(resolved: HexPatternResolved | null, opts?: { pxPerStep?: number; compact?: boolean; raw?: string }): string;
export function renderBookRefHtml(entry: HexBookEntryResolved | null, customLabel?: string, rawKey?: string): string;
export function renderInlineIotaHtml(rawExpr: string, index?: HexIndex | null, opts?: { pxPerStep?: number }): string;
export function tokenizeSpellLine(body: string, index?: HexIndex | null): string[];
export function parseSpellBlock(code: string, index?: HexIndex | null): Array<Record<string, unknown>>;
export function renderSpellBlockHtml(code: string, index?: HexIndex | null, opts?: { pxPerStep?: number }): string;
export function renderStackBlockHtml(code: string, index?: HexIndex | null, opts?: { pxPerStep?: number }): string;
export function renderTraceBlockHtml(code: string, index?: HexIndex | null, opts?: { pxPerStep?: number }): string;
export function escapeRawIframes(html: string): string;
export function parseImageAltWidth(rawAlt: string): { alt: string; width: string | null; preset: string | null };
export function applyImageSizeAttrs(html: string): string;
export function parseBilibiliRef(input: string): { bvid: string; page: number | null; src: string } | null;
export function renderBilibiliEmbedHtml(parsedOrInput: string | { bvid: string; page?: number | null; src: string }): string;
export function tokenizeInlineDirectives(text: string): Array<{ type: string; value: string }>;
export function renderDirectiveHtml(kind: string, value: string, index?: HexIndex | null, opts?: { pxPerStep?: number }): string;

export function renderHexMarkdown(markdown: string, opts?: { marked?: { parse(src: string, options?: { async?: boolean }): string | Promise<string> }; index?: HexIndex | null; pxPerStep?: number; inlinePxPerStep?: number }): string;
