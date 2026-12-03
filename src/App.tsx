import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { jsPDF } from 'jspdf';
import { Eye, MessageSquareQuote, X } from 'lucide-react';
import { BoardCanvas, type BoardCanvasHandles } from './components/BoardCanvas';
import { ClassWrapModal } from './components/ClassWrapModal';
import { FloatingDock } from './components/FloatingDock';
import { LivePollPanel } from './components/LivePollPanel';
import { ColorModal, ConfirmModal, HelpModal, TextModal } from './components/Modals';
import { OperatorConsole } from './components/OperatorConsole';
import { OfflineIndicator } from './components/PWAInstallButton';
import { QrShareModal } from './components/QrShareModal';
import { ReferencePane } from './components/ReferencePane';
import { Sidebars } from './components/Sidebars';
import { SlidesGridModal } from './components/SlidesGridModal';
import { StudyLabModal } from './components/StudyLabModal';
import { TopHeader } from './components/TopHeader';
import { apiUrl, getConfiguredServerOrigin } from './lib/apiConfig';
import type { ClassRanker, PinnedDoubt } from './shared/pollParser';
import type {
  BoardImage,
  BoardTemplate,
  BoardText,
  BrushType,
  GeometryToolKind,
  Handedness,
  PageData,
  PageSnapshot,
  PalmSensitivity,
  ShapeType,
  Stroke,
  TimelineChapter,
  ToolType,
} from './types/board';
import { ClassVideoRecorder } from './utils/classRecorder';
import { getPageContentBounds, renderPageBitmap, renderRegionBitmap } from './utils/drawing';
import {
  ACADEMY_NAME_KEY,
  clearBoardSession,
  getSavedAcademyName,
  getSavedHandedness,
  getSavedPalmSens,
  HANDEDNESS_KEY,
  loadBoardSession,
  LOGO_KEY,
  PALM_KEY,
  PALM_SENS_KEY,
  saveBoardSession,
} from './utils/storage';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const makeId = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function boardSizeForScreen(tvMode = false): { boardW: number; boardH: number } {
  const availW = Math.max(640, window.innerWidth - 12);
  const availH = Math.max(420, window.innerHeight - (tvMode ? 12 : 70));
  const baseW = 1600;
  return {
    boardW: baseW,
    boardH: clamp(Math.round((baseW * availH) / availW), 600, 4000),
  };
}

function computeFitZoom(boardW: number, boardH: number, tvMode = false): number {
  const aw = Math.max(120, window.innerWidth - 16);
  const ah = Math.max(120, window.innerHeight - (tvMode ? 16 : 74));
  return clamp(Math.min(aw / boardW, ah / boardH), 0.2, 4);
}

function createSnapshot(p: PageData): PageSnapshot {
  return {
    strokes: p.strokes.map((s) => ({
      ...s,
      pts: s.pts.map((pt) => ({ ...pt })),
    })),
    images: p.images.map((i) => ({ ...i })),
    texts: p.texts.map((t) => ({ ...t })),
  };
}

function isOperatorModeRoute(): boolean {
  const params = new URLSearchParams(window.location.search);
  return window.location.pathname.startsWith('/operator') || params.get('mode') === 'operator';
}

