import type { PDFPageProxy, RenderTask } from 'pdfjs-dist';
import type { BoardTemplate, PageData, Point, Stroke } from '../types/board';
import { hexToRgb, lightenHex } from './color';

export async function renderPdfViewportToCtx(
  pdfPage: PDFPageProxy,
  targetCtx: CanvasRenderingContext2D,
  targetCanvas: HTMLCanvasElement,
  viewport: ReturnType<PDFPageProxy['getViewport']>,
  darkPdf: boolean,
  onTask?: (task: RenderTask) => void,
  isStale?: () => boolean
): Promise<void> {
  if (!darkPdf) {
    targetCtx.fillStyle = '#ffffff';
    targetCtx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
    const task = pdfPage.render({ canvasContext: targetCtx, canvas: targetCanvas, viewport });
    onTask?.(task);
    await task.promise;
    return;
  }

  const tmp = document.createElement('canvas');
  tmp.width = Math.max(1, targetCanvas.width);
  tmp.height = Math.max(1, targetCanvas.height);
  const tmpCtx = tmp.getContext('2d');
  if (!tmpCtx) return;

  tmpCtx.fillStyle = '#ffffff';
  tmpCtx.fillRect(0, 0, tmp.width, tmp.height);
  const task = pdfPage.render({ canvasContext: tmpCtx, canvas: tmp, viewport });
  onTask?.(task);
  await task.promise;
  if (isStale?.()) return;

  targetCtx.save();
  targetCtx.setTransform(1, 0, 0, 1, 0, 0);
  targetCtx.fillStyle = '#16181e';
  targetCtx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
  targetCtx.filter = 'invert(0.915) hue-rotate(180deg) contrast(1.06)';
  targetCtx.drawImage(tmp, 0, 0, targetCanvas.width, targetCanvas.height);
  targetCtx.restore();
}

export function drawTemplate(
  ctx: CanvasRenderingContext2D,
  type: BoardTemplate,
  W: number,
  H: number,
  unit: number,
  offsetX = 0,
  offsetY = 0
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = type === 'black' ? '#16181e' : '#ffffff';
  ctx.fillRect(0, 0, W, H);

  if (type === 'graph') {
    const minor = 20 * unit;
    const major = 100 * unit;
    const startMinorX = (((-offsetX * unit) % minor) + minor) % minor;
    const startMinorY = (((-offsetY * unit) % minor) + minor) % minor;
    const startMajorX = (((-offsetX * unit) % major) + major) % major;
    const startMajorY = (((-offsetY * unit) % major) + major) % major;

    ctx.strokeStyle = '#eef2f6';
    ctx.lineWidth = Math.max(0.75, unit * 0.75);
    ctx.beginPath();
    for (let x = startMinorX; x < W; x += minor) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = startMinorY; y < H; y += minor) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1, unit * 1.2);
    ctx.beginPath();
    for (let x = startMajorX; x < W; x += major) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = startMajorY; y < H; y += major) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();
  } else if (type === 'ruled') {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1, unit);
    const ls = 52 * unit;
    const startY = (((-offsetY * unit) % ls) + ls) % ls;
    ctx.beginPath();
    for (let y = startY; y < H; y += ls) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();

    const marginX = (96 - offsetX) * unit;
    if (marginX >= -4 && marginX <= W + 4) {
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = Math.max(1.2, unit * 1.3);
      ctx.beginPath();
      ctx.moveTo(marginX, 0);
      ctx.lineTo(marginX, H);
      ctx.stroke();
    }
  }
}

export function applyBrushStyle(ctx: CanvasRenderingContext2D, s: Stroke): void {
  ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.setLineDash([]);
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  ctx.globalAlpha = 1;
  if (s.erase) return;

  const brush = s.brush || 'normal';
  if (brush === 'highlighter') {
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = s.width * 3.4;
  } else if (brush === 'neon') {
    ctx.shadowColor = s.color;
    ctx.shadowBlur = Math.max(8, s.width * 2.4);
    ctx.lineWidth = s.width * 1.05;
  } else if (brush === 'dashed') {
    ctx.setLineDash([Math.max(4, s.width * 1.6), Math.max(7, s.width * 2.8)]);
  }
}

