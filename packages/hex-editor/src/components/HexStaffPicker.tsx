// @hexcasting-cn/hex-editor — 图案搜索 / HexTools WebGL2 手绘板 / 手册章节 / Iota 快捷构造弹窗
import { useCallback, useMemo, useRef, useState } from 'react';
import { BookOpen, Crosshair, Grid, PenTool, Search, Sparkles, Trash2, X } from 'lucide-react';
import {
  DIR_NAMES,
  canonicalKeyFromCoords,
  renderPatternGlyphSvg,
  renderInlineIotaHtml,
  identifySpecialPattern,
  type HexIndex,
} from '@hexcasting-cn/hex-renderer';
import {
  HexStaffGrid,
  patternToAxialCoords,
  type HexStaffGridRef,
  type ResolvedPattern,
  type WipPatternEvent,
} from '@hexcasting-cn/hex-renderer/staff-grid-react';

function InlineHexToolsBoard({
  index,
  onInsert,
}: {
  index: HexIndex | null;
  onInsert: (snippet: string) => void;
}) {
  const gridRef = useRef<HexStaffGridRef | null>(null);
  const [dotsMode, setDotsMode] = useState<'all' | 'mouse'>('all');
  const [current, setCurrent] = useState<{ startDir: number; sig: string; coords: Array<{ q: number; r: number }> } | null>(null);

  const handleWip = useCallback((wip: WipPatternEvent | null) => {
    if (!wip) return;
    setCurrent({
      startDir: wip.pattern.startDir,
      sig: wip.pattern.signature,
      coords: patternToAxialCoords(wip.pattern, wip.origin),
    });
  }, []);

  const handleChange = useCallback((patterns: readonly ResolvedPattern[]) => {
    if (!patterns.length) {
      setCurrent(null);
      return;
    }
    const last = patterns[patterns.length - 1];
    setCurrent({
      startDir: last.pattern.startDir,
      sig: last.pattern.signature,
      coords: patternToAxialCoords(last.pattern, last.origin),
    });
  }, []);

  const settings = useMemo(() => ({ dotsMode, gridZoom: 0.8 }), [dotsMode]);

  const recognized = useMemo(() => {
    if (!current || !index) return null;
    const ckey = canonicalKeyFromCoords(current.coords);
    return index.patterns.find((p) => p.canonicalKey === ckey) ?? null;
  }, [current, index]);

  const recognizedName = recognized ? (recognized.nameZh || recognized.nameEn || recognized.id) : '';

  const special = useMemo(() => {
    if (!current || recognized) return null;
    return identifySpecialPattern(current.sig);
  }, [current, recognized]);

  const displayName = recognized
    ? recognizedName
    : special
      ? `${special.titleZh}: ${special.kind === 'number' ? special.display : special.mask}`
      : '未命名图案';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ borderRadius: 12, border: '1px solid var(--hex-brand-border)', overflow: 'hidden' }}>
        <HexStaffGrid
          ref={gridRef}
          singlePatternMode
          height={300}
          settings={settings}
          onWipPatternChange={handleWip}
          onPatternsChange={handleChange}
        />
      </div>

      <div className="hex-ed-board-status">
        {current ? (
          <>
            <strong className="hex-ed-board-name" title={displayName}>
              {displayName}
            </strong>
            <span
              className="hex-ed-board-sig"
              title={`${DIR_NAMES[current.startDir]}, ${current.sig || '∅'}`}
            >
              {DIR_NAMES[current.startDir]}, {current.sig || '∅'}
            </span>
            {recognized && (
              <span className="hex-ed-board-reg" title={recognized.reg}>
                {recognized.reg}
              </span>
            )}
          </>
        ) : (
          <span className="hex-ed-board-hint">
            左键拖画 · 反向拉回撤销 · 右键/中键平移 · 滚轮缩放 · Ctrl 看笔顺
          </span>
        )}
      </div>

      <div className="hex-ed-board-footer">
        <div className="hex-ed-board-actions">
          {current && recognized ? (
            <>
              <button
                type="button"
                className="hex-ed-btn is-primary hex-ed-board-insert-name"
                title={`插入 ${recognizedName}`}
                onClick={() => onInsert(`:pat[${recognized.reg}]`)}
              >
                插入 {recognizedName}
              </button>
              <button
                type="button"
                className="hex-ed-btn"
                onClick={() => onInsert(`:pat[${DIR_NAMES[current.startDir]},${current.sig}]`)}
              >
                插入原始笔顺
              </button>
            </>
          ) : (
            <button
              type="button"
              className="hex-ed-btn is-primary"
              disabled={!current}
              onClick={() => current && onInsert(`:pat[${DIR_NAMES[current.startDir]},${current.sig}]`)}
            >
              插入原始笔顺
            </button>
          )}
        </div>

        <div className="hex-ed-board-controls">
          <button
            type="button"
            className="hex-ed-btn"
            onClick={() => setDotsMode((m) => (m === 'all' ? 'mouse' : 'all'))}
          >
            <Grid size={13} /> {dotsMode === 'all' ? '全部格点' : '跟随光标'}
          </button>
          <button type="button" className="hex-ed-btn" onClick={() => gridRef.current?.resetPanAndZoom()}>
            <Crosshair size={13} /> 重置视角
          </button>
          <button
            type="button"
            className="hex-ed-btn"
            disabled={!current}
            onClick={() => {
              gridRef.current?.clearPatterns();
              setCurrent(null);
            }}
          >
            <Trash2 size={13} /> 清空
          </button>
        </div>
      </div>
    </div>
  );
}

