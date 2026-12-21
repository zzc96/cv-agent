import type { ResumeSourceFormat } from '../domain/types';

export interface StoredSourceFile {
  name: string;
  sourceId?: string;
  mimeType: string;
  format: ResumeSourceFormat;
  buffer: ArrayBuffer;
  savedAt: string;
}

const DB_NAME = 'cv_agent_source_files_v1';
const STORE_NAME = 'files';
const ORIGINAL_RESUME_KEY = 'original_resume_binary';

let memoryFallback: StoredSourceFile | null | undefined;

export function matchesSource(
  file: StoredSourceFile | null,
  format: ResumeSourceFormat,
  name: string,
  sourceId?: string,
): file is StoredSourceFile {
  return Boolean(file && file.format === format && file.name === name && file.sourceId === sourceId);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveOriginalSourceFile(
  file: Omit<StoredSourceFile, 'savedAt'>,
): Promise<void> {
  const record: StoredSourceFile = {
    ...file,
    buffer: file.buffer.slice(0),
    savedAt: new Date().toISOString(),
  };
  memoryFallback = record;

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, ORIGINAL_RESUME_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write file to IndexedDB'));
    });
    db.close();
  } catch {
    // Keep memoryFallback when IndexedDB is unavailable (e.g. private browsing or Node tests).
  }
}

export async function loadOriginalSourceFile(): Promise<StoredSourceFile | null> {
  if (memoryFallback === null) return null;
  if (memoryFallback) {
    return {
      ...memoryFallback,
      buffer: memoryFallback.buffer.slice(0),
    };
  }
  try {
    const db = await openDb();
    const record = await new Promise<StoredSourceFile | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ORIGINAL_RESUME_KEY);
      req.onsuccess = () => resolve((req.result as StoredSourceFile | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read file from IndexedDB'));
    });
    db.close();
    if (memoryFallback !== undefined) return loadOriginalSourceFile();
    if (record && record.buffer instanceof ArrayBuffer) {
      memoryFallback = record;
      return {
        ...record,
        buffer: record.buffer.slice(0),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearOriginalSourceFile(): Promise<void> {
  memoryFallback = null;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ORIGINAL_RESUME_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear IndexedDB'));
    });
    db.close();
  } catch {
    // Ignore storage errors on clear.
  }
}
