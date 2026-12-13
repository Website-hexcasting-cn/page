import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, RotateCcw, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { undirectedEdge } from '../../lib/patternKeys.js';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';

export interface AxialCoord {
  q: number;
  r: number;
}

const SQRT3 = Math.sqrt(3);
const HEX_DIRS: readonly [number, number][] = [
  [1, -1], // NORTH_EAST 0
  [1, 0],  // EAST 1
  [0, 1],  // SOUTH_EAST 2
  [-1, 1], // SOUTH_WEST 3
  [-1, 0], // WEST 4
  [0, -1], // NORTH_WEST 5
];
const ANGLE_CHARS = ['w', 'e', 'd', 's', 'a', 'q'];
const TAIL: [number, number, number] = [0.38, 0.85, 0.98];
const HEAD: [number, number, number] = [0.92, 0.5, 0.96];

function coordToPx(q: number, r: number, size: number, ox: number, oy: number): [number, number] {
  return [
    size * (SQRT3 * q + (SQRT3 / 2) * r) + ox,
    size * 1.5 * r + oy,
  ];
}

function pxToCoord(x: number, y: number, size: number, ox: number, oy: number): AxialCoord {
  const dx = x - ox;
  const dy = y - oy;
  const qf = ((SQRT3 / 3) * dx - (1 / 3) * dy) / size;
  const rf = ((2 / 3) * dy) / size;
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}

function hexDist(a: AxialCoord, b: AxialCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
}

function lerpColor(t: number, tail: [number, number, number], head: [number, number, number]): [number, number, number] {
  return [
    Math.round((tail[0] + (head[0] - tail[0]) * t) * 255),
    Math.round((tail[1] + (head[1] - tail[1]) * t) * 255),
    Math.round((tail[2] + (head[2] - tail[2]) * t) * 255),
  ];
}

function dirIndex(a: AxialCoord, b: AxialCoord): number {
  const dq = b.q - a.q;
  const dr = b.r - a.r;
  return HEX_DIRS.findIndex(([x, y]) => x === dq && y === dr);
}

