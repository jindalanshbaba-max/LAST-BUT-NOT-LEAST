import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crop, FilePlus2, Pin, X } from 'lucide-react';
import type { PageData } from '../types/board';
import { renderPageBitmap } from '../utils/drawing';

interface ReferencePaneProps {
  pages: PageData[];
  refIndex: number;
  curIndex: number;
  imgCache: Map<string, HTMLImageElement>;
  onChangeRefIndex: (idx: number) => void;
  onPinCurrentPage: () => void;
  onAddSolveBlank: () => void;
  onClipMcqRegion?: (sourcePage: PageData, rect: { x: number; y: number; w: number; h: number }) => void;
  refCanvasOutRef?: React.MutableRefObject<HTMLCanvasElement | null>;
  onClose: () => void;
}

export const ReferencePane: React.FC<ReferencePaneProps> = ({
  pages,
  refIndex,
  curIndex,
  imgCache,
  onChangeRefIndex,
  onPinCurrentPage,
  onAddSolveBlank,
  onClipMcqRegion,
  refCanvasOutRef,
  onClose,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const renderedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const refPage = pages[refIndex] || null;

  const [clipMode, setClipMode] = useState(false);
  const [dragBox, setDragBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !refPage) return;
    let cancelled = false;

    const draw = async () => {
      const targetW = Math.max(900, Math.min(1400, (host.clientWidth || 720) * 1.5));
      const canvas = await renderPageBitmap(refPage, targetW, imgCache);
      if (cancelled || !hostRef.current) return;
      canvas.className = 'max-w-full max-h-full w-auto h-auto object-contain rounded-lg shadow-xl bg-white block select-none';
      renderedCanvasRef.current = canvas;
      if (refCanvasOutRef) refCanvasOutRef.current = canvas;
      hostRef.current.innerHTML = '';
      hostRef.current.appendChild(canvas);
    };

    void draw();
    return () => {
      cancelled = true;
      if (refCanvasOutRef) refCanvasOutRef.current = null;
    };
  }, [
    refPage,
    refPage?.strokes,
    refPage?.images,
    refPage?.texts,
    refPage?.template,
    refPage?.darkPdf,
    imgCache,
    refCanvasOutRef,
  ]);

  if (!refPage) return null;

  const handleClipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!clipMode || !renderedCanvasRef.current) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    dragStartRef.current = { x, y };
    setDragBox({ x1: x, y1: y, x2: x, y2: y });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleClipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!clipMode || !dragStartRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragBox({ x1: dragStartRef.current.x, y1: dragStartRef.current.y, x2: x, y2: y });
  };

  const handleClipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!clipMode || !dragStartRef.current || !dragBox || !renderedCanvasRef.current) {
      dragStartRef.current = null;
      setDragBox(null);
      return;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const overlayRect = e.currentTarget.getBoundingClientRect();
    const canvasRect = renderedCanvasRef.current.getBoundingClientRect();

    const bx1 = overlayRect.left + Math.min(dragBox.x1, dragBox.x2);
    const by1 = overlayRect.top + Math.min(dragBox.y1, dragBox.y2);
    const bx2 = overlayRect.left + Math.max(dragBox.x1, dragBox.x2);
    const by2 = overlayRect.top + Math.max(dragBox.y1, dragBox.y2);

    dragStartRef.current = null;
    setDragBox(null);

    if (canvasRect.width < 10 || canvasRect.height < 10) return;

    const ix1 = Math.max(0, Math.min(canvasRect.width, bx1 - canvasRect.left));
    const iy1 = Math.max(0, Math.min(canvasRect.height, by1 - canvasRect.top));
    const ix2 = Math.max(0, Math.min(canvasRect.width, bx2 - canvasRect.left));
    const iy2 = Math.max(0, Math.min(canvasRect.height, by2 - canvasRect.top));

    const lw = ((ix2 - ix1) / canvasRect.width) * refPage.boardW;
    const lh = ((iy2 - iy1) / canvasRect.height) * refPage.boardH;

    if (lw >= 24 && lh >= 24 && onClipMcqRegion) {
      const lx = (ix1 / canvasRect.width) * refPage.boardW;
      const ly = (iy1 / canvasRect.height) * refPage.boardH;
      setClipMode(false);
      onClipMcqRegion(refPage, { x: lx, y: ly, w: lw, h: lh });
    }
  };

  return (
    <section className="w-full h-[42%] md:h-full md:w-[46%] shrink-0 bg-[#10151f] border-b md:border-b-0 md:border-r border-[#232b3b] flex flex-col min-h-0">
      <div className="h-12 px-3 border-b border-[#222a3a] flex items-center justify-between gap-2 shrink-0 bg-[#0d1119]">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            disabled={refIndex <= 0}
            onClick={() => onChangeRefIndex(Math.max(0, refIndex - 1))}
            aria-label="Previous reference slide"
            className="w-8 h-8 rounded-lg bg-[#161d2b] border border-[#263145] text-[#cbd5e1] disabled:opacity-35 flex items-center justify-center hover:text-white"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono-num text-xs font-bold text-[#7fe3ff] px-1 whitespace-nowrap">
            Ref {refIndex + 1} / {pages.length}
          </span>
          <button
            type="button"
            disabled={refIndex >= pages.length - 1}
            onClick={() => onChangeRefIndex(Math.min(pages.length - 1, refIndex + 1))}
            aria-label="Next reference slide"
            className="w-8 h-8 rounded-lg bg-[#161d2b] border border-[#263145] text-[#cbd5e1] disabled:opacity-35 flex items-center justify-center hover:text-white"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {onClipMcqRegion && (
            <button
              type="button"
              onClick={() => setClipMode((c) => !c)}
              title="Drag a box over any MCQ on this PDF slide to clip it to board + poll"
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors ${
                clipMode
                  ? 'bg-[#00c4ff] border-[#00c4ff] text-[#041822]'
                  : 'bg-[#161d2b] border-[#28344a] text-[#facc15] hover:text-white'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              <span>{clipMode ? 'Cancel Clip' : 'Clip MCQ'}</span>
            </button>
          )}
          {refIndex !== curIndex && (
            <button
              type="button"
              onClick={onPinCurrentPage}
              title="Pin active page as reference"
              className="h-8 px-2.5 rounded-lg bg-[#161d2b] border border-[#28344a] text-[11px] font-bold text-[#cbd5e1] hover:text-white flex items-center gap-1"
            >
              <Pin className="w-3 h-3 text-[#00c4ff]" />
              <span className="hidden sm:inline">Pin</span>
            </button>
          )}
          <button
            type="button"
            onClick={onAddSolveBlank}
            title="New solving sheet on right"
            className="h-8 px-2.5 rounded-lg bg-[#0b3d52] border border-[#00c4ff]/50 text-[11px] font-bold text-[#7fe3ff] hover:bg-[#0e4d66] flex items-center gap-1"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Solve Sheet</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close split view"
            className="w-8 h-8 rounded-lg bg-[#161d2b] border border-[#263145] text-[#94a3b8] hover:text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-auto p-3 flex items-center justify-center bg-[#0c1017] min-h-0">
        <div
          ref={hostRef}
          className="w-full h-full flex items-center justify-center"
        />

        {clipMode && (
          <div
            onPointerDown={handleClipPointerDown}
            onPointerMove={handleClipPointerMove}
            onPointerUp={handleClipPointerUp}
            onPointerCancel={handleClipPointerUp}
            className="absolute inset-0 z-20 cursor-crosshair touch-none bg-black/20"
          >
            <div className="absolute top-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-[#0b3d52]/95 border border-[#00c4ff] text-[11px] font-bold text-[#7fe3ff] shadow-lg pointer-events-none whitespace-nowrap">
              Drag box over MCQ question to clip &amp; launch Poll
            </div>
            {dragBox && (
              <div
                style={{
                  left: `${Math.min(dragBox.x1, dragBox.x2)}px`,
                  top: `${Math.min(dragBox.y1, dragBox.y2)}px`,
                  width: `${Math.abs(dragBox.x2 - dragBox.x1)}px`,
                  height: `${Math.abs(dragBox.y2 - dragBox.y1)}px`,
                }}
                className="absolute border-2 border-dashed border-[#00c4ff] bg-[#00c4ff]/15 pointer-events-none"
              />
            )}
          </div>
        )}
      </div>
    </section>
  );
};
