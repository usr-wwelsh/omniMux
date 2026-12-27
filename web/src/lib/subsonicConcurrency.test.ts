import { describe, it, expect, vi } from 'vitest';
import { writable } from 'svelte/store';

vi.mock('./auth', () => ({ auth: writable({ authenticated: true, role: 'admin' }), isGuest: writable(false) }));
vi.mock('./covers', () => ({ coverOverridesReady: async () => {}, coverVersion: () => 0, hasCoverOverride: () => false }));

const ids = Array.from({ length: 40 }, (_, i) => `p${i}`);

describe('subsonic playlist loading', () => {
  it('keeps only a few playlist requests in flight so a big library stays under server connection limits', async () => {
    let inFlight = 0;
    let peak = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      const id = new URL(url, 'http://x').searchParams.get('id');
      return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', playlist: { id, name: id } } }));
    });
    const { subsonic } = await import('./subsonic');
    await Promise.all(ids.map((id) => subsonic.getPlaylist(id)));
    expect(peak).toBe(6);
  });
});
