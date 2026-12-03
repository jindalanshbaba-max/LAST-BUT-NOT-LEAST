const SERVER_URL_STORAGE_KEY = 'atk_backend_server_url_v1';

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getConfiguredServerOrigin(): string {
  const envOrigin = normalizeOrigin(String(import.meta.env.VITE_SERVER_URL || ''));
  try {
    const saved = normalizeOrigin(localStorage.getItem(SERVER_URL_STORAGE_KEY) || '');
    if (saved) return saved;
  } catch {
    // ignore storage failures
  }
  if (envOrigin) return envOrigin;
  if (typeof window !== 'undefined') {
    const { protocol, origin } = window.location;
    if (protocol === 'http:' || protocol === 'https:') {
      return origin;
    }
  }
  return '';
}

export function setConfiguredServerOrigin(rawUrl: string): string {
  const normalized = normalizeOrigin(rawUrl);
  try {
    if (!normalized) localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    else localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
  } catch {
    // ignore
  }
  return getConfiguredServerOrigin();
}

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getConfiguredServerOrigin();
  if (!origin || (typeof window !== 'undefined' && origin === window.location.origin)) {
    return cleanPath;
  }
  return `${origin}${cleanPath}`;
}

export function wsUrl(path = '/ws'): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getConfiguredServerOrigin();
  if (origin) {
    const u = new URL(origin);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = cleanPath;
    u.search = '';
    u.hash = '';
    return u.toString();
  }
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
  return `${proto}//${host}${cleanPath}`;
}
