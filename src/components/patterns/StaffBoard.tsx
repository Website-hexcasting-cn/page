import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Crosshair, Grid, RotateCcw, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  HexStaffGrid,
  patternToAxialCoords,
  type HexStaffGridRef,
  type ResolvedPattern,
  type WipPatternEvent,
} from '@hexcasting-cn/hex-renderer/staff-grid-react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';

export interface AxialCoord {
  q: number;
  r: number;
}

const HEX_DIRS: readonly [number, number][] = [
  [1, -1], // NORTH_EAST 0
  [1, 0],  // EAST 1
  [0, 1],  // SOUTH_EAST 2
  [-1, 1], // SOUTH_WEST 3
  [-1, 0], // WEST 4
  [0, -1], // NORTH_WEST 5
];
const ANGLE_CHARS = ['w', 'e', 'd', 's', 'a', 'q'];

function dirIndex(a: AxialCoord, b: AxialCoord): number {
  const dq = b.q - a.q;
  const dr = b.r - a.r;
  return HEX_DIRS.findIndex(([x, y]) => x === dq && y === dr);
}

/** 兼容原有导出：根据格点序列推导笔顺签名（如 qaq） */
export function coordsToSignature(coords: AxialCoord[]): string {
  if (coords.length < 2) return '';
  let prevDir = dirIndex(coords[0], coords[1]);
  if (prevDir < 0) return '';
  let sig = '';
  for (let i = 1; i < coords.length - 1; i++) {
    const nextDir = dirIndex(coords[i], coords[i + 1]);
    if (nextDir < 0) return '';
    const angle = ((nextDir - prevDir) % 6 + 6) % 6;
    sig += ANGLE_CHARS[angle] ?? '';
    prevDir = nextDir;
  }
  return sig;
}

interface StaffBoardProps {
  coords: AxialCoord[];
  onChange: (coords: AxialCoord[]) => void;
  onUseSignature?: (sig: string) => void;
}

export function StaffBoard({ coords, onChange, onUseSignature }: StaffBoardProps) {
  const gridRef = useRef<HexStaffGridRef | null>(null);
  const lastEmittedRef = useRef<number>(coords.length);
  const [dotsMode, setDotsMode] = useState<'all' | 'mouse'>('all');
  const [hasCompleted, setHasCompleted] = useState(false);

  // 外部重置 boardCoords 为空时同步清空 WebGL2 画板
  useEffect(() => {
    if (coords.length === 0 && lastEmittedRef.current > 0) {
      lastEmittedRef.current = 0;
      setHasCompleted(false);
      gridRef.current?.setPatterns([]);
    }
  }, [coords]);

  const handleWipChange = useCallback(
    (wip: WipPatternEvent | null) => {
      if (!wip) return;
      const next = patternToAxialCoords(wip.pattern, wip.origin);
      lastEmittedRef.current = next.length;
      onChange(next);
    },
    [onChange],
  );

  const handlePatternsChange = useCallback(
    (patterns: readonly ResolvedPattern[]) => {
      if (!patterns.length) {
        setHasCompleted(false);
        lastEmittedRef.current = 0;
        onChange([]);
        return;
      }
      setHasCompleted(true);
      const last = patterns[patterns.length - 1];
      const next = patternToAxialCoords(last.pattern, last.origin);
      lastEmittedRef.current = next.length;
      onChange(next);
    },
    [onChange],
  );

  const settings = useMemo(() => ({ dotsMode }), [dotsMode]);

  const edges = Math.max(0, coords.length - 1);
  const sig = useMemo(() => coordsToSignature(coords), [coords]);

  const handleClear = () => {
    lastEmittedRef.current = 0;
    setHasCompleted(false);
    gridRef.current?.clearPatterns();
    onChange([]);
  };

  const handleCopySig = async () => {
    if (!sig) return;
    try {
      await navigator.clipboard.writeText(sig);
      toast.success(`已复制笔顺签名：${sig}`);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-purple-400/35 shadow-lg overflow-hidden bg-[#121626]">
        <HexStaffGrid
          ref={gridRef}
          singlePatternMode
          height={290}
          settings={settings}
          onWipPatternChange={handleWipChange}
          onPatternsChange={handlePatternsChange}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={edges > 0 ? 'brand' : 'default'}>
            {edges > 0 ? `已画 ${edges} 笔${hasCompleted ? '' : '（绘制中）'}` : '左键拖画 · 反向拉回撤销'}
          </Badge>
          {sig && (
            <Badge variant="mono" className="max-w-[240px] truncate" title="当前画板识别出的笔顺签名">
              签名: {sig}
            </Badge>
          )}
          <span className="text-xs text-[var(--ink-faint)]">
            右键/中键平移 · 滚轮缩放 · 按住 Ctrl 看笔顺
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDotsMode((m) => (m === 'all' ? 'mouse' : 'all'))}
            title="切换格点显示模式"
          >
            <Grid className="h-3.5 w-3.5" />
            {dotsMode === 'all' ? '全部格点' : '跟随光标'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => gridRef.current?.resetPanAndZoom()}
            title="重置平移与缩放"
          >
            <Crosshair className="h-3.5 w-3.5" />
            重置视角
          </Button>
          <Button size="sm" variant="outline" disabled={coords.length === 0 && !hasCompleted} onClick={handleClear}>
            <Trash2 className="h-3.5 w-3.5" />
            清空画板
          </Button>
          {sig && (
            <>
              <Button size="sm" variant="secondary" onClick={handleCopySig}>
                <Copy className="h-3.5 w-3.5" />
                复制 {sig}
              </Button>
              {onUseSignature && (
                <Button size="sm" variant="primary" onClick={() => onUseSignature(sig)}>
                  <Search className="h-3.5 w-3.5" />
                  搜此签名
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <p className="sr-only">
        <RotateCcw className="h-3 w-3" /> HexTools WebGL2 施法网格，支持极角距离吸附与反向回退撤销。
      </p>
    </div>
  );
}
