import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Play,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Square,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import {
  apiUrl,
  getConfiguredServerOrigin,
  setConfiguredServerOrigin,
  wsUrl,
} from '../lib/apiConfig';
import type { Handedness, PollOption, PollPresetType } from '../types/board';
import type {
  ClassRanker,
  FastestWinner,
  PinnedDoubt,
  PollRoomSummary,
} from '../shared/pollParser';
import { QrShareModal } from './QrShareModal';

const PRESET_OPTIONS: Record<Exclude<PollPresetType, 'custom'>, PollOption[]> = {
  abcd: [
    { key: 'A', label: '' },
    { key: 'B', label: '' },
    { key: 'C', label: '' },
    { key: 'D', label: '' },
  ],
  tf: [
    { key: 'T', label: 'True' },
    { key: 'F', label: 'False' },
  ],
  yn: [
    { key: 'Y', label: 'Yes' },
    { key: 'N', label: 'No' },
  ],
};

export interface IncomingPollPayload {
  question?: string;
  running?: boolean;
  reveal?: boolean;
  options?: Array<{ key: string; label?: string; votes: number }>;
  votes?: number[];
  totalVotes?: number;
}

declare global {
  interface Window {
    atkReceivePoll?: (payload: IncomingPollPayload) => void;
  }
}

interface LivePollPanelProps {
  open: boolean;
  handedness: Handedness;
  onClose: () => void;
  onRunningChange: (running: boolean) => void;
  onToast: (msg: string) => void;
  onOpenOperator?: (roomCode?: string, pin?: string) => void;
  onPinnedDoubtChange?: (doubt: PinnedDoubt | null) => void;
  onPollEvaluated?: (info: {
    question: string;
    wrongPct: number;
    totalVotes: number;
    correctKey: string;
  }) => void;
  onClassStatsChange?: (stats: {
    classLeaderboard: ClassRanker[];
    streamTitle: string;
    totalPollsScored: number;
  }) => void;
  onOpenToppersPoster?: () => void;
  unpinDoubtSeq?: number;
  quickStartSignal?: { seq: number; durationSec: number } | null;
}

interface BoardRoomSession {
  code: string;
  boardToken: string;
  operatorPin?: string;
}

const BOARD_ROOM_SESSION_KEY = 'atk_tv_board_room_v1';
const TIMER_CHOICES = [0, 30, 45, 60, 90] as const;

