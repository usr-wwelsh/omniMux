import { describe, it, expect, vi } from 'vitest';
import { writable } from 'svelte/store';
import type { Song } from '../subsonic';

vi.mock('../subsonic', () => ({
  streamUrl: async (id: string) => `/api/library/stream/${id}`,
  coverArtUrl: async (id: string) => `/api/library/cover/${id}`,
  fetchItunesArtwork: async () => null,
  subsonic: { scrobble: async () => {} },
}));
vi.mock('../auth', () => ({ auth: writable({ authenticated: true, role: 'admin' }) }));
vi.mock('../api', () => ({ api: { setQueue: async () => ({}) } }));

type Media = { audioUrl: string; coverUrl?: string } | null;
let offlineMedia: (id: string) => Promise<Media>;
vi.mock('../offlineStore', () => ({ offlineMedia: (id: string) => offlineMedia(id) }));

const stored = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
    clear: () => stored.clear(),
  },
});

const song: Song = {
  id: 't1', title: 'Blue in Green', artist: 'Miles Davis', artistId: 'ar1',
  album: 'Kind of Blue', albumId: 'al1', coverArt: 'cv1', duration: 337, playCount: 0,
};



describe('songToTrack with offline copies', () => {
  it('plays the saved copy instead of the network stream', async () => {
    offlineMedia = async () => ({ audioUrl: 'blob:audio-t1', coverUrl: 'blob:cover-t1' });
    const { songToTrack } = await import('./player');
    const track = await songToTrack(song);
    expect(track.streamUrl).toBe('blob:audio-t1');
    expect(track.coverUrl).toBe('blob:cover-t1');
  });

  it('streams from the server when nothing is saved', async () => {
    offlineMedia = async () => null;
    const { songToTrack } = await import('./player');
    const track = await songToTrack(song);
    expect(track.streamUrl).toBe('/api/library/stream/t1');
  });

  it('streams from the server when the offline store is unavailable', async () => {
    offlineMedia = () => Promise.reject(new Error('indexedDB blocked'));
    const { songToTrack } = await import('./player');
    const track = await songToTrack(song);
    expect(track.streamUrl).toBe('/api/library/stream/t1');
  });

  it('falls back to the server cover when the saved copy has none', async () => {
    offlineMedia = async () => ({ audioUrl: 'blob:audio-t1' });
    const { songToTrack } = await import('./player');
    const track = await songToTrack(song);
    expect(track.coverUrl).toBe('/api/library/cover/cv1');
  });
});
