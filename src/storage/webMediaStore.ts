/**
 * Web only: localStorage (AsyncStorage) caps around ~5MB; video/audio/image dataUrls blow that limit.
 * Store large strings in IndexedDB and keep JSON metadata in localStorage.
 */

const DB_NAME = 'learn-languages-media';
const STORE = 'dataUrls';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'));
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
  });
}

export function isWebMediaPersistenceAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

export async function webMediaPut(key: string, dataUrl: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('indexedDB write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('indexedDB tx aborted'));
    tx.objectStore(STORE).put(dataUrl, key);
  });
}

export async function webMediaGet(key: string): Promise<string | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    tx.onerror = () => reject(tx.error ?? new Error('indexedDB read failed'));
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : undefined);
    req.onerror = () => reject(req.error ?? new Error('indexedDB get failed'));
  });
}

export async function webMediaPrune(allowedKeys: Set<string>): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('indexedDB prune failed'));
    const store = tx.objectStore(STORE);
    const req = store.openCursor();
    req.onerror = () => reject(req.error ?? new Error('indexedDB cursor failed'));
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const key = String(cursor.key);
      if (!allowedKeys.has(key)) {
        cursor.delete();
      }
      cursor.continue();
    };
  });
}
