import React, { useState } from 'react';
import { Check, Compass, Minus, Plus, RotateCw, Ruler, X } from 'lucide-react';
import type { BoardTemplate, BoardText, GeometryToolKind, Point, Stroke } from '../types/board';

interface GeometryOverlayProps {
  activeTools: GeometryToolKind[];
  boardTemplate?: BoardTemplate;
  boardW: number;
  boardH: number;
  viewX?: number;
  viewY?: number;
  isInfinite?: boolean;
  zoom: number;
  penColor: string;
  penSize: number;
  onCommitStroke: (stroke: Stroke) => void;
  onAddText: (txt: Omit<BoardText, 'id'>) => void;
  onToggleTool: (tool: GeometryToolKind) => void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const GeometryOverlay: React.FC<GeometryOverlayProps> = ({
  activeTools,
  boardTemplate = 'white',
  boardW,
  boardH,
  viewX = 0,
  viewY = 0,
  isInfinite = false,
  zoom,
  penColor,
  penSize,
  onCommitStroke,
  onAddText,
  onToggleTool,
}) => {
  // Logical coordinates so tools align accurately with graph grid
  const [ruler, setRuler] = useState({ x: 260, y: 260, len: 460, angleDeg: 0 });
  const [protractor, setProtractor] = useState({
    cx: 560,
    cy: 520,
    radius: 175,
    baseDeg: 0,
    measureDeg: 45,
  });
  const [compass, setCompass] = useState({
    cx: 960,
    cy: 420,
    radius: 140,
    angleDeg: -25,
  });

  if (activeTools.length === 0) return null;

  const lowerPen = penColor.toLowerCase();
  const strokeColorForBoard =
    boardTemplate === 'black'
      ? lowerPen === '#0f172a' || lowerPen === '#000000'
        ? '#ffffff'
        : penColor
      : lowerPen === '#ffffff'
      ? '#0f172a'
      : penColor;

  const snapDeg = (deg: number) => {
    const targets = [0, 30, 45, 60, 90, 120, 135, 150, 180, -30, -45, -60, -90, -120, -135, -150, -180];
    for (const t of targets) {
      if (Math.abs(deg - t) <= 2.5) return t;
    }
    return Math.round(deg * 10) / 10;
  };

  // --- RULER HANDLERS ---
  const startRulerDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = ruler.x;
    const oy = ruler.y;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      setRuler((prev) => ({
        ...prev,
        x: isInfinite ? ox + dx : clamp(ox + dx, 40, boardW - 80),
        y: isInfinite ? oy + dy : clamp(oy + dy, 40, boardH - 60),
      }));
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

  const startRulerRotate = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const parent = target.closest('[data-board-stage]') as HTMLElement | null;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const lx = viewX + (me.clientX - rect.left) / zoom;
      const ly = viewY + (me.clientY - rect.top) / zoom;
      const deg = (Math.atan2(ly - ruler.y, lx - ruler.x) * 180) / Math.PI;
      setRuler((prev) => ({ ...prev, angleDeg: snapDeg(deg) }));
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

  const drawRulerEdge = () => {
    const rad = (ruler.angleDeg * Math.PI) / 180;
    const p1: Point = { x: ruler.x, y: ruler.y };
    const p2: Point = {
      x: ruler.x + Math.cos(rad) * ruler.len,
      y: ruler.y + Math.sin(rad) * ruler.len,
    };
    onCommitStroke({
      color: strokeColorForBoard,
      width: Math.max(3, penSize),
      erase: false,
      shape: 'line',
      brush: 'normal',
      pts: [p1, p2],
    });
  };

  // --- PROTRACTOR HANDLERS ---
  const startProtractorDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = protractor.cx;
    const oy = protractor.cy;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      setProtractor((prev) => ({
        ...prev,
        cx: isInfinite ? ox + dx : clamp(ox + dx, 80, boardW - 80),
        cy: isInfinite ? oy + dy : clamp(oy + dy, 80, boardH - 80),
      }));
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

  const startProtractorRayDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const parent = target.closest('[data-board-stage]') as HTMLElement | null;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const lx = viewX + (me.clientX - rect.left) / zoom;
      const ly = viewY + (me.clientY - rect.top) / zoom;
      const rawDeg = (Math.atan2(protractor.cy - ly, lx - protractor.cx) * 180) / Math.PI;
      const rel = clamp(rawDeg + protractor.baseDeg, 0, 180);
      setProtractor((prev) => ({ ...prev, measureDeg: Math.round(rel) }));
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

  const stampProtractorAngle = () => {
    const rayLen = protractor.radius + 36;
    const baseRad = (-protractor.baseDeg * Math.PI) / 180;
    const rayRad = (-(protractor.baseDeg + protractor.measureDeg) * Math.PI) / 180;
    const origin: Point = { x: protractor.cx, y: protractor.cy };
    const pBase: Point = {
      x: origin.x + Math.cos(baseRad) * rayLen,
      y: origin.y + Math.sin(baseRad) * rayLen,
    };
    const pRay: Point = {
      x: origin.x + Math.cos(rayRad) * rayLen,
      y: origin.y + Math.sin(rayRad) * rayLen,
    };

    // Base ray + angle ray
    onCommitStroke({
      color: strokeColorForBoard,
      width: Math.max(3, penSize),
      erase: false,
      shape: 'line',
      brush: 'normal',
      pts: [origin, pBase],
    });
    onCommitStroke({
      color: strokeColorForBoard,
      width: Math.max(3, penSize),
      erase: false,
      shape: 'line',
      brush: 'normal',
      pts: [origin, pRay],
    });

    // Angle arc
    const arcPts: Point[] = [];
    const arcR = 56;
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const ang = (-(protractor.baseDeg + (protractor.measureDeg * i) / steps) * Math.PI) / 180;
      arcPts.push({ x: origin.x + Math.cos(ang) * arcR, y: origin.y + Math.sin(ang) * arcR });
    }
    onCommitStroke({
      color: '#0284c7',
      width: Math.max(2.5, penSize * 0.8),
      erase: false,
      sharp: false,
      brush: 'normal',
      pts: arcPts,
    });

    const midRad = (-(protractor.baseDeg + protractor.measureDeg / 2) * Math.PI) / 180;
    onAddText({
      text: `${protractor.measureDeg}°`,
      x: origin.x + Math.cos(midRad) * 80,
      y: origin.y + Math.sin(midRad) * 80 - 14,
      size: 26,
      color: strokeColorForBoard,
    });
  };

