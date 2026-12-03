import React, { useMemo, useRef, useState } from 'react';
import { Compass, LocateFixed, Maximize2, Minimize2 } from 'lucide-react';
import type { Handedness, PageData } from '../types/board';
import { getPageContentBounds } from '../utils/drawing';

interface MiniMapRadarProps {
  page: PageData;
  panX: number;
  panY: number;
  viewportW: number;
  viewportH: number;
  zoom: number;
  handedness: Handedness;
  onPanTo: (nextPanX: number, nextPanY: number) => void;
  onFitAll: () => void;
  onResetOrigin: () => void;
}

export const MiniMapRadar: React.FC<MiniMapRadarProps> = ({
  page,
  panX,
  panY,
  viewportW,
  viewportH,
  zoom,
  handedness,
  onPanTo,
  onFitAll,
  onResetOrigin,
}) => {
  const [expanded, setExpanded] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const worldViewW = viewportW / zoom;
  const worldViewH = viewportH / zoom;

  const worldBox = useMemo(() => {
    const b = getPageContentBounds(page);
    const pad = 280;
    const minX = Math.min(0, b.minX - pad, panX - pad);
    const minY = Math.min(0, b.minY - pad, panY - pad);
    const maxX = Math.max(page.boardW, b.maxX + pad, panX + worldViewW + pad);
    const maxY = Math.max(page.boardH, b.maxY + pad, panY + worldViewH + pad);
    return {
      x: minX,
      y: minY,
      w: Math.max(1600, maxX - minX),
      h: Math.max(900, maxY - minY),
    };
  }, [page, panX, panY, worldViewW, worldViewH]);

  if (!page.infinite || page.type !== 'blank') return null;

  const isOffOrigin = Math.abs(panX) > 40 || Math.abs(panY) > 40;
  const posSide = handedness === 'left' ? 'left-3' : 'right-3';

  if (!expanded) {
    return (
      <div className={`fixed top-[66px] ${posSide} z-30 flex items-center gap-1`}>
        {isOffOrigin && (
          <button
            type="button"
            onClick={onResetOrigin}
            title="Jump back to start (0, 0)"
            className="h-9 px-2.5 rounded-xl bg-[#0e141f]/90 border border-[#24324a] text-[11px] font-semibold text-[#cbd5e1] hover:text-white flex items-center gap-1.5 backdrop-blur-md shadow-lg whitespace-nowrap"
          >
            <LocateFixed className="w-3.5 h-3.5 text-[#00c4ff]" />
            <span>Start</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setExpanded(true)}
          title="Open Infinite Canvas Mini-Map"
          className="h-9 px-2.5 rounded-xl bg-[#0e141f]/90 border border-[#24324a] text-[11px] font-semibold text-[#cbd5e1] hover:text-white flex items-center gap-1.5 backdrop-blur-md shadow-lg whitespace-nowrap"
        >
          <Compass className="w-3.5 h-3.5 text-[#10d47a]" />
          <span>Map</span>
        </button>
      </div>
    );
  }

  const mapW = 168;
  const mapH = 104;
  const scale = Math.min(mapW / worldBox.w, mapH / worldBox.h);
  const offsetX = (mapW - worldBox.w * scale) / 2;
  const offsetY = (mapH - worldBox.h * scale) / 2;

  const toMapX = (wx: number) => offsetX + (wx - worldBox.x) * scale;
  const toMapY = (wy: number) => offsetY + (wy - worldBox.y) * scale;

  const jumpFromPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const wx = worldBox.x + (mx - offsetX) / scale;
    const wy = worldBox.y + (my - offsetY) / scale;
    onPanTo(wx - worldViewW / 2, wy - worldViewH / 2);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.preventDefault();
    e.stopPropagation();
    jumpFromPointer(e.clientX, e.clientY);
    const target = e.currentTarget;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (ev: PointerEvent) => jumpFromPointer(ev.clientX, ev.clientY);
    const up = () => {
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  return (
    <div
      className={`fixed top-[66px] ${posSide} z-30 w-[184px] rounded-2xl bg-[#0e141f]/95 border border-[#24324a] p-2 shadow-2xl backdrop-blur-xl space-y-1.5`}
    >
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold text-[#cbd5e1] flex items-center gap-1.5">
          <Compass className="w-3.5 h-3.5 text-[#10d47a]" />
          Canvas Map
        </span>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-label="Minimize canvas map"
          className="w-6 h-6 rounded-md text-[#94a3b8] hover:text-white hover:bg-[#1a2232] flex items-center justify-center"
        >
          <Minimize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <svg
        ref={svgRef}
        width={mapW}
        height={mapH}
        onPointerDown={handlePointerDown}
        className="w-full rounded-xl bg-[#090d14] border border-[#1f293d] cursor-crosshair touch-none block"
      >
        {/* Origin marker */}
        <line
          x1={toMapX(0)}
          y1={0}
          x2={toMapX(0)}
          y2={mapH}
          stroke="rgba(148,163,184,0.16)"
          strokeDasharray="2 2"
        />
        <line
          x1={0}
          y1={toMapY(0)}
          x2={mapW}
          y2={toMapY(0)}
          stroke="rgba(148,163,184,0.16)"
          strokeDasharray="2 2"
        />

        {/* Images preview */}
        {page.images.map((im) => (
          <rect
            key={im.id}
            x={toMapX(im.x)}
            y={toMapY(im.y)}
            width={Math.max(3, im.w * scale)}
            height={Math.max(3, im.h * scale)}
            fill="rgba(250, 204, 21, 0.35)"
            stroke="#facc15"
            strokeWidth={0.8}
          />
        ))}

        {/* Strokes preview */}
        {page.strokes
          .filter((s) => !s.erase && s.pts.length > 0)
          .slice(-160)
          .map((s, idx) => {
            const step = Math.max(1, Math.floor(s.pts.length / 10));
            const pts = s.pts
              .filter((_, pi) => pi === 0 || pi === s.pts.length - 1 || pi % step === 0)
              .map((pt) => `${toMapX(pt.x).toFixed(1)},${toMapY(pt.y).toFixed(1)}`)
              .join(' ');
            return (
              <polyline
                key={idx}
                points={pts}
                fill="none"
                stroke={s.color === '#0f172a' || s.color === '#000000' ? '#cbd5e1' : s.color}
                strokeWidth={Math.max(1, Math.min(2.4, s.width * scale * 1.4))}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.9}
              />
            );
          })}

        {/* Current Camera Viewport */}
        <rect
          x={toMapX(panX)}
          y={toMapY(panY)}
          width={Math.max(8, worldViewW * scale)}
          height={Math.max(6, worldViewH * scale)}
          fill="rgba(0, 196, 255, 0.14)"
          stroke="#00c4ff"
          strokeWidth={1.5}
          rx={2}
        />
      </svg>

      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={onFitAll}
          className="h-7 rounded-lg bg-[#161c28] hover:bg-[#1e2636] border border-[#263042] text-[10px] font-semibold text-[#cbd5e1] flex items-center justify-center gap-1"
        >
          <Maximize2 className="w-3 h-3 text-[#00c4ff]" />
          Fit All
        </button>
        <button
          type="button"
          onClick={onResetOrigin}
          className="h-7 rounded-lg bg-[#161c28] hover:bg-[#1e2636] border border-[#263042] text-[10px] font-semibold text-[#cbd5e1] flex items-center justify-center gap-1"
        >
          <LocateFixed className="w-3 h-3 text-[#10d47a]" />
          Origin
        </button>
      </div>
    </div>
  );
};
