// @hexcasting-cn/hex-editor — 零后端纯前端教程编辑器主组件
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import { EditorState, Compartment, Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { searchKeymap } from '@codemirror/search';
import { bracketMatching } from '@codemirror/language';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  ImagePlus,
  Layers,
  ListOrdered,
  PenTool,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react';
import { renderHexMarkdown, type HexIndex } from '@hexcasting-cn/hex-renderer';
import { hydrateHexContent, loadHexData } from '@hexcasting-cn/hex-renderer/hydrate';
import { createHexCompletionSource } from '../completions';
import { createHexLinter } from '../linter';
import {
  STARTER_DRAFT,
  composeFrontmatterMarkdown,
  createEmptyDraft,
  deleteDraft,
  listDrafts,
  parseFrontmatterMarkdown,
  saveDraft,
  type TutorialDraft,
} from '../storage';
import {
  buildTutorialZip,
  extractReferencedImages,
  formatBytes,
  listStoredImages,
  processAndStageImage,
  type StoredImageAsset,
} from '../images';
import { HexBookPickerModal, HexIotaBuilderModal, HexStaffPickerModal } from './HexStaffPicker';
import { HexImageCropModal } from './HexImageCropModal';

export interface HexEditorProps {
  patternsUrl?: string;
  bookEntriesUrl?: string;
  patternUrlBase?: string;
  githubRepo?: string;
  githubPostsPath?: string;
}

const themeCompartment = new Compartment();

function buildCmTheme(isDark: boolean) {
  return EditorView.theme(
    {
      '&': { backgroundColor: 'transparent', color: 'var(--hex-ink)' },
      '.cm-content': { caretColor: 'var(--hex-brand)' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--hex-brand)' },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: isDark ? 'rgba(183, 132, 247, 0.25)' : 'rgba(126, 58, 242, 0.16)',
      },
      '.cm-activeLine': {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(126, 58, 242, 0.035)',
      },
      '.cm-tooltip': {
        backgroundColor: 'var(--hex-surface-elevated)',
        color: 'var(--hex-ink)',
        border: '1px solid var(--hex-border)',
        borderRadius: '10px',
        boxShadow: '0 10px 30px rgba(0,0,0,0.18)',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: 'var(--hex-brand-soft)',
        color: 'var(--hex-brand)',
      },
    },
    { dark: isDark },
  );
}

const SPELL_SNIPPET = `\n\`\`\`hex\n// 你的法术示例\nhexcasting:get_caster\nhexcasting:entity_pos/eye\nNumerical Reflection: 5\n\`\`\`\n`;
const STACK_SNIPPET = `\n\`\`\`hexstack\n+ vec_0_64_0 # 新入栈\n- jump       # 被消耗\n"hello"\nravenmind: entity_小咩\n\`\`\`\n`;
const TRACE_SNIPPET = `\n\`\`\`hextrace\nstep: hexcasting:get_caster | 意识之精思\nstack:\n+ entity_小咩\n---\nstep: hexcasting:entity_pos/eye | 指南针之纯化\nstack:\n- entity_小咩\n+ vec_0_65.6_0\n\`\`\`\n`;
const BILIBILI_SNIPPET = `\n:bilibili[BV1xx411c7mD]\n`;
const PREVIEW_DEBOUNCE_MS = 280;

type PreviewSegment =
  | { kind: 'html'; key: string; html: string }
  | { kind: 'bilibili'; key: string; bvid: string; page?: number; src: string; title: string };

/**
 * 在 HTML 写入 DOM 前将相对路径 assets/<filename> 替换为对应的 blob: URL；
 * 若 IndexedDB 仍在初始化加载中，先移除 src 保留 data-orig-src，避免触发瞬时 404 请求。
 */
