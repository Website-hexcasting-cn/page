import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Filter,
  Loader2,
  PenTool,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { patternToSvg, drawZappyPattern } from '../../lib/patternRender.js';
import { enrichPattern } from '../../lib/patternEnrich.js';
import { getPatternPackages, fetchLatestPatternRelease } from '../../lib/hexdocData.js';
import { buildPatternIndex, searchPatterns, matchByBoardCoords } from '../../lib/patternSearch.js';
import { getCachedWheel, putCachedWheel, mapPool } from '../../lib/patternCache.js';
import { buildSignatureCollisions } from '../../lib/patternKeys.js';
import { StaffBoard, type AxialCoord } from './StaffBoard';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Dialog, DialogContent } from '../ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { cn } from '../ui/utils';

const HEX_DIR_NAMES = ['NORTH_EAST', 'EAST', 'SOUTH_EAST', 'SOUTH_WEST', 'WEST', 'NORTH_WEST'];
const ANGLE_CHARS = ['w', 'e', 'd', 's', 'a', 'q'];
const LANG_LABELS: Record<string, string> = {
  en_us: 'English',
  zh_cn: '简体中文',
  zh_tw: '繁體中文',
  ja_jp: '日本語',
  ko_kr: '한국어',
  ru_ru: 'Русский',
  de_de: 'Deutsch',
  fr_fr: 'Français',
  es_es: 'Español',
  pl_pl: 'Polski',
};
const MAX_WHEEL_BYTES = 25 * 1024 * 1024;
const PAGE_SIZE = 60;

interface PatternDesc {
  title?: string;
  text?: string;
}

export interface PatternRecord {
  id: string;
  ns?: string | null;
  modid: string;
  pkg: string;
  startDir: number;
  angles: number[];
  names: Record<string, string>;
  is_per_world?: boolean;
  args?: unknown;
  desc?: Record<string, PatternDesc>;
  category?: string;
  canonicalKey?: string;
  pinyin?: string;
  pinyinInitials?: string;
}

interface PatternMeta {
  schemaVersion?: number;
  updatedAt?: string;
  total?: number;
  packages?: number;
  langs: string[];
  withDesc?: number;
}

const regName = (p: PatternRecord) => (p.ns ? `${p.ns}:${p.id}` : p.id);
const langLabel = (l: string) => LANG_LABELS[l] ?? l;
const angleChar = (a: number) => ANGLE_CHARS[((a % 6) + 6) % 6] ?? '';
const dirName = (p: PatternRecord) => HEX_DIR_NAMES[((p.startDir % 6) + 6) % 6] ?? 'NORTH_EAST';
const signature = (p: PatternRecord) => (p.angles || []).map(angleChar).join('');
const signatureWrapped = (p: PatternRecord) => `{${dirName(p)},${signature(p)}}`;
const iotaPortable = (p: PatternRecord) => `iota:pattern${signatureWrapped(p)}`;

function displayName(p: PatternRecord, lang: string): string {
  return (
    p.names?.[lang] ??
    p.names?.zh_cn ??
    p.names?.en_us ??
    Object.values(p.names || {})[0] ??
    p.id
  );
}

function bookDesc(p: PatternRecord, lang: string): { title?: string; text?: string; lang: string } | null {
  if (!p.desc) return null;
  const order = [lang, 'zh_cn', 'en_us', ...Object.keys(p.desc)];
  for (const l of order) {
    const d = p.desc[l];
    if (d && (d.title || d.text)) return { ...d, lang: l };
  }
  return null;
}

function formatArgsSummary(args: unknown): string {
  if (!args) return '';
  if (typeof args === 'string') return args;
  if (Array.isArray(args)) return args.join(' → ');
  if (typeof args === 'object') {
    const rec = args as { in?: unknown; out?: unknown };
    const inp = Array.isArray(rec.in) ? rec.in.join(', ') : String(rec.in ?? '');
    const out = Array.isArray(rec.out) ? rec.out.join(', ') : String(rec.out ?? '');
    if (inp || out) return `${inp || '∅'} → ${out || '∅'}`;
  }
  return '';
}

