import { describe, it, expect, vi } from 'vitest';
import type { Song } from './subsonic';
import { downloadTracks, bytesToDownload } from './offlineDownload';

const song = (id: string, size?: number): Song => ({
  id, title: id, artist: 'a', artistId: 'ar', album: 'al', albumId: 'al1',
  duration: 100, playCount: 0, size,
});

function deps(saved: string[] = []) {
  const have = new Set(saved);
  return {
    has: vi.fn(async (id: string) => have.has(id)),
    save: vi.fn(async (s: Song) => void have.add(s.id)),
  };
}

describe('downloadTracks', () => {
  it('saves every selected track', async () => {
    const d = deps();
    const r = await downloadTracks([song('a'), song('b')], d);
    expect(r).toEqual({ saved: 2, skipped: 0, failed: [] });
  });

  it('skips tracks that are already on the device', async () => {
    const d = deps(['a']);
    const r = await downloadTracks([song('a'), song('b')], d);
    expect(d.save).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ saved: 1, skipped: 1 });
  });

  it('downloads one at a time so a slow connection is not flooded', async () => {
    let active = 0;
    let peak = 0;
    const d = {
      has: async () => false,
      save: async () => {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
      },
    };
    await downloadTracks([song('a'), song('b'), song('c')], d);
    expect(peak).toBe(1);
  });

  it('carries on past a failed track and reports it', async () => {
    const d = deps();
    d.save.mockImplementationOnce(async () => { throw new Error('boom'); });
    const r = await downloadTracks([song('a'), song('b')], d);
    expect(r.saved).toBe(1);
    expect(r.failed.map((s) => s.id)).toEqual(['a']);
  });

  it('reports progress after each track', async () => {
    const d = deps();
    const onProgress = vi.fn();
    await downloadTracks([song('a'), song('b')], d, { onProgress });
    expect(onProgress.mock.calls.map((c) => c[0])).toEqual([
      { done: 1, total: 2 },
      { done: 2, total: 2 },
    ]);
  });

  it('stops before the next track when cancelled', async () => {
    const d = deps();
    const ctl = new AbortController();
    d.save.mockImplementationOnce(async () => { ctl.abort(); });
    const r = await downloadTracks([song('a'), song('b'), song('c')], d, { signal: ctl.signal });
    expect(d.save).toHaveBeenCalledTimes(1);
    expect(r.saved).toBe(1);
  });

  it('stops everything when storage is full', async () => {
    const d = deps();
    d.save.mockImplementation(async () => { throw new DOMException('full', 'QuotaExceededError'); });
    const r = await downloadTracks([song('a'), song('b')], d);
    expect(d.save).toHaveBeenCalledTimes(1);
    expect(r.quotaExceeded).toBe(true);
  });
});

describe('bytesToDownload', () => {
  it('adds up the sizes of tracks not yet saved', () => {
    expect(bytesToDownload([song('a', 10), song('b', 5), song('c', 7)], new Set(['b']))).toBe(17);
  });

  it('counts unknown sizes as zero', () => {
    expect(bytesToDownload([song('a'), song('b', 5)], new Set())).toBe(5);
  });
});
