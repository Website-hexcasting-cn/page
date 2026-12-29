// @hexcasting-cn/hex-editor — CodeMirror 6 自动补全（:pat[ / :book[ / :iota[）
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { HexIndex } from '@hexcasting-cn/hex-renderer';

const IOTA_TEMPLATES = [
  { label: 'jump', detail: '跳转 / 延续（红色）', apply: 'jump]' },
  { label: 'jump_标签', detail: '带标签跳转 / 延续（红色）', apply: 'jump_循环出口]' },
  { label: '"文本"', detail: '字符串（梅红色）', apply: '"文本"]' },
  { label: 'vec_0_1_0', detail: '三维向量（HexParse 语法）', apply: 'vec_0_1_0]' },
  { label: '42', detail: '数字 Double', apply: '42]' },
  { label: 'true', detail: '布尔真', apply: 'true]' },
  { label: 'false', detail: '布尔假', apply: 'false]' },
  { label: 'entity_小咩', detail: '实体 Iota', apply: 'entity_小咩]' },
  { label: 'item_紫水晶粉×16', detail: '物品 Iota', apply: 'item_紫水晶粉×16]' },
  { label: 'mote_圆石×64', detail: '物元 Iota', apply: 'mote_圆石×64]' },
  { label: 'prop_alpha', detail: '质性 Iota（Hexcellular 绿色）', apply: 'prop_alpha]' },
  { label: 'prop/ro_alpha', detail: '只读质性 Iota（绿色粗体）', apply: 'prop/ro_alpha]' },
  { label: 'styled{文本, #55ff55, bold}', detail: '自定义颜色与字体 Iota', apply: 'styled{质性名, #55ff55, bold}]' },
  { label: 'styled{文本, color=#a6e3a1, font=serif, italic}', detail: '自定义命名参数样式 Iota', apply: 'styled{文本, color=#a6e3a1, font=serif, italic}]' },
  { label: 'mat_2_2_1_0_0_1', detail: '矩阵 Iota（2×2 单位阵）', apply: 'mat_2_2_1_0_0_1]' },
  { label: 'type_vec3', detail: 'Iota 类型（支持 type/item_ 等）', apply: 'type_vec3]' },
  { label: 'gate_#0', detail: '门径 Iota', apply: 'gate_#0]' },
  { label: 'null', detail: '空值 Null', apply: 'null]' },
  { label: 'garbage', detail: '垃圾 Iota', apply: 'garbage]' },
];

const BILI_TEMPLATES = [
  { label: 'BV号示例', detail: '安全嵌入 Bilibili 视频（16:9 懒加载，禁用自动播放）', apply: 'BV1xx411c7mD]' },
  { label: 'BV号|p=2', detail: '指定分 P 嵌入 Bilibili 视频', apply: 'BV1xx411c7mD|p=2]' },
];

export function createHexCompletionSource(getIndex: () => HexIndex | null) {
  return (context: CompletionContext): CompletionResult | null => {
    const lineMatch = context.matchBefore(/:(pat|book|iota|bilibili|bili)\[[^\]\n]*/);
    if (!lineMatch) return null;

    const bracketIdx = lineMatch.text.indexOf('[');
    const kind = lineMatch.text.slice(1, bracketIdx);
    const query = lineMatch.text.slice(bracketIdx + 1).trim().toLowerCase();
    const from = lineMatch.from + bracketIdx + 1;

    if (kind === 'bilibili' || kind === 'bili') {
      return {
        from,
        options: BILI_TEMPLATES.map((t) => ({
          label: t.label,
          detail: t.detail,
          apply: t.apply,
          type: 'keyword',
        })),
        filter: false,
      };
    }

    if (kind === 'iota') {
      const options = IOTA_TEMPLATES
        .filter((t) => !query || t.label.toLowerCase().includes(query) || t.detail.toLowerCase().includes(query))
        .map((t) => ({
          label: t.label,
          detail: t.detail,
          apply: t.apply,
          type: 'keyword',
        }));
      return { from, options, filter: false };
    }

    const index = getIndex();
    if (!index) return null;

    if (kind === 'pat') {
      const hits: Array<{ score: number; opt: { label: string; detail: string; info?: string; apply: string; type: string } }> = [];
      for (const p of index.patterns) {
        let score = 0;
        if (!query) {
          score = p.mod === 'hexcasting' ? 10 : 1;
        } else {
          const zh = (p.nameZh || '').toLowerCase();
          const en = (p.nameEn || '').toLowerCase();
          const reg = p.reg.toLowerCase();
          const py = (p.pinyin || '').toLowerCase();
          const pyi = (p.pinyinInitials || '').toLowerCase();
          const sig = (p.sig || '').toLowerCase();
          if (reg === query || p.id.toLowerCase() === query || sig === query) score = 100;
          else if (zh.startsWith(query) || en.startsWith(query)) score = 85;
          else if (zh.includes(query) || en.includes(query)) score = 70;
          else if (pyi.includes(query) || py.includes(query)) score = 60;
          else if (reg.includes(query) || sig.includes(query)) score = 50;
        }
        if (score > 0) {
          hits.push({
            score,
            opt: {
              label: p.nameZh ? `${p.nameZh} (${p.reg})` : p.reg,
              detail: [p.args, p.sig].filter(Boolean).join(' · '),
              info: p.descZh || p.descEn || undefined,
              apply: `${p.reg}]`,
              type: 'function',
            },
          });
        }
      }
      hits.sort((a, b) => b.score - a.score);
      return {
        from,
        options: hits.slice(0, 24).map((h) => h.opt),
        filter: false,
      };
    }

    if (kind === 'book') {
      const hits: Array<{ score: number; opt: { label: string; detail: string; info?: string; apply: string; type: string } }> = [];
      for (const b of index.bookEntries) {
        let score = 0;
        if (!query) {
          score = b.isPatternEntry ? 1 : 5;
        } else {
          const tZh = (b.titleZh || '').toLowerCase();
          const tEn = (b.titleEn || '').toLowerCase();
          const id = b.id.toLowerCase();
          const cat = (b.category || '').toLowerCase();
          if (id === query) score = 100;
          else if (tZh.includes(query) || tEn.includes(query)) score = 80;
          else if (id.includes(query) || cat.includes(query)) score = 55;
        }
        if (score > 0) {
          const title = b.titleZh || b.titleEn || b.entryId;
          hits.push({
            score,
            opt: {
              label: `${title} (${b.id})`,
              detail: b.isPatternEntry ? '图案页' : '概念章节',
              info: b.excerptZh || b.excerptEn || undefined,
              apply: `${b.id}|${title}]`,
              type: 'class',
            },
          });
        }
      }
      hits.sort((a, b) => b.score - a.score);
      return {
        from,
        options: hits.slice(0, 24).map((h) => h.opt),
        filter: false,
      };
    }

    return null;
  };
}
