import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  BarChart3,
  Columns2,
  EyeOff,
  HelpCircle,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Sun,
  Video,
} from 'lucide-react';
import type { Handedness } from '../types/board';

interface TopHeaderProps {
  logoSrc: string;
  academyName: string;
  onUploadLogo: (file: File) => void;
  onToggleLeftSidebar: () => void;
  onToggleRightSidebar: () => void;
  leftOpen: boolean;
  rightOpen: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenHelp: () => void;
  onTogglePoll: () => void;
  pollRunning: boolean;
  pollOpen: boolean;
  handedness: Handedness;
  onToggleHandedness: () => void;
  hasPages: boolean;
  isPdfPage: boolean;
  isDarkPdf: boolean;
  onToggleDarkPdf: () => void;
  onOpenClassWrap: () => void;
  splitMode: boolean;
  onToggleSplitMode: () => void;
  onEnterTvMode: () => void;
  recordingClass: boolean;
  recordingPaused: boolean;
  recordingSec: number;
  onToggleRecording: () => void;
  onTogglePauseRecording: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  logoSrc,
  academyName,
  onUploadLogo,
  onToggleLeftSidebar,
  onToggleRightSidebar,
  leftOpen,
  rightOpen,
  isFullscreen,
  onToggleFullscreen,
  onOpenHelp,
  onTogglePoll,
  pollRunning,
  pollOpen,
  handedness,
  onToggleHandedness,
  hasPages,
  isPdfPage,
  isDarkPdf,
  onToggleDarkPdf,
  onOpenClassWrap,
  splitMode,
  onToggleSplitMode,
  onEnterTvMode,
  recordingClass,
  recordingPaused,
  recordingSec,
  onToggleRecording,
  onTogglePauseRecording,
}) => {
  const [clock, setClock] = useState(() => {
    const n = new Date();
    return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
  });
  const [timerSec, setTimerSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = setInterval(() => {
      const n = new Date();
      setClock(`${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setTimerSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (!moreOpen) return;
    const close = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [moreOpen]);

  const formatTimer = (sec: number) => {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  const brandZone = (
    <div className="flex items-center gap-2.5 min-w-0">
      <button
        type="button"
        onClick={onToggleLeftSidebar}
        aria-label="Toggle slides drawer"
        title="Slides & Pages"
        className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
          leftOpen
            ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
            : 'bg-[#161c28] border-[#263042] text-[#e6ecf5] hover:bg-[#1d2534]'
        }`}
      >
        <PanelLeft className="w-4 h-4" />
      </button>

      <label
        title="Change academy logo"
        className={`w-9 h-9 rounded-xl border border-[#2a3447] overflow-hidden flex items-center justify-center cursor-pointer shrink-0 hover:border-[#00c4ff] transition-colors relative ${
          logoSrc === '/academy-logo.png' ? 'bg-[#0b0e14]' : 'bg-white'
        }`}
      >
        {logoSrc ? (
          <img src={logoSrc} alt="Academy logo" className="w-full h-full object-contain" />
        ) : (
          <Plus className="w-4 h-4 text-slate-500" />
        )}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadLogo(f);
            e.target.value = '';
          }}
        />
      </label>

      <h1 className="hidden sm:block text-[15px] font-bold tracking-tight text-[#f1f5f9] truncate whitespace-nowrap max-w-[220px]">
        {academyName || 'Aaj to Kal Academy'}
      </h1>
    </div>
  );

  const clockZone = (
    <div className="hidden lg:flex items-center gap-3 text-sm text-[#cbd5e1]">
      <div className="flex items-center gap-1 bg-[#141a24] border border-[#232b3b] rounded-xl px-2 h-9">
        <span className="font-mono-num text-[13px] font-bold tracking-tight text-[#f1f5f9] min-w-[64px]">
          {formatTimer(timerSec)}
        </span>
        <button
          type="button"
          onClick={() => setTimerRunning((r) => !r)}
          aria-label={timerRunning ? 'Pause timer' : 'Start timer'}
          title={timerRunning ? 'Pause class timer' : 'Start class timer'}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[#10d47a] hover:bg-[#1d2636]"
        >
          {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => {
            setTimerRunning(false);
            setTimerSec(0);
          }}
          aria-label="Reset timer"
          title="Reset class timer"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[#8c97ab] hover:text-white hover:bg-[#1d2636]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      <span className="font-mono-num text-[13px] font-semibold text-[#94a3b8] whitespace-nowrap">
        {clock}
      </span>
    </div>
  );

  const actionsZone = (
    <div className="flex items-center gap-1.5 shrink-0">
      {hasPages && (
        <div className="flex items-center gap-1">
          {recordingClass && (
            <button
              type="button"
              onClick={onTogglePauseRecording}
              title={recordingPaused ? 'Resume recording' : 'Pause recording'}
              aria-label={recordingPaused ? 'Resume recording' : 'Pause recording'}
              className="w-10 h-10 rounded-xl border border-[#2a3549] bg-[#161c28] hover:bg-[#1e2636] text-[#facc15] flex items-center justify-center shrink-0 transition-colors"
            >
              {recordingPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleRecording}
            title={recordingClass ? 'Stop & Save Class Recording' : 'Record Class (Voice + Board)'}
            aria-label={recordingClass ? 'Stop recording' : 'Record class'}
            className={`h-10 px-2.5 rounded-xl border flex items-center gap-1.5 text-xs font-bold shrink-0 transition-colors ${
              recordingClass
                ? 'bg-[#3f141e] border-[#ff2a4b] text-[#ff99a8]'
                : 'bg-[#161c28] border-[#263042] text-[#e6ecf5] hover:bg-[#1d2534]'
            }`}
          >
            {recordingClass ? (
              <>
                <Square className="w-3.5 h-3.5 fill-[#ff2a4b] text-[#ff2a4b]" />
                <span className="font-mono-num">
                  {String(Math.floor(recordingSec / 60)).padStart(2, '0')}:
                  {String(recordingSec % 60).padStart(2, '0')}
                </span>
              </>
            ) : (
              <>
                <Video className="w-4 h-4 text-[#ff5468]" />
                <span className="hidden md:inline">Rec</span>
              </>
            )}
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={onTogglePoll}
        title="Live Poll"
        className={`h-10 px-3 rounded-xl border flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
          pollOpen
            ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
            : 'bg-[#161c28] border-[#263042] text-[#e6ecf5] hover:bg-[#1d2534]'
        }`}
      >
        {pollRunning && (
          <span className="w-2 h-2 rounded-full bg-[#ff5468] poll-dot-live shrink-0" />
        )}
        <BarChart3 className="w-4 h-4" />
        <span className="hidden sm:inline">Poll</span>
      </button>

      {/* Clean Secondary Actions Dropdown */}
      <div ref={moreRef} className="relative">
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          aria-label="More display options"
          title="More options"
          className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
            moreOpen || splitMode
              ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
              : 'bg-[#161c28] border-[#263042] text-[#e6ecf5] hover:bg-[#1d2534]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {moreOpen && (
          <div
            className={`absolute top-12 z-[70] w-52 rounded-2xl bg-[#111622]/96 backdrop-blur-xl border border-[#2a3447] p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.75)] space-y-1 ${
              handedness === 'left' ? 'left-0' : 'right-0'
            }`}
          >
            {hasPages && (
              <>
                {isPdfPage && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleDarkPdf();
                      setMoreOpen(false);
                    }}
                    className={`w-full h-10 px-3 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-colors ${
                      isDarkPdf
                        ? 'bg-[#2a2310] text-[#fde047]'
                        : 'text-[#e2e8f0] hover:bg-[#1a2232]'
                    }`}
                  >
                    {isDarkPdf ? (
                      <Sun className="w-4 h-4 text-[#fde047]" />
                    ) : (
                      <Moon className="w-4 h-4 text-[#facc15]" />
                    )}
                    <span>{isDarkPdf ? 'Normal Light PDF' : 'Studio Dark PDF'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onToggleSplitMode();
                    setMoreOpen(false);
                  }}
                  className={`w-full h-10 px-3 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-colors ${
                    splitMode
                      ? 'bg-[#0b3d52] text-[#7fe3ff]'
                      : 'text-[#e2e8f0] hover:bg-[#1a2232]'
                  }`}
                >
                  <Columns2 className="w-4 h-4 text-[#00c4ff]" />
                  <span>{splitMode ? 'Exit Split Board' : '50/50 Split Board'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onEnterTvMode();
                    setMoreOpen(false);
                  }}
                  className="w-full h-10 px-3 rounded-xl text-xs font-semibold text-[#e2e8f0] hover:bg-[#1a2232] flex items-center gap-2.5 transition-colors"
                >
                  <EyeOff className="w-4 h-4 text-[#94a3b8]" />
                  <span>Hide Top Bar (TV View)</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onOpenClassWrap();
                setMoreOpen(false);
              }}
              className="w-full h-10 px-3 rounded-xl text-xs font-semibold text-[#fde047] hover:bg-[#1a2232] flex items-center gap-2.5 transition-colors"
            >
              <Award className="w-4 h-4 text-[#facc15]" />
              <span>Class Poster &amp; Exports</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleHandedness();
                setMoreOpen(false);
              }}
              className="w-full h-10 px-3 rounded-xl text-xs font-semibold text-[#e2e8f0] hover:bg-[#1a2232] flex items-center gap-2.5 transition-colors"
            >
              <ArrowLeftRight className="w-4 h-4 text-[#00c4ff]" />
              <span>Move Controls ({handedness === 'left' ? 'Right' : 'Left'})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleFullscreen();
                setMoreOpen(false);
              }}
              className="w-full h-10 px-3 rounded-xl text-xs font-semibold text-[#e2e8f0] hover:bg-[#1a2232] flex items-center gap-2.5 transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4 text-[#94a3b8]" />
              ) : (
                <Maximize2 className="w-4 h-4 text-[#94a3b8]" />
              )}
              <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenHelp();
                setMoreOpen(false);
              }}
              className="w-full h-10 px-3 rounded-xl text-xs font-semibold text-[#e2e8f0] hover:bg-[#1a2232] flex items-center gap-2.5 transition-colors"
            >
              <HelpCircle className="w-4 h-4 text-[#94a3b8]" />
              <span>Touch &amp; Palm Guide</span>
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onToggleRightSidebar}
        className={`h-10 px-3 rounded-xl border flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
          rightOpen
            ? 'bg-[#00c4ff] border-[#00c4ff] text-[#041822]'
            : 'bg-[#161c28] border-[#263042] text-[#eef2f7] hover:bg-[#1d2534]'
        }`}
      >
        <SlidersHorizontal className="w-4 h-4" />
        <span>Tools</span>
      </button>
    </div>
  );

  return (
    <header className="h-[54px] shrink-0 z-50 bg-[#0e121a]/95 backdrop-blur-md border-b border-[#232b3b] px-3 flex items-center justify-between gap-3">
      {handedness === 'left' ? (
        <>
          {actionsZone}
          {clockZone}
          {brandZone}
        </>
      ) : (
        <>
          {brandZone}
          {clockZone}
          {actionsZone}
        </>
      )}
    </header>
  );
};
