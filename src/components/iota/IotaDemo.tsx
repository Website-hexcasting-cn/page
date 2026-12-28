import { useEffect, useRef, useState } from 'react';
import { Play, Sparkles } from 'lucide-react';
import {
  parseIotaString,
  renderIotaHtml,
  extractIotaFromSnbt,
  fetchResourceSnbt,
} from '../../lib/iotaRender.js';
import { createHexIndex } from '@hexcasting-cn/hex-renderer';
import { hydrateHexContent } from '@hexcasting-cn/hex-renderer/hydrate';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';

const EXAMPLES: Array<{ label: string; value: string }> = [
  { label: '意识之精思', value: 'iota:pattern{NORTH_EAST,qaq}' },
  { label: '数值 (double:)', value: 'iota:double:3.14' },
  { label: '布尔 True / False', value: 'iota:true' },
  { label: '向量 (vec_)', value: 'iota:vec_1_2_-3' },
  { label: '跳转 Jump（红色）', value: 'iota:jump' },
  { label: '字符串 String（梅红色）', value: 'iota:"阿卡夏图书馆"' },
  { label: '质性 Property（Hexcellular）', value: 'iota:prop_alpha' },
  { label: '只读质性 Readonly Property', value: 'iota:prop/ro_alpha' },
  { label: '自定义颜色与字体 (styled{})', value: 'iota:styled{自定义质性, #a6e3a1, serif bold}' },
  { label: '自定义样式组合（列表内）', value: '[prop_alpha, styled{"斜体金色", gold, kai italic underline}, get_caster]' },
  { label: '实体 Entity', value: 'iota:entity_小咩' },
  { label: '物品 Item', value: 'iota:item_紫水晶粉×16' },
  { label: '矩阵 Matrix', value: 'iota:mat_2_2_1_0_0_1' },
  { label: '门径 Gate', value: 'iota:gate_#0' },
  { label: '空值 / 乱码', value: 'iota:garbage' },
  { label: '复合列表（彩虹嵌套括号）', value: 'iota:[pattern{NORTH_EAST,qaq}, jump, "Hex", [1, true, null]]' },
  { label: 'HexParse 列表语法', value: '[duplicate, (eval), vec_0_1_0, entity_小咩, mat_2_2_1_0_0_1, gate_#0]' },
  { label: '站内 JSON 资源', value: 'iota:hexguide:get_caster.json' },
];

export default function IotaDemo() {
  const [value, setValue] = useState('iota:pattern{NORTH_EAST,qaq}');
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [darkPreview, setDarkPreview] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const indexRef = useRef<ReturnType<typeof createHexIndex> | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  const renderNow = async (input: string, idx = indexRef.current) => {
    const trimmed = input.trim();
    if (!trimmed) {
      setHtml('');
      setError('输入 iota:... 或 HexParse 语法开始预览');
      return;
    }
    setError('');
    try {
      const parsed = parseIotaString(trimmed, idx);
      if (parsed.kind === 'resource') {
        const snbt = await fetchResourceSnbt(String(parsed.raw ?? ''));
        const extracted = extractIotaFromSnbt(snbt);
        setHtml(renderIotaHtml(extracted, { pxPerStep: 15, index: idx }));
      } else if (parsed.kind === 'error') {
        setHtml('');
        setError(String(parsed.label ?? '解析失败'));
      } else {
        setHtml(renderIotaHtml(parsed, { pxPerStep: 15, index: idx }));
      }
    } catch (e) {
      setHtml('');
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    let active = true;
    renderNow(value);
    fetch('/pattern-data/patterns.json', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !json) return;
        const list = Array.isArray(json) ? json : json.patterns;
        if (Array.isArray(list)) {
          indexRef.current = createHexIndex(list);
          renderNow(valueRef.current, indexRef.current);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!previewRef.current || !html) return;
    return hydrateHexContent(previewRef.current, { patternUrlBase: '/patterns' });
  }, [html]);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:py-12">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-sm sm:p-8 space-y-6">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--brand)] mb-2">
            <Sparkles className="h-3.5 w-3.5" />
            Iota 渲染引擎调试台
          </div>
          <h1 className="text-2xl font-bold text-[var(--ink)]">Iota 渲染演示</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            在文章正文或下方输入框中写入 <code className="rounded bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono text-xs text-[var(--brand)]">iota:...</code> 或 <code className="rounded bg-[var(--surface-soft)] px-1.5 py-0.5 font-mono text-xs text-[var(--brand)]">:iota[...]</code> 即可渲染。图案无黑底，悬停浮现详情，<strong>Ctrl+右键</strong>跳转站内详情、<strong>Shift+右键</strong>直达手册。
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            renderNow(value);
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="输入 iota:pattern{NORTH_EAST,qaq}、iota:jump 或 iota:&quot;文本&quot;…"
            className="flex-1 h-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 font-mono text-sm text-[var(--ink)] focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20"
          />
          <Button type="submit" variant="primary" className="h-10 px-5">
            <Play className="h-4 w-4" />
            渲染预览
          </Button>
        </form>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>渲染结果</span>
            <button
              type="button"
              onClick={() => setDarkPreview((v) => !v)}
              className="text-[var(--brand)] hover:underline cursor-pointer"
            >
              切换为{darkPreview ? '浅色' : '深色'}预览底
            </button>
          </div>
          <div
            ref={previewRef}
            className={cn(
              'min-h-[96px] rounded-xl border border-[var(--border)] p-5 flex items-center transition-colors',
              darkPreview ? 'dark bg-[#121626]' : 'bg-[var(--surface)]',
            )}
          >
            {error ? (
              <span className="text-sm text-red-600 dark:text-red-400 italic">{error}</span>
            ) : (
              <span
                className="hex-iota-legacy text-lg"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            )}
          </div>
        </div>

        <div className="border-t border-[var(--border)] pt-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">点击填入常见示例</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.value}
                type="button"
                onClick={() => {
                  setValue(ex.value);
                  renderNow(ex.value);
                }}
                className="flex flex-col items-start gap-0.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left hover:border-[var(--brand-border)] hover:bg-[var(--brand-soft)]/40 transition-colors cursor-pointer"
              >
                <span className="text-xs font-semibold text-[var(--ink)]">{ex.label}</span>
                <code className="font-mono text-[11px] text-[var(--ink-muted)] break-all">
                  {ex.value}
                </code>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
