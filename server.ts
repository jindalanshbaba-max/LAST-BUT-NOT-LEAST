import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  extractStudentDoubtCandidate,
  extractYouTubeVideoId,
  parseStrictSingleVote,
  PRESET_OPTION_MAP,
  type ClassRanker,
  type FastestWinner,
  type PinnedDoubt,
  type PollOptionSpec,
  type PollPresetType,
  type PollRoomSummary,
  type StudentDoubtItem,
  type VotePolicy,
  type YouTubeStreamInfo,
} from './src/shared/pollParser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

interface VoterRecord {
  optionIndex: number;
  changes: number;
  lastVoteAt: number;
  authorName: string;
  firstVoteElapsedMs: number;
}

interface RoomSource {
  videoId: string;
  title: string;
  channelTitle: string;
  liveChatId: string;
  nextPageToken?: string;
  active: boolean;
  error?: string;
  lastPollAt?: number;
}

interface PollRoom {
  code: string;
  boardToken: string;
  operatorPin: string;
  operatorToken: string;
  question: string;
  preset: PollPresetType;
  options: PollOptionSpec[];
  votes: number[];
  voters: Map<string, VoterRecord>;
  spamStrikes: Map<string, number>;
  bannedSpammers: Set<string>;
  seenMessageIds: Set<string>;
  spamBlockedCount: number;
  duplicateIgnoredCount: number;
  chatMessagesScanned: number;
  lastBlockedSample: string;
  running: boolean;
  revealed: boolean;
  correctOptionIndex: number | null;
  roundSeq: number;
  scoredRounds: Set<number>;
  leaderboard: Map<
    string,
    {
      name: string;
      rounds: Map<number, { pts: number; sec: number }>;
    }
  >;
  recentDoubts: StudentDoubtItem[];
  pinnedDoubt: PinnedDoubt | null;
  durationSec: number;
  startedAt: number | null;
  stoppedAt: number | null;
  stopReason: 'manual' | 'timeout' | null;
  policy: VotePolicy;
  allowNumericAlias: boolean;
  source: RoomSource | null;
  youtubeAccessToken: string | null;
  pollTimeout: ReturnType<typeof setTimeout> | null;
  autoStopTimeout: ReturnType<typeof setTimeout> | null;
  dirty: boolean;
  subscribers: Set<WebSocket>;
  failedPinAttempts: number;
  pinLockedUntil: number;
  lastActivityAt: number;
}

interface SharedNotesBundle {
  id: string;
  buffer: Buffer;
  filename: string;
  createdAt: number;
}

const rooms = new Map<string, PollRoom>();
const sharedNotes = new Map<string, SharedNotesBundle>();
const SHARED_NOTES_DIR = path.resolve('/tmp', 'atk-shared-notes');

function ensureSharedNotesDir(): void {
  try {
    if (!fs.existsSync(SHARED_NOTES_DIR)) {
      fs.mkdirSync(SHARED_NOTES_DIR, { recursive: true });
    }
  } catch {
    // ignore disk errors and fall back to memory
  }
}

function saveSharedNoteToDisk(item: SharedNotesBundle): void {
  try {
    ensureSharedNotesDir();
    fs.writeFileSync(path.join(SHARED_NOTES_DIR, `${item.id}.pdf`), item.buffer);
    fs.writeFileSync(
      path.join(SHARED_NOTES_DIR, `${item.id}.json`),
      JSON.stringify({ id: item.id, filename: item.filename, createdAt: item.createdAt })
    );
  } catch {
    // ignore
  }
}

