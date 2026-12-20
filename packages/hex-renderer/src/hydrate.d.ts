import type { HexIndex, HexPatternRaw, HexBookEntryRaw } from './index.js';

export interface HydrateHexOptions {
  index?: HexIndex | null;
  patterns?: HexPatternRaw[];
  bookEntries?: HexBookEntryRaw[];
  patternsUrl?: string;
  bookEntriesUrl?: string;
  patternUrlBase?: string;
}

export function loadHexData(opts?: HydrateHexOptions): Promise<HexIndex>;
export function hydrateHexContent(root?: HTMLElement | DocumentFragment, opts?: HydrateHexOptions): () => void;
export default hydrateHexContent;
