import type { Point, Stroke } from '../types/board';

function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function perpDistance(pt: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return dist(pt, a);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(pt.x - projX, pt.y - projY);
}

function rdpSimplify(pts: Point[], epsilon: number): Point[] {
  if (pts.length < 3) return pts;
  let maxD = 0;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDistance(pts[i], first, last);
    if (d > maxD) {
      maxD = d;
      maxIdx = i;
    }
  }
  if (maxD > epsilon) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function resamplePolyline(pts: Point[], count: number): Point[] {
  if (pts.length <= 1) return pts;
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  }
  const total = cum[cum.length - 1];
  if (total < 1e-3) return pts;

  const out: Point[] = [pts[0]];
  let seg = 1;
  for (let k = 1; k < count - 1; k++) {
    const target = (k / (count - 1)) * total;
    while (seg < cum.length - 1 && cum[seg] < target) seg++;
    const prevD = cum[seg - 1];
    const nextD = cum[seg];
    const span = Math.max(1e-6, nextD - prevD);
    const t = (target - prevD) / span;
    const a = pts[seg - 1];
    const b = pts[seg];
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function snapAngleEndpoint(a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 40) return b;
  const ang = Math.atan2(dy, dx);
  const deg = (ang * 180) / Math.PI;
  const targets = [0, 45, 90, 135, 180, -180, -135, -90, -45];
  for (const t of targets) {
    if (Math.abs(deg - t) <= 4.5) {
      const rad = (t * Math.PI) / 180;
      return {
        x: a.x + Math.cos(rad) * len,
        y: a.y + Math.sin(rad) * len,
      };
    }
  }
  return b;
}

