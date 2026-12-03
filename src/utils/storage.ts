import type { Handedness, PageData, PalmSensitivity } from '../types/board';

const DB_NAME = 'AajToKalBoardDB';
const STORE_NAME = 'session';
const SESSION_KEY = 'autosave_v1';

export const LOGO_KEY = 'customLogo';
export const ACADEMY_NAME_KEY = 'customAcademyName';
export const PALM_KEY = 'palmErase';
export const PALM_SENS_KEY = 'palmSensitivity';
export const HANDEDNESS_KEY = 'boardHandedness';
export const POLL_STORE_KEY = 'atkPollSettings';

export function getSavedAcademyName(): string {
  try {
    const v = localStorage.getItem(ACADEMY_NAME_KEY);
    if (v && v.trim()) return v.trim().slice(0, 60);
  } catch {
    // ignore
  }
  return 'Aaj to Kal Academy';
}

export interface SavedSessionPayload {
  savedAt: number;
  cur: number;
  pages: Array<Omit<PageData, 'pdfDoc' | 'history' | 'redo'>>;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBoardSession(pages: PageData[], cur: number): Promise<void> {
  const serializable = pages
    .filter((p) => p.type === 'blank')
    .map(({ pdfDoc: _pdf, history: _h, redo: _r, ...rest }) => rest);

  if (!serializable.length) {
    await clearBoardSession();
    return;
  }

  const payload: SavedSessionPayload = {
    savedAt: Date.now(),
    cur: Math.min(cur, serializable.length - 1),
    pages: serializable,
  };

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage quota failures
  }
}

export async function loadBoardSession(): Promise<SavedSessionPayload | null> {
  try {
    const db = await openDB();
    const res = await new Promise<SavedSessionPayload | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(SESSION_KEY);
      req.onsuccess = () => resolve((req.result as SavedSessionPayload) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!res || !Array.isArray(res.pages) || !res.pages.length) return null;
    return res;
  } catch {
    return null;
  }
}

export async function clearBoardSession(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

export function getSavedPalmSens(): PalmSensitivity {
  try {
    const v = localStorage.getItem(PALM_SENS_KEY);
    if (v === 'auto' || v === 'threePlus' || v === 'wide') return v;
  } catch {
    // ignore
  }
  return 'auto';
}

export function getSavedHandedness(): Handedness {
  try {
    const v = localStorage.getItem(HANDEDNESS_KEY);
    if (v === 'left' || v === 'right') return v;
  } catch {
    // ignore
  }
  return 'right';
}