function formatDateShort(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** 懒加载 SVG 缩略图，避免一次生成数百个 SVG 字符串卡顿 */
function LazyPatternThumb({ pattern }: { pattern: PatternRecord }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [svg, setSvg] = useState<string>('');

  useEffect(() => {
    setSvg('');
    const el = hostRef.current;
    if (!el) return;
    let cancelled = false;
    const renderSvg = () => {
      if (cancelled) return;
      const out = patternToSvg(pattern.startDir, pattern.angles, {
        size: 16,
        grid: false,
        greatSpell: Boolean(pattern.is_per_world),
        compact: true,
      }).svg;
      setSvg(out);
    };

    if (typeof IntersectionObserver === 'undefined') {
      renderSvg();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          renderSvg();
          io.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [pattern]);

  return (
    <div
      ref={hostRef}
      className="shrink-0 w-[72px] h-[72px] flex items-center justify-center rounded-xl bg-[#121626] border border-purple-400/25 p-1 overflow-hidden [&_svg]:block [&_svg]:w-full [&_svg]:h-full"
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

type CollisionItem = { reg: string; modid: string; names: Record<string, string> };
type SearchResultRow = { p: PatternRecord; matchKind?: 'exact' | 'partial' };

interface DetailBodyProps {
  pattern: PatternRecord;
  lang: string;
  renderMode: 'svg' | 'zappy';
  onRenderModeChange: (mode: 'svg' | 'zappy') => void;
  collisions: CollisionItem[] | undefined;
  onSelectReg: (reg: string) => void;
}

function PatternDetailBody({
  pattern,
  lang,
  renderMode,
  onRenderModeChange,
  collisions,
  onSelectReg,
}: DetailBodyProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<string>('');
  const curName = displayName(pattern, lang);
  const reg = regName(pattern);
  const sigWrap = signatureWrapped(pattern);
  const sigOnly = signature(pattern);
  const desc = bookDesc(pattern, lang);
  const argsText = formatArgsSummary(pattern.args);

  const svgResult = useMemo(
    () =>
      patternToSvg(pattern.startDir, pattern.angles, {
        size: 24,
        grid: true,
        greatSpell: Boolean(pattern.is_per_world),
      }),
    [pattern],
  );

  useEffect(() => {
    if (renderMode !== 'zappy') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    const loop = (ts: number) => {
      // 显式传入 greatSpell，防止流光动画泄露卓越法术笔顺起点
      drawZappyPattern(canvas, pattern.startDir, pattern.angles, ts, {
        size: 22,
        greatSpell: Boolean(pattern.is_per_world),
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [pattern, renderMode]);

  const copyValue = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(`已复制${label}`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1300);
    } catch {
      toast.error('剪贴板写入失败，请手动复制');
    }
  };

  const downloadSvg = () => {
    const blob = new Blob([svgResult.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${pattern.id.replace(/[^a-z0-9_-]/gi, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已下载矢量 SVG');
  };

  const otherNames = Object.entries(pattern.names || {}).filter(([, n]) => n && n !== curName);
  const otherCollisions = (collisions || []).filter((c) => c.reg !== reg);

  const copyButtons: Array<[string, string, string]> = [
    ['reg', '注册名', reg],
    ['sig', '完整签名', sigWrap],
    ['iota', '便携格式', iotaPortable(pattern)],
    ...(sigOnly ? [['angles', '仅笔顺', sigOnly] as [string, string, string]] : []),
  ];

  return (
    <div className="space-y-4">
      {/* 石板预览区 */}
      <div className="relative flex min-h-[188px] items-center justify-center rounded-xl border border-purple-400/30 bg-[#121626] px-4 pt-11 pb-4 shadow-inner">
        <div className="absolute top-2.5 left-2.5">
          <button
            type="button"
            onClick={downloadSvg}
            title="下载 SVG 矢量图"
            className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/20 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            SVG
          </button>
        </div>
        <div className="absolute top-2.5 right-2.5">
          <Tabs value={renderMode} onValueChange={(v) => onRenderModeChange(v as 'svg' | 'zappy')}>
            <TabsList>
              <TabsTrigger value="svg">矢量图</TabsTrigger>
              <TabsTrigger value="zappy">流光动画</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        {renderMode === 'zappy' ? (
          <canvas ref={canvasRef} className="max-w-full h-auto block" />
        ) : (
          <div
            className="flex w-full items-center justify-center [&_svg]:block [&_svg]:w-full [&_svg]:h-auto [&_svg]:max-h-[260px]"
            style={{
              maxWidth: `${Math.min(340, Math.max(180, Math.ceil(svgResult.width)))}px`,
            }}
            dangerouslySetInnerHTML={{ __html: svgResult.svg }}
          />
        )}
      </div>

      {/* 名称与元信息 */}
      <div className="space-y-2">
        <div>
          <h2 className="text-lg font-bold text-[var(--ink)] leading-snug">{curName}</h2>
          <p className="font-mono text-xs text-[var(--brand)] break-all mt-0.5">{reg}</p>
          <p className="font-mono text-xs text-[var(--ink-muted)] break-all mt-0.5">{sigWrap}</p>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <Badge variant="brand">{pattern.modid}</Badge>
          {pattern.is_per_world && <Badge variant="amber">卓越法术</Badge>}
          {pattern.category && <Badge variant="default">{pattern.category}</Badge>}
          {argsText && <Badge variant="mono">{argsText}</Badge>}
        </div>
        {otherNames.length > 0 && (
          <p className="text-xs text-[var(--ink-faint)] leading-relaxed pt-1">
            {otherNames.map(([l, n], idx) => (
              <React.Fragment key={l}>
                {idx > 0 && <span className="mx-1.5">·</span>}
                <span title={langLabel(l)} className="cursor-help">
                  {n}
                </span>
              </React.Fragment>
            ))}
          </p>
        )}
      </div>

      {/* 一键复制按钮组 */}
      <div className="flex flex-wrap gap-2">
        {copyButtons.map(([key, label, value]) => {
          const isCopied = copiedKey === key;
          return (
            <Button
              key={key}
              size="sm"
              variant={isCopied ? 'primary' : 'outline'}
              className={cn(isCopied && 'bg-emerald-600 hover:bg-emerald-600 border-emerald-600')}
              onClick={() => copyValue(key, value, label)}
            >
              {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {isCopied ? '已复制' : `复制${label}`}
            </Button>
          );
        })}
      </div>

      {/* 同形图案碰撞提示 */}
      {otherCollisions.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            同形图案（{otherCollisions.length + 1} 个模组共用相同笔画形状）
          </div>
          <div className="flex flex-wrap gap-1.5">
            {otherCollisions.map((c) => (
              <button
                key={c.reg}
                type="button"
                onClick={() => onSelectReg(c.reg)}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-[var(--card)] px-2 py-0.5 text-xs text-[var(--ink)] hover:border-[var(--brand)] cursor-pointer"
              >
                <span className="font-medium">{c.names[lang] ?? c.names.zh_cn ?? c.names.en_us ?? c.reg}</span>
                <span className="text-[var(--ink-faint)]">({c.modid})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 手册说明 */}
      <div className="border-t border-[var(--border)] pt-3.5 space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--brand)]">
          手册说明
          {desc && desc.lang !== lang && (
            <span className="font-normal normal-case text-[var(--ink-faint)]">
              （{langLabel(desc.lang)}）
            </span>
          )}
        </div>
        {desc ? (
          <>
            {desc.title && <div className="text-sm font-semibold text-[var(--ink)]">{desc.title}</div>}
            {desc.text ? (
              <div className="text-sm text-[var(--ink-muted)] leading-relaxed whitespace-pre-line">
                {desc.text}
              </div>
            ) : (
              <div className="text-sm text-[var(--ink-faint)]">暂无手册说明</div>
            )}
          </>
        ) : (
          <div className="text-sm text-[var(--ink-faint)]">暂无手册说明</div>
        )}
      </div>
    </div>
  );
}

export default function PatternsWorkspace() {
  const [patterns, setPatterns] = useState<PatternRecord[]>([]);
  const [meta, setMeta] = useState<PatternMeta>({ langs: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [live, setLive] = useState(false);
  const [syncNote, setSyncNote] = useState('');

  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [argsInput, setArgsInput] = useState('');
  const [debouncedArgs, setDebouncedArgs] = useState('');
  const [modFilter, setModFilter] = useState('');
  const [perWorldFilter, setPerWorldFilter] = useState<'' | 'yes' | 'no'>('');
  const [descFilter, setDescFilter] = useState<'' | 'yes' | 'no'>('');
  const [lang, setLang] = useState('zh_cn');
  const [selectedId, setSelectedId] = useState('');
  const [renderMode, setRenderMode] = useState<'svg' | 'zappy'>('svg');

  const [showFilters, setShowFilters] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const [boardCoords, setBoardCoords] = useState<AxialCoord[]>([]);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [isMobile, setIsMobile] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const staticBackupRef = useRef<Map<string, Pick<PatternRecord, 'desc' | 'category' | 'pinyin' | 'pinyinInitials'>>>(new Map());
  const urlReadyRef = useRef(false);

  // 初始化读取 URL 参数与断点检测
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get('q') ?? '';
    const mod = sp.get('mod') ?? '';
    const pw = sp.get('pw');
    const hd = sp.get('desc');
    const args = sp.get('args') ?? '';
    const l = sp.get('lang');
    const id = sp.get('id') ?? '';

    if (q) {
      setQueryInput(q);
      setDebouncedQuery(q);
    }
    if (mod) {
      setModFilter(mod);
      setShowFilters(true);
    }
    if (pw === 'yes' || pw === 'no') {
      setPerWorldFilter(pw);
      setShowFilters(true);
    }
    if (hd === 'yes' || hd === 'no') {
      setDescFilter(hd);
      setShowFilters(true);
    }
    if (args) {
      setArgsInput(args);
      setDebouncedArgs(args);
      setShowFilters(true);
    }
    if (l) setLang(l);
    if (id) setSelectedId(id);
    urlReadyRef.current = true;

    const checkMobile = () => setIsMobile(window.innerWidth < 1024);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // 独立防抖：搜索框与参数框互不打断
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(queryInput), 90);
    return () => window.clearTimeout(t);
  }, [queryInput]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedArgs(argsInput), 140);
    return () => window.clearTimeout(t);
  }, [argsInput]);

  // 同步 URL
  useEffect(() => {
    if (!urlReadyRef.current) return;
    const u = new URL(window.location.href);
    const setOrDel = (k: string, v: string) => {
      if (v) u.searchParams.set(k, v);
      else u.searchParams.delete(k);
    };
    setOrDel('q', debouncedQuery.trim());
    setOrDel('mod', modFilter);
    setOrDel('pw', perWorldFilter);
    setOrDel('desc', descFilter);
    setOrDel('args', debouncedArgs.trim());
    setOrDel('lang', lang);
    setOrDel('id', selectedId);
    const next = u.pathname + u.search;
    if (next !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, '', next);
    }
  }, [debouncedQuery, modFilter, perWorldFilter, descFilter, debouncedArgs, lang, selectedId]);

  // 浏览器前进后退同步
  useEffect(() => {
    const onPop = () => {
      const sp = new URLSearchParams(window.location.search);
      const q = sp.get('q') ?? '';
      setQueryInput(q);
      setDebouncedQuery(q);
      setModFilter(sp.get('mod') ?? '');
      const pw = sp.get('pw');
      setPerWorldFilter(pw === 'yes' || pw === 'no' ? pw : '');
      const hd = sp.get('desc');
      setDescFilter(hd === 'yes' || hd === 'no' ? hd : '');
      const args = sp.get('args') ?? '';
      setArgsInput(args);
      setDebouncedArgs(args);
      if (sp.get('lang')) setLang(sp.get('lang')!);
      setSelectedId(sp.get('id') ?? '');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // 加载静态数据
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [patsRes, metaRes] = await Promise.all([
          fetch('/pattern-data/patterns.json'),
          fetch('/pattern-data/meta.json'),
        ]);
        if (!patsRes.ok) throw new Error(`HTTP ${patsRes.status}`);
        if (!metaRes.ok) throw new Error(`HTTP ${metaRes.status}`);
        const [patsRaw, metaRaw] = (await Promise.all([patsRes.json(), metaRes.json()])) as [
          PatternRecord[],
          PatternMeta,
        ];
        if (!alive) return;
        const enriched = patsRaw.map((p) => enrichPattern(p)) as PatternRecord[];
        const backup = new Map<string, Pick<PatternRecord, 'desc' | 'category' | 'pinyin' | 'pinyinInitials'>>();
        for (const p of enriched) {
          backup.set(regName(p), {
            desc: p.desc,
            category: p.category,
            pinyin: p.pinyin,
            pinyinInitials: p.pinyinInitials,
          });
        }
        staticBackupRef.current = backup;
        setPatterns(enriched);
        setMeta(metaRaw);
        if (metaRaw.langs?.length && !metaRaw.langs.includes(lang)) {
          setLang(metaRaw.langs.includes('zh_cn') ? 'zh_cn' : metaRaw.langs[0]);
        }
        setLoading(false);
      } catch (e) {
        if (!alive) return;
        setLoadError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // 索引与 O(1) 查表
  const searchCtx = useMemo(() => (patterns.length ? buildPatternIndex(patterns) : null), [patterns]);
  const sigCollisions = useMemo(
    () => buildSignatureCollisions(patterns) as Map<string, CollisionItem[]>,
    [patterns],
  );
  const byReg = useMemo(() => {
    const map = new Map<string, PatternRecord>();
    for (const p of patterns) map.set(regName(p), p);
    return map;
  }, [patterns]);

  const modOptions = useMemo(() => {
    if (!searchCtx?.modCounts) return [];
    return [...searchCtx.modCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [searchCtx]);

  const filters = useMemo(() => {
    const f: { mod?: string; perWorld?: boolean; hasDesc?: boolean; argsIn?: string } = {};
    if (modFilter) f.mod = modFilter;
    if (perWorldFilter === 'yes') f.perWorld = true;
    if (perWorldFilter === 'no') f.perWorld = false;
    if (descFilter === 'yes') f.hasDesc = true;
    if (descFilter === 'no') f.hasDesc = false;
    if (debouncedArgs.trim()) f.argsIn = debouncedArgs.trim();
    return f;
  }, [modFilter, perWorldFilter, descFilter, debouncedArgs]);

  const activeFilterCount =
    (modFilter ? 1 : 0) +
    (perWorldFilter ? 1 : 0) +
    (descFilter ? 1 : 0) +
    (debouncedArgs.trim() ? 1 : 0);

  const hasBoard = boardCoords.length >= 2;
  const hasQueryOrFilter = Boolean(debouncedQuery.trim() || activeFilterCount > 0 || hasBoard);

  // 搜索与画板匹配结果
  const searchOutcome = useMemo((): {
    items: SearchResultRow[];
    exactCount: number;
    partialCount: number;
  } => {
    if (!searchCtx || !hasQueryOrFilter) {
      return { items: [], exactCount: 0, partialCount: 0 };
    }
    if (hasBoard) {
      const { exact, partial } = matchByBoardCoords(searchCtx, boardCoords, filters) as {
        exact: PatternRecord[];
        partial: PatternRecord[];
      };
      return {
        items: [
          ...exact.map((p) => ({ p, matchKind: 'exact' as const })),
          ...partial.map((p) => ({ p, matchKind: 'partial' as const })),
        ],
        exactCount: exact.length,
        partialCount: partial.length,
      };
    }
    const matched = searchPatterns(searchCtx, debouncedQuery, filters) as PatternRecord[];
    return {
      items: matched.map((p): SearchResultRow => ({ p })),
      exactCount: 0,
      partialCount: 0,
    };
  }, [searchCtx, hasQueryOrFilter, hasBoard, boardCoords, debouncedQuery, filters]);

  // 查询条件变化时重置分页条数
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [debouncedQuery, modFilter, perWorldFilter, descFilter, debouncedArgs, boardCoords]);

  const shownItems = useMemo(
    () => searchOutcome.items.slice(0, visibleLimit),
    [searchOutcome.items, visibleLimit],
  );

  // 键盘快捷键：/ 聚焦搜索、↑/↓ 切换结果、Esc 关闭详情
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !inInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === 'Escape' && selectedId) {
        setSelectedId('');
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !inInput && shownItems.length > 0) {
        e.preventDefault();
        const curIdx = shownItems.findIndex((x) => regName(x.p) === selectedId);
        const nextIdx =
          e.key === 'ArrowDown'
            ? curIdx < shownItems.length - 1
              ? curIdx + 1
              : 0
            : curIdx > 0
              ? curIdx - 1
              : shownItems.length - 1;
        setSelectedId(regName(shownItems[nextIdx].p));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, shownItems]);

  // 从 PyPI / 缓存同步最新数据（保留静态说明与拼音）
  const handleRefreshFromPyPI = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const deps = await getPatternPackages();
      const prevByPkg = new Map<string, PatternRecord[]>();
      for (const p of patterns) {
        const list = prevByPkg.get(p.pkg);
        if (list) list.push(p);
        else prevByPkg.set(p.pkg, [p]);
      }
      let done = 0;
      const failed: string[] = [];
      setSyncNote(`正在同步 0/${deps.length}…`);

      const rows = await mapPool(deps, 3, async (dep: string) => {
        try {
          const cached = await getCachedWheel(dep);
          const { patterns: pats } = await fetchLatestPatternRelease(dep, async (url: string) => {
            if (cached?.buffer && cached.url === url) return cached.buffer;
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const buffer = await res.arrayBuffer();
            if (buffer.byteLength > MAX_WHEEL_BYTES) throw new Error('包体积超过上限');
            await putCachedWheel(dep, { url, buffer });
            return buffer;
          });
          return { dep, pats: pats as PatternRecord[], error: null };
        } catch (e) {
          return { dep, pats: prevByPkg.get(dep) ?? [], error: e };
        } finally {
          done++;
          setSyncNote(`正在同步 ${done}/${deps.length}…`);
        }
      });

      const all: PatternRecord[] = [];
      for (const row of rows) {
        if (row.pats?.length) all.push(...row.pats);
        if (row.error) failed.push(row.dep);
      }
      all.sort((a, b) => a.pkg.localeCompare(b.pkg) || a.id.localeCompare(b.id));

      // 补回静态手册说明、分类、以及构建期预生成拼音（修复刷新后拼音搜不到的问题）
      for (const p of all) {
        const prev = staticBackupRef.current.get(regName(p));
        if (!prev) continue;
        if (prev.desc && !p.desc) p.desc = prev.desc;
        if (prev.category && !p.category) p.category = prev.category;
        if (prev.pinyin && !p.pinyin) p.pinyin = prev.pinyin;
        if (prev.pinyinInitials && !p.pinyinInitials) p.pinyinInitials = prev.pinyinInitials;
      }

      const enrichedAll = all.map((p) => enrichPattern(p)) as PatternRecord[];
      const langs = [...new Set(enrichedAll.flatMap((p) => Object.keys(p.names || {})))].sort();
      setPatterns(enrichedAll);
      setMeta((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        total: enrichedAll.length,
        packages: deps.length,
        langs,
        withDesc: enrichedAll.filter((p) => p.desc).length,
      }));
      setLive(true);
      const summary = failed.length
        ? `已同步 ${enrichedAll.length} 个图案（${failed.length} 个包因网络/CORS 沿用本地缓存）`
        : `已同步最新 ${enrichedAll.length} 个图案`;
      setSyncNote(summary);
      toast.success(summary);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setSyncNote('');
      toast.error(`同步失败，已保留本地数据（${msg}）`);
    } finally {
      setSyncing(false);
    }
  };

  const resetAllFilters = () => {
    setModFilter('');
    setPerWorldFilter('');
    setDescFilter('');
    setArgsInput('');
    setDebouncedArgs('');
  };

  const selectedPattern = selectedId ? byReg.get(selectedId) : undefined;
  const selectedCollisions = selectedPattern
    ? sigCollisions.get(selectedPattern.canonicalKey || '')
    : undefined;

  const updatedLabel = formatDateShort(meta.updatedAt);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:py-8">
      <Toaster position="bottom-center" richColors />
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-sm sm:p-6 lg:p-8">
        {/* 页头 */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mb-6">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--brand)] mb-2">
              <Sparkles className="h-3.5 w-3.5" />
              多模组图案百科
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-3xl">
              咒法图案检索
            </h1>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              支持中英文译名、注册名、拼音与首字母、角度签名，以及交互式六边形画板反查。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-faint)]">
            {!loading && !loadError && (
              <>
                <Badge variant="default">
                  {patterns.length.toLocaleString()} 个图案 · {modOptions.length} 个模组
                </Badge>
                {updatedLabel && <Badge variant="default">更新于 {updatedLabel}</Badge>}
                {live && <Badge variant="emerald">已同步</Badge>}
              </>
            )}
          </div>
        </div>

        {/* 主搜索与操作栏 */}
        <div className="flex flex-wrap items-center gap-2.5 mb-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-faint)]" />
            <input
              ref={searchInputRef}
              type="search"
              value={queryInput}
              onChange={(e) => {
                const v = e.target.value;
                setQueryInput(v);
                if (v.trim() && boardCoords.length > 0) setBoardCoords([]);
              }}
              autoComplete="off"
              spellCheck={false}
              placeholder="搜译名、注册名、拼音或签名（如 心灵之镜、xlzj、qaq、ne qaq）"
              className="w-full h-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-16 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20 transition-all"
            />
            {queryInput ? (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => {
                  setQueryInput('');
                  setDebouncedQuery('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand)] hover:opacity-80 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none hidden sm:inline-flex absolute right-3 top-1/2 -translate-y-1/2 items-center rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-faint)]">
                /
              </kbd>
            )}
          </div>

          <Button
            variant={showBoard || hasBoard ? 'primary' : 'secondary'}
            onClick={() => setShowBoard((v) => !v)}
          >
            <PenTool className="h-4 w-4" />
            画板搜图
            {hasBoard && (
              <span className="ml-0.5 rounded-full bg-white/20 px-1.5 py-0 text-[11px]">
                {boardCoords.length - 1}
              </span>
            )}
          </Button>

          <Button
            variant={showFilters || activeFilterCount > 0 ? 'primary' : 'secondary'}
            onClick={() => setShowFilters((v) => !v)}
          >
            <Filter className="h-4 w-4" />
            筛选
            {activeFilterCount > 0 && (
              <span className="ml-0.5 rounded-full bg-white/25 px-1.5 py-0 text-[11px]">
                {activeFilterCount}
              </span>
            )}
          </Button>

          <select
            aria-label="显示语言"
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="h-9.5 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-2.5 text-sm text-[var(--ink)] cursor-pointer focus:border-[var(--brand)] focus:outline-none"
          >
            {(meta.langs.length ? meta.langs : ['zh_cn', 'en_us']).map((l) => (
              <option key={l} value={l}>
                {langLabel(l)}
              </option>
            ))}
          </select>

          <Button
            variant="outline"
            disabled={syncing || loading}
            onClick={handleRefreshFromPyPI}
            title="直接从 PyPI 同步各模组最新图案定义"
          >
            {syncing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">{syncing ? '同步中' : '同步最新'}</span>
          </Button>
        </div>

        {/* 筛选面板 */}
        {showFilters && (
          <div className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <select
                aria-label="按模组筛选"
                value={modFilter}
                onChange={(e) => setModFilter(e.target.value)}
                className="h-9.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 text-sm text-[var(--ink)]"
              >
                <option value="">全部模组（{modOptions.length}）</option>
                {modOptions.map(([m, count]) => (
                  <option key={m} value={m}>
                    {m}（{count}）
                  </option>
                ))}
              </select>

              <select
                aria-label="按法术类型筛选"
                value={perWorldFilter}
                onChange={(e) => setPerWorldFilter(e.target.value as '' | 'yes' | 'no')}
                className="h-9.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 text-sm text-[var(--ink)]"
              >
                <option value="">全部法术</option>
                <option value="yes">仅卓越法术</option>
                <option value="no">非卓越法术</option>
              </select>

              <select
                aria-label="按手册说明筛选"
                value={descFilter}
                onChange={(e) => setDescFilter(e.target.value as '' | 'yes' | 'no')}
                className="h-9.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 text-sm text-[var(--ink)]"
              >
                <option value="">全部说明状态</option>
                <option value="yes">有手册说明</option>
                <option value="no">暂无说明</option>
              </select>

              <input
                type="search"
                value={argsInput}
                onChange={(e) => setArgsInput(e.target.value)}
                placeholder="输入/输出类型（如 vector, entity）"
                aria-label="按输入输出类型筛选"
                className="h-9.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)]"
              />

              <Button
                variant="ghost"
                disabled={activeFilterCount === 0}
                onClick={resetAllFilters}
                className="justify-center"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置筛选
              </Button>
            </div>
          </div>
        )}

        {/* 交互画板抽屉 */}
        {showBoard && (
          <div className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
            <StaffBoard
              coords={boardCoords}
              onChange={(next) => {
                setBoardCoords(next);
                if (next.length >= 2 && queryInput.trim()) {
                  setQueryInput('');
                  setDebouncedQuery('');
                }
              }}
              onUseSignature={(sig) => {
                setBoardCoords([]);
                setQueryInput(sig);
                setDebouncedQuery(sig);
              }}
            />
          </div>
        )}

        {/* 活跃筛选 Chips + 状态统计栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3 mb-5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-[var(--ink-muted)]">
            {loading && <span>正在加载图案索引…</span>}
            {loadError && <span className="text-red-600 dark:text-red-400">加载失败：{loadError}</span>}
            {syncNote && <span className="text-[var(--ink-muted)]">{syncNote}</span>}
            {!loading && !loadError && !syncNote && !hasQueryOrFilter && (
              <span>提示：按 <kbd className="rounded border border-[var(--border)] px-1 font-mono">/</kbd> 聚焦搜索，方向键 <kbd className="rounded border border-[var(--border)] px-1 font-mono">↑</kbd> <kbd className="rounded border border-[var(--border)] px-1 font-mono">↓</kbd> 浏览详情</span>
            )}
            {modFilter && (
              <Badge variant="brand" className="gap-1">
                模组: {modFilter}
                <button type="button" onClick={() => setModFilter('')} className="cursor-pointer hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
            {perWorldFilter && (
              <Badge variant="amber" className="gap-1">
                {perWorldFilter === 'yes' ? '仅卓越法术' : '非卓越法术'}
                <button type="button" onClick={() => setPerWorldFilter('')} className="cursor-pointer hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
            {descFilter && (
              <Badge variant="default" className="gap-1">
                {descFilter === 'yes' ? '有手册说明' : '暂无说明'}
                <button type="button" onClick={() => setDescFilter('')} className="cursor-pointer hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
            {debouncedArgs.trim() && (
              <Badge variant="mono" className="gap-1">
                栈: {debouncedArgs.trim()}
                <button
                  type="button"
                  onClick={() => {
                    setArgsInput('');
                    setDebouncedArgs('');
                  }}
                  className="cursor-pointer hover:opacity-75"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
            {hasBoard && (
              <Badge variant="blue" className="gap-1">
                画板笔画（{boardCoords.length - 1} 笔）
                <button type="button" onClick={() => setBoardCoords([])} className="cursor-pointer hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
          </div>

          {hasQueryOrFilter && !loading && (
            <span className="font-semibold text-[var(--brand)]" aria-live="polite">
              {hasBoard
                ? searchOutcome.exactCount > 0
                  ? `完全匹配 ${searchOutcome.exactCount} 个` +
                    (searchOutcome.partialCount > 0 ? `，包含此笔画 ${searchOutcome.partialCount} 个` : '')
                  : `包含此笔画 ${searchOutcome.partialCount} 个`
                : `命中 ${searchOutcome.items.length.toLocaleString()} 个图案`}
            </span>
          )}
        </div>

        {/* 主工作区：左侧网格 + 右侧 Sticky 详情 */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          <div>
            {!loading && !hasQueryOrFilter && (
              <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 text-center space-y-6">
                <div className="space-y-1.5">
                  <p className="text-base font-semibold text-[var(--ink)]">
                    输入图案名称、拼音、签名，或直接打开画板描画
                  </p>
                  <p className="text-xs text-[var(--ink-muted)]">
                    点击下方快捷标签或热门模组直接浏览
                  </p>
                </div>

                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    { label: '心灵之镜', action: () => setQueryInput('心灵之镜') },
                    { label: 'qaq', action: () => setQueryInput('qaq') },
                    { label: '射线追踪 / raycast', action: () => setQueryInput('raycast') },
                    { label: '卓越法术', action: () => { setPerWorldFilter('yes'); setShowFilters(true); } },
                    { label: '打开画板搜图', action: () => setShowBoard(true) },
                  ].map((chip) => (
                    <Button
                      key={chip.label}
                      size="sm"
                      variant="secondary"
                      className="rounded-full"
                      onClick={chip.action}
                    >
                      {chip.label}
                    </Button>
                  ))}
                </div>

                <div className="pt-2 border-t border-[var(--border)]">
                  <p className="text-xs font-medium text-[var(--ink-faint)] mb-2.5">热门收录模组</p>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {modOptions.slice(0, 10).map(([m, count]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setModFilter(m);
                          setShowFilters(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs text-[var(--ink-muted)] hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors cursor-pointer"
                      >
                        <span>{m}</span>
                        <span className="text-[11px] opacity-65">{count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {hasQueryOrFilter && shownItems.length === 0 && !loading && (
              <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-2">
                <p className="text-base font-semibold text-[var(--ink)]">
                  {hasBoard ? '当前笔画暂无匹配图案' : '没有找到匹配的图案'}
                </p>
                <p className="text-xs text-[var(--ink-muted)]">
                  {hasBoard
                    ? '试着撤销最后一笔、清空筛选条件，或确认没有漏掉折角。'
                    : '可以换个关键词、尝试拼音首字母、或打开画板直接描画。'}
                </p>
              </div>
            )}

            {shownItems.length > 0 && (
              <>
                <div
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
                  aria-live="polite"
                >
                  {shownItems.map(({ p, matchKind }) => {
                    const id = regName(p);
                    const active = id === selectedId;
                    const desc = bookDesc(p, lang);
                    const excerpt = desc?.text
                      ? desc.text.length > 62
                        ? `${desc.text.slice(0, 62)}…`
                        : desc.text
                      : '';
                    const col = p.canonicalKey ? sigCollisions.get(p.canonicalKey) : undefined;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSelectedId(id)}
                        className={cn(
                          'group flex items-center gap-3 w-full rounded-xl border p-3 text-left transition-all cursor-pointer',
                          active
                            ? 'border-[var(--brand)] bg-[var(--card)] ring-2 ring-[var(--brand)]/20 shadow-sm'
                            : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--brand-border)] hover:bg-[var(--card)] hover:-translate-y-0.5 hover:shadow-sm',
                        )}
                      >
                        <LazyPatternThumb pattern={p} />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-bold text-sm text-[var(--ink)] leading-snug truncate">
                            {displayName(p, lang)}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--brand)] truncate">
                            {id}
                          </div>
                          {excerpt && (
                            <div className="text-xs text-[var(--ink-muted)] line-clamp-2 leading-snug">
                              {excerpt}
                            </div>
                          )}
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {matchKind === 'exact' && <Badge variant="emerald">完全匹配</Badge>}
                            {matchKind === 'partial' && <Badge variant="blue">包含笔画</Badge>}
                            <Badge variant="default">{p.modid}</Badge>
                            {p.is_per_world && <Badge variant="amber">卓越</Badge>}
                            {col && (
                              <Badge
                                variant="destructive"
                                title={`同形图案：${col.map((c) => c.reg).join(', ')}`}
                              >
                                同形 {col.length}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {searchOutcome.items.length > visibleLimit && (
                  <div className="mt-5 flex justify-center">
                    <Button
                      variant="secondary"
                      onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                    >
                      加载更多（剩余 {searchOutcome.items.length - visibleLimit} 个）
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* 桌面端 Sticky 详情栏 */}
          <aside className="hidden lg:block sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            {selectedPattern ? (
              <PatternDetailBody
                pattern={selectedPattern}
                lang={lang}
                renderMode={renderMode}
                onRenderModeChange={setRenderMode}
                collisions={selectedCollisions}
                onSelectReg={(r) => setSelectedId(r)}
              />
            ) : (
              <div className="py-8 text-center space-y-2 text-sm text-[var(--ink-muted)]">
                <p className="font-medium text-[var(--ink)]">尚未选中图案</p>
                <p className="text-xs leading-relaxed">
                  点击左侧任意图案卡片，查看矢量与流光预览、多语言译名、栈签名、手册说明及便携复制格式。
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* 移动端 / 窄屏详情抽屉（Radix Dialog） */}
      {isMobile && (
        <Dialog open={Boolean(selectedId)} onOpenChange={(open) => { if (!open) setSelectedId(''); }}>
          <DialogContent title={selectedPattern ? displayName(selectedPattern, lang) : '图案详情'}>
            {selectedPattern ? (
              <PatternDetailBody
                pattern={selectedPattern}
                lang={lang}
                renderMode={renderMode}
                onRenderModeChange={setRenderMode}
                collisions={selectedCollisions}
                onSelectReg={(r) => setSelectedId(r)}
              />
            ) : (
              <div className="py-6 text-sm text-[var(--ink-muted)]">当前数据中未找到该图案。</div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