function loadSharedNote(shareId: string): SharedNotesBundle | null {
  if (!/^[a-f0-9]{6,32}$/i.test(shareId)) return null;
  const cached = sharedNotes.get(shareId);
  if (cached) return cached;
  try {
    const metaPath = path.join(SHARED_NOTES_DIR, `${shareId}.json`);
    const pdfPath = path.join(SHARED_NOTES_DIR, `${shareId}.pdf`);
    if (!fs.existsSync(metaPath) || !fs.existsSync(pdfPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as {
      id?: string;
      filename?: string;
      createdAt?: number;
    };
    const buffer = fs.readFileSync(pdfPath);
    const bundle: SharedNotesBundle = {
      id: shareId,
      filename: meta.filename || 'Class_Notes.pdf',
      createdAt: Number(meta.createdAt) || Date.now(),
      buffer,
    };
    sharedNotes.set(shareId, bundle);
    return bundle;
  } catch {
    return null;
  }
}

function cleanupOldSharedNotes(): void {
  const now = Date.now();
  for (const [id, item] of sharedNotes.entries()) {
    if (now - item.createdAt > 12 * 3600 * 1000) {
      sharedNotes.delete(id);
      try {
        fs.rmSync(path.join(SHARED_NOTES_DIR, `${id}.pdf`), { force: true });
        fs.rmSync(path.join(SHARED_NOTES_DIR, `${id}.json`), { force: true });
      } catch {
        // ignore
      }
    }
  }
  while (sharedNotes.size > 40) {
    const oldestKey = sharedNotes.keys().next().value;
    if (!oldestKey) break;
    sharedNotes.delete(oldestKey);
  }
}

function generateRoomCode(): string {
  for (let i = 0; i < 30; i++) {
    const code = String(crypto.randomInt(100000, 999999));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function generatePin(): string {
  return String(crypto.randomInt(1000, 9999));
}

function generateSecret(): string {
  return crypto.randomBytes(18).toString('hex');
}

function syncRoundLeaderboard(room: PollRoom): void {
  const round = room.roundSeq;
  for (const [uid, entry] of room.leaderboard.entries()) {
    entry.rounds.delete(round);
    if (entry.rounds.size === 0) room.leaderboard.delete(uid);
  }
  room.scoredRounds.delete(round);

  if (
    !room.revealed ||
    room.correctOptionIndex === null ||
    room.correctOptionIndex < 0 ||
    room.correctOptionIndex >= room.options.length
  ) {
    return;
  }

  const targetIdx = room.correctOptionIndex;
  const winners = Array.from(room.voters.entries())
    .filter(([, v]) => v.optionIndex === targetIdx)
    .sort((a, b) => a[1].firstVoteElapsedMs - b[1].firstVoteElapsedMs);

  room.scoredRounds.add(round);
  winners.forEach(([uid, v], rank) => {
    const speedBonus = rank === 0 ? 5 : rank === 1 ? 4 : rank === 2 ? 3 : rank < 5 ? 2 : 0;
    const pts = 10 + speedBonus;
    const sec = Math.round(v.firstVoteElapsedMs / 100) / 10;
    let rec = room.leaderboard.get(uid);
    if (!rec) {
      rec = { name: v.authorName || 'Student', rounds: new Map() };
      room.leaderboard.set(uid, rec);
    } else if (v.authorName) {
      rec.name = v.authorName;
    }
    rec.rounds.set(round, { pts, sec });
  });
}

function serializeSummary(room: PollRoom): PollRoomSummary {
  const totalVotes = room.votes.reduce((sum, n) => sum + n, 0);
  let fastestWinners: FastestWinner[] = [];
  if (
    room.revealed &&
    room.correctOptionIndex !== null &&
    room.correctOptionIndex >= 0 &&
    room.correctOptionIndex < room.options.length
  ) {
    const targetIdx = room.correctOptionIndex;
    const optKey = room.options[targetIdx]?.key || '';
    fastestWinners = Array.from(room.voters.values())
      .filter((v) => v.optionIndex === targetIdx)
      .sort((a, b) => a.firstVoteElapsedMs - b.firstVoteElapsedMs)
      .slice(0, 5)
      .map((v) => ({
        name: v.authorName || 'Student',
        timeSec: Math.round(v.firstVoteElapsedMs / 100) / 10,
        optionKey: optKey,
      }));
  }

  const classLeaderboard: ClassRanker[] = Array.from(room.leaderboard.values())
    .map((entry) => {
      let points = 0;
      let fastestBestSec = Infinity;
      for (const r of entry.rounds.values()) {
        points += r.pts;
        if (r.sec < fastestBestSec) fastestBestSec = r.sec;
      }
      return {
        name: entry.name,
        points,
        correctCount: entry.rounds.size,
        fastestBestSec: Number.isFinite(fastestBestSec) ? fastestBestSec : 0,
      };
    })
    .filter((r) => r.correctCount > 0)
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.correctCount - a.correctCount ||
        a.fastestBestSec - b.fastestBestSec
    )
    .slice(0, 10);

  return {
    code: room.code,
    question: room.question,
    preset: room.preset,
    options: room.options,
    votes: [...room.votes],
    totalVotes,
    spamBlockedCount: room.spamBlockedCount,
    duplicateIgnoredCount: room.duplicateIgnoredCount,
    chatMessagesScanned: room.chatMessagesScanned,
    lastBlockedSample: room.lastBlockedSample,
    running: room.running,
    revealed: room.revealed,
    correctOptionIndex: room.correctOptionIndex,
    fastestWinners,
    classLeaderboard,
    totalPollsScored: room.scoredRounds.size,
    recentDoubts: room.recentDoubts.slice(0, 30),
    pinnedDoubt: room.pinnedDoubt,
    durationSec: room.durationSec,
    startedAt: room.startedAt,
    stoppedAt: room.stoppedAt,
    stopReason: room.stopReason,
    policy: room.policy,
    allowNumericAlias: room.allowNumericAlias,
    source: room.source
      ? {
          videoId: room.source.videoId,
          title: room.source.title,
          channelTitle: room.source.channelTitle,
          liveChatId: room.source.liveChatId,
          active: room.source.active,
          error: room.source.error,
          lastPollAt: room.source.lastPollAt,
        }
      : null,
    updatedAt: Date.now(),
  };
}

function broadcastRoomNow(room: PollRoom): void {
  room.dirty = false;
  if (room.subscribers.size === 0) return;
  const payload = JSON.stringify({ type: 'room_state', summary: serializeSummary(room) });
  for (const ws of room.subscribers) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function clearAutoStopTimer(room: PollRoom): void {
  if (room.autoStopTimeout) {
    clearTimeout(room.autoStopTimeout);
    room.autoStopTimeout = null;
  }
}

function scheduleAutoStopTimer(room: PollRoom): void {
  clearAutoStopTimer(room);
  if (!room.running || room.durationSec <= 0 || !room.startedAt) return;
  const remainingMs = Math.max(0, room.startedAt + room.durationSec * 1000 - Date.now());
  room.autoStopTimeout = setTimeout(() => {
    room.autoStopTimeout = null;
    if (!room.running) return;
    room.running = false;
    room.stoppedAt = Date.now();
    room.stopReason = 'timeout';
    stopRoomPolling(room);
    broadcastRoomNow(room);
  }, remainingMs);
}

function stopRoomPolling(room: PollRoom): void {
  if (room.pollTimeout) {
    clearTimeout(room.pollTimeout);
    room.pollTimeout = null;
  }
  if (room.source) {
    room.source.active = false;
  }
}

function resetPollTallies(room: PollRoom): void {
  room.votes = room.options.map(() => 0);
  room.voters.clear();
  room.spamStrikes.clear();
  room.bannedSpammers.clear();
  room.seenMessageIds.clear();
  room.spamBlockedCount = 0;
  room.duplicateIgnoredCount = 0;
  room.chatMessagesScanned = 0;
  room.lastBlockedSample = '';
  room.correctOptionIndex = null;
}

function recordStudentDoubt(
  room: PollRoom,
  msgId: string,
  authorName: string,
  messageText: string,
  publishedAtMs: number
): boolean {
  const candidate = extractStudentDoubtCandidate(messageText);
  if (!candidate) return false;
  const norm = candidate.toLowerCase();
  const alreadyExists = room.recentDoubts.some(
    (d) => (msgId && d.id === msgId) || d.text.toLowerCase() === norm
  );
  if (alreadyExists) return false;

  const item: StudentDoubtItem = {
    id: msgId || crypto.randomBytes(6).toString('hex'),
    author: (authorName || 'Student').trim().slice(0, 40) || 'Student',
    text: candidate,
    publishedAt: Number.isFinite(publishedAtMs) ? publishedAtMs : Date.now(),
  };
  room.recentDoubts = [item, ...room.recentDoubts].slice(0, 30);
  room.dirty = true;
  return true;
}

function ingestChatMessage(
  room: PollRoom,
  msgId: string,
  authorId: string,
  authorName: string,
  messageText: string,
  publishedAtMs: number
): void {
  if (!room.running) return;
  const pollEndAt =
    room.durationSec > 0 && room.startedAt ? room.startedAt + room.durationSec * 1000 : null;
  if (pollEndAt && (Date.now() > pollEndAt || (Number.isFinite(publishedAtMs) && publishedAtMs > pollEndAt))) {
    return;
  }
  if (!msgId || !authorId) return;
  if (room.seenMessageIds.has(msgId)) return;

  // Cap seen IDs cleanly so 2-hour live streams stay low memory
  if (room.seenMessageIds.size > 12000) {
    room.seenMessageIds.clear();
  }
  room.seenMessageIds.add(msgId);

  // Skip pre-poll historical backlog messages returned on first fetch
  if (room.startedAt && Number.isFinite(publishedAtMs) && publishedAtMs < room.startedAt - 2000) {
    return;
  }

  room.chatMessagesScanned++;

  if (room.bannedSpammers.has(authorId)) {
    room.spamBlockedCount++;
    room.dirty = true;
    return;
  }

  const parsed = parseStrictSingleVote(messageText, room.options, room.allowNumericAlias);

  if (!parsed.valid) {
    if (parsed.reason === 'multi_option_spam' || parsed.reason === 'negation_spam') {
      room.spamBlockedCount++;
      const preview = `${authorName ? `${authorName}: ` : ''}${messageText}`.slice(0, 64);
      room.lastBlockedSample = preview;
      const strikes = (room.spamStrikes.get(authorId) || 0) + 1;
      room.spamStrikes.set(authorId, strikes);
      if (strikes >= 3) {
        room.bannedSpammers.add(authorId);
      }
      room.dirty = true;
    } else if (parsed.reason === 'no_match' || parsed.reason === 'too_long') {
      recordStudentDoubt(room, msgId, authorName, messageText, publishedAtMs);
    }
    return;
  }

  const now = Date.now();
  const existing = room.voters.get(authorId);

  if (!existing) {
    const startBase = room.startedAt || now;
    const voteMs = Number.isFinite(publishedAtMs) && publishedAtMs >= startBase ? publishedAtMs : now;
    const firstVoteElapsedMs = Math.max(100, voteMs - startBase);

    room.voters.set(authorId, {
      optionIndex: parsed.optionIndex,
      changes: 0,
      lastVoteAt: now,
      authorName: (authorName || 'Student').trim().slice(0, 40) || 'Student',
      firstVoteElapsedMs,
    });
    if (parsed.optionIndex >= 0 && parsed.optionIndex < room.votes.length) {
      room.votes[parsed.optionIndex] = (room.votes[parsed.optionIndex] || 0) + 1;
      room.dirty = true;
    }
    return;
  }

  // Existing voter: enforce 1 user = 1 vote or max 1 change with anti-flood cooldown
  if (existing.optionIndex === parsed.optionIndex) {
    room.duplicateIgnoredCount++;
    room.dirty = true;
    return;
  }

  if (room.policy === 'lock_first' || existing.changes >= 1) {
    room.duplicateIgnoredCount++;
    const strikes = (room.spamStrikes.get(authorId) || 0) + 1;
    room.spamStrikes.set(authorId, strikes);
    if (strikes >= 4) {
      room.bannedSpammers.add(authorId);
    }
    room.dirty = true;
    return;
  }

  // Allow 1 controlled vote change only if at least 2.5s elapsed since original vote
  if (now - existing.lastVoteAt < 2500) {
    room.duplicateIgnoredCount++;
    room.dirty = true;
    return;
  }

  const oldIdx = existing.optionIndex;
  if (oldIdx >= 0 && oldIdx < room.votes.length && room.votes[oldIdx] > 0) {
    room.votes[oldIdx] -= 1;
  }
  room.votes[parsed.optionIndex] = (room.votes[parsed.optionIndex] || 0) + 1;
  existing.optionIndex = parsed.optionIndex;
  existing.changes += 1;
  existing.lastVoteAt = now;
  room.dirty = true;
}

interface YouTubeLiveChatResponse {
  nextPageToken?: string;
  pollingIntervalMillis?: number;
  items?: Array<{
    id?: string;
    snippet?: {
      displayMessage?: string;
      publishedAt?: string;
      type?: string;
    };
    authorDetails?: {
      channelId?: string;
      displayName?: string;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string }>;
  };
}

function scheduleNextYouTubePoll(room: PollRoom, delayMs: number): void {
  if (!room.running || !room.source?.liveChatId) return;
  if (room.pollTimeout) clearTimeout(room.pollTimeout);

  room.pollTimeout = setTimeout(() => {
    void pollYouTubeChatOnce(room);
  }, delayMs);
}

async function pollYouTubeChatOnce(room: PollRoom): Promise<void> {
  if (!room.running || !room.source?.liveChatId) {
    stopRoomPolling(room);
    return;
  }

  // Auto-stop safety cap if left running over 45 minutes unattended
  if (room.startedAt && Date.now() - room.startedAt > 45 * 60 * 1000) {
    room.running = false;
    stopRoomPolling(room);
    broadcastRoomNow(room);
    return;
  }

  const accessToken = room.youtubeAccessToken;
  const serverApiKey = process.env.YOUTUBE_API_KEY?.trim() || '';

  if (!accessToken && !serverApiKey) {
    room.source.active = false;
    room.source.error = 'Google sign-in session required to read live chat.';
    broadcastRoomNow(room);
    return;
  }

  const params = new URLSearchParams({
    liveChatId: room.source.liveChatId,
    part: 'snippet,authorDetails',
    maxResults: '500',
  });
  if (room.source.nextPageToken) {
    params.set('pageToken', room.source.nextPageToken);
  }
  if (!accessToken && serverApiKey) {
    params.set('key', serverApiKey);
  }

  const url = `https://www.googleapis.com/youtube/v3/liveChat/messages?${params.toString()}`;
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let nextDelayMs = 4000;

  try {
    room.source.active = true;
    const ytRes = await fetch(url, { headers });
    const data = (await ytRes.json()) as YouTubeLiveChatResponse;

    if (!ytRes.ok) {
      const reason = data?.error?.errors?.[0]?.reason || '';
      const msg = data?.error?.message || `YouTube API returned ${ytRes.status}`;
      if (ytRes.status === 401 || ytRes.status === 403) {
        if (ytRes.status === 401) {
          room.youtubeAccessToken = null;
        }
        room.source.active = false;
        room.source.error =
          ytRes.status === 401
            ? 'Google session expired. Click Sign in with Google again.'
            : reason === 'quotaExceeded'
            ? 'Free daily YouTube quota limit reached for this project.'
            : msg;
        broadcastRoomNow(room);
        return;
      }
      room.source.error = msg;
      nextDelayMs = 6000;
    } else {
      room.source.error = undefined;
      room.source.lastPollAt = Date.now();
      if (data.nextPageToken) {
        room.source.nextPageToken = data.nextPageToken;
      }
      if (Array.isArray(data.items)) {
        for (const item of data.items) {
          if (item.snippet?.type && item.snippet.type !== 'textMessageEvent' && item.snippet.type !== 'superChatEvent') {
            continue;
          }
          const msgId = item.id || '';
          const authorId = item.authorDetails?.channelId || '';
          const authorName = item.authorDetails?.displayName || '';
          const text = item.snippet?.displayMessage || '';
          const publishedAtMs = item.snippet?.publishedAt ? Date.parse(item.snippet.publishedAt) : Date.now();
          ingestChatMessage(room, msgId, authorId, authorName, text, publishedAtMs);
        }
      }
      const ytInterval = Number(data.pollingIntervalMillis) || 3500;
      nextDelayMs = Math.max(3000, Math.min(10000, ytInterval));
    }
  } catch (err) {
    room.source.error = err instanceof Error ? err.message : 'Network error reading live chat';
    nextDelayMs = 6000;
  }

  room.lastActivityAt = Date.now();
  if (room.running && room.source?.liveChatId) {
    scheduleNextYouTubePoll(room, nextDelayMs);
  }
}

function startRoomPollingIfReady(room: PollRoom): void {
  if (!room.running || !room.source?.liveChatId) return;
  if (!room.youtubeAccessToken && !process.env.YOUTUBE_API_KEY?.trim()) return;
  if (room.pollTimeout) clearTimeout(room.pollTimeout);
  room.source.error = undefined;
  room.source.active = true;
  void pollYouTubeChatOnce(room);
}

function getRoomOr404(req: Request, res: Response): PollRoom | null {
  const rawCode = String(req.params.code || '').trim();
  if (!/^\d{6}$/.test(rawCode)) {
    res.status(400).json({ error: 'Invalid 6-digit room code' });
    return null;
  }
  const room = rooms.get(rawCode);
  if (!room) {
    res.status(404).json({ error: 'Room not found. Check the 6-digit Room Code.' });
    return null;
  }
  room.lastActivityAt = Date.now();
  return room;
}

function requireOperatorAuth(room: PollRoom, req: Request, res: Response): boolean {
  const token = String(req.headers['x-operator-token'] || '');
  if (!token || token !== room.operatorToken) {
    res.status(401).json({ error: 'Operator authentication required' });
    return false;
  }
  return true;
}

function requireBoardOrOperatorAuth(room: PollRoom, req: Request, res: Response): boolean {
  const opToken = String(req.headers['x-operator-token'] || '');
  const boardToken = String(req.headers['x-board-token'] || '');
  if ((opToken && opToken === room.operatorToken) || (boardToken && boardToken === room.boardToken)) {
    return true;
  }
  res.status(401).json({ error: 'Room session authorization required' });
  return false;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) return null;
  return token;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // APK / Capacitor / cross-origin mobile wrapper support on /api/*
  app.use('/api', (req, res, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '*';
    res.setHeader('Access-Control-Allow-Origin', reqOrigin || '*');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-operator-token, x-board-token'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      activeRooms: rooms.size,
      hasServerYoutubeKey: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
    });
  });

  // Create a room (from TV Board or Operator Console)
  app.post('/api/rooms', (req, res) => {
    const presetRaw = String(req.body?.preset || 'abcd');
    const preset: PollPresetType =
      presetRaw === 'tf' || presetRaw === 'yn' ? presetRaw : 'abcd';
    const options = PRESET_OPTION_MAP[preset].map((o) => ({ ...o }));
    const durationSec = Math.max(0, Math.min(300, Number(req.body?.durationSec) || 45));
    const questionRaw = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const question = (questionRaw || 'Live Class Poll').slice(0, 120);

    const code = generateRoomCode();
    const room: PollRoom = {
      code,
      boardToken: generateSecret(),
      operatorPin: generatePin(),
      operatorToken: generateSecret(),
      question,
      preset,
      options,
      votes: options.map(() => 0),
      voters: new Map(),
      spamStrikes: new Map(),
      bannedSpammers: new Set(),
      seenMessageIds: new Set(),
      spamBlockedCount: 0,
      duplicateIgnoredCount: 0,
      chatMessagesScanned: 0,
      lastBlockedSample: '',
      running: false,
      revealed: false,
      correctOptionIndex: null,
      roundSeq: 1,
      scoredRounds: new Set(),
      leaderboard: new Map(),
      recentDoubts: [],
      pinnedDoubt: null,
      durationSec,
      startedAt: null,
      stoppedAt: null,
      stopReason: null,
      policy: 'lock_first',
      allowNumericAlias: true,
      source: null,
      youtubeAccessToken: null,
      pollTimeout: null,
      autoStopTimeout: null,
      dirty: false,
      subscribers: new Set(),
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      lastActivityAt: Date.now(),
    };
    rooms.set(code, room);

    res.status(201).json({
      code: room.code,
      boardToken: room.boardToken,
      operatorPin: room.operatorPin,
      operatorToken: room.operatorToken,
      summary: serializeSummary(room),
    });
  });

  // Get compact room state
  app.get('/api/rooms/:code', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;
    res.json({ summary: serializeSummary(room) });
  });

  // Pair Operator to an existing Room using 4-digit PIN
  app.post('/api/rooms/:code/auth', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;

    if (Date.now() < room.pinLockedUntil) {
      res.status(429).json({ error: 'Too many incorrect PIN attempts. Wait 60 seconds.' });
      return;
    }

    const pin = String(req.body?.pin || '').trim();
    if (!pin || pin !== room.operatorPin) {
      room.failedPinAttempts += 1;
      if (room.failedPinAttempts >= 8) {
        room.pinLockedUntil = Date.now() + 60_000;
        room.failedPinAttempts = 0;
      }
      res.status(403).json({ error: 'Incorrect 4-digit PIN for this Room Code.' });
      return;
    }

    room.failedPinAttempts = 0;
    res.json({
      code: room.code,
      operatorToken: room.operatorToken,
      summary: serializeSummary(room),
    });
  });

  // Connect TV Board to a room created from Operator Console (requires 4-digit PIN)
  app.post('/api/rooms/:code/board-join', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;

    if (Date.now() < room.pinLockedUntil) {
      res.status(429).json({ error: 'Too many incorrect PIN attempts. Wait 60 seconds.' });
      return;
    }

    const pin = String(req.body?.pin || '').trim();
    if (!pin || pin !== room.operatorPin) {
      room.failedPinAttempts += 1;
      if (room.failedPinAttempts >= 8) {
        room.pinLockedUntil = Date.now() + 60_000;
        room.failedPinAttempts = 0;
      }
      res.status(403).json({ error: 'Enter the 4-digit Operator PIN to connect.' });
      return;
    }

    room.failedPinAttempts = 0;
    res.json({
      code: room.code,
      boardToken: room.boardToken,
      operatorPin: room.operatorPin,
      summary: serializeSummary(room),
    });
  });

  // Update poll configuration & anti-spam rules
  app.post('/api/rooms/:code/config', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;
    if (!requireBoardOrOperatorAuth(room, req, res)) return;

    const body = (req.body || {}) as Record<string, unknown>;
    const { preset, question, durationSec, policy, allowNumericAlias } = body;

    if (preset === 'abcd' || preset === 'tf' || preset === 'yn') {
      const nextPreset: PollPresetType = preset;
      if (nextPreset !== room.preset) {
        room.preset = nextPreset;
        room.options = PRESET_OPTION_MAP[nextPreset].map((o) => ({ ...o }));
        resetPollTallies(room);
        room.revealed = false;
      }
    }

    if (typeof question === 'string') {
      room.question = (question.trim() || 'Live Class Poll').slice(0, 120);
    }

    if (durationSec !== undefined) {
      const parsedDur = Number(durationSec);
      if (Number.isFinite(parsedDur)) {
        room.durationSec = Math.max(0, Math.min(300, Math.round(parsedDur)));
        if (room.running) {
          scheduleAutoStopTimer(room);
        }
      }
    }

    if (policy === 'lock_first' || policy === 'allow_one_change') {
      room.policy = policy;
    }

    if (typeof allowNumericAlias === 'boolean') {
      room.allowNumericAlias = allowNumericAlias;
    }

    broadcastRoomNow(room);
    res.json({ summary: serializeSummary(room) });
  });

  // Attach YouTube live stream to room (Operator only)
  app.post('/api/rooms/:code/source', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;
    if (!requireOperatorAuth(room, req, res)) return;

    const bearer = extractBearerToken(req);
    const videoId = extractYouTubeVideoId(String(req.body?.videoId || ''));
    const liveChatId = String(req.body?.liveChatId || '').trim();
    const title = String(req.body?.title || 'YouTube Live Stream').trim().slice(0, 140);
    const channelTitle = String(req.body?.channelTitle || '').trim().slice(0, 100);

    if (!videoId || !liveChatId || liveChatId.length > 200) {
      res.status(400).json({ error: 'Valid YouTube live stream with active live chat is required.' });
      return;
    }

    stopRoomPolling(room);
    room.youtubeAccessToken = bearer;
    room.source = {
      videoId,
      title,
      channelTitle,
      liveChatId,
      nextPageToken: undefined,
      active: false,
      error: undefined,
    };

    if (room.running) {
      startRoomPollingIfReady(room);
    }

    broadcastRoomNow(room);
    res.json({ summary: serializeSummary(room) });
  });

  // Set or clear correct option for Fastest Finger First leaderboard
  app.post('/api/rooms/:code/poll/correct', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;
    if (!requireBoardOrOperatorAuth(room, req, res)) return;

    const raw = (req.body || {}) as { correctOptionIndex?: unknown };
    if (raw.correctOptionIndex === null || raw.correctOptionIndex === undefined) {
      room.correctOptionIndex = null;
    } else {
      const idx = Number(raw.correctOptionIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.options.length) {
        res.status(400).json({ error: 'Invalid option index' });
        return;
      }
      room.correctOptionIndex = idx;
    }

    syncRoundLeaderboard(room);
    broadcastRoomNow(room);
    res.json({ summary: serializeSummary(room) });
  });

  // Pin or unpin a student doubt to the TV whiteboard
  app.post('/api/rooms/:code/doubt/pin', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;
    if (!requireBoardOrOperatorAuth(room, req, res)) return;

    const body = (req.body || {}) as {
      doubt?: { id?: unknown; author?: unknown; text?: unknown } | null;
    };

    if (!body.doubt) {
      room.pinnedDoubt = null;
    } else {
      const text = String(body.doubt.text || '').trim().slice(0, 200);
      if (!text) {
        res.status(400).json({ error: 'Doubt text is required' });
        return;
      }
      const author = String(body.doubt.author || 'Student').trim().slice(0, 48) || 'Student';
      const id = String(body.doubt.id || crypto.randomBytes(6).toString('hex')).slice(0, 64);
      room.pinnedDoubt = {
        id,
        author,
        text,
        pinnedAt: Date.now(),
      };
    }

    broadcastRoomNow(room);
    res.json({ summary: serializeSummary(room) });
  });

  // Pull latest student doubts from YouTube Live Chat even when poll is idle
  app.post('/api/rooms/:code/doubts/fetch', async (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;
    if (!requireOperatorAuth(room, req, res)) return;

    const bearer = extractBearerToken(req);
    if (bearer) {
      room.youtubeAccessToken = bearer;
    }

    if (!room.source?.liveChatId) {
      res.status(400).json({ error: 'Link a YouTube Live stream first.' });
      return;
    }

    const accessToken = room.youtubeAccessToken;
    const serverApiKey = process.env.YOUTUBE_API_KEY?.trim() || '';
    if (!accessToken && !serverApiKey) {
      res.status(401).json({ error: 'Google sign-in or server YouTube key required.' });
      return;
    }

    try {
      const params = new URLSearchParams({
        liveChatId: room.source.liveChatId,
        part: 'snippet,authorDetails',
        maxResults: '200',
      });
      if (!room.running && room.source.nextPageToken) {
        params.set('pageToken', room.source.nextPageToken);
      }
      if (!accessToken && serverApiKey) {
        params.set('key', serverApiKey);
      }
      const headers: Record<string, string> = {};
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const ytRes = await fetch(
        `https://www.googleapis.com/youtube/v3/liveChat/messages?${params.toString()}`,
        { headers }
      );
      const data = (await ytRes.json()) as YouTubeLiveChatResponse;
      if (!ytRes.ok) {
        res.status(ytRes.status).json({
          error: data.error?.message || `YouTube returned ${ytRes.status}`,
        });
        return;
      }

      if (!room.running && data.nextPageToken) {
        room.source.nextPageToken = data.nextPageToken;
      }

      let addedCount = 0;
      if (Array.isArray(data.items)) {
        for (const item of data.items) {
          if (item.snippet?.type && item.snippet.type !== 'textMessageEvent') {
            continue;
          }
          const msgId = item.id || '';
          const authorName = item.authorDetails?.displayName || 'Student';
          const text = item.snippet?.displayMessage || '';
          const publishedAtMs = item.snippet?.publishedAt ? Date.parse(item.snippet.publishedAt) : Date.now();
          if (recordStudentDoubt(room, msgId, authorName, text, publishedAtMs)) {
            addedCount++;
          }
        }
      }

      broadcastRoomNow(room);
      res.json({ addedCount, summary: serializeSummary(room) });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch live chat doubts',
      });
    }
  });

  // Start / Reset / Stop / Reveal poll
  app.post('/api/rooms/:code/poll/:action', (req, res) => {
    const room = getRoomOr404(req, res);
    if (!room) return;
    if (!requireBoardOrOperatorAuth(room, req, res)) return;

    const action = req.params.action;
    const bearer = extractBearerToken(req);
    if (bearer) {
      room.youtubeAccessToken = bearer;
    }

    if (action === 'start') {
      clearAutoStopTimer(room);
      resetPollTallies(room);
      room.roundSeq += 1;
      if (room.source) {
        room.source.nextPageToken = undefined;
        room.source.error = undefined;
      }
      room.running = true;
      room.revealed = false;
      room.startedAt = Date.now();
      room.stoppedAt = null;
      room.stopReason = null;
      scheduleAutoStopTimer(room);
      startRoomPollingIfReady(room);
    } else if (action === 'stop') {
      clearAutoStopTimer(room);
      room.running = false;
      room.stoppedAt = Date.now();
      room.stopReason = 'manual';
      stopRoomPolling(room);
    } else if (action === 'reset') {
      clearAutoStopTimer(room);
      resetPollTallies(room);
      room.roundSeq += 1;
      room.revealed = false;
      room.stoppedAt = null;
      room.stopReason = null;
      room.startedAt = room.running ? Date.now() : null;
      if (room.source) {
        room.source.nextPageToken = undefined;
      }
      if (room.running) {
        scheduleAutoStopTimer(room);
      }
    } else if (action === 'reveal') {
      const nextReveal = typeof req.body?.revealed === 'boolean' ? req.body.revealed : !room.revealed;
      room.revealed = nextReveal;
      syncRoundLeaderboard(room);
    } else {
      res.status(400).json({ error: 'Invalid poll action' });
      return;
    }

    broadcastRoomNow(room);
    res.json({ summary: serializeSummary(room) });
  });

  // List teacher's channel live / upcoming streams using their Google Sign-In Bearer token
  app.get('/api/youtube/live-videos', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sign in with Google first to load your channel live videos.' });
      return;
    }

    try {
      const params = new URLSearchParams({
        part: 'snippet,status,contentDetails',
        mine: 'true',
        broadcastType: 'all',
        maxResults: '25',
      });
      const ytRes = await fetch(
        `https://www.googleapis.com/youtube/v3/liveBroadcasts?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const rawText = await ytRes.text();
      let data: {
        items?: Array<{
          id?: string;
          snippet?: {
            title?: string;
            channelTitle?: string;
            liveChatId?: string;
            scheduledStartTime?: string;
            thumbnails?: {
              medium?: { url?: string };
              high?: { url?: string };
              default?: { url?: string };
            };
          };
          status?: { lifeCycleStatus?: string };
        }>;
        error?: { message?: string };
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        res.status(502).json({
          error: `Unexpected response from YouTube (${ytRes.status}).`,
        });
        return;
      }

      if (!ytRes.ok) {
        console.error('[youtube/live-videos]', ytRes.status, data.error?.message || rawText.slice(0, 200));
        res.status(ytRes.status).json({
          error: data.error?.message || `YouTube returned status ${ytRes.status}.`,
        });
        return;
      }

      const priority: Record<string, number> = {
        live: 0,
        testing: 1,
        liveStarting: 2,
        ready: 3,
        created: 4,
        complete: 5,
      };

      const streams: YouTubeStreamInfo[] = (data.items || [])
        .filter((item) => item.id)
        .map((item) => ({
          videoId: String(item.id),
          title: item.snippet?.title || 'Untitled Broadcast',
          channelTitle: item.snippet?.channelTitle || 'Your Channel',
          thumbnailUrl:
            item.snippet?.thumbnails?.medium?.url ||
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.default?.url ||
            '',
          lifeCycleStatus: item.status?.lifeCycleStatus || 'unknown',
          liveChatId: item.snippet?.liveChatId || '',
          scheduledStartTime: item.snippet?.scheduledStartTime,
        }))
        .sort(
          (a, b) =>
            (priority[a.lifeCycleStatus] ?? 9) - (priority[b.lifeCycleStatus] ?? 9)
        );

      res.json({ streams });
    } catch (err) {
      console.error('[youtube/live-videos] fetch error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to connect to YouTube API.',
      });
    }
  });

  // Resolve any pasted YouTube Video URL or ID to its activeLiveChatId
  app.post('/api/youtube/resolve', async (req, res) => {
    const rawInput = String(req.body?.urlOrId || '').trim();
    const videoId = extractYouTubeVideoId(rawInput);
    if (!videoId) {
      res.status(400).json({ error: 'Please paste a valid YouTube Live video link or 11-char ID.' });
      return;
    }

    const token = extractBearerToken(req);
    const serverKey = process.env.YOUTUBE_API_KEY?.trim() || '';
    if (!token && !serverKey) {
      res.status(401).json({
        error: 'Sign in with Google first to resolve and read YouTube live streams.',
      });
      return;
    }

    try {
      const params = new URLSearchParams({
        part: 'snippet,liveStreamingDetails',
        id: videoId,
      });
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      } else {
        params.set('key', serverKey);
      }

      const ytRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
        { headers }
      );
      const data = (await ytRes.json()) as {
        items?: Array<{
          id?: string;
          snippet?: {
            title?: string;
            channelTitle?: string;
            liveBroadcastContent?: string;
            thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
          };
          liveStreamingDetails?: {
            activeLiveChatId?: string;
            scheduledStartTime?: string;
          };
        }>;
        error?: { message?: string };
      };

      if (!ytRes.ok) {
        res.status(ytRes.status).json({
          error: data.error?.message || 'Failed to look up YouTube video.',
        });
        return;
      }

      const video = data.items?.[0];
      if (!video) {
        res.status(404).json({ error: 'Video not found or private.' });
        return;
      }

      const liveChatId = video.liveStreamingDetails?.activeLiveChatId || '';
      if (!liveChatId) {
        res.status(422).json({
          error:
            'This video does not have an active Live Chat right now (stream may be offline, ended, or have chat disabled).',
        });
        return;
      }

      const stream: YouTubeStreamInfo = {
        videoId: String(video.id || videoId),
        title: video.snippet?.title || 'YouTube Live Stream',
        channelTitle: video.snippet?.channelTitle || '',
        thumbnailUrl:
          video.snippet?.thumbnails?.medium?.url ||
          video.snippet?.thumbnails?.default?.url ||
          '',
        lifeCycleStatus: video.snippet?.liveBroadcastContent || 'live',
        liveChatId,
        scheduledStartTime: video.liveStreamingDetails?.scheduledStartTime,
      };

      res.json({ stream });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Network error resolving YouTube video.',
      });
    }
  });

  // Upload generated lecture notes PDF for instant QR code student download
  app.post(
    '/api/notes/share',
    express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '50mb' }),
    (req, res) => {
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 32) {
        res.status(400).json({ error: 'Valid PDF data is required.' });
        return;
      }
      cleanupOldSharedNotes();
      const shareId = crypto.randomBytes(6).toString('hex');
      const rawName = typeof req.query.name === 'string' ? req.query.name : 'Aaj_to_Kal_Academy_Notes.pdf';
      const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'Class_Notes.pdf';
      const filename = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`;
      const bundle: SharedNotesBundle = {
        id: shareId,
        buffer: buf,
        filename,
        createdAt: Date.now(),
      };
      sharedNotes.set(shareId, bundle);
      saveSharedNoteToDisk(bundle);
      res.status(201).json({
        shareId,
        notesPagePath: `/notes/${shareId}`,
        downloadPath: `/api/notes/${shareId}`,
        sizeBytes: buf.length,
        filename,
      });
    }
  );

  // JSON metadata for shared notes bundle
  app.get('/api/notes/:shareId/info', (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    const item = loadSharedNote(shareId);
    if (!item) {
      res.status(404).json({ error: 'Notes link expired or not found.' });
      return;
    }
    res.json({
      shareId: item.id,
      filename: item.filename,
      sizeBytes: item.buffer.length,
      downloadPath: `/api/notes/${item.id}`,
    });
  });

  // Student QR landing page (reliable across all mobile camera QR scanners & in-app browsers)
  app.get('/notes/:shareId', (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    const item = loadSharedNote(shareId);
    const esc = (s: string) =>
      s.replace(/[&<>"']/g, (ch) =>
        ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
      );

    if (!item) {
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Notes Link Expired</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0e14;color:#eef2f7;font-family:system-ui,-apple-system,sans-serif;padding:20px}
    .card{max-width:420px;width:100%;background:#121722;border:1px solid #263145;border-radius:20px;padding:28px;text-align:center}
    h1{margin:0 0 10px;font-size:20px}
    p{margin:0 0 18px;color:#94a3b8;font-size:14px;line-height:1.5}
    a{display:inline-block;padding:12px 20px;border-radius:12px;background:#00c4ff;color:#041822;font-weight:700;text-decoration:none;font-size:14px}
  </style>
</head>
<body>
  <div class="card">
    <h1>Notes Link Expired or Missing</h1>
    <p>Ask your teacher to tap <strong>Share Notes QR</strong> again on the board to generate a fresh PDF link.</p>
    <a href="/">Open Board</a>
  </div>
</body>
</html>`);
      return;
    }

    const mb = (item.buffer.length / (1024 * 1024)).toFixed(2);
    const safeFilename = esc(item.filename);
    const dlUrl = `/api/notes/${encodeURIComponent(item.id)}`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeFilename} · Class Notes PDF</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0e14;color:#eef2f7;font-family:system-ui,-apple-system,sans-serif;padding:20px}
    .card{max-width:440px;width:100%;background:#121722;border:1px solid #28344b;border-radius:22px;padding:26px;box-shadow:0 24px 64px rgba(0,0,0,.65);text-align:center}
    .badge{display:inline-block;padding:5px 12px;border-radius:999px;background:#0b3d52;color:#7fe3ff;font-size:12px;font-weight:700;margin-bottom:14px}
    h1{margin:0 0 8px;font-size:19px;word-break:break-word}
    .meta{color:#94a3b8;font-size:13px;margin:0 0 22px}
    .btn{display:flex;align-items:center;justify-content:center;width:100%;height:48px;border-radius:12px;font-weight:800;font-size:15px;text-decoration:none;margin-bottom:10px}
    .btn-primary{background:#10b981;color:#031d14}
    .btn-secondary{background:#1a2232;border:1px solid #2a364d;color:#e2e8f0;font-weight:700;font-size:14px}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Class Notes PDF Ready</div>
    <h1>${safeFilename}</h1>
    <p class="meta">Size: ${mb} MB · Ready to download</p>
    <a class="btn btn-primary" href="${dlUrl}" download="${safeFilename}">Download PDF Notes</a>
    <a class="btn btn-secondary" href="${dlUrl}?inline=1">View PDF in Browser</a>
  </div>
</body>
</html>`);
  });

  // Student QR scan target / direct PDF binary download
  app.get('/api/notes/:shareId', (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    const item = loadSharedNote(shareId);
    if (!item) {
      res.status(404).send('Notes link expired or not found.');
      return;
    }
    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `${disposition}; filename="${item.filename}"`);
    res.setHeader('Content-Length', String(item.buffer.length));
    res.send(item.buffer);
  });

  // Frontend middleware / static dist serving
  if (!IS_PROD) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path === '/@vite/client') {
        delete req.headers['if-none-match'];
        const origWrite = res.write.bind(res);
        const origEnd = res.end.bind(res);
        const chunks: Buffer[] = [];
        res.write = ((chunk: unknown) => {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          return true;
        }) as typeof res.write;
        res.end = ((chunk?: unknown) => {
          if (chunk && typeof chunk !== 'function') {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          res.write = origWrite;
          res.end = origEnd;
          if (chunks.length === 0) {
            return origEnd();
          }
          const body = Buffer.concat(chunks)
            .toString('utf-8')
            .replace(/transport\.connect\(createHMRHandler\(handleMessage\)\);?/g, '/* HMR disabled */');
          res.removeHeader('Content-Length');
          res.removeHeader('ETag');
          return origEnd(body);
        }) as typeof res.end;
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        return next();
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build missing. Run npm run build.');
      }
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
  });

  wss.on('connection', (ws) => {
    let subscribedCode: string | null = null;

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; code?: string };
        if (msg.type === 'subscribe' && typeof msg.code === 'string') {
          const code = msg.code.trim();
          if (subscribedCode && subscribedCode !== code) {
            rooms.get(subscribedCode)?.subscribers.delete(ws);
          }
          const room = rooms.get(code);
          if (!room) {
            ws.send(JSON.stringify({ type: 'room_error', error: 'Room not found' }));
            return;
          }
          subscribedCode = code;
          room.subscribers.add(ws);
          ws.send(JSON.stringify({ type: 'room_state', summary: serializeSummary(room) }));
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on('close', () => {
      if (subscribedCode) {
        rooms.get(subscribedCode)?.subscribers.delete(ws);
      }
    });
  });

  // Zero-lag throttled broadcast loop (flushes dirty rooms every 750ms)
  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.dirty) {
        broadcastRoomNow(room);
      }
      // Safety timer expiry check + stale room cleanup
      if (
        room.running &&
        room.durationSec > 0 &&
        room.startedAt &&
        now >= room.startedAt + room.durationSec * 1000
      ) {
        clearAutoStopTimer(room);
        room.running = false;
        room.stoppedAt = now;
        room.stopReason = 'timeout';
        stopRoomPolling(room);
        broadcastRoomNow(room);
      }
      if (room.subscribers.size === 0 && !room.running && now - room.lastActivityAt > 6 * 3600 * 1000) {
        clearAutoStopTimer(room);
        stopRoomPolling(room);
        rooms.delete(code);
      }
    }
  }, 750);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Aaj to Kal Academy server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
