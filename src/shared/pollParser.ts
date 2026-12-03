export type PollPresetType = 'abcd' | 'tf' | 'yn';

export type VotePolicy = 'lock_first' | 'allow_one_change';

export interface PollOptionSpec {
  key: string;
  label: string;
}

export interface FastestWinner {
  name: string;
  timeSec: number;
  optionKey: string;
}

export interface ClassRanker {
  name: string;
  points: number;
  correctCount: number;
  fastestBestSec: number;
}

export interface StudentDoubtItem {
  id: string;
  author: string;
  text: string;
  publishedAt: number;
}

export interface PinnedDoubt {
  id: string;
  author: string;
  text: string;
  pinnedAt: number;
}

export interface PollRoomSummary {
  code: string;
  question: string;
  preset: PollPresetType;
  options: PollOptionSpec[];
  votes: number[];
  totalVotes: number;
  spamBlockedCount: number;
  duplicateIgnoredCount: number;
  chatMessagesScanned: number;
  lastBlockedSample: string;
  running: boolean;
  revealed: boolean;
  correctOptionIndex: number | null;
  fastestWinners: FastestWinner[];
  classLeaderboard: ClassRanker[];
  totalPollsScored: number;
  recentDoubts: StudentDoubtItem[];
  pinnedDoubt: PinnedDoubt | null;
  durationSec: number;
  startedAt: number | null;
  stoppedAt?: number | null;
  stopReason?: 'manual' | 'timeout' | null;
  policy: VotePolicy;
  allowNumericAlias: boolean;
  source: {
    videoId: string;
    title: string;
    channelTitle: string;
    liveChatId: string;
    active: boolean;
    error?: string;
    lastPollAt?: number;
  } | null;
  updatedAt: number;
}

export interface YouTubeStreamInfo {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  lifeCycleStatus: string;
  liveChatId: string;
  scheduledStartTime?: string;
}

export interface VoteParseResult {
  valid: boolean;
  optionIndex: number;
  reason: 'valid' | 'multi_option_spam' | 'too_long' | 'negation_spam' | 'no_match';
}

