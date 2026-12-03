import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Download,
  ListVideo,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Star,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type { ClassRanker } from '../shared/pollParser';
import type { PageData, TimelineChapter } from '../types/board';
import {
  formatSecondsAsTimestamp,
  formatYoutubeChaptersText,
  renderToppersPosterCanvas,
} from '../utils/classArtifacts';

interface ClassWrapModalProps {
  open: boolean;
  initialTab?: 'poster' | 'revision' | 'chapters';
  academyName: string;
  logoSrc: string;
  streamTitle: string;
  rankers: ClassRanker[];
  totalPollsScored: number;
  pages: PageData[];
  curIndex: number;
  chapters: TimelineChapter[];
  sharingNotesQr: boolean;
  onClose: () => void;
  onToggleStarPage: (idx: number) => void;
  onExportRevisionPdf: (targetPages: PageData[]) => void;
  onShareRevisionQr: (targetPages: PageData[]) => void;
  onUpdateChapterLabel: (id: string, label: string) => void;
  onDeleteChapter: (id: string) => void;
  onAddCurrentChapter: () => void;
  onResetChaptersClock: () => void;
  onToast: (msg: string) => void;
}

export const ClassWrapModal: React.FC<ClassWrapModalProps> = ({
  open,
  initialTab = 'poster',
  academyName,
  logoSrc,
  streamTitle,
  rankers,
  totalPollsScored,
  pages,
  curIndex,
  chapters,
  sharingNotesQr,
  onClose,
  onToggleStarPage,
  onExportRevisionPdf,
  onShareRevisionQr,
  onUpdateChapterLabel,
  onDeleteChapter,
  onAddCurrentChapter,
  onResetChaptersClock,
  onToast,
}) => {
  const [tab, setTab] = useState<'poster' | 'revision' | 'chapters'>(initialTab);
  const [headline, setHeadline] = useState("TODAY'S TOP RANKERS");
  const [posterDataUrl, setPosterDataUrl] = useState<string>('');
  const [copiedChapters, setCopiedChapters] = useState(false);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || tab !== 'poster') return;
    let cancelled = false;
    void renderToppersPosterCanvas({
      academyName,
      logoSrc,
      streamTitle,
      headline,
      totalPollsScored,
      rankers,
    }).then((canvas) => {
      if (!cancelled) {
        setPosterDataUrl(canvas.toDataURL('image/png'));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, tab, academyName, logoSrc, streamTitle, headline, totalPollsScored, rankers]);

  if (!open) return null;

  const impPages = pages.filter((p) => p.starred || p.weakPoll);
  const chaptersText = formatYoutubeChaptersText(chapters);

  const handleDownloadPoster = async () => {
    try {
      const canvas = await renderToppersPosterCanvas({
        academyName,
        logoSrc,
        streamTitle,
        headline,
        totalPollsScored,
        rankers,
      });
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `${(academyName || 'Academy').replace(/[^a-zA-Z0-9]+/g, '_')}_Toppers_${stamp}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onToast('Toppers Poster downloaded!');
    } catch {
      onToast('Could not export poster image');
    }
  };

  const handleCopyChapters = async () => {
    try {
      await navigator.clipboard.writeText(chaptersText);
      setCopiedChapters(true);
      setTimeout(() => setCopiedChapters(false), 1800);
      onToast('YouTube Chapters copied! Paste in video description');
    } catch {
      onToast('Copy blocked by browser');
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] bg-[#101622] border border-white/10 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white">Class Summary &amp; Exports</h2>
            <p className="text-xs text-[#94a3b8]">
              Toppers poster, weak-topic revision PDF, and YouTube chapters
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close class summary"
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#e2e8f0] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="px-5 pt-3 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04]">
            <button
              type="button"
              onClick={() => setTab('poster')}
              className={`h-9 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                tab === 'poster'
                  ? 'bg-[#00c4ff] text-[#041822]'
                  : 'text-[#94a3b8] hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Toppers Poster</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('revision')}
              className={`h-9 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                tab === 'revision'
                  ? 'bg-[#00c4ff] text-[#041822]'
                  : 'text-[#94a3b8] hover:text-white'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>IMP Revision ({impPages.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('chapters')}
              className={`h-9 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                tab === 'chapters'
                  ? 'bg-[#00c4ff] text-[#041822]'
                  : 'text-[#94a3b8] hover:text-white'
              }`}
            >
              <ListVideo className="w-3.5 h-3.5" />
              <span>YT Chapters ({chapters.length})</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 custom-scroll">
          {tab === 'poster' && (
            <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-5 items-start">
              <div className="rounded-xl bg-[#090d16] border border-white/[0.08] p-3 flex items-center justify-center">
                {posterDataUrl ? (
                  <img
                    src={posterDataUrl}
                    alt="Today's Top Rankers Poster Preview"
                    className="max-h-[430px] w-auto rounded-lg shadow-xl"
                  />
                ) : (
                  <div className="h-[340px] flex items-center justify-center text-xs text-[#64748b]">
                    Rendering poster...
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#94a3b8]">Poster Headline</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="TODAY'S TOP RANKERS"
                    className="w-full h-10 px-3 rounded-xl bg-[#0b0f18] border border-white/[0.1] text-sm font-bold text-white outline-none focus:border-[#00c4ff]"
                  />
                </div>

                <div className="space-y-1.5 text-xs text-[#94a3b8]">
                  <div className="font-semibold text-[#cbd5e1]">
                    Rankers tracked: <span className="font-mono-num text-[#7fe3ff]">{rankers.length}</span>
                  </div>
                  <p className="leading-relaxed">
                    Runs automatically whenever you reveal poll answers and tap the Correct Option (A/B/C/D). Share this poster on Telegram or YouTube Community!
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadPoster}
                  className="w-full h-11 rounded-xl bg-[#facc15] hover:bg-[#fde047] text-[#1c1300] text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Download HD Poster (PNG)</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'revision' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#94a3b8]">
                  Star any tough slide or auto-capture polls where 55%+ students answered wrong.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={impPages.length === 0}
                    onClick={() => onExportRevisionPdf(impPages)}
                    className="h-9 px-3.5 rounded-xl bg-[#10b981] hover:bg-[#059669] disabled:opacity-40 text-[#031d14] text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Download IMP PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={impPages.length === 0 || sharingNotesQr}
                    onClick={() => onShareRevisionQr(impPages)}
                    className="h-9 px-3.5 rounded-xl bg-[#0b3d52] hover:bg-[#0e4e69] border border-[#00c4ff]/50 disabled:opacity-40 text-[#7fe3ff] text-xs font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR Capsule</span>
                  </button>
                </div>
              </div>

              {pages.length === 0 ? (
                <div className="py-10 text-center text-sm text-[#64748b]">
                  No slides open yet.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {pages.map((p, idx) => {
                    const included = Boolean(p.starred || p.weakPoll);
                    return (
                      <div
                        key={p.id}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                          included
                            ? 'bg-[#172133] border-[#facc15]/40'
                            : 'bg-white/[0.02] border-white/[0.06]'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="font-mono-num text-xs font-bold text-[#e2e8f0] shrink-0">
                            Slide {idx + 1}
                          </span>
                          <span className="text-xs text-[#94a3b8] capitalize truncate">
                            {p.type === 'pdf' ? 'PDF Page' : p.template}
                            {idx === curIndex ? ' · Current' : ''}
                          </span>
                          {p.weakPoll && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#fbbf24]">
                              <AlertTriangle className="w-3 h-3" />
                              {p.weakPoll.wrongPct}% missed
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => onToggleStarPage(idx)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                            p.starred
                              ? 'bg-[#facc15]/20 text-[#fde047]'
                              : p.weakPoll
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-white/[0.05] text-[#94a3b8] hover:text-white'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${p.starred ? 'fill-[#facc15]' : ''}`} />
                          <span>{p.starred ? 'Starred' : p.weakPoll ? 'Auto-Flagged' : 'Mark IMP'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'chapters' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onAddCurrentChapter}
                    className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#00c4ff]" />
                    <span>Mark Current Slide</span>
                  </button>
                  <button
                    type="button"
                    onClick={onResetChaptersClock}
                    title="Reset class timer to 00:00"
                    className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-[#cbd5e1] flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset 00:00</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCopyChapters}
                  className="h-9 px-3.5 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                >
                  {copiedChapters ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedChapters ? 'Copied!' : 'Copy YouTube Chapters'}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                {chapters.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#64748b]">
                    Chapters appear automatically as you switch slides, snip questions, or run polls.
                  </div>
                ) : (
                  chapters.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                    >
                      <span className="font-mono-num text-xs font-bold text-[#7fe3ff] min-w-[56px] flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3 text-[#64748b]" />
                        {formatSecondsAsTimestamp(ch.timeSec)}
                      </span>
                      <input
                        type="text"
                        value={ch.label}
                        maxLength={80}
                        onChange={(e) => onUpdateChapterLabel(ch.id, e.target.value)}
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#0b0f18] border border-white/[0.08] text-xs font-medium text-white outline-none focus:border-[#00c4ff]"
                      />
                      <button
                        type="button"
                        onClick={() => onDeleteChapter(ch.id)}
                        aria-label="Remove chapter"
                        className="w-8 h-8 rounded-lg text-[#94a3b8] hover:text-[#ff6b7d] hover:bg-white/[0.06] flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
                <div className="text-[11px] font-semibold text-[#94a3b8]">
                  Description Preview (ready to paste)
                </div>
                <pre className="p-3 rounded-xl bg-[#090d16] border border-white/[0.07] font-mono-num text-xs text-[#cbd5e1] whitespace-pre-wrap select-text">
                  {chaptersText}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
