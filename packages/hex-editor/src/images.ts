// @hexcasting-cn/hex-editor — 前端图片压缩（WebP）、SHA-256 去重命名、IndexedDB 持久化与零依赖 ZIP 导出
import { IMAGE_STORE_NAME, openEditorDb } from './storage';

export const MAX_IMAGE_WIDTH = 1600;
export const WEBP_QUALITY = 0.8;
export const ASSET_DIR = 'assets';

export interface StoredImageAsset {
  filename: string;
  hash: string;
  hash8: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  originalName: string;
  blob: Blob;
  createdAt: string;
}

export interface StagedImageResult {
  asset: StoredImageAsset;
  deduped: boolean;
  compressed: boolean;
  markdown: string;
}

function sanitizeLabel(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function extFromFile(file: File): string {
  const m = String(file.name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

function isGifFile(file: File): boolean {
  return file.type === 'image/gif' || extFromFile(file) === 'gif';
}

function isSvgFile(file: File): boolean {
  return file.type === 'image/svg+xml' || extFromFile(file) === 'svg';
}

function isStaticBitmapFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const ext = extFromFile(file);
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/bmp' || mime === 'image/x-ms-bmp') {
    return true;
  }
  return ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'bmp';
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // 极简非安全上下文兜底（FNV-1a 双 32 位拼接，仅在 http:// 非 localhost 等无 subtle 场景触发）
  const bytes = new Uint8Array(buffer);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i];
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildImageFilename(labelOrSlug: string, hash8: string, ext: string): string {
  const cleanLabel = sanitizeLabel(labelOrSlug);
  const cleanExt = String(ext || 'webp').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webp';
  return cleanLabel ? `${cleanLabel}-${hash8}.${cleanExt}` : `${hash8}.${cleanExt}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function encodeBitmapToWebp(
  file: File,
  maxWidth = MAX_IMAGE_WIDTH,
  quality = WEBP_QUALITY,
): Promise<{ blob: Blob; width: number; height: number }> {
  let bitmap: ImageBitmap | null = null;
  let imgWidth = 0;
  let imgHeight = 0;

  if (typeof createImageBitmap === 'function') {
    bitmap = await createImageBitmap(file);
    imgWidth = bitmap.width;
    imgHeight = bitmap.height;
  }

  let targetW = imgWidth;
  let targetH = imgHeight;
  if (imgWidth > maxWidth) {
    targetW = maxWidth;
    targetH = Math.max(1, Math.round(imgHeight * (maxWidth / imgWidth)));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap?.close?.();
    throw new Error('Canvas 2D context unavailable');
  }

  if (bitmap) {
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close?.();
  } else {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('无法解码图片'));
        el.src = objectUrl;
      });
      imgWidth = img.naturalWidth || img.width;
      imgHeight = img.naturalHeight || img.height;
      targetW = imgWidth > maxWidth ? maxWidth : imgWidth;
      targetH = imgWidth > maxWidth ? Math.max(1, Math.round(imgHeight * (maxWidth / imgWidth))) : imgHeight;
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.drawImage(img, 0, 0, targetW, targetH);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  // Canvas 重绘会天然剥离 EXIF 元数据
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('WebP 编码失败'))),
      'image/webp',
      quality,
    );
  });

  return { blob, width: targetW, height: targetH };
}

export async function listStoredImages(): Promise<StoredImageAsset[]> {
  try {
    const db = await openEditorDb();
    return await new Promise<StoredImageAsset[]>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readonly');
      const req = tx.objectStore(IMAGE_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredImageAsset[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function findStoredImageByHash(hash: string): Promise<StoredImageAsset | null> {
  try {
    const db = await openEditorDb();
    return await new Promise<StoredImageAsset | null>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readonly');
      const store = tx.objectStore(IMAGE_STORE_NAME);
      if (store.indexNames.contains('hash')) {
        const req = store.index('hash').get(hash);
        req.onsuccess = () => resolve((req.result as StoredImageAsset) || null);
        req.onerror = () => reject(req.error);
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          const hit = ((req.result as StoredImageAsset[]) || []).find((it) => it.hash === hash);
          resolve(hit || null);
        };
        req.onerror = () => reject(req.error);
      }
    });
  } catch {
    return null;
  }
}

export async function saveStoredImage(asset: StoredImageAsset): Promise<void> {
  const db = await openEditorDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
    tx.objectStore(IMAGE_STORE_NAME).put(asset);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteStoredImage(filename: string): Promise<void> {
  try {
    const db = await openEditorDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      tx.objectStore(IMAGE_STORE_NAME).delete(filename);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
}

/**
 * 处理并暂存图片：
 * - PNG/JPG/JPEG/BMP：Canvas 重绘（去 EXIF）、最大宽度 1600px、转 WebP (q=0.8)
 * - GIF / SVG：保持原样不重编码
 * - 按 SHA-256 前 8 位自动重命名 `<slug/label>-<hash8>.<ext>` 并按完整 hash 去重
 */
export async function processAndStageImage(file: File, labelOrSlug = ''): Promise<StagedImageResult> {
  let blob: Blob = file;
  let ext = extFromFile(file);
  let mime = file.type || 'application/octet-stream';
  let width: number | undefined;
  let height: number | undefined;
  let compressed = false;

  if (isGifFile(file)) {
    ext = 'gif';
    mime = 'image/gif';
  } else if (isSvgFile(file)) {
    ext = 'svg';
    mime = 'image/svg+xml';
  } else if (isStaticBitmapFile(file)) {
    const encoded = await encodeBitmapToWebp(file, MAX_IMAGE_WIDTH, WEBP_QUALITY);
    blob = encoded.blob;
    width = encoded.width;
    height = encoded.height;
    ext = 'webp';
    mime = 'image/webp';
    compressed = true;
  } else if (file.type === 'image/webp' || ext === 'webp') {
    ext = 'webp';
    mime = 'image/webp';
  } else {
    throw new Error(`不支持的图片格式：${file.name || file.type}`);
  }

  const hash = await sha256Hex(await blob.arrayBuffer());
  const hash8 = hash.slice(0, 8);
  const altBase = String(file.name || 'image').replace(/\.[^.]+$/, '').replace(/[\[\]]/g, '').trim() || 'image';

  const existing = await findStoredImageByHash(hash);
  if (existing) {
    return {
      asset: existing,
      deduped: true,
      compressed,
      markdown: `![${altBase}](${ASSET_DIR}/${existing.filename})`,
    };
  }

  const filename = buildImageFilename(labelOrSlug, hash8, ext);
  const asset: StoredImageAsset = {
    filename,
    hash,
    hash8,
    mime,
    size: blob.size,
    width,
    height,
    originalName: file.name || filename,
    blob,
    createdAt: new Date().toISOString(),
  };

  await saveStoredImage(asset);
  return {
    asset,
    deduped: false,
    compressed,
    markdown: `![${altBase}](${ASSET_DIR}/${filename})`,
  };
}

/**
 * 提取 Markdown 中实际引用的相对 `assets/<filename>` 图片文件名（跳过代码块与行内代码）。
 */
export function extractReferencedImages(markdown: string): string[] {
  const src = String(markdown ?? '').replace(/\r\n/g, '\n');
  const found = new Set<string>();
  const lines = src.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  const scanText = (text: string) => {
    // 跳过反引号行内代码
    const withoutCode = text.replace(/(`+)[\s\S]*?\1/g, '');
    // Markdown 图片: ![alt](assets/foo.webp "title") 或 ![alt](./assets/foo.webp)
    const mdImgRe = /!\[[^\]]*\]\(\s*<?(?:\.\/)?assets\/([^)\s>"']+)(?:\s+["'][^"']*["'])?\s*>?\)/g;
    let m: RegExpExecArray | null;
    while ((m = mdImgRe.exec(withoutCode)) !== null) {
      const name = decodeURIComponent(m[1]).trim();
      if (name && !name.includes('..') && !name.includes('/')) found.add(name);
    }
    // HTML <img src="assets/foo.webp">
    const htmlImgRe = /<img\b[^>]*\bsrc=["'](?:\.\/)?assets\/([^"'?#]+)["']/gi;
    while ((m = htmlImgRe.exec(withoutCode)) !== null) {
      const name = decodeURIComponent(m[1]).trim();
      if (name && !name.includes('..') && !name.includes('/')) found.add(name);
    }
  };

  for (const line of lines) {
    if (!inFence) {
      const fm = line.match(/^\s*(`{3,}|~{3,})/);
      if (fm) {
        inFence = true;
        fenceChar = fm[1][0];
        fenceLen = fm[1].length;
        continue;
      }
      scanText(line);
    } else {
      const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        inFence = false;
      }
    }
  }

  return Array.from(found);
}

// --- 零依赖 PKZIP 2.0 (STORE method 0, UTF-8) 构建器 ---

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

export function buildZipBytes(entries: ZipEntryInput[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const data = entry.data;
    const sum = crc32(data);

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true); // signature
    lhv.setUint16(4, 20, true);         // version needed (2.0)
    lhv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lhv.setUint16(8, 0, true);          // method: STORE
    lhv.setUint16(10, 0, true);         // mod time
    lhv.setUint16(12, 0x5421, true);    // mod date (2022-01-01)
    lhv.setUint32(14, sum, true);       // crc32
    lhv.setUint32(18, data.length, true); // compressed size
    lhv.setUint32(22, data.length, true); // uncompressed size
    lhv.setUint16(26, nameBytes.length, true);
    lhv.setUint16(28, 0, true);         // extra length
    lh.set(nameBytes, 30);

    localParts.push(lh, data);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const chv = new DataView(ch.buffer);
    chv.setUint32(0, 0x02014b50, true); // signature
    chv.setUint16(4, 20, true);         // version made by
    chv.setUint16(6, 20, true);         // version needed
    chv.setUint16(8, 0x0800, true);     // UTF-8 filename flag
    chv.setUint16(10, 0, true);         // method: STORE
    chv.setUint16(12, 0, true);         // mod time
    chv.setUint16(14, 0x5421, true);    // mod date
    chv.setUint32(16, sum, true);       // crc32
    chv.setUint32(20, data.length, true); // compressed size
    chv.setUint32(24, data.length, true); // uncompressed size
    chv.setUint16(28, nameBytes.length, true);
    chv.setUint16(30, 0, true);         // extra length
    chv.setUint16(32, 0, true);         // comment length
    chv.setUint16(34, 0, true);         // disk number
    chv.setUint16(36, 0, true);         // internal attrs
    chv.setUint32(38, 0, true);         // external attrs
    chv.setUint32(42, offset, true);    // relative offset
    ch.set(nameBytes, 46);

    centralParts.push(ch);
    offset += lh.length + data.length;
  }

  let centralSize = 0;
  for (const cp of centralParts) centralSize += cp.length;

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdv = new DataView(eocd.buffer);
  eocdv.setUint32(0, 0x06054b50, true);
  eocdv.setUint16(4, 0, true);
  eocdv.setUint16(6, 0, true);
  eocdv.setUint16(8, entries.length, true);
  eocdv.setUint16(10, entries.length, true);
  eocdv.setUint32(12, centralSize, true);
  eocdv.setUint32(16, offset, true);
  eocdv.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const cp of centralParts) {
    out.set(cp, pos);
    pos += cp.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * 打包教程 Markdown 与正文中**实际引用**的图片资源为 .zip：
 * - <slug>.md
 * - assets/<filename>
 */
export async function buildTutorialZip(
  mdFilename: string,
  mdContent: string,
  assets: StoredImageAsset[],
): Promise<Blob> {
  const enc = new TextEncoder();
  const entries: ZipEntryInput[] = [
    { name: mdFilename, data: enc.encode(mdContent) },
  ];
  for (const asset of assets) {
    const bytes = new Uint8Array(await asset.blob.arrayBuffer());
    entries.push({ name: `${ASSET_DIR}/${asset.filename}`, data: bytes });
  }
  const zipBytes = buildZipBytes(entries);
  const copy = new Uint8Array(zipBytes.byteLength);
  copy.set(zipBytes);
  return new Blob([copy], { type: 'application/zip' });
}