function resolvePreviewAssetUrls(html: string, urlMap: Map<string, string>, imagesReady: boolean): string {
  return html.replace(/<img\b([^>]*)>/gi, (full, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc=(["'])((?:\.\/)?assets\/([^"'?#]+))\1/i);
    if (!srcMatch) return full;
    const rawSrc = srcMatch[2];
    const fname = decodeURIComponent(srcMatch[3]).trim();
    const blobUrl = urlMap.get(fname);
    if (blobUrl) {
      const nextAttrs = attrs.replace(srcMatch[0], `src="${blobUrl}" data-orig-src="${rawSrc}" loading="lazy"`);
      return `<img${nextAttrs}>`;
    }
    if (!imagesReady) {
      const nextAttrs = attrs.replace(srcMatch[0], `data-orig-src="${rawSrc}" loading="lazy"`);
      return `<img${nextAttrs}>`;
    }
    return full;
  });
}

function splitPreviewSegments(html: string): PreviewSegment[] {
  const re = /<div class="hex-video-embed" data-hex-bilibili="1" data-bvid="(BV[0-9A-Za-z]{10})"(?: data-page="(\d+)")?><iframe\b[^>]*\bsrc="([^"]+)"[^>]*\btitle="([^"]*)"[^>]*><\/iframe><\/div>/g;
  const segments: PreviewSegment[] = [];
  const counts = new Map<string, number>();
  let lastIdx = 0;
  let htmlIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(html)) !== null) {
    if (m.index > lastIdx) {
      segments.push({ kind: 'html', key: `html-${htmlIdx++}`, html: html.slice(lastIdx, m.index) });
    }
    const bvid = m[1];
    const page = m[2] ? Number.parseInt(m[2], 10) : undefined;
    const baseKey = `${bvid}:${page ?? 1}`;
    const occ = (counts.get(baseKey) ?? 0) + 1;
    counts.set(baseKey, occ);
    const decodedSrc = m[3].replace(/&amp;/g, '&');
    const decodedTitle = m[4]
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    segments.push({
      kind: 'bilibili',
      key: `bili-${baseKey}-${occ}`,
      bvid,
      page,
      src: decodedSrc,
      title: decodedTitle || `Bilibili 视频 ${bvid}`,
    });
    lastIdx = re.lastIndex;
  }

  if (lastIdx < html.length) {
    segments.push({ kind: 'html', key: `html-${htmlIdx++}`, html: html.slice(lastIdx) });
  }
  return segments;
}

const BilibiliEmbedFrame = React.memo(function BilibiliEmbedFrame({
  bvid,
  page,
  src,
  title,
}: {
  bvid: string;
  page?: number;
  src: string;
  title: string;
}) {
  return (
    <div
      className="hex-video-embed"
      data-hex-bilibili="1"
      data-bvid={bvid}
      data-page={page && page > 1 ? String(page) : undefined}
    >
      <iframe
        src={src}
        title={title}
        loading="lazy"
        scrolling="no"
        frameBorder={0}
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
      />
    </div>
  );
});

function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|bmp|gif|svg|webp)$/i.test(file.name || '');
}

function isCroppableBitmap(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (mime === 'image/gif' || ext === 'gif' || mime === 'image/svg+xml' || ext === 'svg') return false;
  return isImageFile(file);
}

function applyWidthToImageMarkdown(markdown: string, widthPreset: string | null): string {
  return markdown.replace(/^!\[([^\]]*)\]\(([^)]+)\)$/, (_, rawAlt: string, url: string) => {
    const pipeIdx = rawAlt.lastIndexOf('|');
    let baseAlt = rawAlt;
    if (pipeIdx >= 0) {
      const spec = rawAlt.slice(pipeIdx + 1).trim().toLowerCase();
      if (/^(?:sm|md|lg|full|\d{1,3}%)$/.test(spec)) {
        baseAlt = rawAlt.slice(0, pipeIdx).trim();
      }
    }
    const nextAlt = widthPreset && widthPreset !== '100%' ? `${baseAlt}|${widthPreset}` : baseAlt;
    return `![${nextAlt}](${url})`;
  });
}

