import React, { useEffect, useRef, useState } from 'react';
import {
  Atom,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Crop,
  Eraser,
  GripVertical,
  Hand,
  Highlighter,
  Lasso,
  LayoutGrid,
  LineChart,
  Minus,
  Moon,
  MousePointer2,
  Pencil,
  Plus,
  Radio,
  Redo2,
  Shapes,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Type,
  Undo2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  PRESET_COLORS,
  type BoardTemplate,
  type BrushType,
  type Handedness,
  type ShapeType,
  type ToolType,
} from '../types/board';

interface FloatingDockProps {
  hasPages: boolean;
  curIndex: number;
  totalPages: number;
  currentTemplate: BoardTemplate;
  isPdfPage: boolean;
  isDarkPdf: boolean;
  currentStarred: boolean;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  tool: ToolType;
  brushType: BrushType;
  shapeType: ShapeType;
  color: string;
  brushSize: number;
  handedness: Handedness;
  sidebarOpen: boolean;
  drawingActive?: boolean;
  onSelectTool: (t: ToolType) => void;
  onSelectBrush: (b: BrushType) => void;
  onSelectShape: (s: ShapeType) => void;
  onSelectColor: (c: string) => void;
  onBrushSizeChange: (n: number) => void;
  onOpenColorPicker: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAskClear: () => void;
  onTogglePoll: () => void;
  onToggleDarkPdf: () => void;
  onToggleStarPage: () => void;
  onOpenSlidesGrid: () => void;
  onOpenLab: (tab: 'graph' | 'periodic') => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFitZoom: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onAddPageMatching: () => void;
  smartInkOn: boolean;
  onToggleSmartInk: (v: boolean) => void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const FloatingDock: React.FC<FloatingDockProps> = ({
  hasPages,
  curIndex,
  totalPages,
  currentTemplate,
  isPdfPage,
  isDarkPdf,
  currentStarred,
  zoom,
  canUndo,
  canRedo,
  tool,
  brushType,
  shapeType,
  color,
  brushSize,
  handedness,
  sidebarOpen,
  drawingActive = false,
  onSelectTool,
  onSelectBrush,
  onSelectShape,
  onSelectColor,
  onBrushSizeChange,
  onOpenColorPicker,
  onUndo,
  onRedo,
  onAskClear,
  onTogglePoll,
  onToggleDarkPdf,
  onToggleStarPage,
  onOpenSlidesGrid,
  onOpenLab,
  onZoomOut,
  onZoomIn,
  onFitZoom,
  onPrevPage,
  onNextPage,
  onAddPageMatching,
  smartInkOn,
  onToggleSmartInk,
}) => {
  const [dockOpen, setDockOpen] = useState(false);
  const [fabPos, setFabPos] = useState<{ left: number; top: number } | null>(null);
  const fabWrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef(false);

  useEffect(() => {
    const handleResize = () => {
      setFabPos((prev) => {
        if (!prev) return null;
        return {
          left: clamp(prev.left, 10, window.innerWidth - 290),
          top: clamp(prev.top, 64, window.innerHeight - 64),
        };
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (drawingActive && dockOpen) {
      setDockOpen(false);
    }
  }, [drawingActive, dockOpen]);

  const startBarDrag = (e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    const wrap = fabWrapRef.current;
    if (!wrap) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const rect = wrap.getBoundingClientRect();
    dragRef.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const mv = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!dragRef.current && Math.hypot(dx, dy) < 8) return;
      dragRef.current = true;
      setFabPos({
        left: clamp(rect.left + dx, 10, window.innerWidth - rect.width - 10),
        top: clamp(rect.top + dy, 64, window.innerHeight - rect.height - 10),
      });
    };

    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!dragRef.current) setDockOpen((o) => !o);
    };

    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const openBelow = fabPos ? fabPos.top < window.innerHeight * 0.45 : false;
  const fabCenterX = fabPos
    ? fabPos.left + 145
    : typeof window !== 'undefined'
    ? window.innerWidth / 2
    : 720;
  const dockShiftX =
    typeof window !== 'undefined'
      ? fabCenterX < 185
        ? Math.min(180, 185 - fabCenterX)
        : fabCenterX > window.innerWidth - 185
        ? -Math.min(180, fabCenterX - (window.innerWidth - 185))
        : 0
      : 0;

  const isDarkSurface = currentTemplate === 'black' || (isPdfPage && isDarkPdf);
  const quickColors = isDarkSurface
    ? PRESET_COLORS.filter((c) => c.toLowerCase() !== '#0f172a').slice(0, 6)
    : PRESET_COLORS.filter((c) => c.toLowerCase() !== '#ffffff').slice(0, 6);

  const ghostClass = sidebarOpen
    ? 'opacity-0 pointer-events-none'
    : drawingActive
    ? 'opacity-15 pointer-events-none'
    : 'opacity-100';

  const pageNavBlock = hasPages && (
    <div
      className={`fixed bottom-2.5 z-40 h-9 flex items-center gap-0.5 bg-[#0d121c]/76 backdrop-blur-xl border border-white/[0.08] rounded-full px-1 shadow-lg transition-opacity duration-200 ${
        handedness === 'left' ? 'right-2.5' : 'left-2.5'
      } ${ghostClass}`}
    >
      <button
        type="button"
        disabled={curIndex <= 0}
        onClick={onPrevPage}
        aria-label="Previous page"
        className="w-7 h-7 rounded-full hover:bg-white/[0.08] disabled:opacity-30 text-[#e2e8f0] flex items-center justify-center transition-colors"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={onOpenSlidesGrid}
        title="All Slides Grid Overview"
        className="h-7 px-2 rounded-full hover:bg-white/[0.08] font-mono-num text-[11px] font-bold text-[#e2e8f0] flex items-center gap-1 transition-colors whitespace-nowrap"
      >
        <LayoutGrid className="w-3 h-3 text-[#00c4ff]" />
        <span>
          {curIndex + 1}/{totalPages}
        </span>
      </button>
      <button
        type="button"
        disabled={curIndex >= totalPages - 1}
        onClick={onNextPage}
        aria-label="Next page"
        className="w-7 h-7 rounded-full hover:bg-white/[0.08] disabled:opacity-30 text-[#e2e8f0] flex items-center justify-center transition-colors"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={onToggleStarPage}
        title={currentStarred ? 'Remove from IMP Revision Capsule' : 'Mark slide as IMP ★'}
        aria-label={currentStarred ? 'Unmark slide IMP' : 'Mark slide IMP'}
        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
          currentStarred
            ? 'text-[#facc15] bg-[#facc15]/15'
            : 'text-[#94a3b8] hover:text-[#facc15] hover:bg-white/[0.08]'
        }`}
      >
        <Star className={`w-3.5 h-3.5 ${currentStarred ? 'fill-[#facc15]' : ''}`} />
      </button>
      <button
        type="button"
        onClick={onAddPageMatching}
        aria-label="Add new page"
        title="New slide"
        className="w-7 h-7 rounded-full text-[#7fe3ff] hover:bg-[#00c4ff]/15 flex items-center justify-center transition-colors"
      >
        <Plus className="w-4 h-4" />
      </button>
    </div>
  );

  const zoomNavBlock = hasPages && (
    <div
      className={`fixed bottom-2.5 z-40 hidden sm:flex h-9 items-center gap-0.5 bg-[#0d121c]/76 backdrop-blur-xl border border-white/[0.08] rounded-full px-1 shadow-lg transition-opacity duration-200 ${
        handedness === 'left' ? 'left-2.5' : 'right-2.5'
      } ${ghostClass}`}
    >
      <button
        type="button"
        onClick={onZoomOut}
        aria-label="Zoom out"
        className="w-7 h-7 rounded-full hover:bg-white/[0.08] text-[#e2e8f0] flex items-center justify-center transition-colors"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onFitZoom}
        title="Fit to screen"
        className="h-7 px-2 rounded-full hover:bg-white/[0.08] text-[#cbd5e1] font-mono-num text-[11px] font-bold min-w-[40px] transition-colors"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        onClick={onZoomIn}
        aria-label="Zoom in"
        className="w-7 h-7 rounded-full hover:bg-white/[0.08] text-[#e2e8f0] flex items-center justify-center transition-colors"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  return (
    <>
      {pageNavBlock}
      {zoomNavBlock}

      {/* Feather-Light Floating Studio Bar */}
      {hasPages && (
        <div
          ref={fabWrapRef}
          style={
            fabPos
              ? { left: `${fabPos.left}px`, top: `${fabPos.top}px`, bottom: 'auto', transform: 'none' }
              : undefined
          }
          className={`fixed z-50 flex items-center touch-none transition-opacity duration-200 ${
            !fabPos ? 'bottom-2.5 left-1/2 -translate-x-1/2' : ''
          } ${ghostClass}`}
        >
        {/* Clean Borderless Frosted Popover */}
        {dockOpen && (
          <div
            style={{
              transform: `translateX(calc(-50% + ${dockShiftX}px))`,
              ...(openBelow ? { top: '52px', bottom: 'auto' } : { bottom: '52px', top: 'auto' }),
            }}
            className="absolute left-1/2 w-[332px] max-w-[92vw] bg-[#101622]/94 backdrop-blur-2xl border border-white/[0.1] rounded-2xl p-3 shadow-[0_24px_64px_rgba(0,0,0,0.75)] space-y-3"
          >
            {/* Segmented Brush Style Bar */}
            <div className="flex items-center p-0.5 rounded-xl bg-white/[0.04]">
              {(
                [
                  { id: 'normal', label: 'Pen', Icon: Pencil },
                  { id: 'highlighter', label: 'Marker', Icon: Highlighter },
                  { id: 'neon', label: 'Neon', Icon: Zap },
                  { id: 'dashed', label: 'Dash', Icon: Minus },
                  { id: 'emojiStar', label: 'Stars', Icon: Star },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSelectBrush(id);
                    if (tool !== 'pen' && tool !== 'shape') onSelectTool('pen');
                  }}
                  className={`flex-1 h-8 rounded-lg text-[10px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                    brushType === id
                      ? 'bg-[#00c4ff]/20 text-[#7fe3ff]'
                      : 'text-[#94a3b8] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-3 h-3 ${
                      id === 'emojiStar' ? 'fill-[#facc15] text-[#facc15]' : ''
                    }`}
                  />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Ink Colors + Thickness + Smart Ink */}
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5">
                {quickColors.map((c) => {
                  const active = color.toLowerCase() === c.toLowerCase();
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Color ${c}`}
                      onClick={() => {
                        onSelectColor(c);
                        if (tool === 'eraser' || tool === 'laser') onSelectTool('pen');
                      }}
                      style={{ backgroundColor: c }}
                      className={`w-5.5 h-5.5 rounded-full transition-transform ${
                        active
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-[#101622] scale-110'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                    />
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    onOpenColorPicker();
                    setDockOpen(false);
                  }}
                  title="Custom colour"
                  aria-label="Custom colour"
                  style={{
                    background:
                      'conic-gradient(#ff2d2d,#facc15,#22c55e,#00c4ff,#a855f7,#ff2d2d)',
                  }}
                  className="w-5.5 h-5.5 rounded-full border border-white/70 flex items-center justify-center text-white font-bold text-[10px]"
                >
                  +
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-0.5 bg-white/[0.04] rounded-lg p-0.5">
                  {[3, 7, 15].map((sz, i) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onBrushSizeChange(sz)}
                      title={['Thin', 'Medium', 'Thick'][i]}
                      className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
                        Math.abs(brushSize - sz) <= 2 ? 'bg-white/[0.14]' : 'hover:bg-white/[0.06]'
                      }`}
                    >
                      <span
                        className="rounded-full bg-white"
                        style={{ width: `${4 + i * 2.5}px`, height: `${4 + i * 2.5}px` }}
                      />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onToggleSmartInk(!smartInkOn)}
                  title="Smart Ink Auto-Shape"
                  aria-label="Toggle Smart Ink"
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                    smartInkOn ? 'bg-[#00c4ff]/20 text-[#7fe3ff]' : 'text-[#64748b] hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Clean Borderless Tool Grid */}
            <div className="grid grid-cols-5 gap-1 pt-1 border-t border-white/[0.07]">
              {(
                [
                  { id: 'shape', label: 'Shapes', Icon: Shapes },
                  { id: 'text', label: 'Text', Icon: Type },
                  { id: 'select', label: 'Select', Icon: MousePointer2 },
                  { id: 'snip', label: 'Snip', Icon: Crop },
                  { id: 'pan', label: 'Drag', Icon: Hand },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSelectTool(id);
                    if (id !== 'shape') setDockOpen(false);
                  }}
                  className={`h-11 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                    tool === id
                      ? 'bg-[#00c4ff]/18 text-[#7fe3ff]'
                      : 'text-[#cbd5e1] hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </button>
              ))}

              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                className="h-11 rounded-xl text-[#cbd5e1] hover:bg-white/[0.06] disabled:opacity-30 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors"
              >
                <Redo2 className="w-4 h-4" />
                <span>Redo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenLab('graph');
                  setDockOpen(false);
                }}
                className="h-11 rounded-xl text-[#cbd5e1] hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors"
              >
                <LineChart className="w-4 h-4 text-[#00c4ff]" />
                <span>Graph</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenLab('periodic');
                  setDockOpen(false);
                }}
                className="h-11 rounded-xl text-[#cbd5e1] hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors"
              >
                <Atom className="w-4 h-4 text-[#10d47a]" />
                <span>Elements</span>
              </button>

              {isPdfPage ? (
                <button
                  type="button"
                  onClick={() => {
                    onToggleDarkPdf();
                    setDockOpen(false);
                  }}
                  title="Convert white PDF into Matte Black Studio Board"
                  className={`h-11 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                    isDarkPdf
                      ? 'bg-[#facc15]/15 text-[#fde047]'
                      : 'text-[#cbd5e1] hover:bg-white/[0.06]'
                  }`}
                >
                  {isDarkPdf ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-[#facc15]" />}
                  <span>{isDarkPdf ? 'Light PDF' : 'Dark PDF'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onTogglePoll();
                    setDockOpen(false);
                  }}
                  className="h-11 rounded-xl text-[#cbd5e1] hover:bg-white/[0.06] flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors"
                >
                  <BarChart3 className="w-4 h-4 text-[#facc15]" />
                  <span>Poll</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onAskClear();
                  setDockOpen(false);
                }}
                className="h-11 rounded-xl text-[#ff7082] hover:bg-[#ff5468]/15 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear</span>
              </button>
            </div>

            {tool === 'shape' && (
              <div className="grid grid-cols-4 gap-1 pt-1 border-t border-white/[0.07]">
                {(
                  [
                    { id: 'rect', glyph: '▭', label: 'Rect' },
                    { id: 'circle', glyph: '◯', label: 'Circle' },
                    { id: 'line', glyph: '╱', label: 'Line' },
                    { id: 'arrow', glyph: '➜', label: 'Arrow' },
                  ] as const
                ).map((sh) => (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => {
                      onSelectShape(sh.id);
                      setDockOpen(false);
                    }}
                    className={`h-8 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                      shapeType === sh.id
                        ? 'bg-[#00c4ff]/20 text-[#7fe3ff]'
                        : 'text-[#cbd5e1] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span>{sh.glyph}</span>
                    <span>{sh.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Whisper-Light Primary Floating Bar */}
        <div
          className={`h-11 flex items-center gap-0.5 bg-[#0e131e]/86 backdrop-blur-2xl border border-white/[0.11] px-1.5 rounded-full shadow-[0_12px_36px_rgba(0,0,0,0.48)] ${
            handedness === 'left' ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <button
            type="button"
            onPointerDown={startBarDrag}
            aria-label={dockOpen ? 'Close tools menu' : 'Open tools · Drag to move'}
            title="Tap for tools · Drag to move"
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing transition-colors shrink-0 ${
              dockOpen ? 'bg-white/[0.12] text-[#7fe3ff]' : 'text-[#64748b] hover:text-white'
            }`}
          >
            {dockOpen ? <X className="w-4 h-4" /> : <GripVertical className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => onSelectTool('pen')}
            title="Pen"
            aria-label="Pen"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              tool === 'pen' ? 'bg-[#00c4ff] text-[#041822]' : 'text-[#cbd5e1] hover:bg-white/[0.08]'
            }`}
          >
            <Pencil className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onSelectTool('eraser')}
            title="Eraser"
            aria-label="Eraser"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              tool === 'eraser' ? 'bg-[#00c4ff] text-[#041822]' : 'text-[#cbd5e1] hover:bg-white/[0.08]'
            }`}
          >
            <Eraser className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onSelectTool('lasso')}
            title="Lasso Select"
            aria-label="Lasso Select"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              tool === 'lasso' ? 'bg-[#00c4ff] text-[#041822]' : 'text-[#cbd5e1] hover:bg-white/[0.08]'
            }`}
          >
            <Lasso className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onSelectTool('laser')}
            title="Laser Pointer"
            aria-label="Laser Pointer"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              tool === 'laser'
                ? 'bg-[#ff2a4b] text-white'
                : 'text-[#cbd5e1] hover:bg-white/[0.08]'
            }`}
          >
            <Radio className="w-4 h-4" />
          </button>

          <span aria-hidden="true" className="w-px h-5 bg-white/[0.1] mx-0.5 shrink-0" />

          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo"
            aria-label="Undo"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#cbd5e1] hover:bg-white/[0.08] disabled:opacity-25 transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setDockOpen((o) => !o)}
            title="Colors, Brushes & More Tools"
            aria-label="Colors, Brushes and More Tools"
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/[0.08] transition-colors"
          >
            <span
              className="w-4.5 h-4.5 rounded-full border-2 border-white/85 shadow-sm"
              style={{ backgroundColor: color }}
            />
          </button>
        </div>
      </div>
      )}
    </>
  );
};