export default function App() {
  const [isOperatorView, setIsOperatorView] = useState<boolean>(() => isOperatorModeRoute());
  const [pages, setPages] = useState<PageData[]>([]);
  const [curIndex, setCurIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [autoFit, setAutoFit] = useState(true);

  const [tool, setTool] = useState<ToolType>('pen');
  const [shapeType, setShapeType] = useState<ShapeType>('rect');
  const [brushType, setBrushType] = useState<BrushType>('normal');
  const [brushSize, setBrushSize] = useState(5);
  const [eraserSize, setEraserSize] = useState(44);
  const [color, setColor] = useState('#f43f5e');

  const [handedness, setHandedness] = useState<Handedness>(() => getSavedHandedness());
  const [tvMode, setTvMode] = useState(false);

  const [palmEraseOn, setPalmEraseOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PALM_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [palmSensitivity, setPalmSensitivity] = useState<PalmSensitivity>(() => getSavedPalmSens());

  const [logoSrc, setLogoSrc] = useState<string>(() => {
    try {
      return localStorage.getItem(LOGO_KEY) || '/academy-logo.png';
    } catch {
      return '/academy-logo.png';
    }
  });
  const [academyName, setAcademyName] = useState<string>(() => getSavedAcademyName());

  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [splitMode, setSplitMode] = useState(false);
  const [splitRefIndex, setSplitRefIndex] = useState(0);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollRunning, setPollRunning] = useState(false);
  const [quickStartSignal, setQuickStartSignal] = useState<{ seq: number; durationSec: number } | null>(null);
  const [pinnedDoubt, setPinnedDoubt] = useState<PinnedDoubt | null>(null);
  const [unpinDoubtSeq, setUnpinDoubtSeq] = useState(0);

  // Smart Ink, Geometry Tools, QR Notes Share, and Class Recorder
  const [smartInkOn, setSmartInkOn] = useState(true);
  const [geometryTools, setGeometryTools] = useState<GeometryToolKind[]>([]);
  const [sharingNotesQr, setSharingNotesQr] = useState(false);
  const [notesQrModal, setNotesQrModal] = useState<{
    url: string;
    localBlobUrl: string;
    filename: string;
    sizeText: string;
  } | null>(null);
  const [recordingClass, setRecordingClass] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [studioDarkPdf, setStudioDarkPdf] = useState(false);
  const [classWrapState, setClassWrapState] = useState<{
    open: boolean;
    tab: 'poster' | 'revision' | 'chapters';
  }>({ open: false, tab: 'poster' });
  const [classStats, setClassStats] = useState<{
    rankers: ClassRanker[];
    streamTitle: string;
    totalPollsScored: number;
  }>({ rankers: [], streamTitle: '', totalPollsScored: 0 });
  const [chapters, setChapters] = useState<TimelineChapter[]>([]);
  const classStartAtRef = useRef<number | null>(null);

  const [helpOpen, setHelpOpen] = useState(false);
  const [slidesGridOpen, setSlidesGridOpen] = useState(false);
  const [studyLabState, setStudyLabState] = useState<{ open: boolean; tab: 'graph' | 'periodic' }>({
    open: false,
    tab: 'graph',
  });
  const [drawingActive, setDrawingActive] = useState(false);
  const [colorModalOpen, setColorModalOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    type: 'delete' | 'clear' | 'closeAll';
    pageIndex?: number;
  } | null>(null);
  const [textModal, setTextModal] = useState<{
    x: number;
    y: number;
    existing: BoardText | null;
  } | null>(null);

  const [hasSavedSession, setHasSavedSession] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimerRef = useRef<number | null>(null);
  const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const boardCanvasRefsRef = useRef<BoardCanvasHandles>({
    pdfCanvas: null,
    drawCanvas: null,
    liveCanvas: null,
  });
  const splitRefCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<ClassVideoRecorder | null>(null);

  const pdfOpenInputRef = useRef<HTMLInputElement>(null);
  const pdfAddInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const currentPage = pages[curIndex] || null;

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 2600);
  }, []);

  useEffect(() => {
    loadBoardSession().then((saved) => {
      if (saved && saved.pages.length > 0) setHasSavedSession(true);
    });
  }, []);

  useEffect(() => {
    if (!pages.length) return;
    const t = window.setTimeout(() => {
      saveBoardSession(pages, curIndex);
    }, 800);
    return () => clearTimeout(t);
  }, [pages, curIndex]);

  useEffect(() => {
    if (isOperatorView) return;
    const hasContent = pages.some(
      (p) => p.strokes.length > 0 || p.images.length > 0 || p.texts.length > 0 || p.type === 'pdf'
    );
    if (!hasContent) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [pages, isOperatorView]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    const onPopState = () => setIsOperatorView(isOperatorModeRoute());
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('popstate', onPopState);
      recorderRef.current?.stop();
    };
  }, []);

  const toggleHandedness = () => {
    setHandedness((prev) => {
      const next: Handedness = prev === 'right' ? 'left' : 'right';
      try {
        localStorage.setItem(HANDEDNESS_KEY, next);
      } catch {
        // ignore
      }
      toast(`Controls moved to ${next} side`);
      return next;
    });
  };

  const toggleTvMode = (enter: boolean) => {
    setTvMode(enter);
    if (enter) {
      setLeftOpen(false);
      setRightOpen(false);
    }
    if (currentPage && autoFit) {
      setTimeout(() => {
        setZoom(computeFitZoom(currentPage.boardW, currentPage.boardH, enter));
      }, 20);
    }
  };

  const recordChapter = useCallback((label: string, slideNum: number) => {
    const now = Date.now();
    if (classStartAtRef.current === null) {
      classStartAtRef.current = now;
      setChapters([{ id: makeId(), timeSec: 0, label: 'Class Start', slideNum: Math.max(1, slideNum) }]);
      return;
    }
    const elapsedSec = Math.max(0, Math.floor((now - classStartAtRef.current) / 1000));
    setChapters((prev) => {
      const last = prev[prev.length - 1];
      if (last && elapsedSec - last.timeSec < 4 && last.slideNum === slideNum) {
        return prev;
      }
      if (prev.length >= 60) return prev;
      return [...prev, { id: makeId(), timeSec: elapsedSec, label, slideNum }];
    });
  }, []);

  const showPage = useCallback(
    (index: number, targetPages = pages) => {
      if (index < 0 || index >= targetPages.length) return;
      const target = targetPages[index];
      setCurIndex(index);
      if (autoFit) {
        setZoom(computeFitZoom(target.boardW, target.boardH, tvMode));
      }
      recordChapter(`Slide ${index + 1}`, index + 1);
    },
    [pages, autoFit, tvMode, recordChapter]
  );

  const handleAcademyNameChange = (name: string) => {
    setAcademyName(name);
    try {
      const trimmed = name.trim();
      if (!trimmed) localStorage.removeItem(ACADEMY_NAME_KEY);
      else localStorage.setItem(ACADEMY_NAME_KEY, trimmed.slice(0, 60));
    } catch {
      // ignore
    }
  };

  const addBlankPage = useCallback(
    (template: BoardTemplate = 'black') => {
      const { boardW, boardH } = boardSizeForScreen(tvMode);
      const newPage: PageData = {
        id: makeId(),
        type: 'blank',
        template,
        boardW,
        boardH,
        infinite: true,
        panX: 0,
        panY: 0,
        strokes: [],
        images: [],
        texts: [],
        history: [],
        redo: [],
      };

      const nextIndex = pages.length ? curIndex + 1 : 0;
      setPages((prev) => {
        if (!prev.length) return [newPage];
        const copy = [...prev];
        copy.splice(curIndex + 1, 0, newPage);
        return copy;
      });
      setCurIndex(nextIndex);
      setAutoFit(false);
      setZoom(1);
      recordChapter(`Slide ${nextIndex + 1}`, nextIndex + 1);

      if (template === 'black' && (color.toLowerCase() === '#000000' || color.toLowerCase() === '#0f172a')) {
        setColor('#ffffff');
      } else if (template !== 'black' && color.toLowerCase() === '#ffffff') {
        setColor('#0f172a');
      }
    },
    [pages.length, curIndex, color, tvMode, recordChapter]
  );

  const handlePanChange = useCallback((pageId: string, panX: number, panY: number) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, panX, panY } : p))
    );
  }, []);

  const handleToggleInfinite = useCallback(() => {
    if (!currentPage || currentPage.type !== 'blank') return;
    const nextInf = !currentPage.infinite;
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === curIndex
          ? { ...p, infinite: nextInf, panX: nextInf ? p.panX || 0 : 0, panY: nextInf ? p.panY || 0 : 0 }
          : p
      )
    );
    if (!nextInf) {
      setAutoFit(true);
      setZoom(computeFitZoom(currentPage.boardW, currentPage.boardH, tvMode));
    } else {
      setAutoFit(false);
      setZoom(1);
    }
    toast(nextInf ? 'Infinite 2D Canvas ON' : 'Fixed Page Frame ON');
  }, [currentPage, curIndex, tvMode, toast]);

  const handleClonePage = useCallback(
    async (idx: number, keepInk: boolean) => {
      const src = pages[idx];
      if (!src) return;
      let cloned: PageData;
      if (src.type === 'pdf' && !keepInk) {
        cloned = {
          ...src,
          id: makeId(),
          strokes: [],
          history: [],
          redo: [],
        };
      } else {
        cloned = {
          ...src,
          id: makeId(),
          strokes: keepInk
            ? src.strokes.map((s) => ({ ...s, pts: s.pts.map((pt) => ({ ...pt })) }))
            : [],
          images: src.images.map((im) => ({ ...im })),
          texts: src.texts.map((t) => ({ ...t })),
          history: [],
          redo: [],
        };
      }
      const nextIdx = idx + 1;
      setPages((prev) => {
        const copy = [...prev];
        copy.splice(nextIdx, 0, cloned);
        return copy;
      });
      setCurIndex(nextIdx);
      toast(keepInk ? 'Slide cloned' : 'Clean slide cloned (pen ink cleared)');
    },
    [pages, toast]
  );

  const handleToggleSplitMode = () => {
    if (!pages.length) return;
    if (splitMode) {
      setSplitMode(false);
      return;
    }
    setSplitRefIndex(curIndex);
    setSplitMode(true);
    setAutoFit(true);
    if (pages[curIndex]?.type === 'pdf') {
      if (pages[curIndex + 1]?.type === 'blank') {
        setCurIndex(curIndex + 1);
      } else {
        addBlankPage('black');
      }
    }
    toast('50/50 Split Board ON — slide left, solve right');
  };

  // Snip-to-Board: crops selected region from PDF or current board (including infinite canvas)
  const handleSnipRegion = useCallback(
    async (sourcePage: PageData, rect: { x: number; y: number; w: number; h: number }) => {
      toast('Copying selection to new board...');
      try {
        let dataUrl: string;
        if (sourcePage.infinite && sourcePage.type === 'blank') {
          const regionCanvas = await renderRegionBitmap(
            sourcePage,
            rect,
            Math.max(900, Math.min(1800, Math.round(rect.w * 2))),
            imgCacheRef.current
          );
          dataUrl = regionCanvas.toDataURL('image/png');
        } else {
          const renderW = Math.max(1600, sourcePage.boardW * 2);
          const fullCanvas = await renderPageBitmap(sourcePage, renderW, imgCacheRef.current);
          const scale = fullCanvas.width / sourcePage.boardW;

          const sx = Math.max(0, Math.round(rect.x * scale));
          const sy = Math.max(0, Math.round(rect.y * scale));
          const sw = Math.max(1, Math.min(fullCanvas.width - sx, Math.round(rect.w * scale)));
          const sh = Math.max(1, Math.min(fullCanvas.height - sy, Math.round(rect.h * scale)));

          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = sw;
          cropCanvas.height = sh;
          cropCanvas.getContext('2d')?.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
          dataUrl = cropCanvas.toDataURL('image/png');
        }

        const img = new Image();
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = dataUrl;
        });
        imgCacheRef.current.set(dataUrl, img);

        const { boardW, boardH } = boardSizeForScreen(tvMode);
        const fitScale = Math.min((boardW * 0.86) / rect.w, (boardH * 0.48) / rect.h, 2.2);
        const w = rect.w * fitScale;
        const h = rect.h * fitScale;

        const newPage: PageData = {
          id: makeId(),
          type: 'blank',
          template: sourcePage.type === 'pdf' ? 'black' : sourcePage.template,
          boardW,
          boardH,
          infinite: true,
          panX: 0,
          panY: 0,
          strokes: [],
          images: [
            {
              id: makeId(),
              src: dataUrl,
              x: (boardW - w) / 2,
              y: 36,
              w,
              h,
            },
          ],
          texts: [],
          history: [],
          redo: [],
          hasMcqPoll: true,
        };

        const nextIdx = curIndex + 1;
        setPages((prev) => {
          const copy = [...prev];
          copy.splice(nextIdx, 0, newPage);
          return copy;
        });
        setCurIndex(nextIdx);
        setAutoFit(false);
        setZoom(1);
        setTool('pen');
        recordChapter(`Question ${nextIdx + 1} (Snip)`, nextIdx + 1);
        if (newPage.template === 'black' && (color.toLowerCase() === '#000000' || color.toLowerCase() === '#0f172a')) {
          setColor('#ffffff');
        }
        toast('Question clipped to board — ready to solve or start Poll!');
      } catch (err) {
        console.error(err);
        toast('Failed to snip selection');
      }
    },
    [curIndex, tvMode, color, toast, recordChapter]
  );

  const handleUpdateBoardItems = useCallback(
    (
      pageId: string,
      patch: { strokes?: Stroke[]; images?: BoardImage[]; texts?: BoardText[] },
      recordHistory: boolean
    ) => {
      setPages((prev) =>
        prev.map((p) => {
          if (p.id !== pageId) return p;
          const nextHist = recordHistory ? [...p.history, createSnapshot(p)].slice(-40) : p.history;
          return {
            ...p,
            history: nextHist,
            redo: recordHistory ? [] : p.redo,
            strokes: patch.strokes ?? p.strokes,
            images: patch.images ?? p.images,
            texts: patch.texts ?? p.texts,
          };
        })
      );
    },
    []
  );

  const handleAddTextDirect = useCallback((pageId: string, txt: Omit<BoardText, 'id'>) => {
    const fullTxt: BoardText = { id: makeId(), ...txt };
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId
          ? {
              ...p,
              history: [...p.history, createSnapshot(p)].slice(-40),
              redo: [],
              texts: [...p.texts, fullTxt],
            }
          : p
      )
    );
  }, []);

  const handleToggleGeometryTool = useCallback((gt: GeometryToolKind) => {
    setGeometryTools((prev) =>
      prev.includes(gt) ? prev.filter((item) => item !== gt) : [...prev, gt]
    );
  }, []);

  const handleToggleDarkPdf = useCallback(() => {
    const pdfPages = pages.filter((p) => p.type === 'pdf');
    const activePdfDark =
      currentPage?.type === 'pdf'
        ? !!currentPage.darkPdf
        : pdfPages.length > 0
        ? pdfPages.every((p) => !!p.darkPdf)
        : studioDarkPdf;
    const nextDark = !activePdfDark;
    setStudioDarkPdf(nextDark);
    setPages((prev) => prev.map((p) => (p.type === 'pdf' ? { ...p, darkPdf: nextDark } : p)));
    if (nextDark && (color.toLowerCase() === '#000000' || color.toLowerCase() === '#0f172a')) {
      setColor('#ffffff');
    } else if (!nextDark && color.toLowerCase() === '#ffffff') {
      setColor('#0f172a');
    }
    toast(nextDark ? 'Studio Dark-Mode PDF ON' : 'Normal Light PDF restored');
  }, [currentPage, pages, studioDarkPdf, color, toast]);

  const handleToggleStarPage = useCallback(
    (idx: number) => {
      setPages((prev) =>
        prev.map((p, i) => {
          if (i !== idx) return p;
          const next = !p.starred;
          toast(next ? `Slide ${idx + 1} marked IMP ★` : `Removed IMP star from Slide ${idx + 1}`);
          return { ...p, starred: next };
        })
      );
    },
    [toast]
  );

  const handlePollEvaluated = useCallback(
    (info: { question: string; wrongPct: number; totalVotes: number; correctKey: string }) => {
      if (info.wrongPct >= 55 && info.totalVotes > 0 && pages[curIndex]) {
        setPages((prev) =>
          prev.map((p, idx) =>
            idx === curIndex
              ? {
                  ...p,
                  weakPoll: {
                    question: info.question,
                    wrongPct: info.wrongPct,
                    totalVotes: info.totalVotes,
                    markedAt: Date.now(),
                  },
                }
              : p
          )
        );
        toast(`Weak Topic Alert: ${info.wrongPct}% missed — tagged for Revision PDF`);
      }
    },
    [curIndex, pages, toast]
  );

  const handleQuickStartMcqPoll = useCallback(
    (durationSec: number) => {
      setPollOpen(true);
      setQuickStartSignal((prev) => ({ seq: (prev?.seq || 0) + 1, durationSec }));
      recordChapter(`MCQ Poll · Slide ${curIndex + 1}`, curIndex + 1);
    },
    [curIndex, recordChapter]
  );

  const handleChangeTemplate = (tpl: BoardTemplate) => {
    if (!currentPage || currentPage.type !== 'blank') return;
    setPages((prev) =>
      prev.map((p, idx) => (idx === curIndex ? { ...p, template: tpl } : p))
    );
    if (tpl === 'black' && (color.toLowerCase() === '#000000' || color.toLowerCase() === '#0f172a')) {
      setColor('#ffffff');
    } else if (tpl !== 'black' && color.toLowerCase() === '#ffffff') {
      setColor('#0f172a');
    }
  };

  const resumeSavedSession = async () => {
    const saved = await loadBoardSession();
    if (!saved || !saved.pages.length) {
      setHasSavedSession(false);
      toast('No saved class found');
      return;
    }
    const restored: PageData[] = saved.pages.map((p) => ({
      ...p,
      type: 'blank',
      history: [],
      redo: [],
    }));
    const idx = clamp(saved.cur || 0, 0, restored.length - 1);
    setPages(restored);
    setCurIndex(idx);
    setAutoFit(true);
    setZoom(computeFitZoom(restored[idx].boardW, restored[idx].boardH, tvMode));
    toast(`Resumed ${restored.length} saved page${restored.length > 1 ? 's' : ''}`);
  };

  const handleUploadLogo = (file: File) => {
    const rd = new FileReader();
    rd.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const max = 256;
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * s));
        const h = Math.max(1, Math.round(img.height * s));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d')?.drawImage(img, 0, 0, w, h);
        const data = c.toDataURL('image/png');
        setLogoSrc(data);
        try {
          localStorage.setItem(LOGO_KEY, data);
          toast('Logo updated');
        } catch {
          toast('Logo updated (too large to persist)');
        }
      };
      img.onerror = () => toast('Could not load logo image');
      img.src = String(ev.target?.result || '');
    };
    rd.readAsDataURL(file);
  };

  const handlePushHistory = useCallback((pageId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        const nextHist = [...p.history, createSnapshot(p)];
        if (nextHist.length > 40) nextHist.shift();
        return { ...p, history: nextHist, redo: [] };
      })
    );
  }, []);

  const handlePopHistory = useCallback((pageId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId || !p.history.length) return p;
        return { ...p, history: p.history.slice(0, -1) };
      })
    );
  }, []);

  const handleCommitStroke = useCallback((pageId: string, stroke: Stroke) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, strokes: [...p.strokes, stroke] } : p))
    );
  }, []);

  const handleUpdateImage = useCallback(
    (pageId: string, imgId: string, patch: Partial<BoardImage>, recordHistory: boolean) => {
      setPages((prev) =>
        prev.map((p) => {
          if (p.id !== pageId) return p;
          const nextHist = recordHistory ? [...p.history, createSnapshot(p)].slice(-40) : p.history;
          return {
            ...p,
            history: nextHist,
            redo: recordHistory ? [] : p.redo,
            images: p.images.map((im) => (im.id === imgId ? { ...im, ...patch } : im)),
          };
        })
      );
    },
    []
  );

  const handleDeleteImage = useCallback((pageId: string, imgId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          history: [...p.history, createSnapshot(p)].slice(-40),
          redo: [],
          images: p.images.filter((im) => im.id !== imgId),
        };
      })
    );
  }, []);

  const handleUpdateTextPos = useCallback(
    (pageId: string, txtId: string, x: number, y: number, recordHistory: boolean) => {
      setPages((prev) =>
        prev.map((p) => {
          if (p.id !== pageId) return p;
          const nextHist = recordHistory ? [...p.history, createSnapshot(p)].slice(-40) : p.history;
          return {
            ...p,
            history: nextHist,
            redo: recordHistory ? [] : p.redo,
            texts: p.texts.map((t) => (t.id === txtId ? { ...t, x, y } : t)),
          };
        })
      );
    },
    []
  );

  const handleDeleteText = useCallback((pageId: string, txtId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          history: [...p.history, createSnapshot(p)].slice(-40),
          redo: [],
          texts: p.texts.filter((t) => t.id !== txtId),
        };
      })
    );
  }, []);

  const handleUndo = useCallback(() => {
    if (!currentPage || !currentPage.history.length) return;
    setPages((prev) =>
      prev.map((p, idx) => {
        if (idx !== curIndex || !p.history.length) return p;
        const last = p.history[p.history.length - 1];
        return {
          ...p,
          strokes: last.strokes,
          images: last.images,
          texts: last.texts,
          history: p.history.slice(0, -1),
          redo: [...p.redo, createSnapshot(p)],
        };
      })
    );
  }, [currentPage, curIndex]);

  const handleRedo = useCallback(() => {
    if (!currentPage || !currentPage.redo.length) return;
    setPages((prev) =>
      prev.map((p, idx) => {
        if (idx !== curIndex || !p.redo.length) return p;
        const nextSnap = p.redo[p.redo.length - 1];
        return {
          ...p,
          strokes: nextSnap.strokes,
          images: nextSnap.images,
          texts: nextSnap.texts,
          history: [...p.history, createSnapshot(p)],
          redo: p.redo.slice(0, -1),
        };
      })
    );
  }, [currentPage, curIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') {
          setTextModal(null);
          setColorModalOpen(false);
        }
        return;
      }
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape') {
        setTextModal(null);
        setColorModalOpen(false);
        setConfirmState(null);
        setHelpOpen(false);
        if (tvMode) toggleTvMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, tvMode]);

  const loadPDFs = async (files: FileList | null, append: boolean) => {
    if (!files || !files.length) return;
    toast('Loading PDF...');
    try {
      const added: PageData[] = [];
      for (const f of Array.from(files)) {
        const buf = await f.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: buf }).promise;
        for (let i = 1; i <= doc.numPages; i++) {
          const pg = await doc.getPage(i);
          const vp = pg.getViewport({ scale: 1 });
          added.push({
            id: makeId(),
            type: 'pdf',
            template: 'white',
            darkPdf: studioDarkPdf,
            pdfDoc: doc,
            pageNum: i,
            boardW: vp.width,
            boardH: vp.height,
            strokes: [],
            images: [],
            texts: [],
            history: [],
            redo: [],
          });
        }
      }
      if (!added.length) {
        toast('This PDF has no pages');
        return;
      }
      const targetIdx = append ? pages.length : 0;
      setPages((prev) => (append ? [...prev, ...added] : added));
      setCurIndex(targetIdx);
      setAutoFit(true);
      setZoom(computeFitZoom(added[0].boardW, added[0].boardH, tvMode));
      setLeftOpen(false);
      recordChapter(`PDF Slide ${targetIdx + 1}`, targetIdx + 1);
      toast(`${added.length} PDF page${added.length > 1 ? 's' : ''} loaded`);
    } catch (err) {
      console.error(err);
      toast('Could not open PDF (file may be corrupt or password-protected)');
    }
  };

  const insertDataUrlToCurrentBoard = useCallback(
    (src: string, msg = 'Added to board') => {
      if (!currentPage) {
        toast('Open a board first');
        return;
      }
      const img = new Image();
      img.onload = () => {
        imgCacheRef.current.set(src, img);
        let w = img.naturalWidth || 420;
        let h = img.naturalHeight || 280;
        const viewW = currentPage.infinite ? window.innerWidth / zoom : currentPage.boardW;
        const viewH = currentPage.infinite
          ? Math.max(400, window.innerHeight - 60) / zoom
          : currentPage.boardH;
        const s = Math.min((viewW * 0.62) / w, (viewH * 0.62) / h, 1);
        w *= s;
        h *= s;
        const cx = currentPage.infinite ? (currentPage.panX || 0) + viewW / 2 : viewW / 2;
        const cy = currentPage.infinite ? (currentPage.panY || 0) + viewH / 2 : viewH / 2;
        const newImg: BoardImage = {
          id: makeId(),
          src,
          x: cx - w / 2,
          y: cy - h / 2,
          w,
          h,
        };
        setPages((prev) =>
          prev.map((p, idx) =>
            idx === curIndex
              ? {
                  ...p,
                  history: [...p.history, createSnapshot(p)].slice(-40),
                  redo: [],
                  images: [...p.images, newImg],
                }
              : p
          )
        );
        setTool('select');
        setLeftOpen(false);
        toast(msg);
      };
      img.onerror = () => toast('Failed to load image');
      img.src = src;
    },
    [currentPage, curIndex, zoom, toast]
  );

  // Direct Clipboard Paste (Ctrl+V / Paste Image or Text directly onto current viewport)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        !currentPage
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          e.preventDefault();
          const rd = new FileReader();
          rd.onload = (ev) => {
            const src = String(ev.target?.result || '');
            if (src) insertDataUrlToCurrentBoard(src, 'Image pasted onto board');
          };
          rd.readAsDataURL(blob);
          return;
        }
      }

      const txt = e.clipboardData?.getData('text/plain')?.trim();
      if (txt) {
        e.preventDefault();
        const viewW = currentPage.infinite ? window.innerWidth / zoom : currentPage.boardW;
        const viewH = currentPage.infinite
          ? Math.max(400, window.innerHeight - 60) / zoom
          : currentPage.boardH;
        const cx = currentPage.infinite ? (currentPage.panX || 0) + viewW / 2 : viewW / 2;
        const cy = currentPage.infinite ? (currentPage.panY || 0) + viewH / 2 : viewH / 2;
        const txtColor =
          currentPage.template === 'black' && (color === '#0f172a' || color === '#000000')
            ? '#ffffff'
            : color;
        handleAddTextDirect(currentPage.id, {
          text: txt.slice(0, 600),
          x: cx - 180,
          y: cy - 30,
          size: 32,
          color: txtColor,
        });
        setTool('select');
        toast('Text pasted onto board');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [currentPage, zoom, color, insertDataUrlToCurrentBoard, handleAddTextDirect, toast]);

  const handleInsertImage = (file: File) => {
    if (!currentPage) {
      toast('Open a board first');
      return;
    }
    const rd = new FileReader();
    rd.onload = (ev) => {
      const src = String(ev.target?.result || '');
      if (src) insertDataUrlToCurrentBoard(src, 'Image added — drag corners to resize');
    };
    rd.readAsDataURL(file);
  };

  const buildNotesPdfDoc = async (targetPages: PageData[] = pages, labelPrefix?: string) => {
    const todayLabel = new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const brandName = (academyName || 'Aaj to Kal Academy').trim();

    let logoImg: HTMLImageElement | null = null;
    if (logoSrc) {
      logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
        const im = new Image();
        im.onload = () => resolve(im.naturalWidth > 0 ? im : null);
        im.onerror = () => resolve(null);
        im.src = logoSrc;
      });
    }

    const exportedCanvases: Array<{ canvas: HTMLCanvasElement; isDark: boolean; impTag?: string }> = [];

    for (let i = 0; i < targetPages.length; i++) {
      const p = targetPages[i];
      const isDark = p.template === 'black' || (p.type === 'pdf' && !!p.darkPdf);
      const impTag = p.weakPoll
        ? `IMP · ${p.weakPoll.wrongPct}% Missed`
        : p.starred
        ? 'IMP ★'
        : undefined;

      if (p.infinite && p.type === 'blank') {
        const b = getPageContentBounds(p);
        const spanW = b.hasContent ? b.maxX - b.minX : p.boardW;
        const spanH = b.hasContent ? b.maxY - b.minY : p.boardH;
        if (b.hasContent && (spanW > 2400 || spanH > 1500)) {
          const tileW = 1600;
          const tileH = 960;
          const startX = Math.floor((b.minX - 60) / tileW) * tileW;
          const startY = Math.floor((b.minY - 60) / tileH) * tileH;
          for (let ty = startY; ty < b.maxY + 40; ty += tileH) {
            for (let tx = startX; tx < b.maxX + 40; tx += tileW) {
              const c = await renderRegionBitmap(
                p,
                { x: tx, y: ty, w: tileW, h: tileH },
                1600,
                imgCacheRef.current
              );
              exportedCanvases.push({ canvas: c, isDark, impTag });
            }
          }
          continue;
        }
      }
      const c = await renderPageBitmap(p, 1600, imgCacheRef.current);
      exportedCanvases.push({ canvas: c, isDark, impTag });
    }

    let doc: jsPDF | null = null;
    const totalExportPages = exportedCanvases.length;

    for (let idx = 0; idx < totalExportPages; idx++) {
      const { canvas: c, isDark, impTag } = exportedCanvases[idx];
      const ctx = c.getContext('2d');
      if (ctx) {
        const barH = Math.max(38, Math.round(c.height * 0.044));
        const padX = Math.round(c.width * 0.02);
        const y0 = c.height - barH;
        ctx.save();
        ctx.fillStyle = isDark ? 'rgba(11, 14, 20, 0.84)' : 'rgba(241, 245, 249, 0.90)';
        ctx.fillRect(0, y0, c.width, barH);
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.lineTo(c.width, y0);
        ctx.stroke();

        let textX = padX;
        if (logoImg) {
          const logoSz = Math.round(barH * 0.68);
          const ly = y0 + (barH - logoSz) / 2;
          try {
            ctx.drawImage(logoImg, padX, ly, logoSz, logoSz);
            textX += logoSz + 10;
          } catch {
            // ignore
          }
        }

        const fs = Math.max(14, Math.round(barH * 0.42));
        ctx.font = `700 ${fs}px 'Plus Jakarta Sans', sans-serif`;
        ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(labelPrefix ? `${brandName}  ·  ${labelPrefix}` : brandName, textX, y0 + barH / 2);

        ctx.font = `600 ${Math.round(fs * 0.9)}px 'JetBrains Mono', monospace`;
        ctx.fillStyle = impTag ? (isDark ? '#fde047' : '#b45309') : isDark ? '#94a3b8' : '#475569';
        ctx.textAlign = 'right';
        ctx.fillText(
          `${impTag ? `${impTag}  ·  ` : ''}${todayLabel}  ·  Page ${idx + 1} / ${totalExportPages}`,
          c.width - padX,
          y0 + barH / 2
        );
        ctx.restore();
      }

      const orient = c.width >= c.height ? 'landscape' : 'portrait';
      if (!doc) {
        doc = new jsPDF({ orientation: orient, unit: 'pt', format: [c.width, c.height] });
        doc.setProperties({
          title: labelPrefix ? `${brandName} - ${labelPrefix}` : brandName,
          creator: brandName,
        });
      } else {
        doc.addPage([c.width, c.height], orient);
      }
      doc.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, c.width, c.height);
    }
    return doc;
  };

  const handleSavePdf = async (targetPages: PageData[] = pages, labelPrefix?: string) => {
    if (!targetPages.length) {
      toast('No pages to save');
      return;
    }
    toast(labelPrefix ? `Exporting ${labelPrefix}...` : 'Exporting PDF...');
    try {
      const doc = await buildNotesPdfDoc(targetPages, labelPrefix);
      const suffix = labelPrefix ? `_${labelPrefix.replace(/[^a-zA-Z0-9]+/g, '_')}` : '';
      const fname = `${(academyName || 'Aaj_to_Kal_Academy').replace(/[^a-zA-Z0-9]+/g, '_')}${suffix}.pdf`;
      doc?.save(fname);
      toast('PDF saved successfully');
    } catch (err) {
      console.error(err);
      toast('Failed to save PDF');
    }
  };

  const handleShareNotesQr = async (targetPages: PageData[] = pages, labelPrefix?: string) => {
    if (!targetPages.length || sharingNotesQr) {
      toast('Add or select slides first');
      return;
    }
    setSharingNotesQr(true);
    toast('Generating student PDF QR...');
    try {
      const doc = await buildNotesPdfDoc(targetPages, labelPrefix);
      if (!doc) throw new Error('Empty PDF');
      const pdfBlob = doc.output('blob');
      const suffix = labelPrefix ? labelPrefix.replace(/[^a-zA-Z0-9]+/g, '_') : 'Notes';
      const safeName = `${(academyName || 'Aaj_to_Kal_Academy').replace(/[^a-zA-Z0-9]+/g, '_')}_${suffix}.pdf`;
      const res = await fetch(apiUrl(`/api/notes/share?name=${encodeURIComponent(safeName)}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf' },
        body: pdfBlob,
      });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        throw new Error('Server unreachable for QR link. Try Save PDF directly.');
      }
      const data = (await res.json()) as {
        notesPagePath?: string;
        downloadPath?: string;
        sizeBytes?: number;
        filename?: string;
        error?: string;
      };
      if (!res.ok || (!data.notesPagePath && !data.downloadPath)) {
        throw new Error(data.error || 'Could not upload PDF for QR sharing');
      }
      const serverBase = getConfiguredServerOrigin() || window.location.origin;
      const targetPath = data.notesPagePath || data.downloadPath || '';
      const fullUrl = `${serverBase.replace(/\/+$/, '')}${targetPath}`;
      const localBlobUrl = URL.createObjectURL(pdfBlob);
      const mb = ((data.sizeBytes || pdfBlob.size) / (1024 * 1024)).toFixed(2);
      setNotesQrModal((prev) => {
        if (prev?.localBlobUrl) URL.revokeObjectURL(prev.localBlobUrl);
        return {
          url: fullUrl,
          localBlobUrl,
          filename: data.filename || safeName,
          sizeText: `${targetPages.length} slides · ${mb} MB · Valid 12 hrs`,
        };
      });
      setLeftOpen(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create Notes QR');
    } finally {
      setSharingNotesQr(false);
    }
  };

  const handleToggleRecording = async () => {
    if (recordingClass && recorderRef.current) {
      recorderRef.current.stop();
      setRecordingClass(false);
      setRecordingPaused(false);
      return;
    }
    if (!currentPage) {
      toast('Open a board first to record');
      return;
    }
    try {
      const rec = new ClassVideoRecorder({
        getCompositeElements: () => ({
          pdfCanvas: boardCanvasRefsRef.current.pdfCanvas,
          drawCanvas: boardCanvasRefsRef.current.drawCanvas,
          liveCanvas: boardCanvasRefsRef.current.liveCanvas,
          refCanvas: splitMode ? splitRefCanvasRef.current : null,
        }),
        onTick: (sec) => setRecordingSec(sec),
        onStop: (filename, errMsg) => {
          setRecordingClass(false);
          setRecordingPaused(false);
          setRecordingSec(0);
          recorderRef.current = null;
          if (errMsg) toast(errMsg);
          else if (filename) toast(`Saved class recording: ${filename}`);
        },
      });
      recorderRef.current = rec;
      const { hasAudio } = await rec.start();
      classStartAtRef.current = Date.now();
      setChapters([{ id: makeId(), timeSec: 0, label: `Slide ${curIndex + 1} · Class Start`, slideNum: curIndex + 1 }]);
      setRecordingSec(0);
      setRecordingPaused(false);
      setRecordingClass(true);
      toast(hasAudio ? 'Recording voice + board...' : 'Recording board (mic muted/denied)');
    } catch (err) {
      recorderRef.current = null;
      setRecordingClass(false);
      setRecordingPaused(false);
      toast(err instanceof Error ? err.message : 'Could not start class recording');
    }
  };

  const handleTogglePauseRecording = () => {
    const rec = recorderRef.current;
    if (!recordingClass || !rec) return;
    if (rec.isPaused()) {
      rec.resume();
      setRecordingPaused(false);
      toast('Recording resumed');
    } else {
      rec.pause();
      setRecordingPaused(true);
      toast('Recording paused');
    }
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        try {
          await (screen.orientation as { lock?: (o: string) => Promise<void> }).lock?.('landscape');
        } catch {
          // ignore
        }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      toast('Fullscreen is blocked by this browser');
    }
  };

  const handleConfirmAction = () => {
    if (!confirmState) return;
    if (confirmState.type === 'delete' && confirmState.pageIndex != null) {
      const delIdx = confirmState.pageIndex;
      const next = pages.filter((_, idx) => idx !== delIdx);
      setPages(next);
      if (!next.length) {
        clearBoardSession();
        setHasSavedSession(false);
        setCurIndex(0);
        setSplitMode(false);
        setSplitRefIndex(0);
        setTvMode(false);
      } else {
        const nextCur = curIndex > delIdx ? curIndex - 1 : Math.min(curIndex, next.length - 1);
        setCurIndex(nextCur);
        setSplitRefIndex((r) => clamp(r, 0, next.length - 1));
        if (autoFit) setZoom(computeFitZoom(next[nextCur].boardW, next[nextCur].boardH, tvMode));
      }
    } else if (confirmState.type === 'clear' && currentPage) {
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === curIndex
            ? {
                ...p,
                history: [...p.history, createSnapshot(p)].slice(-40),
                redo: [],
                strokes: [],
                images: [],
                texts: [],
              }
            : p
        )
      );
    } else if (confirmState.type === 'closeAll') {
      setPages([]);
      setCurIndex(0);
      setZoom(1);
      setAutoFit(true);
      setLeftOpen(false);
      setSplitMode(false);
      setSplitRefIndex(0);
      setTvMode(false);
      clearBoardSession();
      setHasSavedSession(false);
    }
    setConfirmState(null);
  };

  const handleConfirmText = (text: string, size: number) => {
    if (!textModal || !currentPage) {
      setTextModal(null);
      return;
    }
    const { x, y, existing } = textModal;
    setPages((prev) =>
      prev.map((p, idx) => {
        if (idx !== curIndex) return p;
        const nextHist = [...p.history, createSnapshot(p)].slice(-40);
        if (existing) {
          return {
            ...p,
            history: nextHist,
            redo: [],
            texts: p.texts.map((t) => (t.id === existing.id ? { ...t, text, size, color } : t)),
          };
        }
        const newTxt: BoardText = { id: makeId(), text, x, y, size, color };
        return {
          ...p,
          history: nextHist,
          redo: [],
          texts: [...p.texts, newTxt],
        };
      })
    );
    setTextModal(null);
  };

  const movePage = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(i, 1);
      copy.splice(j, 0, moved);
      return copy;
    });
    if (curIndex === i) setCurIndex(j);
    else if (curIndex === j) setCurIndex(i);
  };

  const fitCurrentZoom = () => {
    if (!currentPage) return;
    setAutoFit(true);
    setZoom(computeFitZoom(currentPage.boardW, currentPage.boardH, tvMode));
  };

  const navigateToOperator = useCallback((roomCode?: string, pin?: string) => {
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.searchParams.set('mode', 'operator');
    if (roomCode) url.searchParams.set('room', roomCode);
    if (pin) url.searchParams.set('pin', pin);
    window.history.pushState({}, '', url.toString());
    setIsOperatorView(true);
  }, []);

  const navigateToBoard = useCallback(() => {
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.searchParams.delete('mode');
    url.searchParams.delete('room');
    url.searchParams.delete('pin');
    window.history.pushState({}, '', url.toString());
    setIsOperatorView(false);
  }, []);

  return (
    <>
      {isOperatorView && <OperatorConsole onBackToBoard={navigateToBoard} />}
      <div
        className={`h-screen h-[100dvh] w-screen flex flex-col bg-[#0b0e14] text-[#eef2f7] overflow-hidden ${
          isOperatorView ? 'hidden' : ''
        }`}
      >
      {!tvMode ? (
        <TopHeader
          logoSrc={logoSrc}
          academyName={academyName}
          onUploadLogo={handleUploadLogo}
          onToggleLeftSidebar={() => {
            setLeftOpen((o) => !o);
            setRightOpen(false);
          }}
          onToggleRightSidebar={() => {
            setRightOpen((o) => !o);
            setLeftOpen(false);
          }}
          leftOpen={leftOpen}
          rightOpen={rightOpen}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onOpenHelp={() => setHelpOpen(true)}
          onTogglePoll={() => setPollOpen((o) => !o)}
          pollRunning={pollRunning}
          pollOpen={pollOpen}
          handedness={handedness}
          onToggleHandedness={toggleHandedness}
          hasPages={pages.length > 0}
          isPdfPage={currentPage?.type === 'pdf'}
          isDarkPdf={!!currentPage?.darkPdf}
          onToggleDarkPdf={handleToggleDarkPdf}
          onOpenClassWrap={() => setClassWrapState({ open: true, tab: 'poster' })}
          splitMode={splitMode}
          onToggleSplitMode={handleToggleSplitMode}
          onEnterTvMode={() => toggleTvMode(true)}
          recordingClass={recordingClass}
          recordingPaused={recordingPaused}
          recordingSec={recordingSec}
          onToggleRecording={handleToggleRecording}
          onTogglePauseRecording={handleTogglePauseRecording}
        />
      ) : (
        <button
          type="button"
          onClick={() => toggleTvMode(false)}
          title="Show top bar"
          aria-label="Show top bar"
          className={`fixed top-2.5 z-50 h-9 px-3 rounded-xl bg-[#0e121a]/85 border border-[#283246] text-xs font-bold text-[#cbd5e1] flex items-center gap-1.5 backdrop-blur-md shadow-lg hover:text-white ${
            handedness === 'left' ? 'left-3' : 'right-3'
          }`}
        >
          <Eye className="w-3.5 h-3.5 text-[#00c4ff]" />
          <span>Menu</span>
        </button>
      )}

      <div className="flex-1 flex flex-col md:flex-row min-h-0 relative">
        {splitMode && pages.length > 0 && (
          <ReferencePane
            pages={pages}
            refIndex={clamp(splitRefIndex, 0, pages.length - 1)}
            curIndex={curIndex}
            imgCache={imgCacheRef.current}
            onChangeRefIndex={(idx) => setSplitRefIndex(idx)}
            onPinCurrentPage={() => setSplitRefIndex(curIndex)}
            onAddSolveBlank={() => addBlankPage('black')}
            onClipMcqRegion={handleSnipRegion}
            refCanvasOutRef={splitRefCanvasRef}
            onClose={() => setSplitMode(false)}
          />
        )}

        <BoardCanvas
          page={currentPage}
          zoom={zoom}
          autoFit={autoFit}
          onZoomChange={(nz, isFit) => {
            setAutoFit(isFit);
            setZoom(nz);
          }}
          onPanChange={handlePanChange}
          handedness={handedness}
          onDrawingActiveChange={setDrawingActive}
          tool={tool}
          shapeType={shapeType}
          color={color}
          brushSize={brushSize}
          brushType={brushType}
          eraserSize={eraserSize}
          palmEraseOn={palmEraseOn}
          palmSensitivity={palmSensitivity}
          smartInkOn={smartInkOn}
          onSmartInkSnap={(lbl) => toast(`Smart Ink: ${lbl}`)}
          geometryTools={geometryTools}
          onToggleGeometryTool={handleToggleGeometryTool}
          logoSrc={logoSrc}
          academyName={academyName}
          splitMode={splitMode}
          hasSavedSession={hasSavedSession}
          onResumeSession={resumeSavedSession}
          onAddBlank={addBlankPage}
          onTriggerOpenPdf={() => pdfOpenInputRef.current?.click()}
          onPushHistory={handlePushHistory}
          onPopHistory={handlePopHistory}
          onCommitStroke={handleCommitStroke}
          onAddTextDirect={handleAddTextDirect}
          onSnipRegion={handleSnipRegion}
          onUpdateBoardItems={handleUpdateBoardItems}
          onQuickStartMcqPoll={handleQuickStartMcqPoll}
          onOpenTextModal={(x, y, existing) => setTextModal({ x, y, existing })}
          onUpdateImage={handleUpdateImage}
          onDeleteImage={handleDeleteImage}
          onUpdateTextPos={handleUpdateTextPos}
          onDeleteText={handleDeleteText}
          onBoardInteraction={() => {
            if (leftOpen || rightOpen) {
              setLeftOpen(false);
              setRightOpen(false);
            }
          }}
          canvasRefsHandle={boardCanvasRefsRef}
        />
      </div>

      {/* Pinned Student Doubt Card on Smart TV Whiteboard */}
      {pinnedDoubt && (
        <div
          className={`fixed top-[70px] z-[55] max-w-[min(420px,calc(100vw-32px))] rounded-2xl bg-[#151226]/95 border border-[#7c5cff] p-3.5 shadow-[0_18px_50px_rgba(0,0,0,0.65)] backdrop-blur-xl flex items-start gap-3 ${
            handedness === 'left' ? 'right-4' : 'left-4'
          }`}
        >
          <div className="w-9 h-9 rounded-xl bg-[#271d4d] border border-[#6d4aff] text-[#c4b5fd] flex items-center justify-center shrink-0">
            <MessageSquareQuote className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#c4b5fd] truncate">
              Student Doubt · {pinnedDoubt.author}
            </div>
            <div className="text-sm sm:text-base font-bold text-white leading-snug break-words mt-0.5">
              &ldquo;{pinnedDoubt.text}&rdquo;
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss pinned doubt"
            onClick={() => {
              setPinnedDoubt(null);
              setUnpinDoubtSeq((n) => n + 1);
            }}
            className="w-8 h-8 rounded-lg bg-[#231d3d] hover:bg-[#312854] text-[#cbd5e1] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <Sidebars
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        handedness={handedness}
        onToggleHandedness={toggleHandedness}
        onCloseSidebars={() => {
          setLeftOpen(false);
          setRightOpen(false);
        }}
        pages={pages}
        curIndex={curIndex}
        currentPage={currentPage}
        imgCache={imgCacheRef.current}
        onSelectPage={(i) => showPage(i)}
        onClonePage={handleClonePage}
        onOpenSlidesGrid={() => setSlidesGridOpen(true)}
        onToggleInfinite={handleToggleInfinite}
        onOpenLab={(t) => setStudyLabState({ open: true, tab: t })}
        onMovePage={movePage}
        onAskDeletePage={(i) => setConfirmState({ type: 'delete', pageIndex: i })}
        onOpenPdf={() => pdfOpenInputRef.current?.click()}
        onAddPdf={() => pdfAddInputRef.current?.click()}
        onInsertImage={() => imageInputRef.current?.click()}
        onSavePdf={() => handleSavePdf()}
        onShareNotesQr={() => handleShareNotesQr()}
        sharingNotesQr={sharingNotesQr}
        onAddBlank={addBlankPage}
        onChangeTemplate={handleChangeTemplate}
        onAskCloseAll={() => pages.length && setConfirmState({ type: 'closeAll' })}
        tool={tool}
        shapeType={shapeType}
        brushType={brushType}
        brushSize={brushSize}
        eraserSize={eraserSize}
        palmEraseOn={palmEraseOn}
        palmSensitivity={palmSensitivity}
        smartInkOn={smartInkOn}
        onToggleSmartInk={(v) => {
          setSmartInkOn(v);
          toast(v ? 'Smart Ink ON — shapes auto-straighten' : 'Smart Ink OFF');
        }}
        geometryTools={geometryTools}
        onToggleGeometryTool={handleToggleGeometryTool}
        color={color}
        canUndo={!!currentPage?.history.length}
        canRedo={!!currentPage?.redo.length}
        onSelectTool={(t) => setTool(t)}
        onSelectShape={(s) => setShapeType(s)}
        onSelectBrush={(b) => setBrushType(b)}
        onBrushSizeChange={(n) => setBrushSize(n)}
        onEraserSizeChange={(n) => setEraserSize(n)}
        onPalmToggle={(v) => {
          setPalmEraseOn(v);
          try {
            localStorage.setItem(PALM_KEY, v ? '1' : '0');
          } catch {
            // ignore
          }
          toast(v ? 'Palm erase ON' : 'Palm erase OFF');
        }}
        onPalmSensitivityChange={(v) => {
          setPalmSensitivity(v);
          try {
            localStorage.setItem(PALM_SENS_KEY, v);
          } catch {
            // ignore
          }
        }}
        onSelectColor={(c) => setColor(c)}
        onOpenColorPicker={() => setColorModalOpen(true)}
        onZoomOut={() => {
          setAutoFit(false);
          setZoom((z) => clamp(z / 1.2, 0.2, 4));
        }}
        onZoomIn={() => {
          setAutoFit(false);
          setZoom((z) => clamp(z * 1.2, 0.2, 4));
        }}
        onFitZoom={fitCurrentZoom}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onAskClear={() => currentPage && setConfirmState({ type: 'clear' })}
        onTogglePoll={() => {
          setRightOpen(false);
          setPollOpen((o) => !o);
        }}
        onToggleDarkPdf={handleToggleDarkPdf}
        onOpenClassWrap={() => setClassWrapState({ open: true, tab: 'poster' })}
        academyName={academyName}
        onAcademyNameChange={handleAcademyNameChange}
      />

      <FloatingDock
        hasPages={pages.length > 0}
        curIndex={curIndex}
        totalPages={pages.length}
        currentTemplate={currentPage?.template || 'black'}
        isPdfPage={currentPage?.type === 'pdf'}
        isDarkPdf={!!currentPage?.darkPdf}
        currentStarred={!!currentPage?.starred}
        zoom={zoom}
        canUndo={!!currentPage?.history.length}
        canRedo={!!currentPage?.redo.length}
        tool={tool}
        brushType={brushType}
        shapeType={shapeType}
        color={color}
        brushSize={brushSize}
        handedness={handedness}
        sidebarOpen={leftOpen || rightOpen}
        drawingActive={drawingActive}
        onSelectTool={(t) => setTool(t)}
        onSelectBrush={(b) => setBrushType(b)}
        onSelectShape={(s) => setShapeType(s)}
        onSelectColor={(c) => setColor(c)}
        onBrushSizeChange={(n) => setBrushSize(n)}
        onOpenColorPicker={() => setColorModalOpen(true)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onAskClear={() => currentPage && setConfirmState({ type: 'clear' })}
        onTogglePoll={() => setPollOpen((o) => !o)}
        onToggleDarkPdf={handleToggleDarkPdf}
        onToggleStarPage={() => handleToggleStarPage(curIndex)}
        onOpenSlidesGrid={() => setSlidesGridOpen(true)}
        onOpenLab={(t) => setStudyLabState({ open: true, tab: t })}
        onZoomOut={() => {
          setAutoFit(false);
          setZoom((z) => clamp(z / 1.2, 0.2, 4));
        }}
        onZoomIn={() => {
          setAutoFit(false);
          setZoom((z) => clamp(z * 1.2, 0.2, 4));
        }}
        onFitZoom={fitCurrentZoom}
        onPrevPage={() => showPage(curIndex - 1)}
        onNextPage={() => showPage(curIndex + 1)}
        onAddPageMatching={() => addBlankPage(currentPage?.template || 'black')}
        smartInkOn={smartInkOn}
        onToggleSmartInk={(v) => {
          setSmartInkOn(v);
          toast(v ? 'Smart Ink ON — shapes auto-straighten' : 'Smart Ink OFF');
        }}
      />

      <SlidesGridModal
        open={slidesGridOpen}
        pages={pages}
        curIndex={curIndex}
        imgCache={imgCacheRef.current}
        sharingNotesQr={sharingNotesQr}
        onClose={() => setSlidesGridOpen(false)}
        onSelectPage={(i) => showPage(i)}
        onClonePage={handleClonePage}
        onMovePage={movePage}
        onDeletePage={(i) => setConfirmState({ type: 'delete', pageIndex: i })}
        onAddBlank={addBlankPage}
        onSavePdf={() => handleSavePdf()}
        onShareNotesQr={() => handleShareNotesQr()}
        onToggleStarPage={handleToggleStarPage}
        onToggleDarkPdfAll={handleToggleDarkPdf}
        onOpenClassWrap={() => setClassWrapState({ open: true, tab: 'poster' })}
      />

      <ClassWrapModal
        open={classWrapState.open}
        initialTab={classWrapState.tab}
        academyName={academyName}
        logoSrc={logoSrc}
        streamTitle={classStats.streamTitle}
        rankers={classStats.rankers}
        totalPollsScored={classStats.totalPollsScored}
        pages={pages}
        curIndex={curIndex}
        chapters={chapters}
        sharingNotesQr={sharingNotesQr}
        onClose={() => setClassWrapState((prev) => ({ ...prev, open: false }))}
        onToggleStarPage={handleToggleStarPage}
        onExportRevisionPdf={(impList) => handleSavePdf(impList, 'IMP_Revision')}
        onShareRevisionQr={(impList) => handleShareNotesQr(impList, 'IMP_Revision')}
        onUpdateChapterLabel={(id, label) =>
          setChapters((prev) => prev.map((c) => (c.id === id ? { ...c, label } : c)))
        }
        onDeleteChapter={(id) =>
          setChapters((prev) => prev.filter((c) => c.id !== id))
        }
        onAddCurrentChapter={() => {
          recordChapter(`Slide ${curIndex + 1} · Topic`, curIndex + 1);
          toast(`Timestamp added for Slide ${curIndex + 1}`);
        }}
        onResetChaptersClock={() => {
          classStartAtRef.current = Date.now();
          setChapters([
            {
              id: makeId(),
              timeSec: 0,
              label: `Slide ${curIndex + 1} · Class Start`,
              slideNum: curIndex + 1,
            },
          ]);
          toast('Chapter clock reset to 00:00');
        }}
        onToast={toast}
      />

      <StudyLabModal
        open={studyLabState.open}
        initialTab={studyLabState.tab}
        boardTemplate={currentPage?.template || 'black'}
        onClose={() => setStudyLabState((prev) => ({ ...prev, open: false }))}
        onInsertImageDataUrl={(dataUrl, label) => {
          if (!currentPage) {
            addBlankPage('black');
            setTimeout(() => insertDataUrlToCurrentBoard(dataUrl, label), 60);
          } else {
            insertDataUrlToCurrentBoard(dataUrl, label);
          }
        }}
      />

      <LivePollPanel
        open={pollOpen}
        handedness={handedness}
        onClose={() => setPollOpen((o) => !o)}
        onRunningChange={(runningNow) => {
          setPollRunning(runningNow);
          if (runningNow) {
            recordChapter(`MCQ Poll · Slide ${curIndex + 1}`, curIndex + 1);
          }
        }}
        onToast={toast}
        onOpenOperator={navigateToOperator}
        onPinnedDoubtChange={setPinnedDoubt}
        onPollEvaluated={handlePollEvaluated}
        onClassStatsChange={({ classLeaderboard, streamTitle, totalPollsScored }) =>
          setClassStats({ rankers: classLeaderboard, streamTitle, totalPollsScored })
        }
        onOpenToppersPoster={() => setClassWrapState({ open: true, tab: 'poster' })}
        unpinDoubtSeq={unpinDoubtSeq}
        quickStartSignal={quickStartSignal}
      />

      <QrShareModal
        open={!!notesQrModal}
        title="Scan to Download Class PDF"
        subtitle="Students scan this QR with phone camera to download all solved slides"
        url={notesQrModal?.url || ''}
        localDownloadUrl={notesQrModal?.localBlobUrl}
        badgeText={notesQrModal?.sizeText}
        downloadFilename={notesQrModal?.filename}
        onClose={() =>
          setNotesQrModal((prev) => {
            if (prev?.localBlobUrl) URL.revokeObjectURL(prev.localBlobUrl);
            return null;
          })
        }
        onToast={toast}
      />

      <ConfirmModal
        open={!!confirmState}
        title={
          confirmState?.type === 'delete'
            ? 'Delete this page?'
            : confirmState?.type === 'clear'
            ? 'Clear all drawings and items on this page?'
            : 'Close and clear all pages?'
        }
        confirmLabel={confirmState?.type === 'clear' ? 'Clear' : 'Delete'}
        onCancel={() => setConfirmState(null)}
        onConfirm={handleConfirmAction}
      />

      <TextModal
        open={!!textModal}
        initialText={textModal?.existing?.text || ''}
        initialSize={textModal?.existing?.size || 36}
        isEditing={!!textModal?.existing}
        onCancel={() => setTextModal(null)}
        onConfirm={handleConfirmText}
      />

      <ColorModal
        open={colorModalOpen}
        initialColor={color}
        onCancel={() => setColorModalOpen(false)}
        onApply={(hex) => {
          setColor(hex);
          setColorModalOpen(false);
        }}
      />

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      <div
        className={`fixed left-1/2 bottom-24 -translate-x-1/2 z-[120] px-5 py-3 rounded-xl bg-[#192130] border border-[#2c384f] text-sm font-semibold text-white shadow-2xl pointer-events-none transition-all duration-200 ${
          toastMsg ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
        }`}
      >
        {toastMsg}
      </div>

      <input
        ref={pdfOpenInputRef}
        type="file"
        accept="application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          loadPDFs(e.target.files, false);
          e.target.value = '';
        }}
      />
      <input
        ref={pdfAddInputRef}
        type="file"
        accept="application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          loadPDFs(e.target.files, true);
          e.target.value = '';
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleInsertImage(f);
          e.target.value = '';
        }}
      />
      </div>
      <OfflineIndicator />
    </>
  );
}
