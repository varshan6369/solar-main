import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';

export interface SavedBookmark {
  id: string;
  title: string;
  note: string;
  tier: string;
  targetId: string | null;
  epochJd: number;
  surfaceBodyName: string | null;
  surfaceMode: 'orbit' | 'surface' | 'none';
  createdAt: number;
}

export interface TourStop {
  id: string;
  title: string;
  caption: string;
  tier: string;
  targetId: string | null;
  epochJd: number;
  surfaceBodyName: string | null;
  surfaceMode: 'orbit' | 'surface' | 'none';
  dwellSec: number;
}

export interface CustomTour {
  id: string;
  title: string;
  description: string;
  isPublic: boolean;
  stops: TourStop[];
  updatedAt: number;
}

const LOCAL_BOOKMARKS_KEY = 'helios_bookmarks_v1';
const LOCAL_TOURS_KEY = 'helios_tours_v1';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function readLocal<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocal<T>(key: string, items: T[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore quota failures
  }
}

export async function loadBookmarks(): Promise<SavedBookmark[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return readLocal<SavedBookmark>(LOCAL_BOOKMARKS_KEY);
  const path = `users/${uid}/bookmarks`;
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || 'Untitled'),
        note: String(data.note || ''),
        tier: String(data.tier || 'solar'),
        targetId: typeof data.targetId === 'string' ? data.targetId : null,
        epochJd: Number(data.epochJd || 2451545.0),
        surfaceBodyName: typeof data.surfaceBodyName === 'string' ? data.surfaceBodyName : null,
        surfaceMode:
          data.surfaceMode === 'orbit' || data.surfaceMode === 'surface' ? data.surfaceMode : 'none',
        createdAt: Number(data.createdAt || Date.now()),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveBookmark(
  input: Omit<SavedBookmark, 'id' | 'createdAt'>
): Promise<SavedBookmark> {
  const item: SavedBookmark = {
    ...input,
    title: input.title.trim().slice(0, 80) || 'Saved Viewpoint',
    note: input.note.trim().slice(0, 300),
    id: makeId('bm'),
    createdAt: Date.now(),
  };
  const uid = auth.currentUser?.uid;
  if (!uid) {
    const next = [item, ...readLocal<SavedBookmark>(LOCAL_BOOKMARKS_KEY)].slice(0, 60);
    writeLocal(LOCAL_BOOKMARKS_KEY, next);
    return item;
  }
  const path = `users/${uid}/bookmarks/${item.id}`;
  try {
    await setDoc(doc(db, path), {
      ownerUid: uid,
      title: item.title,
      note: item.note,
      tier: item.tier.slice(0, 32),
      targetId: item.targetId ? item.targetId.slice(0, 64) : null,
      epochJd: item.epochJd,
      surfaceBodyName: item.surfaceBodyName ? item.surfaceBodyName.slice(0, 80) : null,
      surfaceMode: item.surfaceMode,
      createdAt: item.createdAt,
    });
    return item;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeBookmark(id: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    writeLocal(
      LOCAL_BOOKMARKS_KEY,
      readLocal<SavedBookmark>(LOCAL_BOOKMARKS_KEY).filter((b) => b.id !== id)
    );
    return;
  }
  const path = `users/${uid}/bookmarks/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function parseStops(raw: unknown): TourStop[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 20).map((s, idx) => {
      const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      return {
        id: typeof obj.id === 'string' ? obj.id : `stop_${idx}`,
        title: String(obj.title || `Stop ${idx + 1}`).slice(0, 80),
        caption: String(obj.caption || '').slice(0, 200),
        tier: String(obj.tier || 'solar').slice(0, 32),
        targetId: typeof obj.targetId === 'string' ? obj.targetId.slice(0, 64) : null,
        epochJd: Number.isFinite(Number(obj.epochJd)) ? Number(obj.epochJd) : 2451545.0,
        surfaceBodyName:
          typeof obj.surfaceBodyName === 'string' ? obj.surfaceBodyName.slice(0, 80) : null,
        surfaceMode:
          obj.surfaceMode === 'orbit' || obj.surfaceMode === 'surface' ? obj.surfaceMode : 'none',
        dwellSec: Math.max(3, Math.min(60, Number(obj.dwellSec) || 8)),
      };
    });
  } catch {
    return [];
  }
}

export async function loadTours(): Promise<CustomTour[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return readLocal<CustomTour>(LOCAL_TOURS_KEY);
  const path = `users/${uid}/tours`;
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || 'Untitled Tour'),
        description: String(data.description || ''),
        isPublic: Boolean(data.isPublic),
        stops: parseStops(data.stopsJson),
        updatedAt: Number(data.updatedAt || Date.now()),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveTour(
  input: Omit<CustomTour, 'id' | 'updatedAt'> & { id?: string }
): Promise<CustomTour> {
  const tour: CustomTour = {
    id: input.id || makeId('tour'),
    title: input.title.trim().slice(0, 80) || 'Custom Observatory Tour',
    description: input.description.trim().slice(0, 300),
    isPublic: Boolean(input.isPublic),
    stops: input.stops.slice(0, 20),
    updatedAt: Date.now(),
  };
  const uid = auth.currentUser?.uid;
  if (!uid) {
    const existing = readLocal<CustomTour>(LOCAL_TOURS_KEY).filter((t) => t.id !== tour.id);
    writeLocal(LOCAL_TOURS_KEY, [tour, ...existing].slice(0, 30));
    return tour;
  }
  const stopsJson = JSON.stringify(tour.stops).slice(0, 12000);
  const payload = {
    ownerUid: uid,
    title: tour.title,
    description: tour.description,
    isPublic: tour.isPublic,
    stopsJson,
    updatedAt: tour.updatedAt,
  };
  const userPath = `users/${uid}/tours/${tour.id}`;
  try {
    await setDoc(doc(db, userPath), payload);
    const pubPath = `publicTours/${tour.id}`;
    if (tour.isPublic) {
      await setDoc(doc(db, pubPath), payload);
    } else {
      await deleteDoc(doc(db, pubPath)).catch(() => {});
    }
    return tour;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function removeTour(id: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    writeLocal(
      LOCAL_TOURS_KEY,
      readLocal<CustomTour>(LOCAL_TOURS_KEY).filter((t) => t.id !== id)
    );
    return;
  }
  const userPath = `users/${uid}/tours/${id}`;
  try {
    await deleteDoc(doc(db, userPath));
    await deleteDoc(doc(db, `publicTours/${id}`)).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, userPath);
  }
}

export async function loadPublicTour(shareId: string): Promise<CustomTour | null> {
  const clean = shareId.trim().slice(0, 64);
  if (!clean) return null;
  const path = `publicTours/${clean}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      title: String(data.title || 'Shared Tour'),
      description: String(data.description || ''),
      isPublic: true,
      stops: parseStops(data.stopsJson),
      updatedAt: Number(data.updatedAt || Date.now()),
    };
  } catch {
    return null;
  }
}
