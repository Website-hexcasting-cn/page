// @hexcasting-cn/hex-editor — 零后端 IndexedDB 多草稿存储（含 localStorage 回退）与 Frontmatter 解析

export interface TutorialDraft {
  id: string;
  title: string;
  author: string;
  date: string;
  slug: string;
  description: string;
  body: string;
  updatedAt: string;
}

const DB_NAME = 'hex-tutorial-editor-v1';
const DB_VERSION = 2;
const STORE_NAME = 'drafts';
export const IMAGE_STORE_NAME = 'images';
const LS_KEY = 'hex-tutorial-editor-drafts-v1';

const todayStr = () => new Date().toISOString().slice(0, 10);

export const STARTER_DRAFT: TutorialDraft = {
  id: 'starter-showcase',
  title: '咒法学教程写作示例：图案、Iota 与思维栈',
  author: '阿卡夏作者',
  date: todayStr(),
  slug: 'hex-tutorial-showcase',
  description: '零后端同构预览示例：演示纯字形行内图案、连续法术块、全类型游戏内 Iota、手册章节直链与交互式栈推演。',
  updatedAt: new Date().toISOString(),
  body: `## 行内纯字形图案（无黑底、无外框）

使用 \`:pat[...]\` 在正文中直接嵌入透明渐变图案，悬停可查看中英文名、栈签名与手册简介。试试 **Ctrl + 右键** 打开站内图案详情页，**Shift + 右键** 直达手册原文：

- 已知图案（注册名或中文名）：:pat[hexcasting:get_caster] 获取施法者，:pat[hexcasting:entity_pos/eye] 获取视线位置。
- 自动解码特殊图案：数值字面量 :pat[EAST,aqaaww] 与簿记员之策略 :pat[EAST,ea] 无需手写名称也会在悬停气泡中自动识别！
- 手册非图案章节引用：详见《咒术笔记》的 :book[hexcasting:casting/stack|栈与后进先出] 与 :book[hexcasting:casting/mishaps|施法事故]。

## 游戏内风格 Iota 渲染

使用 \`:iota[...]\` 展示对齐游戏内 HUD 配色的 Iota（同时向后兼容旧版 \`iota:...\` 写法）：

- 数字 :iota[42]、布尔 :iota[true] / :iota[false]、向量 :iota[vec_1_2_-3]、空值 :iota[null]、乱码 :iota[garbage]
- **Jump（跳转 / 延续）为红色**：:iota[jump] 或 :iota[jump_循环出口]
- **String（字符串）为梅红色**：:iota["阿卡夏图书馆"]
- 附属类型：实体 :iota[entity_小咩]、物品 :iota[item_紫水晶粉×16]、矩阵 :iota[mat_2_2_1_0_0_1]、门径 :iota[gate_#0]
- 嵌套列表（彩虹括号）：:iota[[pattern{NORTH_EAST,qaq}, jump, "Hex", [1, true, null]]]

## 连续法术代码块（统一真实网格比例）

点击右上角可切换 **流式 / 逐行缩进**、开启 **电流（Zappy）动画**，或一键复制 **HexParse / 笔顺**：

\`\`\`hex
// 读取施法者视线前方的方块并爆炸（示例）
hexcasting:get_caster
hexcasting:entity_pos/eye
hexcasting:get_caster
hexcasting:get_entity_look
hexcasting:raycast
{
  Numerical Reflection: 2
}
Bookkeeper's Gambit: v
\`\`\`

## 思维栈快照与分步推演

静态快照（栈顶在上，索引 0，支持 \`+\` 入栈 / \`-\` 出栈标注与 \`ravenmind:\`）：

\`\`\`hexstack
+ vec_0_64_0 # 新压入的坐标
- jump       # 被消耗的跳转标记
"hello"
ravenmind: entity_小咩
\`\`\`

交互式分步推演（点击上方步骤图标或上一步/下一步）：

\`\`\`hextrace
step: hexcasting:get_caster | 意识之精思：获取施法者实体
stack:
+ entity_小咩
---
step: hexcasting:entity_pos/eye | 指南针之纯化：取眼睛坐标
stack:
- entity_小咩
+ vec_12.5_65.6_-4.2
---
step: Numerical Reflection: 5 | 数值之精思：压入常数 5
stack:
+ 5
vec_12.5_65.6_-4.2
ravenmind: "ready"
\`\`\`
`,
};

export function createEmptyDraft(title = '未命名教程'): TutorialDraft {
  return {
    id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    author: '',
    date: todayStr(),
    slug: `tutorial-${Date.now().toString(36)}`,
    description: '',
    body: '## 引言\n\n在这里开始写作，输入 `:pat[` 可触发图案自动补全，`:book[` 补全手册章节，`:iota[` 构造 Iota。\n',
    updatedAt: new Date().toISOString(),
  };
}

export function openEditorDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        const imgStore = db.createObjectStore(IMAGE_STORE_NAME, { keyPath: 'filename' });
        imgStore.createIndex('hash', 'hash', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function openDb(): Promise<IDBDatabase> {
  return openEditorDb();
}

function readLs(): TutorialDraft[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as TutorialDraft[]) : [];
  } catch {
    return [];
  }
}

function writeLs(drafts: TutorialDraft[]) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(drafts));
  } catch {
    /* ignore quota errors */
  }
}

export async function listDrafts(): Promise<TutorialDraft[]> {
  try {
    const db = await openDb();
    return await new Promise<TutorialDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result as TutorialDraft[]).sort((a, b) =>
          (b.updatedAt || '').localeCompare(a.updatedAt || ''),
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readLs().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }
}

export async function saveDraft(draft: TutorialDraft): Promise<void> {
  const record: TutorialDraft = { ...draft, updatedAt: new Date().toISOString() };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const list = readLs().filter((d) => d.id !== record.id);
    list.unshift(record);
    writeLs(list);
  }
}

export async function deleteDraft(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeLs(readLs().filter((d) => d.id !== id));
  }
}

function escapeYaml(s: string): string {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function composeFrontmatterMarkdown(draft: TutorialDraft): string {
  const lines = [
    '---',
    `title: "${escapeYaml(draft.title || '未命名教程')}"`,
    `date: ${draft.date || todayStr()}`,
    `author: "${escapeYaml(draft.author || '匿名')}"`,
  ];
  if (draft.description?.trim()) {
    lines.push(`description: "${escapeYaml(draft.description.trim())}"`);
  }
  lines.push('---', '', draft.body.replace(/\r\n/g, '\n'));
  return lines.join('\n');
}

export function parseFrontmatterMarkdown(raw: string, filename = ''): Partial<TutorialDraft> {
  const src = String(raw ?? '').replace(/\r\n/g, '\n');
  const slugFromFile = filename.replace(/\.mdx?$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
  const fm = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!fm) {
    return {
      slug: slugFromFile || `import-${Date.now().toString(36)}`,
      body: src,
    };
  }
  const meta: Partial<TutorialDraft> = {
    slug: slugFromFile || undefined,
    body: fm[2].replace(/^\n/, ''),
  };
  for (const line of fm[1].split('\n')) {
    const m = line.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).replace(/\\(["'\\])/g, '$1');
    }
    if (key === 'title') meta.title = val;
    else if (key === 'author') meta.author = val;
    else if (key === 'date') meta.date = val;
    else if (key === 'description') meta.description = val;
  }
  return meta;
}