export function HexStaffPickerModal({
  open,
  index,
  onClose,
  onInsert,
}: {
  open: boolean;
  index: HexIndex | null;
  onClose: () => void;
  onInsert: (snippet: string) => void;
}) {
  const [tab, setTab] = useState<'search' | 'draw'>('search');
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    if (!index) return [];
    const q = query.trim().toLowerCase();
    if (!q) {
      return index.patterns.filter((p) => p.mod === 'hexcasting').slice(0, 36);
    }
    return index.patterns
      .filter((p) =>
        p.reg.toLowerCase().includes(q)
        || (p.nameZh || '').toLowerCase().includes(q)
        || (p.nameEn || '').toLowerCase().includes(q)
        || (p.pinyin || '').toLowerCase().includes(q)
        || (p.pinyinInitials || '').toLowerCase().includes(q)
        || (p.sig || '').toLowerCase().includes(q),
      )
      .slice(0, 48);
  }, [index, query]);

  if (!open) return null;

  return (
    <div className="hex-ed-modal-backdrop" onClick={onClose}>
      <div className="hex-ed-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="插入图案">
        <div className="hex-ed-modal-head">
          <div className="hex-ed-group">
            <span className="hex-ed-modal-title">插入图案</span>
            <div className="hex-ed-segmented">
              <button type="button" className={`hex-ed-btn${tab === 'search' ? ' is-active' : ''}`} onClick={() => setTab('search')}>
                <Search size={13} /> 搜索
              </button>
              <button type="button" className={`hex-ed-btn${tab === 'draw' ? ' is-active' : ''}`} onClick={() => setTab('draw')}>
                <PenTool size={13} /> HexTools 画板
              </button>
            </div>
          </div>
          <button type="button" className="hex-ed-btn is-ghost" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="hex-ed-modal-body">
          {tab === 'search' ? (
            <>
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入中文名、拼音首字母、英文名、注册名或笔顺（如 qaq）…"
                className="hex-ed-input"
              />
              <div className="hex-ed-picker-grid">
                {results.map((p) => {
                  const svg = renderPatternGlyphSvg(p.startDir, p.angles, {
                    pxPerStep: 9.5,
                    greatSpell: p.greatSpell,
                    compact: true,
                  });
                  return (
                    <button
                      key={`${p.pkg}|${p.reg}`}
                      type="button"
                      className="hex-ed-pat-item"
                      onClick={() => {
                        onInsert(`:pat[${p.reg}]`);
                        onClose();
                      }}
                    >
                      <span className="hex-ed-pat-glyph" dangerouslySetInnerHTML={{ __html: svg }} />
                      <span className="hex-ed-pat-meta">
                        <span className="hex-ed-pat-name">{p.nameZh || p.nameEn || p.id}</span>
                        <span className="hex-ed-pat-sub">{p.reg}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {!results.length && (
                <div style={{ textAlign: 'center', padding: 24, fontSize: 13, color: 'var(--hex-ink-faint)' }}>
                  没有匹配的图案，可切换到「HexTools 画板」直接绘制。
                </div>
              )}
            </>
          ) : (
            <InlineHexToolsBoard
              index={index}
              onInsert={(snippet) => {
                onInsert(snippet);
                onClose();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function HexBookPickerModal({
  open,
  index,
  onClose,
  onInsert,
}: {
  open: boolean;
  index: HexIndex | null;
  onClose: () => void;
  onInsert: (snippet: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [onlyConcept, setOnlyConcept] = useState(true);

  const results = useMemo(() => {
    if (!index) return [];
    const q = query.trim().toLowerCase();
    return index.bookEntries
      .filter((b) => (!onlyConcept || !b.isPatternEntry))
      .filter((b) => {
        if (!q) return true;
        return (
          b.id.toLowerCase().includes(q)
          || (b.titleZh || '').toLowerCase().includes(q)
          || (b.titleEn || '').toLowerCase().includes(q)
          || (b.category || '').toLowerCase().includes(q)
          || (b.excerptZh || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [index, onlyConcept, query]);

  if (!open) return null;

  return (
    <div className="hex-ed-modal-backdrop" onClick={onClose}>
      <div className="hex-ed-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="插入手册章节">
        <div className="hex-ed-modal-head">
          <div className="hex-ed-group">
            <BookOpen size={15} />
            <span className="hex-ed-modal-title">插入手册章节引用</span>
            <label style={{ fontSize: 12, color: 'var(--hex-ink-muted)', display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 8 }}>
              <input type="checkbox" checked={onlyConcept} onChange={(e) => setOnlyConcept(e.target.checked)} />
              仅非图案概念章节
            </label>
          </div>
          <button type="button" className="hex-ed-btn is-ghost" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="hex-ed-modal-body">
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索标题、分类或条目 ID（如 stack、mishaps、media）…"
            className="hex-ed-input"
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {results.map((b) => {
              const title = b.titleZh || b.titleEn || b.entryId;
              return (
                <button
                  key={b.id}
                  type="button"
                  className="hex-ed-book-item"
                  onClick={() => {
                    onInsert(`:book[${b.id}|${title}]`);
                    onClose();
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{title}</strong>
                    <span style={{ fontSize: 11, fontFamily: 'ui-monospace, monospace', color: 'var(--hex-brand)' }}>{b.id}</span>
                  </div>
                  {(b.excerptZh || b.excerptEn) && (
                    <span style={{ fontSize: 11.5, color: 'var(--hex-ink-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {b.excerptZh || b.excerptEn}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

const IOTA_QUICK_PRESETS = [
  { label: 'Jump（红色）', expr: 'jump' },
  { label: '字符串（梅红）', expr: '"阿卡夏图书馆"' },
  { label: '质性（绿色）', expr: 'prop_alpha' },
  { label: '只读质性（粗体绿）', expr: 'prop/ro_alpha' },
  { label: '自定义样式', expr: 'styled{自定义, #a6e3a1, serif bold}' },
  { label: '数字', expr: '42' },
  { label: '向量', expr: 'vec_0_1_0' },
  { label: '布尔真', expr: 'true' },
  { label: '布尔假', expr: 'false' },
  { label: '实体', expr: 'entity_小咩' },
  { label: '物品', expr: 'item_紫水晶粉×16' },
  { label: '物元', expr: 'mote_圆石×64' },
  { label: '矩阵', expr: 'mat_2_2_1_0_0_1' },
  { label: '类型', expr: 'type_vec3' },
  { label: '门径', expr: 'gate_#0' },
  { label: 'Null', expr: 'null' },
  { label: '垃圾数据', expr: 'garbage' },
  { label: '复合列表', expr: '[pattern{NORTH_EAST,qaq}, jump, "Hex"]' },
];

const STYLED_FONT_OPTIONS = [
  { value: '', label: '默认字体' },
  { value: 'mono', label: 'mono 等宽' },
  { value: 'sans', label: 'sans 黑体' },
  { value: 'serif', label: 'serif 衬线' },
  { value: 'kai', label: 'kai 楷体' },
  { value: 'cursive', label: 'cursive 手写' },
  { value: 'minecraft', label: 'minecraft 像素' },
];

export function HexIotaBuilderModal({
  open,
  index,
  onClose,
  onInsert,
}: {
  open: boolean;
  index: HexIndex | null;
  onClose: () => void;
  onInsert: (snippet: string) => void;
}) {
  const [expr, setExpr] = useState('jump');
  const [styledText, setStyledText] = useState('自定义文本');
  const [styledColor, setStyledColor] = useState('#55ff55');
  const [styledFont, setStyledFont] = useState('serif');
  const [styledBold, setStyledBold] = useState(false);
  const [styledItalic, setStyledItalic] = useState(false);
  const [styledUnderline, setStyledUnderline] = useState(false);
  const [styledStrike, setStyledStrike] = useState(false);

  const previewHtml = useMemo(() => renderInlineIotaHtml(expr, index, { pxPerStep: 12 }), [expr, index]);

  const applyStyledBuilder = (overrides?: Partial<{
    text: string;
    color: string;
    font: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
  }>) => {
    const t = overrides?.text ?? styledText;
    const c = overrides?.color ?? styledColor;
    const f = overrides?.font ?? styledFont;
    const b = overrides?.bold ?? styledBold;
    const it = overrides?.italic ?? styledItalic;
    const u = overrides?.underline ?? styledUnderline;
    const s = overrides?.strike ?? styledStrike;
    const safeText = /[,，{}\[\]]/.test(t) ? `"${t.replace(/"/g, '\\"')}"` : (t.trim() || '"文本"');
    const styleTokens = [
      f,
      b ? 'bold' : '',
      it ? 'italic' : '',
      u ? 'underline' : '',
      s ? 'strike' : '',
    ].filter(Boolean).join(' ');
    const parts = [safeText, c, styleTokens].filter(Boolean);
    setExpr(`styled{${parts.join(', ')}}`);
  };

  if (!open) return null;

  return (
    <div className="hex-ed-modal-backdrop" onClick={onClose}>
      <div className="hex-ed-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="插入 Iota">
        <div className="hex-ed-modal-head">
          <div className="hex-ed-group">
            <Sparkles size={15} />
            <span className="hex-ed-modal-title">Iota 快捷构造器</span>
          </div>
          <button type="button" className="hex-ed-btn is-ghost" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="hex-ed-modal-body">
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              autoFocus
              value={expr}
              onChange={(e) => setExpr(e.target.value)}
              placeholder='例如：jump、prop_alpha、styled{文本, #55ff55, serif bold}、vec_1_2_3'
              className="hex-ed-input"
              style={{ flex: 1, fontFamily: 'ui-monospace, monospace' }}
            />
            <button
              type="button"
              className="hex-ed-btn is-primary"
              onClick={() => {
                onInsert(`:iota[${expr.trim()}]`);
                onClose();
              }}
            >
              插入
            </button>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid var(--hex-border)', background: 'var(--hex-surface)', minHeight: 48, display: 'flex', alignItems: 'center' }}>
            <span dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 6,
              padding: '8px 10px',
              borderRadius: 10,
              border: '1px dashed var(--hex-border)',
              background: 'var(--hex-surface)',
            }}
          >
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--hex-ink-muted)', marginRight: 2 }}>
              自定义字体与颜色
            </span>
            <input
              type="text"
              value={styledText}
              onChange={(e) => {
                setStyledText(e.target.value);
                applyStyledBuilder({ text: e.target.value });
              }}
              placeholder="显示文本"
              className="hex-ed-input"
              style={{ width: 120, height: 28, padding: '0 8px' }}
            />
            <input
              type="color"
              value={styledColor}
              onChange={(e) => {
                setStyledColor(e.target.value);
                applyStyledBuilder({ color: e.target.value });
              }}
              title="选择颜色"
              style={{ width: 32, height: 28, padding: 2, border: '1px solid var(--hex-border)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }}
            />
            <select
              value={styledFont}
              onChange={(e) => {
                setStyledFont(e.target.value);
                applyStyledBuilder({ font: e.target.value });
              }}
              className="hex-ed-input"
              style={{ height: 28, padding: '0 6px' }}
              aria-label="选择字体"
            >
              {STYLED_FONT_OPTIONS.map((opt) => (
                <option key={opt.value || 'default'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={`hex-ed-btn${styledBold ? ' is-active' : ''}`}
              onClick={() => {
                const next = !styledBold;
                setStyledBold(next);
                applyStyledBuilder({ bold: next });
              }}
            >
              粗体
            </button>
            <button
              type="button"
              className={`hex-ed-btn${styledItalic ? ' is-active' : ''}`}
              onClick={() => {
                const next = !styledItalic;
                setStyledItalic(next);
                applyStyledBuilder({ italic: next });
              }}
            >
              斜体
            </button>
            <button
              type="button"
              className={`hex-ed-btn${styledUnderline ? ' is-active' : ''}`}
              onClick={() => {
                const next = !styledUnderline;
                setStyledUnderline(next);
                applyStyledBuilder({ underline: next });
              }}
            >
              下划线
            </button>
            <button
              type="button"
              className={`hex-ed-btn${styledStrike ? ' is-active' : ''}`}
              onClick={() => {
                const next = !styledStrike;
                setStyledStrike(next);
                applyStyledBuilder({ strike: next });
              }}
            >
              删除线
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {IOTA_QUICK_PRESETS.map((p) => (
              <button key={p.expr} type="button" className="hex-ed-btn" onClick={() => setExpr(p.expr)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
