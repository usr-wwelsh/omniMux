import { describe, it, expect, vi } from 'vitest';
import { writable } from 'svelte/store';

vi.mock('./auth', () => ({ auth: writable({ authenticated: true, role: 'admin' }), isGuest: writable(false) }));
vi.mock('./covers', () => ({ coverOverridesReady: async () => {}, coverVersion: () => 0, hasCoverOverride: () => false }));

describe('subsonic song mapping', () => {
  it('keeps the file size so downloads can show a total', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(JSON.stringify({
        'subsonic-response': {
          status: 'ok',
          album: { id: 'al1', name: 'A', artist: 'X', artistId: 'ar1', song: [
            { id: 't1', title: 'T', artist: 'X', artistId: 'ar1', album: 'A', albumId: 'al1', size: 4242 },
          ] },
        },
      })),
    );
    const { subsonic } = await import('./subsonic');
    const { songs } = await subsonic.getAlbum('al1');
    expect(songs[0].size).toBe(4242);
  });
});
