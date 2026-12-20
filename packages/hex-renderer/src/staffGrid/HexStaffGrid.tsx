// @hexcasting-cn/hex-renderer/staff-grid-react — 无 Mantine 依赖的 HexTools WebGL2 画板 React 封装
import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_PATTERN_TYPE,
  GuiSpellcasting,
  type HexPattern,
  type GuiSpellcastingSettings,
  type HexCoord,
  type NamedResolvedPatternType,
  type ResolvedPattern,
  type ResolvedPatternType,
  type WipPatternEvent,
  patternToAxialCoords,
} from './index';

export { patternToAxialCoords };

export interface HexStaffGridRef {
  resetPanAndZoom: () => void;
  cancelPattern: () => void;
  clearPatterns: () => void;
  setPatterns: (patterns: readonly ResolvedPattern[]) => void;
}

export interface HexStaffGridProps {
  patterns?: readonly ResolvedPattern[];
  onPatternsChange?: (patterns: readonly ResolvedPattern[]) => void;
  onWipPatternChange?: (wip: WipPatternEvent | null) => void;
  onPatternDrawn?: (pattern: ResolvedPattern, drawTimeMs: number) => void;
  onPatternTypeChange?: (type: NamedResolvedPatternType) => void;
  patternType?: ResolvedPatternType;
  singlePatternMode?: boolean;
  settings?: Partial<GuiSpellcastingSettings>;
  height?: number | string;
  className?: string;
  ref?: React.Ref<HexStaffGridRef>;
}

const MIDDLE_MOUSE_BUTTON = 4;
const RIGHT_MOUSE_BUTTON = 2;
const MIDDLE_OR_RIGHT_MOUSE_BUTTON = MIDDLE_MOUSE_BUTTON | RIGHT_MOUSE_BUTTON;

