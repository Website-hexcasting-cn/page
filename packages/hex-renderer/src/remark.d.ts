import type { HexIndex } from './index.js';

export interface RemarkHexOptions {
  patternsPath?: string;
  bookEntriesPath?: string;
  index?: HexIndex;
  pxPerStep?: number;
  inlinePxPerStep?: number;
}

export function remarkHexTutorials(options?: RemarkHexOptions): (tree: unknown) => void;
export function clearRemarkIndexCache(): void;
export default remarkHexTutorials;
