import { describe, it, expect } from 'vitest';
import { groupByAlbum, toSong } from './offlineLibrary';
import type { OfflineTrack } from './offlineStore';

const t = (id: string, albumId: string, track?: number, over: Partial<OfflineTrack> = {}): OfflineTrack => ({
  id, title: id, artist: 'Miles', artistId: 'ar1', album: `Album ${albumId}`, albumId,
  duration: 100, track, audioBytes: 10, coverBytes: 2, savedAt: 1, ...over,
});

describe('groupByAlbum', () => {
  it('collects tracks under their album', () => {
    const g = groupByAlbum([t('a', 'al1'), t('b', 'al2'), t('c', 'al1')]);
    expect(g.map((x) => [x.albumId, x.tracks.length])).toEqual([['al1', 2], ['al2', 1]]);
  });

  it('orders tracks by track number', () => {
    const [g] = groupByAlbum([t('b', 'al1', 2), t('a', 'al1', 1)]);
    expect(g.tracks.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('orders albums alphabetically', () => {
    const g = groupByAlbum([t('a', 'z'), t('b', 'a')]);
    expect(g.map((x) => x.albumId)).toEqual(['a', 'z']);
  });

  it('totals the bytes stored for the album', () => {
    const [g] = groupByAlbum([t('a', 'al1'), t('b', 'al1')]);
    expect(g.bytes).toBe(24);
  });

  it('puts tracks without a number after numbered ones', () => {
    const [g] = groupByAlbum([t('x', 'al1'), t('a', 'al1', 1)]);
    expect(g.tracks.map((x) => x.id)).toEqual(['a', 'x']);
  });
});

describe('toSong', () => {
  it('turns a saved track back into a playable song', () => {
    expect(toSong(t('a', 'al1', 3))).toMatchObject({ id: 'a', albumId: 'al1', track: 3, playCount: 0 });
  });
});
