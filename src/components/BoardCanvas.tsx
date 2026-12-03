import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { RenderTask } from 'pdfjs-dist';
import {
  BarChart3,
  Compass,
  Copy,
  FileUp,
  Grid3X3,
  History,
  NotebookPen,
  Ruler,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BoardImage,
  BoardTemplate,
  BoardText,
  BrushType,
  GeometryToolKind,
  PageData,
  PalmSensitivity,
  Point,
  ShapeType,
  Stroke,
  ToolType,
} from '../types/board';
import {
  doesStrokeMatchPolygon,
  drawStrokes,
  drawTemplate,
  getPageContentBounds,
  getStrokeBounds,
  liveSegment,
  pointInPolygon,
  renderPdfViewportToCtx,
} from '../utils/drawing';
import { analyzeAndSnapStroke } from '../utils/smartInk';
import { GeometryOverlay } from './GeometryOverlay';
import { MiniMapRadar } from './MiniMapRadar';

export interface BoardCanvasHandles {
  pdfCanvas: HTMLCanvasElement | null;
  drawCanvas: HTMLCanvasElement | null;
  liveCanvas: HTMLCanvasElement | null;
}

interface BoardCanvasProps {
  page: PageData | null;
  zoom: number;
  autoFit: boolean;
  onZoomChange: (newZoom: number, isAutoFit: boolean) => void;
  onPanChange?: (pageId: string, panX: number, panY: number) => void;
  handedness?: 'left' | 'right';
  onDrawingActiveChange?: (active: boolean) => void;
  tool: ToolType;
  shapeType: ShapeType;
  color: string;
  brushSize: number;
  brushType: BrushType;
  eraserSize: number;
  palmEraseOn: boolean;
  palmSensitivity: PalmSensitivity;
  smartInkOn?: boolean;
  onSmartInkSnap?: (label: string) => void;
  geometryTools: GeometryToolKind[];
  onToggleGeometryTool: (t: GeometryToolKind) => void;
  logoSrc: string;
  academyName?: string;
  splitMode?: boolean;
  hasSavedSession: boolean;
  onResumeSession: () => void;
  onAddBlank: (template: BoardTemplate) => void;
  onTriggerOpenPdf: () => void;
  onPushHistory: (pageId: string) => void;
  onPopHistory: (pageId: string) => void;
  onCommitStroke: (pageId: string, stroke: Stroke) => void;
  onAddTextDirect?: (pageId: string, txt: Omit<BoardText, 'id'>) => void;
  onSnipRegion: (page: PageData, rect: { x: number; y: number; w: number; h: number }) => void;
  onUpdateBoardItems?: (
    pageId: string,
    patch: { strokes?: Stroke[]; images?: BoardImage[]; texts?: BoardText[] },
    recordHistory: boolean
  ) => void;
  onQuickStartMcqPoll?: (durationSec: number) => void;
  onOpenTextModal: (x: number, y: number, existing: BoardText | null) => void;
  onUpdateImage: (pageId: string, imgId: string, patch: Partial<BoardImage>, recordHistory: boolean) => void;
  onDeleteImage: (pageId: string, imgId: string) => void;
  onUpdateTextPos: (pageId: string, txtId: string, x: number, y: number, recordHistory: boolean) => void;
  onDeleteText: (pageId: string, txtId: string) => void;
  onBoardInteraction: () => void;
  canvasRefsHandle?: React.MutableRefObject<BoardCanvasHandles>;
}

interface PointerEntry {
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  pressure: number;
  downAt: number;
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const BoardCanvas: React.FC<BoardCanvasProps> = ({
  page,
  zoom,
  autoFit,
  onZoomChange,
  onPanChange,
  handedness = 'right',
  onDrawingActiveChange,
  tool,
  shapeType,
  color,
  brushSize,
  brushType,
  eraserSize,
  palmEraseOn,
  palmSensitivity,
  smartInkOn = false,
  onSmartInkSnap,
  geometryTools,
  onToggleGeometryTool,
  logoSrc,
  academyName,
  splitMode,
  hasSavedSession,
  onResumeSession,
  onAddBlank,
  onTriggerOpenPdf,
  onPushHistory,
  onPopHistory,
  onCommitStroke,
  onAddTextDirect,
  onSnipRegion,
  onUpdateBoardItems,
  onQuickStartMcqPoll,
  onOpenTextModal,
  onUpdateImage,
  onDeleteImage,
  onUpdateTextPos,
  onDeleteText,
  onBoardInteraction,
  canvasRefsHandle,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const centererRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const eraserCursorRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = React.useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? Math.max(400, window.innerHeight - 58) : 720,
  });

  useEffect(() => {
    if (canvasRefsHandle) {
      canvasRefsHandle.current = {
        pdfCanvas: pdfCanvasRef.current,
        drawCanvas: drawCanvasRef.current,
        liveCanvas: liveCanvasRef.current,
      };
    }
  });

  const isInfinite = !!(page && page.infinite && page.type === 'blank');
  const viewX = isInfinite ? page?.panX || 0 : 0;
  const viewY = isInfinite ? page?.panY || 0 : 0;

  const stateRef = useRef({
    page,
    zoom,
    isInfinite,
    viewX,
    viewY,
    viewportSize,
    tool,
    shapeType,
    color,
    brushSize,
    brushType,
    eraserSize,
    palmEraseOn,
    palmSensitivity,
    smartInkOn,
  });
  stateRef.current = {
    page,
    zoom,
    isInfinite,
    viewX,
    viewY,
    viewportSize,
    tool,
    shapeType,
    color,
    brushSize,
    brushType,
    eraserSize,
    palmEraseOn,
    palmSensitivity,
    smartInkOn,
  };

  const pointersRef = useRef<Map<number, PointerEntry>>(new Map());
  const drawingRef = useRef(false);
  const activePointerRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string>('');
  const curStrokeRef = useRef<Stroke | null>(null);
  const palmStrokeRef = useRef<{ stroke: Stroke; multi: boolean } | null>(null);
  const snipRectRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const lassoPathRef = useRef<Point[] | null>(null);
  const [lassoSel, setLassoSel] = useState<{
    pageId: string;
    strokeIndices: number[];
    imageIds: string[];
    textIds: string[];
    box: { minX: number; minY: number; maxX: number; maxY: number };
  } | null>(null);
  const laserTrailRef = useRef<LaserPoint[]>([]);
  const laserRafRef = useRef<number | null>(null);

  const panRef = useRef<{
    id: number;
    x: number;
    y: number;
    sl: number;
    st: number;
    vx: number;
    vy: number;
  } | null>(null);
  const suppressDrawRef = useRef(false);
  const pdfRenderTaskRef = useRef<RenderTask | null>(null);
  const bgTokenRef = useRef(0);
  const lastTouchGeomRef = useRef<Array<{ x: number; y: number; w: number; h: number; t: number }>>([]);
  const fingerBaselineRef = useRef<{
    dim: number;
    area: number;
    pressure: number;
    pressureCount: number;
    count: number;
  }>({
    dim: 0,
    area: 0,
    pressure: 0,
    pressureCount: 0,
    count: 0,
  });

  const pixelScale = (w: number, h: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return Math.min(dpr, 8192 / Math.max(w, h, 1));
  };