function bboxOf(pts: Point[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  return {
    minX,
    minY,
    maxX,
    maxY,
    w,
    h,
    diag: Math.hypot(w, h),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function signedAreaClosed(pts: Point[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function totalWindingRad(pts: Point[], cx: number, cy: number): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const a1 = Math.atan2(pts[i - 1].y - cy, pts[i - 1].x - cx);
    const a2 = Math.atan2(pts[i].y - cy, pts[i].x - cx);
    let da = a2 - a1;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    sum += da;
  }
  return sum;
}

/**
 * Finds the best closed loop slice inside a resampled stroke, tolerating minor
 * under-closure gaps as well as slight start/end overshoots common in touch strokes.
 */
function extractClosedLoop(resampled: Point[], diag: number): Point[] | null {
  const n = resampled.length;
  if (n < 12) return null;

  const endGap = dist(resampled[0], resampled[n - 1]);
  const gapLimit = Math.max(84, diag * 0.44);

  const startLim = Math.max(2, Math.floor(n * 0.2));
  const endStart = Math.min(n - 2, Math.floor(n * 0.72));
  let bestI = 0;
  let bestJ = n - 1;
  let bestGap = endGap;

  for (let i = 0; i <= startLim; i++) {
    for (let j = endStart; j < n; j++) {
      if (j - i < Math.floor(n * 0.62)) continue;
      const g = dist(resampled[i], resampled[j]);
      if (g < bestGap) {
        bestGap = g;
        bestI = i;
        bestJ = j;
      }
    }
  }

  if (bestGap <= gapLimit) {
    return resampled.slice(bestI, bestJ + 1);
  }
  if (endGap <= gapLimit) {
    return resampled;
  }
  return null;
}

/**
 * Converts rough freehand lines, circles, triangles, and rectangles into clean geometry.
 * Leaves normal handwriting letters untouched so teachers can write fluidly even with Smart Ink ON.
 */
export function analyzeAndSnapStroke(stroke: Stroke): { stroke: Stroke; snappedLabel: string | null } {
  if (stroke.erase || stroke.shape || stroke.brush === 'emojiStar' || stroke.pts.length < 5) {
    return { stroke, snappedLabel: null };
  }

  const pts = stroke.pts;
  let totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    totalLen += dist(pts[i - 1], pts[i]);
  }
  const rawBox = bboxOf(pts);
  if (rawBox.diag < 28 || totalLen < 28) {
    return { stroke, snappedLabel: null };
  }

  const start = pts[0];
  const end = pts[pts.length - 1];
  const direct = dist(start, end);

  // 1. Straight line check (strict length & linearity so short underlines and handwriting stay freehand)
  if (direct >= 145 && totalLen / direct < 1.036) {
    let maxDev = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = perpDistance(pts[i], start, end);
      if (d > maxDev) maxDev = d;
    }
    if (maxDev / direct < 0.036) {
      const snappedEnd = snapAngleEndpoint(start, end);
      return {
        stroke: {
          ...stroke,
          shape: 'line',
          pts: [start, snappedEnd],
        },
        snappedLabel: 'Straight Line',
      };
    }
  }

  // 2. Closed shape checks (circle, rectangle, triangle)
  if (rawBox.diag < 74 || rawBox.w < 46 || rawBox.h < 46 || totalLen < rawBox.diag * 1.52) {
    return { stroke, snappedLabel: null };
  }

  const resampled = resamplePolyline(pts, 56);
  const loop = extractClosedLoop(resampled, rawBox.diag);
  if (!loop || loop.length < 16) {
    return { stroke, snappedLabel: null };
  }

  const box = bboxOf(loop);
  if (box.w < 40 || box.h < 40 || box.diag < 64) {
    return { stroke, snappedLabel: null };
  }

  let loopPerimeter = dist(loop[loop.length - 1], loop[0]);
  for (let i = 1; i < loop.length; i++) {
    loopPerimeter += dist(loop[i - 1], loop[i]);
  }
  if (loopPerimeter < box.diag * 1.45) {
    return { stroke, snappedLabel: null };
  }

  // Must wrap predominantly in one direction (~>= 245 deg)
  const winding = Math.abs(totalWindingRad(loop, box.cx, box.cy));
  if (winding < 4.25 || winding > 8.8) {
    return { stroke, snappedLabel: null };
  }

  const area = Math.abs(signedAreaClosed(loop));
  const circularity = (4 * Math.PI * area) / Math.max(1, loopPerimeter * loopPerimeter);
  const aspect = Math.min(box.w, box.h) / Math.max(box.w, box.h);

  // Normalized coordinates u, v in [-1, 1] inside the loop's bounding box
  const rx = box.w / 2;
  const ry = box.h / 2;
  let l2ErrSum = 0;
  let linfErrSum = 0;
  let l2Sum = 0;
  const l2List: number[] = [];
  const l1List: number[] = [];

  const edgeTol = Math.max(16, Math.min(box.w, box.h) * 0.16);
  let nearEdgeCount = 0;
  let nearLeft = 0;
  let nearRight = 0;
  let nearTop = 0;
  let nearBottom = 0;

  for (const p of loop) {
    const u = (p.x - box.cx) / rx;
    const v = (p.y - box.cy) / ry;
    const au = Math.abs(u);
    const av = Math.abs(v);
    const l2 = Math.hypot(u, v);
    const linf = Math.max(au, av);

    l2List.push(l2);
    l1List.push(au + av);
    l2Sum += l2;
    l2ErrSum += Math.abs(l2 - 1);
    linfErrSum += Math.abs(1 - linf);

    const dL = Math.abs(p.x - box.minX);
    const dR = Math.abs(box.maxX - p.x);
    const dT = Math.abs(p.y - box.minY);
    const dB = Math.abs(box.maxY - p.y);
    const dMin = Math.min(dL, dR, dT, dB);
    if (dMin <= edgeTol) nearEdgeCount++;
    if (dL <= edgeTol) nearLeft++;
    if (dR <= edgeTol) nearRight++;
    if (dT <= edgeTol) nearTop++;
    if (dB <= edgeTol) nearBottom++;
  }

  const nLoop = loop.length;
  const meanL2 = l2Sum / nLoop;
  const stdL2 = Math.sqrt(l2List.reduce((acc, r) => acc + (r - meanL2) ** 2, 0) / nLoop);
  const circleFitErr = l2ErrSum / nLoop;
  const rectFitErr = linfErrSum / nLoop;

  // 85th percentile of |u| + |v| cleanly separates circles (<= ~1.52) from rectangles (>= ~1.56)
  const sortedL1 = [...l1List].sort((a, b) => a - b);
  const p85L1 = sortedL1[Math.min(nLoop - 1, Math.floor(nLoop * 0.85))];

  const edgeNearFrac = nearEdgeCount / nLoop;
  const minSidePts = Math.max(2, Math.floor(nLoop * 0.08));
  const visitsAllSides =
    nearLeft >= minSidePts &&
    nearRight >= minSidePts &&
    nearTop >= minSidePts &&
    nearBottom >= minSidePts;

  // 2a. Circle vs Axis-Aligned Rectangle classification
  const looksLikeAxisRect =
    edgeNearFrac >= 0.78 &&
    visitsAllSides &&
    (rectFitErr < circleFitErr * 0.96 || p85L1 >= 1.57);

  if (looksLikeAxisRect) {
    return {
      stroke: {
        ...stroke,
        shape: 'rect',
        pts: [
          { x: box.minX, y: box.minY },
          { x: box.maxX, y: box.maxY },
        ],
      },
      snappedLabel: 'Rectangle',
    };
  }

  const looksLikeCircle =
    aspect >= 0.5 &&
    circularity >= 0.71 &&
    meanL2 >= 0.82 &&
    meanL2 <= 1.16 &&
    stdL2 <= 0.21 &&
    p85L1 < 1.57 &&
    circleFitErr <= rectFitErr * 1.15;

  if (looksLikeCircle) {
    const radii = loop.map((p) => Math.hypot(p.x - box.cx, p.y - box.cy));
    const meanR = radii.reduce((a, b) => a + b, 0) / radii.length;
    const radius = Math.max(16, (meanR + (box.w + box.h) / 4) / 2);
    return {
      stroke: {
        ...stroke,
        shape: 'circle',
        pts: [
          { x: box.cx, y: box.cy },
          { x: box.cx + radius, y: box.cy },
        ],
      },
      snappedLabel: 'Circle',
    };
  }

  // 2b. Multi-epsilon RDP polygon fallback (Tilted Rectangles, Triangles, and slightly skewed axis Rectangles)
  const closedLoop = [...loop, loop[0]];
  for (const epsFrac of [0.065, 0.085, 0.11]) {
    const simplified = rdpSimplify(closedLoop, Math.max(9, box.diag * epsFrac));
    const vertices =
      simplified.length > 2 && dist(simplified[0], simplified[simplified.length - 1]) < Math.max(36, box.diag * 0.22)
        ? simplified.slice(0, -1)
        : simplified;

    if (vertices.length === 4) {
      let maxCos = 0;
      for (let i = 0; i < 4; i++) {
        const prev = vertices[(i + 3) % 4];
        const curr = vertices[i];
        const next = vertices[(i + 1) % 4];
        const v1x = prev.x - curr.x;
        const v1y = prev.y - curr.y;
        const v2x = next.x - curr.x;
        const v2y = next.y - curr.y;
        const l1 = Math.hypot(v1x, v1y);
        const l2 = Math.hypot(v2x, v2y);
        if (l1 < box.diag * 0.14 || l2 < box.diag * 0.14) {
          maxCos = 1;
          break;
        }
        const cosAng = Math.abs((v1x * v2x + v1y * v2y) / (l1 * l2));
        if (cosAng > maxCos) maxCos = cosAng;
      }

      if (maxCos < 0.44) {
        const edgeAngleDeg =
          (Math.abs(Math.atan2(vertices[1].y - vertices[0].y, vertices[1].x - vertices[0].x)) * 180) /
          Math.PI;
        const mod90 = edgeAngleDeg % 90;
        if (mod90 < 16 || mod90 > 74) {
          return {
            stroke: {
              ...stroke,
              shape: 'rect',
              pts: [
                { x: box.minX, y: box.minY },
                { x: box.maxX, y: box.maxY },
              ],
            },
            snappedLabel: 'Rectangle',
          };
        }
        return {
          stroke: {
            ...stroke,
            sharp: true,
            pts: [vertices[0], vertices[1], vertices[2], vertices[3], vertices[0]],
          },
          snappedLabel: 'Rectangle',
        };
      }
    }

    if (vertices.length === 3) {
      const e1 = dist(vertices[0], vertices[1]);
      const e2 = dist(vertices[1], vertices[2]);
      const e3 = dist(vertices[2], vertices[0]);
      if (Math.min(e1, e2, e3) >= box.diag * 0.18) {
        return {
          stroke: {
            ...stroke,
            sharp: true,
            pts: [vertices[0], vertices[1], vertices[2], vertices[0]],
          },
          snappedLabel: 'Triangle',
        };
      }
    }
  }

  return { stroke, snappedLabel: null };
}
