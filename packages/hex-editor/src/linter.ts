// @hexcasting-cn/hex-editor — CodeMirror 6 实时语法校验（Lint）
import { linter, type Diagnostic } from '@codemirror/lint';
import { parseIotaExpression, type HexIndex } from '@hexcasting-cn/hex-renderer';

export function createHexLinter(getIndex: () => HexIndex | null) {
  return linter((view) => {
    const index = getIndex();
    const text = view.state.doc.toString();
    const diagnostics: Diagnostic[] = [];

    // 扫描行内指令（跳过代码围栏）
    const lines = text.split('\n');
    let offset = 0;
    let inFence = false;
    let fenceLang = '';
    let braceStack: number[] = [];

    for (const line of lines) {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})\s*([^\s`~]*)\s*$/);
      if (fenceMatch) {
        if (!inFence) {
          inFence = true;
          fenceLang = (fenceMatch[2] || '').toLowerCase();
          braceStack = [];
        } else {
          if ((fenceLang === 'hex' || fenceLang === 'hexpattern') && braceStack.length > 0) {
            diagnostics.push({
              from: braceStack[braceStack.length - 1],
              to: braceStack[braceStack.length - 1] + 1,
              severity: 'warning',
              message: `法术块存在 ${braceStack.length} 个未闭合的内省 '{'`,
            });
          }
          inFence = false;
          fenceLang = '';
          braceStack = [];
        }
        offset += line.length + 1;
        continue;
      }

      if (inFence) {
        if (fenceLang === 'hex' || fenceLang === 'hexpattern') {
          const clean = line.replace(/\/\/.*$/, '').replace(/\s+#.*$/, '').trim();
          if (clean === '{' || clean === 'Introspection' || clean === '内省') {
            braceStack.push(offset);
          } else if (clean === '}' || clean === 'Retrospection' || clean === '反思') {
            if (braceStack.length === 0) {
              diagnostics.push({
                from: offset,
                to: offset + Math.max(1, line.length),
                severity: 'warning',
                message: '多余的反思 "}"（前面没有对应的内省 "{"）',
              });
            } else {
              braceStack.pop();
            }
          } else if (index && clean && clean !== '\\' && clean !== 'Consideration' && clean !== '考量') {
            if (!index.resolvePattern(clean)) {
              diagnostics.push({
                from: offset,
                to: offset + line.length,
                severity: 'warning',
                message: `未识别图案："${clean}"`,
              });
            }
          }
        }
        offset += line.length + 1;
        continue;
      }

      // 普通 Markdown 行内指令校验
      const re = /:(pat|iota|book)\[/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line)) !== null) {
        const kind = m[1];
        const start = m.index;
        let pos = re.lastIndex;
        let depth = 1;
        while (pos < line.length && depth > 0) {
          if (line[pos] === '[') depth++;
          else if (line[pos] === ']') depth--;
          pos++;
        }
        if (depth !== 0) {
          diagnostics.push({
            from: offset + start,
            to: offset + line.length,
            severity: 'error',
            message: `:${kind}[ 缺少闭合方括号 "]"`,
          });
          continue;
        }
        const inner = line.slice(re.lastIndex, pos - 1).trim();
        if (kind === 'pat' && index && !index.resolvePattern(inner)) {
          diagnostics.push({
            from: offset + start,
            to: offset + pos,
            severity: 'warning',
            message: `未识别图案："${inner}"（可尝试 ns:id、中文名或 DIR,sig）`,
          });
        } else if (kind === 'book' && index) {
          const key = inner.split('|')[0].trim();
          if (!index.resolveBookEntry(key)) {
            diagnostics.push({
              from: offset + start,
              to: offset + pos,
              severity: 'warning',
              message: `未找到手册章节："${key}"`,
            });
          }
        } else if (kind === 'iota' && !inner.startsWith('iota:')) {
          const parsed = parseIotaExpression(inner, index);
          if (!parsed) {
            diagnostics.push({
              from: offset + start,
              to: offset + pos,
              severity: 'warning',
              message: `无法解析 Iota 表达式："${inner}"`,
            });
          }
        }
        re.lastIndex = pos;
      }

      offset += line.length + 1;
    }

    return diagnostics;
  }, { delay: 320 });
}