export const PRESET_OPTION_MAP: Record<PollPresetType, PollOptionSpec[]> = {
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

const NEGATION_WORDS = new Set(['not', 'nahi', 'nhi', 'nai', 'neither', 'nor', 'never', 'except']);
const NEUTRAL_PREFIX_WORDS = new Set([
  'opt',
  'option',
  'ans',
  'answer',
  'choice',
  'sir',
  'mam',
  'maam',
  'ji',
  'bhai',
  'hoga',
  'hai',
  'right',
  'correct',
  'is',
  'my',
]);

function stripUrlsAndMentions(input: string): string {
  return input
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@\S+/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');
}

/**
 * Strictly parses a live chat message for at most ONE valid poll option.
 * Explicitly rejects multi-option spam such as "abcd", "a b c d", "a/b",
 * "a or b", "1234", "true false", or "bad"/"cab" letter clusters.
 */
export function parseStrictSingleVote(
  rawMessage: string,
  options: PollOptionSpec[],
  allowNumericAlias = true
): VoteParseResult {
  if (!rawMessage || typeof rawMessage !== 'string') {
    return { valid: false, optionIndex: -1, reason: 'no_match' };
  }

  const stripped = stripUrlsAndMentions(rawMessage).normalize('NFKC').trim();
  if (!stripped) {
    return { valid: false, optionIndex: -1, reason: 'no_match' };
  }

  if (stripped.length > 60) {
    return { valid: false, optionIndex: -1, reason: 'too_long' };
  }

  // Build valid standalone single-letter / preset maps (case-insensitive)
  const singleCharMap = new Map<string, number>();
  const exactStandaloneMap = new Map<string, number>();

  options.forEach((opt, idx) => {
    const k = opt.key.trim().toLowerCase();
    const lbl = opt.label.trim().toLowerCase();
    if (k.length === 1) {
      singleCharMap.set(k, idx);
      exactStandaloneMap.set(k, idx);
    }

    if (k === 't' || lbl === 'true') {
      singleCharMap.set('t', idx);
      exactStandaloneMap.set('t', idx);
      exactStandaloneMap.set('true', idx);
    } else if (k === 'f' || lbl === 'false') {
      singleCharMap.set('f', idx);
      exactStandaloneMap.set('f', idx);
      exactStandaloneMap.set('false', idx);
    } else if (k === 'y' || lbl === 'yes') {
      singleCharMap.set('y', idx);
      exactStandaloneMap.set('y', idx);
      exactStandaloneMap.set('yes', idx);
    } else if (k === 'n' || lbl === 'no') {
      singleCharMap.set('n', idx);
      exactStandaloneMap.set('n', idx);
      exactStandaloneMap.set('no', idx);
    }

    if (allowNumericAlias && idx < 9) {
      const numStr = String(idx + 1);
      singleCharMap.set(numStr, idx);
      exactStandaloneMap.set(numStr, idx);
    }
  });

  // Only allow outer punctuation/brackets around a single standalone letter/keyword
  // e.g. "b", "B", "(B)", "B.", "[b]" -> "b", while "B.Sc", "B tech", "B is right" are NOT valid votes.
  const outerTrimmed = stripped
    .replace(/^[\s()[\]{}.,!?:;'"*_-]+|[\s()[\]{}.,!?:;'"*_-]+$/g, '')
    .toLowerCase();

  if (outerTrimmed && exactStandaloneMap.has(outerTrimmed)) {
    return {
      valid: true,
      optionIndex: exactStandaloneMap.get(outerTrimmed)!,
      reason: 'valid',
    };
  }

  // Not a standalone single option — check if it is multi-option or negation spam
  const lower = stripped.toLowerCase();
  const cleaned = lower.replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
  if (!cleaned) {
    return { valid: false, optionIndex: -1, reason: 'no_match' };
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 6) {
    return { valid: false, optionIndex: -1, reason: tokens.length > 6 ? 'too_long' : 'no_match' };
  }

  const isYesNoPreset = options.some((o) => o.key.toLowerCase() === 'n' || o.label.toLowerCase() === 'no');
  const matchedIndices = new Set<number>();
  let hasNonFillerWord = false;
  let sawNegation = false;

  for (const tok of tokens) {
    if (!isYesNoPreset && NEGATION_WORDS.has(tok)) {
      sawNegation = true;
      continue;
    }

    if (exactStandaloneMap.has(tok)) {
      matchedIndices.add(exactStandaloneMap.get(tok)!);
      continue;
    }

    if (NEUTRAL_PREFIX_WORDS.has(tok)) {
      continue;
    }

    hasNonFillerWord = true;

    if (tok === 'truefalse' || tok === 'falsetrue' || tok === 'yesno' || tok === 'noyes') {
      return { valid: false, optionIndex: -1, reason: 'multi_option_spam' };
    }

    const chars = tok.split('');
    const mappedInToken = new Set<number>();
    let allCharsAreOptionKeys = chars.length >= 2;

    for (const ch of chars) {
      if (singleCharMap.has(ch)) {
        mappedInToken.add(singleCharMap.get(ch)!);
      } else {
        allCharsAreOptionKeys = false;
      }
    }

    if (allCharsAreOptionKeys && mappedInToken.size >= 2) {
      return { valid: false, optionIndex: -1, reason: 'multi_option_spam' };
    }
  }

  if (matchedIndices.size > 1) {
    return { valid: false, optionIndex: -1, reason: 'multi_option_spam' };
  }

  if (sawNegation && matchedIndices.size >= 1) {
    return { valid: false, optionIndex: -1, reason: 'negation_spam' };
  }

  if (!sawNegation && !hasNonFillerWord && matchedIndices.size === 1) {
    const [onlyIdx] = Array.from(matchedIndices);
    return { valid: true, optionIndex: onlyIdx, reason: 'valid' };
  }

  return { valid: false, optionIndex: -1, reason: 'no_match' };
}

/**
 * Extracts genuine student doubts/questions from live chat while filtering out
 * bare votes, URLs, and repeated-character spam.
 */
export function extractStudentDoubtCandidate(rawMessage: string): string | null {
  if (!rawMessage || typeof rawMessage !== 'string') return null;
  if (/https?:\/\//i.test(rawMessage)) return null;
  const cleaned = rawMessage.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (cleaned.length < 12 || cleaned.length > 160) return null;
  if (/(.)\1{5,}/.test(cleaned)) return null;

  const lower = cleaned.toLowerCase();
  const hasQuestionMark = cleaned.includes('?');
  const hasDoubtKeyword =
    /\b(doubt|repeat|explain|samajh|samjha|kaise|kyu|kyun|why|how|what|when|which|dobara|bata|batao|step|formula|confused|clear)\b/i.test(
      lower
    );

  if (!hasQuestionMark && !hasDoubtKeyword) return null;
  return cleaned;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0];
      return seg && /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'studio.youtube.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;

      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'live' || p === 'shorts' || p === 'embed' || p === 'video');
      if (markerIdx !== -1 && parts[markerIdx + 1] && /^[A-Za-z0-9_-]{11}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }

  return null;
}
