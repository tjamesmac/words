import type { GradeId } from "./grades";

const DB_NAME = "words-sessions";
const DB_VERSION = 1;
const CLIPS_STORE = "clips";
const META_STORE = "meta";

interface StoredClip {
  gradeId: GradeId;
  word: string;
  blob: Blob;
}

export interface SessionMeta {
  currentIndex: number | null;
  isSessionEndedEarly: boolean;
  skipCount: number;
}

interface StoredMeta extends SessionMeta {
  gradeId: GradeId;
}

export interface LoadedGradeSession {
  clipsByWord: Map<string, Blob>;
  meta: SessionMeta;
}

const DEFAULT_META: SessionMeta = {
  currentIndex: null,
  isSessionEndedEarly: false,
  skipCount: 0,
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }

  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CLIPS_STORE)) {
          const store = db.createObjectStore(CLIPS_STORE, {
            keyPath: ["gradeId", "word"],
          });
          store.createIndex("byGrade", "gradeId", { unique: false });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "gradeId" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  return dbPromise.catch(() => {
    dbPromise = null;
    return null;
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function loadGradeSession(gradeId: GradeId): Promise<LoadedGradeSession> {
  const db = await openDatabase();
  if (!db) {
    return { clipsByWord: new Map(), meta: { ...DEFAULT_META } };
  }

  try {
    const tx = db.transaction([CLIPS_STORE, META_STORE], "readonly");
    const clipsIndex = tx.objectStore(CLIPS_STORE).index("byGrade");
    const metaStore = tx.objectStore(META_STORE);

    const [storedClips, storedMeta] = await Promise.all([
      requestToPromise(clipsIndex.getAll(gradeId) as IDBRequest<StoredClip[]>),
      requestToPromise(metaStore.get(gradeId) as IDBRequest<StoredMeta | undefined>),
    ]);

    const clipsByWord = new Map<string, Blob>();
    for (const item of storedClips) {
      clipsByWord.set(item.word, item.blob);
    }

    return {
      clipsByWord,
      meta: storedMeta
        ? {
            currentIndex:
              typeof storedMeta.currentIndex === "number" ? storedMeta.currentIndex : null,
            isSessionEndedEarly: storedMeta.isSessionEndedEarly,
            skipCount: storedMeta.skipCount,
          }
        : { ...DEFAULT_META },
    };
  } catch {
    return { clipsByWord: new Map(), meta: { ...DEFAULT_META } };
  }
}

export async function saveClip(gradeId: GradeId, word: string, blob: Blob): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  try {
    const tx = db.transaction(CLIPS_STORE, "readwrite");
    const record: StoredClip = { gradeId, word, blob };
    tx.objectStore(CLIPS_STORE).put(record);
    await transactionDone(tx);
  } catch {
    // Ignore storage errors so recording continues working in-memory.
  }
}

export async function saveSessionMeta(gradeId: GradeId, meta: SessionMeta): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  try {
    const tx = db.transaction(META_STORE, "readwrite");
    const record: StoredMeta = { gradeId, ...meta };
    tx.objectStore(META_STORE).put(record);
    await transactionDone(tx);
  } catch {
    // Ignore storage errors so session continues working in-memory.
  }
}

export async function clearGradeSession(gradeId: GradeId): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  try {
    const tx = db.transaction([CLIPS_STORE, META_STORE], "readwrite");
    const clipsStore = tx.objectStore(CLIPS_STORE);
    const keys = await requestToPromise(clipsStore.index("byGrade").getAllKeys(gradeId));
    for (const key of keys) {
      clipsStore.delete(key);
    }
    tx.objectStore(META_STORE).delete(gradeId);
    await transactionDone(tx);
  } catch {
    // Ignore storage errors.
  }
}