export function HexEditor({
  patternsUrl = '/pattern-data/patterns.json',
  bookEntriesUrl = '/pattern-data/book-entries.json',
  patternUrlBase = '/patterns',
  githubRepo = 'Website-hexcasting-cn/page',
  githubPostsPath = 'src/content/posts',
}: HexEditorProps) {
  const [drafts, setDrafts] = useState<TutorialDraft[]>([STARTER_DRAFT]);
  const [activeId, setActiveId] = useState<string>(STARTER_DRAFT.id);
  const [draft, setDraft] = useState<TutorialDraft>(STARTER_DRAFT);
  const [saveLabel, setSaveLabel] = useState('已加载示例');
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('split');
  const [fmOpen, setFmOpen] = useState(false);
  const [hexIndex, setHexIndex] = useState<HexIndex | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const [staffOpen, setStaffOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [iotaOpen, setIotaOpen] = useState(false);
  const [fileHandle, setFileHandle] = useState<FileSystemFileHandle | null>(null);
  const [stagedImages, setStagedImages] = useState<StoredImageAsset[]>([]);
  const [imagesReady, setImagesReady] = useState(false);
  const [previewBody, setPreviewBody] = useState(STARTER_DRAFT.body);
  const [cropQueue, setCropQueue] = useState<File[]>([]);
  const [cropIndex, setCropIndex] = useState(0);

  const indexRef = useRef<HexIndex | null>(null);
  const cmHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlMapRef = useRef<Map<string, string>>(new Map());
  const draftSlugRef = useRef(draft.slug);
  const suppressCmRef = useRef(false);
  const dirtyRef = useRef(false);
  const draftBodyRef = useRef(draft.body);
  indexRef.current = hexIndex;
  draftBodyRef.current = draft.body;
  draftSlugRef.current = draft.slug;

  // 切换草稿、恢复本地草稿或导入文件时同步到 CodeMirror（不写入撤销历史，避免 Ctrl+Z 回退到示例模板或上一篇草稿）
  const syncDocToCm = useCallback((nextBody: string) => {
    const view = viewRef.current;
    if (!view) return;
    const cur = view.state.doc.toString();
    if (cur === nextBody) return;
    suppressCmRef.current = true;
    view.dispatch({
      changes: { from: 0, to: cur.length, insert: nextBody },
      annotations: Transaction.addToHistory.of(false),
    });
    suppressCmRef.current = false;
  }, []);

  // 1. 加载图案/手册索引
  useEffect(() => {
    let alive = true;
    loadHexData({ patternsUrl, bookEntriesUrl }).then((idx) => {
      if (alive) setHexIndex(idx);
    });
    return () => {
      alive = false;
    };
  }, [patternsUrl, bookEntriesUrl]);

  // 2. 加载 IndexedDB 草稿
  useEffect(() => {
    let alive = true;
    listDrafts().then(async (list) => {
      if (!alive) return;
      if (list.length > 0) {
        dirtyRef.current = false;
        setDrafts(list);
        setActiveId(list[0].id);
        setDraft(list[0]);
        setPreviewBody(list[0].body);
        syncDocToCm(list[0].body);
        setSaveLabel('已从本地恢复');
      } else {
        await saveDraft(STARTER_DRAFT);
        if (!alive) return;
        dirtyRef.current = false;
        setDrafts([STARTER_DRAFT]);
        setActiveId(STARTER_DRAFT.id);
        setDraft(STARTER_DRAFT);
        setPreviewBody(STARTER_DRAFT.body);
        syncDocToCm(STARTER_DRAFT.body);
      }
    });
    return () => {
      alive = false;
    };
  }, [syncDocToCm]);

  // 2b. 从 IndexedDB 恢复已暂存的图片资产并生成 blob 预览 URL
  useEffect(() => {
    let alive = true;
    const urlMap = blobUrlMapRef.current;
    listStoredImages().then((items) => {
      if (!alive) return;
      for (const item of items) {
        if (!urlMap.has(item.filename)) {
          urlMap.set(item.filename, URL.createObjectURL(item.blob));
        }
      }
      setStagedImages(items);
      setImagesReady(true);
    }).catch(() => {
      if (alive) setImagesReady(true);
    });
    return () => {
      alive = false;
      for (const url of urlMap.values()) {
        URL.revokeObjectURL(url);
      }
      urlMap.clear();
    };
  }, []);

  // 3. 自动保存（防抖 450ms，仅在用户实际编辑/新建/导入后触发）
  useEffect(() => {
    if (!dirtyRef.current) return;
    let cancelled = false;
    const t = setTimeout(() => {
      saveDraft(draft).then(() => {
        if (cancelled) return;
        dirtyRef.current = false;
        const hm = new Date().toTimeString().slice(0, 5);
        setSaveLabel(`已保存 ${hm}`);
        setDrafts((prev) => {
          const others = prev.filter((d) => d.id !== draft.id);
          return [{ ...draft, updatedAt: new Date().toISOString() }, ...others];
        });
      });
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [draft]);

  // 4. 初始化 CodeMirror 6
  useEffect(() => {
    const host = cmHostRef.current;
    if (!host) return;
    const isDark = document.documentElement.classList.contains('dark');
    const state = EditorState.create({
      doc: draftBodyRef.current,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        bracketMatching(),
        markdown(),
        autocompletion({ override: [createHexCompletionSource(() => indexRef.current)] }),
        createHexLinter(() => indexRef.current),
        placeholder('在这里撰写 Markdown 教程，输入 :pat[ 搜索图案，:book[ 引用手册，:iota[ 构造 Iota…'),
        keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        EditorView.lineWrapping,
        themeCompartment.of(buildCmTheme(isDark)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !suppressCmRef.current) {
            const val = update.state.doc.toString();
            dirtyRef.current = true;
            setDraft((prev) => ({ ...prev, body: val }));
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    const mo = new MutationObserver(() => {
      const nextDark = document.documentElement.classList.contains('dark');
      view.dispatch({ effects: themeCompartment.reconfigure(buildCmTheme(nextDark)) });
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      mo.disconnect();
      view.destroy();
      viewRef.current = null;
    };
    // 仅挂载一次，切换草稿通过 suppressCmRef 同步 doc
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const insertSnippet = useCallback((snippet: string) => {
    const view = viewRef.current;
    if (!view) {
      dirtyRef.current = true;
      setDraft((prev) => ({ ...prev, body: prev.body + snippet }));
      return;
    }
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: snippet },
      selection: { anchor: sel.from + snippet.length },
    });
    view.focus();
  }, []);

  // 4b. 预览内容防抖（输入时避免频繁重建 DOM 与中断 iframe 请求）
  useEffect(() => {
    if (draft.body === previewBody) return;
    const t = setTimeout(() => {
      setPreviewBody(draft.body);
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [draft.body, previewBody]);

  // 5. 同构 HTML 预览（与 /posts/[id] 共用 hex-renderer，加异常隔离防崩；渲染前即解析 assets/* 为 blob URL，避免瞬时 404）
  const previewHtml = useMemo(() => {
    try {
      const raw = renderHexMarkdown(previewBody, { marked, index: hexIndex, pxPerStep: 14, inlinePxPerStep: 11 });
      return resolvePreviewAssetUrls(raw, blobUrlMapRef.current, imagesReady);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return `<p class="hex-token-missing">预览解析异常：${msg.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c))}</p>`;
    }
  }, [previewBody, hexIndex, stagedImages, imagesReady]);

  const previewSegments = useMemo(() => splitPreviewSegments(previewHtml), [previewHtml]);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    return hydrateHexContent(el, { index: hexIndex, patternUrlBase });
  }, [previewHtml, hexIndex, patternUrlBase, mode]);

  const referencedImageNames = useMemo(() => extractReferencedImages(draft.body), [draft.body]);
  const referencedStoredImages = useMemo(() => {
    if (!referencedImageNames.length || !stagedImages.length) return [];
    const byName = new Map(stagedImages.map((it) => [it.filename, it]));
    return referencedImageNames.map((name) => byName.get(name)).filter((it): it is StoredImageAsset => Boolean(it));
  }, [referencedImageNames, stagedImages]);

  const stageAndInsertImages = useCallback(async (items: Array<{ file: File; widthPreset?: string | null }>) => {
    if (!items.length) return;
    const snippets: string[] = [];
    const notes: string[] = [];
    const addedAssets: StoredImageAsset[] = [];

    for (const { file, widthPreset = null } of items) {
      try {
        const result = await processAndStageImage(file, draftSlugRef.current || '');
        if (!blobUrlMapRef.current.has(result.asset.filename)) {
          blobUrlMapRef.current.set(result.asset.filename, URL.createObjectURL(result.asset.blob));
        }
        addedAssets.push(result.asset);
        snippets.push(applyWidthToImageMarkdown(result.markdown, widthPreset));
        if (result.deduped) {
          notes.push(`已复用 ${result.asset.filename}`);
        } else if (result.compressed) {
          notes.push(`已压缩 ${result.asset.filename}（${formatBytes(result.asset.size)}）`);
        } else {
          notes.push(`已插入 ${result.asset.filename}（${formatBytes(result.asset.size)}）`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        notes.push(msg);
      }
    }

    if (addedAssets.length) {
      setStagedImages((prev) => {
        const map = new Map(prev.map((it) => [it.filename, it]));
        for (const a of addedAssets) map.set(a.filename, a);
        return Array.from(map.values());
      });
    }
    if (snippets.length) {
      insertSnippet(`\n${snippets.join('\n\n')}\n`);
    }
    if (notes.length) {
      setSaveLabel(notes[notes.length - 1]);
    }
  }, [insertSnippet]);

  const handleImageFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const directFiles = files.filter((f) => !isCroppableBitmap(f));
    const croppableFiles = files.filter(isCroppableBitmap);

    if (directFiles.length) {
      await stageAndInsertImages(directFiles.map((file) => ({ file })));
    }
    if (croppableFiles.length) {
      setCropQueue(croppableFiles);
      setCropIndex(0);
    }
  }, [stageAndInsertImages]);

  const handleCropCancel = useCallback(() => {
    setCropQueue([]);
    setCropIndex(0);
  }, []);

  const handleCropConfirm = useCallback(async (file: File, widthPreset: string | null) => {
    await stageAndInsertImages([{ file, widthPreset }]);
    if (cropIndex + 1 < cropQueue.length) {
      setCropIndex((i) => i + 1);
    } else {
      setCropQueue([]);
      setCropIndex(0);
    }
  }, [stageAndInsertImages, cropIndex, cropQueue.length]);

  const applyWidthPresetAtCursor = useCallback((widthPreset: string | null) => {
    const view = viewRef.current;
    if (!view) return;
    const pos = view.state.selection.main.head;
    const line = view.state.doc.lineAt(pos);
    const imgRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
    let m: RegExpExecArray | null;
    while ((m = imgRe.exec(line.text)) !== null) {
      const from = line.from + m.index;
      const to = from + m[0].length;
      const next = applyWidthToImageMarkdown(m[0], widthPreset);
      view.dispatch({
        changes: { from, to, insert: next },
        selection: { anchor: from + next.length },
      });
      view.focus();
      setSaveLabel(`已设置图片宽度 ${widthPreset || '100%'}`);
      return;
    }
    setSaveLabel('请将光标移到图片行');
  }, []);

  const handleImageInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter(isImageFile);
    e.target.value = '';
    if (files.length) await handleImageFiles(files);
  };

  const updateDraftField = <K extends keyof TutorialDraft>(key: K, value: TutorialDraft[K]) => {
    dirtyRef.current = true;
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const flushDirtyDraft = () => {
    if (!dirtyRef.current) return;
    const snapshot: TutorialDraft = { ...draft, updatedAt: new Date().toISOString() };
    void saveDraft(snapshot);
    setDrafts((prev) => [snapshot, ...prev.filter((d) => d.id !== snapshot.id)]);
  };

  const handleSelectDraft = (id: string) => {
    const target = drafts.find((d) => d.id === id);
    if (!target) return;
    flushDirtyDraft();
    dirtyRef.current = false;
    setActiveId(target.id);
    setDraft(target);
    setPreviewBody(target.body);
    setFileHandle(null);
    syncDocToCm(target.body);
  };

  const handleNewDraft = () => {
    flushDirtyDraft();
    const created = createEmptyDraft(`未命名教程 ${drafts.length + 1}`);
    dirtyRef.current = true;
    setDrafts((prev) => [created, ...prev]);
    setActiveId(created.id);
    setDraft(created);
    setPreviewBody(created.body);
    setFileHandle(null);
    syncDocToCm(created.body);
    setFmOpen(true);
  };

  const handleDeleteDraft = async () => {
    if (drafts.length <= 1) return;
    await deleteDraft(draft.id);
    const rest = drafts.filter((d) => d.id !== draft.id);
    dirtyRef.current = false;
    setDrafts(rest);
    setActiveId(rest[0].id);
    setDraft(rest[0]);
    setPreviewBody(rest[0].body);
    setFileHandle(null);
    syncDocToCm(rest[0].body);
  };

  const importMarkdownText = (text: string, filename = '') => {
    flushDirtyDraft();
    const parsed = parseFrontmatterMarkdown(text, filename);
    const imported: TutorialDraft = {
      id: `import-${Date.now().toString(36)}`,
      title: parsed.title || filename.replace(/\.mdx?$/i, '') || '导入的教程',
      author: parsed.author || '',
      date: parsed.date || new Date().toISOString().slice(0, 10),
      slug: parsed.slug || `tutorial-${Date.now().toString(36)}`,
      description: parsed.description || '',
      body: parsed.body ?? text,
      updatedAt: new Date().toISOString(),
    };
    dirtyRef.current = true;
    setDrafts((prev) => [imported, ...prev]);
    setActiveId(imported.id);
    setDraft(imported);
    setPreviewBody(imported.body);
    syncDocToCm(imported.body);
    setSaveLabel(`已导入 ${filename || '.md'}`);
  };

  const handleOpenFile = async () => {
    const win = window as unknown as {
      showOpenFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle[]>;
    };
    if (typeof win.showOpenFilePicker === 'function') {
      try {
        const [handle] = await win.showOpenFilePicker({
          types: [{ description: 'Markdown 教程', accept: { 'text/markdown': ['.md', '.mdx'] } }],
          multiple: false,
        });
        const file = await handle.getFile();
        setFileHandle(handle);
        importMarkdownText(await file.text(), file.name);
        return;
      } catch {
        return;
      }
    }
    fileInputRef.current?.click();
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileHandle(null);
    importMarkdownText(await file.text(), file.name);
    e.target.value = '';
  };

  const handleSaveBack = async () => {
    if (!fileHandle) return;
    try {
      const writable = await fileHandle.createWritable();
      await writable.write(composeFrontmatterMarkdown(draft));
      await writable.close();
      setSaveLabel('已回写本地文件');
    } catch {
      setSaveLabel('回写失败，请改用下载');
    }
  };

  const handleDownload = async () => {
    const md = composeFrontmatterMarkdown(draft);
    const safeSlug = (draft.slug || 'tutorial').replace(/[^a-zA-Z0-9_-]+/g, '-');
    const mdFilename = `${safeSlug}.md`;
    if (referencedStoredImages.length > 0) {
      try {
        const zipBlob = await buildTutorialZip(mdFilename, md, referencedStoredImages);
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeSlug}.zip`;
        a.click();
        URL.revokeObjectURL(url);
        setSaveLabel(`已导出 ${safeSlug}.zip（含 ${referencedStoredImages.length} 张引用图片）`);
        return;
      } catch {
        setSaveLabel('ZIP 打包失败，请重试');
        return;
      }
    }
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = mdFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(composeFrontmatterMarkdown(draft));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setSaveLabel('复制失败');
    }
  };

  const handleGithubSubmit = () => {
    const md = composeFrontmatterMarkdown(draft);
    navigator.clipboard?.writeText(md).catch(() => {});
    const filename = `${(draft.slug || 'tutorial').replace(/[^a-zA-Z0-9_-]+/g, '-')}.md`;
    const url = `https://github.com/${githubRepo}/new/master/${githubPostsPath}?filename=${encodeURIComponent(filename)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    setSaveLabel('已复制全文并打开 GitHub');
  };

  return (
    <div className="hex-ed-shell">
      <input ref={fileInputRef} type="file" accept=".md,.mdx,text/markdown" hidden onChange={handleFileInput} />
      <input ref={imageInputRef} type="file" accept="image/*" multiple hidden onChange={handleImageInput} />

      {/* 顶部工具条 */}
      <div className="hex-ed-topbar">
        <div className="hex-ed-group">
          <select
            className="hex-ed-select"
            aria-label="切换草稿"
            value={activeId}
            onChange={(e) => handleSelectDraft(e.target.value)}
          >
            {drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || '未命名教程'}
              </option>
            ))}
          </select>
          <button type="button" className="hex-ed-btn" onClick={handleNewDraft} title="新建草稿">
            <Plus size={14} /> 新建
          </button>
          <button
            type="button"
            className="hex-ed-btn is-ghost is-danger"
            disabled={drafts.length <= 1}
            onClick={handleDeleteDraft}
            title="删除当前草稿"
            aria-label="删除当前草稿"
          >
            <Trash2 size={14} />
          </button>
          <span className="hex-ed-status">{saveLabel}</span>
        </div>

        <div className="hex-ed-group">
          <div className="hex-ed-segmented" role="group" aria-label="视图模式">
            <button type="button" className={`hex-ed-btn${mode === 'edit' ? ' is-active' : ''}`} onClick={() => setMode('edit')}>编辑</button>
            <button type="button" className={`hex-ed-btn${mode === 'split' ? ' is-active' : ''}`} onClick={() => setMode('split')}>分屏</button>
            <button type="button" className={`hex-ed-btn${mode === 'preview' ? ' is-active' : ''}`} onClick={() => setMode('preview')}>预览</button>
          </div>
          <button type="button" className="hex-ed-btn" onClick={handleOpenFile}>
            <FolderOpen size={14} /> 打开 .md
          </button>
          <button type="button" className="hex-ed-btn" onClick={handleCopy}>
            <Copy size={14} /> {copied ? '已复制' : '复制'}
          </button>
          <button type="button" className="hex-ed-btn" onClick={handleGithubSubmit} title="复制完整 Markdown 并打开 GitHub 新建文章页">
            <ExternalLink size={14} /> 投稿
          </button>
          {fileHandle ? (
            <button type="button" className="hex-ed-btn is-primary" onClick={handleSaveBack}>
              <Save size={14} /> 回写本地
            </button>
          ) : (
            <button
              type="button"
              className="hex-ed-btn is-primary"
              onClick={handleDownload}
              title={referencedStoredImages.length > 0 ? `打包导出 Markdown 及正文引用的 ${referencedStoredImages.length} 张图片` : '下载 Markdown 文件'}
            >
              <Download size={14} /> {referencedStoredImages.length > 0 ? `导出 .zip (${referencedStoredImages.length})` : '下载 .md'}
            </button>
          )}
        </div>
      </div>

      {/* 写作辅助条 */}
      <div className="hex-ed-assist">
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => setFmOpen((v) => !v)}>
          {fmOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          文章信息
        </button>
        <span style={{ width: 1, height: 18, background: 'var(--hex-border)', margin: '0 2px' }} />
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => setStaffOpen(true)}>
          <PenTool size={14} /> 图案 / 手绘板
        </button>
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => setBookOpen(true)}>
          <BookOpen size={14} /> 手册章节
        </button>
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => setIotaOpen(true)}>
          <Sparkles size={14} /> Iota 构造器
        </button>
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => insertSnippet(SPELL_SNIPPET)}>
          <Code2 size={14} /> 法术块
        </button>
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => insertSnippet(STACK_SNIPPET)}>
          <Layers size={14} /> 栈快照
        </button>
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => insertSnippet(TRACE_SNIPPET)}>
          <ListOrdered size={14} /> 分步推演
        </button>
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => imageInputRef.current?.click()} title="插入图片（支持拖拽/粘贴与交互裁剪；位图自动压缩为 WebP 并去重命名）">
          <ImagePlus size={14} /> 图片
        </button>
        <div className="hex-ed-size-group" role="group" aria-label="快捷调整光标所在行图片宽度">
          <button type="button" className="hex-ed-btn" onClick={() => applyWidthPresetAtCursor('50%')} title="将光标所在行的图片宽度设为 50%">50%</button>
          <button type="button" className="hex-ed-btn" onClick={() => applyWidthPresetAtCursor('75%')} title="将光标所在行的图片宽度设为 75%">75%</button>
          <button type="button" className="hex-ed-btn" onClick={() => applyWidthPresetAtCursor(null)} title="将光标所在行的图片宽度恢复为 100%">100%</button>
        </div>
        <button type="button" className="hex-ed-btn is-ghost" onClick={() => insertSnippet(BILIBILI_SNIPPET)} title="插入安全的 Bilibili 视频嵌入指令">
          <Video size={14} /> B站视频
        </button>
      </div>

      {/* 可折叠 Frontmatter 表单 */}
      {fmOpen && (
        <div className="hex-ed-fm">
          <div className="hex-ed-fm-grid">
            <div className="hex-ed-field">
              <label htmlFor="fm-title">标题 (title)</label>
              <input id="fm-title" className="hex-ed-input" value={draft.title} onChange={(e) => updateDraftField('title', e.target.value)} />
            </div>
            <div className="hex-ed-field">
              <label htmlFor="fm-author">作者 (author)</label>
              <input id="fm-author" className="hex-ed-input" value={draft.author} onChange={(e) => updateDraftField('author', e.target.value)} />
            </div>
            <div className="hex-ed-field">
              <label htmlFor="fm-date">日期 (date)</label>
              <input id="fm-date" type="date" className="hex-ed-input" value={draft.date} onChange={(e) => updateDraftField('date', e.target.value)} />
            </div>
            <div className="hex-ed-field">
              <label htmlFor="fm-slug">文件名标识 (slug)</label>
              <input id="fm-slug" className="hex-ed-input" value={draft.slug} onChange={(e) => updateDraftField('slug', e.target.value)} />
            </div>
            <div className="hex-ed-field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="fm-desc">摘要 (description)</label>
              <input id="fm-desc" className="hex-ed-input" value={draft.description} onChange={(e) => updateDraftField('description', e.target.value)} />
            </div>
          </div>
        </div>
      )}

      {/* 主工作区 */}
      <div className={`hex-ed-main${mode === 'edit' ? ' is-edit-only' : mode === 'preview' ? ' is-preview-only' : ''}`}>
        <div
          className="hex-ed-pane-editor"
          style={mode === 'preview' ? { display: 'none' } : undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = Array.from(e.dataTransfer.files ?? []);
            const imageFiles = dropped.filter(isImageFile);
            if (imageFiles.length > 0) {
              await handleImageFiles(imageFiles);
              return;
            }
            const file = dropped[0];
            if (file) importMarkdownText(await file.text(), file.name);
          }}
          onPaste={(e) => {
            const items = Array.from(e.clipboardData?.files ?? []).filter(isImageFile);
            if (items.length > 0) {
              e.preventDefault();
              void handleImageFiles(items);
            }
          }}
        >
          {dragOver && <div className="hex-ed-drop-overlay">松开以导入 Markdown 或插入图片</div>}
          <div ref={cmHostRef} className="hex-ed-cm-host" />
        </div>

        <div
          className="hex-ed-pane-preview"
          style={mode === 'edit' ? { display: 'none' } : undefined}
          ref={previewRef}
        >
          <article className="hex-ed-article">
            <header className="hex-ed-article-head">
              <div className="hex-ed-article-meta">
                {draft.date || '草稿'}
                {draft.author ? ` · ${draft.author}` : ''}
              </div>
              <h1 className="hex-ed-article-title">{draft.title || '未命名教程'}</h1>
              {draft.description && <p className="hex-ed-article-desc">{draft.description}</p>}
            </header>
            <div className="hex-ed-prose">
              {previewSegments.map((seg) => (
                seg.kind === 'bilibili' ? (
                  <BilibiliEmbedFrame
                    key={seg.key}
                    bvid={seg.bvid}
                    page={seg.page}
                    src={seg.src}
                    title={seg.title}
                  />
                ) : (
                  <div key={seg.key} dangerouslySetInnerHTML={{ __html: seg.html }} />
                )
              ))}
            </div>
          </article>
        </div>
      </div>

      {/* 弹窗 */}
      <HexStaffPickerModal open={staffOpen} index={hexIndex} onClose={() => setStaffOpen(false)} onInsert={insertSnippet} />
      <HexBookPickerModal open={bookOpen} index={hexIndex} onClose={() => setBookOpen(false)} onInsert={insertSnippet} />
      <HexIotaBuilderModal open={iotaOpen} index={hexIndex} onClose={() => setIotaOpen(false)} onInsert={insertSnippet} />
      <HexImageCropModal
        open={cropQueue.length > 0}
        file={cropQueue[cropIndex] ?? null}
        queueIndex={cropIndex + 1}
        queueTotal={cropQueue.length}
        onCancel={handleCropCancel}
        onConfirm={handleCropConfirm}
      />
    </div>
  );
}

export default HexEditor;
