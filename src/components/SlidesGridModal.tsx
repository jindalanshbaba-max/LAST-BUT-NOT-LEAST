import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Copy,
  Eraser,
  Moon,
  Plus,
  QrCode,
  Save,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { BoardTemplate, PageData } from '../types/board';
import { renderPageBitmap } from '../utils/drawing';

interface SlidesGridModalProps {
  open: boolean;
  pages: PageData[];
  curIndex: number;
  imgCache: Map<string, HTMLImageElement>;
  sharingNotesQr?: boolean;
  onClose: () => void;
  onSelectPage: (idx: number) => void;
  onClonePage: (idx: number, keepInk: boolean) => void;
  onMovePage: (idx: number, dir: -1 | 1) => void;
  onDeletePage: (idx: number) => void;
  onAddBlank: (tpl: BoardTemplate) => void;
  onSavePdf: () => void;
  onShareNotesQr: () => void;
  onToggleStarPage?: (idx: number) => void;
  onToggleDarkPdfAll?: () => void;
  onOpenClassWrap?: () => void;
}

const GridThumb: React.FC<{ page: PageData; imgCache: Map<string, HTMLImageElement> }> = ({
  page,
  imgCache,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    void renderPageBitmap(page, 360, imgCache).then((canvas) => {
      if (cancelled || !hostRef.current) return;
      canvas.className = 'w-full h-full object-contain rounded-lg block pointer-events-none';
      hostRef.current.innerHTML = '';
      hostRef.current.appendChild(canvas);
    });
    return () => {
      cancelled = true;
    };
  }, [page, page.strokes, page.images, page.texts, page.template, page.darkPdf, imgCache]);

  return (
    <div
      ref={hostRef}
      className="w-full aspect-video rounded-lg bg-[#0b0f17] overflow-hidden flex items-center justify-center text-xs text-[#64748b]"
    >
      Rendering...
    </div>
  );
};

