import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  Link2,
  LogOut,
  MessageSquareQuote,
  Pin,
  PinOff,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Timer,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  apiUrl,
  getConfiguredServerOrigin,
  setConfiguredServerOrigin,
  wsUrl,
} from '../lib/apiConfig';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
} from '../lib/googleAuth';
import {
  extractYouTubeVideoId,
  type PollPresetType,
  type PollRoomSummary,
  type StudentDoubtItem,
  type VotePolicy,
  type YouTubeStreamInfo,
} from '../shared/pollParser';

async function safeParseJson<T>(res: Response): Promise<{ okJson: boolean; data: T | null; raw: string }> {
  const raw = await res.text();
  try {
    return { okJson: true, data: JSON.parse(raw) as T, raw };
  } catch {
    return { okJson: false, data: null, raw };
  }
}

const STREAM_PRIORITY: Record<string, number> = {
  live: 0,
  testing: 1,
  liveStarting: 2,
  ready: 3,
  created: 4,
  complete: 5,
};

function formatStreamStatus(status: string): { label: string; isLive: boolean } {
  if (status === 'live' || status === 'testing' || status === 'liveStarting') {
    return { label: 'LIVE NOW', isLive: true };
  }
  if (status === 'ready' || status === 'created') {
    return { label: 'SCHEDULED', isLive: false };
  }
  if (status === 'complete') {
    return { label: 'ENDED', isLive: false };
  }
  return { label: status.toUpperCase(), isLive: false };
}

interface OperatorConsoleProps {
  onBackToBoard: () => void;
}

const OP_STORAGE_KEY = 'atk_operator_session_v1';

interface StoredOperatorSession {
  code: string;
  operatorToken: string;
  operatorPin?: string;
}

