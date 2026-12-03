import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube.readonly'] as const;

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const TOKEN_STORAGE_KEY = 'atk_google_yt_token_v1';
const TOKEN_TTL_MS = 55 * 60 * 1000;

function readStoredToken(): { token: string; obtainedAt: number } | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; obtainedAt?: number };
    if (!parsed?.token || !parsed?.obtainedAt) return null;
    if (Date.now() - parsed.obtainedAt > TOKEN_TTL_MS) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    return { token: parsed.token, obtainedAt: parsed.obtainedAt };
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null, obtainedAt: number): void {
  try {
    if (!token) localStorage.removeItem(TOKEN_STORAGE_KEY);
    else localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ token, obtainedAt }));
  } catch {
    // ignore storage failures
  }
}

const initialStored = typeof window !== 'undefined' ? readStoredToken() : null;
let isSigningIn = false;
let cachedAccessToken: string | null = initialStored?.token || null;
let tokenObtainedAt = initialStored?.obtainedAt || 0;

function createProvider(switchAccount: boolean): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of YOUTUBE_SCOPES) {
    provider.addScope(scope);
  }
  if (switchAccount || !auth.currentUser?.email) {
    provider.setCustomParameters({ prompt: 'select_account' });
  } else {
    provider.setCustomParameters({ login_hint: auth.currentUser.email });
  }
  return provider;
}

export function initGoogleAuth(
  onAuthReady?: (user: User, token: string) => void,
  onAuthSignedOut?: (user: User | null) => void
) {
  return onAuthStateChanged(auth, (user) => {
    const activeToken = getAccessToken();
    if (user && activeToken) {
      onAuthReady?.(user, activeToken);
    } else if (!isSigningIn) {
      if (!user) {
        clearAccessToken();
      }
      onAuthSignedOut?.(user);
    }
  });
}

export async function googleSignIn(
  switchAccount = false
): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const provider = createProvider(switchAccount);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not retrieve YouTube access permission from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    tokenObtainedAt = Date.now();
    writeStoredToken(cachedAccessToken, tokenObtainedAt);
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        `Domain "${host}" is not authorized in Firebase Auth yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains (or paste your YouTube Live link below without login).`
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Browser blocked the Google Sign-In popup. Allow popups for this site or paste your YouTube Live link directly below.'
      );
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      throw new Error(
        'Google Sign-In popup is not supported inside this embedded WebView/APK. Open the HTTPS website in Chrome, or paste your YouTube Live link directly below.'
      );
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  if (!cachedAccessToken) {
    const stored = readStoredToken();
    if (stored) {
      cachedAccessToken = stored.token;
      tokenObtainedAt = stored.obtainedAt;
    }
  }
  if (!cachedAccessToken) return null;
  if (Date.now() - tokenObtainedAt > TOKEN_TTL_MS) {
    clearAccessToken();
    return null;
  }
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
  tokenObtainedAt = 0;
  writeStoredToken(null, 0);
}

export async function googleSignOut(): Promise<void> {
  await auth.signOut();
  clearAccessToken();
}