/** 根据画板格点序列推导当前角度签名（如 qaq） */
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const coordsRef = useRef<AxialCoord[]>(coords);
  const drawingRef = useRef(false);
  const hoverRef = useRef<AxialCoord | null>(null);
  const pointerPosRef = useRef<[number, number] | null>(null);
  const lastPxRef = useRef<[number, number] | null>(null);
  const [boardWidth, setBoardWidth] = useState(380);

  coordsRef.current = coords;

  const CSS_W = boardWidth;
  const CSS_H = Math.round(boardWidth * 0.68);
  const size = Math.max(19, Math.round(boardWidth / 15.5));
  const ox = CSS_W / 2;
  const oy = CSS_H / 2;

  useEffect(() => {
    const updateSize = () => {
      const vw = window.innerWidth;
      if (vw < 460) setBoardWidth(Math.max(268, vw - 68));
      else if (vw < 768) setBoardWidth(340);
      else setBoardWidth(380);
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const hasEdge = useCallback((list: AxialCoord[], a: AxialCoord, b: AxialCoord) => {
    const target = undirectedEdge([a.q, a.r], [b.q, b.r]);
    for (let i = 0; i < list.length - 1; i++) {
      if (undirectedEdge([list[i].q, list[i].r], [list[i + 1].q, list[i + 1].r]) === target) {
        return true;
      }
    }
    return false;
  }, []);

  const tryStepList = useCallback(
    (list: AxialCoord[], coord: AxialCoord): AxialCoord[] | null => {
      if (!list.length) return [coord];
      const last = list[list.length - 1];
      if (last.q === coord.q && last.r === coord.r) return null;
      if (hexDist(last, coord) !== 1) return null;
      // 拖回或点回上一个格点 → 撤回一笔
      if (list.length >= 2) {
        const prev = list[list.length - 2];
        if (prev.q === coord.q && prev.r === coord.r) {
          return list.slice(0, -1);
        }
      }
      if (hasEdge(list, last, coord)) return null;
      return [...list, coord];
    },
    [hasEdge],
  );

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(CSS_W * dpr);
    const targetH = Math.round(CSS_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#121626';
    ctx.fillRect(0, 0, CSS_W, CSS_H);

    const list = coordsRef.current;
    const hover = hoverRef.current;
    const lastCoord = list[list.length - 1] ?? null;

    // 背景六边形格点 + 可续画邻点微亮提示
    for (let q = -7; q <= 7; q++) {
      for (let r = -6; r <= 6; r++) {
        const [x, y] = coordToPx(q, r, size, ox, oy);
        if (x < 12 || x > CSS_W - 12 || y < 12 || y > CSS_H - 12) continue;
        const isHover = hover && hover.q === q && hover.r === r;
        const isNeighbor = lastCoord && hexDist(lastCoord, { q, r }) === 1;
        ctx.fillStyle = isHover
          ? 'rgba(97, 217, 250, 0.95)'
          : isNeighbor
            ? 'rgba(186, 156, 255, 0.56)'
            : 'rgba(164, 184, 224, 0.30)';
        ctx.beginPath();
        ctx.arc(x, y, isHover ? 4.2 : isNeighbor ? 2.8 : 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 拖拽引导线
    if (drawingRef.current && list.length > 0 && pointerPosRef.current) {
      const last = list[list.length - 1];
      const [lx, ly] = coordToPx(last.q, last.r, size, ox, oy);
      ctx.strokeStyle = 'rgba(180, 210, 255, 0.32)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(pointerPosRef.current[0], pointerPosRef.current[1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 笔画线
    if (list.length >= 2) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const total = Math.max(1, list.length - 2);
      for (let i = 0; i < list.length - 1; i++) {
        const [x1, y1] = coordToPx(list[i].q, list[i].r, size, ox, oy);
        const [x2, y2] = coordToPx(list[i + 1].q, list[i + 1].r, size, ox, oy);
        const [r, g, b] = lerpColor(i / total, TAIL, HEAD);
        ctx.strokeStyle = `rgba(${r},${g},${b},0.35)`;
        ctx.lineWidth = 8.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }

    // 起点与当前终点
    if (list.length > 0) {
      const [sx, sy] = coordToPx(list[0].q, list[0].r, size, ox, oy);
      ctx.fillStyle = '#121626';
      ctx.strokeStyle = '#61d9fa';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (list.length > 1) {
        const last = list[list.length - 1];
        const [ex, ey] = coordToPx(last.q, last.r, size, ox, oy);
        ctx.fillStyle = '#eb80f5';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [CSS_H, CSS_W, ox, oy, size]);

  useEffect(() => {
    drawCanvas();
  }, [coords, drawCanvas]);

  const localPos = (ev: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = ev.currentTarget.getBoundingClientRect();
    return [ev.clientX - rect.left, ev.clientY - rect.top];
  };

  /** 沿屏幕线段插值步进，避免快速拖拽跨过多个格点时丢笔 */
  const stepAlongSegment = (fromPx: [number, number], toPx: [number, number]) => {
    const dist = Math.hypot(toPx[0] - fromPx[0], toPx[1] - fromPx[1]);
    const steps = Math.max(1, Math.min(24, Math.ceil(dist / (size * 0.35))));
    let working = coordsRef.current;
    let changed = false;

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = fromPx[0] + (toPx[0] - fromPx[0]) * t;
      const py = fromPx[1] + (toPx[1] - fromPx[1]) * t;
      const snapped = pxToCoord(px, py, size, ox, oy);
      const [sx, sy] = coordToPx(snapped.q, snapped.r, size, ox, oy);
      if (Math.hypot(px - sx, py - sy) <= size * 0.52) {
        const next = tryStepList(working, snapped);
        if (next) {
          working = next;
          changed = true;
        }
      }
    }
    if (changed) {
      coordsRef.current = working;
      onChange(working);
    }
  };

  const handlePointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const [mx, my] = localPos(ev);
    pointerPosRef.current = [mx, my];
    lastPxRef.current = [mx, my];
    const snapped = pxToCoord(mx, my, size, ox, oy);
    hoverRef.current = snapped;
    drawingRef.current = true;

    const current = coordsRef.current;
    if (current.length === 0) {
      const next = [snapped];
      coordsRef.current = next;
      onChange(next);
    } else {
      const last = current[current.length - 1];
      if (last.q === snapped.q && last.r === snapped.r) {
        // 从终点继续拖拽
      } else {
        const stepped = tryStepList(current, snapped);
        if (stepped) {
          // 支持点击相邻格点逐点续画
          coordsRef.current = stepped;
          onChange(stepped);
        } else {
          // 点击非相邻处：重新起笔
          const fresh = [snapped];
          coordsRef.current = fresh;
          onChange(fresh);
        }
      }
    }
    drawCanvas();
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const [mx, my] = localPos(ev);
    pointerPosRef.current = [mx, my];
    const snapped = pxToCoord(mx, my, size, ox, oy);
    const [sx, sy] = coordToPx(snapped.q, snapped.r, size, ox, oy);
    const nearDot = Math.hypot(mx - sx, my - sy) <= size * 0.52;
    hoverRef.current = nearDot ? snapped : null;
    if (drawingRef.current) {
      const prevPx = lastPxRef.current ?? [mx, my];
      stepAlongSegment(prevPx, [mx, my]);
      lastPxRef.current = [mx, my];
    }
    drawCanvas();
  };

  const endDraw = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    pointerPosRef.current = null;
    lastPxRef.current = null;
    // 只有单点（没有连成边）时才重置，已成笔画则保留以便继续点击续画
    if (coordsRef.current.length === 1) {
      coordsRef.current = [];
      onChange([]);
    }
    drawCanvas();
  };

  const edges = Math.max(0, coords.length - 1);
  const sig = useMemo(() => coordsToSignature(coords), [coords]);

  const handleUndo = () => {
    if (coords.length <= 2) {
      onChange([]);
    } else {
      onChange(coords.slice(0, -1));
    }
  };

  const handleClear = () => {
    drawingRef.current = false;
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
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <canvas
        ref={canvasRef}
        style={{ width: CSS_W, height: CSS_H }}
        className="shrink-0 rounded-xl border border-purple-400/35 shadow-lg touch-none cursor-crosshair block"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDraw}
        onPointerCancel={endDraw}
        onPointerLeave={() => {
          hoverRef.current = null;
          if (!drawingRef.current) drawCanvas();
        }}
      />
      <div className="flex flex-col gap-2.5 min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={edges > 0 ? 'brand' : 'default'}>
            {edges > 0 ? `已画 ${edges} 笔` : '拖动或逐点点击连线'}
          </Badge>
          {sig && (
            <Badge variant="mono" title="当前画板识别出的笔顺签名">
              签名: {sig}
            </Badge>
          )}
        </div>
        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
          按住格点连续描画，或抬手后点击高亮邻点逐笔续画；回拖/点回上一格可撤销，自动忽略旋转与起点朝向。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={edges === 0} onClick={handleUndo}>
            <RotateCcw className="h-3.5 w-3.5" />
            撤销一笔
          </Button>
          <Button size="sm" variant="outline" disabled={coords.length === 0} onClick={handleClear}>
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
    </div>
  );
}
