const IDB_NAME = 'veribox_custom_media_db';
const IDB_VERSION = 1;
const IDB_STORE = 'backgrounds';
const ACTIVE_KEY = 'active_background';
const META_STORAGE_KEY = 'veribox_custom_background_meta_v1';
const LEGACY_STORAGE_KEY = 'veribox_custom_background_v1';

export interface CustomBackgroundState {
  url: string;
  type: 'video' | 'image';
  isObjectUrl?: boolean;
}

interface StoredBackgroundRecord {
  id: string;
  blob: Blob;
  type: 'video' | 'image';
  mimeType: string;
  name: string;
  updatedAt: number;
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function writeRecordToIdb(record: StoredBackgroundRecord): Promise<void> {
  const db = await openMediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
    });
  } finally {
    db.close();
  }
}

async function readRecordFromIdb(): Promise<StoredBackgroundRecord | null> {
  const db = await openMediaDb();
  try {
    return await new Promise<StoredBackgroundRecord | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(ACTIVE_KEY);
      req.onsuccess = () => resolve((req.result as StoredBackgroundRecord | undefined) || null);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
  } finally {
    db.close();
  }
}

async function deleteRecordFromIdb(): Promise<void> {
  const db = await openMediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
    });
  } finally {
    db.close();
  }
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Failed reading file'));
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, base64] = dataUrl.split(',');
    if (!header || !base64) return null;
    const mimeMatch = /data:([^;]+);base64/i.exec(header);
    const mime = mimeMatch?.[1] || 'application/octet-stream';
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export function readSyncLegacyCustomBackground(): CustomBackgroundState | null {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { url?: string; type?: string };
    if (
      parsed &&
      typeof parsed.url === 'string' &&
      (parsed.type === 'video' || parsed.type === 'image')
    ) {
      return { url: parsed.url, type: parsed.type, isObjectUrl: false };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveCustomBackgroundFile(file: File): Promise<CustomBackgroundState> {
  const isVideo = file.type.startsWith('video/');
  const mediaType: 'video' | 'image' = isVideo ? 'video' : 'image';
  const updatedAt = Date.now();

  try {
    await writeRecordToIdb({
      id: ACTIVE_KEY,
      blob: file,
      type: mediaType,
      mimeType: file.type || (isVideo ? 'video/mp4' : 'image/png'),
      name: file.name || 'background',
      updatedAt,
    });

    try {
      localStorage.setItem(
        META_STORAGE_KEY,
        JSON.stringify({ type: mediaType, name: file.name || 'background', updatedAt })
      );
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Non-blocking
    }

    const objectUrl = URL.createObjectURL(file);
    return {
      url: objectUrl,
      type: mediaType,
      isObjectUrl: true,
    };
  } catch {
    // Fallback for restricted storage contexts where IndexedDB is disabled
    const dataUrl = await fileToDataUrl(file);
    try {
      localStorage.setItem(
        LEGACY_STORAGE_KEY,
        JSON.stringify({ url: dataUrl, type: mediaType })
      );
    } catch {
      // Ignore quota exceeded fallback
    }
    return {
      url: dataUrl,
      type: mediaType,
      isObjectUrl: false,
    };
  }
}

export async function loadStoredCustomBackground(): Promise<CustomBackgroundState | null> {
  try {
    const record = await readRecordFromIdb();
    if (record && record.blob instanceof Blob && record.blob.size > 0) {
      const objectUrl = URL.createObjectURL(record.blob);
      return {
        url: objectUrl,
        type: record.type === 'image' ? 'image' : 'video',
        isObjectUrl: true,
      };
    }
  } catch {
    // Fallback below
  }

  const legacy = readSyncLegacyCustomBackground();
  if (legacy) {
    // Opportunistically migrate legacy data URL into IndexedDB for lag-free playback
    const blob = dataUrlToBlob(legacy.url);
    if (blob) {
      try {
        await writeRecordToIdb({
          id: ACTIVE_KEY,
          blob,
          type: legacy.type,
          mimeType: blob.type || (legacy.type === 'video' ? 'video/mp4' : 'image/png'),
          name: 'migrated-background',
          updatedAt: Date.now(),
        });
        localStorage.setItem(
          META_STORAGE_KEY,
          JSON.stringify({ type: legacy.type, updatedAt: Date.now() })
        );
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        return {
          url: URL.createObjectURL(blob),
          type: legacy.type,
          isObjectUrl: true,
        };
      } catch {
        // Keep legacy data URL if IDB migration fails
      }
    }
    return legacy;
  }

  return null;
}

export async function clearStoredCustomBackground(): Promise<void> {
  try {
    await deleteRecordFromIdb();
  } catch {
    // Non-blocking
  }
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    localStorage.removeItem(META_STORAGE_KEY);
  } catch {
    // Non-blocking
  }
}