export const SlidesGridModal: React.FC<SlidesGridModalProps> = ({
  open,
  pages,
  curIndex,
  imgCache,
  sharingNotesQr = false,
  onClose,
  onSelectPage,
  onClonePage,
  onMovePage,
  onDeletePage,
  onAddBlank,
  onSavePdf,
  onShareNotesQr,
  onToggleStarPage,
  onToggleDarkPdfAll,
  onOpenClassWrap,
}) => {
  if (!open) return null;

  const currentTpl = pages[curIndex]?.template || 'black';
  const hasPdf = pages.some((p) => p.type === 'pdf');
  const allPdfDark = hasPdf && pages.filter((p) => p.type === 'pdf').every((p) => !!p.darkPdf);

  return (
    <div className="fixed inset-0 z-[90] bg-[#090d14]/95 backdrop-blur-xl flex flex-col">
      <div className="h-[62px] px-4 border-b border-[#232b3b] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-white truncate">
            All Slides Overview
          </h2>
          <span className="font-mono-num text-xs text-[#8c97ab] whitespace-nowrap">
            {pages.length} {pages.length === 1 ? 'slide' : 'slides'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onAddBlank(currentTpl);
              onClose();
            }}
            className="h-10 px-3 rounded-xl bg-[#0b3d52] hover:bg-[#0e4d69] border border-[#00c4ff]/60 text-xs font-bold text-[#7fe3ff] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">New Slide</span>
          </button>

          {pages.length > 0 && (
            <>
              {hasPdf && onToggleDarkPdfAll && (
                <button
                  type="button"
                  onClick={onToggleDarkPdfAll}
                  className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap ${
                    allPdfDark
                      ? 'bg-[#2a2310] border-[#facc15]/50 text-[#fde047]'
                      : 'bg-[#161c28] hover:bg-[#1e2636] border-[#263042] text-[#eef2f7]'
                  }`}
                >
                  {allPdfDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-[#facc15]" />}
                  <span className="hidden lg:inline">{allPdfDark ? 'Light PDF' : 'Dark PDF'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onSavePdf}
                className="h-10 px-3 rounded-xl bg-[#10291e] hover:bg-[#143527] border border-[#1f5c3f] text-xs font-bold text-[#34e38c] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span className="hidden sm:inline">Save PDF</span>
              </button>
              <button
                type="button"
                disabled={sharingNotesQr}
                onClick={onShareNotesQr}
                className="h-10 px-3 rounded-xl bg-[#161c28] hover:bg-[#1e2636] border border-[#263042] text-xs font-bold text-[#eef2f7] flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <QrCode className="w-4 h-4 text-[#00c4ff]" />
                <span className="hidden md:inline">QR Notes</span>
              </button>
              {onOpenClassWrap && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenClassWrap();
                  }}
                  className="h-10 px-3 rounded-xl bg-[#161c28] hover:bg-[#1e2636] border border-[#263042] text-xs font-bold text-[#fde047] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Award className="w-4 h-4 text-[#facc15]" />
                  <span className="hidden lg:inline">Class Wrap</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close slides grid"
            className="w-10 h-10 rounded-xl bg-[#161c28] hover:bg-[#1e2636] border border-[#263042] text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 custom-scroll">
        {pages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-4 text-[#8c97ab]">
            <p className="text-sm">No slides open yet.</p>
            <button
              type="button"
              onClick={() => {
                onAddBlank('black');
                onClose();
              }}
              className="h-11 px-5 rounded-xl bg-[#00c4ff] text-[#041822] text-sm font-bold"
            >
              Create First Board
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-w-7xl mx-auto">
            {pages.map((p, idx) => {
              const active = idx === curIndex;
              const kindLabel =
                p.type === 'pdf'
                  ? 'PDF Slide'
                  : p.infinite
                  ? `Infinite ${p.template}`
                  : p.template;
              return (
                <div
                  key={p.id}
                  onClick={() => {
                    onSelectPage(idx);
                    onClose();
                  }}
                  className={`rounded-2xl bg-[#121823] border p-3 cursor-pointer transition-all flex flex-col gap-2.5 ${
                    active
                      ? 'border-[#00c4ff] ring-1 ring-[#00c4ff]/50'
                      : 'border-[#232b3b] hover:border-[#394760]'
                  }`}
                >
                  <GridThumb page={p} imgCache={imgCache} />

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-mono-num font-bold ${
                          active ? 'text-[#7fe3ff]' : 'text-white'
                        }`}
                      >
                        Slide {idx + 1}
                      </span>
                      <span aria-hidden="true" className="text-[#475569]">
                        ·
                      </span>
                      <span className="text-[#8c97ab] capitalize truncate">{kindLabel}</span>
                      {p.weakPoll && (
                        <span
                          title={`${p.weakPoll.wrongPct}% missed in Live Poll`}
                          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#fbbf24] shrink-0"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          {p.weakPoll.wrongPct}%
                        </span>
                      )}
                    </div>
                    {onToggleStarPage && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleStarPage(idx);
                        }}
                        title={p.starred ? 'Remove IMP star' : 'Mark slide as IMP'}
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                          p.starred ? 'text-[#facc15] bg-[#facc15]/15' : 'text-[#64748b] hover:text-[#facc15]'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${p.starred ? 'fill-[#facc15]' : ''}`} />
                      </button>
                    )}
                  </div>

                  <div
                    className="flex items-center justify-between gap-1 pt-1 border-t border-[#1e2636]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onClonePage(idx, true)}
                        title="Clone full slide (diagram + ink)"
                        className="h-8 px-2 rounded-lg bg-[#182132] hover:bg-[#212d42] text-[11px] font-semibold text-[#cbd5e1] flex items-center gap-1 whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#00c4ff]" />
                        Clone
                      </button>
                      <button
                        type="button"
                        onClick={() => onClonePage(idx, false)}
                        title="Clone slide background/images without pen ink"
                        className="h-8 px-2 rounded-lg bg-[#182132] hover:bg-[#212d42] text-[11px] font-semibold text-[#cbd5e1] flex items-center gap-1 whitespace-nowrap"
                      >
                        <Eraser className="w-3.5 h-3.5 text-[#10d47a]" />
                        Clean
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMovePage(idx, -1)}
                        aria-label="Move slide left"
                        className="w-8 h-8 rounded-lg bg-[#182132] hover:bg-[#212d42] disabled:opacity-30 text-[#cbd5e1] flex items-center justify-center"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => onMovePage(idx, 1)}
                        aria-label="Move slide right"
                        className="w-8 h-8 rounded-lg bg-[#182132] hover:bg-[#212d42] disabled:opacity-30 text-[#cbd5e1] flex items-center justify-center"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePage(idx)}
                        aria-label="Delete slide"
                        className="w-8 h-8 rounded-lg bg-[#27151b] hover:bg-[#381d26] text-[#ff5468] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
