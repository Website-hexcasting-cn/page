// 交互式六边形法杖画板（支持鼠标/触屏拖拽吸附、自动回退、撤销与清空）
import { undirectedEdge } from './patternKeys.js';

const SQRT3 = Math.sqrt(3);

function coordToPx(q, r, size, ox, oy) {
  return [
    size * (SQRT3 * q + (SQRT3 / 2) * r) + ox,
    size * 1.5 * r + oy,
  ];
}

function pxToCoord(x, y, size, ox, oy) {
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

function hexDist(a, b) {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
}

function lerpColor(t, tail, head) {
  return [
    Math.round((tail[0] + (head[0] - tail[0]) * t) * 255),
    Math.round((tail[1] + (head[1] - tail[1]) * t) * 255),
    Math.round((tail[2] + (head[2] - tail[2]) * t) * 255),
  ];
}

/**
 * 挂载交互式六边形画板
 * @param {HTMLElement} container
 * @param {{ onChange?: (state: { coords: {q:number,r:number}[], edges: number }) => void }} opts
 */
export function mountStaffBoard(container, { onChange } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'staff-board-wrap';

  const canvas = document.createElement('canvas');
  canvas.className = 'staff-board-canvas';
  const CSS_W = 280;
  const CSS_H = 220;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(CSS_W * dpr);
  canvas.height = Math.round(CSS_H * dpr);
  canvas.style.width = `${CSS_W}px`;
  canvas.style.height = `${CSS_H}px`;

  const controls = document.createElement('div');
  controls.className = 'staff-controls';

  const status = document.createElement('span');
  status.className = 'staff-status';
  status.textContent = '在格点间拖动描画';

  const btnGroup = document.createElement('div');
  btnGroup.className = 'staff-btn-row';

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'staff-btn';
  undoBtn.textContent = '撤销';
  undoBtn.disabled = true;

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'staff-btn';
  clearBtn.textContent = '清空';
  clearBtn.disabled = true;

  btnGroup.append(undoBtn, clearBtn);
  controls.append(status, btnGroup);
  wrap.append(canvas, controls);
  container.appendChild(wrap);

  const ctx = canvas.getContext('2d');
  const size = 21;
  const ox = CSS_W / 2;
  const oy = CSS_H / 2;
  const TAIL = [0.38, 0.85, 0.98];
  const HEAD = [0.92, 0.50, 0.96];

  let coords = [];
  let drawing = false;
  let hoverCoord = null;
  let pointerPos = null;

  function hasEdge(a, b) {
    const target = undirectedEdge([a.q, a.r], [b.q, b.r]);
    for (let i = 0; i < coords.length - 1; i++) {
      if (undirectedEdge([coords[i].q, coords[i].r], [coords[i + 1].q, coords[i + 1].r]) === target) {
        return true;
      }
    }
    return false;
  }

  function emit() {
    const edges = Math.max(0, coords.length - 1);
    undoBtn.disabled = edges === 0;
    clearBtn.disabled = coords.length === 0;
    status.textContent = edges > 0 ? `已画 ${edges} 笔` : '在格点间拖动描画';
    onChange?.({ coords: coords.map((c) => ({ ...c })), edges });
  }

  function render() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#121626';
    ctx.fillRect(0, 0, CSS_W, CSS_H);

    // 格点
    for (let q = -6; q <= 6; q++) {
      for (let r = -5; r <= 5; r++) {
        const [x, y] = coordToPx(q, r, size, ox, oy);
        if (x < 10 || x > CSS_W - 10 || y < 10 || y > CSS_H - 10) continue;
        const isHover = hoverCoord && hoverCoord.q === q && hoverCoord.r === r;
        ctx.fillStyle = isHover ? 'rgba(97, 217, 250, 0.9)' : 'rgba(164, 184, 224, 0.34)';
        ctx.beginPath();
        ctx.arc(x, y, isHover ? 3.5 : 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 拖拽橡皮筋引导线
    if (drawing && coords.length > 0 && pointerPos) {
      const last = coords[coords.length - 1];
      const [lx, ly] = coordToPx(last.q, last.r, size, ox, oy);
      ctx.strokeStyle = 'rgba(180, 210, 255, 0.28)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(pointerPos[0], pointerPos[1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 已画线段
    if (coords.length >= 2) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const total = Math.max(1, coords.length - 2);
      for (let i = 0; i < coords.length - 1; i++) {
        const [x1, y1] = coordToPx(coords[i].q, coords[i].r, size, ox, oy);
        const [x2, y2] = coordToPx(coords[i + 1].q, coords[i + 1].r, size, ox, oy);
        const [r, g, b] = lerpColor(i / total, TAIL, HEAD);
        ctx.strokeStyle = `rgba(${r},${g},${b},0.35)`;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }

    // 起点与当前终点高亮
    if (coords.length > 0) {
      const [sx, sy] = coordToPx(coords[0].q, coords[0].r, size, ox, oy);
      ctx.fillStyle = '#121626';
      ctx.strokeStyle = '#61d9fa';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (coords.length > 1) {
        const last = coords[coords.length - 1];
        const [ex, ey] = coordToPx(last.q, last.r, size, ox, oy);
        ctx.fillStyle = '#eb80f5';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function tryStepTo(coord) {
    if (!coords.length) {
      coords = [coord];
      return true;
    }
    const last = coords[coords.length - 1];
    if (last.q === coord.q && last.r === coord.r) return false;
    if (hexDist(last, coord) !== 1) return false;

    // 拖回上一个点则回退一笔
    if (coords.length >= 2) {
      const prev = coords[coords.length - 2];
      if (prev.q === coord.q && prev.r === coord.r) {
        coords.pop();
        return true;
      }
    }
    if (hasEdge(last, coord)) return false;
    coords.push(coord);
    return true;
  }

  function localPos(ev) {
    const rect = canvas.getBoundingClientRect();
    return [ev.clientX - rect.left, ev.clientY - rect.top];
  }

  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    const [mx, my] = localPos(ev);
    pointerPos = [mx, my];
    const snapped = pxToCoord(mx, my, size, ox, oy);
    hoverCoord = snapped;
    drawing = true;
    coords = [snapped];
    emit();
    render();
  });

  canvas.addEventListener('pointermove', (ev) => {
    const [mx, my] = localPos(ev);
    pointerPos = [mx, my];
    const snapped = pxToCoord(mx, my, size, ox, oy);
    const [sx, sy] = coordToPx(snapped.q, snapped.r, size, ox, oy);
    const nearDot = Math.hypot(mx - sx, my - sy) <= size * 0.48;
    hoverCoord = nearDot ? snapped : null;
    if (drawing && nearDot && tryStepTo(snapped)) {
      emit();
    }
    render();
  });

  const endDraw = () => {
    if (!drawing) return;
    drawing = false;
    pointerPos = null;
    if (coords.length < 2) {
      coords = [];
      emit();
    }
    render();
  };
  canvas.addEventListener('pointerup', endDraw);
  canvas.addEventListener('pointercancel', endDraw);
  canvas.addEventListener('pointerleave', () => {
    hoverCoord = null;
    if (!drawing) render();
  });

  undoBtn.addEventListener('click', () => {
    if (coords.length > 1) coords.pop();
    if (coords.length < 2) coords = [];
    emit();
    render();
  });

  clearBtn.addEventListener('click', () => {
    coords = [];
    drawing = false;
    pointerPos = null;
    emit();
    render();
  });

  render();
  return {
    clear() {
      coords = [];
      drawing = false;
      pointerPos = null;
      emit();
      render();
    },
  };
}
