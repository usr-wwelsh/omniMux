import { describe, it, expect, vi, beforeEach } from 'vitest';

const getAllSongs = vi.hoisted(() => vi.fn());
const saveWrapped = vi.hoisted(() => vi.fn());
vi.mock('#lib/subsonic', () => ({ subsonic: { getAllSongs } }));
vi.mock('#lib/api', () => ({ api: { saveWrapped } }));

import { loadWrapped } from './wrappedSession';
import { auth } from './auth';

const song = { id: 'a', title: 'So What', artist: 'Miles', artistId: 'x', album: 'Blue', albumId: 'y', duration: 60, playCount: 30 };
const january = new Date(2027, 0, 2);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  auth.set({ authenticated: true, token: 't', username: 'william', role: 'user' });
  getAllSongs.mockResolvedValue([song, { ...song, id: 'b', playCount: 0 }]);
  saveWrapped.mockImplementation(async (year, counts) => ({ year, seed: 5, counts, previous: { a: 10 } }));
});

describe('loading wrapped', () => {
  it('snapshots only played songs for the year just ended', async () => {
    await loadWrapped(january);
    expect(saveWrapped).toHaveBeenCalledWith(2026, { a: 30 });
  });

  it('reports plays since the previous snapshot', async () => {
    expect((await loadWrapped(january))?.stats.plays).toBe(20);
  });

  it('reuses the saved result instead of rescanning the library', async () => {
    await loadWrapped(january);
    await loadWrapped(january);
    expect(getAllSongs).toHaveBeenCalledTimes(1);
  });

  it('does nothing outside January', async () => {
    expect(await loadWrapped(new Date(2027, 2, 1))).toBeNull();
    expect(saveWrapped).not.toHaveBeenCalled();
  });

  it('does nothing for guests', async () => {
    auth.set({ authenticated: true, token: 't', username: 'g', role: 'guest' });
    expect(await loadWrapped(january)).toBeNull();
  });

  it('previews the current year without saving a snapshot', async () => {
    const preview = await loadWrapped(new Date(2026, 11, 27), true);
    expect([preview?.year, preview?.stats.plays, saveWrapped.mock.calls.length]).toEqual([2026, 30, 0]);
  });
});
