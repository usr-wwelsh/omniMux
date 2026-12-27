import { describe, it, expect } from 'vitest';
import { bannerOpen, yearCounts, computeStats, fakeStats, buildCards, previewSeed } from './wrapped';

const song = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `t-${id}`, artist: 'Miles', artistId: 'ar1', album: 'Blue', albumId: 'al1',
  duration: 120, playCount: 0, ...over,
});

describe('wrapped', () => {
  it('shows the banner for the first two weeks of January only', () => {
    const open = [new Date(2027, 0, 1), new Date(2027, 0, 14), new Date(2027, 0, 15), new Date(2026, 11, 31)]
      .map(bannerOpen);
    expect(open).toEqual([true, true, false, false]);
  });

  it('counts only plays made since last year', () => {
    expect(yearCounts({ a: 10, b: 3, c: 2 }, { a: 4, b: 3 })).toEqual({ a: 6, c: 2 });
  });

  it('ranks songs, artists and albums by plays', () => {
    const songs = [song('a'), song('b', { artist: 'Nina', artistId: 'ar2', album: 'Pastel', albumId: 'al2' })];

    const stats = computeStats(songs, { a: 2, b: 5 }, 2026);

    expect([stats.topSongs[0].name, stats.topArtists[0].name, stats.topAlbums[0].name])
      .toEqual(['t-b', 'Nina', 'Pastel']);
  });

  it('totals plays and minutes', () => {
    const stats = computeStats([song('a')], { a: 3 }, 2026);
    expect([stats.plays, stats.minutes]).toEqual([3, 6]);
  });

  it('counts songs added during the year', () => {
    const songs = [song('a', { created: '2026-05-01T00:00:00Z' }), song('b', { created: '2025-05-01T00:00:00Z' })];
    expect(computeStats(songs, {}, 2026).added).toBe(1);
  });

  it('gives the same seed the same fake stats', () => {
    expect(fakeStats(42)).toEqual(fakeStats(42));
  });

  it('gives a thousand seeds a thousand different sets of fake stats', () => {
    const sets = new Set(Array.from({ length: 1000 }, (_, seed) => JSON.stringify(fakeStats(seed))));
    expect(sets.size).toBe(1000);
  });

  it('never repeats a fake stat within one wrapped', () => {
    expect(new Set(fakeStats(7).map((f) => f.kicker)).size).toBe(fakeStats(7).length);
  });

  it('brings the first piece of nonsense back at the end', () => {
    const callbacks = Array.from({ length: 50 }, (_, seed) => {
      const fakes = fakeStats(seed);
      return fakes[fakes.length - 1].kicker.includes(fakes[0].kicker.replace('Your ', ''));
    });
    expect(callbacks.every(Boolean)).toBe(true);
  });

  it('makes one card per stat with a unique id', () => {
    const cards = buildCards(computeStats([song('a')], { a: 3 }, 2026), 2026, 42);
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
  });

  it('gives every card its own artwork', () => {
    const cards = buildCards(computeStats([song('a')], { a: 3 }, 2026), 2026, 42);
    expect(new Set(cards.map((c) => c.art)).size).toBe(cards.length);
  });

  it('previews differently for different people', () => {
    expect(previewSeed('a', 2026)).not.toBe(previewSeed('b', 2026));
  });
});