  const onTouchGeomRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      if (!el) return;
      const w = Math.max(120, Math.round(el.clientWidth));
      const h = Math.max(120, Math.round(el.clientHeight));
      setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);

    const recordTouchGeom = (ev: TouchEvent) => {
      const now = performance.now();
      const arr: Array<{ x: number; y: number; w: number; h: number; t: number }> = [];
      for (let i = 0; i < ev.touches.length; i++) {
        const t = ev.touches[i] as Touch & { radiusX?: number; radiusY?: number };
        const rx = typeof t.radiusX === 'number' && t.radiusX > 0 ? t.radiusX * 2 : 0;
        const ry = typeof t.radiusY === 'number' && t.radiusY > 0 ? t.radiusY * 2 : 0;
        arr.push({ x: t.clientX, y: t.clientY, w: rx, h: ry, t: now });
      }
      lastTouchGeomRef.current = arr;
      onTouchGeomRef.current?.();
    };

    el.addEventListener('touchstart', recordTouchGeom, { passive: true });
    el.addEventListener('touchmove', recordTouchGeom, { passive: true });

    return () => {
      ro.disconnect();
      el.removeEventListener('touchstart', recordTouchGeom);
      el.removeEventListener('touchmove', recordTouchGeom);
    };
  }, [page?.id]);

  const showEraser = (cx: number, cy: number, sizePx: number, palm: boolean) => {
    const el = eraserCursorRef.current;
    if (!el) return;
    el.style.display = 'block';
    el.classList.toggle('is-palm', palm);
    el.style.width = `${sizePx}px`;
    el.style.height = `${sizePx}px`;
    el.style.left = `${cx - sizePx / 2}px`;
    el.style.top = `${cy - sizePx / 2}px`;
  };

  const hideEraser = () => {
    const el = eraserCursorRef.current;
    if (!el) return;
    el.style.display = 'none';
    el.classList.remove('is-palm');
  };

  const clearLive = useCallback(() => {
    const lc = liveCanvasRef.current;
    if (!lc) return;
    const ctx = lc.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lc.width, lc.height);
  }, []);

  const getCanvasTransform = (canvas: HTMLCanvasElement) => {
    const { page: p, zoom: z, isInfinite: inf, viewX: vx, viewY: vy, viewportSize: vs } =
      stateRef.current;
    if (!p) return { sx: 1, sy: 1, ox: 0, oy: 0 };
    if (inf) {
      const sx = (canvas.width / Math.max(1, vs.w)) * z;
      const sy = (canvas.height / Math.max(1, vs.h)) * z;
      return { sx, sy, ox: -vx * sx, oy: -vy * sy };
    }
    return { sx: canvas.width / p.boardW, sy: canvas.height / p.boardH, ox: 0, oy: 0 };
  };

  const redrawStrokes = useCallback(() => {
    const p = stateRef.current.page;
    const dc = drawCanvasRef.current;
    if (!p || !dc) return;
    const ctx = dc.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, dc.width, dc.height);
    const { sx, sy, ox, oy } = getCanvasTransform(dc);
    drawStrokes(ctx, p.strokes, sx, sy, ox, oy);
    clearLive();
  }, [clearLive]);

  const renderBackground = useCallback(async () => {
    const { page: p, isInfinite: inf, zoom: z, viewX: vx, viewY: vy, viewportSize: vs } =
      stateRef.current;
    const pc = pdfCanvasRef.current;
    if (!p || !pc) return;
    const ctx = pc.getContext('2d');
    if (!ctx) return;

    const token = ++bgTokenRef.current;
    if (pdfRenderTaskRef.current) {
      try {
        pdfRenderTaskRef.current.cancel();
      } catch {
        // ignore
      }
      pdfRenderTaskRef.current = null;
    }

    const isDarkSurface = p.template === 'black' || (p.type === 'pdf' && !!p.darkPdf);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pc.width, pc.height);
    ctx.fillStyle = isDarkSurface ? '#16181e' : '#ffffff';
    ctx.fillRect(0, 0, pc.width, pc.height);

    if (p.type === 'pdf' && p.pdfDoc && p.pageNum) {
      try {
        const pdfPage = await p.pdfDoc.getPage(p.pageNum);
        if (token !== bgTokenRef.current) return;
        const vp = pdfPage.getViewport({ scale: pc.width / p.boardW });
        await renderPdfViewportToCtx(
          pdfPage,
          ctx,
          pc,
          vp,
          !!p.darkPdf,
          (task) => {
            pdfRenderTaskRef.current = task;
          },
          () => token !== bgTokenRef.current
        );
        pdfRenderTaskRef.current = null;
      } catch (err: unknown) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'RenderingCancelledException'
        ) {
          return;
        }
      }
    } else if (inf) {
      const unit = (pc.width / Math.max(1, vs.w)) * z;
      drawTemplate(ctx, p.template, pc.width, pc.height, unit, vx, vy);
    } else {
      drawTemplate(ctx, p.template, pc.width, pc.height, pc.width / p.boardW);
    }
  }, []);

  const syncCanvasDimensions = useCallback(() => {
    const { page: p, zoom: z, isInfinite: inf, viewportSize: vs } = stateRef.current;
    const pc = pdfCanvasRef.current;
    const dc = drawCanvasRef.current;
    const lc = liveCanvasRef.current;
    const centerer = centererRef.current;
    if (!p || !pc || !dc || !lc || !centerer) return;

    const w = inf ? Math.max(120, vs.w) : Math.max(50, Math.round(p.boardW * z));
    const h = inf ? Math.max(120, vs.h) : Math.max(50, Math.round(p.boardH * z));
    const sc = pixelScale(w, h);
    const pw = Math.max(1, Math.round(w * sc));
    const ph = Math.max(1, Math.round(h * sc));

    [pc, dc, lc].forEach((c) => {
      if (c.width !== pw || c.height !== ph) {
        c.width = pw;
        c.height = ph;
      }
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    });

    centerer.style.width = `${w}px`;
    centerer.style.height = `${h}px`;
  }, []);

  useEffect(() => {
    if (!page) return;
    syncCanvasDimensions();
    renderBackground();
    redrawStrokes();
  }, [
    page?.id,
    page?.type,
    page?.template,
    page?.darkPdf,
    page?.boardW,
    page?.boardH,
    page?.infinite,
    page?.panX,
    page?.panY,
    viewportSize.w,
    viewportSize.h,
    zoom,
    syncCanvasDimensions,
    renderBackground,
    redrawStrokes,
  ]);

  useEffect(() => {
    if (!page) return;
    redrawStrokes();
  }, [page?.id, page?.strokes, redrawStrokes]);

  // Fit on resize if autoFit enabled (only for fixed-aspect PDF/standard boards)
  useEffect(() => {
    if (!page || isInfinite) return;
    let rzTimer: number | null = null;
    const onResize = () => {
      if (rzTimer) clearTimeout(rzTimer);
      rzTimer = window.setTimeout(() => {
        const sc = scrollRef.current;
        const p = stateRef.current.page;
        if (!sc || !p || p.infinite) return;
        if (autoFit) {
          const aw = Math.max(120, sc.clientWidth - 12);
          const ah = Math.max(120, sc.clientHeight - 12);
          const fitted = clamp(Math.min(aw / p.boardW, ah / p.boardH), 0.2, 4);
          onZoomChange(fitted, true);
        }
      }, 150);
    };
    window.addEventListener('resize', onResize);
    return () => {
      if (rzTimer) clearTimeout(rzTimer);
      window.removeEventListener('resize', onResize);
    };
  }, [page, isInfinite, autoFit, onZoomChange]);

  // Refit canvas when 50/50 split board toggles
  useEffect(() => {
    if (!page || !autoFit || isInfinite) return;
    const t = window.setTimeout(() => {
      const sc = scrollRef.current;
      const p = stateRef.current.page;
      if (!sc || !p || p.infinite) return;
      const aw = Math.max(120, sc.clientWidth - 12);
      const ah = Math.max(120, sc.clientHeight - 12);
      const fitted = clamp(Math.min(aw / p.boardW, ah / p.boardH), 0.2, 4);
      onZoomChange(fitted, true);
    }, 40);
    return () => clearTimeout(t);
  }, [splitMode, page?.id, isInfinite, autoFit, onZoomChange]);

  // Clear active lasso selection when switching tools or pages
  useEffect(() => {
    if (tool !== 'lasso' || !page) {
      setLassoSel(null);
      lassoPathRef.current = null;
    } else if (lassoSel && lassoSel.pageId !== page.id) {
      setLassoSel(null);
      lassoPathRef.current = null;
    }
  }, [tool, page?.id, lassoSel]);

  // Clean up any stale pointers & laser loop on blur / unmount
  useEffect(() => {
    const clearAllPointers = () => {
      pointersRef.current.clear();
      panRef.current = null;
      palmStrokeRef.current = null;
      snipRectRef.current = null;
      lassoPathRef.current = null;
      suppressDrawRef.current = false;
      hideEraser();
    };
    window.addEventListener('blur', clearAllPointers);
    return () => {
      window.removeEventListener('blur', clearAllPointers);
      if (laserRafRef.current) cancelAnimationFrame(laserRafRef.current);
    };
  }, []);

  // Laser pointer fade animation loop
  const runLaserLoop = useCallback(() => {
    const lc = liveCanvasRef.current;
    const p = stateRef.current.page;
    if (!lc || !p) {
      laserRafRef.current = null;
      return;
    }
    const ctx = lc.getContext('2d');
    if (!ctx) {
      laserRafRef.current = null;
      return;
    }

    const now = performance.now();
    const LIFE_MS = 1350;
    laserTrailRef.current = laserTrailRef.current.filter((pt) => now - pt.t < LIFE_MS);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lc.width, lc.height);

    const pts = laserTrailRef.current;
    if (!pts.length) {
      laserRafRef.current = null;
      return;
    }

    const { sx, sy, ox, oy } = getCanvasTransform(lc);
    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, ox, oy);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      // Break segments if pointer lifted (>120ms gap)
      if (b.t - a.t > 120) continue;
      const age = (now - b.t) / LIFE_MS;
      const alpha = Math.max(0, 1 - age);
      const width = Math.max(3, (1 - age * 0.65) * 11);

      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = '#ff2a4b';
      ctx.shadowColor = '#ff2a4b';
      ctx.shadowBlur = 18;
      ctx.lineWidth = width * 1.9;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.shadowBlur = 6;
      ctx.lineWidth = width * 0.65;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Glowing tip dot at latest point
    const tip = pts[pts.length - 1];
    const tipAlpha = Math.max(0, 1 - (now - tip.t) / LIFE_MS);
    if (tipAlpha > 0.15) {
      ctx.globalAlpha = tipAlpha;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ff2a4b';
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    laserRafRef.current = requestAnimationFrame(runLaserLoop);
  }, []);

  const drawSnipOverlay = (
    rect: { x1: number; y1: number; x2: number; y2: number },
    accentColor = '#00c4ff'
  ) => {
    const lc = liveCanvasRef.current;
    const p = stateRef.current.page;
    if (!lc || !p) return;
    const ctx = lc.getContext('2d');
    if (!ctx) return;

    const { sx, sy, ox, oy } = getCanvasTransform(lc);
    const x = Math.min(rect.x1, rect.x2) * sx + ox;
    const y = Math.min(rect.y1, rect.y2) * sy + oy;
    const w = Math.abs(rect.x2 - rect.x1) * sx;
    const h = Math.abs(rect.y2 - rect.y1) * sy;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lc.width, lc.height);

    // Dimmed surrounding area
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.fillRect(0, 0, lc.width, lc.height);
    ctx.clearRect(x, y, w, h);

    // Crisp dashed selection border
    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  };

  const drawLassoOverlay = (pts: Point[]) => {
    const lc = liveCanvasRef.current;
    const p = stateRef.current.page;
    if (!lc || !p || pts.length < 2) return;
    const ctx = lc.getContext('2d');
    if (!ctx) return;

    const { sx, sy, ox, oy } = getCanvasTransform(lc);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lc.width, lc.height);

    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, ox, oy);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 196, 255, 0.1)';
    ctx.fill();
    ctx.strokeStyle = '#00c4ff';
    ctx.lineWidth = Math.max(2, 2.5 / Math.max(0.25, stateRef.current.zoom));
    ctx.setLineDash([8 / Math.max(0.25, stateRef.current.zoom), 6 / Math.max(0.25, stateRef.current.zoom)]);
    ctx.stroke();
    ctx.restore();
  };

  const clientToLogical = (cx: number, cy: number): Point => {
    const dc = drawCanvasRef.current;
    if (!dc) return { x: 0, y: 0 };
    const r = dc.getBoundingClientRect();
    const { zoom: z, isInfinite: inf, viewX: vx, viewY: vy } = stateRef.current;
    return {
      x: (inf ? vx : 0) + (cx - r.left) / z,
      y: (inf ? vy : 0) + (cy - r.top) / z,
    };
  };

  const getTouchPoints = (): PointerEntry[] => {
    const arr: PointerEntry[] = [];
    pointersRef.current.forEach((v) => {
      if (v.type === 'touch') arr.push(v);
    });
    return arr;
  };

  const resolveTouchDims = (e: React.PointerEvent<HTMLDivElement>) => {
    let w = e.width || 1;
    let h = e.height || 1;
    const now = performance.now();
    let bestDist = 42;
    for (const tg of lastTouchGeomRef.current) {
      if (now - tg.t > 140) continue;
      const d = Math.hypot(tg.x - e.clientX, tg.y - e.clientY);
      if (d < bestDist) {
        bestDist = d;
        if (tg.w > w) w = tg.w;
        if (tg.h > h) h = tg.h;
      }
    }
    return { w, h };
  };

  const getTouchMetrics = () => {
    const ps = getTouchPoints();
    if (!ps.length) return { x: 0, y: 0, n: 0, span: 0 };
    let x = 0;
    let y = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxDim = 0;
    for (const p of ps) {
      x += p.x;
      y += p.y;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      maxDim = Math.max(maxDim, p.w || 1, p.h || 1);
    }
    const clusterSpan = ps.length >= 2 ? Math.hypot(maxX - minX, maxY - minY) + maxDim : maxDim;
    return { x: x / ps.length, y: y / ps.length, n: ps.length, span: clusterSpan };
  };

  const isPalmDetected = (pts: PointerEntry[]): boolean => {
    const { palmEraseOn: on, palmSensitivity: sens } = stateRef.current;
    if (!on || pts.length === 0) return false;
    // 2+ touches or single flat/high-pressure palm erases directly
    if (pts.length >= 2) return true;
    if (sens === 'threePlus') return false;

    const pt = pts[0];
    const w = pt.w || 1;
    const h = pt.h || 1;
    const maxDim = Math.max(w, h);
    const area = w * h;
    const base = fingerBaselineRef.current;

    const highAdaptivePressure =
      base.pressureCount >= 2 &&
      base.pressure > 0.05 &&
      base.pressure < 0.62 &&
      pt.pressure >= Math.max(0.62, base.pressure * 1.28);

    if (sens === 'wide') {
      return area >= 130 || maxDim >= 13 || highAdaptivePressure;
    }

    // Balanced ('auto'): easy, natural single-palm detection + adaptive finger baseline
    const adaptiveDim =
      base.count >= 2 && base.dim > 2 ? Math.max(16, base.dim * 1.38) : 17;
    const adaptiveArea =
      base.count >= 2 && base.area > 4 ? Math.max(185, base.area * 1.7) : 200;
    return area >= adaptiveArea || maxDim >= adaptiveDim || highAdaptivePressure;
  };

  const cancelCurrentStroke = (popHistoryEntry: boolean) => {
    const p = stateRef.current.page;
    if (!curStrokeRef.current) return;
    curStrokeRef.current = null;
    drawingRef.current = false;
    onDrawingActiveChange?.(false);
    activePointerRef.current = null;
    activePointerTypeRef.current = '';
    clearLive();
    redrawStrokes();
    if (popHistoryEntry && p) {
      onPopHistory(p.id);
    }
  };

  const startPalmErase = () => {
    if (palmStrokeRef.current) return;
    const p = stateRef.current.page;
    if (!p) return;

    panRef.current = null;
    snipRectRef.current = null;
    cancelCurrentStroke(true);

    onPushHistory(p.id);
    const c = getTouchMetrics();
    const z = stateRef.current.zoom;
    const minLogical = 68 / clamp(z, 0.5, 2.2);
    const spanLogical = c.span > 20 ? (c.span * 0.85) / Math.max(0.2, z) : 0;
    const w = clamp(Math.max(stateRef.current.eraserSize * 1.35, minLogical, spanLogical), 60, 150);
    const stroke: Stroke = {
      color: stateRef.current.color,
      width: w,
      erase: true,
      brush: 'normal',
      pts: [clientToLogical(c.x, c.y)],
    };
    palmStrokeRef.current = { stroke, multi: c.n >= 2 };
    suppressDrawRef.current = true;
    onDrawingActiveChange?.(true);
    showEraser(c.x, c.y, w * z, true);

    const dc = drawCanvasRef.current;
    if (dc) {
      const ctx = dc.getContext('2d');
      const { sx, sy, ox, oy } = getCanvasTransform(dc);
      if (ctx) liveSegment(ctx, stroke, sx, sy, undefined, ox, oy);
    }
  };

  onTouchGeomRef.current = () => {
    if (
      palmStrokeRef.current ||
      (drawingRef.current && activePointerTypeRef.current === 'pen') ||
      pointersRef.current.size === 0
    ) {
      return;
    }
    const now = performance.now();
    let updated = false;
    pointersRef.current.forEach((ptr) => {
      if (ptr.type !== 'touch') return;
      for (const tg of lastTouchGeomRef.current) {
        if (now - tg.t > 140) continue;
        if (Math.hypot(tg.x - ptr.x, tg.y - ptr.y) < 42) {
          if (tg.w > ptr.w) {
            ptr.w = tg.w;
            updated = true;
          }
          if (tg.h > ptr.h) {
            ptr.h = tg.h;
            updated = true;
          }
        }
      }
    });
    if (updated && isPalmDetected(getTouchPoints())) {
      startPalmErase();
    }
  };

  const applyZoomAnchored = (nz: number, anchor?: Point) => {
    const sc = scrollRef.current;
    const { page: p, zoom: oldZ, isInfinite: inf, viewX: vx, viewY: vy } = stateRef.current;
    if (!sc || !p) return;
    const clamped = clamp(nz, 0.2, 4);
    if (Math.abs(clamped - oldZ) < 0.001) return;

    const rect = sc.getBoundingClientRect();
    const ax = anchor ? anchor.x - rect.left : rect.width / 2;
    const ay = anchor ? anchor.y - rect.top : rect.height / 2;

    if (inf) {
      const worldX = vx + ax / oldZ;
      const worldY = vy + ay / oldZ;
      onZoomChange(clamped, false);
      onPanChange?.(p.id, worldX - ax / clamped, worldY - ay / clamped);
      return;
    }

    const bx = (sc.scrollLeft + ax) / oldZ;
    const by = (sc.scrollTop + ay) / oldZ;

    onZoomChange(clamped, false);
    requestAnimationFrame(() => {
      sc.scrollLeft = bx * clamped - ax;
      sc.scrollTop = by * clamped - ay;
    });
  };

  const drawShapePreview = (stroke: Stroke) => {
    const p = stateRef.current.page;
    const lc = liveCanvasRef.current;
    if (!p || !lc) return;
    const ctx = lc.getContext('2d');
    if (!ctx) return;
    clearLive();
    const { sx, sy, ox, oy } = getCanvasTransform(lc);
    drawStrokes(ctx, [stroke], sx, sy, ox, oy);
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = stateRef.current.page;
    if (!p) return;
    onBoardInteraction();

    const target = e.target as HTMLElement;
    const isItemControl = !!target.closest(
      '.item-del, .resize-handle, .img-item.selected, .text-item.interactive'
    );

    if (e.pointerType === 'touch') {
      const { w, h } = resolveTouchDims(e);
      pointersRef.current.set(e.pointerId, {
        type: e.pointerType,
        x: e.clientX,
        y: e.clientY,
        w,
        h,
        pressure: e.pressure || 0,
        downAt: performance.now(),
      });

      if (drawingRef.current && activePointerTypeRef.current === 'pen') {
        return;
      }

      if (palmStrokeRef.current) {
        e.preventDefault();
        return;
      }

      const touchPts = getTouchPoints();
      if (isPalmDetected(touchPts)) {
        e.preventDefault();
        startPalmErase();
        return;
      }

      if (touchPts.length >= 2) {
        e.preventDefault();
        cancelCurrentStroke(true);
        suppressDrawRef.current = true;
        return;
      }
    }

    if (e.pointerType === 'mouse' && e.button === 1 && scrollRef.current) {
      e.preventDefault();
      panRef.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        sl: scrollRef.current.scrollLeft,
        st: scrollRef.current.scrollTop,
        vx: stateRef.current.viewX,
        vy: stateRef.current.viewY,
      };
      return;
    }

    if (isItemControl) return;
    if (suppressDrawRef.current) return;

    const currentTool = stateRef.current.tool;

    if (currentTool === 'pan' && scrollRef.current) {
      e.preventDefault();
      panRef.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        sl: scrollRef.current.scrollLeft,
        st: scrollRef.current.scrollTop,
        vx: stateRef.current.viewX,
        vy: stateRef.current.viewY,
      };
      return;
    }

    if (currentTool === 'text') {
      if (target === drawCanvasRef.current || target === centererRef.current || target.id === 'textLayer') {
        e.preventDefault();
        const pos = clientToLogical(e.clientX, e.clientY);
        onOpenTextModal(pos.x, pos.y, null);
      }
      return;
    }

    if (currentTool === 'select') return;
    if (
      currentTool !== 'pen' &&
      currentTool !== 'eraser' &&
      currentTool !== 'shape' &&
      currentTool !== 'laser' &&
      currentTool !== 'snip' &&
      currentTool !== 'lasso'
    ) {
      return;
    }
    if (activePointerRef.current !== null) return;
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (target !== drawCanvasRef.current) return;

    e.preventDefault();
    activePointerRef.current = e.pointerId;
    activePointerTypeRef.current = e.pointerType;
    try {
      drawCanvasRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    drawingRef.current = true;
    onDrawingActiveChange?.(true);
    const pos = clientToLogical(e.clientX, e.clientY);

    if (currentTool === 'laser') {
      laserTrailRef.current.push({ x: pos.x, y: pos.y, t: performance.now() });
      if (!laserRafRef.current) laserRafRef.current = requestAnimationFrame(runLaserLoop);
      return;
    }

    if (currentTool === 'lasso') {
      setLassoSel(null);
      lassoPathRef.current = [pos];
      clearLive();
      return;
    }

    if (currentTool === 'snip') {
      snipRectRef.current = { x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y };
      drawSnipOverlay(snipRectRef.current, '#00c4ff');
      return;
    }

    onPushHistory(p.id);

    if (currentTool === 'shape') {
      const stroke: Stroke = {
        shape: stateRef.current.shapeType,
        color: stateRef.current.color,
        width: stateRef.current.brushSize,
        erase: false,
        brush: stateRef.current.brushType,
        pts: [pos, { x: pos.x, y: pos.y }],
      };
      curStrokeRef.current = stroke;
      drawShapePreview(stroke);
    } else {
      const isErase = currentTool === 'eraser';
      const stroke: Stroke = {
        color: stateRef.current.color,
        width: isErase ? stateRef.current.eraserSize : stateRef.current.brushSize,
        erase: isErase,
        brush: isErase ? 'normal' : stateRef.current.brushType,
        pts: [pos],
      };
      curStrokeRef.current = stroke;
      const dc = drawCanvasRef.current;
      const lc = liveCanvasRef.current;
      if (dc) {
        const ctx = dc.getContext('2d');
        const lctx = lc?.getContext('2d') || undefined;
        const { sx, sy, ox, oy } = getCanvasTransform(dc);
        if (ctx) liveSegment(ctx, stroke, sx, sy, lctx, ox, oy);
      }
      if (isErase) {
        showEraser(e.clientX, e.clientY, stateRef.current.eraserSize * stateRef.current.zoom, false);
      }
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = stateRef.current.page;
    if (!p) return;

    if (e.pointerType === 'touch' && pointersRef.current.has(e.pointerId)) {
      const prev = pointersRef.current.get(e.pointerId)!;
      const { w, h } = resolveTouchDims(e);
      pointersRef.current.set(e.pointerId, {
        ...prev,
        x: e.clientX,
        y: e.clientY,
        w: Math.max(w, prev.w > 2 ? prev.w * 0.9 : 1),
        h: Math.max(h, prev.h > 2 ? prev.h * 0.9 : 1),
        pressure: Math.max(e.pressure || 0, prev.pressure * 0.92),
      });

      if (!palmStrokeRef.current && !(drawingRef.current && activePointerTypeRef.current === 'pen')) {
        const pts = getTouchPoints();
        if (isPalmDetected(pts)) {
          e.preventDefault();
          startPalmErase();
          return;
        }
      }
    }

    if (palmStrokeRef.current && e.pointerType === 'touch') {
      const c = getTouchMetrics();
      if (c.n >= 1) {
        const pos = clientToLogical(c.x, c.y);
        const stroke = palmStrokeRef.current.stroke;
        const last = stroke.pts[stroke.pts.length - 1];
        if (Math.hypot(pos.x - last.x, pos.y - last.y) > 0.5) {
          stroke.pts.push(pos);
          const dc = drawCanvasRef.current;
          if (dc) {
            const ctx = dc.getContext('2d');
            const { sx, sy, ox, oy } = getCanvasTransform(dc);
            if (ctx) liveSegment(ctx, stroke, sx, sy, undefined, ox, oy);
          }
        }
        showEraser(c.x, c.y, stroke.width * stateRef.current.zoom, true);
      }
      e.preventDefault();
      return;
    }

    if (panRef.current && e.pointerId === panRef.current.id && scrollRef.current) {
      if (stateRef.current.isInfinite) {
        const z = stateRef.current.zoom;
        onPanChange?.(
          p.id,
          panRef.current.vx - (e.clientX - panRef.current.x) / z,
          panRef.current.vy - (e.clientY - panRef.current.y) / z
        );
      } else {
        scrollRef.current.scrollLeft = panRef.current.sl - (e.clientX - panRef.current.x);
        scrollRef.current.scrollTop = panRef.current.st - (e.clientY - panRef.current.y);
      }
      return;
    }

    if (drawingRef.current && e.pointerId === activePointerRef.current) {
      const pos = clientToLogical(e.clientX, e.clientY);

      if (stateRef.current.tool === 'laser') {
        laserTrailRef.current.push({ x: pos.x, y: pos.y, t: performance.now() });
        if (!laserRafRef.current) laserRafRef.current = requestAnimationFrame(runLaserLoop);
        return;
      }

      if (stateRef.current.tool === 'lasso' && lassoPathRef.current) {
        const last = lassoPathRef.current[lassoPathRef.current.length - 1];
        if (!last || Math.hypot(pos.x - last.x, pos.y - last.y) >= 4) {
          lassoPathRef.current.push(pos);
          drawLassoOverlay(lassoPathRef.current);
        }
        return;
      }

      if (stateRef.current.tool === 'snip' && snipRectRef.current) {
        snipRectRef.current.x2 = pos.x;
        snipRectRef.current.y2 = pos.y;
        drawSnipOverlay(snipRectRef.current, '#00c4ff');
        return;
      }

      if (curStrokeRef.current) {
        const stroke = curStrokeRef.current;
        if (stroke.shape) {
          stroke.pts[1] = pos;
          drawShapePreview(stroke);
        } else {
          const last = stroke.pts[stroke.pts.length - 1];
          if (Math.hypot(pos.x - last.x, pos.y - last.y) < 0.6) return;
          stroke.pts.push(pos);
          const dc = drawCanvasRef.current;
          const lc = liveCanvasRef.current;
          if (dc) {
            const ctx = dc.getContext('2d');
            const lctx = lc?.getContext('2d') || undefined;
            const { sx, sy, ox, oy } = getCanvasTransform(dc);
            if (ctx) liveSegment(ctx, stroke, sx, sy, lctx, ox, oy);
          }
          if (stroke.erase) {
            showEraser(e.clientX, e.clientY, stroke.width * stateRef.current.zoom, false);
          }
        }
        return;
      }
    }

    if (stateRef.current.tool === 'eraser' && !palmStrokeRef.current) {
      showEraser(e.clientX, e.clientY, stateRef.current.eraserSize * stateRef.current.zoom, false);
    } else if (!palmStrokeRef.current) {
      hideEraser();
    }
  };

  const handleViewportPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = stateRef.current.page;
    const endedPtr = pointersRef.current.get(e.pointerId);
    pointersRef.current.delete(e.pointerId);
    const remainingTouches = getTouchPoints().length;

    if (palmStrokeRef.current) {
      if (remainingTouches === 0) {
        const finished = palmStrokeRef.current.stroke;
        palmStrokeRef.current = null;
        hideEraser();
        onDrawingActiveChange?.(false);
        if (p) onCommitStroke(p.id, finished);
        suppressDrawRef.current = false;
      }
      return;
    }

    if (panRef.current && e.pointerId === panRef.current.id) {
      panRef.current = null;
      return;
    }

    if (!drawingRef.current || e.pointerId !== activePointerRef.current) {
      if (remainingTouches === 0) suppressDrawRef.current = false;
      return;
    }

    drawingRef.current = false;
    onDrawingActiveChange?.(false);
    activePointerRef.current = null;
    activePointerTypeRef.current = '';
    try {
      drawCanvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (stateRef.current.tool === 'laser') {
      if (remainingTouches === 0) suppressDrawRef.current = false;
      return;
    }

    if (stateRef.current.tool === 'lasso' && lassoPathRef.current && p) {
      const poly = lassoPathRef.current;
      lassoPathRef.current = null;
      clearLive();
      if (poly.length >= 4) {
        const strokeIndices: number[] = [];
        const imageIds: string[] = [];
        const textIds: string[] = [];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        p.strokes.forEach((s, idx) => {
          if (doesStrokeMatchPolygon(s, poly)) {
            strokeIndices.push(idx);
            const sb = getStrokeBounds(s);
            if (sb) {
              minX = Math.min(minX, sb.minX);
              minY = Math.min(minY, sb.minY);
              maxX = Math.max(maxX, sb.maxX);
              maxY = Math.max(maxY, sb.maxY);
            }
          }
        });

        p.images.forEach((im) => {
          const cx = im.x + im.w / 2;
          const cy = im.y + im.h / 2;
          if (
            pointInPolygon({ x: cx, y: cy }, poly) ||
            pointInPolygon({ x: im.x + 8, y: im.y + 8 }, poly) ||
            pointInPolygon({ x: im.x + im.w - 8, y: im.y + im.h - 8 }, poly)
          ) {
            imageIds.push(im.id);
            minX = Math.min(minX, im.x);
            minY = Math.min(minY, im.y);
            maxX = Math.max(maxX, im.x + im.w);
            maxY = Math.max(maxY, im.y + im.h);
          }
        });

        p.texts.forEach((t) => {
          const tw = Math.max(80, Math.min(600, t.text.length * t.size * 0.58));
          const th = Math.max(t.size * 1.3, t.text.split('\n').length * t.size * 1.25);
          if (
            pointInPolygon({ x: t.x + tw / 2, y: t.y + th / 2 }, poly) ||
            pointInPolygon({ x: t.x + 8, y: t.y + 8 }, poly)
          ) {
            textIds.push(t.id);
            minX = Math.min(minX, t.x);
            minY = Math.min(minY, t.y);
            maxX = Math.max(maxX, t.x + tw);
            maxY = Math.max(maxY, t.y + th);
          }
        });

        if (strokeIndices.length || imageIds.length || textIds.length) {
          setLassoSel({
            pageId: p.id,
            strokeIndices,
            imageIds,
            textIds,
            box: {
              minX: minX - 10,
              minY: minY - 10,
              maxX: maxX + 10,
              maxY: maxY + 10,
            },
          });
        }
      }
      if (remainingTouches === 0) suppressDrawRef.current = false;
      return;
    }

    if (stateRef.current.tool === 'snip' && snipRectRef.current && p) {
      const r = snipRectRef.current;
      snipRectRef.current = null;
      clearLive();
      const x = stateRef.current.isInfinite ? Math.min(r.x1, r.x2) : clamp(Math.min(r.x1, r.x2), 0, p.boardW);
      const y = stateRef.current.isInfinite ? Math.min(r.y1, r.y2) : clamp(Math.min(r.y1, r.y2), 0, p.boardH);
      const w = stateRef.current.isInfinite ? Math.abs(r.x2 - r.x1) : Math.min(p.boardW - x, Math.abs(r.x2 - r.x1));
      const h = stateRef.current.isInfinite ? Math.abs(r.y2 - r.y1) : Math.min(p.boardH - y, Math.abs(r.y2 - r.y1));
      if (w >= 24 && h >= 24) {
        onSnipRegion(p, { x, y, w, h });
      }
      if (remainingTouches === 0) suppressDrawRef.current = false;
      return;
    }

    if (curStrokeRef.current && p) {
      let stroke = curStrokeRef.current;
      let keep = true;
      if (stroke.shape) {
        const a = stroke.pts[0];
        const b = stroke.pts[1] || a;
        if (Math.hypot(b.x - a.x, b.y - a.y) < 3) keep = false;
      } else if (!stroke.erase && stateRef.current.smartInkOn) {
        const res = analyzeAndSnapStroke(stroke);
        stroke = res.stroke;
        if (res.snappedLabel) {
          onSmartInkSnap?.(res.snappedLabel);
        }
      }
      curStrokeRef.current = null;
      clearLive();
      if (keep) {
        if (e.pointerType === 'touch' && !stroke.erase && endedPtr) {
          const b = fingerBaselineRef.current;
          if (endedPtr.w > 2 && endedPtr.h > 2) {
            const d = Math.max(endedPtr.w, endedPtr.h);
            const ar = endedPtr.w * endedPtr.h;
            if (d < 16 && ar < 185) {
              const n = Math.min(8, b.count + 1);
              b.dim = b.count === 0 ? d : (b.dim * (n - 1) + d) / n;
              b.area = b.count === 0 ? ar : (b.area * (n - 1) + ar) / n;
              b.count = n;
            }
          }
          if (endedPtr.pressure > 0.05 && endedPtr.pressure < 0.72) {
            const pn = Math.min(8, b.pressureCount + 1);
            b.pressure =
              b.pressureCount === 0
                ? endedPtr.pressure
                : (b.pressure * (pn - 1) + endedPtr.pressure) / pn;
            b.pressureCount = pn;
          }
        }
        onCommitStroke(p.id, stroke);
      } else {
        onPopHistory(p.id);
        redrawStrokes();
      }
    }

    hideEraser();
    if (remainingTouches === 0) suppressDrawRef.current = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      applyZoomAnchored(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), { x: e.clientX, y: e.clientY });
      return;
    }
    if (isInfinite && page) {
      e.preventDefault();
      onPanChange?.(page.id, viewX + e.deltaX / zoom, viewY + e.deltaY / zoom);
    }
  };

  const startImageDrag = (e: React.PointerEvent, im: BoardImage) => {
    if (!page || tool !== 'select') return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = im.x;
    const oy = im.y;
    let moved = false;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      if (!moved && Math.hypot(dx, dy) < 1.5) return;
      if (!moved) {
        moved = true;
        onUpdateImage(page.id, im.id, { x: ox + dx, y: oy + dy }, true);
      } else {
        onUpdateImage(page.id, im.id, { x: ox + dx, y: oy + dy }, false);
      }
    };
    const up = () => {
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const startImageResize = (
    e: React.PointerEvent,
    im: BoardImage,
    pos: 'tl' | 'tr' | 'bl' | 'br'
  ) => {
    if (!page || tool !== 'select') return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const s0 = { x: im.x, y: im.y, w: im.w, h: im.h };
    let resized = false;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      if (!resized && Math.hypot(dx, dy) < 1.5) return;
      let nx = s0.x;
      let ny = s0.y;
      let nw = s0.w;
      let nh = s0.h;
      if (pos.includes('r')) nw = Math.max(36, s0.w + dx);
      if (pos.includes('l')) {
        nw = Math.max(36, s0.w - dx);
        nx = s0.x + (s0.w - nw);
      }
      if (pos.includes('b')) nh = Math.max(36, s0.h + dy);
      if (pos.includes('t')) {
        nh = Math.max(36, s0.h - dy);
        ny = s0.y + (s0.h - nh);
      }
      if (!resized) {
        resized = true;
        onUpdateImage(page.id, im.id, { x: nx, y: ny, w: nw, h: nh }, true);
      } else {
        onUpdateImage(page.id, im.id, { x: nx, y: ny, w: nw, h: nh }, false);
      }
    };
    const up = () => {
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const startTextDrag = (e: React.PointerEvent, t: BoardText) => {
    if (!page) return;
    if (tool === 'text') {
      e.stopPropagation();
      e.preventDefault();
      onOpenTextModal(t.x, t.y, t);
      return;
    }
    if (tool !== 'select') return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = t.x;
    const oy = t.y;
    let moved = false;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      if (!moved && Math.hypot(dx, dy) < 1.5) return;
      if (!moved) {
        moved = true;
        onUpdateTextPos(page.id, t.id, ox + dx, oy + dy, true);
      } else {
        onUpdateTextPos(page.id, t.id, ox + dx, oy + dy, false);
      }
    };
    const up = () => {
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const startLassoMove = (e: React.PointerEvent) => {
    if (!page || !lassoSel || !onUpdateBoardItems) return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const origBox = { ...lassoSel.box };
    const strokeSet = new Set(lassoSel.strokeIndices);
    const imgSet = new Set(lassoSel.imageIds);
    const txtSet = new Set(lassoSel.textIds);
    const origStrokes = page.strokes.map((s) => ({ ...s, pts: s.pts.map((pt) => ({ ...pt })) }));
    const origImages = page.images.map((im) => ({ ...im }));
    const origTexts = page.texts.map((t) => ({ ...t }));
    let moved = false;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      if (!moved && Math.hypot(dx, dy) < 1.5) return;
      if (!moved) {
        moved = true;
        onPushHistory(page.id);
      }
      const nextStrokes = origStrokes.map((s, idx) =>
        strokeSet.has(idx) ? { ...s, pts: s.pts.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })) } : s
      );
      const nextImages = origImages.map((im) =>
        imgSet.has(im.id) ? { ...im, x: im.x + dx, y: im.y + dy } : im
      );
      const nextTexts = origTexts.map((t) =>
        txtSet.has(t.id) ? { ...t, x: t.x + dx, y: t.y + dy } : t
      );
      onUpdateBoardItems(page.id, { strokes: nextStrokes, images: nextImages, texts: nextTexts }, false);
      setLassoSel((prev) =>
        prev
          ? {
              ...prev,
              box: {
                minX: origBox.minX + dx,
                minY: origBox.minY + dy,
                maxX: origBox.maxX + dx,
                maxY: origBox.maxY + dy,
              },
            }
          : null
      );
    };
    const up = () => {
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const startLassoResize = (e: React.PointerEvent, corner: 'tl' | 'tr' | 'bl' | 'br') => {
    if (!page || !lassoSel || !onUpdateBoardItems) return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const origBox = { ...lassoSel.box };
    const ow = Math.max(24, origBox.maxX - origBox.minX);
    const oh = Math.max(24, origBox.maxY - origBox.minY);
    const ax = corner === 'tl' || corner === 'bl' ? origBox.maxX : origBox.minX;
    const ay = corner === 'tl' || corner === 'tr' ? origBox.maxY : origBox.minY;
    const strokeSet = new Set(lassoSel.strokeIndices);
    const imgSet = new Set(lassoSel.imageIds);
    const txtSet = new Set(lassoSel.textIds);
    const origStrokes = page.strokes.map((s) => ({ ...s, pts: s.pts.map((pt) => ({ ...pt })) }));
    const origImages = page.images.map((im) => ({ ...im }));
    const origTexts = page.texts.map((t) => ({ ...t }));
    let resized = false;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      if (!resized && Math.hypot(dx, dy) < 1.5) return;
      if (!resized) {
        resized = true;
        onPushHistory(page.id);
      }
      const rawW = corner === 'tl' || corner === 'bl' ? ow - dx : ow + dx;
      const rawH = corner === 'tl' || corner === 'tr' ? oh - dy : oh + dy;
      const scaleX = clamp(rawW / ow, 0.25, 4);
      const scaleY = clamp(rawH / oh, 0.25, 4);
      const avgScale = (scaleX + scaleY) / 2;

      const nextStrokes = origStrokes.map((s, idx) =>
        strokeSet.has(idx)
          ? {
              ...s,
              width: clamp(s.width * avgScale, 1, 60),
              pts: s.pts.map((pt) => ({
                x: ax + (pt.x - ax) * scaleX,
                y: ay + (pt.y - ay) * scaleY,
              })),
            }
          : s
      );
      const nextImages = origImages.map((im) =>
        imgSet.has(im.id)
          ? {
              ...im,
              x: ax + (im.x - ax) * scaleX,
              y: ay + (im.y - ay) * scaleY,
              w: Math.max(24, im.w * scaleX),
              h: Math.max(24, im.h * scaleY),
            }
          : im
      );
      const nextTexts = origTexts.map((t) =>
        txtSet.has(t.id)
          ? {
              ...t,
              x: ax + (t.x - ax) * scaleX,
              y: ay + (t.y - ay) * scaleY,
              size: clamp(Math.round(t.size * avgScale), 12, 120),
            }
          : t
      );
      onUpdateBoardItems(page.id, { strokes: nextStrokes, images: nextImages, texts: nextTexts }, false);
      const nMinX = corner === 'tl' || corner === 'bl' ? ax - ow * scaleX : ax;
      const nMaxX = corner === 'tl' || corner === 'bl' ? ax : ax + ow * scaleX;
      const nMinY = corner === 'tl' || corner === 'tr' ? ay - oh * scaleY : ay;
      const nMaxY = corner === 'tl' || corner === 'tr' ? ay : ay + oh * scaleY;
      setLassoSel((prev) =>
        prev ? { ...prev, box: { minX: nMinX, minY: nMinY, maxX: nMaxX, maxY: nMaxY } } : null
      );
    };
    const up = () => {
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const duplicateLassoSelection = () => {
    if (!page || !lassoSel || !onUpdateBoardItems) return;
    const shift = 28;
    const strokeSet = new Set(lassoSel.strokeIndices);
    const imgSet = new Set(lassoSel.imageIds);
    const txtSet = new Set(lassoSel.textIds);

    const extraStrokes: Stroke[] = [];
    const newStrokeIndices: number[] = [];
    page.strokes.forEach((s, idx) => {
      if (strokeSet.has(idx)) {
        newStrokeIndices.push(page.strokes.length + extraStrokes.length);
        extraStrokes.push({
          ...s,
          pts: s.pts.map((pt) => ({ x: pt.x + shift, y: pt.y + shift })),
        });
      }
    });

    const newImageIds: string[] = [];
    const extraImages: BoardImage[] = [];
    page.images.forEach((im) => {
      if (imgSet.has(im.id)) {
        const nid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        newImageIds.push(nid);
        extraImages.push({ ...im, id: nid, x: im.x + shift, y: im.y + shift });
      }
    });

    const newTextIds: string[] = [];
    const extraTexts: BoardText[] = [];
    page.texts.forEach((t) => {
      if (txtSet.has(t.id)) {
        const nid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        newTextIds.push(nid);
        extraTexts.push({ ...t, id: nid, x: t.x + shift, y: t.y + shift });
      }
    });

    onUpdateBoardItems(
      page.id,
      {
        strokes: [...page.strokes, ...extraStrokes],
        images: [...page.images, ...extraImages],
        texts: [...page.texts, ...extraTexts],
      },
      true
    );
    setLassoSel({
      pageId: page.id,
      strokeIndices: newStrokeIndices,
      imageIds: newImageIds,
      textIds: newTextIds,
      box: {
        minX: lassoSel.box.minX + shift,
        minY: lassoSel.box.minY + shift,
        maxX: lassoSel.box.maxX + shift,
        maxY: lassoSel.box.maxY + shift,
      },
    });
  };

  const recolorLassoSelection = (newColor: string) => {
    if (!page || !lassoSel || !onUpdateBoardItems) return;
    const strokeSet = new Set(lassoSel.strokeIndices);
    const txtSet = new Set(lassoSel.textIds);
    onUpdateBoardItems(
      page.id,
      {
        strokes: page.strokes.map((s, idx) => (strokeSet.has(idx) ? { ...s, color: newColor } : s)),
        texts: page.texts.map((t) => (txtSet.has(t.id) ? { ...t, color: newColor } : t)),
      },
      true
    );
  };

  const deleteLassoSelection = () => {
    if (!page || !lassoSel || !onUpdateBoardItems) return;
    const strokeSet = new Set(lassoSel.strokeIndices);
    const imgSet = new Set(lassoSel.imageIds);
    const txtSet = new Set(lassoSel.textIds);
    onUpdateBoardItems(
      page.id,
      {
        strokes: page.strokes.filter((_, idx) => !strokeSet.has(idx)),
        images: page.images.filter((im) => !imgSet.has(im.id)),
        texts: page.texts.filter((t) => !txtSet.has(t.id)),
      },
      true
    );
    setLassoSel(null);
  };

  if (!page) {
    return (
      <main className="flex-1 relative bg-[#0e1219] flex items-center justify-center p-6 overflow-y-auto">
        <div className="max-w-3xl w-full flex flex-col items-center text-center gap-7">
          {logoSrc && (
            <div
              className={`rounded-2xl shadow-2xl shadow-black/50 max-w-[240px] ${
                logoSrc === '/academy-logo.png'
                  ? 'bg-[#0b0e14] border border-[#24324a] p-2'
                  : 'bg-white p-3.5'
              }`}
            >
              <img src={logoSrc} alt="Academy logo" className="max-h-28 w-auto object-contain mx-auto rounded-xl" />
            </div>
          )}

          <div className="space-y-2">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              {academyName || 'Aaj to Kal Academy'}
            </h2>
            <p className="text-sm sm:text-base text-[#8c97ab]">
              Choose a classroom board or open a PDF presentation to start teaching
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 w-full">
            <button
              type="button"
              onClick={onTriggerOpenPdf}
              className="h-24 rounded-2xl bg-[#151c28] hover:bg-[#1b2434] border border-[#263145] hover:border-[#00c4ff] flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <FileUp className="w-6 h-6 text-[#00c4ff]" />
              <span className="text-sm font-bold text-[#eef2f7]">Open PDF</span>
            </button>

            <button
              type="button"
              onClick={() => onAddBlank('black')}
              className="h-24 rounded-2xl bg-[#151c28] hover:bg-[#1b2434] border border-[#263145] hover:border-[#00c4ff] flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Square className="w-6 h-6 fill-[#1e2430] text-[#94a3b8]" />
              <span className="text-sm font-bold text-[#eef2f7]">Black Board</span>
            </button>

            <button
              type="button"
              onClick={() => onAddBlank('white')}
              className="h-24 rounded-2xl bg-[#151c28] hover:bg-[#1b2434] border border-[#263145] hover:border-[#00c4ff] flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Square className="w-6 h-6 fill-white text-slate-300" />
              <span className="text-sm font-bold text-[#eef2f7]">White Board</span>
            </button>

            <button
              type="button"
              onClick={() => onAddBlank('graph')}
              className="h-24 rounded-2xl bg-[#151c28] hover:bg-[#1b2434] border border-[#263145] hover:border-[#00c4ff] flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Grid3X3 className="w-6 h-6 text-[#10d47a]" />
              <span className="text-sm font-bold text-[#eef2f7]">Graph Grid</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onAddBlank('ruled')}
              className="h-12 px-5 rounded-xl bg-[#151c28] hover:bg-[#1b2434] border border-[#263145] text-sm font-semibold text-[#cbd5e1] flex items-center gap-2 transition-colors"
            >
              <NotebookPen className="w-4 h-4 text-[#facc15]" />
              Ruled Notebook
            </button>

            {hasSavedSession && (
              <button
                type="button"
                onClick={onResumeSession}
                className="h-12 px-5 rounded-xl bg-[#0b3d52] hover:bg-[#0e4d66] border border-[#00c4ff] text-sm font-bold text-[#7fe3ff] flex items-center gap-2 transition-colors"
              >
                <History className="w-4 h-4" />
                Resume Last Class
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs sm:text-sm text-[#78849a]">
            <span>1 finger / stylus = draw</span>
            <span aria-hidden="true">·</span>
            <span>2+ fingers or palm = erase</span>
            <span aria-hidden="true">·</span>
            <span>Drag tool / Zoom buttons = move &amp; zoom</span>
          </div>
        </div>
      </main>
    );
  }

  const canDraw =
    tool === 'pen' ||
    tool === 'eraser' ||
    tool === 'shape' ||
    tool === 'laser' ||
    tool === 'snip' ||
    tool === 'lasso' ||
    tool === 'pan';

  const handleFitAllInfinite = () => {
    if (!page || !isInfinite) return;
    const b = getPageContentBounds(page);
    if (!b.hasContent) {
      onZoomChange(1, false);
      onPanChange?.(page.id, 0, 0);
      return;
    }
    const pad = 100;
    const cw = Math.max(400, b.maxX - b.minX + pad * 2);
    const ch = Math.max(300, b.maxY - b.minY + pad * 2);
    const nz = clamp(Math.min(viewportSize.w / cw, viewportSize.h / ch), 0.2, 2);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    onZoomChange(nz, false);
    onPanChange?.(page.id, cx - viewportSize.w / (2 * nz), cy - viewportSize.h / (2 * nz));
  };

  return (
    <main className="flex-1 relative bg-[#0c0f16] overflow-hidden min-h-0">
      <div
        ref={scrollRef}
        id="boardScroll"
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerEnd}
        onPointerCancel={handleViewportPointerEnd}
        onWheel={handleWheel}
        className={`board-scroll absolute inset-0 flex ${
          isInfinite ? 'overflow-hidden p-0 touch-none' : 'overflow-auto p-1'
        }`}
      >
        <div
          ref={centererRef}
          className={`relative shrink-0 ${
            isInfinite
              ? 'w-full h-full overflow-hidden'
              : 'm-auto bg-white shadow-[0_12px_48px_rgba(0,0,0,0.65)]'
          }`}
          style={{
            width: isInfinite ? viewportSize.w : Math.max(50, Math.round(page.boardW * zoom)),
            height: isInfinite ? viewportSize.h : Math.max(50, Math.round(page.boardH * zoom)),
          }}
        >
          <canvas ref={pdfCanvasRef} className="absolute top-0 left-0 z-0 bg-white block" />

          {/* Text Layer */}
          <div
            id="textLayer"
            className={`absolute top-0 left-0 w-full h-full z-[1] overflow-visible ${
              tool === 'text' ? 'pointer-events-auto cursor-text' : 'pointer-events-none'
            }`}
          >
            {page.texts.map((t) => (
              <div
                key={t.id}
                onPointerDown={(e) => startTextDrag(e, t)}
                className={`text-item absolute whitespace-pre-wrap leading-[1.25] font-semibold break-words ${
                  tool === 'select' || tool === 'text'
                    ? 'interactive pointer-events-auto cursor-move'
                    : 'pointer-events-none'
                } ${tool === 'select' ? 'ring-1 ring-dashed ring-[#00c4ff]/70 rounded px-1' : ''}`}
                style={{
                  left: `${(t.x - viewX) * zoom}px`,
                  top: `${(t.y - viewY) * zoom}px`,
                  fontSize: `${t.size * zoom}px`,
                  color: t.color,
                  maxWidth: `${
                    isInfinite ? 1100 * zoom : Math.max(60, (page.boardW - t.x) * zoom)
                  }px`,
                }}
              >
                {t.text}
                {tool === 'select' && (
                  <button
                    type="button"
                    aria-label="Delete text"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteText(page.id, t.id);
                    }}
                    className="item-del absolute -top-4 -right-4 w-9 h-9 rounded-full bg-[#ff5468] text-white border-2 border-white text-sm font-bold flex items-center justify-center shadow-lg z-20"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Image Layer */}
          <div
            id="imageLayer"
            className="absolute top-0 left-0 w-full h-full z-[2] overflow-visible pointer-events-none"
          >
            {page.images.map((im) => (
              <div
                key={im.id}
                onPointerDown={(e) => startImageDrag(e, im)}
                className={`img-item absolute ${
                  tool === 'select'
                    ? 'selected pointer-events-auto border-2 border-dashed border-[#00c4ff] cursor-move'
                    : 'pointer-events-none border-2 border-transparent'
                }`}
                style={{
                  left: `${(im.x - viewX) * zoom}px`,
                  top: `${(im.y - viewY) * zoom}px`,
                  width: `${im.w * zoom}px`,
                  height: `${im.h * zoom}px`,
                }}
              >
                <img
                  src={im.src}
                  alt="Inserted board asset"
                  draggable={false}
                  className="w-full h-full block pointer-events-none select-none"
                />
                {tool === 'select' && (
                  <>
                    <button
                      type="button"
                      aria-label="Delete image"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteImage(page.id, im.id);
                      }}
                      className="item-del absolute -top-4 -right-4 w-9 h-9 rounded-full bg-[#ff5468] text-white border-2 border-white text-sm font-bold flex items-center justify-center shadow-lg z-20"
                    >
                      ✕
                    </button>
                    {(['tl', 'tr', 'bl', 'br'] as const).map((pos) => (
                      <div
                        key={pos}
                        onPointerDown={(e) => startImageResize(e, im, pos)}
                        className={`resize-handle absolute w-5 h-5 bg-[#00c4ff] border-[3px] border-white rounded-full z-20 shadow-md ${
                          pos === 'tl'
                            ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                            : pos === 'tr'
                            ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                            : pos === 'bl'
                            ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                            : '-bottom-2.5 -right-2.5 cursor-nwse-resize'
                        }`}
                      />
                    ))}
                  </>
                )}
              </div>
            ))}
          </div>

          <canvas
            ref={drawCanvasRef}
            className="absolute top-0 left-0 z-[3] touch-none"
            style={{
              pointerEvents: canDraw ? 'auto' : 'none',
              cursor:
                tool === 'eraser'
                  ? 'none'
                  : tool === 'pan'
                  ? 'grab'
                  : tool === 'laser'
                  ? 'crosshair'
                  : 'crosshair',
            }}
          />
          <canvas ref={liveCanvasRef} className="absolute top-0 left-0 z-[4] pointer-events-none" />

          {/* Active Lasso Selection Frame & Floating Quick Actions */}
          {tool === 'lasso' && lassoSel && lassoSel.pageId === page.id && (
            <div
              onPointerDown={startLassoMove}
              style={{
                left: `${(lassoSel.box.minX - viewX) * zoom}px`,
                top: `${(lassoSel.box.minY - viewY) * zoom}px`,
                width: `${Math.max(24, (lassoSel.box.maxX - lassoSel.box.minX) * zoom)}px`,
                height: `${Math.max(24, (lassoSel.box.maxY - lassoSel.box.minY) * zoom)}px`,
              }}
              className="absolute z-[15] border-2 border-dashed border-[#00c4ff] bg-[#00c4ff]/5 rounded-lg cursor-move touch-none"
            >
              {/* Floating Action Bar */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute -top-12 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-[#0e141f]/95 border border-[#2a3852] rounded-xl p-1 shadow-2xl backdrop-blur-md whitespace-nowrap"
              >
                <button
                  type="button"
                  onClick={duplicateLassoSelection}
                  title="Duplicate selection"
                  className="h-8 px-2 rounded-lg bg-[#161e2e] hover:bg-[#1e2940] text-[#7fe3ff] text-xs font-bold flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
                <div className="w-px h-5 bg-[#243047] mx-0.5" />
                {[
                  page.template === 'black' ? '#ffffff' : '#0f172a',
                  '#00c4ff',
                  '#facc15',
                  '#f43f5e',
                  '#10d47a',
                ].map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Recolor ${c}`}
                    onClick={() => recolorLassoSelection(c)}
                    style={{ backgroundColor: c }}
                    className="w-5 h-5 rounded-full border border-white/60 hover:scale-110 transition-transform"
                  />
                ))}
                <div className="w-px h-5 bg-[#243047] mx-0.5" />
                <button
                  type="button"
                  onClick={deleteLassoSelection}
                  title="Delete selection"
                  aria-label="Delete selection"
                  className="w-8 h-8 rounded-lg bg-[#2c151b] hover:bg-[#3d1c25] text-[#ff6b7d] flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLassoSel(null)}
                  title="Done"
                  aria-label="Clear selection"
                  className="w-8 h-8 rounded-lg text-[#94a3b8] hover:text-white flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 4 Corner Resize Handles */}
              {(['tl', 'tr', 'bl', 'br'] as const).map((pos) => (
                <div
                  key={pos}
                  onPointerDown={(e) => startLassoResize(e, pos)}
                  className={`absolute w-5 h-5 bg-[#00c4ff] border-[3px] border-white rounded-full shadow-md ${
                    pos === 'tl'
                      ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                      : pos === 'tr'
                      ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                      : pos === 'bl'
                      ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                      : '-bottom-2.5 -right-2.5 cursor-nwse-resize'
                  }`}
                />
              ))}
            </div>
          )}

          {/* Geometry Instruments (Scale, Protractor, Compass) when toggled from Toolbox */}
          {geometryTools.length > 0 && (
            <GeometryOverlay
              activeTools={geometryTools}
              boardTemplate={page.template}
              boardW={page.boardW}
              boardH={page.boardH}
              viewX={viewX}
              viewY={viewY}
              isInfinite={isInfinite}
              zoom={zoom}
              penColor={color}
              penSize={brushSize}
              onCommitStroke={(s) => {
                onPushHistory(page.id);
                onCommitStroke(page.id, s);
              }}
              onAddText={(txt) => onAddTextDirect?.(page.id, txt)}
              onToggleTool={onToggleGeometryTool}
            />
          )}
        </div>
      </div>

      {/* Infinite 2D Canvas Mini-Map Radar */}
      {isInfinite && (
        <MiniMapRadar
          page={page}
          panX={viewX}
          panY={viewY}
          viewportW={viewportSize.w}
          viewportH={viewportSize.h}
          zoom={zoom}
          handedness={handedness}
          onPanTo={(nx, ny) => onPanChange?.(page.id, nx, ny)}
          onFitAll={handleFitAllInfinite}
          onResetOrigin={() => {
            onZoomChange(1, false);
            onPanChange?.(page.id, 0, 0);
          }}
        />
      )}

      {/* Active Geometry Quick Strip (shown only when a geometry tool is open) */}
      {geometryTools.length > 0 && (
        <div className="fixed top-[66px] left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 bg-[#0e141f]/95 border border-[#24324a] rounded-xl p-1 shadow-xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => onToggleGeometryTool('ruler')}
            className={`h-9 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
              geometryTools.includes('ruler')
                ? 'bg-[#facc15] text-[#1c1300]'
                : 'text-[#cbd5e1] hover:bg-[#1a2436]'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            <span>Scale</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleGeometryTool('protractor')}
            className={`h-9 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
              geometryTools.includes('protractor')
                ? 'bg-[#00c4ff] text-[#041822]'
                : 'text-[#cbd5e1] hover:bg-[#1a2436]'
            }`}
          >
            <span>◠</span>
            <span>Protractor</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleGeometryTool('compass')}
            className={`h-9 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
              geometryTools.includes('compass')
                ? 'bg-[#10d47a] text-[#031d14]'
                : 'text-[#cbd5e1] hover:bg-[#1a2436]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Compass</span>
          </button>
          <button
            type="button"
            onClick={() => geometryTools.forEach((gt) => onToggleGeometryTool(gt))}
            title="Hide geometry tools"
            aria-label="Hide geometry tools"
            className="w-8 h-9 rounded-lg text-[#ff6b7d] hover:bg-[#2c161d] flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Quick MCQ Poll Trigger on Clipped MCQ Boards */}
      {page.hasMcqPoll && onQuickStartMcqPoll && geometryTools.length === 0 && (
        <div className="fixed top-[66px] left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 bg-[#0e141f]/95 border border-[#1f4a5c] rounded-xl px-2.5 py-1 shadow-xl backdrop-blur-md">
          <BarChart3 className="w-3.5 h-3.5 text-[#00c4ff]" />
          <span className="text-[11px] font-bold text-[#cbd5e1] hidden sm:inline">MCQ Poll:</span>
          {[30, 45, 60].map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => onQuickStartMcqPoll(sec)}
              className="h-8 px-2.5 rounded-lg bg-[#0b3d52] hover:bg-[#0e4d69] border border-[#00c4ff]/50 font-mono-num text-xs font-extrabold text-[#7fe3ff] transition-colors"
            >
              Start {sec}s
            </button>
          ))}
        </div>
      )}

      {/* Snip / Lasso Helper Prompt */}
      {tool === 'snip' && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#0b3d52]/95 border border-[#00c4ff] text-xs sm:text-sm font-bold text-[#7fe3ff] shadow-xl pointer-events-none">
          Drag a rectangle around any question to send it to a new board
        </div>
      )}
      {tool === 'lasso' && !lassoSel && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#0b3d52]/95 border border-[#00c4ff] text-xs sm:text-sm font-bold text-[#7fe3ff] shadow-xl pointer-events-none">
          Circle any handwritten ink, text, or diagram to move, resize, copy, or recolour
        </div>
      )}

      {/* Floating Eraser / Palm Indicator */}
      <div
        ref={eraserCursorRef}
        className="fixed rounded-full pointer-events-none z-[9999] hidden border-[3px] border-white bg-white/10 shadow-[0_0_0_2px_rgba(0,0,0,0.4),inset_0_0_14px_rgba(255,255,255,0.2)] [&.is-palm]:border-[#00c4ff] [&.is-palm]:bg-[#00c4ff]/10 [&.is-palm]:shadow-[0_0_0_3px_rgba(0,0,0,0.4),0_0_28px_rgba(0,196,255,0.55)]"
      />
    </main>
  );
};
