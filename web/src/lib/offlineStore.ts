import type { Song } from './subsonic';

const DB_NAME = 'omnimux-offline';
const META = 'tracks';
const AUDIO = 'audio';
const COVER = 'covers';
const COVER_SIZE = 800;

export type OfflineTrack = Pick<
  Song,
  'id' | 'title' | 'artist' | 'artistId' | 'album' | 'albumId' | 'coverArt' | 'duration' | 'track' | 'year' | 'bpm'
> & { audioBytes: number; coverBytes: number; savedAt: number };

type Fetcher = (url: string) => Promise<Response>;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore(META, { keyPath: 'id' }).createIndex('albumId', 'albumId');
        db.createObjectStore(AUDIO);
        db.createObjectStore(COVER);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  const result = await fn(tx);
  await done;
  return result;
}

async function fetchCover(song: Song, fetcher: Fetcher): Promise<ArrayBuffer | null> {
  if (!song.coverArt) return null;
  try {
    const res = await fetcher(`/api/library/cover/${encodeURIComponent(song.coverArt)}?size=${COVER_SIZE}`);
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export async function saveTrack(song: Song, fetcher: Fetcher = fetch): Promise<void> {
  const res = await fetcher(`/api/library/stream/${encodeURIComponent(song.id)}`);
  if (!res.ok) throw new Error(`audio download failed: ${res.status}`);
  const audio = await res.arrayBuffer();
  const cover = await fetchCover(song, fetcher);
  const meta: OfflineTrack = {
    id: song.id,
    title: song.title,
    artist: song.artist,
    artistId: song.artistId,
    album: song.album,
    albumId: song.albumId,
    coverArt: song.coverArt,
    duration: song.duration,
    track: song.track,
    year: song.year,
    bpm: song.bpm,
    audioBytes: audio.byteLength,
    coverBytes: cover?.byteLength ?? 0,
    savedAt: Date.now(),
  };
  await run([META, AUDIO, COVER], 'readwrite', async (tx) => {
    tx.objectStore(META).put(meta);
    tx.objectStore(AUDIO).put(audio, song.id);
    if (cover) tx.objectStore(COVER).put(cover, song.id);
    else tx.objectStore(COVER).delete(song.id);
  });
}

export async function hasTrack(id: string): Promise<boolean> {
  return run([META], 'readonly', async (tx) => (await wrap(tx.objectStore(META).count(id))) > 0);
}

async function readBlob(store: string, id: string, type: string): Promise<Blob | null> {
  const buf = await run([store], 'readonly', (tx) => wrap<ArrayBuffer | undefined>(tx.objectStore(store).get(id)));
  return buf ? new Blob([buf], { type }) : null;
}

export function getAudio(id: string): Promise<Blob | null> {
  return readBlob(AUDIO, id, 'audio/mpeg');
}

export function getCover(id: string): Promise<Blob | null> {
  return readBlob(COVER, id, 'image/jpeg');
}

export async function listTracks(albumId?: string): Promise<OfflineTrack[]> {
  return run([META], 'readonly', async (tx) => {
    const store = tx.objectStore(META);
    return albumId
      ? wrap<OfflineTrack[]>(store.index('albumId').getAll(albumId))
      : wrap<OfflineTrack[]>(store.getAll());
  });
}

const urls = new Map<string, { audioUrl: string; coverUrl?: string }>();

function forgetUrls(id?: string) {
  const ids = id === undefined ? [...urls.keys()] : [id];
  for (const k of ids) {
    const u = urls.get(k);
    if (!u) continue;
    URL.revokeObjectURL(u.audioUrl);
    if (u.coverUrl) URL.revokeObjectURL(u.coverUrl);
    urls.delete(k);
  }
}

export async function offlineMedia(id: string): Promise<{ audioUrl: string; coverUrl?: string } | null> {
  const known = urls.get(id);
  if (known) return known;
  const audio = await getAudio(id);
  if (!audio) return null;
  const cover = await getCover(id);
  const media = {
    audioUrl: URL.createObjectURL(audio),
    coverUrl: cover ? URL.createObjectURL(cover) : undefined,
  };
  urls.set(id, media);
  return media;
}

export async function deleteTrack(id: string): Promise<void> {
  forgetUrls(id);
  await run([META, AUDIO, COVER], 'readwrite', async (tx) => {
    tx.objectStore(META).delete(id);
    tx.objectStore(AUDIO).delete(id);
    tx.objectStore(COVER).delete(id);
  });
}

export async function clearAll(): Promise<void> {
  forgetUrls();
  await run([META, AUDIO, COVER], 'readwrite', async (tx) => {
    tx.objectStore(META).clear();
    tx.objectStore(AUDIO).clear();
    tx.objectStore(COVER).clear();
  });
}

export async function usedBytes(): Promise<number> {
  const all = await listTracks();
  return all.reduce((sum, t) => sum + t.audioBytes + t.coverBytes, 0);
}