function buildShapeGeometry(s: Stroke): Point[][] {
  const a = s.pts[0];
  const b = s.pts[1] || a;
  if (!a) return [];

  const x1 = Math.min(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const x2 = Math.max(a.x, b.x);
  const y2 = Math.max(a.y, b.y);
  const w = Math.max(1, x2 - x1);
  const h = Math.max(1, y2 - y1);
  const cx = x1 + w / 2;
  const cy = y1 + h / 2;

  switch (s.shape) {
    case 'line':
      return [[a, b]];

    case 'rect':
      return [
        [
          { x: x1, y: y1 },
          { x: x2, y: y1 },
          { x: x2, y: y2 },
          { x: x1, y: y2 },
          { x: x1, y: y1 },
        ],
      ];

    case 'circle': {
      const r = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const segs = Math.max(24, Math.min(72, Math.round(r * 0.6)));
      const ring: Point[] = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        ring.push({ x: a.x + Math.cos(ang) * r, y: a.y + Math.sin(ang) * r });
      }
      return [ring];
    }

    case 'arrow': {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const L = Math.max(14, s.width * 4.5);
      return [
        [a, b],
        [
          { x: b.x - L * Math.cos(ang - 0.42), y: b.y - L * Math.sin(ang - 0.42) },
          b,
          { x: b.x - L * Math.cos(ang + 0.42), y: b.y - L * Math.sin(ang + 0.42) },
        ],
      ];
    }

    case 'tri':
      return [
        [
          { x: cx, y: y1 },
          { x: x2, y: y2 },
          { x: x1, y: y2 },
          { x: cx, y: y1 },
        ],
      ];

    case 'axesNum': {
      const head = Math.max(10, Math.min(20, Math.min(w, h) * 0.08));
      const tick = Math.max(5, Math.min(10, Math.min(w, h) * 0.035));
      const polys: Point[][] = [
        // X axis + arrow
        [{ x: x1, y: cy }, { x: x2, y: cy }],
        [{ x: x2 - head, y: cy - head * 0.55 }, { x: x2, y: cy }, { x: x2 - head, y: cy + head * 0.55 }],
        // Y axis + arrow
        [{ x: cx, y: y2 }, { x: cx, y: y1 }],
        [{ x: cx - head * 0.55, y: y1 + head }, { x: cx, y: y1 }, { x: cx + head * 0.55, y: y1 + head }],
      ];
      for (const frac of [-0.66, -0.33, 0.33, 0.66]) {
        const tx = cx + frac * (w / 2);
        const ty = cy - frac * (h / 2);
        polys.push([{ x: tx, y: cy - tick }, { x: tx, y: cy + tick }]);
        polys.push([{ x: cx - tick, y: ty }, { x: cx + tick, y: ty }]);
      }
      return polys;
    }

    case 'parabola': {
      const openUp = b.y >= a.y;
      const curve: Point[] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const t = -1 + (2 * i) / steps; // -1..1
        const px = cx + t * (w / 2);
        const py = openUp ? y2 - t * t * h : y1 + t * t * h;
        curve.push({ x: px, y: py });
      }
      return [curve];
    }

    case 'cube3d': {
      const dx = w * 0.26;
      const dy = h * 0.26;
      const fx1 = x1;
      const fx2 = x2 - dx;
      const fy1 = y1 + dy;
      const fy2 = y2;
      const bx1 = x1 + dx;
      const bx2 = x2;
      const by1 = y1;
      const by2 = y2 - dy;
      return [
        // Front face
        [{ x: fx1, y: fy1 }, { x: fx2, y: fy1 }, { x: fx2, y: fy2 }, { x: fx1, y: fy2 }, { x: fx1, y: fy1 }],
        // Back face
        [{ x: bx1, y: by1 }, { x: bx2, y: by1 }, { x: bx2, y: by2 }, { x: bx1, y: by2 }, { x: bx1, y: by1 }],
        // Depth edges
        [{ x: fx1, y: fy1 }, { x: bx1, y: by1 }],
        [{ x: fx2, y: fy1 }, { x: bx2, y: by1 }],
        [{ x: fx2, y: fy2 }, { x: bx2, y: by2 }],
        [{ x: fx1, y: fy2 }, { x: bx1, y: by2 }],
      ];
    }

    case 'cylinder3d': {
      const rx = w / 2;
      const ry = Math.max(4, Math.min(h * 0.16, w * 0.28));
      const topCy = y1 + ry;
      const botCy = y2 - ry;
      const topEllipse: Point[] = [];
      const botEllipse: Point[] = [];
      const segs = 32;
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        topEllipse.push({ x: cx + Math.cos(ang) * rx, y: topCy + Math.sin(ang) * ry });
        botEllipse.push({ x: cx + Math.cos(ang) * rx, y: botCy + Math.sin(ang) * ry });
      }
      return [
        topEllipse,
        botEllipse,
        [{ x: x1, y: topCy }, { x: x1, y: botCy }],
        [{ x: x2, y: topCy }, { x: x2, y: botCy }],
      ];
    }

    case 'cone3d': {
      const rx = w / 2;
      const ry = Math.max(4, Math.min(h * 0.16, w * 0.28));
      const botCy = y2 - ry;
      const baseEllipse: Point[] = [];
      const segs = 32;
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        baseEllipse.push({ x: cx + Math.cos(ang) * rx, y: botCy + Math.sin(ang) * ry });
      }
      return [
        baseEllipse,
        [{ x: x1, y: botCy }, { x: cx, y: y1 }, { x: x2, y: botCy }],
      ];
    }

    case 'lens': {
      // Biconvex optics lens + optical center axis
      const leftArc: Point[] = [];
      const rightArc: Point[] = [];
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps; // 0..1
        const py = y1 + t * h;
        const bulge = Math.sin(t * Math.PI) * (w * 0.34);
        leftArc.push({ x: cx - bulge, y: py });
        rightArc.push({ x: cx + bulge, y: py });
      }
      return [
        leftArc,
        rightArc,
        [{ x: cx, y: y1 }, { x: cx, y: y2 }],
        [{ x: x1, y: cy }, { x: x2, y: cy }],
      ];
    }

    case 'resistor': {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const amp = Math.max(8, Math.min(26, len * 0.12));
      const pts: Point[] = [a, { x: a.x + ux * (len * 0.22), y: a.y + uy * (len * 0.22) }];
      const peaks = 6;
      for (let i = 0; i < peaks; i++) {
        const frac = 0.22 + ((i + 0.5) / peaks) * 0.56;
        const sign = i % 2 === 0 ? 1 : -1;
        pts.push({
          x: a.x + ux * (len * frac) + nx * amp * sign,
          y: a.y + uy * (len * frac) + ny * amp * sign,
        });
      }
      pts.push({ x: a.x + ux * (len * 0.78), y: a.y + uy * (len * 0.78) }, b);
      return [pts];
    }

    case 'capacitor': {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const plateHalf = Math.max(12, Math.min(36, len * 0.22));
      const p1x = a.x + ux * (len * 0.43);
      const p1y = a.y + uy * (len * 0.43);
      const p2x = a.x + ux * (len * 0.57);
      const p2y = a.y + uy * (len * 0.57);
      return [
        [a, { x: p1x, y: p1y }],
        [{ x: p1x - nx * plateHalf, y: p1y - ny * plateHalf }, { x: p1x + nx * plateHalf, y: p1y + ny * plateHalf }],
        [{ x: p2x - nx * plateHalf, y: p2y - ny * plateHalf }, { x: p2x + nx * plateHalf, y: p2y + ny * plateHalf }],
        [{ x: p2x, y: p2y }, b],
      ];
    }

    case 'wave': {
      const wavePts: Point[] = [];
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        wavePts.push({
          x: x1 + t * w,
          y: cy - Math.sin(t * Math.PI * 4) * (h * 0.45),
        });
      }
      return [
        [{ x: x1, y: cy }, { x: x2, y: cy }],
        wavePts,
      ];
    }

    case 'benzene': {
      const r = Math.max(6, Math.min(w, h) / 2);
      const hex: Point[] = [];
      for (let i = 0; i <= 6; i++) {
        const ang = (i * Math.PI) / 3 - Math.PI / 6;
        hex.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
      }
      const innerR = r * 0.58;
      const ring: Point[] = [];
      for (let i = 0; i <= 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        ring.push({ x: cx + Math.cos(ang) * innerR, y: cy + Math.sin(ang) * innerR });
      }
      return [hex, ring];
    }

    case 'beaker': {
      const bodyLeft = x1 + w * 0.14;
      const bodyRight = x2 - w * 0.12;
      const liqY = y1 + h * 0.56;
      return [
        [
          { x: x1, y: y1 },
          { x: bodyLeft, y: y1 + h * 0.12 },
          { x: bodyLeft, y: y2 - h * 0.08 },
          { x: bodyLeft + w * 0.08, y: y2 },
          { x: bodyRight - w * 0.08, y: y2 },
          { x: bodyRight, y: y2 - h * 0.08 },
          { x: bodyRight, y: y1 + h * 0.08 },
          { x: x2, y: y1 },
        ],
        [
          { x: bodyLeft, y: liqY },
          { x: bodyLeft + (bodyRight - bodyLeft) * 0.35, y: liqY - h * 0.04 },
          { x: bodyLeft + (bodyRight - bodyLeft) * 0.68, y: liqY + h * 0.04 },
          { x: bodyRight, y: liqY },
        ],
      ];
    }

    default:
      return [s.pts];
  }
}

