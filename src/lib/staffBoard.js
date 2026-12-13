import { patternPoints } from './iotaRender.js';
import { canonicalKeyFromCoords, tryAppendDir } from './patternKeys.js';

const SQRT3 = Math.sqrt(3);
const HEX = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]];

function coordToPx(q, r, size, offsetX, offsetY) {
  return [
    size * (SQRT3 * q + SQRT3 / 2 * r) + offsetX,
    size * 1.5 * r + offsetY,
  ];
}

function pxToCoord(x, y, size, offsetX, offsetY) {
  const ox = x - offsetX;
  const oy = y - offsetY;
  let qf = ((SQRT3 / 3) * ox - 0.33333 * oy) / size;
  let rf = (0.66666 * oy) / size;
  const q = Math.round(qf);
  const r = Math.round(rf);
  qf -= q;
  rf -= r;
  return Math.abs(q) >= Math.abs(r)
    ? { q: q + Math.round(qf + 0.5 * rf), r }
    : { q, r: r + Math.round(rf + 0.5 * qf) };
}

function coordsFromPattern(startDir, angles) {
  return patternPoints(startDir, angles).map(([q, r]) => ({ q, r }));
}

/**
 * 简易六边形画板：拖动画笔画，回调笔画变化（canonical 前缀搜图案）
 */
export function mountStaffBoard(container, { onChange }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'staff-board-canvas';
  canvas.width = 220;
  canvas.height = 200;
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const size = 16;
  const offsetX = canvas.width / 2;
  const offsetY = canvas.height / 2;

  let startDir = 0;
  let angles = [];
  let drawing = false;

  function emit() {
    const c = coordsFromPattern(startDir, angles);
    onChange?.({ startDir, angles, canonicalKey: canonicalKeyFromCoords(c), coords: c });
  }

  function drawGrid() {
    ctx.fillStyle = '#1a2332';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let dq = -4; dq <= 4; dq++) {
      for (let dr = -4; dr <= 4; dr++) {
        const [x, y] = coordToPx(dq, dr, size, offsetX, offsetY);
        ctx.fillStyle = 'rgba(140,170,200,0.35)';
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawStroke() {
    drawGrid();
    if (!angles.length) return;
    const pts = patternPoints(startDir, angles).map(([q, r]) => coordToPx(q, r, size, offsetX, offsetY));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < pts.length - 1; i++) {
      const t = i / Math.max(1, pts.length - 2);
      ctx.strokeStyle = `rgba(${Math.round(100 + 155 * t)}, ${Math.round(140 + 60 * t)}, 255, 0.5)`;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(pts[i][0], pts[i][1]);
      ctx.lineTo(pts[i + 1][0], pts[i + 1][1]);
      ctx.stroke();
      ctx.strokeStyle = `rgb(${Math.round(80 + 175 * t)}, ${Math.round(120 + 80 * t)}, 255)`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pts[i][0], pts[i][1]);
      ctx.lineTo(pts[i + 1][0], pts[i + 1][1]);
      ctx.stroke();
    }
    const [sx, sy] = pts[0];
    ctx.fillStyle = '#fecbe6';
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function dirFromPixel(mx, my, fromQ, fromR) {
    const [ax, ay] = coordToPx(fromQ, fromR, size, offsetX, offsetY);
    const dx = mx - ax;
    const dy = my - ay;
    const ang = Math.atan2(dy, dx);
    const snapped = Math.round(((ang / (Math.PI * 2)) % 1) * 6 + 6) % 6;
    return (snapped + 1) % 6;
  }

  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    drawing = true;
    angles = [];
    const rect = canvas.getBoundingClientRect();
    startDir = dirFromPixel(ev.clientX - rect.left, ev.clientY - rect.top, 0, 0);
    emit();
    drawStroke();
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (!drawing) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    let fq = 0;
    let fr = 0;
    if (angles.length) {
      let d = startDir;
      let q = 0;
      let r = 0;
      for (const a of angles) {
        const v = HEX[d];
        q += v[0];
        r += v[1];
        d = (d + a) % 6;
      }
      fq = q;
      fr = r;
    }
    const newDir = dirFromPixel(mx, my, fq, fr);
    if (!angles.length) {
      startDir = newDir;
      emit();
      drawStroke();
      return;
    }
    const next = tryAppendDir(startDir, angles, newDir);
    if (next) {
      angles = next.angles;
      emit();
      drawStroke();
    }
  });

  canvas.addEventListener('pointerup', () => { drawing = false; });

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'staff-clear wa-button';
  clearBtn.textContent = '清空画板';
  clearBtn.addEventListener('click', () => {
    angles = [];
    drawing = false;
    emit();
    drawStroke();
  });
  container.appendChild(clearBtn);

  drawStroke();
  emit();

  return { clear() { angles = []; drawing = false; emit(); drawStroke(); } };
}