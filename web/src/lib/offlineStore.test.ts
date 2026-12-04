import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Song } from './subsonic';

const song = (id: string, over: Partial<Song> = {}): Song => ({
  id,
  title: `Title ${id}`,
  artist: 'Miles Davis',
  artistId: 'ar1',
  album: 'Kind of Blue',
  albumId: 'al1',
  coverArt: `cv-${id}`,
  duration: 300,
  playCount: 0,
  ...over,
});

function fakeFetch(bytes = 4) {
  return vi.fn(async (url: string) => {
    const body = new Uint8Array(bytes).fill(url.includes('/cover/') ? 2 : 1);
    return new Response(body, { status: 200 });
  });
}

async function freshStore() {
  vi.resetModules();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('omnimux-offline');
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
  return import('./offlineStore');
}

let store: Awaited<ReturnType<typeof freshStore>>;

beforeEach(async () => {
  store = await freshStore();
});

describe('offline store', () => {
  it('reports a track as unsaved until it is saved', async () => {
    expect(await store.hasTrack('t1')).toBe(false);
  });

  it('keeps a saved track available by id', async () => {
    await store.saveTrack(song('t1'), fakeFetch());
    expect(await store.hasTrack('t1')).toBe(true);
  });

  it('downloads the audio through the stream endpoint', async () => {
    const f = fakeFetch();
    await store.saveTrack(song('t1'), f);
    expect(f).toHaveBeenCalledWith('/api/library/stream/t1');
  });

  it('plays back the exact bytes that were downloaded', async () => {
    await store.saveTrack(song('t1'), fakeFetch(6));
    const blob = await store.getAudio('t1');
    expect(blob?.size).toBe(6);
  });

  it('remembers metadata so the library is browsable offline', async () => {
    await store.saveTrack(song('t1'), fakeFetch());
    const [saved] = await store.listTracks();
    expect(saved).toMatchObject({ id: 't1', title: 'Title t1', album: 'Kind of Blue', albumId: 'al1' });
  });

  it('keeps the cover art for the saved track', async () => {
    await store.saveTrack(song('t1'), fakeFetch(3));
    const cover = await store.getCover('t1');
    expect(cover?.size).toBe(3);
  });

  it('still saves the audio when the cover cannot be fetched', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('/cover/') ? new Response('', { status: 404 }) : new Response(new Uint8Array(4)),
    );
    await store.saveTrack(song('t1'), f);
    expect(await store.hasTrack('t1')).toBe(true);
    expect(await store.getCover('t1')).toBeNull();
  });

  it('saves nothing when the audio download fails', async () => {
    const f = vi.fn(async () => new Response('', { status: 500 }));
    await expect(store.saveTrack(song('t1'), f)).rejects.toThrow();
    expect(await store.hasTrack('t1')).toBe(false);
  });

  it('removes audio, cover and metadata together', async () => {
    await store.saveTrack(song('t1'), fakeFetch());
    await store.deleteTrack('t1');
    expect(await store.hasTrack('t1')).toBe(false);
    expect(await store.getAudio('t1')).toBeNull();
    expect(await store.getCover('t1')).toBeNull();
    expect(await store.listTracks()).toEqual([]);
  });

  it('adds up the space used by every saved track', async () => {
    await store.saveTrack(song('t1'), fakeFetch(10));
    await store.saveTrack(song('t2'), fakeFetch(5));
    expect(await store.usedBytes()).toBe(10 + 10 + 5 + 5);
  });

  it('removes everything on clear', async () => {
    await store.saveTrack(song('t1'), fakeFetch());
    await store.saveTrack(song('t2'), fakeFetch());
    await store.clearAll();
    expect(await store.listTracks()).toEqual([]);
    expect(await store.usedBytes()).toBe(0);
  });

  it('lists only the saved tracks of one album', async () => {
    await store.saveTrack(song('t1'), fakeFetch());
    await store.saveTrack(song('t2', { albumId: 'al2' }), fakeFetch());
    const ids = (await store.listTracks('al1')).map((t) => t.id);
    expect(ids).toEqual(['t1']);
  });

  it('saving twice does not duplicate the track', async () => {
    await store.saveTrack(song('t1'), fakeFetch());
    await store.saveTrack(song('t1'), fakeFetch());
    expect(await store.listTracks()).toHaveLength(1);
  });

  it('hands out a playable url for a saved track and none for an unsaved one', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:fake-1');
    await store.saveTrack(song('t1'), fakeFetch());
    expect((await store.offlineMedia('t1'))?.audioUrl).toBe('blob:fake-1');
    expect(await store.offlineMedia('nope')).toBeNull();
  });

  it('reuses one url per track instead of leaking a new one each time', async () => {
    const create = vi.fn(() => `blob:${Math.random()}`);
    URL.createObjectURL = create;
    await store.saveTrack(song('t1', { coverArt: undefined }), fakeFetch());
    await store.offlineMedia('t1');
    await store.offlineMedia('t1');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('revokes the url when the track is removed', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:fake-1');
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    await store.saveTrack(song('t1', { coverArt: undefined }), fakeFetch());
    await store.offlineMedia('t1');
    await store.deleteTrack('t1');
    expect(revoke).toHaveBeenCalledWith('blob:fake-1');
  });
});