export function getShapePolylines(s: Stroke): Point[][] {
  return buildShapeGeometry(s);
}

// Crisp Vector Star Brush: draws glossy, high-DPI 5-pointed vector stars along freehand paths and shapes
const STAR_ROTATIONS = [-0.12, 0.1, -0.03, 0.14, -0.08];
const STAR_SCALES = [1, 0.86, 1.05, 0.9, 0.96];

function darkenHex(hex: string, amount = 0.34): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#b45309';
  const mix = (c: number) => Math.max(0, Math.round(c * (1 - amount)));
  const toHex = (c: number) => c.toString(16).padStart(2, '0');
  return `#${toHex(mix(rgb.r))}${toHex(mix(rgb.g))}${toHex(mix(rgb.b))}`;
}

function getStarPalette(baseColor: string): {
  light: string;
  mid: string;
  deep: string;
  rim: string;
} {
  const norm = baseColor.trim().toLowerCase();
  // Default blackboard white, whiteboard ink, or yellow/gold renders as classic crisp gold stars
  if (
    !norm ||
    norm === '#ffffff' ||
    norm === '#0f172a' ||
    norm === '#000000' ||
    norm === '#facc15' ||
    norm === '#eab308' ||
    norm === '#ffd84d'
  ) {
    return {
      light: '#fef9c3',
      mid: '#facc15',
      deep: '#f59e0b',
      rim: '#b45309',
    };
  }
  return {
    light: lightenHex(baseColor, 0.56),
    mid: baseColor,
    deep: darkenHex(baseColor, 0.16),
    rim: darkenHex(baseColor, 0.42),
  };
}

