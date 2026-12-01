import { MAP_H, MAP_W } from './mapRasterizer';

export const TIMELAPSE_SCALE = 4;
export const TL_W = Math.floor(MAP_W / TIMELAPSE_SCALE); // 245
export const TL_H = Math.floor(MAP_H / TIMELAPSE_SCALE); // 95
export const MAX_TIMELAPSE_FRAMES = 84;

export interface TimelapseEmpireStat {
  id: number;
  name: string;
  iso2: string;
  color: [number, number, number];
  pixels: number;
  pct: number;
}

export interface TimelapseFrame {
  totalDays: number;
  dateLabel: string;
  grid: Uint8Array; // 255 = ocean, 0..194 = owner countryId
  topEmpires: TimelapseEmpireStat[];
  milestone?: string;
  milestoneType?: 'war' | 'nuke' | 'annex' | 'summit' | 'victory' | 'defeat' | 'start';
}

export function downsampleOwnerGrid(ownerGrid: Int16Array): Uint8Array {
  const out = new Uint8Array(TL_W * TL_H);
  for (let ty = 0; ty < TL_H; ty++) {
    const sy = ty * TIMELAPSE_SCALE;
    const srcRow = sy * MAP_W;
    const dstRow = ty * TL_W;
    for (let tx = 0; tx < TL_W; tx++) {
      const sx = tx * TIMELAPSE_SCALE;
      let owner = ownerGrid[srcRow + sx];
      if (owner < 0) {
        // Sample center of the 4x4 block so tiny islands stay visible
        const cOwner = ownerGrid[(sy + 2) * MAP_W + (sx + 2)];
        if (cOwner >= 0) owner = cOwner;
      }
      out[dstRow + tx] = owner < 0 || owner > 254 ? 255 : owner;
    }
  }
  return out;
}

const IDB_NAME = 'paises_en_guerra_timelapse_v1';
const IDB_STORE = 'campaigns';

function openTimelapseDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveTimelapseToIdb(
  key: string,
  frames: TimelapseFrame[]
): Promise<void> {
  try {
    const db = await openTimelapseDb();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(
      {
        updatedAt: Date.now(),
        frames: frames.slice(-MAX_TIMELAPSE_FRAMES),
      },
      key
    );
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    db.close();
  } catch {
    // Silent fallback — in-memory timelapse remains fully functional
  }
}

export async function loadTimelapseFromIdb(
  key: string
): Promise<TimelapseFrame[] | null> {
  try {
    const db = await openTimelapseDb();
    if (!db) return null;
    const result = await new Promise<TimelapseFrame[] | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const val = req.result as { frames?: TimelapseFrame[] } | undefined;
        resolve(Array.isArray(val?.frames) ? val.frames : null);
      };
      req.onerror = () => resolve(null);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}