function loadStoredRoom(): BoardRoomSession | null {
  try {
    const raw = sessionStorage.getItem(BOARD_ROOM_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BoardRoomSession;
    return parsed?.code && parsed?.boardToken ? parsed : null;
  } catch {
    return null;
  }
}

function saveStoredRoom(session: BoardRoomSession | null) {
  try {
    if (!session) sessionStorage.removeItem(BOARD_ROOM_SESSION_KEY);
    else sessionStorage.setItem(BOARD_ROOM_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

function playEndChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(587.33, ctx.currentTime + 0.35);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.46);
  } catch {
    // ignore audio block
  }
}

export const LivePollPanel: React.FC<LivePollPanelProps> = ({
  open,
  handedness,
  onClose,
  onRunningChange,
  onToast,
  onOpenOperator,
  onPinnedDoubtChange,
  onPollEvaluated,
  onClassStatsChange,
  onOpenToppersPoster,
  unpinDoubtSeq = 0,
  quickStartSignal = null,
}) => {
  const [preset, setPreset] = useState<Exclude<PollPresetType, 'custom'>>('abcd');
  const [question, setQuestion] = useState('Live Class Poll');
  const [options, setOptions] = useState<PollOption[]>(PRESET_OPTIONS.abcd);
  const [votes, setVotes] = useState<number[]>([0, 0, 0, 0]);
  const [running, setRunning] = useState(false);
  const [resultsRevealed, setResultsRevealed] = useState(false);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number | null>(null);
  const [fastestWinners, setFastestWinners] = useState<FastestWinner[]>([]);
  const [spamBlockedCount, setSpamBlockedCount] = useState(0);
  const [linkedTitle, setLinkedTitle] = useState<string>('');

  // Room pairing state
  const [roomSession, setRoomSession] = useState<BoardRoomSession | null>(() => loadStoredRoom());
  const [wsConnected, setWsConnected] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinPinInput, setJoinPinInput] = useState('');
  const [showPairingCode, setShowPairingCode] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getConfiguredServerOrigin());
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  // Integrated MCQ Countdown Timer
  const [durationSec, setDurationSec] = useState<number>(45);
  const [timeLeft, setTimeLeft] = useState<number>(45);
  const [timerActive, setTimerActive] = useState(false);
  const [stopReason, setStopReason] = useState<'manual' | 'timeout' | null>(null);
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);

  const bcRef = useRef<BroadcastChannel | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const lastStartedAtRef = useRef<number | null>(null);
  const lastEvaluatedKeyRef = useRef<string>('');
  const prevUnpinSeqRef = useRef(unpinDoubtSeq);
  const prevQuickStartSeqRef = useRef(0);

  const totalVotes = votes.reduce((sum, n) => sum + n, 0);
  const maxVotes = votes.reduce((max, n) => Math.max(max, n), 0);

  const applyServerSummary = useCallback(
    (s: PollRoomSummary) => {
      setPreset(s.preset);
      setQuestion(s.question || 'Live Class Poll');
      setOptions(s.options.map((o) => ({ key: o.key, label: o.label || '' })));
      setVotes([...s.votes]);
      setSpamBlockedCount(s.spamBlockedCount || 0);
      setLinkedTitle(s.source?.title || '');
      setResultsRevealed(s.revealed);
      setCorrectOptionIndex(s.correctOptionIndex ?? null);
      setFastestWinners(Array.isArray(s.fastestWinners) ? s.fastestWinners : []);
      onPinnedDoubtChange?.(s.pinnedDoubt ?? null);
      onClassStatsChange?.({
        classLeaderboard: Array.isArray(s.classLeaderboard) ? s.classLeaderboard : [],
        streamTitle: s.source?.title || '',
        totalPollsScored: s.totalPollsScored || 0,
      });

      if (
        s.revealed &&
        s.correctOptionIndex !== null &&
        s.correctOptionIndex >= 0 &&
        s.correctOptionIndex < s.votes.length &&
        s.totalVotes > 0
      ) {
        const rightVotes = s.votes[s.correctOptionIndex] || 0;
        const wrongPct = Math.round(((s.totalVotes - rightVotes) * 100) / s.totalVotes);
        const evalKey = `${s.startedAt || 0}:${s.correctOptionIndex}:${s.totalVotes}`;
        if (evalKey !== lastEvaluatedKeyRef.current) {
          lastEvaluatedKeyRef.current = evalKey;
          onPollEvaluated?.({
            question: s.question || 'Live Class Poll',
            wrongPct,
            totalVotes: s.totalVotes,
            correctKey: s.options[s.correctOptionIndex]?.key || '',
          });
        }
      }

      setRunning(s.running);
      onRunningChange(s.running);
      setStopReason(s.running ? null : (s.stopReason ?? null));
      setStoppedAt(s.running ? null : (s.stoppedAt ?? null));

      setDurationSec(s.durationSec);
      if (s.running && s.durationSec > 0 && s.startedAt) {
        const elapsed = Math.floor((Date.now() - s.startedAt) / 1000);
        const remaining = Math.max(0, s.durationSec - elapsed);
        if (lastStartedAtRef.current !== s.startedAt) {
          lastStartedAtRef.current = s.startedAt;
        }
        setTimeLeft(remaining);
        setTimerActive(remaining > 0);
      } else if (!s.running) {
        setTimerActive(false);
        if (s.stopReason === 'timeout') {
          setTimeLeft(0);
        } else if (s.startedAt === null) {
          setTimeLeft(s.durationSec);
        } else if (s.durationSec > 0 && s.stoppedAt) {
          const elapsed = Math.floor((s.stoppedAt - s.startedAt) / 1000);
          setTimeLeft(Math.max(0, s.durationSec - elapsed));
        }
      }
    },
    [onRunningChange, onPinnedDoubtChange, onClassStatsChange, onPollEvaluated]
  );

  // Unpin student doubt on server when dismissed from the TV board overlay
  useEffect(() => {
    if (unpinDoubtSeq > prevUnpinSeqRef.current) {
      prevUnpinSeqRef.current = unpinDoubtSeq;
      if (roomSession) {
        void fetch(apiUrl(`/api/rooms/${roomSession.code}/doubt/pin`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-board-token': roomSession.boardToken,
          },
          body: JSON.stringify({ doubt: null }),
        }).catch(() => {});
      }
    }
  }, [unpinDoubtSeq, roomSession]);

  // Auto-provision a Room Code on first Poll Panel open
  const ensureRoomCreated = useCallback(async () => {
    if (roomSession) return roomSession;
    try {
      const res = await fetch(apiUrl('/api/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, preset, durationSec }),
      });
      const data = (await res.json()) as {
        code?: string;
        boardToken?: string;
        operatorPin?: string;
        summary?: PollRoomSummary;
      };
      if (res.ok && data.code && data.boardToken) {
        const next: BoardRoomSession = {
          code: data.code,
          boardToken: data.boardToken,
          operatorPin: data.operatorPin,
        };
        setRoomSession(next);
        saveStoredRoom(next);
        if (data.summary) applyServerSummary(data.summary);
        return next;
      }
    } catch {
      // ignore if offline
    }
    return null;
  }, [roomSession, question, preset, durationSec, applyServerSummary]);

  useEffect(() => {
    if (open && !roomSession) {
      void ensureRoomCreated();
    }
  }, [open, roomSession, ensureRoomCreated]);

  // WebSocket subscription for zero-lag server updates
  useEffect(() => {
    if (!roomSession?.code) {
      setWsConnected(false);
      return;
    }

    let closedByCleanup = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closedByCleanup) return;
      const ws = new WebSocket(wsUrl('/ws'));
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'subscribe', code: roomSession.code }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            summary?: PollRoomSummary;
          };
          if (msg.type === 'room_state' && msg.summary) {
            applyServerSummary(msg.summary);
          } else if (msg.type === 'room_error') {
            setRoomSession(null);
            saveStoredRoom(null);
            void ensureRoomCreated();
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByCleanup) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomSession?.code, applyServerSummary, ensureRoomCreated]);

  // Keep backwards compatibility with window.atkReceivePoll & BroadcastChannel
  const applyIncoming = useCallback(
    (payload: IncomingPollPayload) => {
      if (!payload || typeof payload !== 'object') return;
      if (typeof payload.question === 'string' && payload.question.trim()) {
        setQuestion(payload.question.trim());
      }
      if (Array.isArray(payload.options) && payload.options.length >= 2) {
        setOptions(payload.options.map((o) => ({ key: String(o.key), label: String(o.label || '') })));
        setVotes(payload.options.map((o) => Math.max(0, Number(o.votes) || 0)));
      } else if (Array.isArray(payload.votes) && payload.votes.length >= 2) {
        setVotes(payload.votes.map((v) => Math.max(0, Number(v) || 0)));
      }
      if (typeof payload.reveal === 'boolean') {
        setResultsRevealed(payload.reveal);
      }
      if (typeof payload.running === 'boolean') {
        setRunning(payload.running);
        onRunningChange(payload.running);
      }
    },
    [onRunningChange]
  );

  useEffect(() => {
    window.atkReceivePoll = applyIncoming;
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('atk_live_poll');
      bcRef.current = bc;
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'ATK_POLL_UPDATE' && ev.data.payload) {
          applyIncoming(ev.data.payload);
        } else if (ev.data && (ev.data.options || ev.data.votes)) {
          applyIncoming(ev.data);
        }
      };
    }
    const onWindowMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'ATK_POLL_UPDATE' && ev.data.payload) {
        applyIncoming(ev.data.payload);
      }
    };
    window.addEventListener('message', onWindowMessage);

    return () => {
      delete window.atkReceivePoll;
      bc?.close();
      bcRef.current = null;
      window.removeEventListener('message', onWindowMessage);
    };
  }, [applyIncoming]);

  // Countdown tick (stops backend polling cleanly when timer reaches 0)
  useEffect(() => {
    if (!timerActive || durationSec <= 0) return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          setTimerActive(false);
          setRunning(false);
          setStopReason('timeout');
          setStoppedAt(Date.now());
          onRunningChange(false);
          playEndChime();
          onToast('Time up! Voting closed. Tap Show Result');
          if (roomSession) {
            void fetch(apiUrl(`/api/rooms/${roomSession.code}/poll/stop`), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-board-token': roomSession.boardToken,
              },
            });
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerActive, durationSec, onRunningChange, onToast, roomSession]);

  const sendBoardConfig = async (patch: { preset?: Exclude<PollPresetType, 'custom'>; durationSec?: number }) => {
    const activeRoom = roomSession || (await ensureRoomCreated());
    if (!activeRoom) return;
    try {
      await fetch(apiUrl(`/api/rooms/${activeRoom.code}/config`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-board-token': activeRoom.boardToken,
        },
        body: JSON.stringify(patch),
      });
    } catch {
      // ignore
    }
  };

  const sendBoardPollAction = async (action: 'start' | 'reset' | 'stop' | 'reveal', revealed?: boolean) => {
    const activeRoom = roomSession || (await ensureRoomCreated());
    if (!activeRoom) return;
    try {
      const res = await fetch(apiUrl(`/api/rooms/${activeRoom.code}/poll/${action}`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-board-token': activeRoom.boardToken,
        },
        body: action === 'reveal' ? JSON.stringify({ revealed }) : '{}',
      });
      const data = (await res.json()) as { summary?: PollRoomSummary };
      if (res.ok && data.summary) {
        applyServerSummary(data.summary);
      }
    } catch {
      // ignore
    }
  };

  const sendCorrectOption = async (idx: number | null) => {
    const nextIdx = correctOptionIndex === idx ? null : idx;
    setCorrectOptionIndex(nextIdx);
    const activeRoom = roomSession || (await ensureRoomCreated());
    if (!activeRoom) return;
    try {
      const res = await fetch(apiUrl(`/api/rooms/${activeRoom.code}/poll/correct`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-board-token': activeRoom.boardToken,
        },
        body: JSON.stringify({ correctOptionIndex: nextIdx }),
      });
      const data = (await res.json()) as { summary?: PollRoomSummary };
      if (res.ok && data.summary) {
        applyServerSummary(data.summary);
      }
    } catch {
      // ignore
    }
  };

  const handlePresetSwitch = (next: Exclude<PollPresetType, 'custom'>) => {
    setPreset(next);
    const nextOpts = PRESET_OPTIONS[next];
    setOptions(nextOpts);
    setVotes(nextOpts.map(() => 0));
    setResultsRevealed(false);
    setCorrectOptionIndex(null);
    setFastestWinners([]);
    void sendBoardConfig({ preset: next });
  };

  const handleStart = (overrideDurationSec?: number) => {
    const dur = overrideDurationSec ?? durationSec;
    if (overrideDurationSec !== undefined) {
      setDurationSec(dur);
    }
    setShowPairingCode(false);
    setQrOpen(false);
    setVotes(options.map(() => 0));
    setSpamBlockedCount(0);
    setResultsRevealed(false);
    setCorrectOptionIndex(null);
    setFastestWinners([]);
    setStopReason(null);
    setStoppedAt(null);
    setRunning(true);
    onRunningChange(true);
    if (dur > 0) {
      setTimeLeft(dur);
      setTimerActive(true);
    } else {
      setTimerActive(false);
    }
    if (overrideDurationSec !== undefined) {
      void sendBoardConfig({ durationSec: dur }).then(() => sendBoardPollAction('start'));
    } else {
      void sendBoardPollAction('start');
    }
    onToast(dur > 0 ? `Poll started (${dur}s timer)` : 'Poll started');
  };

  useEffect(() => {
    if (quickStartSignal && quickStartSignal.seq > prevQuickStartSeqRef.current) {
      prevQuickStartSeqRef.current = quickStartSignal.seq;
      handleStart(quickStartSignal.durationSec);
    }
  });

  const handleReset = () => {
    setVotes(options.map(() => 0));
    setSpamBlockedCount(0);
    setResultsRevealed(false);
    setCorrectOptionIndex(null);
    setFastestWinners([]);
    setStopReason(null);
    setStoppedAt(null);
    setTimeLeft(durationSec);
    setTimerActive(false);
    void sendBoardPollAction('reset');
    onToast('Poll reset');
  };

  const handleStop = () => {
    if (!running) return;
    setRunning(false);
    setTimerActive(false);
    setStopReason('manual');
    setStoppedAt(Date.now());
    onRunningChange(false);
    void sendBoardPollAction('stop');
    onToast('Poll stopped');
  };

  const handleShowResultClick = () => {
    const next = !resultsRevealed;
    setResultsRevealed(next);
    void sendBoardPollAction('reveal', next);
  };

  const handleJoinOperatorRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCodeInput.trim();
    const pin = joinPinInput.trim();
    if (!/^\d{6}$/.test(code)) {
      onToast('Enter a valid 6-digit Room Code');
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      onToast('Enter the 4-digit PIN');
      return;
    }
    try {
      const res = await fetch(apiUrl(`/api/rooms/${code}/board-join`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = (await res.json()) as {
        code?: string;
        boardToken?: string;
        operatorPin?: string;
        summary?: PollRoomSummary;
        error?: string;
      };
      if (!res.ok || !data.code || !data.boardToken) {
        onToast(data.error || 'Room not found or wrong PIN');
        return;
      }
      const next: BoardRoomSession = {
        code: data.code,
        boardToken: data.boardToken,
        operatorPin: data.operatorPin || pin,
      };
      setRoomSession(next);
      saveStoredRoom(next);
      if (data.summary) applyServerSummary(data.summary);
      setJoinOpen(false);
      setJoinCodeInput('');
      setJoinPinInput('');
      onToast(`Connected to Room ${data.code}`);
    } catch {
      onToast('Could not connect to Room');
    }
  };

  const handleSaveServerUrl = () => {
    const updated = setConfiguredServerOrigin(serverUrlInput);
    setServerUrlInput(updated);
    setRoomSession(null);
    saveStoredRoom(null);
    onToast(updated ? `Poll server set: ${updated}` : 'Poll server reset to default');
  };

  const getOperatorJoinUrl = (sessionObj: BoardRoomSession | null): string => {
    if (!sessionObj) return '';
    const base =
      window.location.protocol === 'http:' || window.location.protocol === 'https:'
        ? window.location.origin
        : getConfiguredServerOrigin() || window.location.origin;
    return sessionObj.operatorPin
      ? `${base}/?mode=operator&room=${sessionObj.code}&pin=${sessionObj.operatorPin}`
      : `${base}/?mode=operator&room=${sessionObj.code}`;
  };

  const handleCopyOperatorLink = async () => {
    const active = roomSession || (await ensureRoomCreated());
    if (!active) return;
    const url = getOperatorJoinUrl(active);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
      onToast('Operator link copied');
    } catch {
      onToast('Copy blocked by browser');
    }
  };

  const handleOpenOperatorQr = async () => {
    const active = roomSession || (await ensureRoomCreated());
    if (!active) {
      onToast('Start server connection first to generate QR');
      return;
    }
    setQrOpen(true);
  };

  const panelSideClass = handedness === 'left' ? 'left-3' : 'right-3';
  const timerPct = durationSec > 0 ? Math.max(0, Math.min(100, (timeLeft / durationSec) * 100)) : 0;

  return (
    <>
      {running && !open && (
        <button
          type="button"
          onClick={onClose}
          className={`fixed top-[62px] ${panelSideClass} z-50 h-9 px-3 rounded-full bg-[#0e121a]/92 border border-[#1f4a5c] text-[#7fe3ff] text-xs font-bold flex items-center gap-2 shadow-xl backdrop-blur-md`}
        >
          <span className="w-2 h-2 rounded-full bg-[#ff5468] poll-dot-live" />
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Live Poll</span>
          {timerActive && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num text-[#facc15]">{timeLeft}s</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">{totalVotes}</span>
        </button>
      )}

      {open && (
        <section
          className={`fixed top-[62px] ${panelSideClass} w-[min(352px,calc(100vw-24px))] max-h-[calc(100vh-120px)] bg-[#0d121c]/95 border border-white/[0.12] rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.72)] z-[60] flex flex-col overflow-hidden backdrop-blur-2xl`}
        >
          {/* Slim Header */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-white/[0.08] shrink-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                running ? 'bg-[#ff5468] poll-dot-live' : wsConnected ? 'bg-[#10d47a]' : 'bg-[#475569]'
              }`}
            />
            <h3 className="text-sm font-bold text-white truncate">Live Poll</h3>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${
                running
                  ? 'bg-[#ff5468]/20 text-[#ff8796]'
                  : stopReason === 'manual'
                  ? 'bg-[#f59e0b]/20 text-[#fcd34d]'
                  : stopReason === 'timeout'
                  ? 'bg-[#ff5468]/15 text-[#fda4af]'
                  : 'bg-white/[0.07] text-[#94a3b8]'
              }`}
              title={
                stoppedAt && !running
                  ? `Stopped at ${new Date(stoppedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}`
                  : undefined
              }
            >
              {running
                ? 'Live'
                : stopReason === 'manual'
                ? 'Stopped'
                : stopReason === 'timeout'
                ? 'Time Up'
                : 'Ready'}
            </span>
            {durationSec > 0 && (
              <div
                className={`ml-auto flex items-center gap-1 font-mono-num text-xs font-extrabold ${
                  running ? 'text-[#facc15]' : 'text-[#94a3b8]'
                }`}
              >
                <Timer className="w-3.5 h-3.5" />
                <span>{String(timeLeft).padStart(2, '0')}s</span>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close poll panel"
              className={`${durationSec > 0 ? '' : 'ml-auto '}w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#cbd5e1] flex items-center justify-center`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {durationSec > 0 && (
            <div className="h-1 w-full bg-white/[0.06] shrink-0">
              <div
                style={{ width: `${timerPct}%` }}
                className={`h-full transition-[width] duration-500 ${
                  timeLeft <= 10 ? 'bg-[#ff5468]' : 'bg-[#00c4ff]'
                }`}
              />
            </div>
          )}

          {/* Compact Body */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scroll">
            {/* Stealth Operator Room Pairing Strip */}
            <div className="rounded-xl bg-white/[0.04] px-2.5 py-1.5 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1 text-[11px] min-w-0 truncate">
                  <Lock className="w-3 h-3 text-[#10d47a] shrink-0" />
                  {showPairingCode && roomSession ? (
                    <span className="font-mono-num font-bold text-[#7fe3ff] truncate">
                      {roomSession.code}
                      {roomSession.operatorPin ? ` · ${roomSession.operatorPin}` : ''}
                    </span>
                  ) : (
                    <span className="font-semibold text-[#cbd5e1] truncate">Phone Sync</span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowPairingCode((v) => !v)}
                    title={showPairingCode ? 'Hide Room Code & PIN' : 'Show Room Code & PIN'}
                    aria-label={showPairingCode ? 'Hide Room Code and PIN' : 'Show Room Code and PIN'}
                    className={`h-6 px-1.5 rounded-md text-[10px] font-bold flex items-center gap-1 transition-colors ${
                      showPairingCode
                        ? 'bg-[#f59e0b]/20 text-[#fde68a]'
                        : 'bg-white/[0.06] text-[#cbd5e1] hover:text-white'
                    }`}
                  >
                    {showPairingCode ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    <span>{showPairingCode ? 'Hide' : 'Code'}</span>
                  </button>

                  {showPairingCode && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenOperatorQr}
                        title="Scan QR on phone to open Operator"
                        className="h-6 px-1.5 rounded-md bg-white/[0.06] text-[10px] font-bold text-[#facc15] hover:text-white flex items-center gap-0.5"
                      >
                        <QrCode className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyOperatorLink}
                        title="Copy Operator invite link"
                        className="h-6 px-1.5 rounded-md bg-white/[0.06] text-[10px] font-bold text-[#cbd5e1] hover:text-white flex items-center"
                      >
                        {copiedLink ? <Check className="w-3 h-3 text-[#10d47a]" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </>
                  )}

                  {onOpenOperator && (
                    <button
                      type="button"
                      onClick={() => onOpenOperator(roomSession?.code, roomSession?.operatorPin)}
                      className="h-6 px-2 rounded-md bg-[#00c4ff]/15 text-[10px] font-bold text-[#7fe3ff] hover:bg-[#00c4ff]/25"
                    >
                      Operator
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setJoinOpen((v) => !v)}
                    className="h-6 px-1.5 rounded-md bg-white/[0.06] text-[10px] font-bold text-[#94a3b8] hover:text-white"
                  >
                    Join
                  </button>
                </div>
              </div>

              {linkedTitle && (
                <div className="text-[10px] font-semibold text-[#5dffa9] truncate flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span className="truncate">{linkedTitle}</span>
                </div>
              )}

              {joinOpen && (
                <div className="space-y-1.5 pt-1">
                  <form onSubmit={handleJoinOperatorRoom} className="flex gap-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="6-digit Room"
                      className="flex-1 min-w-0 h-7 px-2 rounded-md bg-[#0b0f17] border border-white/[0.1] font-mono-num text-[11px] font-bold text-white"
                    />
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={joinPinInput}
                      onChange={(e) => setJoinPinInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="PIN"
                      className="w-14 h-7 px-1.5 rounded-md bg-[#0b0f17] border border-white/[0.1] font-mono-num text-[11px] font-bold text-white text-center"
                    />
                    <button
                      type="submit"
                      className="h-7 px-2.5 rounded-md bg-[#00c4ff] text-[#041822] text-[11px] font-extrabold shrink-0"
                    >
                      Pair
                    </button>
                  </form>

                  <div className="flex gap-1">
                    <input
                      type="url"
                      value={serverUrlInput}
                      onChange={(e) => setServerUrlInput(e.target.value)}
                      placeholder="Server URL (https://...)"
                      className="flex-1 h-7 px-2 rounded-md bg-[#0b0f17] border border-white/[0.1] text-[10px] text-[#cbd5e1]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveServerUrl}
                      className="h-7 px-2 rounded-md bg-white/[0.08] text-[10px] font-bold text-[#7fe3ff]"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Combined Preset + Timer Row */}
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center p-0.5 rounded-lg bg-white/[0.04]">
                {(
                  [
                    { id: 'abcd', label: 'A-D' },
                    { id: 'tf', label: 'T/F' },
                    { id: 'yn', label: 'Y/N' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handlePresetSwitch(item.id)}
                    className={`h-6 px-2 rounded-md text-[10px] font-bold transition-colors ${
                      preset === item.id
                        ? 'bg-[#00c4ff]/20 text-[#7fe3ff]'
                        : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center p-0.5 rounded-lg bg-white/[0.04]">
                {TIMER_CHOICES.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      setDurationSec(sec);
                      setTimeLeft(sec);
                      setTimerActive(false);
                      void sendBoardConfig({ durationSec: sec });
                    }}
                    className={`h-6 px-1.5 rounded-md font-mono-num text-[10px] font-bold transition-colors ${
                      durationSec === sec
                        ? 'bg-[#facc15]/20 text-[#fde047]'
                        : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {sec === 0 ? 'Off' : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>

            {/* Question + Compact Count */}
            <div className="flex items-baseline justify-between gap-2 px-0.5">
              <h4 className="text-xs font-bold text-white truncate">{question}</h4>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#94a3b8] shrink-0">
                <span className="font-mono-num text-[#cbd5e1]">{totalVotes} votes</span>
                {spamBlockedCount > 0 && (
                  <span className="font-mono-num text-[#ff8796]">· {spamBlockedCount} spam</span>
                )}
              </div>
            </div>

            {/* Compact Option Bars */}
            <div className="space-y-1.5">
              {options.map((opt, idx) => {
                const v = votes[idx] || 0;
                const pct = totalVotes ? Math.round((v * 100) / totalVotes) : 0;
                const isCorrect = resultsRevealed && correctOptionIndex === idx;
                const isLead =
                  resultsRevealed &&
                  (isCorrect || (correctOptionIndex === null && v > 0 && v === maxVotes));
                const fillPct = resultsRevealed && totalVotes ? (v * 100) / totalVotes : 0;
                return (
                  <div
                    key={`${opt.key}-${idx}`}
                    className={`relative rounded-xl border px-2.5 py-1.5 flex items-center gap-2.5 overflow-hidden ${
                      isCorrect ? 'border-[#10d47a] bg-[#0f241c]' : 'border-white/[0.08] bg-white/[0.03]'
                    }`}
                  >
                    <div
                      style={{ width: `${fillPct}%` }}
                      className={`absolute inset-y-0 left-0 transition-[width] duration-300 ${
                        isLead
                          ? 'bg-gradient-to-r from-[#0a4a33] to-[#0f704d]'
                          : 'bg-gradient-to-r from-[#0b3d52] to-[#0e5a78]'
                      }`}
                    />
                    <span className="relative z-10 w-7 h-7 rounded-lg bg-white/[0.08] flex items-center justify-center text-xs font-extrabold text-white shrink-0">
                      {opt.key}
                    </span>
                    {opt.label && (
                      <span className="relative z-10 flex-1 text-xs font-semibold text-white truncate">
                        {opt.label}
                      </span>
                    )}
                    {isCorrect && (
                      <span className="relative z-10 px-1.5 py-0.5 rounded bg-[#10d47a] text-[#032014] text-[9px] font-extrabold uppercase">
                        Right
                      </span>
                    )}
                    {resultsRevealed ? (
                      <>
                        <span className="relative z-10 ml-auto font-mono-num text-[11px] font-semibold text-[#cbd5e1]">
                          {v}
                        </span>
                        <span
                          className={`relative z-10 font-mono-num text-sm font-extrabold min-w-[42px] text-right ${
                            isLead ? 'text-[#5dffa9]' : 'text-[#7fe3ff]'
                          }`}
                        >
                          {pct}%
                        </span>
                      </>
                    ) : (
                      <span className="relative z-10 ml-auto text-[11px] font-medium text-[#64748b]">
                        Hidden
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Compact Correct Answer + Fastest Winners Strip */}
            {resultsRevealed && (
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#facc15] flex items-center gap-1">
                    <Trophy className="w-3 h-3" />
                    Correct
                  </span>
                  <div className="flex items-center gap-1">
                    {options.map((opt, idx) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => sendCorrectOption(idx)}
                        className={`w-7 h-6 rounded-md text-[11px] font-extrabold transition-colors ${
                          correctOptionIndex === idx
                            ? 'bg-[#10b981] text-[#031d14]'
                            : 'bg-white/[0.06] text-[#cbd5e1] hover:text-white'
                        }`}
                      >
                        {opt.key}
                      </button>
                    ))}
                  </div>
                </div>

                {correctOptionIndex !== null && (
                  <>
                    {totalVotes > 0 &&
                      Math.round(((totalVotes - (votes[correctOptionIndex] || 0)) * 100) / totalVotes) >= 55 && (
                        <div className="rounded-lg bg-amber-500/12 border border-amber-400/35 px-2 py-1 flex items-center gap-1.5 text-[11px] text-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
                          <span className="truncate">
                            Weak Topic ·{' '}
                            {Math.round(
                              ((totalVotes - (votes[correctOptionIndex] || 0)) * 100) / totalVotes
                            )}
                            % missed (IMP PDF)
                          </span>
                        </div>
                      )}

                    {fastestWinners.length > 0 ? (
                      <div className="space-y-1 pt-1 border-t border-white/[0.06]">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">
                            Fastest Top {Math.min(3, fastestWinners.length)}
                          </span>
                          {onOpenToppersPoster && (
                            <button
                              type="button"
                              onClick={onOpenToppersPoster}
                              className="text-[10px] font-bold text-[#facc15] hover:underline flex items-center gap-1"
                            >
                              <Trophy className="w-3 h-3" />
                              Poster
                            </button>
                          )}
                        </div>
                        {fastestWinners.slice(0, 3).map((w, i) => (
                          <div
                            key={`${w.name}-${i}`}
                            className="flex items-center justify-between text-[11px] px-2 py-1 rounded-md bg-black/25"
                          >
                            <span className="font-semibold text-white truncate pr-2">
                              <span className="text-[#facc15] font-mono-num mr-1">#{i + 1}</span>
                              {w.name}
                            </span>
                            <span className="font-mono-num font-bold text-[#5dffa9] shrink-0">
                              {w.timeSec.toFixed(1)}s
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-[#8c97ab] pt-1 border-t border-white/[0.06]">
                        No verified voters picked {options[correctOptionIndex]?.key}.
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Single-Row Compact Footer Controls */}
          <div className="px-3 py-2 border-t border-white/[0.08] grid grid-cols-4 gap-1.5 shrink-0 bg-[#0b1019]/90">
            <button
              type="button"
              onClick={() => handleStart()}
              className="h-9 rounded-lg bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-[11px] font-extrabold flex items-center justify-center gap-1"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Restart' : 'Start'}</span>
            </button>
            <button
              type="button"
              onClick={handleShowResultClick}
              className={`h-9 rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1 transition-colors ${
                resultsRevealed
                  ? 'bg-white/[0.08] text-[#e2e8f0] hover:bg-white/[0.14]'
                  : 'bg-[#10b981] hover:bg-[#059669] text-[#031d14]'
              }`}
            >
              {resultsRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{resultsRevealed ? 'Hide' : 'Show'}</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-bold text-[#eef2f7] flex items-center justify-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              disabled={!running}
              onClick={handleStop}
              className={`h-9 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                running
                  ? 'bg-[#b91c1c] hover:bg-[#dc2626] text-white'
                  : 'bg-white/[0.04] text-[#64748b] cursor-not-allowed'
              }`}
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          </div>
        </section>
      )}

      <QrShareModal
        open={qrOpen}
        title="Zero-PIN Operator Join"
        subtitle="Scan with co-teacher's phone camera to control polls instantly"
        url={getOperatorJoinUrl(roomSession)}
        badgeText={
          roomSession?.code
            ? `Room ${roomSession.code}${roomSession.operatorPin ? ` · PIN ${roomSession.operatorPin}` : ''}`
            : undefined
        }
        onClose={() => setQrOpen(false)}
        onToast={onToast}
      />
    </>
  );
};