function traceStarPath(
  ctx: CanvasRenderingContext2D,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawVectorStarAt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  index: number,
  palette: ReturnType<typeof getStarPalette>
): void {
  const scale = STAR_SCALES[index % STAR_SCALES.length];
  const rot = STAR_ROTATIONS[index % STAR_ROTATIONS.length];
  const outerR = (size * 0.52) * scale;
  const innerR = outerR * 0.45;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft radial highlight -> rich star body -> deep edge
  const grad = ctx.createRadialGradient(
    -outerR * 0.22,
    -outerR * 0.28,
    outerR * 0.08,
    0,
    0,
    outerR
  );
  grad.addColorStop(0, palette.light);
  grad.addColorStop(0.55, palette.mid);
  grad.addColorStop(1, palette.deep);

  traceStarPath(ctx, outerR, innerR);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = Math.max(1.25, outerR * 0.11);
  ctx.strokeStyle = palette.rim;
  ctx.stroke();

  // Crisp subtle inner shine on top-left facets
  traceStarPath(ctx, outerR * 0.62, innerR * 0.58);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fill();

  ctx.restore();
}

function sampleStarPoints(pts: Point[], spacing: number): Point[] {
  if (!pts.length) return [];
  const out: Point[] = [pts[0]];
  let accum = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 0.01) continue;
    let dist = spacing - accum;
    while (dist <= segLen) {
      const t = dist / segLen;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      dist += spacing;
    }
    accum = segLen - (dist - spacing);
  }
  // Avoid double-stamping start/end on closed loops
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) < spacing * 0.6) {
      out.pop();
    }
  }
  return out;
}

function drawEmojiStarStroke(ctx: CanvasRenderingContext2D, s: Stroke): void {
  const starSize = Math.max(26, Math.min(90, 14 + s.width * 2.7));
  const spacing = starSize * 1.14;
  const palette = getStarPalette(s.color);

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  if (s.shape) {
    const polys = getShapePolylines(s);
    let idx = 0;
    for (const poly of polys) {
      const sampled = sampleStarPoints(poly, spacing);
      for (const pt of sampled) {
        drawVectorStarAt(ctx, pt.x, pt.y, starSize, idx++, palette);
      }
    }
  } else {
    const sampled = sampleStarPoints(s.pts, spacing);
    for (let i = 0; i < sampled.length; i++) {
      drawVectorStarAt(ctx, sampled[i].x, sampled[i].y, starSize, i, palette);
    }
  }

  ctx.restore();
}