  // --- COMPASS HANDLERS ---
  const startCompassMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = compass.cx;
    const oy = compass.cy;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const dx = (me.clientX - sx) / zoom;
      const dy = (me.clientY - sy) / zoom;
      setCompass((prev) => ({
        ...prev,
        cx: isInfinite ? ox + dx : clamp(ox + dx, 40, boardW - 40),
        cy: isInfinite ? oy + dy : clamp(oy + dy, 40, boardH - 40),
      }));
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

  const startCompassRadiusDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    const parent = target.closest('[data-board-stage]') as HTMLElement | null;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const mv = (me: PointerEvent) => {
      const lx = viewX + (me.clientX - rect.left) / zoom;
      const ly = viewY + (me.clientY - rect.top) / zoom;
      const r = clamp(Math.hypot(lx - compass.cx, ly - compass.cy), 30, 480);
      const deg = (Math.atan2(ly - compass.cy, lx - compass.cx) * 180) / Math.PI;
      setCompass((prev) => ({ ...prev, radius: Math.round(r), angleDeg: deg }));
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

  const drawCompassCircle = () => {
    onCommitStroke({
      color: strokeColorForBoard,
      width: Math.max(3, penSize),
      erase: false,
      shape: 'circle',
      brush: 'normal',
      pts: [
        { x: compass.cx, y: compass.cy },
        { x: compass.cx + compass.radius, y: compass.cy },
      ],
    });
  };

  return (
    <div
      data-board-stage="true"
      className="absolute inset-0 z-[12] pointer-events-none select-none overflow-visible"
    >
      {/* 1. RULER / SCALE */}
      {activeTools.includes('ruler') && (
        <div
          style={{
            left: `${(ruler.x - viewX) * zoom}px`,
            top: `${(ruler.y - viewY) * zoom}px`,
            width: `${ruler.len * zoom}px`,
            height: `${58 * zoom}px`,
            transformOrigin: '0 0',
            transform: `rotate(${ruler.angleDeg}deg)`,
          }}
          className="absolute pointer-events-auto touch-none"
        >
          <div
            onPointerDown={startRulerDrag}
            className="w-full h-full rounded-b-lg bg-[#fef3c7]/90 border-2 border-[#d97706] shadow-xl cursor-move relative overflow-hidden backdrop-blur-[1px]"
          >
            {/* Tick marks along top edge (every 20px = 1 minor graph unit) */}
            <svg className="w-full h-full block pointer-events-none" viewBox={`0 0 ${ruler.len} 58`}>
              {Array.from({ length: Math.floor(ruler.len / 20) + 1 }).map((_, i) => {
                const x = i * 20;
                const isMajor = i % 5 === 0;
                return (
                  <g key={i}>
                    <line
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={isMajor ? 18 : 10}
                      stroke="#78350f"
                      strokeWidth={isMajor ? 1.8 : 1}
                    />
                    {isMajor && i > 0 && (
                      <text
                        x={x}
                        y={31}
                        textAnchor="middle"
                        fill="#78350f"
                        fontSize="11"
                        fontWeight="700"
                      >
                        {i / 5}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Quick action controls inside ruler */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-1 left-2 right-8 flex items-center justify-between gap-1 text-[10px]"
            >
              <div className="flex items-center gap-1">
                <Ruler className="w-3.5 h-3.5 text-[#92400e]" />
                <span className="font-mono-num font-extrabold text-[#78350f]">
                  {Math.round(ruler.angleDeg)}° · {(ruler.len / 100).toFixed(1)} u
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRuler((r) => ({ ...r, len: clamp(r.len - 80, 220, 900) }))}
                  title="Shorter scale"
                  className="w-6 h-6 rounded bg-[#fde68a] hover:bg-[#fcd34d] text-[#78350f] flex items-center justify-center font-bold"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setRuler((r) => ({ ...r, len: clamp(r.len + 80, 220, 900) }))}
                  title="Longer scale"
                  className="w-6 h-6 rounded bg-[#fde68a] hover:bg-[#fcd34d] text-[#78350f] flex items-center justify-center font-bold"
                >
                  <Plus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={drawRulerEdge}
                  className="h-6 px-2 rounded bg-[#0f172a] text-white font-bold flex items-center gap-1 shadow"
                >
                  <Check className="w-3 h-3 text-[#10d47a]" />
                  Draw Line
                </button>
                <button
                  type="button"
                  onClick={() => onToggleTool('ruler')}
                  aria-label="Hide ruler"
                  className="w-6 h-6 rounded bg-[#fee2e2] text-[#b91c1c] flex items-center justify-center"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Rotation Handle */}
          <button
            type="button"
            onPointerDown={startRulerRotate}
            title="Rotate Scale"
            aria-label="Rotate Scale"
            className="absolute -right-4 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#00c4ff] border-2 border-white text-[#041822] shadow-lg flex items-center justify-center cursor-grab active:cursor-grabbing"
          >
            <RotateCw className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. PROTRACTOR / D */}
      {activeTools.includes('protractor') && (
        <div
          style={{
            left: `${(protractor.cx - protractor.radius - viewX) * zoom}px`,
            top: `${(protractor.cy - protractor.radius - viewY) * zoom}px`,
            width: `${protractor.radius * 2 * zoom}px`,
            height: `${(protractor.radius + 44) * zoom}px`,
          }}
          className="absolute pointer-events-auto touch-none"
        >
          <svg
            onPointerDown={startProtractorDrag}
            viewBox={`${-protractor.radius} ${-protractor.radius} ${protractor.radius * 2} ${protractor.radius + 44}`}
            className="w-full h-full overflow-visible cursor-move"
          >
            {/* Semi-transparent body */}
            <path
              d={`M ${-protractor.radius} 0 A ${protractor.radius} ${protractor.radius} 0 0 1 ${protractor.radius} 0 Z`}
              fill="rgba(224, 242, 254, 0.72)"
              stroke="#0284c7"
              strokeWidth={2.5}
            />
            <circle cx={0} cy={0} r={5} fill="#0284c7" />
            <line x1={-16} y1={0} x2={16} y2={0} stroke="#0284c7" strokeWidth={1.5} />
            <line x1={0} y1={-16} x2={0} y2={16} stroke="#0284c7" strokeWidth={1.5} />

            {/* Degree Ticks 0..180 */}
            {Array.from({ length: 37 }).map((_, idx) => {
              const deg = idx * 5;
              const rad = (-deg * Math.PI) / 180;
              const rOut = protractor.radius;
              const isMajor = deg % 30 === 0;
              const rIn = isMajor ? rOut - 18 : deg % 10 === 0 ? rOut - 12 : rOut - 7;
              return (
                <g key={deg}>
                  <line
                    x1={Math.cos(rad) * rIn}
                    y1={Math.sin(rad) * rIn}
                    x2={Math.cos(rad) * rOut}
                    y2={Math.sin(rad) * rOut}
                    stroke="#0369a1"
                    strokeWidth={isMajor ? 2 : 1}
                  />
                  {isMajor && (
                    <text
                      x={Math.cos(rad) * (rOut - 30)}
                      y={Math.sin(rad) * (rOut - 30)}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#0c4a6e"
                      fontSize="11"
                      fontWeight="800"
                    >
                      {deg}°
                    </text>
                  )}
                </g>
              );
            })}

            {/* Active Angle Indicator Ray */}
            {(() => {
              const rRad = (-protractor.measureDeg * Math.PI) / 180;
              const rx = Math.cos(rRad) * (protractor.radius + 14);
              const ry = Math.sin(rRad) * (protractor.radius + 14);
              return (
                <>
                  <line x1={0} y1={0} x2={rx} y2={ry} stroke="#e11d48" strokeWidth={3} strokeDasharray="6 4" />
                  <circle
                    cx={Math.cos(rRad) * protractor.radius}
                    cy={Math.sin(rRad) * protractor.radius}
                    r={11}
                    fill="#e11d48"
                    stroke="#ffffff"
                    strokeWidth={2.5}
                    className="cursor-pointer"
                    onPointerDown={startProtractorRayDrag}
                  />
                </>
              );
            })()}
          </svg>

          {/* Bottom Controls */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-0 left-1/2 -translate-x-1/2 flex items-center gap-1.5 bg-[#0f172a] border border-[#0284c7] rounded-xl px-2.5 py-1 shadow-xl whitespace-nowrap"
          >
            <span className="font-mono-num text-xs font-extrabold text-[#38bdf8]">
              {protractor.measureDeg}°
            </span>
            <button
              type="button"
              onClick={stampProtractorAngle}
              className="h-7 px-2.5 rounded-lg bg-[#00c4ff] text-[#041822] text-[11px] font-extrabold flex items-center gap-1"
            >
              <Check className="w-3 h-3" />
              Stamp Angle
            </button>
            <button
              type="button"
              onClick={() => onToggleTool('protractor')}
              aria-label="Hide protractor"
              className="w-7 h-7 rounded-lg bg-[#2c161d] text-[#ff6b7d] flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3. COMPASS */}
      {activeTools.includes('compass') && (
        <div
          style={{
            left: `${(compass.cx - viewX) * zoom}px`,
            top: `${(compass.cy - viewY) * zoom}px`,
          }}
          className="absolute pointer-events-none"
        >
          {/* Dashed radius preview circle */}
          <div
            style={{
              left: `${-compass.radius * zoom}px`,
              top: `${-compass.radius * zoom}px`,
              width: `${compass.radius * 2 * zoom}px`,
              height: `${compass.radius * 2 * zoom}px`,
            }}
            className="absolute rounded-full border-2 border-dashed border-[#0284c7]/70 pointer-events-none"
          />

          {/* Compass Arms SVG */}
          {(() => {
            const rad = (compass.angleDeg * Math.PI) / 180;
            const px = Math.cos(rad) * compass.radius * zoom;
            const py = Math.sin(rad) * compass.radius * zoom;
            const hx = px * 0.5 - Math.sin(rad) * 44 * zoom;
            const hy = py * 0.5 + Math.cos(rad) * 44 * zoom;
            return (
              <>
                <svg className="overflow-visible absolute left-0 top-0 pointer-events-none">
                  <line x1={0} y1={0} x2={hx} y2={hy} stroke="#334155" strokeWidth={5} strokeLinecap="round" />
                  <line x1={hx} y1={hy} x2={px} y2={py} stroke="#334155" strokeWidth={5} strokeLinecap="round" />
                  <line x1={0} y1={0} x2={px} y2={py} stroke="#0284c7" strokeWidth={1.5} strokeDasharray="4 4" />
                  <circle cx={hx} cy={hy} r={7} fill="#0f172a" stroke="#94a3b8" strokeWidth={2} />
                </svg>

                {/* Pivot Needle Handle */}
                <button
                  type="button"
                  onPointerDown={startCompassMove}
                  title="Move compass needle center"
                  style={{ left: `-16px`, top: `-16px` }}
                  className="absolute w-8 h-8 rounded-full bg-[#0f172a] border-2 border-[#facc15] text-[#facc15] shadow-lg flex items-center justify-center pointer-events-auto cursor-move touch-none"
                >
                  <Compass className="w-4 h-4" />
                </button>

                {/* Pencil Tip Radius Handle */}
                <button
                  type="button"
                  onPointerDown={startCompassRadiusDrag}
                  title="Drag to set compass radius"
                  style={{ left: `${px - 15}px`, top: `${py - 15}px` }}
                  className="absolute w-7 h-7 rounded-full bg-[#e11d48] border-2 border-white shadow-lg pointer-events-auto cursor-grab active:cursor-grabbing touch-none"
                />

                {/* Action Pill near Center */}
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{ left: `18px`, top: `14px` }}
                  className="absolute flex items-center gap-1.5 bg-[#0f172a]/95 border border-[#334155] rounded-xl px-2.5 py-1 shadow-xl pointer-events-auto whitespace-nowrap"
                >
                  <span className="font-mono-num text-[11px] font-bold text-[#facc15]">
                    r={(compass.radius / 20).toFixed(1)} sq
                  </span>
                  <button
                    type="button"
                    onClick={drawCompassCircle}
                    className="h-7 px-2.5 rounded-lg bg-[#10b981] text-[#031d14] text-[11px] font-extrabold flex items-center gap-1"
                  >
                    <Check className="w-3 h-3" />
                    Draw Circle
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleTool('compass')}
                    aria-label="Hide compass"
                    className="w-7 h-7 rounded-lg bg-[#2c161d] text-[#ff6b7d] flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};