function loadOperatorSession(): StoredOperatorSession | null {
  try {
    const raw = sessionStorage.getItem(OP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredOperatorSession;
    if (parsed?.code && parsed?.operatorToken) return parsed;
    return null;
  } catch {
    return null;
  }
}

function saveOperatorSession(session: StoredOperatorSession | null) {
  try {
    if (!session) sessionStorage.removeItem(OP_STORAGE_KEY);
    else sessionStorage.setItem(OP_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage failures
  }
}

export const OperatorConsole: React.FC<OperatorConsoleProps> = ({ onBackToBoard }) => {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getAccessToken());
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [session, setSession] = useState<StoredOperatorSession | null>(() => loadOperatorSession());
  const [summary, setSummary] = useState<PollRoomSummary | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  // Room pairing inputs
  const [joinCode, setJoinCode] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [joiningRoom, setJoiningRoom] = useState(false);

  // YouTube streams & URL paste
  const [streams, setStreams] = useState<YouTubeStreamInfo[]>([]);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [apiEnableUrl, setApiEnableUrl] = useState<string | null>(null);
  const [hasServerYoutubeKey, setHasServerYoutubeKey] = useState(false);

  // Poll config & Doubts inputs
  const [questionInput, setQuestionInput] = useState('Live Class Poll');
  const [customDoubtText, setCustomDoubtText] = useState('');
  const [fetchingDoubts, setFetchingDoubts] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getConfiguredServerOrigin());
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [opTimeLeft, setOpTimeLeft] = useState<number>(45);

  useEffect(() => {
    void fetch(apiUrl('/api/health'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { hasServerYoutubeKey?: boolean } | null) => {
        if (d?.hasServerYoutubeKey) setHasServerYoutubeKey(true);
      })
      .catch(() => {});
  }, [serverUrlInput]);

  const wsRef = useRef<WebSocket | null>(null);
  const statusTimerRef = useRef<number | null>(null);

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatusMsg(null), 4200);
  }, []);

  useEffect(() => {
    if (!summary) return;
    const syncRemaining = () => {
      if (summary.running && summary.durationSec > 0 && summary.startedAt) {
        const elapsed = Math.floor((Date.now() - summary.startedAt) / 1000);
        setOpTimeLeft(Math.max(0, summary.durationSec - elapsed));
      } else if (summary.stopReason === 'timeout') {
        setOpTimeLeft(0);
      } else if (summary.startedAt && summary.stoppedAt && summary.durationSec > 0) {
        const elapsed = Math.floor((summary.stoppedAt - summary.startedAt) / 1000);
        setOpTimeLeft(Math.max(0, summary.durationSec - elapsed));
      } else {
        setOpTimeLeft(summary.durationSec);
      }
    };
    syncRemaining();
    if (!summary.running || summary.durationSec <= 0) return;
    const id = window.setInterval(syncRemaining, 500);
    return () => clearInterval(id);
  }, [summary]);

  // Init Firebase Auth state listener
  useEffect(() => {
    const unsub = initGoogleAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
      },
      (signedInUser) => {
        setUser(signedInUser);
        setAccessToken(getAccessToken());
      }
    );
    return unsub;
  }, []);

  // Auto-join from URL query parameters (?room=123456&pin=7890)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = (params.get('room') || '').trim();
    const pinParam = (params.get('pin') || '').trim();
    if (/^\d{6}$/.test(roomParam)) {
      setJoinCode(roomParam);
    }
    if (/^\d{4}$/.test(pinParam)) {
      setJoinPin(pinParam);
    }
    if (/^\d{6}$/.test(roomParam) && /^\d{4}$/.test(pinParam)) {
      void (async () => {
        try {
          const res = await fetch(apiUrl(`/api/rooms/${roomParam}/auth`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pin: pinParam }),
          });
          const data = (await res.json()) as {
            code?: string;
            operatorToken?: string;
            summary?: PollRoomSummary;
            error?: string;
          };
          if (res.ok && data.code && data.operatorToken && data.summary) {
            const nextSession: StoredOperatorSession = {
              code: data.code,
              operatorToken: data.operatorToken,
              operatorPin: pinParam,
            };
            setSession(nextSession);
            saveOperatorSession(nextSession);
            setSummary(data.summary);
            setQuestionInput(data.summary.question);
            notify('ok', `Connected to TV Room ${data.code}`);
          } else if (data.error) {
            notify('err', data.error);
          }
        } catch {
          // ignore auto-join failure
        }
      })();
    }
  }, [notify]);

  // Connect WebSocket when room session is active
  useEffect(() => {
    if (!session?.code) {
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
        ws.send(JSON.stringify({ type: 'subscribe', code: session.code }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            summary?: PollRoomSummary;
            error?: string;
          };
          if (msg.type === 'room_state' && msg.summary) {
            setSummary(msg.summary);
          } else if (msg.type === 'room_error') {
            setSession(null);
            saveOperatorSession(null);
            setSummary(null);
            notify('err', msg.error || 'Room expired. Create or join a room.');
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByCleanup) {
          reconnectTimer = window.setTimeout(connect, 2000);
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
  }, [session?.code, notify]);

  const fetchMyLiveStreamsDirect = useCallback(async (tok: string): Promise<{ streams?: YouTubeStreamInfo[]; status: number; error?: string }> => {
    const params = new URLSearchParams({
      part: 'snippet,status,contentDetails',
      mine: 'true',
      broadcastType: 'all',
      maxResults: '25',
    });
    const ytRes = await fetch(
      `https://www.googleapis.com/youtube/v3/liveBroadcasts?${params.toString()}`,
      { headers: { Authorization: `Bearer ${tok}` } }
    );
    const parsed = await safeParseJson<{
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          liveChatId?: string;
          scheduledStartTime?: string;
          thumbnails?: { medium?: { url?: string }; high?: { url?: string }; default?: { url?: string } };
        };
        status?: { lifeCycleStatus?: string };
      }>;
      error?: { message?: string };
    }>(ytRes);
    if (!ytRes.ok) {
      return {
        status: ytRes.status,
        error: parsed.data?.error?.message || `YouTube returned HTTP ${ytRes.status}`,
      };
    }
    const items = parsed.data?.items || [];
    const list: YouTubeStreamInfo[] = items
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
      .sort((a, b) => (STREAM_PRIORITY[a.lifeCycleStatus] ?? 9) - (STREAM_PRIORITY[b.lifeCycleStatus] ?? 9));
    return { streams: list, status: ytRes.status };
  }, []);

  const fetchMyLiveStreams = useCallback(
    async (tokenOverride?: string) => {
      const tok = tokenOverride || accessToken || getAccessToken();
      if (!tok) return;
      setLoadingStreams(true);
      try {
        let handled = false;
        try {
          const res = await fetch(apiUrl('/api/youtube/live-videos'), {
            headers: { Authorization: `Bearer ${tok}` },
          });
          const parsed = await safeParseJson<{ streams?: YouTubeStreamInfo[]; error?: string }>(res);
          if (parsed.okJson && parsed.data) {
            if (res.status === 401) {
              clearAccessToken();
              setAccessToken(null);
              notify('err', 'Google session expired. Please sign in again.');
              return;
            }
            if (res.ok) {
              setApiEnableUrl(null);
              setStreams(parsed.data.streams || []);
              handled = true;
            } else if (res.status !== 502 && res.status !== 404) {
              const errMsg = parsed.data.error || `Could not load channel live videos (${res.status}).`;
              const matchUrl = errMsg.match(/https:\/\/console\.developers\.google\.com\/apis\/api\/youtube\.googleapis\.com[^\s]*/);
              if (matchUrl || errMsg.includes('has not been used in project') || errMsg.includes('is disabled')) {
                setApiEnableUrl(
                  matchUrl?.[0] ||
                    'https://console.developers.google.com/apis/api/youtube.googleapis.com/overview?project=427204058392'
                );
              }
              notify('err', errMsg);
              return;
            }
          }
        } catch {
          // Fall through to direct Google API call
        }

        if (!handled) {
          const direct = await fetchMyLiveStreamsDirect(tok);
          if (direct.status === 401) {
            clearAccessToken();
            setAccessToken(null);
            notify('err', 'Google session expired. Please sign in again.');
            return;
          }
          if (direct.error) {
            const matchUrl = direct.error.match(/https:\/\/console\.developers\.google\.com\/apis\/api\/youtube\.googleapis\.com[^\s]*/);
            if (matchUrl || direct.error.includes('has not been used in project') || direct.error.includes('is disabled')) {
              setApiEnableUrl(
                matchUrl?.[0] ||
                  'https://console.developers.google.com/apis/api/youtube.googleapis.com/overview?project=427204058392'
              );
            }
            notify('err', direct.error);
            return;
          }
          setApiEnableUrl(null);
          setStreams(direct.streams || []);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach YouTube API.';
        notify('err', `Could not load YouTube live streams: ${msg}`);
      } finally {
        setLoadingStreams(false);
      }
    },
    [accessToken, notify, fetchMyLiveStreamsDirect]
  );

  // Auto-load live videos after Google Sign-In
  useEffect(() => {
    if (accessToken) {
      void fetchMyLiveStreams(accessToken);
    }
  }, [accessToken, fetchMyLiveStreams]);

  const handleGoogleSignIn = async (switchAccount = false) => {
    setIsSigningIn(true);
    try {
      const result = await googleSignIn(switchAccount);
      setUser(result.user);
      setAccessToken(result.accessToken);
      setApiEnableUrl(null);
      notify('ok', `Signed in as ${result.user.displayName || result.user.email || 'Teacher'}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In cancelled or failed.';
      notify('err', msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await googleSignOut();
    setUser(null);
    setAccessToken(null);
    setStreams([]);
    notify('ok', 'Signed out of Google');
  };

  const handleCreateRoom = async () => {
    setJoiningRoom(true);
    try {
      const res = await fetch(apiUrl('/api/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: questionInput || 'Live Class Poll', preset: 'abcd', durationSec: 45 }),
      });
      const data = (await res.json()) as {
        code?: string;
        operatorPin?: string;
        operatorToken?: string;
        summary?: PollRoomSummary;
        error?: string;
      };
      if (!res.ok || !data.code || !data.operatorToken || !data.summary) {
        notify('err', data.error || 'Failed to create room');
        return;
      }
      const next: StoredOperatorSession = {
        code: data.code,
        operatorToken: data.operatorToken,
        operatorPin: data.operatorPin,
      };
      setSession(next);
      saveOperatorSession(next);
      setSummary(data.summary);
      notify('ok', `Room ${data.code} created! Enter code ${data.code} on the Smart TV.`);
    } catch {
      notify('err', 'Network error creating room');
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCode.trim();
    const pin = joinPin.trim();
    if (!/^\d{6}$/.test(code) || !/^\d{4}$/.test(pin)) {
      notify('err', 'Enter the 6-digit Room Code and 4-digit PIN shown on the TV.');
      return;
    }
    setJoiningRoom(true);
    try {
      const res = await fetch(apiUrl(`/api/rooms/${code}/auth`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = (await res.json()) as {
        code?: string;
        operatorToken?: string;
        summary?: PollRoomSummary;
        error?: string;
      };
      if (!res.ok || !data.code || !data.operatorToken || !data.summary) {
        notify('err', data.error || 'Failed to connect to room');
        return;
      }
      const next: StoredOperatorSession = {
        code: data.code,
        operatorToken: data.operatorToken,
        operatorPin: pin,
      };
      setSession(next);
      saveOperatorSession(next);
      setSummary(data.summary);
      setQuestionInput(data.summary.question);
      notify('ok', `Connected to TV Room ${data.code}`);
    } catch {
      notify('err', 'Network error connecting to room');
    } finally {
      setJoiningRoom(false);
    }
  };

  const resolveVideoDirect = useCallback(
    async (videoId: string, tok: string): Promise<{ stream?: YouTubeStreamInfo; status: number; error?: string }> => {
      const params = new URLSearchParams({
        part: 'snippet,liveStreamingDetails',
        id: videoId,
      });
      const ytRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
        { headers: { Authorization: `Bearer ${tok}` } }
      );
      const parsed = await safeParseJson<{
        items?: Array<{
          id?: string;
          snippet?: {
            title?: string;
            channelTitle?: string;
            liveBroadcastContent?: string;
            thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
          };
          liveStreamingDetails?: { activeLiveChatId?: string; scheduledStartTime?: string };
        }>;
        error?: { message?: string };
      }>(ytRes);
      if (!ytRes.ok) {
        return {
          status: ytRes.status,
          error: parsed.data?.error?.message || `YouTube returned HTTP ${ytRes.status}`,
        };
      }
      const video = parsed.data?.items?.[0];
      if (!video) {
        return { status: 404, error: 'Video not found or private.' };
      }
      const liveChatId = video.liveStreamingDetails?.activeLiveChatId || '';
      if (!liveChatId) {
        return {
          status: 422,
          error: 'Live Chat is not active on this video yet (make sure Live Chat is enabled in YouTube Studio).',
        };
      }
      return {
        status: 200,
        stream: {
          videoId: String(video.id || videoId),
          title: video.snippet?.title || 'YouTube Live Stream',
          channelTitle: video.snippet?.channelTitle || '',
          thumbnailUrl: video.snippet?.thumbnails?.medium?.url || video.snippet?.thumbnails?.default?.url || '',
          lifeCycleStatus: video.snippet?.liveBroadcastContent || 'live',
          liveChatId,
          scheduledStartTime: video.liveStreamingDetails?.scheduledStartTime,
        },
      };
    },
    []
  );

  const attachStreamToRoom = async (stream: YouTubeStreamInfo) => {
    if (!session) {
      notify('err', 'Connect or create a TV Room first.');
      return;
    }
    let resolvedStream = stream;
    if (!resolvedStream.liveChatId && accessToken) {
      const lookup = await resolveVideoDirect(resolvedStream.videoId, accessToken);
      if (lookup.stream?.liveChatId) {
        resolvedStream = lookup.stream;
      } else {
        notify(
          'err',
          lookup.error || 'Live Chat is not active on this scheduled stream yet. Enable Live Chat in YouTube Studio.'
        );
        return;
      }
    }
    if (!resolvedStream.liveChatId) {
      notify('err', 'Live Chat is not active on this stream yet.');
      return;
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-operator-token': session.operatorToken,
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await fetch(apiUrl(`/api/rooms/${session.code}/source`), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          videoId: resolvedStream.videoId,
          liveChatId: resolvedStream.liveChatId,
          title: resolvedStream.title,
          channelTitle: resolvedStream.channelTitle,
        }),
      });
      const parsed = await safeParseJson<{ summary?: PollRoomSummary; error?: string }>(res);
      if (!res.ok || !parsed.data?.summary) {
        notify('err', parsed.data?.error || `Failed to link live stream (${res.status})`);
        return;
      }
      setSummary(parsed.data.summary);
      notify('ok', `Linked: ${resolvedStream.title}`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to link live stream');
    }
  };

  const handleResolveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = videoUrlInput.trim();
    if (!raw) return;
    const extractedId = extractYouTubeVideoId(raw);
    if (!extractedId) {
      notify('err', 'Please paste a valid YouTube Live video link or 11-character video ID.');
      return;
    }
    setResolvingUrl(true);
    try {
      let resolved: YouTubeStreamInfo | null = null;
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
        const res = await fetch(apiUrl('/api/youtube/resolve'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ urlOrId: raw }),
        });
        const parsed = await safeParseJson<{ stream?: YouTubeStreamInfo; error?: string }>(res);
        if (parsed.okJson && parsed.data) {
          if (res.status === 401) {
            notify('err', parsed.data.error || 'Please sign in with Google first.');
            return;
          }
          if (res.ok && parsed.data.stream) {
            resolved = parsed.data.stream;
          } else if (res.status !== 502 && res.status !== 404) {
            notify('err', parsed.data.error || 'Could not resolve this YouTube Live URL.');
            return;
          }
        }
      } catch {
        // Fallback to direct browser API call below
      }

      if (!resolved) {
        if (!accessToken) {
          notify('err', 'Please sign in with Google first to link this YouTube live stream.');
          return;
        }
        const direct = await resolveVideoDirect(extractedId, accessToken);
        if (direct.error || !direct.stream) {
          notify('err', direct.error || 'Could not resolve this YouTube Live URL.');
          return;
        }
        resolved = direct.stream;
      }

      if (session) {
        await attachStreamToRoom(resolved);
      } else {
        setStreams((prev) => [resolved!, ...prev.filter((s) => s.videoId !== resolved!.videoId)]);
        notify('ok', `Found stream: ${resolved.title}. Create or connect a room first.`);
      }
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not resolve YouTube URL.');
    } finally {
      setResolvingUrl(false);
    }
  };

  const updateRoomConfig = async (patch: {
    preset?: PollPresetType;
    question?: string;
    durationSec?: number;
    policy?: VotePolicy;
    allowNumericAlias?: boolean;
  }) => {
    if (!session) return;
    try {
      const res = await fetch(apiUrl(`/api/rooms/${session.code}/config`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-operator-token': session.operatorToken,
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { summary?: PollRoomSummary; error?: string };
      if (res.ok && data.summary) {
        setSummary(data.summary);
      } else if (data.error) {
        notify('err', data.error);
      }
    } catch {
      notify('err', 'Failed to update poll config');
    }
  };

  const sendPollAction = async (action: 'start' | 'stop' | 'reset' | 'reveal', revealed?: boolean) => {
    if (!session) return;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-operator-token': session.operatorToken,
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await fetch(apiUrl(`/api/rooms/${session.code}/poll/${action}`), {
        method: 'POST',
        headers,
        body: action === 'reveal' ? JSON.stringify({ revealed }) : '{}',
      });
      const data = (await res.json()) as { summary?: PollRoomSummary; error?: string };
      if (res.ok && data.summary) {
        setSummary(data.summary);
        if (action === 'start') notify('ok', 'Poll started');
        else if (action === 'stop') notify('ok', 'Poll stopped');
        else if (action === 'reset') notify('ok', 'Poll reset');
      } else if (data.error) {
        notify('err', data.error);
      }
    } catch {
      notify('err', 'Failed to send poll command');
    }
  };

  const setCorrectOption = async (idx: number) => {
    if (!session || !summary) return;
    const nextIdx = summary.correctOptionIndex === idx ? null : idx;
    try {
      const res = await fetch(apiUrl(`/api/rooms/${session.code}/poll/correct`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-operator-token': session.operatorToken,
        },
        body: JSON.stringify({ correctOptionIndex: nextIdx }),
      });
      const data = (await res.json()) as { summary?: PollRoomSummary; error?: string };
      if (res.ok && data.summary) {
        setSummary(data.summary);
      } else if (data.error) {
        notify('err', data.error);
      }
    } catch {
      notify('err', 'Failed to set correct option');
    }
  };

  const pinStudentDoubt = async (doubt: Pick<StudentDoubtItem, 'id' | 'author' | 'text'> | null) => {
    if (!session) return;
    try {
      const res = await fetch(apiUrl(`/api/rooms/${session.code}/doubt/pin`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-operator-token': session.operatorToken,
        },
        body: JSON.stringify({ doubt }),
      });
      const data = (await res.json()) as { summary?: PollRoomSummary; error?: string };
      if (res.ok && data.summary) {
        setSummary(data.summary);
        notify('ok', doubt ? 'Doubt pinned to Smart TV board' : 'Doubt unpinned from TV');
      } else if (data.error) {
        notify('err', data.error);
      }
    } catch {
      notify('err', 'Failed to update pinned doubt');
    }
  };

  const handlePinCustomDoubt = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = customDoubtText.trim();
    if (!text) return;
    await pinStudentDoubt({
      id: `manual_${Date.now()}`,
      author: 'Class Doubt',
      text,
    });
    setCustomDoubtText('');
  };

  const handleFetchChatDoubts = async () => {
    if (!session) return;
    setFetchingDoubts(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-operator-token': session.operatorToken,
      };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch(apiUrl(`/api/rooms/${session.code}/doubts/fetch`), {
        method: 'POST',
        headers,
      });
      const data = (await res.json()) as { addedCount?: number; summary?: PollRoomSummary; error?: string };
      if (res.ok && data.summary) {
        setSummary(data.summary);
        notify('ok', data.addedCount ? `Found ${data.addedCount} new doubt(s)` : 'Live chat checked — up to date');
      } else if (data.error) {
        notify('err', data.error);
      }
    } catch {
      notify('err', 'Failed to fetch live doubts');
    } finally {
      setFetchingDoubts(false);
    }
  };

  const handleSaveServerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = setConfiguredServerOrigin(serverUrlInput);
    setServerUrlInput(updated);
    setSession(null);
    saveOperatorSession(null);
    setSummary(null);
    notify('ok', updated ? `Backend server set to ${updated}` : 'Backend server reset to default');
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      notify('err', 'Copy failed — please copy manually.');
    }
  };

  const maxVotes = useMemo(
    () => (summary?.votes || []).reduce((m, v) => Math.max(m, v), 0),
    [summary?.votes]
  );

  return (
    <div className="h-screen h-[100dvh] w-screen bg-[#0b0e14] text-[#eef2f7] overflow-y-auto select-text custom-scroll">
      <header className="sticky top-0 z-30 bg-[#0e131c]/95 border-b border-[#222a3a] backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToBoard}
              className="h-10 px-3 rounded-xl bg-[#161d2b] border border-[#283347] text-xs font-bold text-[#cbd5e1] hover:text-white flex items-center gap-1.5 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">TV Board</span>
            </button>
            <img
              src="/academy-logo.png"
              alt="Aaj to Kal Academy"
              className="w-10 h-10 rounded-xl border border-[#263042] bg-[#0b0e14] object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-extrabold text-white truncate">
                Aaj to Kal Academy · Poll Operator
              </div>
              <div className="text-xs text-[#8c97ab] truncate">
                Anti-spam YouTube live chat sync for 1,000+ viewers
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {session && (
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#131b28] border border-[#243044] text-xs font-bold">
                <span
                  className={`w-2 h-2 rounded-full ${
                    wsConnected ? 'bg-[#10d47a]' : 'bg-[#f59e0b]'
                  }`}
                />
                <span className="font-mono-num text-[#7fe3ff]">Room {session.code}</span>
              </div>
            )}
            {user && accessToken && (
              <button
                type="button"
                onClick={handleGoogleSignOut}
                title="Sign out of Google"
                className="h-10 px-3 rounded-xl bg-[#161d2b] border border-[#283347] text-xs font-semibold text-[#cbd5e1] hover:text-white flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5 pb-16">
        {statusMsg && (
          <div
            className={`px-4 py-3 rounded-xl border text-sm font-semibold ${
              statusMsg.type === 'err'
                ? 'bg-[#28131a] border-[#612737] text-[#ff8796]'
                : 'bg-[#0b2a22] border-[#135c47] text-[#5dffa9]'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {/* Step 1: TV Room Pairing */}
        <section className="rounded-2xl bg-[#121722] border border-[#232c3e] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0e2d3b] border border-[#195a74] text-[#00c4ff] flex items-center justify-center">
                <Tv className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-white">1. Smart TV Room Connection</h2>
                <p className="text-xs text-[#8c97ab]">
                  Pair this companion console with the Live Poll panel on your classroom Smart TV.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowServerConfig((v) => !v)}
                className="h-9 px-3 rounded-xl bg-[#161c28] border border-[#28344a] text-xs font-bold text-[#94a3b8] hover:text-white"
              >
                APK Server
              </button>
              {session && (
                <button
                  type="button"
                  onClick={() => {
                    setSession(null);
                    saveOperatorSession(null);
                    setSummary(null);
                  }}
                  className="h-9 px-3 rounded-xl bg-[#1a2232] border border-[#2a354b] text-xs font-bold text-[#94a3b8] hover:text-white"
                >
                  Disconnect Room
                </button>
              )}
            </div>
          </div>

          {showServerConfig && (
            <form
              onSubmit={handleSaveServerUrl}
              className="p-3 rounded-xl bg-[#0d1119] border border-[#223047] flex flex-col sm:flex-row gap-2"
            >
              <input
                type="url"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="Deployed Poll Server URL for APK (e.g. https://your-app.run.app)"
                className="flex-1 h-10 px-3 rounded-xl bg-[#161c28] border border-[#2a354b] text-xs text-white"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-[#0b3d52] border border-[#00c4ff] text-xs font-bold text-[#7fe3ff] shrink-0"
              >
                Save Server URL
              </button>
            </form>
          )}

          {!session ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <form
                onSubmit={handleJoinRoom}
                className="p-4 rounded-xl bg-[#0d1119] border border-[#20293a] space-y-3"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-[#8c97ab]">
                  Connect to Existing TV Room
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#8c97ab] mb-1">
                      6-Digit Room Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="482910"
                      className="w-full h-11 px-3 rounded-xl bg-[#161c28] border border-[#2a354b] font-mono-num text-base font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#8c97ab] mb-1">
                      4-Digit PIN
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={joinPin}
                      onChange={(e) => setJoinPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="1234"
                      className="w-full h-11 px-3 rounded-xl bg-[#161c28] border border-[#2a354b] font-mono-num text-base font-bold text-white"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={joiningRoom}
                  className="w-full h-11 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-sm font-extrabold"
                >
                  {joiningRoom ? 'Connecting...' : 'Connect to TV Room'}
                </button>
              </form>

              <div className="p-4 rounded-xl bg-[#0d1119] border border-[#20293a] flex flex-col justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-[#8c97ab]">
                    Or Start Here First
                  </div>
                  <p className="text-xs text-[#94a3b8] mt-1.5 leading-relaxed">
                    Generate a fresh 6-digit Room Code here and type it into the Live Poll drawer on your Smart TV.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={joiningRoom}
                  onClick={handleCreateRoom}
                  className="w-full h-11 rounded-xl bg-[#162334] hover:bg-[#1e3046] border border-[#264b68] text-[#7fe3ff] text-sm font-bold flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Create New Poll Room
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a]">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <div className="text-[11px] font-semibold text-[#8c97ab]">Room Code (Enter on TV)</div>
                  <div className="font-mono-num text-2xl font-extrabold text-[#7fe3ff] tracking-wider">
                    {session.code}
                  </div>
                </div>
                {session.operatorPin && (
                  <div>
                    <div className="text-[11px] font-semibold text-[#8c97ab]">Operator PIN</div>
                    <div className="font-mono-num text-lg font-bold text-white">
                      {session.operatorPin}
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => copyText('roomCode', session.code)}
                className="h-10 px-3.5 rounded-xl bg-[#161c28] border border-[#28344a] text-xs font-bold text-[#cbd5e1] hover:text-white flex items-center gap-1.5"
              >
                {copiedKey === 'roomCode' ? <Check className="w-4 h-4 text-[#10d47a]" /> : <Copy className="w-4 h-4" />}
                {copiedKey === 'roomCode' ? 'Copied' : 'Copy Code'}
              </button>
            </div>
          )}
        </section>

        {/* Step 2: Google Sign-In & YouTube Live Video Picker */}
        <section className="rounded-2xl bg-[#121722] border border-[#232c3e] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#2a151d] border border-[#5f2637] text-[#ff5468] flex items-center justify-center">
                <Radio className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-white">2. Select YouTube Live Video</h2>
                <p className="text-xs text-[#8c97ab]">
                  Sign in with Google to pick your channel&apos;s live stream by video title, or paste a live stream link.
                </p>
              </div>
            </div>

            {accessToken && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleGoogleSignIn(true)}
                  disabled={isSigningIn}
                  className="h-10 px-3 rounded-xl bg-[#161c28] border border-[#28344a] text-xs font-bold text-[#94a3b8] hover:text-white"
                >
                  Switch Channel
                </button>
                <button
                  type="button"
                  onClick={() => fetchMyLiveStreams()}
                  disabled={loadingStreams}
                  className="h-10 px-3.5 rounded-xl bg-[#161c28] border border-[#28344a] text-xs font-bold text-[#cbd5e1] hover:text-white flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingStreams ? 'animate-spin' : ''}`} />
                  Refresh Videos
                </button>
              </div>
            )}
          </div>

          {apiEnableUrl && (
            <div className="p-4 rounded-xl bg-[#271810] border border-[#7c3f1d] space-y-2.5">
              <div className="text-sm font-extrabold text-[#fdba74]">
                One-Time Free Setup: Enable YouTube Data API v3
              </div>
              <p className="text-xs text-[#fed7aa] leading-relaxed">
                Google requires enabling the free YouTube Data API v3 once on project 427204058392 (10,000 free units/day, no billing needed). Click below, press <strong>Enable</strong>, wait ~30 seconds, and click Retry.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href={apiEnableUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-4 rounded-xl bg-[#f97316] hover:bg-[#ea580c] text-[#1c0a00] text-xs font-extrabold inline-flex items-center justify-center"
                >
                  Open Google Cloud &amp; Enable API
                </a>
                <button
                  type="button"
                  onClick={() => fetchMyLiveStreams()}
                  className="h-10 px-4 rounded-xl bg-[#161c28] border border-[#3a4863] text-xs font-bold text-white hover:bg-[#1e2636]"
                >
                  I Enabled It — Retry
                </button>
              </div>
            </div>
          )}

          {!accessToken ? (
            <div className="p-5 rounded-xl bg-[#0d1119] border border-[#20293a] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-bold text-white">
                  {user
                    ? `1-Tap Reconnect (${user.email || user.displayName || 'Saved Google Account'})`
                    : 'Connect your YouTube channel (Free)'}
                </div>
                <p className="text-xs text-[#8c97ab] max-w-xl">
                  {hasServerYoutubeKey
                    ? 'Server link resolver is active — paste a YouTube Live URL below directly, or sign in with Google to browse your channel streams by name.'
                    : 'Sign in once per browser session to list your channel streams by name and read live chat answers while a poll runs (free quota, $0).'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => handleGoogleSignIn(false)}
                  className="gsi-material-button shrink-0"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Connecting...' : user ? 'Reconnect Google' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
                {user && (
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={() => handleGoogleSignIn(true)}
                    className="h-11 px-3 rounded-xl bg-[#161c28] border border-[#28344a] text-xs font-bold text-[#94a3b8] hover:text-white"
                  >
                    Switch Account
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Channel Broadcast Picker */}
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#8c97ab] mb-2">
                  Your Channel Live & Upcoming Videos
                </div>
                {loadingStreams ? (
                  <div className="p-4 rounded-xl bg-[#0d1119] border border-[#20293a] text-xs text-[#8c97ab]">
                    Loading broadcasts from your channel...
                  </div>
                ) : streams.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#0d1119] border border-[#20293a] text-xs text-[#8c97ab]">
                    No live or scheduled broadcasts found on this Google account. Start a live stream in YouTube Studio or paste any public live stream link below.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {streams.map((st) => {
                      const isLinked = summary?.source?.videoId === st.videoId;
                      const badge = formatStreamStatus(st.lifeCycleStatus);
                      return (
                        <button
                          key={st.videoId}
                          type="button"
                          onClick={() => attachStreamToRoom(st)}
                          className={`text-left p-3 rounded-xl border flex items-center gap-3 transition-colors ${
                            isLinked
                              ? 'bg-[#0b2f3f] border-[#00c4ff]'
                              : 'bg-[#0d1119] border-[#222c3f] hover:border-[#394b6b]'
                          }`}
                        >
                          {st.thumbnailUrl ? (
                            <img
                              src={st.thumbnailUrl}
                              alt=""
                              className="w-20 h-12 rounded-lg object-cover shrink-0 bg-[#1a2232]"
                            />
                          ) : (
                            <div className="w-20 h-12 rounded-lg bg-[#1a2232] shrink-0 flex items-center justify-center text-xs font-bold text-[#64748b]">
                              LIVE
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-white truncate">{st.title}</div>
                            <div className="flex items-center gap-2 text-[11px] font-semibold mt-0.5">
                              <span className={badge.isLive ? 'text-[#ff5468]' : 'text-[#7fe3ff]'}>
                                {badge.label}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#8c97ab] truncate">
                                {isLinked ? 'Linked to Room' : st.liveChatId ? 'Tap to link' : 'Tap to check chat'}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Paste Live Video URL fallback */}
          <form onSubmit={handleResolveUrl} className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <div className="relative flex-1">
              <Link2 className="w-4 h-4 text-[#64748b] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={videoUrlInput}
                onChange={(e) => setVideoUrlInput(e.target.value)}
                placeholder="Or paste YouTube Live link (youtube.com/live/... or youtu.be/...)"
                className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#0d1119] border border-[#242f44] text-sm text-white placeholder:text-[#64748b]"
              />
            </div>
            <button
              type="submit"
              disabled={resolvingUrl || !videoUrlInput.trim()}
              className="h-11 px-5 rounded-xl bg-[#162334] hover:bg-[#1e3046] border border-[#264b68] text-sm font-bold text-[#7fe3ff] disabled:opacity-50 shrink-0"
            >
              {resolvingUrl ? 'Linking...' : 'Link Video'}
            </button>
          </form>

          {summary?.source && (
            <div className="p-3.5 rounded-xl bg-[#0a232e] border border-[#14526b] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#7fe3ff]">
                  Linked Stream · {summary.source.active ? 'Reading Chat Live' : 'Standby (Polls on Start)'}
                </div>
                <div className="text-sm font-bold text-white truncate mt-0.5">{summary.source.title}</div>
                {summary.source.error && (
                  <div className="text-xs font-semibold text-[#ff8796] mt-1">{summary.source.error}</div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Step 3: Anti-Spam Policy & Live Poll Controls */}
        {summary && (
          <section className="rounded-2xl bg-[#121722] border border-[#232c3e] p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0b2e23] border border-[#145e46] text-[#10d47a] flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-white">3. Anti-Spam &amp; Poll Controls</h2>
                  <p className="text-xs text-[#8c97ab]">
                    Multi-option spam (&quot;abcd&quot;, &quot;a b&quot;, &quot;1234&quot;) is filtered on the server before reaching the TV.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-bold">
                <span
                  className={`px-3 py-1.5 rounded-lg border font-mono-num ${
                    summary.running
                      ? 'bg-[#2a121b] border-[#5f2235] text-[#ff7385]'
                      : summary.stopReason === 'manual'
                      ? 'bg-[#2a1d0b] border-[#7c5318] text-[#fcd34d]'
                      : summary.stopReason === 'timeout'
                      ? 'bg-[#2a121b] border-[#5f2235] text-[#fda4af]'
                      : 'bg-[#161c28] border-[#263042] text-[#94a3b8]'
                  }`}
                >
                  {summary.running
                    ? summary.durationSec > 0
                      ? `POLL LIVE · ${opTimeLeft}s`
                      : 'POLL LIVE'
                    : summary.stopReason === 'manual'
                    ? `STOPPED${
                        summary.stoppedAt
                          ? ` · ${new Date(summary.stoppedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}`
                          : ''
                      }`
                    : summary.stopReason === 'timeout'
                    ? 'TIME UP (CLOSED)'
                    : 'IDLE'}
                </span>
              </div>
            </div>

            {/* Question, Preset & Timer */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-1">
                <label className="block text-[11px] font-semibold text-[#8c97ab] mb-1">
                  Poll Label (Optional)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={questionInput}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    onBlur={() => updateRoomConfig({ question: questionInput })}
                    className="flex-1 h-11 px-3 rounded-xl bg-[#0d1119] border border-[#263042] text-sm font-semibold text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#8c97ab] mb-1">
                  Options Preset
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'abcd', label: 'A/B/C/D' },
                      { id: 'tf', label: 'True/False' },
                      { id: 'yn', label: 'Yes/No' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => updateRoomConfig({ preset: p.id })}
                      className={`h-11 rounded-xl border text-xs font-bold transition-colors ${
                        summary.preset === p.id
                          ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
                          : 'bg-[#0d1119] border-[#263042] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#8c97ab] mb-1">
                  TV Countdown Timer
                </label>
                <div className="grid grid-cols-5 gap-1">
                  {[0, 30, 45, 60, 90].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => updateRoomConfig({ durationSec: sec })}
                      className={`h-11 rounded-xl border font-mono-num text-xs font-bold transition-colors ${
                        summary.durationSec === sec
                          ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
                          : 'bg-[#0d1119] border-[#263042] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {sec === 0 ? 'Off' : `${sec}s`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Anti-Spam Rule Switches */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a]">
              <div>
                <div className="text-xs font-bold text-white mb-1.5">Per-Student Vote Rule</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => updateRoomConfig({ policy: 'lock_first' })}
                    className={`h-10 rounded-xl border text-xs font-bold ${
                      summary.policy === 'lock_first'
                        ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
                        : 'bg-[#151b27] border-[#263042] text-[#94a3b8]'
                    }`}
                  >
                    Lock 1st Vote (Strict)
                  </button>
                  <button
                    type="button"
                    onClick={() => updateRoomConfig({ policy: 'allow_one_change' })}
                    className={`h-10 rounded-xl border text-xs font-bold ${
                      summary.policy === 'allow_one_change'
                        ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
                        : 'bg-[#151b27] border-[#263042] text-[#94a3b8]'
                    }`}
                  >
                    Allow 1 Change
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs font-bold text-white mb-1.5">Numeric Shortcut (1/2/3/4)</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => updateRoomConfig({ allowNumericAlias: true })}
                    className={`h-10 rounded-xl border text-xs font-bold ${
                      summary.allowNumericAlias
                        ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
                        : 'bg-[#151b27] border-[#263042] text-[#94a3b8]'
                    }`}
                  >
                    Accept 1–4 as A–D
                  </button>
                  <button
                    type="button"
                    onClick={() => updateRoomConfig({ allowNumericAlias: false })}
                    className={`h-10 rounded-xl border text-xs font-bold ${
                      !summary.allowNumericAlias
                        ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
                        : 'bg-[#151b27] border-[#263042] text-[#94a3b8]'
                    }`}
                  >
                    Letters Only (A–D)
                  </button>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => sendPollAction('start')}
                className="h-12 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-sm font-extrabold flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4" />
                Start Poll
              </button>
              <button
                type="button"
                onClick={() => sendPollAction('reveal', !summary.revealed)}
                className={`h-12 rounded-xl border text-sm font-extrabold flex items-center justify-center gap-2 ${
                  summary.revealed
                    ? 'bg-[#161c28] border-[#2b374d] text-[#cbd5e1]'
                    : 'bg-[#10b981] hover:bg-[#059669] border-[#10b981] text-[#031d14]'
                }`}
              >
                {summary.revealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {summary.revealed ? 'Hide on TV' : 'Show on TV'}
              </button>
              <button
                type="button"
                onClick={() => sendPollAction('reset')}
                className="h-12 rounded-xl bg-[#161c28] hover:bg-[#1e2636] border border-[#28344a] text-sm font-bold text-[#eef2f7] flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Reset
              </button>
              <button
                type="button"
                disabled={!summary.running}
                onClick={() => sendPollAction('stop')}
                className={`h-12 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                  summary.running
                    ? 'bg-[#b91c1c] hover:bg-[#dc2626] border-[#ef4444] text-white'
                    : 'bg-[#161c28] border-[#263042] text-[#64748b] cursor-not-allowed'
                }`}
              >
                <Square className="w-4 h-4" />
                Stop
              </button>
            </div>

            {/* Live Anti-Spam Telemetry */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8c97ab]">
                  <Users className="w-3.5 h-3.5 text-[#00c4ff]" />
                  Valid Voters
                </div>
                <div className="font-mono-num text-2xl font-extrabold text-white mt-1">
                  {summary.totalVotes.toLocaleString()}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8c97ab]">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#ff6b7d]" />
                  Spam Blocked
                </div>
                <div className="font-mono-num text-2xl font-extrabold text-[#ff7385] mt-1">
                  {summary.spamBlockedCount.toLocaleString()}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8c97ab]">
                  <Timer className="w-3.5 h-3.5 text-[#facc15]" />
                  Repeat Ignored
                </div>
                <div className="font-mono-num text-2xl font-extrabold text-[#fde047] mt-1">
                  {summary.duplicateIgnoredCount.toLocaleString()}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a]">
                <div className="text-[11px] font-semibold text-[#8c97ab]">Chat Scanned</div>
                <div className="font-mono-num text-2xl font-extrabold text-[#cbd5e1] mt-1">
                  {summary.chatMessagesScanned.toLocaleString()}
                </div>
              </div>
            </div>

            {summary.lastBlockedSample && (
              <div className="px-3.5 py-2.5 rounded-xl bg-[#201218] border border-[#4a2230] text-xs text-[#fca5a5]">
                <span className="font-bold">Last Multi-Option Spam Blocked:</span>{' '}
                <span className="font-mono-num">{summary.lastBlockedSample}</span>
              </div>
            )}

            {/* Operator Live Breakdown + Correct Answer Fastest Finger First */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#8c97ab]">
                <span>Operator Preview (Live Counts)</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[#facc15] flex items-center gap-1">
                    <Trophy className="w-3.5 h-3.5" />
                    Correct:
                  </span>
                  {summary.options.map((opt, idx) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setCorrectOption(idx)}
                      className={`w-7 h-7 rounded-lg text-xs font-extrabold border transition-colors ${
                        summary.correctOptionIndex === idx
                          ? 'bg-[#10b981] border-[#10d47a] text-[#031d14]'
                          : 'bg-[#161c28] border-[#28344a] text-[#cbd5e1] hover:text-white'
                      }`}
                    >
                      {opt.key}
                    </button>
                  ))}
                </div>
              </div>
              {summary.options.map((opt, idx) => {
                const v = summary.votes[idx] || 0;
                const pct = summary.totalVotes ? Math.round((v * 100) / summary.totalVotes) : 0;
                const isCorrect = summary.correctOptionIndex === idx;
                const isLead = isCorrect || (v > 0 && v === maxVotes);
                return (
                  <div
                    key={`${opt.key}-${idx}`}
                    className={`relative rounded-xl border px-3.5 py-2.5 flex items-center gap-3 overflow-hidden ${
                      isCorrect ? 'border-[#10d47a] bg-[#0e221b]' : 'border-[#242e40] bg-[#0d1119]'
                    }`}
                  >
                    <div
                      style={{ width: `${summary.totalVotes ? (v * 100) / summary.totalVotes : 0}%` }}
                      className={`absolute inset-y-0 left-0 transition-[width] duration-300 ${
                        isLead ? 'bg-[#0c4a35]' : 'bg-[#0d3b50]'
                      }`}
                    />
                    <span className="relative z-10 w-8 h-8 rounded-lg bg-[#192131] border border-[#2d3b54] flex items-center justify-center text-sm font-extrabold text-white">
                      {opt.key}
                    </span>
                    {opt.label && (
                      <span className="relative z-10 text-sm font-bold text-white">{opt.label}</span>
                    )}
                    <span className="relative z-10 ml-auto font-mono-num text-sm font-bold text-[#cbd5e1]">
                      {v.toLocaleString()}
                    </span>
                    <span className="relative z-10 font-mono-num text-lg font-extrabold text-[#7fe3ff] min-w-[56px] text-right">
                      {pct}%
                    </span>
                  </div>
                );
              })}

              {summary.revealed && summary.fastestWinners.length > 0 && (
                <div className="p-3 rounded-xl bg-[#0d1119] border border-[#24324a] space-y-1.5">
                  <div className="text-xs font-bold text-[#facc15] flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5" />
                    Top {summary.fastestWinners.length} Fastest Correct (Shown on TV)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {summary.fastestWinners.map((w, i) => (
                      <div
                        key={`${w.name}-${i}`}
                        className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-[#151b27] border border-[#222d40]"
                      >
                        <span className="font-bold text-white truncate pr-2">
                          <span className="text-[#facc15] font-mono-num mr-1">#{i + 1}</span>
                          {w.name}
                        </span>
                        <span className="font-mono-num font-extrabold text-[#5dffa9] shrink-0">
                          {w.timeSec.toFixed(1)}s
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Step 4: Live Student Doubts (1-Tap Pin to Smart TV Whiteboard) */}
        {summary && (
          <section className="rounded-2xl bg-[#121722] border border-[#232c3e] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#1f1938] border border-[#433378] text-[#c084fc] flex items-center justify-center">
                  <MessageSquareQuote className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-white">4. Student Doubts · 1-Tap TV Pin</h2>
                  <p className="text-xs text-[#8c97ab]">
                    Real chat questions are captured automatically — tap any doubt to display it on the Smart TV corner.
                  </p>
                </div>
              </div>

              {summary.source && (
                <button
                  type="button"
                  disabled={fetchingDoubts}
                  onClick={handleFetchChatDoubts}
                  className="h-10 px-3.5 rounded-xl bg-[#161c28] border border-[#28344a] text-xs font-bold text-[#cbd5e1] hover:text-white flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${fetchingDoubts ? 'animate-spin' : ''}`} />
                  Fetch Live Doubts
                </button>
              )}
            </div>

            {summary.pinnedDoubt && (
              <div className="p-3.5 rounded-xl bg-[#1b1630] border border-[#6d4aff] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#c4b5fd]">
                    Currently Pinned on Smart TV · {summary.pinnedDoubt.author}
                  </div>
                  <div className="text-sm font-bold text-white mt-0.5 break-words">
                    &ldquo;{summary.pinnedDoubt.text}&rdquo;
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => pinStudentDoubt(null)}
                  className="h-9 px-3 rounded-xl bg-[#27151b] border border-[#542430] text-xs font-bold text-[#ff8796] flex items-center gap-1.5 shrink-0"
                >
                  <PinOff className="w-3.5 h-3.5" />
                  Unpin
                </button>
              </div>
            )}

            <form onSubmit={handlePinCustomDoubt} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                maxLength={180}
                value={customDoubtText}
                onChange={(e) => setCustomDoubtText(e.target.value)}
                placeholder="Type any quick doubt or question to pin directly on TV..."
                className="flex-1 h-11 px-3.5 rounded-xl bg-[#0d1119] border border-[#242f44] text-sm text-white placeholder:text-[#64748b]"
              />
              <button
                type="submit"
                disabled={!customDoubtText.trim()}
                className="h-11 px-4 rounded-xl bg-[#6d4aff] hover:bg-[#7c5cff] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45 shrink-0"
              >
                <Pin className="w-4 h-4" />
                Pin to TV
              </button>
            </form>

            {summary.recentDoubts.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#0d1119] border border-[#20293a] text-xs text-[#8c97ab]">
                No student questions captured yet. Link a live stream and run a poll or click &ldquo;Fetch Live Doubts&rdquo;.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto custom-scroll pr-1">
                {summary.recentDoubts.map((d) => {
                  const isPinned = summary.pinnedDoubt?.id === d.id || summary.pinnedDoubt?.text === d.text;
                  return (
                    <div
                      key={d.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        isPinned
                          ? 'bg-[#1a1630] border-[#6d4aff]'
                          : 'bg-[#0d1119] border-[#20293a]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-bold text-[#7fe3ff]">{d.author}</div>
                        <div className="text-xs sm:text-sm text-[#e2e8f0] break-words mt-0.5">
                          {d.text}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => pinStudentDoubt(isPinned ? null : d)}
                        className={`h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 ${
                          isPinned
                            ? 'bg-[#27151b] border border-[#542430] text-[#ff8796]'
                            : 'bg-[#162334] border border-[#264b68] text-[#7fe3ff] hover:bg-[#1e3046]'
                        }`}
                      >
                        {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                        {isPinned ? 'Unpin' : 'Pin to TV'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