export function strokePath(ctx: CanvasRenderingContext2D, pts: Point[], sharp = false): void {
  if (!pts.length) return;
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(ctx.lineWidth / 2, 0.5), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (sharp || pts.length === 2) {
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  }
  ctx.stroke();
}

export function drawShapeStroke(ctx: CanvasRenderingContext2D, s: Stroke): void {
  const a = s.pts[0];
  const b = s.pts[1] || a;
  if (!a) return;

  if (s.shape === 'rect') {
    ctx.beginPath();
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.stroke();
    return;
  }

  if (s.shape === 'circle') {
    ctx.beginPath();
    const r = Math.hypot(b.x - a.x, b.y - a.y);
    ctx.arc(a.x, a.y, Math.max(r, 1), 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  const polys = buildShapeGeometry(s);
  ctx.beginPath();
  for (const poly of polys) {
    if (!poly.length) continue;
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(poly[i].x, poly[i].y);
    }
  }
  ctx.stroke();

  if (s.shape === 'axesNum') {
    const x1 = Math.min(a.x, b.x);
    const y1 = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);
    if (w > 90 && h > 90) {
      const cx = x1 + w / 2;
      const cy = y1 + h / 2;
      const fs = Math.max(12, Math.min(20, Math.round(Math.min(w, h) * 0.065)));
      ctx.font = `700 ${fs}px 'Plus Jakarta Sans', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('O', cx - fs * 0.7, cy + 4);
      const labels: Array<[number, string]> = [
        [-0.66, '-2'],
        [-0.33, '-1'],
        [0.33, '1'],
        [0.66, '2'],
      ];
      for (const [frac, txt] of labels) {
        ctx.fillText(txt, cx + frac * (w / 2), cy + 10);
      }
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const [frac, txt] of labels) {
        ctx.fillText(txt, cx - 10, cy - frac * (h / 2));
      }
    }
  }
}

export function drawOneStroke(ctx: CanvasRenderingContext2D, s: Stroke): void {
  if (!s.pts || !s.pts.length) return;
  if (s.brush === 'emojiStar' && !s.erase) {
    drawEmojiStarStroke(ctx, s);
    return;
  }
  ctx.save();
  applyBrushStyle(ctx, s);
  if (s.shape) {
    drawShapeStroke(ctx, s);
    ctx.restore();
    return;
  }
  strokePath(ctx, s.pts, !!s.sharp);
  ctx.restore();
}

export function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  sx: number,
  sy: number,
  ox = 0,
  oy = 0
): void {
  if (!strokes || !strokes.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < strokes.length; i++) {
    ctx.setTransform(sx, 0, 0, sy, ox, oy);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    drawOneStroke(ctx, strokes[i]);
  }
  ctx.restore();
}

export function liveSegment(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  scaleX: number,
  scaleY: number,
  liveOverlayCtx?: CanvasRenderingContext2D,
  ox = 0,
  oy = 0
): void {
  if (s.brush === 'emojiStar' && !s.erase) {
    // Redraw clean non-overlapping star stamps on liveOverlayCtx (or drawCtx for single tap)
    if (liveOverlayCtx) {
      liveOverlayCtx.setTransform(1, 0, 0, 1, 0, 0);
      liveOverlayCtx.clearRect(0, 0, liveOverlayCtx.canvas.width, liveOverlayCtx.canvas.height);
      liveOverlayCtx.setTransform(scaleX, 0, 0, scaleY, ox, oy);
      drawEmojiStarStroke(liveOverlayCtx, s);
    } else {
      ctx.setTransform(scaleX, 0, 0, scaleY, ox, oy);
      drawEmojiStarStroke(ctx, s);
    }
    return;
  }

  ctx.setTransform(scaleX, 0, 0, scaleY, ox, oy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const pts = s.pts;
  const n = pts.length;
  if (!n) return;

  ctx.save();
  applyBrushStyle(ctx, s);
  if (n === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(s.width / 2, 0.5), 0, Math.PI * 2);
    ctx.fill();
  } else if (n === 2) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.stroke();
  } else {
    const p0 = pts[n - 3];
    const p1 = pts[n - 2];
    const p2 = pts[n - 1];
    const m1 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    const m2 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    ctx.beginPath();
    ctx.moveTo(m1.x, m1.y);
    ctx.quadraticCurveTo(p1.x, p1.y, m2.x, m2.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }
  ctx.restore();
}

// Matches CSS white-space: pre-wrap + overflow-wrap: break-word
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  const safeMaxW = Math.max(20, maxW);

  text.split('\n').forEach((par) => {
    if (par === '') {
      out.push('');
      return;
    }
    const tokens = par.split(/(\s+)/);
    let line = '';
    for (const tok of tokens) {
      if (!tok) continue;
      const test = line + tok;
      if (ctx.measureText(test).width <= safeMaxW) {
        line = test;
      } else {
        if (line.trim().length > 0) {
          out.push(line.replace(/\s+$/, ''));
          line = tok.replace(/^\s+/, '');
        }
        if (ctx.measureText(line).width > safeMaxW) {
          let chunk = '';
          for (const ch of line) {
            if (ctx.measureText(chunk + ch).width > safeMaxW && chunk) {
              out.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          line = chunk;
        }
      }
    }
    out.push(line);
  });
  return out;
}

export function drawTextsToCtx(
  ctx: CanvasRenderingContext2D,
  p: PageData,
  W: number,
  H: number
): void {
  if (!p.texts || !p.texts.length) return;
  const sx = W / p.boardW;
  const sy = H / p.boardH;
  ctx.save();
  ctx.textBaseline = 'top';
  p.texts.forEach((t) => {
    const fs = t.size * sy;
    ctx.font = `600 ${fs}px 'Plus Jakarta Sans', 'Segoe UI', sans-serif`;
    ctx.fillStyle = t.color;
    const maxW = Math.max(60 * sx, (p.boardW - t.x) * sx);
    const lines = wrapText(ctx, t.text, maxW);
    lines.forEach((ln, i) => ctx.fillText(ln, t.x * sx, t.y * sy + i * fs * 1.25));
  });
  ctx.restore();
}

function loadImageElement(src: string, cache: Map<string, HTMLImageElement>): Promise<HTMLImageElement | null> {
  const existing = cache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = existing || new Image();
    img.onload = () => {
      cache.set(src, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    if (!existing) {
      img.src = src;
      cache.set(src, img);
    } else if (existing.complete) {
      resolve(existing.naturalWidth > 0 ? existing : null);
    }
  });
}

export interface ContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  hasContent: boolean;
}

export function getPageContentBounds(p: PageData): ContentBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasContent = false;

  for (const s of p.strokes) {
    if (s.erase) continue;
    const pad = s.brush === 'emojiStar' ? Math.max(24, Math.min(60, 12 + s.width * 1.8)) : Math.max(8, s.width);
    const pts = s.shape ? getShapePolylines(s).flat() : s.pts;
    for (const pt of pts) {
      hasContent = true;
      if (pt.x - pad < minX) minX = pt.x - pad;
      if (pt.y - pad < minY) minY = pt.y - pad;
      if (pt.x + pad > maxX) maxX = pt.x + pad;
      if (pt.y + pad > maxY) maxY = pt.y + pad;
    }
  }
  for (const im of p.images) {
    hasContent = true;
    minX = Math.min(minX, im.x);
    minY = Math.min(minY, im.y);
    maxX = Math.max(maxX, im.x + im.w);
    maxY = Math.max(maxY, im.y + im.h);
  }
  for (const t of p.texts) {
    hasContent = true;
    const estW = Math.max(120, Math.min(800, t.text.length * t.size * 0.6));
    const estH = Math.max(t.size * 1.4, t.text.split('\n').length * t.size * 1.3);
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x + estW);
    maxY = Math.max(maxY, t.y + estH);
  }

  if (!hasContent) {
    return { minX: 0, minY: 0, maxX: p.boardW, maxY: p.boardH, hasContent: false };
  }
  return { minX, minY, maxX, maxY, hasContent: true };
}

export async function renderRegionBitmap(
  p: PageData,
  region: { x: number; y: number; w: number; h: number },
  W: number,
  imgCache: Map<string, HTMLImageElement>
): Promise<HTMLCanvasElement> {
  const safeW = Math.max(100, region.w);
  const safeH = Math.max(100, region.h);
  const ratio = safeH / safeW;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Math.max(1, Math.round(W * ratio));
  const ctx = c.getContext('2d')!;
  const sx = c.width / safeW;
  const sy = c.height / safeH;
  const ox = -region.x * sx;
  const oy = -region.y * sy;

  const isDarkSurface = p.template === 'black' || (p.type === 'pdf' && !!p.darkPdf);
  ctx.fillStyle = isDarkSurface ? '#16181e' : '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);

  if (p.type === 'pdf' && p.pdfDoc && p.pageNum) {
    try {
      const page = await p.pdfDoc.getPage(p.pageNum);
      const vp = page.getViewport({ scale: c.width / p.boardW });
      await renderPdfViewportToCtx(page, ctx, c, vp, !!p.darkPdf);
    } catch {
      // ignore
    }
  } else {
    drawTemplate(ctx, p.template, c.width, c.height, sx, region.x, region.y);
  }

  // Texts with offset
  if (p.texts && p.texts.length) {
    ctx.save();
    ctx.textBaseline = 'top';
    p.texts.forEach((t) => {
      const fs = t.size * sy;
      ctx.font = `600 ${fs}px 'Plus Jakarta Sans', 'Segoe UI', sans-serif`;
      ctx.fillStyle = t.color;
      const maxW = Math.max(60 * sx, (p.infinite ? 900 : p.boardW - t.x) * sx);
      const lines = wrapText(ctx, t.text, maxW);
      lines.forEach((ln, i) => ctx.fillText(ln, (t.x - region.x) * sx, (t.y - region.y) * sy + i * fs * 1.25));
    });
    ctx.restore();
  }

  for (const im of p.images) {
    const el = await loadImageElement(im.src, imgCache);
    if (el && el.naturalWidth > 0) {
      try {
        ctx.drawImage(el, (im.x - region.x) * sx, (im.y - region.y) * sy, im.w * sx, im.h * sy);
      } catch {
        // ignore
      }
    }
  }

  const ink = document.createElement('canvas');
  ink.width = c.width;
  ink.height = c.height;
  drawStrokes(ink.getContext('2d')!, p.strokes, sx, sy, ox, oy);
  ctx.drawImage(ink, 0, 0);
  return c;
}

export async function renderPageBitmap(
  p: PageData,
  W: number,
  imgCache: Map<string, HTMLImageElement>
): Promise<HTMLCanvasElement> {
  if (p.infinite && p.type === 'blank') {
    const bounds = getPageContentBounds(p);
    if (!bounds.hasContent) {
      return renderRegionBitmap(p, { x: 0, y: 0, w: p.boardW, h: p.boardH }, W, imgCache);
    }
    const pad = 80;
    const rx = Math.min(0, bounds.minX - pad);
    const ry = Math.min(0, bounds.minY - pad);
    const rw = Math.max(p.boardW, bounds.maxX + pad - rx);
    const rh = Math.max(p.boardH, bounds.maxY + pad - ry);
    return renderRegionBitmap(p, { x: rx, y: ry, w: rw, h: rh }, W, imgCache);
  }
  return renderRegionBitmap(p, { x: 0, y: 0, w: p.boardW, h: p.boardH }, W, imgCache);
}

export function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getStrokeBounds(s: Stroke): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  const pts = s.shape ? getShapePolylines(s).flat() : s.pts;
  if (!pts.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const pad =
    s.brush === 'emojiStar'
      ? Math.max(22, Math.min(48, 10 + s.width * 1.5))
      : Math.max(4, s.width * 0.65);
  for (const pt of pts) {
    if (pt.x - pad < minX) minX = pt.x - pad;
    if (pt.y - pad < minY) minY = pt.y - pad;
    if (pt.x + pad > maxX) maxX = pt.x + pad;
    if (pt.y + pad > maxY) maxY = pt.y + pad;
  }
  return { minX, minY, maxX, maxY };
}

export function doesStrokeMatchPolygon(s: Stroke, poly: Point[]): boolean {
  if (s.erase || poly.length < 3) return false;
  const pts = s.shape ? getShapePolylines(s).flat() : s.pts;
  if (!pts.length) return false;
  let insideCount = 0;
  const step = Math.max(1, Math.floor(pts.length / 40));
  let sampled = 0;
  for (let i = 0; i < pts.length; i += step) {
    sampled++;
    if (pointInPolygon(pts[i], poly)) insideCount++;
  }
  return insideCount > 0 && (insideCount / sampled >= 0.3 || insideCount >= 3);
}

