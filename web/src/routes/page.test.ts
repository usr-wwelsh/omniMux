import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/svelte';

const getRandomAlbums = vi.hoisted(() => vi.fn());

vi.mock('#lib/subsonic', () => {
  const album = (id: string, name: string) => ({ id, name, artist: 'Miles Davis', songCount: 5 });
  getRandomAlbums.mockResolvedValue([album('r1', 'Milestones')]);
  return {
    coverArtUrl: async (id: string) => `/api/library/cover/${id}`,
    streamUrl: async (id: string) => `/api/library/stream/${id}`,
    subsonic: {
      getRandomAlbums,
      getRandomSongs: async () => [],
      getPlaylists: async () => [{ id: 'p1', name: 'Mood: Chill' }],
      getRecentlyPlayed: async () => [album('a1', 'Kind of Blue')],
    },
  };
});

vi.mock('#lib/stores/devices', async () => {
  const { readable } = await import('svelte/store');
  return { otherDevices: readable([]), listenHere: () => {} };
});
vi.mock('#lib/stores/player', () => ({ addToQueue: () => {}, addSongToQueue: async () => {} }));
vi.mock('#lib/stores/autodj', async () => {
  const { readable } = await import('svelte/store');
  return { autoDJActive: readable(false), toggleAutoDJ: () => {} };
});
vi.mock('#lib/auth', async () => {
  const { readable } = await import('svelte/store');
  return { isGuest: readable(false) };
});
vi.mock('../components/TrackList.svelte', () => ({ default: () => {} }));
vi.mock('../components/WrappedBanner.svelte', () => ({ default: () => {} }));

import Home from './+page.svelte';

afterEach(cleanup);

async function renderLoaded() {
  const view = render(Home);
  await waitFor(() => expect(screen.getByText('Kind of Blue')).toBeTruthy());
  return view;
}

describe('home screen', () => {
  it('orders moods, then recently played, then library albums', async () => {
    await renderLoaded();

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Moods', 'Jump back in', 'From your library']);
  });

  it('shows recently played as compact tiles', async () => {
    await renderLoaded();

    const tile = screen.getByRole('link', { name: /Kind of Blue/ });
    expect(tile.classList.contains('album-card--compact')).toBe(true);
  });

  it('asks for no more library albums than one row holds', async () => {
    await renderLoaded();

    expect(getRandomAlbums).toHaveBeenLastCalledWith(6);
  });
});