export function HexStaffGrid({
  patterns = [],
  onPatternsChange,
  onWipPatternChange,
  onPatternDrawn,
  onPatternTypeChange,
  patternType = DEFAULT_PATTERN_TYPE,
  singlePatternMode = true,
  settings,
  height = 290,
  className,
  ref,
}: HexStaffGridProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const guiRef = useRef<GuiSpellcasting | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const mouseXRef = useRef(0);
  const mouseYRef = useRef(0);
  const dprRef = useRef(1);
  const isCtrlDownRef = useRef(false);
  const activePointersRef = useRef<React.PointerEvent[]>([]);
  const prevDistRef = useRef(0);

  const callbacksRef = useRef({
    onPatternsChange,
    onWipPatternChange,
    onPatternDrawn,
    onPatternTypeChange,
  });
  callbacksRef.current = {
    onPatternsChange,
    onWipPatternChange,
    onPatternDrawn,
    onPatternTypeChange,
  };

  const mergedSettings = useMemo<GuiSpellcastingSettings>(() => {
    const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    const defaults = GuiSpellcasting.getDefaultSettings({ isTouchscreen: Boolean(isTouch) });
    return {
      ...defaults,
      guiScale: 1.5,
      gridZoom: 0.9,
      dotsMode: 'all',
      enableEditingPatterns: true,
      autoPatternType: !singlePatternMode,
      ...settings,
    };
  }, [settings, singlePatternMode]);

  const settingsRef = useRef(mergedSettings);
  settingsRef.current = mergedSettings;

  useImperativeHandle(
    ref,
    () => ({
      resetPanAndZoom: () => guiRef.current?.resetPanAndZoom(),
      cancelPattern: () => guiRef.current?.mouseCanceled(),
      clearPatterns: () => {
        guiRef.current?.mouseCanceled();
        guiRef.current?.setPatterns([], true);
      },
      setPatterns: (next) => {
        guiRef.current?.mouseCanceled();
        guiRef.current?.setPatterns(next, false);
      },
    }),
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) {
      setWebglError('当前浏览器不支持 WebGL2，无法启用 HexTools 画板。');
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    dprRef.current = dpr;

    const gui = new GuiSpellcasting({
      gl,
      settings: { ...settingsRef.current, guiScale: settingsRef.current.guiScale * dpr },
      patternType,
      singlePatternMode,
      patterns,
      onPatternsChange: (p) => callbacksRef.current.onPatternsChange?.(p),
      onWipPatternChange: (w) => callbacksRef.current.onWipPatternChange?.(w),
      onPatternDrawn: (p, t) => callbacksRef.current.onPatternDrawn?.(p, t),
      onPatternTypeChange: (t) => callbacksRef.current.onPatternTypeChange?.(t),
    });
    guiRef.current = gui;

    let alive = true;
    let rafId = 0;

    const resize = () => {
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      dprRef.current = nextDpr;
      gui.settings = { ...settingsRef.current, guiScale: settingsRef.current.guiScale * nextDpr };
      const targetW = Math.max(1, Math.round(canvas.clientWidth * nextDpr));
      const targetH = Math.max(1, Math.round(canvas.clientHeight * nextDpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        gl.viewport(0, 0, targetW, targetH);
      }
    };

    const tick = (timestamp: DOMHighResTimeStamp) => {
      if (!alive || !canvas.isConnected) return;
      resize();
      gui.render({
        mouseX: mouseXRef.current * dprRef.current,
        mouseY: mouseYRef.current * dprRef.current,
        isCtrlDown: isCtrlDownRef.current,
        timestamp,
        zappyMultiplier: 1,
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      mouseXRef.current = e.clientX - rect.left;
      mouseYRef.current = e.clientY - rect.top;
      const scale = e.ctrlKey ? 0.015 : 0.0012;
      gui.mouseZoomed({
        mousePos: {
          mouseX: mouseXRef.current * dprRef.current,
          mouseY: mouseYRef.current * dprRef.current,
        },
        zoomMultiplier: 1 + e.deltaY * scale,
      });
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => { isCtrlDownRef.current = e.ctrlKey; };
    const onKeyUp = (e: KeyboardEvent) => { isCtrlDownRef.current = e.ctrlKey; };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      alive = false;
      if (rafId) cancelAnimationFrame(rafId);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      gui.dispose();
      guiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const gui = guiRef.current;
    if (!gui) return;
    gui.settings = { ...mergedSettings, guiScale: mergedSettings.guiScale * dprRef.current };
    gui.patternType = patternType;
    gui.singlePatternMode = singlePatternMode;
  }, [mergedSettings, patternType, singlePatternMode]);

  const updatePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !e.isPrimary) return false;
    const rect = canvas.getBoundingClientRect();
    mouseXRef.current = e.clientX - rect.left;
    mouseYRef.current = e.clientY - rect.top;
    return true;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.push(e);
    if (updatePointer(e) && !(e.buttons & MIDDLE_OR_RIGHT_MOUSE_BUTTON)) {
      guiRef.current?.mouseClicked({
        mouseX: mouseXRef.current * dprRef.current,
        mouseY: mouseYRef.current * dprRef.current,
      });
    } else {
      guiRef.current?.mouseCanceled();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const list = activePointersRef.current;
    const idx = list.findIndex((p) => p.pointerId === e.pointerId);
    if (idx > -1) list[idx] = e;

    if (list.length === 2 && canvasRef.current) {
      const [p1, p2] = list;
      const dist = Math.hypot(p1.clientX - p2.clientX, p1.clientY - p2.clientY);
      const prev = prevDistRef.current;
      prevDistRef.current = dist;
      if (prev > 0 && dist > 0) {
        const rect = canvasRef.current.getBoundingClientRect();
        guiRef.current?.mouseZoomed({
          mousePos: {
            mouseX: ((p1.clientX + p2.clientX) / 2 - rect.left) * dprRef.current,
            mouseY: ((p1.clientY + p2.clientY) / 2 - rect.top) * dprRef.current,
          },
          zoomMultiplier: prev / dist,
        });
      }
    } else {
      prevDistRef.current = 0;
    }

    if (updatePointer(e)) {
      if (list.length === 2 || e.buttons & MIDDLE_OR_RIGHT_MOUSE_BUTTON) {
        guiRef.current?.mousePanned({
          mouseX: e.movementX * dprRef.current,
          mouseY: e.movementY * dprRef.current,
        });
      } else if (e.buttons !== 0) {
        guiRef.current?.mouseDragged({
          mouseX: mouseXRef.current * dprRef.current,
          mouseY: mouseYRef.current * dprRef.current,
        });
      } else {
        guiRef.current?.mouseMoved({
          mouseX: mouseXRef.current * dprRef.current,
          mouseY: mouseYRef.current * dprRef.current,
        });
      }
    }
  };

  const removePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    prevDistRef.current = 0;
    const list = activePointersRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].pointerId === e.pointerId) list.splice(i, 1);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    removePointer(e);
    if (updatePointer(e)) guiRef.current?.mouseReleased();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    removePointer(e);
    if (updatePointer(e)) guiRef.current?.mouseCanceled();
  };

  return (
    <div
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        backgroundColor: '#121626',
        borderRadius: 12,
        overflow: 'hidden',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {webglError ? (
        <div
          style={{
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            color: '#cbd5e1',
            fontSize: 13,
            textAlign: 'center',
          }}
        >
          {webglError}
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            cursor: 'crosshair',
            touchAction: 'none',
          }}
        />
      )}
    </div>
  );
}

export type { HexCoord, HexPattern, ResolvedPattern, GuiSpellcastingSettings, WipPatternEvent };
